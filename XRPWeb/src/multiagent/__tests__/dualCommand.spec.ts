import { expect, it, vi } from "vitest";
import { runDualCommandTest } from "../benchmark/DualCommandTest";
import type { RobotFleetManager } from "../fleet/RobotFleetManager";
import type { MultiAgentMessage } from "../protocol/message";

function fixture({ swapRoles = false, failDrive = false } = {}) {
  const listeners = new Set<(message: MultiAgentMessage) => void>();
  const events: [number, number, number][] = [];
  const robots = [1, 2].map((id) => ({
    robotId: id, alias: `XRP ${id}`, sessionId: `s${id}`, state: "ready",
    transport: { runtimeChannel: id === 1 ? "ble-uart" : "ble-data", isConnected: () => true },
    nextSequence: vi.fn().mockReturnValue(1),
    send: async (message: MultiAgentMessage) => {
      const reply = message.applicationPayload.slice();
      const operation = reply[1];
      const role = swapRoles ? 3 - id : id;
      events.push([message.targetRobotId, operation, reply[6]]);
      reply[1] = operation === 1 ? reply[6] === role ? 3 : 5 : failDrive && id === 1 ? 6 : 4;
      reply[6] = role;
      for (const listener of listeners) listener({
        ...message, sourceRobotId: id, targetRobotId: 0, applicationPayload: reply,
      });
    },
  }));
  const fleet = {
    getReadySessions: () => robots,
    getSessionByRobotId: (id: number) => robots.find((robot) => robot.robotId === id),
    onTopic: (_topic: number, listener: (message: MultiAgentMessage) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as unknown as RobotFleetManager;
  const run = () => runDualCommandTest(fleet, "s1", "s2", new AbortController().signal);
  return { run, events, listeners };
}

it("verifies both receiver roles before sending either action and routes each command once", async () => {
  const { run, events, listeners } = fixture();
  const report = await run();
  expect(events).toEqual([[1, 1, 1], [2, 1, 2], [1, 2, 1], [2, 2, 2]]);
  expect(report.robots.map(({ status }) => status)).toEqual(["confirmed", "confirmed"]);
  expect(listeners.size).toBe(0);
});

it("sends neither action if the motor and terminal roles are swapped", async () => {
  const { run, events } = fixture({ swapRoles: true });
  const report = await run();
  expect(events).toEqual([[1, 1, 1], [2, 1, 2]]);
  expect(report.robots.map(({ status }) => status)).toEqual(["not-sent", "not-sent"]);
});

it("reports a motor action error separately from a confirmed terminal action", async () => {
  const { run, events } = fixture({ failDrive: true });
  const report = await run();
  expect(report.robots.map(({ status }) => status)).toEqual(["failed", "confirmed"]);
  expect(events.filter(([, operation]) => operation === 2)).toHaveLength(2);
});
