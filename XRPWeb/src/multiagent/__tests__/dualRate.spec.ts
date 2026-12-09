import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runDualRateTest } from "../benchmark/DualRateTest";
import type { RobotFleetManager } from "../fleet/RobotFleetManager";
import type { MultiAgentMessage } from "../protocol/message";
import { DRIVE_RATE_TEST_TOPIC, DUAL_MOTION_RATE_TEST_TOPIC, RATE_TEST_TOPIC, SIMULATED_DRIVE_RATE_TEST_TOPIC } from "../benchmark/rateTestProtocol";

function fixture(slow = 3, oldMotionReceiver = false) {
  const listeners = new Set<(m: MultiAgentMessage) => void>();
  const events: { id: number; op: number; time: number }[] = [];
  const commands: { id: number; topic: number; effort: number; heading: number }[] = [];
  const robots = [1, 2].map((id) => {
    let sequence = 0, count = 0, last = 0, token = 0, lastReport = 0, forward = 0, reverse = 0;
    const restore = vi.fn();
    const transport = { runtimeChannel: "ble-uart" as "ble-uart" | "usb", supportsRuntimeUartWithoutResponse: true,
      isConnected: vi.fn(() => true), useRuntimeUartWithoutResponse: vi.fn(() => restore) };
    const emit = (phase: number, topic: number) => {
      const drive = topic !== RATE_TEST_TOPIC;
      const motion = topic === DUAL_MOTION_RATE_TEST_TOPIC;
      const usbSynthetic = !drive && transport.runtimeChannel === "usb";
      const base = motion || usbSynthetic ? 37 : 35;
      const data = new Uint8Array(base + (drive ? 11 : 0) + (motion ? 4 : 0));
      const view = new DataView(data.buffer);
      data[0] = 1; data[1] = 4; data[6] = phase; view.setUint32(2, token, true);
      view.setUint16(7, count, true); view.setUint16(9, count, true); view.setUint16(17, count ? last : 65535, true);
      if (drive) {
        view.setUint16(base, count, true); view.setUint16(base + 2, count, true);
        data[base + 8] = phase === 3 ? 1 : 0;
        view.setUint16(base + 9, 65535, true);
      }
      if (motion) {
        data.set([oldMotionReceiver ? 10 : 11, transport.runtimeChannel === "usb" ? 4 : 1], 35);
        view.setUint16(base + 11, forward, true);
        view.setUint16(base + 13, reverse, true);
      }
      if (usbSynthetic) data.set([8, 4], 35);
      listeners.forEach((listener) => listener({ sourceRobotId: id, targetRobotId: 0, applicationPayload: data } as MultiAgentMessage));
    };
    return { robotId: id, sessionId: `s${id}`, alias: `XRP ${id}`, hardwareIdentity: `hw${id}`, transport, restore,
      nextSequence: () => sequence++, send: vi.fn(async (message: MultiAgentMessage) => {
        const data = message.applicationPayload, view = new DataView(data.buffer, data.byteOffset);
        token = view.getUint32(2, true);
        const op = data[1]; events.push({ id, op, time: Date.now() });
        await new Promise((resolve) => setTimeout(resolve, op === 1 ? id * 100 : id === 2 ? slow : 3));
        const topic = message.topicId;
        if (op === 1) { count = forward = reverse = 0; lastReport = Date.now(); emit(1, topic); }
        if (op === 2) {
          const effort = view.getInt16(8, true);
          commands.push({ id, topic, effort, heading: view.getInt16(10, true) });
          if (effort > 0) forward++;
          if (effort < 0) reverse++;
          count++; last = view.getUint16(6, true);
          if (Date.now() - lastReport >= 800) { emit(2, topic); lastReport = Date.now(); }
        }
        if (op === 3 || op === 5) emit(3, topic);
      }) };
  });
  const resume = vi.fn();
  const fleet = { getReadySessions: vi.fn(() => robots), getSessionByRobotId: (id: number) => robots.find((r) => r.robotId === id),
    pauseAutomaticPings: vi.fn(() => resume), onTopic: vi.fn((_topic: number, fn: (m: MultiAgentMessage) => void) => {
      listeners.add(fn); return () => listeners.delete(fn);
    }) };
  const controller = new AbortController();
  return { fleet: fleet as unknown as RobotFleetManager, raw: fleet, robots, events, commands, controller, resume, listeners,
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

it("sends the same forward commands to the designated motor and simulation receivers", async () => {
  const f = fixture();
  const pending = runDualRateTest(f.fleet, { ...f.options, durationSeconds: 3, driveSessionId: "s2" });
  await vi.advanceTimersByTimeAsync(8000);
  const result = await pending;
  expect(result.kind).toBe("physical-dual-xrp-drive-load");
  expect(result.status).toBe("complete");
  expect(result.robots.map((r) => r.driveRole)).toEqual(["simulation", "motors"]);
  expect(result.robots.map((r) => r.summary?.appliedHzOverScheduledWindow)).toEqual([25, 25]);
  const simulation = f.commands.filter((c) => c.id === 1);
  const motors = f.commands.filter((c) => c.id === 2);
  expect(simulation.every((c) => c.topic === SIMULATED_DRIVE_RATE_TEST_TOPIC)).toBe(true);
  expect(motors.every((c) => c.topic === DRIVE_RATE_TEST_TOPIC)).toBe(true);
  expect(motors.map((c) => c.effort)).toEqual(simulation.map((c) => c.effort));
  expect(motors.some((c) => c.effort === 250)).toBe(true);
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

it("measures two USB receivers at 25 Hz with zero effort and identifies the buffered reader", async () => {
  const f = fixture();
  f.robots.forEach((robot) => { robot.transport.runtimeChannel = "usb"; });
  const pending = runDualRateTest(f.fleet, { ...f.options, intervalConfirmed: false, usbSynthetic: true });
  await vi.advanceTimersByTimeAsync(66000);
  const result = await pending;
  expect(result).toMatchObject({ status: "complete", syntheticTransport: "usb", plannedTotal: 3000 });
  for (const robot of result.robots) {
    expect(robot.intervalVerification).toBe("not-applicable-usb");
    expect(robot.driveRole).toBeUndefined();
    expect(robot.receiver?.readerMode).toBe("usb-stdin-buffered");
    expect(robot.summary).toMatchObject({ written: 1500, missingAtReceiver: 0, receiverHzOverScheduledWindow: 25 });
  }
  expect(f.commands).toHaveLength(3000);
  expect(f.commands.every(({ topic, effort, heading }) => topic === RATE_TEST_TOPIC && effort === 0 && heading === 0)).toBe(true);
  f.robots.forEach((robot) => expect(robot.restore).not.toHaveBeenCalled());
});

it.each(["usb", "bluetooth"] as const)("sends five forward and reverse cycles at 25 Hz over %s", async (motionTransport) => {
  const f = fixture();
  if (motionTransport === "usb") f.robots.forEach((r) => { r.transport.runtimeChannel = "usb"; });
  const pending = runDualRateTest(f.fleet, { ...f.options, intervalConfirmed: false, motionTransport });
  await vi.advanceTimersByTimeAsync(25000);
  const result = await pending;
  expect(result.status).toBe("complete");
  expect(result.durationSeconds).toBe(21);
  expect(result.plannedTotal).toBe(1050);
  for (const robot of result.robots) {
    expect(robot.driveRole).toBe("motors");
    expect(robot.summary?.appliedHzOverScheduledWindow).toBe(25);
    expect(robot.summary?.appliedHzOverMovementStages).toBe(25);
    expect(robot.receiver?.motion).toEqual({ appliedForward: 125, appliedReverse: 125 });
    const writes = f.commands.filter((c) => c.id === robot.robotId);
    expect(writes).toHaveLength(525);
    expect(writes.every((c) => c.topic === DUAL_MOTION_RATE_TEST_TOPIC && c.heading === 0)).toBe(true);
    const forward = writes.slice(25, 50).map((c) => c.effort);
    expect(forward.every((effort) => effort > 0 && effort <= 250)).toBe(true);
    const rest = Array<number>(25).fill(0);
    const cycle = [...forward, ...rest, ...forward.map((effort) => -effort), ...rest];
    expect(writes.map((c) => c.effort)).toEqual([...rest, ...Array.from({ length: 5 }, () => cycle).flat()]);
  }
  if (motionTransport === "usb") f.robots.forEach((r) => expect(r.restore).not.toHaveBeenCalled());
});
it("does not send movement samples when a receiver reports the old one-cycle revision", async () => {
  const f = fixture(3, true);
  const pending = runDualRateTest(f.fleet, { ...f.options, motionTransport: "bluetooth" });
  await vi.advanceTimersByTimeAsync(12000);
  const result = await pending;
  expect(result.status).toBe("error");
  expect(result.robots.some((r) => r.error?.includes("revision 11"))).toBe(true);
  expect(f.commands).toHaveLength(0);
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
