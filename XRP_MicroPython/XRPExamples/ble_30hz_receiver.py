"""Finite receiver for the IDE's synthetic and opt-in single-XRP drive tests.

Requires the optional stream-read budget in MultiAgentLib/transport.py.
The default synthetic mode leaves the motors untouched.
Arrival timing uses the robot's clock, not unsynchronised laptop timestamps.
"""
import math
import struct
import os
from MultiAgentLib.transport import MultiAgentTransport

# Opt-in only for this finite experiment. False reproduces the revision-5 path.
USE_BUFFERED_BLE_READER = True
USE_BUFFERED_USB_READER = True
ENABLE_DRIVE_TEST = False
SIMULATE_DRIVE_TEST = False
ENABLE_DUAL_MOTION_TEST = False

TOPIC = 0x7F30
DRIVE_TOPIC = 0x7F32
SIMULATED_DRIVE_TOPIC = 0x7F33
# Match the timed motion topic and schedule in rateTestProtocol.ts.
DUAL_MOTION_TOPIC = 0x7F36
MOTION_CYCLES = 5
MOTION_CYCLE_SECONDS = 4
MOTION_SECONDS = 1 + MOTION_CYCLES * MOTION_CYCLE_SECONDS
DRIVE_HZ = 25
DRIVE_WATCHDOG_MS = 200
DRIVE_ARM_MS = 5000
DRIVE_MAX_EFFORT = 250
STOP_COMMAND, COMMAND_TIMEOUT, WINDOW_ENDED, MOTOR_ERROR = 1, 2, 3, 4
VERSION = 1
START, SAMPLE, STOP, REPORT, CANCEL, BUSY = 1, 2, 3, 4, 5, 6
MAX_SAMPLES = 1800
DIAGNOSTIC_KEYS = ("streamBytes", "readCalls", "readUs", "decodedFrames", "decodeUs",
                   "transportUs", "nodePollCalls", "nodePollUs", "nodePollMaxUs",
                   "loopGapMaxUs", "droppedChunks", "handlerUs", "writeUs")
RECEIVER_REVISION = 11
USB_STDIN, USB_BUFFERED_STDIN = 3, 4
USB_READ_BYTES, USB_READ_BUDGET_US = 128, 6000
READER_NAMES = ("stdin-bytewise", "ble-uart-buffered-32", "ble-data", "usb-stdin", "usb-stdin-buffered")


class ReceiveDiagnostics:
    """Nested durations overlap. No printing or per-packet reports."""
    def __init__(self, clock, difference):
        self.clock, self.difference = clock, difference
        self.reset()

    def reset(self):
        self.values = dict((key, 0) for key in DIAGNOSTIC_KEYS)
        self.last_loop = None

    def elapsed(self, start):
        return max(0, self.difference(self.clock(), start))

    def snapshot(self):
        return struct.pack("<13I", *(min(0xFFFFFFFF, self.values[key]) for key in DIAGNOSTIC_KEYS))


class MeasuredReader:
    def __init__(self, reader, diagnostics):
        self.reader, self.diagnostics = reader, diagnostics

    def read(self, size):
        d = self.diagnostics
        start = d.clock()
        d.values["readCalls"] += 1
        try:
            value = self.reader.read(size)
            if value:
                d.values["streamBytes"] += len(value)
            return value
        finally:
            d.values["readUs"] += d.elapsed(start)


def existing_ble_uart(dupterm=None):
    """Inspect the existing terminal, restoring it before any validation/work.

    The XRP 1.25 BLEUART has a Python bytearray buffer and bounded slicing read.
    Do not import blerepl (which would create another BLE owner), replace its
    IRQ handler, or leave its dupterm detached. Unknown implementations fail.
    """
    duplicate = os.dupterm if dupterm is None else dupterm
    stream = None
    try:
        stream = duplicate(None, 0)
    finally:
        if stream is not None:
            duplicate(stream, 0)
    uart = getattr(stream, "_uart", None)
    if (type(stream).__name__ != "BLEUARTStream" or type(uart).__name__ != "BLEUART" or
            not isinstance(getattr(uart, "_rx_buffer", None), bytearray) or
            not callable(getattr(uart, "any", None)) or
            not callable(getattr(uart, "read", None))):
        raise RuntimeError("No compatible existing BLE UART buffer. Set USE_BUFFERED_BLE_READER = False for the stdin baseline.")
    return uart


