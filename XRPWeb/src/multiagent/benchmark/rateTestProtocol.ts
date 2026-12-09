// Private experiment topic, deliberately separate from drive and classroom messages.
export const RATE_TEST_TOPIC = 0x7f30;
export const DRIVE_RATE_TEST_TOPIC = 0x7f32;
export const SIMULATED_DRIVE_RATE_TEST_TOPIC = 0x7f33;
export const DUAL_MOTION_RATE_TEST_TOPIC = 0x7f36;
export const DRIVE_RATE_HZ = 25;
export const MOTION_CYCLES = 5;
const MOTION_CYCLE_SECONDS = 4;
export const DUAL_MOTION_SECONDS = 1 + MOTION_CYCLES * MOTION_CYCLE_SECONDS;
export const MOTION_ACTIVE_SECONDS = MOTION_CYCLES * 2;
export const MOTION_RECEIVER_REVISION = 11;
export const DRIVE_RATE_WATCHDOG_MS = 200;
export const RATE_TEST_HZ = 30;
export const RATE_TEST_RATES = [5, 10, 25, 30] as const;
// Cumulative robot-clock microseconds; nested stages overlap, do not sum them.
export const RATE_DIAGNOSTIC_KEYS = ["streamBytes", "readCalls", "readUs", "decodedFrames", "decodeUs", "transportUs", "nodePollCalls", "nodePollUs", "nodePollMaxUs", "loopGapMaxUs", "droppedChunks", "handlerUs", "writeUs"] as const;
export type RateDiagnostics = Record<typeof RATE_DIAGNOSTIC_KEYS[number], number>;
const READER_MODES = ["stdin-bytewise", "ble-uart-buffered-32", "ble-data", "usb-stdin", "usb-stdin-buffered"] as const;
const DRIVE_STOP_REASONS = ["none", "stop-command", "command-timeout", "window-ended", "motor-error"] as const;
export const RATE_TEST_VERSION = 1;
export const RateTestOp = { START: 1, SAMPLE: 2, STOP: 3, REPORT: 4, CANCEL: 5, BUSY: 6 } as const;

export interface RateReceiverReport {
  runId: number;
  phase: "armed" | "receiving" | "final";
  received: number;
  withinWindow: number;
  duplicates: number;
  outOfOrder: number;
  invalid: number;
  lastSequence: number | null;
  elapsedMs: number;
  lastArrivalMs: number;
  maxGapMs: number;
  p95GapMs: number | null;
  afterWindow: number;
  diagnostics?: RateDiagnostics;
  receiverRevision?: number;
  readerMode?: typeof READER_MODES[number];
  drive?: {
    applied: number;
    appliedWithinWindow: number;
    maxApplyGapMs: number;
    stopReason: typeof DRIVE_STOP_REASONS[number];
    stoppedAfterLastApplyMs: number | null;
  };
  motion?: { appliedForward: number; appliedReverse: number };
}

/** Match timed_motion_effort in ble_30hz_receiver.py. */
export function timedMotionEffort(sequence: number): number {
  const second = Math.floor(sequence / DRIVE_RATE_HZ);
  if (second < 1 || second >= DUAL_MOTION_SECONDS) return 0;
  const phase = (second - 1) % MOTION_CYCLE_SECONDS;
  const step = sequence % DRIVE_RATE_HZ;
  const ramp = 50 * Math.min(5, step + 1, DRIVE_RATE_HZ - step);
  if (phase === 0) return ramp;
  if (phase === 2) return -ramp;
  return 0;
}

// One second at rest at each end. In between, alternate one second of
// forward effort with one second at rest, ramping up and down over 5 slots.
export function driveTestEffort(sequence: number, totalSlots: number): number {
  if (sequence < DRIVE_RATE_HZ || sequence >= totalSlots - DRIVE_RATE_HZ) return 0;
  const step = (sequence - DRIVE_RATE_HZ) % (DRIVE_RATE_HZ * 2);
  return step < DRIVE_RATE_HZ ? 50 * Math.min(5, step + 1, DRIVE_RATE_HZ - step) : 0;
}

