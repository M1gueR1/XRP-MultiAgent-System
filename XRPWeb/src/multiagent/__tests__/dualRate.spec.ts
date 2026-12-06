import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runDualRateTest } from "../benchmark/DualRateTest";
import type { RobotFleetManager } from "../fleet/RobotFleetManager";
import type { MultiAgentMessage } from "../protocol/message";

function fixture(slow = 3) {
  const listeners = new Set<(m: MultiAgentMessage) => void>();
  const events: { id: number; op: number; time: number }[] = [];
  const robots = [1, 2].map((id) => {
    let sequence = 0, count = 0, last = 0, token = 0, lastReport = 0;
    const emit = (phase: number) => {
      const data = new Uint8Array(35), view = new DataView(data.buffer);
      data[0] = 1; data[1] = 4; data[6] = phase; view.setUint32(2, token, true);
      view.setUint16(7, count, true); view.setUint16(9, count, true); view.setUint16(17, count ? last : 65535, true);
      listeners.forEach((listener) => listener({ sourceRobotId: id, targetRobotId: 0, applicationPayload: data } as MultiAgentMessage));
    };
    const restore = vi.fn();
    return { robotId: id, sessionId: `s${id}`, alias: `XRP ${id}`, hardwareIdentity: `hw${id}`,
      transport: { runtimeChannel: "ble-uart", supportsRuntimeUartWithoutResponse: true,
        isConnected: vi.fn(() => true), useRuntimeUartWithoutResponse: vi.fn(() => restore) }, restore,
      nextSequence: () => sequence++, send: vi.fn(async (message: MultiAgentMessage) => {
        const data = message.applicationPayload, view = new DataView(data.buffer, data.byteOffset);
        token = view.getUint32(2, true);
        const op = data[1]; events.push({ id, op, time: Date.now() });
        await new Promise((resolve) => setTimeout(resolve, op === 1 ? id * 100 : id === 2 ? slow : 3));
        if (op === 1) { count = 0; lastReport = Date.now(); emit(1); }
        if (op === 2) { count++; last = view.getUint16(6, true); if (Date.now() - lastReport >= 800) { emit(2); lastReport = Date.now(); } }
        if (op === 3 || op === 5) emit(3);
      }) };
  });
  const resume = vi.fn();
  const fleet = { getReadySessions: vi.fn(() => robots), getSessionByRobotId: (id: number) => robots.find((r) => r.robotId === id),
    pauseAutomaticPings: vi.fn(() => resume), onTopic: vi.fn((_topic: number, fn: (m: MultiAgentMessage) => void) => {
      listeners.add(fn); return () => listeners.delete(fn);
    }) };
  const controller = new AbortController();
  return { fleet: fleet as unknown as RobotFleetManager, raw: fleet, robots, events, controller, resume, listeners,
    options: { signal: controller.signal, intervalConfirmed: true, uartWithoutResponse: true, onProgress: vi.fn() } };
}
beforeEach(() => { vi.useFakeTimers(); vi.spyOn(performance, "now").mockImplementation(() => Date.now()); vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible"); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

it("arms both, shares the start clock and delivers 1500 samples per robot", async () => {
  const f = fixture(); const pending = runDualRateTest(f.fleet, f.options);
  await vi.advanceTimersByTimeAsync(66000); const result = await pending;
  expect(result.status).toBe("complete"); expect(result.plannedTotal).toBe(3000);
  expect(result.robots.map((r) => r.sendStartedAt)).toEqual([result.robots[0].sendStartedAt, result.robots[0].sendStartedAt]);
  for (const robot of result.robots) expect(robot.summary).toMatchObject({ scheduled: 1500, written: 1500, missingAtReceiver: 0, receiverHzOverScheduledWindow: 25 });
  expect(f.events.find((e) => e.op === 2)!.time).toBeGreaterThanOrEqual(f.events.find((e) => e.id === 2 && e.op === 1)!.time + 200);
  expect(f.listeners.size).toBe(0); expect(f.resume).toHaveBeenCalledTimes(2);
  f.robots.forEach((r) => expect(r.restore).toHaveBeenCalledOnce());
});
it("keeps a slow robot's write backpressure separate", async () => {
  const f = fixture(90); const pending = runDualRateTest(f.fleet, { ...f.options, durationSeconds: 2 });
  await vi.advanceTimersByTimeAsync(8000); const result = await pending;
  expect(result.robots[0].summary?.written).toBe(50);
  expect(result.robots[1].summary!.written).toBeLessThan(50);
  expect(result.robots[1].summary!.skippedBackpressure).toBeGreaterThan(0);
});
it.each(["disconnect", "cancel", "hidden"])("preserves partial results and releases both leases after %s", async (reason) => {
  const f = fixture(); const pending = runDualRateTest(f.fleet, f.options);
  setTimeout(() => { if (reason === "disconnect") f.robots[1].transport.isConnected.mockReturnValue(false);
    if (reason === "cancel") f.controller.abort(); if (reason === "hidden") vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden"); }, 1500);
  await vi.advanceTimersByTimeAsync(8000); const result = await pending;
  expect(result.status).toBe(reason === "cancel" ? "cancelled" : "error");
  expect(result.robots).toHaveLength(2); expect(result.robots.every((r) => r.summary?.receiverHzOverScheduledWindow === null)).toBe(true);
  expect(f.listeners.size).toBe(0); expect(f.resume).toHaveBeenCalledTimes(2);
});
it("rejects USB before either test starts", async () => {
  const f = fixture(); f.robots[1].transport.runtimeChannel = "usb";
  await expect(runDualRateTest(f.fleet, f.options)).rejects.toThrow("exactly two"); expect(f.events).toHaveLength(0);
});
it("never sends samples if the second receiver fails START and waits for peer cleanup", async () => {
  const f = fixture();
  f.robots[1].send.mockRejectedValue(new Error("receiver setup failed"));
  const pending = runDualRateTest(f.fleet, f.options);
  await vi.advanceTimersByTimeAsync(8000);
  const result = await pending;
  expect(result.status).toBe("error");
  expect(f.events.some((e) => e.op === 2)).toBe(false);
  expect(f.listeners.size).toBe(0); expect(f.resume).toHaveBeenCalledTimes(2);
});
