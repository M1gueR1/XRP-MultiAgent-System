import type { RobotFleetManager } from "../fleet/RobotFleetManager";
import { runSustainedRateTest, type SustainedRateResult, type SustainedRateOptions } from "./SustainedRateTest";

export interface DualRateResult {
  version: 1;
  kind: "physical-dual-xrp-synthetic-load";
  startedAt: string;
  finishedAt: string;
  requestedHzPerRobot: 25;
  durationSeconds: number;
  plannedTotal: number;
  status: "complete" | "cancelled" | "error";
  robots: SustainedRateResult[];
  errors: string[];
}

export async function runDualRateTest(fleet: RobotFleetManager, options: {
  signal: AbortSignal; intervalConfirmed: boolean; uartWithoutResponse: boolean;
  durationSeconds?: number;
  onProgress: (robotId: number, phase: Parameters<SustainedRateOptions["onProgress"]>[0], fraction: number, received?: number) => void;
}): Promise<DualRateResult> {
  const robots = fleet.getReadySessions();
  if (robots.length !== 2 || new Set(robots.map((r) => r.robotId)).size !== 2 || robots.some((r) => r.robotId === undefined
    || !["ble-uart", "ble-data"].includes(r.transport.runtimeChannel ?? "") || !r.transport.isConnected())) {
    throw new Error("Connect exactly two ready XRPs by Bluetooth; USB is for power only.");
  }
  if (!options.intervalConfirmed) throw new Error("Confirm 15 ms for BOTH Windows connections first.");
  const startedAt = new Date().toISOString(), duration = options.durationSeconds ?? 60;
  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal.addEventListener("abort", abort, { once: true });
  if (options.signal.aborted) abort();
  let resolveStart!: (start: number) => void, armed = 0;
  const barrier = new Promise<number>((resolve) => { resolveStart = resolve; });
  const cohort = { sessionIds: robots.map((r) => r.sessionId), synchronize: () => {
    if (++armed === 2) resolveStart(performance.now() + 100);
    return barrier;
  } };
  try {
    const settled = await Promise.allSettled(robots.map(async (robot) => {
      try {
        const result = await runSustainedRateTest(fleet, {
          robotId: robot.robotId!, signal: controller.signal, requestedHz: 25,
          intervalConfirmed: true, durationSeconds: duration, cohort,
          uartWithoutResponse: options.uartWithoutResponse && robot.transport.runtimeChannel === "ble-uart"
            && !!robot.transport.supportsRuntimeUartWithoutResponse,
          onProgress: (phase, fraction, report) => options.onProgress(robot.robotId!, phase, fraction, report?.received),
        });
        if (result.status !== "complete") abort();
        return result;
      } catch (error) { abort(); throw error; }
    }));
    const results = settled.flatMap((entry) => entry.status === "fulfilled" ? [entry.value] : []);
    const errors = settled.flatMap((entry) => entry.status === "rejected" ? [String(entry.reason)] : []);
    return { version: 1, kind: "physical-dual-xrp-synthetic-load", startedAt,
      finishedAt: new Date().toISOString(), requestedHzPerRobot: 25,
      durationSeconds: duration, plannedTotal: 2 * 25 * duration,
      status: options.signal.aborted ? "cancelled" : results.length === 2 && results.every((r) => r.status === "complete") ? "complete" : "error", robots: results, errors };
  } finally { options.signal.removeEventListener("abort", abort); }
}
