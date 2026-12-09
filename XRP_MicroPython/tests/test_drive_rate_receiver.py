import struct
import unittest
from unittest.mock import Mock

from XRPExamples import ble_30hz_receiver as rate


class DriveRateReceiverTests(unittest.TestCase):
    def setUp(self):
        self.clock = 0
        self.packets = []
        self.drive = Mock()
        self.receiver = rate.RateReceiver(
            self.packets.append, lambda: self.clock, lambda now, then: now - then, drive=self.drive
        )

    def send(self, operation, body=b"", run_id=42):
        self.receiver.handle(struct.pack("<BBI", rate.VERSION, operation, run_id) + body)

    def start(self):
        self.send(rate.START, struct.pack("<HH", 25, 60))

    def sample(self, sequence, effort=250, turn=0):
        self.send(rate.SAMPLE, struct.pack("<Hhh", sequence, effort, turn))

    def drive_report(self):
        return struct.unpack("<HHIBH", self.packets[-1][-11:])

    def test_out_of_order_sample_counts_as_received_without_reapplying_effort(self):
        self.start()
        self.sample(1)
        self.clock = 40
        self.sample(0)
        self.clock = 80
        self.sample(2, 0)
        self.send(rate.STOP)
        self.assertEqual(self.receiver.received, 3)
        self.assertEqual(self.drive_report(), (2, 2, 80, rate.STOP_COMMAND, 0))
        self.drive.stop.assert_called_once()

    def test_timeout_stops_locally_and_delayed_samples_cannot_resume_motion(self):
        self.start()
        self.sample(0)
        self.clock = rate.DRIVE_WATCHDOG_MS
        self.receiver.poll()
        self.sample(1)
        self.drive.stop.assert_called_once()
        self.drive.set_effort.assert_called_once_with(0.25, 0.25)
        self.assertEqual(self.drive_report(), (1, 1, 0, rate.COMMAND_TIMEOUT, 200))

    def test_expired_arm_and_out_of_bounds_commands_never_move(self):
        self.start()
        self.sample(0, 251)
        self.sample(0, turn=1)
        self.clock = rate.DRIVE_ARM_MS
        self.sample(0)
        self.drive.set_effort.assert_not_called()
        self.assertEqual(self.drive_report(), (0, 0, 0, rate.WINDOW_ENDED, 65535))

    def test_motor_error_stops_before_reporting_failed_application(self):
        self.start()
        self.drive.set_effort.side_effect = OSError("motor failure")
        self.sample(0)
        self.drive.stop.assert_called_once()
        self.assertEqual(self.receiver.received, 1)
        self.assertEqual(self.drive_report(), (0, 0, 0, rate.MOTOR_ERROR, 65535))

    def test_duration_stops_even_when_commands_are_still_arriving(self):
        self.start()
        self.sample(0)
        for index in range(1, 1500):
            self.clock += 40
            self.sample(index)
        self.clock += 40
        self.receiver.poll()
        self.drive.stop.assert_called_once()
        self.assertEqual(self.drive_report(), (1500, 1500, 40, rate.WINDOW_ENDED, 40))

    def test_simulation_processes_same_commands_across_a_gap_without_motors(self):
        self.receiver = rate.RateReceiver(
            self.packets.append, lambda: self.clock, lambda now, then: now - then, simulate_drive=True
        )
        self.start()
        self.sample(1)
        self.assertEqual(self.receiver.simulated_effort, 250)
        self.clock = 300
        self.receiver.poll()
        self.sample(2, 150)
        self.sample(0)
        self.assertEqual(self.receiver.simulated_effort, 150)
        self.send(rate.STOP)
        self.assertEqual(self.receiver.simulated_effort, 0)
        self.assertEqual(self.receiver.received, 3)
        self.assertEqual(self.drive_report(), (2, 2, 300, rate.STOP_COMMAND, 65535))

    def start_timed_motion(self):
        self.receiver = rate.RateReceiver(
            self.packets.append, lambda: self.clock, lambda now, then: now - then,
            drive=self.drive, timed_motion=True,
        )
        self.send(rate.START, struct.pack("<HH", 25, 21))

    def test_timed_motion_runs_both_directions_without_using_encoders_or_imu(self):
        self.start_timed_motion()
        ramp = [50, 100, 150, 200] + [250] * 17 + [200, 150, 100, 50]
        cycle = ramp + [0] * 25 + [-value for value in ramp] + [0] * 25
        schedule = [0] * 25 + cycle * 5
        for index, effort in enumerate(schedule):
            self.clock = index * 40
            self.sample(index, effort)
            strength = effort / 1000
            self.drive.set_effort.assert_called_with(strength, strength)
        self.clock = 21000
        self.receiver.poll()
        self.drive.stop.assert_called_once()
        self.drive.get_left_encoder_position.assert_not_called()
        self.drive.get_right_encoder_position.assert_not_called()
        self.drive.imu.get_yaw.assert_not_called()
        self.assertEqual(struct.unpack("<HH", self.packets[-1][-4:]), (125, 125))
        self.assertEqual(self.receiver.applied_within, 525)
        self.assertEqual(self.receiver.stop_reason, rate.WINDOW_ENDED)

    def test_timed_motion_rejects_turns_and_efforts_outside_the_schedule(self):
        self.start_timed_motion()
        self.sample(0, 50)
        self.sample(25, -50)
        self.sample(25, 50, 45)
        self.sample(29, 251)
        self.sample(525, 0)
        self.drive.set_effort.assert_not_called()
        self.assertEqual(self.receiver.invalid, 5)
        self.sample(25, 50)
        self.drive.set_effort.assert_called_once_with(0.05, 0.05)

    def test_timed_motion_watchdog_rejects_late_commands_after_stopping(self):
        self.start_timed_motion()
        self.sample(25, 50)
        self.clock = rate.DRIVE_WATCHDOG_MS
        self.sample(26, 100)
        self.drive.stop.assert_called_once()
        self.drive.set_effort.assert_called_once_with(0.05, 0.05)
        self.assertEqual(self.receiver.stop_reason, rate.COMMAND_TIMEOUT)
