import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { saveAs } from "file-saver";
import type { FleetSnapshot, RobotFleetManager } from "@/multiagent";
import { runDualRateTest, type DualRateResult } from "@/multiagent/benchmark/DualRateTest";

export default function DualRateTestPanel({ snapshot, fleet, busy, onBusyChange }: {
  snapshot: FleetSnapshot; fleet: RobotFleetManager; busy: boolean; onBusyChange: (value: boolean) => void;
}) {
  const [open, setOpen] = useState(false), [running, setRunning] = useState(false);
  const [confirmed, setConfirmed] = useState(false), [withoutResponse, setWithoutResponse] = useState(true);
  const [history, setHistory] = useState<DualRateResult[]>([]), [error, setError] = useState("");
  const [progress, setProgress] = useState<Record<number, { phase: string; fraction: number; received?: number }>>({});
  const controller = useRef<AbortController>();
  const ready = snapshot.sessions.filter((r) => r.state === "ready");
  const eligible = ready.length === 2 && ready.every((r) => r.runtimeChannel === "ble-uart" || r.runtimeChannel === "ble-data");
  const identity = ready.map((r) => r.sessionId).sort().join("|");
  useEffect(() => { setConfirmed(false); }, [identity]);
  useEffect(() => () => controller.current?.abort(), []);
  const start = async () => {
    if (!eligible || busy || !confirmed) return;
    const abort = new AbortController(); controller.current = abort;
    setRunning(true); onBusyChange(true); setError(""); setProgress({});
    try {
      const result = await runDualRateTest(fleet, { signal: abort.signal, intervalConfirmed: confirmed, uartWithoutResponse: withoutResponse,
        onProgress: (id, phase, fraction, received) => setProgress((old) => ({ ...old, [id]: { phase, fraction, received } })) });
      setHistory((old) => [...old, result]);
      if (result.status !== "complete") setError([...result.errors, ...result.robots.map((r) => r.error).filter(Boolean)].join("; ") || result.status);
    } catch (reason) { setError(String(reason)); }
    finally { controller.current = undefined; setRunning(false); onBusyChange(false); setConfirmed(false); }
  };
  const button = "rounded border border-[#fde047] px-3 py-1 text-[#fef9c3] disabled:opacity-40";
  const latest = history[history.length - 1];
  return <>
    <button type="button" className={button} disabled={busy || !eligible} onClick={() => setOpen(true)}>Two-XRP 25 Hz test</button>
    {open && createPortal(<div className="fixed inset-0 z-[110] flex items-center justify-center bg-[#000000]/70 p-4">
      <div role="dialog" aria-modal="true" aria-label="Two-XRP 25 Hz test" className="max-h-[90vh] w-full max-w-2xl overflow-auto rounded border border-[#fde047] bg-[#000000] p-4 text-[#ffffff]">
        <div className="mb-4 flex items-center justify-between gap-4"><h3 className="text-base font-semibold">Two-XRP 25 Hz test</h3><button className="rounded border border-mountain-mist-500 px-3 py-1 disabled:opacity-40" disabled={running} onClick={() => setOpen(false)}>Close</button></div>
        <p className="mb-4 text-sm text-[#fef9c3]">25 Hz per robot · 60 seconds · 1,500 slots each · 3,000 total. Run receiver revision 7 on both XRPs before starting the Windows fleet helper.</p>
        <label className="mb-3 flex gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={running} onChange={(e) => setConfirmed(e.target.checked)} />15 ms confirmed for BOTH connections in Windows</label>
        <label className="mb-3 flex gap-2 text-sm"><input type="checkbox" checked={withoutResponse} disabled={running} onChange={(e) => setWithoutResponse(e.target.checked)} />Use UART writes without response where supported (20-byte chunks)</label>
        {ready.map((r) => <div key={r.sessionId} className="mb-3 rounded border border-mountain-mist-700 p-2 text-sm">
          <p>{r.alias} · ID {r.robotId} · {progress[r.robotId!]?.phase ?? "Ready"} · received {progress[r.robotId!]?.received ?? "-"}</p>
          <progress aria-label={`Progress ${r.alias}`} className="w-full accent-[#fde047]" max={1} value={progress[r.robotId!]?.fraction ?? 0} />
        </div>)}
        {latest && <div className="overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>XRP</th><th>Written</th><th>In 60 s</th><th>Hz</th><th>Omitted*</th><th>P95 / max gap</th></tr></thead>
          <tbody>{latest.robots.map((r) => <tr key={r.sessionId}><td>{r.robotName}<br />{r.status}</td><td>{r.summary?.written ?? "-"}</td><td>{r.receiver?.withinWindow ?? "-"}</td><td>{r.summary?.receiverHzOverScheduledWindow?.toFixed(2) ?? "-"}</td><td>{r.summary ? r.summary.expiredBeforeSend + r.summary.skippedBackpressure + r.summary.skippedReceiverBackpressure + r.summary.skippedTimer : "-"}</td><td>{r.receiver?.p95GapMs ?? "-"} / {r.receiver?.maxGapMs ?? "-"} ms</td></tr>)}</tbody></table></div>}
        <p className="my-3 text-xs">*Omitted samples were not sent. Written does not mean received. A completed trial does not prove 25 Hz. Results are synthetic reception measurements, not RTT or motor commands.</p>
        <p className="text-sm">Completed trials this dialog session: {history.filter((r) => r.status === "complete").length} / 3. Export results before reloading.</p>
        {error && <p role="alert" className="my-3 break-words text-cinnabar-300">{error}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-3">
          {!!history.length && <button className={button} onClick={() => saveAs(new Blob([JSON.stringify({ version: 1, kind: "dual-xrp-25hz-series", trials: history }, null, 2)], { type: "application/json" }), `xrp-dual-25hz-${Date.now()}.json`)}>Export trials JSON</button>}
          {running ? <button className={button} onClick={() => controller.current?.abort()}>Stop both</button> : <button className={button} disabled={busy || !eligible || !confirmed} onClick={() => void start()}>Start both · 60 seconds</button>}
        </div>
      </div>
    </div>, document.body)}
  </>;
}
