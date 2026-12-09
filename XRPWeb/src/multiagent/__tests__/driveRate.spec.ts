import { afterEach, expect, it, vi } from "vitest";
import { runSustainedRateTest } from "../benchmark/SustainedRateTest";
import { DRIVE_RATE_TEST_TOPIC, RateTestOp } from "../benchmark/rateTestProtocol";
import type { RobotFleetManager } from "../fleet/RobotFleetManager";
import type { MultiAgentMessage } from "../protocol/message";

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

it("sends drive samples on the private topic and reports successful applications separately", async () => {
  vi.useFakeTimers();
  vi.spyOn(performance, "now").mockImplementation(() => Date.now());
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  let listener: ((message: MultiAgentMessage) => void) | undefined;
  let count = 0;
  const efforts: number[] = [];
  const robot = {
    sessionId: "one", robotId: 1, state: "ready", alias: "XRP",
    transport: { runtimeChannel: "ble-data", isConnected: () => true },
    nextSequence: () => 1,
    async send(message: MultiAgentMessage) {
      expect(message.topicId).toBe(DRIVE_RATE_TEST_TOPIC);
      const packet = message.applicationPayload;
      const view = new DataView(packet.buffer);
      const emit = (phase: number) => {
        const report = new Uint8Array(48);
        const fields = new DataView(report.buffer);
        report.set([1, RateTestOp.REPORT]);
        fields.setUint32(2, view.getUint32(2, true), true);
        report[6] = phase;
        fields.setUint16(7, count, true);
        fields.setUint16(9, count, true);
        fields.setUint16(17, count ? count - 1 : 65535, true);
        report.set([7, 2], 35);
        fields.setUint16(37, Math.max(0, count - 1), true);
        fields.setUint16(39, Math.max(0, count - 1), true);
        report[45] = phase === 3 ? 1 : 0;
        fields.setUint16(46, phase === 3 ? 40 : 65535, true);
        listener?.({ ...message, sourceRobotId: 1, targetRobotId: 0, applicationPayload: report });
      };
      if (packet[1] === RateTestOp.START) emit(1);
      if (packet[1] === RateTestOp.SAMPLE) {
        efforts.push(view.getInt16(8, true));
        count++;
        if (count % 25 === 0) emit(2);
      }
      if (packet[1] === RateTestOp.STOP) emit(3);
    },
  };
  const fleet = {
    getReadySessions: () => [robot],
    getSessionByRobotId: () => robot,
    pauseAutomaticPings: () => () => {},
    onTopic: (topic: number, callback: typeof listener) => {
      expect(topic).toBe(DRIVE_RATE_TEST_TOPIC);
      listener = callback;
      return () => { listener = undefined; };
    },
  } as unknown as RobotFleetManager;
  const pending = runSustainedRateTest(fleet, {
    robotId: 1, signal: new AbortController().signal, durationSeconds: 3,
    driveTest: true, intervalConfirmed: true, uartWithoutResponse: false, onProgress: () => {},
  });
  await vi.advanceTimersByTimeAsync(6000);
  const result = await pending;
  expect(result.status).toBe("complete");
  expect(result.summary).toMatchObject({ written: 75, receiverHzOverScheduledWindow: 25, appliedHzOverScheduledWindow: 74 / 3 });
  expect(efforts.slice(0, 25).every((effort) => effort === 0)).toBe(true);
  expect(efforts.slice(50).every((effort) => effort === 0)).toBe(true);
  expect(Math.max(...efforts)).toBe(250);
  expect(listener).toBeUndefined();
});
