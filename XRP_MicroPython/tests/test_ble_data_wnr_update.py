import tempfile
import unittest
import os
from pathlib import Path
from unittest.mock import patch
from XRPExamples.ble_data_wnr_update import patched_source, update_file, verify_target

SOURCE = b'''from micropython import const
import bluetooth
_FLAG_WRITE = const(0x0008)
_UART_RX = (bluetooth.UUID("uart-rx"), _FLAG_WRITE)
_UART_DATA_RX = (
    bluetooth.UUID("92ae6088-f24d-4360-b1b1-a432a8ed36ff"),
    _FLAG_WRITE,
)
class BLEUART:
    def __init__(self, rxbuf=250):
        self._ble.gatts_set_buffer(self._rx_handle, rxbuf, True)
    def write_data(self, data):
        self._ble.gatts_notify(0, self._data_tx_handle, data)
'''


class UpdateTests(unittest.TestCase):
    def setUp(self):
        # LittleFS rename replaces an existing destination. Windows host rename
        # does not, so use replace to model the robot's filesystem in host tests.
        rename = patch('XRPExamples.ble_data_wnr_update.os.rename', side_effect=os.replace)
        rename.start()
        self.addCleanup(rename.stop)

    def test_only_expected_data_features_change_and_patch_is_idempotent(self):
        result = patched_source(SOURCE)
        self.assertIn(b'_FLAG_WRITE | _FLAG_WRITE_NO_RESPONSE,', result)
        self.assertIn(b'gatts_set_buffer(self._data_rx_handle, rxbuf, True)', result)
        self.assertIn(b'_UART_RX = (bluetooth.UUID("uart-rx"), _FLAG_WRITE)', result)
        self.assertIn(b'self._ble.gatts_notify(0, self._data_tx_handle, data)', result)
        self.assertEqual(patched_source(result), result)
        crlf = SOURCE.replace(b'\n', b'\r\n')
        self.assertEqual(patched_source(crlf), result.replace(b'\n', b'\r\n'))

    def test_backup_apply_repeat_and_exact_restore(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / 'ble_uart_peripheral.py'
            target.write_bytes(SOURCE)
            state, backup = update_file(str(target), 'apply')
            self.assertEqual(state, 'APPLIED')
            self.assertEqual(Path(backup).read_bytes(), SOURCE)
            self.assertEqual(update_file(str(target), 'apply')[0], 'ALREADY_APPLIED')
            self.assertEqual(update_file(str(target), 'restore')[0], 'RESTORED')
            self.assertEqual(target.read_bytes(), SOURCE)
            self.assertEqual(update_file(str(target), 'restore')[0], 'ALREADY_RESTORED')

    def test_unknown_source_and_unrelated_later_changes_are_preserved(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / 'ble.py'
            target.write_bytes(b'unknown firmware')
            with self.assertRaises(ValueError):
                update_file(str(target), 'apply')
            self.assertEqual(target.read_bytes(), b'unknown firmware')
            self.assertFalse(Path(str(target) + '.before_data_wnr.bak').exists())
            target.write_bytes(SOURCE)
            update_file(str(target), 'apply')
            changed = target.read_bytes() + b'\n# unrelated later edit\n'
            target.write_bytes(changed)
            for action in ('apply', 'restore'):
                with self.assertRaises(ValueError):
                    update_file(str(target), action)
                self.assertEqual(target.read_bytes(), changed)

    def test_rename_failure_keeps_original_and_backup(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / 'ble.py'
            target.write_bytes(SOURCE)
            with patch('XRPExamples.ble_data_wnr_update.os.rename', side_effect=OSError('rename failed')):
                with self.assertRaises(OSError):
                    update_file(str(target), 'apply')
            self.assertEqual(target.read_bytes(), SOURCE)
            self.assertEqual(Path(str(target) + '.before_data_wnr.bak').read_bytes(), SOURCE)

    def test_target_guard_rejects_wrong_board_and_connected_ble(self):
        import sys
        from types import SimpleNamespace
        with patch.dict(sys.modules, {'machine': SimpleNamespace(unique_id=lambda: b'wrong')}):
            with self.assertRaisesRegex(RuntimeError, 'Wrong XRP'):
                verify_target()
        machine = SimpleNamespace(unique_id=lambda: bytes.fromhex('54f8a1b27a2f6a2a'))
        uart = SimpleNamespace(_connections={1})
        with patch.dict(sys.modules, {'machine': machine, 'ble.blerepl': SimpleNamespace(uart=uart)}):
            with self.assertRaisesRegex(RuntimeError, 'Disconnect Bluetooth'):
                verify_target()
            uart._connections.clear()
            self.assertEqual(verify_target(), '54f8a1b27a2f6a2a')

    def test_updater_source_is_safe_for_the_reserved_marker_upload_guard(self):
        source = Path(__file__).resolve().parents[1] / 'XRPExamples' / 'ble_data_wnr_update.py'
        self.assertNotIn(b'##XRP' + b'STOP##', source.read_bytes())
