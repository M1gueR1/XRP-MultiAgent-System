import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { saveAs } from "file-saver";
import type { FleetSnapshot, RobotFleetManager } from "@/multiagent";
import { runDualRateTest, type DualRateResult } from "@/multiagent/benchmark/DualRateTest";
import { DRIVE_RATE_HZ, DUAL_MOTION_SECONDS, MOTION_CYCLES, MOTION_RECEIVER_REVISION } from "@/multiagent/benchmark/rateTestProtocol";

type TestMode = "synthetic" | "usb-synthetic" | "mixed-drive" | "usb" | "bluetooth";
const titles: Record<TestMode, string> = {
  synthetic: "Two-XRP 25 Hz test",
  "usb-synthetic": "Two-XRP 25 Hz test · USB",
  "mixed-drive": "Two-XRP 25 Hz drive test",
  usb: "Two-XRP 25 Hz motion · USB",
  bluetooth: "Two-XRP 25 Hz motion · Bluetooth",
};

export default function DualRateTestPanel({ snapshot, fleet, busy, onBusyChange }: {
  snapshot: FleetSnapshot; fleet: RobotFleetManager; busy: boolean; onBusyChange: (value: boolean) => void;
}) {
  const [open, setOpen] = useState(false), [running, setRunning] = useState(false);
  const [confirmed, setConfirmed] = useState(false), [withoutResponse, setWithoutResponse] = useState(true);
  const [mode, setMode] = useState<TestMode>("synthetic");
  const [driveSessionId, setDriveSessionId] = useState("");
  const [readyForMotion, setReadyForMotion] = useState(false);
  const [history, setHistory] = useState<DualRateResult[]>([]), [error, setError] = useState("");
  const [progress, setProgress] = useState<Record<number, { phase: string; fraction: number; received?: number; applied?: number }>>({});
  const controller = useRef<AbortController>();
  const ready = snapshot.sessions.filter((r) => r.state === "ready");
  const bluetoothEligible = ready.length === 2 && ready.every((r) => r.runtimeChannel === "ble-uart" || r.runtimeChannel === "ble-data");
  const usbEligible = ready.length === 2 && ready.every((r) => r.runtimeChannel === "usb");
  const usbSynthetic = mode === "usb-synthetic";
  const usb = mode === "usb" || usbSynthetic;
  const motionTransport = mode === "usb" || mode === "bluetooth" ? mode : undefined;
  const drive = motionTransport !== undefined || mode === "mixed-drive";
  const mixedDrive = mode === "mixed-drive";
  const eligible = usb ? usbEligible : bluetoothEligible;
  const duration = motionTransport ? DUAL_MOTION_SECONDS : 60;
  const plannedPerRobot = duration * DRIVE_RATE_HZ;
  const identity = ready.map((r) => r.sessionId).sort().join("|");
  const motorRobot = ready.find((r) => r.sessionId === driveSessionId);
  const simulationRobot = motorRobot && ready.find((r) => r.sessionId !== motorRobot.sessionId);
  const canStart = eligible && !busy && (usb || motionTransport !== undefined || confirmed)
    && (!drive || (readyForMotion && (!mixedDrive || !!motorRobot)));
  const title = titles[mode];
  useEffect(() => { setConfirmed(false); setDriveSessionId(""); setReadyForMotion(false); }, [identity]);
  useEffect(() => () => controller.current?.abort(), []);
  const openTest = (testMode: TestMode) => {
    setMode(testMode);
    setConfirmed(false);
    setDriveSessionId("");
    setReadyForMotion(false);
    setProgress({});
    setError("");
    setOpen(true);
  };
  const start = async () => {
    if (!canStart || controller.current) return;
    const abort = new AbortController(); controller.current = abort;
    setRunning(true); onBusyChange(true); setError(""); setProgress({});
    try {
      const result = await runDualRateTest(fleet, { signal: abort.signal, intervalConfirmed: confirmed, uartWithoutResponse: withoutResponse,
        ...(usbSynthetic ? { usbSynthetic } : {}),
        ...(motionTransport ? { motionTransport } : mixedDrive && motorRobot ? { driveSessionId: motorRobot.sessionId } : {}),
        onProgress: (id, phase, fraction, received, applied) => setProgress((old) => ({ ...old, [id]: { phase, fraction, received, applied } })) });
      setProgress((old) => {
        const next = { ...old };
        for (const robot of result.robots) {
          next[robot.robotId] = {
            phase: robot.status,
            fraction: robot.status === "complete" ? 1 : old[robot.robotId]?.fraction ?? 0,
            received: robot.receiver?.received,
            applied: robot.receiver?.drive?.appliedWithinWindow,
          };
        }
        return next;
      });
      setHistory((old) => [...old, result]);
      if (result.status !== "complete") setError([...result.errors, ...result.robots.map((r) => r.error).filter(Boolean)].join("; ") || result.status);
    } catch (reason) { setError(String(reason)); }
    finally { controller.current = undefined; setRunning(false); onBusyChange(false); setConfirmed(false); setReadyForMotion(false); }
  };
  const button = "rounded border border-[#fde047] px-3 py-1 text-[#fef9c3] disabled:opacity-40";
  const trials = history.filter((trial) => motionTransport ? trial.motionTransport === motionTransport
    : !trial.motionTransport && usbSynthetic === (trial.syntheticTransport === "usb")
      && mixedDrive === (trial.kind === "physical-dual-xrp-drive-load"));
  const latest = trials[trials.length - 1];
  const exportKind = motionTransport ? `dual-xrp-motion-${motionTransport}-25hz-series`
    : usbSynthetic ? "dual-xrp-usb-25hz-series" : drive ? "dual-xrp-drive-25hz-series" : "dual-xrp-25hz-series";
  return <>
    <button type="button" className={button} disabled={busy || !bluetoothEligible} onClick={() => openTest("synthetic")}>{titles.synthetic}</button>
    <button type="button" className={button} disabled={busy || !usbEligible} onClick={() => openTest("usb-synthetic")}>{titles["usb-synthetic"]}</button>
    <button type="button" className={button} disabled={busy || !bluetoothEligible} onClick={() => openTest("mixed-drive")}>{titles["mixed-drive"]}</button>
    <button type="button" className={button} disabled={busy || !usbEligible} onClick={() => openTest("usb")}>{titles.usb}</button>
    <button type="button" className={button} disabled={busy || !bluetoothEligible} onClick={() => openTest("bluetooth")}>{titles.bluetooth}</button>
    {open && createPortal(<div className="fixed inset-0 z-[110] flex items-center justify-center bg-[#000000]/70 p-4">
      <div role="dialog" aria-modal="true" aria-label={title} className="max-h-[90vh] w-full max-w-3xl overflow-auto rounded border border-[#fde047] bg-[#000000] p-4 text-[#ffffff]">
        <div className="mb-4 flex items-center justify-between gap-4"><h3 className="text-base font-semibold">{title}</h3><button className="rounded border border-mountain-mist-500 px-3 py-1 disabled:opacity-40" disabled={running} onClick={() => setOpen(false)}>Close</button></div>
        <p className="mb-4 text-sm text-[#fef9c3]">{DRIVE_RATE_HZ} Hz per robot · {duration} seconds · {plannedPerRobot.toLocaleString("en-US")} slots each · {(2 * plannedPerRobot).toLocaleString("en-US")} total.</p>
        {motionTransport ? <>
          <p className="mb-3 text-sm">Run <code>ble_30hz_receiver.py</code> revision {MOTION_RECEIVER_REVISION} with <code>ENABLE_DUAL_MOTION_TEST = True</code> on both XRPs. Wait for <code>DUAL_MOTION_READY</code> in each terminal.</p>
          <p className="mb-3 text-sm">After 1 second at rest, repeat this sequence {MOTION_CYCLES} times. Drive forward for 1 second, pause for 1 second, reverse for 1 second, then pause for 1 second. The return position can vary with traction and motor response.</p>
          <label className="mb-3 flex gap-2 text-sm"><input type="checkbox" checked={readyForMotion} disabled={running} onChange={(e) => setReadyForMotion(e.target.checked)} />
            Both XRPs are on a clear, flat surface{usb ? " with slack in their data cables" : ""}.
          </label>
        </> : usbSynthetic ? <p className="mb-3 text-sm">Run <code>ble_30hz_receiver.py</code> revision 8 or later in its default mode on both XRPs. Wait for <code>RATE_TEST_READY</code> and <code>usb-stdin-buffered</code> in both terminals. This test leaves the motors idle.</p>
          : <p className="mb-3 text-sm">Run receiver revision 7 or later on both XRPs before starting the Windows fleet helper.</p>}
        {mixedDrive && <>
          <p className="mb-3 text-sm">Use <code>ENABLE_DRIVE_TEST = True</code> on the XRP with motors and <code>SIMULATE_DRIVE_TEST = True</code> on the motorless XRP. Enable only one setting per robot.</p>
          <label className="mb-3 flex flex-wrap items-center gap-2 text-sm">XRP with motors
            <select value={driveSessionId} disabled={running || !eligible}
              className="rounded border border-mountain-mist-500 bg-[#000000] p-1 text-[#ffffff]"
              onChange={(event) => { setDriveSessionId(event.target.value); setReadyForMotion(false); }}>
              <option value="">Select XRP</option>
              {ready.map((robot) => <option key={robot.sessionId} value={robot.sessionId}>{robot.alias} · ID {robot.robotId}</option>)}
            </select>
          </label>
          {simulationRobot && <p className="mb-3 text-sm">Simulation · {simulationRobot.alias}</p>}
          <label className="mb-3 flex gap-2 text-sm"><input type="checkbox" checked={readyForMotion} disabled={running} onChange={(event) => setReadyForMotion(event.target.checked)} />The drive wheels are lifted clear of the surface</label>
        </>}
        {!usb && <>
          <label className="mb-3 flex gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={running} onChange={(e) => setConfirmed(e.target.checked)} />15 ms confirmed for BOTH connections in Windows{motionTransport && " (optional)"}</label>
          <label className="mb-3 flex gap-2 text-sm"><input type="checkbox" checked={withoutResponse} disabled={running} onChange={(e) => setWithoutResponse(e.target.checked)} />Use UART writes without response where supported (20-byte chunks)</label>
        </>}
        {ready.map((r) => {
          const reader = usbSynthetic ? latest?.robots.find((robot) => robot.sessionId === r.sessionId)?.receiver?.readerMode : undefined;
          return <div key={r.sessionId} className="mb-3 rounded border border-mountain-mist-700 p-2 text-sm">
            <p>{r.alias} · ID {r.robotId} · {progress[r.robotId!]?.phase ?? "Ready"} · received {progress[r.robotId!]?.received ?? "-"}</p>
            {reader && <p>Reader: {reader}</p>}
            {(motionTransport || motorRobot) && drive && <p>{motionTransport || r.sessionId === motorRobot?.sessionId ? "Motor commands applied" : "Simulation commands processed"}: {progress[r.robotId!]?.applied ?? "-"} / {plannedPerRobot.toLocaleString("en-US")}</p>}
            <progress aria-label={`Progress ${r.alias}`} className="w-full accent-[#fde047]" max={1} value={progress[r.robotId!]?.fraction ?? 0} />
          </div>;
        })}
        {latest && <div className="overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>XRP</th><th>Written</th><th>Received / {duration} s</th><th>Receive Hz</th><th>Omitted*</th><th>Arrival gap P95 / max</th>{drive && <><th>Applied / {duration} s</th><th>Apply Hz</th><th>Max apply gap</th></>}</tr></thead>
          <tbody>{latest.robots.map((r) => <tr key={r.sessionId}><td>{r.robotName}<br />{r.status}{r.driveRole && <><br />{r.driveRole === "motors" ? "Motors" : "Simulation"}</>}</td><td>{r.summary?.written ?? "-"}</td><td>{r.receiver?.withinWindow ?? "-"}</td><td>{r.summary?.receiverHzOverScheduledWindow?.toFixed(2) ?? "-"}</td><td>{r.summary ? r.summary.expiredBeforeSend + r.summary.skippedBackpressure + r.summary.skippedReceiverBackpressure + r.summary.skippedTimer : "-"}</td><td>{r.receiver?.p95GapMs ?? "-"} / {r.receiver?.maxGapMs ?? "-"} ms</td>{drive && <><td>{r.receiver?.drive?.appliedWithinWindow ?? "-"}</td><td>{r.summary?.appliedHzOverScheduledWindow?.toFixed(2) ?? "-"}</td><td>{r.receiver?.drive?.maxApplyGapMs ?? "-"} ms</td></>}</tr>)}</tbody></table></div>}
        {motionTransport && latest && <ul className="mt-3 space-y-1 text-sm">
          {latest.robots.map((robot) => {
            const motion = robot.receiver?.motion;
            const stageHz = robot.summary?.appliedHzOverMovementStages;
            return <li key={robot.sessionId}>
              <p className="font-semibold">{robot.robotName}</p>
              <p>Forward commands: {motion?.appliedForward ?? "—"} / {MOTION_CYCLES * DRIVE_RATE_HZ}
                {" · "}Reverse commands: {motion?.appliedReverse ?? "—"} / {MOTION_CYCLES * DRIVE_RATE_HZ}
                {" · "}Apply rate during movement: {stageHz != null ? `${stageHz.toFixed(2)} Hz` : "—"}</p>
            </li>;
          })}
        </ul>}
        <p className="my-3 text-xs">*Omitted samples were not sent. {motionTransport ? "The overall applied rate includes the rest periods. Forward and reverse counts cover all five cycles." : drive ? "Applied counts motor commands on the drive XRP and processed commands on the simulation XRP." : "Written does not mean received. A completed trial does not prove 25 Hz. Results are synthetic reception measurements, not RTT or motor commands."}</p>
        <p className="text-sm">Completed trials this dialog session: {trials.filter((r) => r.status === "complete").length}{drive ? "" : " / 3"}. Export results before reloading.</p>
        {error && <p role="alert" className="my-3 break-words text-cinnabar-300">{error}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-3">
          {!!trials.length && <button className={button} onClick={() => saveAs(new Blob([JSON.stringify({ version: 1, kind: exportKind, trials }, null, 2)], { type: "application/json" }), `xrp-${exportKind.replace("-series", "")}-${Date.now()}.json`)}>Export trials JSON</button>}
          {running ? <button className={button} onClick={() => controller.current?.abort()}>Stop both</button> : <button className={button} disabled={!canStart} onClick={() => void start()}>Start both · {duration} seconds</button>}
        </div>
      </div>
    </div>, document.body)}
  </>;
}