class PollBudgetTransport(MultiAgentTransport):
    """Yield back to node/receiver housekeeping even under continuous RX."""
    def __init__(self, writer=None, diagnostics=None, buffered_ble=False, buffered_usb=False):
        self.diagnostics = diagnostics
        self.buffered_ble = buffered_ble
        self.buffered_usb = buffered_usb
        self._direct_uart = None
        self.reader_mode_id = 0
        try:
            super().__init__(writer=writer, maximum_stream_read_attempts=32)
        except TypeError:
            raise RuntimeError("Update /lib/MultiAgentLib/transport.py for RATE_TEST_REVISION 3")
        self._remaining = 0

    def attach_existing_stream(self, transport_name):
        super().attach_existing_stream(transport_name)
        if transport_name == "USB":
            self.reader_mode_id = USB_BUFFERED_STDIN if self.buffered_usb else USB_STDIN
            if self.buffered_usb:
                self._usb_readinto = getattr(self._usb_reader, "readinto", None)
                self._usb_ipoll = getattr(self._usb_poller, "ipoll", None)
                self._usb_byte = bytearray(1)
                self._usb_batch = bytearray(USB_READ_BYTES)
        elif self.buffered_ble:
            self._direct_uart = existing_ble_uart()
            self.reader_mode_id = 1
        if self.diagnostics is not None and self.reader_mode_id != USB_BUFFERED_STDIN:
            self._usb_reader = MeasuredReader(self._usb_reader, self.diagnostics)

    def attach_existing_ble(self):
        super().attach_existing_ble()
        if self._usb_reader is None:
            # Native DATA already bypasses stdin; do not relabel it as buffered UART.
            self.reader_mode_id = 2

    def _read_buffered_ble(self):
        if self._chunks:
            return self._chunks.pop(0)
        available = self._direct_uart.any()
        if available:
            # At most the same 32-byte budget as baseline; never ask for bytes
            # not already present. No sys.stdin poll/read or second RX consumer.
            d = self.diagnostics
            start = d.clock() if d is not None else 0
            if d is not None:
                d.values["readCalls"] += 1
            try:
                data = self._direct_uart.read(min(available, 32))
                if d is not None and data:
                    d.values["streamBytes"] += len(data)
            finally:
                if d is not None:
                    d.values["readUs"] += d.elapsed(start)
            if data:
                # ASCII framing cannot contain a raw Ctrl+C; preserve interruption.
                # The firmware still owns its stop marker and BLE IRQ/reset path.
                if b"\x03" in data:
                    raise KeyboardInterrupt
                try:
                    self._usb_text_buffer += data.decode("ascii")
                except UnicodeError:
                    raise RuntimeError("Non-ASCII data in buffered BLE experiment")
        self._decode_usb_frames()
        if self._chunks:
            return self._chunks.pop(0)
        return None

    def _usb_input_ready(self):
        events = self._usb_poller.poll(0) if self._usb_ipoll is None else self._usb_ipoll(0)
        for event in events:
            return bool(event[1] & 1)  # POLLIN for the registered stdin
        return False

    def _read_buffered_usb(self):
        if self._chunks:
            return self._chunks.pop(0)
        d = self.diagnostics
        used = calls = stream_bytes = read_us = 0
        while self._usb_remaining > 0:
            if d is not None and d.elapsed(self._usb_poll_start) >= USB_READ_BUDGET_US:
                break
            if not self._usb_input_ready():
                break
            self._usb_remaining -= 1
            calls += 1
            start = d.clock() if d is not None else 0
            try:
                # A ready stdin guarantees only one byte. A longer read can
                # wait for future input on RP2, including between commands.
                if self._usb_readinto is not None:
                    if not self._usb_readinto(self._usb_byte):
                        break
                    value = self._usb_byte[0]
                else:
                    raw = self._usb_reader.read(1)
                    if not raw:
                        break
                    value = ord(raw) if isinstance(raw, str) else raw[0]
            except UnicodeError:
                continue
            finally:
                if d is not None:
                    read_us += d.elapsed(start)
            stream_bytes += 1
            if value == 3:
                raise KeyboardInterrupt
            if value < 128:
                self._usb_batch[used] = value
                used += 1
        if d is not None:
            d.values["readCalls"] += calls
            d.values["streamBytes"] += stream_bytes
            d.values["readUs"] += read_us
        if used:
            self._usb_text_buffer += bytes(self._usb_batch[:used]).decode("ascii")
            self._decode_usb_frames()
        return self._chunks.pop(0) if self._chunks else None

    def _on_data_irq(self, data):
        if self.diagnostics is not None:
            self.diagnostics.values["decodedFrames"] += 1
            if len(self._chunks) >= self._maximum_chunks:
                self.diagnostics.values["droppedChunks"] += 1
        super()._on_data_irq(data)

    def _decode_usb_frames(self):
        d = self.diagnostics
        if d is None:
            return super()._decode_usb_frames()
        start = d.clock()
        try:
            return super()._decode_usb_frames()
        finally:
            d.values["decodeUs"] += d.elapsed(start)

    def write(self, data):
        d = self.diagnostics
        if d is None:
            return super().write(data)
        start = d.clock()
        try:
            return super().write(data)
        finally:
            d.values["writeUs"] += d.elapsed(start)

    def begin_poll(self):
        self._remaining = 4
        if self.reader_mode_id == USB_BUFFERED_STDIN:
            self._usb_remaining = USB_READ_BYTES
            self._usb_poll_start = self.diagnostics.clock() if self.diagnostics is not None else 0

    def read_available(self):
        if self._remaining <= 0:
            return None
        self._remaining -= 1
        if self.reader_mode_id == USB_BUFFERED_STDIN:
            read = self._read_buffered_usb
        elif self._direct_uart is not None:
            read = self._read_buffered_ble
        else:
            read = super().read_available
        d = self.diagnostics
        if d is None:
            return read()
        start = d.clock()
        try:
            return read()
        finally:
            d.values["transportUs"] += d.elapsed(start)