export function rateCommand(op: number, runId: number, sequenceOrSeconds = 0, hz = RATE_TEST_HZ, effort = 0, turn = 0): Uint8Array {
  const bytes = new Uint8Array(op === RateTestOp.START ? 10 : op === RateTestOp.SAMPLE ? 12 : 6);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, RATE_TEST_VERSION);
  view.setUint8(1, op);
  view.setUint32(2, runId, true);
  if (op === RateTestOp.START) {
    view.setUint16(6, hz, true);
    view.setUint16(8, sequenceOrSeconds, true);
  } else if (op === RateTestOp.SAMPLE) {
    view.setUint16(6, sequenceOrSeconds, true);
    view.setInt16(8, effort, true);
    view.setInt16(10, turn, true);
  }
  return bytes;
}

export function decodeRateReport(bytes: Uint8Array, driveMode = false, motionMode = false): RateReceiverReport | undefined {
  const baseLength = bytes.length - (driveMode ? 11 : 0) - (motionMode ? 4 : 0);
  const diagnosticLength = 35 + RATE_DIAGNOSTIC_KEYS.length * 4;
  const hasMetadata = baseLength === 37 || baseLength === diagnosticLength + 2;
  const hasDiagnostics = baseLength === diagnosticLength || baseLength === diagnosticLength + 2;
  if ((!hasMetadata && baseLength !== 35 && !hasDiagnostics) || bytes[0] !== RATE_TEST_VERSION || bytes[1] !== RateTestOp.REPORT) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const phase = ["armed", "receiving", "final"][bytes[6] - 1] as RateReceiverReport["phase"] | undefined;
  if (!phase) return;
  if (hasDiagnostics && phase !== "final") return;
  const metadataOffset = hasDiagnostics ? diagnosticLength : 35;
  const receiverRevision = hasMetadata ? bytes[metadataOffset] : undefined;
  const readerMode = hasMetadata ? READER_MODES[bytes[metadataOffset + 1]] : undefined;
  if (hasMetadata && (!readerMode || receiverRevision === undefined || receiverRevision < 6 || receiverRevision > MOTION_RECEIVER_REVISION
    || (receiverRevision < 8 && readerMode === "usb-stdin-buffered"))) return;
  if (motionMode && receiverRevision !== MOTION_RECEIVER_REVISION) return;
  const diagnostics = hasDiagnostics ? Object.fromEntries(RATE_DIAGNOSTIC_KEYS.map((key, i) => [key, view.getUint32(35 + i * 4, true)])) as RateDiagnostics : undefined;
  const received = view.getUint16(7, true), withinWindow = view.getUint16(9, true);
  const afterWindow = view.getUint16(33, true), lastSequence = view.getUint16(17, true);
  if (received > 1800 || withinWindow + afterWindow !== received || (lastSequence !== 65535 && lastSequence >= 1800)) return;
  let drive: RateReceiverReport["drive"];
  if (driveMode) {
    const applied = view.getUint16(baseLength, true), appliedWithinWindow = view.getUint16(baseLength + 2, true);
    const stopReason = DRIVE_STOP_REASONS[bytes[baseLength + 8]];
    const stopDelay = view.getUint16(baseLength + 9, true);
    if (!stopReason || applied > received || appliedWithinWindow > Math.min(withinWindow, applied)) return;
    drive = { applied, appliedWithinWindow, maxApplyGapMs: view.getUint32(baseLength + 4, true),
      stopReason, stoppedAfterLastApplyMs: stopDelay === 65535 ? null : stopDelay };
  }
  const gap = view.getUint16(31, true);
  let motion: RateReceiverReport["motion"];
  if (motionMode) {
    const appliedForward = view.getUint16(baseLength + 11, true);
    const appliedReverse = view.getUint16(baseLength + 13, true);
    const plannedPerDirection = MOTION_CYCLES * DRIVE_RATE_HZ;
    if (appliedForward > plannedPerDirection || appliedReverse > plannedPerDirection
      || appliedForward + appliedReverse > (drive?.appliedWithinWindow ?? 0)) return;
    motion = { appliedForward, appliedReverse };
  }
  return {
    runId: view.getUint32(2, true), phase, received, withinWindow,
    duplicates: view.getUint16(11, true), outOfOrder: view.getUint16(13, true), invalid: view.getUint16(15, true),
    lastSequence: lastSequence === 65535 ? null : lastSequence,
    elapsedMs: view.getUint32(19, true), lastArrivalMs: view.getUint32(23, true), maxGapMs: view.getUint32(27, true),
    p95GapMs: gap === 65535 ? null : gap, afterWindow, diagnostics, receiverRevision, readerMode,
    ...(drive ? { drive } : {}),
    ...(motion ? { motion } : {}),
  };
}
