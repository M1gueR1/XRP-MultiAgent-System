"""Run on both XRP robots. Set ENABLE_MOTORS to True only on the XRP with motors."""

import struct

ENABLE_MOTORS = False
TOPIC = 0x7F31
VERSION = 1
PREPARE, EXECUTE, READY, DONE, WRONG_ROLE, FAILED = range(1, 7)
DRIVE, TERMINAL = 1, 2
PACKET_FORMAT = "<BBIB"
PACKET_SIZE = struct.calcsize(PACKET_FORMAT)
ARM_WINDOW_MS = 3500
DRIVE_DURATION_MS = 300
DRIVE_EFFORT = 0.25


class CommandReceiver:
    def __init__(self, drive, send, ticks_ms, ticks_diff, sleep_ms, log=print):
        self.drive = drive
        self.role = DRIVE if drive is not None else TERMINAL
        self.send = send
        self.ticks_ms = ticks_ms
        self.ticks_diff = ticks_diff
        self.sleep_ms = sleep_ms
        self.log = log
        self.armed_run = None
        self.armed_at = 0
        self.last_executed_run = None

    def report(self, operation, run_id):
        try:
            self.send(struct.pack(PACKET_FORMAT, VERSION, operation, run_id, self.role))
        except (OSError, RuntimeError) as error:
            self.log("COMMAND_TEST_REPORT_FAILED:", run_id, error)

    def handle(self, payload):
        if len(payload) != PACKET_SIZE:
            return
        version, operation, run_id, role = struct.unpack(PACKET_FORMAT, payload)
        if version != VERSION:
            return
        if operation == PREPARE:
            self.armed_run = None
            if role != self.role:
                self.report(WRONG_ROLE, run_id)
            elif run_id != self.last_executed_run:
                self.armed_run = run_id
                self.armed_at = self.ticks_ms()
                self.report(READY, run_id)
            return
        if operation != EXECUTE or role != self.role or run_id != self.armed_run:
            return

        self.armed_run = None
        if self.ticks_diff(self.ticks_ms(), self.armed_at) >= ARM_WINDOW_MS:
            return
        self.last_executed_run = run_id
        try:
            if self.drive is None:
                self.log("Command received - test", run_id)
            else:
                # Do not perform any Bluetooth I/O while the motors are powered.
                try:
                    self.drive.set_effort(DRIVE_EFFORT, DRIVE_EFFORT)
                    self.sleep_ms(DRIVE_DURATION_MS)
                finally:
                    self.drive.stop()
                self.log("Forward command applied; stop issued - test", run_id)
        except Exception as error:
            self.log("COMMAND_TEST_ACTION_FAILED:", run_id, error)
            self.report(FAILED, run_id)
            return
        self.report(DONE, run_id)


def main():
    import binascii
    import machine
    import time
    from MultiAgentLib.node import MultiAgentNode
    from MultiAgentLib.transport import MultiAgentTransport

    identity = binascii.hexlify(machine.unique_id()).decode()
    transport = MultiAgentTransport(maximum_stream_read_attempts=32)
    node = MultiAgentNode(identity, transport=transport)
    drive = None
    if ENABLE_MOTORS:
        from XRPLib.differential_drive import DifferentialDrive
        drive = DifferentialDrive.get_default_differential_drive()
        drive.stop()

    receiver = CommandReceiver(
        drive, lambda payload: node.send(0, TOPIC, payload, ttl_ms=1000),
        time.ticks_ms, time.ticks_diff, time.sleep_ms,
    )

    def on_message(message):
        if message.source_robot_id == 0 and message.target_robot_id == node.robot_id and message.flags == 0:
            receiver.handle(message.payload)

    node.on_topic(TOPIC, on_message)
    try:
        node.start()
        started_at = time.ticks_ms()
        ready_at = None
        while True:
            node.poll()
            while node.receive() is not None:
                pass
            now = time.ticks_ms()
            if ready_at is None:
                if node.ready:
                    ready_at = now
                    print("COMMAND_TEST_READY:", node.robot_id, identity, "DRIVE" if ENABLE_MOTORS else "TERMINAL")
                elif time.ticks_diff(now, started_at) >= 15000:
                    raise RuntimeError("Team handshake timed out")
            elif time.ticks_diff(now, ready_at) >= 300000:
                print("COMMAND_TEST_WINDOW_FINISHED")
                break
            time.sleep_ms(5)
    finally:
        if drive is not None:
            drive.stop()


if __name__ == "__main__":
    main()
