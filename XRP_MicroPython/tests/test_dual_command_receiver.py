import struct
import unittest
from unittest.mock import Mock, call

from XRPExamples import dual_command_receiver as command


class CommandReceiverTests(unittest.TestCase):
    def setUp(self):
        self.now = 0
        self.drive = Mock()
        self.send = Mock()
        self.sleep = Mock()
        self.log = Mock()

    def receiver(self, drive):
        return command.CommandReceiver(
            drive, self.send, lambda: self.now, lambda now, then: now - then, self.sleep, self.log
        )

    def packet(self, operation, role, run_id=42):
        return struct.pack(command.PACKET_FORMAT, command.VERSION, operation, run_id, role)

    def test_drive_requires_current_arm_and_executes_only_once(self):
        receiver = self.receiver(self.drive)
        receiver.handle(self.packet(command.EXECUTE, command.DRIVE))
        receiver.handle(self.packet(command.PREPARE, command.DRIVE))
        receiver.handle(self.packet(command.EXECUTE, command.DRIVE, run_id=43))
        self.drive.set_effort.assert_not_called()
        receiver.handle(self.packet(command.EXECUTE, command.DRIVE))
        receiver.handle(self.packet(command.PREPARE, command.DRIVE))
        receiver.handle(self.packet(command.EXECUTE, command.DRIVE))
        self.assertEqual(self.drive.method_calls, [call.set_effort(0.25, 0.25), call.stop()])
        self.sleep.assert_called_once_with(300)
        self.send.assert_called_with(self.packet(command.DONE, command.DRIVE))

    def test_expired_arm_and_wrong_role_cannot_move_motors(self):
        receiver = self.receiver(self.drive)
        receiver.handle(self.packet(command.PREPARE, command.TERMINAL))
        self.send.assert_called_once_with(self.packet(command.WRONG_ROLE, command.DRIVE))
        receiver.handle(self.packet(command.EXECUTE, command.DRIVE))
        receiver.handle(self.packet(command.PREPARE, command.DRIVE))
        self.now = command.ARM_WINDOW_MS
        receiver.handle(self.packet(command.EXECUTE, command.DRIVE))
        self.drive.set_effort.assert_not_called()

    def test_interruption_during_movement_stops_motors(self):
        receiver = self.receiver(self.drive)
        receiver.handle(self.packet(command.PREPARE, command.DRIVE))
        self.sleep.side_effect = KeyboardInterrupt
        with self.assertRaises(KeyboardInterrupt):
            receiver.handle(self.packet(command.EXECUTE, command.DRIVE))
        self.drive.stop.assert_called_once()
        self.send.assert_called_once_with(self.packet(command.READY, command.DRIVE))

    def test_failed_motor_write_stops_and_reports_failure(self):
        receiver = self.receiver(self.drive)
        self.drive.set_effort.side_effect = OSError("motor unavailable")
        receiver.handle(self.packet(command.PREPARE, command.DRIVE))
        receiver.handle(self.packet(command.EXECUTE, command.DRIVE))
        self.drive.stop.assert_called_once()
        self.send.assert_called_with(self.packet(command.FAILED, command.DRIVE))

    def test_terminal_returns_completion_after_printing(self):
        receiver = self.receiver(None)
        receiver.handle(self.packet(command.PREPARE, command.TERMINAL))
        receiver.handle(self.packet(command.EXECUTE, command.TERMINAL))
        self.log.assert_called_once_with("Command received - test", 42)
        self.send.assert_called_with(self.packet(command.DONE, command.TERMINAL))
