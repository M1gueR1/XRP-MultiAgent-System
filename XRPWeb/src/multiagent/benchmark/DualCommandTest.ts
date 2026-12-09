import type { RobotFleetManager } from "../fleet/RobotFleetManager";
import type { RobotSession } from "../fleet/RobotSession";
import { LAPTOP_COORDINATOR_ID, MULTI_AGENT_PROTOCOL_VERSION, MultiAgentMessageKind } from "../protocol/constants";

const TOPIC = 0x7f31;
const VERSION = 1;
const PACKET_BYTES = 7;
const Op = { Prepare: 1, Execute: 2, Ready: 3, Done: 4, WrongRole: 5, Failed: 6 } as const;
const Role = { drive: 1, terminal: 2 } as const;
type CommandRole = keyof typeof Role;
type Target = { session: RobotSession; robotId: number; role: CommandRole };

export interface CommandTestResult {
  alias: string;
  robotId: number;
  role: CommandRole;
  status: "confirmed" | "failed" | "not-sent";
  detail: string;
}

export function isCommandTestBluetooth(channel: string | undefined) {
  return channel === "ble-uart" || channel === "ble-data";
}

function commandPacket(op: number, runId: number, role: CommandRole) {
  const bytes = new Uint8Array(PACKET_BYTES);
  bytes.set([VERSION, op]);
  new DataView(bytes.buffer).setUint32(2, runId, true);
  bytes[6] = Role[role];
  return bytes;
}

function sessionIsCurrent(fleet: RobotFleetManager, target: Target) {
  return fleet.getSessionByRobotId(target.robotId) === target.session
    && target.session.state === "ready" && target.session.transport.isConnected();
}

async function exchange(
  fleet: RobotFleetManager, target: Target, op: typeof Op.Prepare | typeof Op.Execute,
  runId: number, signal: AbortSignal,
): Promise<void> {
  const preparing = op === Op.Prepare;
  let unsubscribe = () => {};
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let abort = () => {};
  try {
    await new Promise<void>((resolve, reject) => {
      abort = () => reject(new Error("Test interrupted."));
      if (signal.aborted) { abort(); return; }
      if (!sessionIsCurrent(fleet, target)) { reject(new Error("XRP connection changed.")); return; }
      signal.addEventListener("abort", abort, { once: true });
      timeout = setTimeout(() => reject(new Error(preparing
        ? "Receiver did not confirm its role. Check the program and terminal."
        : "Execution was not confirmed. Check the XRP before retrying.")), preparing ? 2400 : 4000);
      unsubscribe = fleet.onTopic(TOPIC, (message) => {
        const packet = message.applicationPayload;
        if (message.sourceRobotId !== target.robotId || message.targetRobotId !== LAPTOP_COORDINATOR_ID
          || message.messageKind !== MultiAgentMessageKind.DATA || message.flags !== 0
          || packet.length !== PACKET_BYTES || packet[0] !== VERSION
          || new DataView(packet.buffer, packet.byteOffset, packet.byteLength).getUint32(2, true) !== runId
          || !sessionIsCurrent(fleet, target)) return;
        const reply = packet[1];
        if (preparing && reply === Op.WrongRole) {
          reject(new Error("Receiver role does not match. Check ENABLE_MOTORS and the selected XRP."));
        } else if (packet[6] === Role[target.role]) {
          if (!preparing && reply === Op.Failed) reject(new Error("XRP reported an action error. Check its terminal."));
          if (reply === (preparing ? Op.Ready : Op.Done)) resolve();
        }
      });
      void target.session.send({
        protocolVersion: MULTI_AGENT_PROTOCOL_VERSION,
        messageKind: MultiAgentMessageKind.DATA,
        flags: 0,
        sourceRobotId: LAPTOP_COORDINATOR_ID,
        targetRobotId: target.robotId,
        sequence: target.session.nextSequence(),
        topicId: TOPIC,
        ttlMilliseconds: 500,
        applicationPayload: commandPacket(op, runId, target.role),
      }).catch(reject);
    });
  } finally {
    unsubscribe();
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
  }
}

export async function runDualCommandTest(
  fleet: RobotFleetManager, driveSessionId: string, terminalSessionId: string, signal: AbortSignal,
): Promise<{ runId: number; robots: CommandTestResult[] }> {
  const ready = fleet.getReadySessions();
  const drive = ready.find((session) => session.sessionId === driveSessionId);
  const terminal = ready.find((session) => session.sessionId === terminalSessionId);
  if (ready.length !== 2 || !drive || !terminal || drive.robotId === undefined || terminal.robotId === undefined
    || drive.robotId === terminal.robotId || !ready.every((session) => isCommandTestBluetooth(session.transport.runtimeChannel))) {
    throw new Error("Connect and run the command test receiver on exactly two XRP robots over Bluetooth.");
  }

  const targets: Target[] = [
    { session: drive, robotId: drive.robotId, role: "drive" },
    { session: terminal, robotId: terminal.robotId, role: "terminal" },
  ];
  const runId = crypto.getRandomValues(new Uint32Array(1))[0];
  const result = (target: Target, status: CommandTestResult["status"], detail: string): CommandTestResult =>
    ({ alias: target.session.alias, robotId: target.robotId, role: target.role, status, detail });
  const describe = (reason: unknown) => reason instanceof Error ? reason.message : String(reason);
  const preparation = await Promise.allSettled(targets.map((target) => exchange(fleet, target, Op.Prepare, runId, signal)));
  if (signal.aborted || preparation.some((entry) => entry.status === "rejected")
    || fleet.getReadySessions().length !== 2 || targets.some((target) => !sessionIsCurrent(fleet, target))) {
    return { runId, robots: targets.map((target, index) => {
      const entry = preparation[index];
      return result(target, "not-sent", entry.status === "rejected" ? describe(entry.reason) : "Both XRP roles must be ready before sending commands.");
    }) };
  }

  const execution = await Promise.allSettled(targets.map((target) => exchange(fleet, target, Op.Execute, runId, signal)));
  return { runId, robots: targets.map((target, index) => {
    const entry = execution[index];
    if (entry.status === "rejected") return result(target, "failed", describe(entry.reason));
    return result(target, "confirmed", target.role === "drive"
      ? "XRP reports it set motor effort and then commanded a stop."
      : "XRP reports it printed the test number.");
  }) };
}