def timed_motion_effort(sequence):
    second, step = divmod(sequence, DRIVE_HZ)
    if not 1 <= second < MOTION_SECONDS:
        return 0
    phase = (second - 1) % MOTION_CYCLE_SECONDS
    ramp = 50 * min(5, step + 1, DRIVE_HZ - step)
    return ramp if phase == 0 else -ramp if phase == 2 else 0


class RateReceiver:
    def __init__(self, send, now, difference, diagnostics=None, reader_mode=None,
                 drive=None, simulate_drive=False, timed_motion=False):
        if drive is not None and simulate_drive:
            raise ValueError("Choose either motors or simulation")
        if timed_motion and drive is None:
            raise ValueError("Timed motion requires motors")
        self.reader_mode = reader_mode
        self.diagnostics = diagnostics
        self.send = send
        self.now = now
        self.difference = difference
        self.run_id = None
        self.phase = 0
        self.drive = drive
        self.simulate_drive = simulate_drive
        self.is_drive_test = drive is not None or simulate_drive
        self.timed_motion = timed_motion

    def handle(self, payload):
        data = bytes(payload)
        if len(data) < 6 or data[0] != VERSION:
            return
        op = data[1]
        run_id = struct.unpack("<I", data[2:6])[0]
        if op == START:
            if len(data) != 10:
                return
            hz, seconds = struct.unpack("<HH", data[6:])
            rates = (DRIVE_HZ,) if self.is_drive_test else (5, 10, 25, 30)
            if hz not in rates or not 1 <= seconds <= 60:
                return
            if self.timed_motion and seconds != MOTION_SECONDS:
                return
            if run_id == self.run_id:
                self.report()
                return
            if self.phase == 2:
                try:
                    self.send(struct.pack("<BBI", VERSION, BUSY, run_id))
                except (OSError, RuntimeError):
                    pass
                return
            # A previous failed setup may be armed but has received no samples.
            # Replacing only that idle reservation cannot erase measured data.
            self.run_id = run_id
            self.run_reader_mode = None if self.reader_mode is None else self.reader_mode()
            if self.diagnostics is not None:
                self.diagnostics.reset()
            self.final_diagnostics = b""
            self.duration_ms = seconds * 1000
            self.total = hz * seconds
            self.seen = bytearray((self.total + 7) // 8)
            self.gaps = bytearray((self.total - 1) * 2)
            self.received = self.within = self.duplicates = self.out_of_order = self.invalid = 0
            self.last_sequence = 65535
            self.highest_sequence = -1
            self.first = self.last = None
            self.last_offset = self.max_gap = 0
            self.armed_at = self.last_report = self.now()
            self.report_pending = False
            self.final_repeats_remaining = 0
            self.final_elapsed_ms = None
            self.applied = self.applied_within = self.max_apply_gap = 0
            self.last_apply = None
            self.stop_reason = 0
            self.stop_delay = 65535
            self.simulated_effort = 0
            self.applied_forward = self.applied_reverse = 0
            self.phase = 1
            self.report()
            return
        if run_id != self.run_id:
            return
        if op in (STOP, CANCEL) and len(data) == 6:
            self.finish(STOP_COMMAND)
            return
        if op != SAMPLE or self.phase not in (1, 2):
            return
        if len(data) != 12:
            self.invalid = min(65535, self.invalid + 1)
            return
        sequence, effort, turn = struct.unpack("<Hhh", data[6:])
        max_effort = DRIVE_MAX_EFFORT if self.is_drive_test else 0
        valid_effort = effort == timed_motion_effort(sequence) if self.timed_motion else 0 <= effort <= max_effort
        if sequence >= self.total or turn != 0 or not valid_effort:
            self.invalid = min(65535, self.invalid + 1)
            return
        now = self.now()
        if self.is_drive_test and self.check_drive_deadlines(now):
            return
        byte, bit = sequence // 8, 1 << (sequence % 8)
        if self.seen[byte] & bit:
            self.duplicates = min(65535, self.duplicates + 1)
            return
        self.seen[byte] |= bit
        if self.first is None:
            self.first = now
            self.phase = 2
        offset = max(0, self.difference(now, self.first))
        if self.last is not None:
            gap = max(0, self.difference(now, self.last))
            self.max_gap = max(self.max_gap, gap)
            struct.pack_into("<H", self.gaps, (self.received - 1) * 2, min(65534, gap))
        self.last = now
        self.last_offset = offset
        self.received += 1
        if offset < self.duration_ms:
            self.within += 1
        out_of_order = sequence < self.highest_sequence
        if out_of_order:
            self.out_of_order += 1
        self.highest_sequence = max(self.highest_sequence, sequence)
        self.last_sequence = sequence
        if self.is_drive_test and not out_of_order:
            try:
                if self.simulate_drive:
                    self.simulated_effort = effort
                else:
                    self.drive.set_effort(effort / 1000, effort / 1000)
            except Exception:
                self.finish(MOTOR_ERROR)
                return
            applied_at = self.now()
            if self.last_apply is not None:
                self.max_apply_gap = max(self.max_apply_gap, self.difference(applied_at, self.last_apply))
            self.last_apply = applied_at
            self.applied += 1
            if self.difference(applied_at, self.first) < self.duration_ms:
                self.applied_within += 1
                if self.timed_motion:
                    self.applied_forward += effort > 0
                    self.applied_reverse += effort < 0

    def check_drive_deadlines(self, now):
        if self.first is None:
            if self.difference(now, self.armed_at) < DRIVE_ARM_MS:
                return False
            self.finish(WINDOW_ENDED)
        elif self.difference(now, self.first) >= self.duration_ms:
            self.finish(WINDOW_ENDED)
        elif self.drive is not None and self.last_apply is not None and self.difference(now, self.last_apply) >= DRIVE_WATCHDOG_MS:
            self.finish(COMMAND_TIMEOUT)
        else:
            return False
        return True

    def finish(self, stop_reason=0):
        if self.phase != 3:
            if self.simulate_drive:
                self.simulated_effort = 0
                self.stop_reason = stop_reason
            if self.drive is not None:
                self.stop_reason = stop_reason
                try:
                    self.drive.stop()
                except Exception:
                    self.stop_reason = MOTOR_ERROR
                else:
                    if self.last_apply is not None:
                        self.stop_delay = min(65534, max(0, self.difference(self.now(), self.last_apply)))
            self.final_elapsed_ms = 0 if self.first is None else max(0, self.difference(self.now(), self.first))
            self.phase = 3
            self.final_repeats_remaining = 3
            self.final_diagnostics = b"" if self.diagnostics is None else self.diagnostics.snapshot()
        self.report()

    def report(self):
        if self.run_id is None:
            return
        elapsed = (self.final_elapsed_ms if self.phase == 3 else
                   0 if self.first is None else max(0, self.difference(self.now(), self.first)))
        p95 = 65535
        if self.phase == 3 and self.received > 1:
            gaps = sorted(struct.unpack_from("<H", self.gaps, index * 2)[0]
                          for index in range(self.received - 1))
            p95 = gaps[max(0, int(math.ceil(len(gaps) * 0.95)) - 1)]
        packet = struct.pack(
            "<BBIBHHHHHHIIIHH", VERSION, REPORT, self.run_id, self.phase,
            self.received, self.within, self.duplicates, self.out_of_order,
            self.invalid, self.last_sequence, elapsed, self.last_offset,
            self.max_gap, p95, self.received - self.within,
        )
        if self.phase == 3:
            packet += self.final_diagnostics
        if self.run_reader_mode is not None:
            packet += bytes((RECEIVER_REVISION, self.run_reader_mode))
        if self.is_drive_test:
            packet += struct.pack("<HHIBH", self.applied, self.applied_within, self.max_apply_gap,
                                  self.stop_reason, self.stop_delay)
        if self.timed_motion:
            packet += struct.pack("<HH", self.applied_forward, self.applied_reverse)
        try:
            self.send(packet)
            self.report_pending = False
        except (OSError, RuntimeError):
            # A busy indication must not terminate reception or spin in the loop.
            self.report_pending = True
        self.last_report = self.now()

    def poll(self):
        if self.phase == 3:
            # A successful write is not proof that the final report arrived.
            # Repeat the frozen snapshot three times, then become silent.
            if self.final_repeats_remaining > 0 and self.difference(self.now(), self.last_report) >= 1000:
                self.final_repeats_remaining -= 1
                self.report()
            return
        if self.phase not in (1, 2):
            return
        now = self.now()
        if self.is_drive_test and self.check_drive_deadlines(now):
            return
        # Cancellation/lost STOP never leaves an indefinitely active experiment.
        if self.difference(now, self.armed_at) >= self.duration_ms + 15000:
            self.finish(WINDOW_ENDED)
        elif self.difference(now, self.last_report) >= 1000:
            self.report()


def main():
    import machine
    import time
    import ubinascii
    from MultiAgentLib.node import MultiAgentNode

    diagnostics = ReceiveDiagnostics(time.ticks_us, time.ticks_diff)
    transport = PollBudgetTransport(diagnostics=diagnostics, buffered_ble=USE_BUFFERED_BLE_READER,
                                    buffered_usb=USE_BUFFERED_USB_READER)
    node = MultiAgentNode(ubinascii.hexlify(machine.unique_id()).decode(), transport=transport)
    if sum((ENABLE_DRIVE_TEST, SIMULATE_DRIVE_TEST, ENABLE_DUAL_MOTION_TEST)) > 1:
        raise ValueError("Enable only one drive test mode")
    drive = None
    topic = (DUAL_MOTION_TOPIC if ENABLE_DUAL_MOTION_TEST else DRIVE_TOPIC if ENABLE_DRIVE_TEST
             else SIMULATED_DRIVE_TOPIC if SIMULATE_DRIVE_TEST else TOPIC)
    if ENABLE_DRIVE_TEST or ENABLE_DUAL_MOTION_TEST:
        from XRPLib.differential_drive import DifferentialDrive
        drive = DifferentialDrive.get_default_differential_drive()
        drive.stop()
    receiver = RateReceiver(lambda payload: node.send(0, topic, payload, ttl_ms=3000), time.ticks_ms, time.ticks_diff,
                            diagnostics, lambda: transport.reader_mode_id, drive=drive,
                            simulate_drive=SIMULATE_DRIVE_TEST, timed_motion=ENABLE_DUAL_MOTION_TEST)

    def on_message(message):
        if message.source_robot_id == 0 and message.target_robot_id == node.robot_id and message.flags == 0:
            start = diagnostics.clock()
            try:
                receiver.handle(message.payload)
            finally:
                diagnostics.values["handlerUs"] += diagnostics.elapsed(start)

    node.on_topic(topic, on_message)
    brake_settings = (drive.left_motor.brake_at_zero, drive.right_motor.brake_at_zero) if ENABLE_DUAL_MOTION_TEST else None
    try:
        if brake_settings is not None:
            drive.set_zero_effort_behavior(True)
        run_receiver(node, transport, diagnostics, receiver, time)
    finally:
        if drive is not None:
            try:
                drive.stop()
            finally:
                if brake_settings is not None:
                    drive.left_motor.set_zero_effort_behavior(brake_settings[0])
                    drive.right_motor.set_zero_effort_behavior(brake_settings[1])


def run_receiver(node, transport, diagnostics, receiver, time):
    node.start()
    started = time.ticks_ms()
    ready_at = None
    printed_simulation_run = None
    while True:
        if receiver.is_drive_test and receiver.phase in (1, 2):
            receiver.check_drive_deadlines(time.ticks_ms())
        start = diagnostics.clock()
        if diagnostics.last_loop is not None:
            diagnostics.values["loopGapMaxUs"] = max(diagnostics.values["loopGapMaxUs"], diagnostics.difference(start, diagnostics.last_loop))
        diagnostics.last_loop = start
        transport.begin_poll()
        node.poll()
        elapsed = diagnostics.elapsed(start)
        diagnostics.values["nodePollCalls"] += 1
        diagnostics.values["nodePollUs"] += elapsed
        diagnostics.values["nodePollMaxUs"] = max(diagnostics.values["nodePollMaxUs"], elapsed)
        while node.receive() is not None:
            pass
        receiver.poll()
        if receiver.simulate_drive and receiver.phase == 3 and receiver.run_id != printed_simulation_run:
            printed_simulation_run = receiver.run_id
            print("SIMULATION_RESULT:", receiver.run_id, receiver.within, "received;",
                  receiver.applied_within, "processed in window")
        now = time.ticks_ms()
        if ready_at is None:
            if node.ready:
                ready_at = now
                if receiver.timed_motion:
                    print("DUAL_MOTION_READY:", node.robot_id)
                elif receiver.simulate_drive:
                    print("DRIVE_SIMULATION_READY:", node.robot_id)
                    print("DRIVE_SIMULATION_WINDOW: 5 minutes; 25 Hz; no motors")
                elif receiver.drive is not None:
                    print("DRIVE_RATE_READY:", node.robot_id)
                    print("DRIVE_RATE_WINDOW: 5 minutes; 25 Hz; watchdog 200 ms")
                else:
                    print("RATE_TEST_READY:", node.robot_id)
                    print("RATE_TEST_WINDOW: 5 minutes; no motor commands; Python backend")
                print("RATE_TEST_REVISION:", RECEIVER_REVISION)
                print("RATE_TEST_READER:", READER_NAMES[transport.reader_mode_id])
            elif time.ticks_diff(now, started) > 15000:
                raise RuntimeError("Team handshake timed out")
        elif time.ticks_diff(now, ready_at) >= 300000:
            print("RATE_TEST_WINDOW_FINISHED")
            break
        time.sleep_ms(1 if transport.reader_mode_id == USB_BUFFERED_STDIN else 5)


if __name__ == "__main__":
    main()
