import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { FleetSnapshot, RobotFleetManager } from "@/multiagent";
import { isCommandTestBluetooth, runDualCommandTest } from "@/multiagent/benchmark/DualCommandTest";

const button = "rounded border border-[#fde047] px-3 py-1 text-[#fef9c3] disabled:opacity-40";

export default function DualCommandTestPanel({ snapshot, fleet, busy, onBusyChange }: {
  snapshot: FleetSnapshot;
  fleet: RobotFleetManager;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [driveSessionId, setDriveSessionId] = useState("");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof runDualCommandTest>>>();
  const [error, setError] = useState("");
  const controller = useRef<AbortController>();
  const ready = snapshot.sessions.filter((robot) => robot.state === "ready");
  const eligible = ready.length === 2 && ready.every((robot) => isCommandTestBluetooth(robot.runtimeChannel));
  const drive = ready.find((robot) => robot.sessionId === driveSessionId);
  const terminal = drive && ready.find((robot) => robot.sessionId !== drive.sessionId);
  const sessionIds = ready.map((robot) => robot.sessionId).sort().join("|");

  useEffect(() => setDriveSessionId(""), [sessionIds]);
  useEffect(() => () => controller.current?.abort(), []);

  const start = async () => {
    if (busy || !eligible || !drive || !terminal || controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setRunning(true);
    onBusyChange(true);
    setError("");
    setResult(undefined);
    try {
      setResult(await runDualCommandTest(fleet, drive.sessionId, terminal.sessionId, abort.signal));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      controller.current = undefined;
      setRunning(false);
      onBusyChange(false);
    }
  };

  return <>
    <button type="button" className={button} disabled={busy || !eligible} onClick={() => {
      setDriveSessionId("");
      setResult(undefined);
      setError("");
      setOpen(true);
    }}>Two-XRP command test</button>
    {open && createPortal(
      <div className="fixed inset-0 z-[110] flex items-center justify-center bg-[#000000]/70 p-4">
        <div role="dialog" aria-modal="true" aria-labelledby="dual-command-test-title"
          className="max-h-[90vh] w-full max-w-lg overflow-auto rounded border border-[#fde047] bg-[#000000] p-4 text-[#ffffff]"
          onKeyDown={(event) => { if (event.key === "Escape" && !running) setOpen(false); }}>
          <div className="mb-4 flex items-center justify-between gap-4">
            <h3 id="dual-command-test-title" className="text-base font-semibold">Two-XRP command test</h3>
            <button type="button" className="rounded border border-mountain-mist-500 px-3 py-1 disabled:opacity-40"
              disabled={running} onClick={() => setOpen(false)}>Close</button>
          </div>
          <p className="mb-3 text-sm">Run <code>dual_command_receiver.py</code> on both XRPs. Set <code>ENABLE_MOTORS = True</code> only on the XRP with motors.</p>
          <label className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            XRP with motors
            <select autoFocus value={driveSessionId} disabled={running || !eligible}
              className="rounded border border-mountain-mist-500 bg-[#000000] p-1 text-[#ffffff]"
              onChange={(event) => { setDriveSessionId(event.target.value); setResult(undefined); setError(""); }}>
              <option value="">Select XRP</option>
              {ready.map((robot) => <option key={robot.sessionId} value={robot.sessionId}>{robot.alias} · ID {robot.robotId}</option>)}
            </select>
          </label>
          {drive && terminal && <ul className="mb-3 space-y-1 text-sm">
            <li><strong>{drive.alias}</strong> · Drive forward for 300 ms, then stop.</li>
            <li><strong>{terminal.alias}</strong> · Print the test number in its terminal.</li>
          </ul>}
          <p className="text-sm text-[#fef9c3]">Lift the drive wheels for the first test and check that they stop.</p>
          {!eligible && <p className="mt-3 text-sm">Two Bluetooth XRP sessions must be ready.</p>}
          {running && <p role="status" className="mt-3 text-sm">Checking receiver roles and waiting for both results…</p>}
          {error && <p role="alert" className="mt-3 break-words text-cinnabar-300">{error}</p>}
          {result && <div role="status" className="mt-3 border-t border-mountain-mist-700 pt-3 text-sm">
            <p className="font-semibold">Test {result.runId}</p>
            <ul className="mt-2 space-y-2">
              {result.robots.map((robot) => <li key={robot.robotId}>
                <strong>{robot.alias} · {robot.role === "drive" ? "Drive" : "Terminal"}</strong>
                <p>{robot.status === "confirmed" ? "Confirmed" : robot.status === "not-sent" ? "Command not sent" : "Failed"} · {robot.detail}</p>
              </li>)}
            </ul>
          </div>}
          <div className="mt-4 flex justify-end">
            <button type="button" className={button} disabled={busy || !eligible || !drive || !terminal}
              onClick={() => void start()}>Send both commands</button>
          </div>
        </div>
      </div>, document.body,
    )}
  </>;
}
