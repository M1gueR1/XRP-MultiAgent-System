# USB DATA write capability experiment for XRP-f6a2a

Target hardware identity: `54f8a1b27a2f6a2a`, MicroPython 1.26 preview beta02.
The inspected DATA RX characteristic advertises WRITE only, and only the REPL
RX buffer is explicitly configured. This explains the observed legacy write
selection, not the entire measured latency. This experiment enables WRITE and
WRITE_NO_RESPONSE together and sets the DATA RX buffer to rxbuf with append mode.
The current initializer passes rxbuf=250. It does not change UART RX properties,
the REPL output timer, callbacks, UUIDs, framing or the normal stop mechanism.

The existing IDE already chooses DATA writeValueWithoutResponse when the device
advertises it. No frontend change or C module is required for this experiment.
Reference: https://docs.micropython.org/en/latest/library/bluetooth.html

## Apply

1. Disconnect both robots' Bluetooth IDE sessions. Connect only XRP-f6a2a by USB.
2. Upload `XRP_MicroPython/XRPExamples/ble_data_wnr_update.py` to the root of that
   robot, open it and Run in this XRP. Leave ACTION="apply". No console pasting
   or manual editing of the BLE library is required.
3. Expect DATA_WNR_APPLIED (or ALREADY_APPLIED), and BACKUP pointing to
   `/lib/ble/ble_uart_peripheral.py.before_data_wnr.bak`. If DATA_WNR_ERROR appears,
   preserve the complete output and stop here. Do not overwrite the backup.
4. While still on USB, use XRP Boot Safety / Autorun Tools > Disable autorun
   safely, so the IDE's main.py wrapper does not rerun the updater at boot.
   Disconnect the USB IDE session, unplug/replug power, and connect fresh by BLE.
5. Run receiver revision 7 on this robot, start the single-robot Windows interval
   helper, wait for three observed 15 ms readings, then perform ONE single-robot
   30 Hz / 60 s test. The reader remains ble-data. Its exported writeMode must be
   without-response before attributing a performance change to this update.
   Preserve counts, omissions, gaps and the Windows report. A checked UART
   checkbox is not a DATA capability check. Start within the helper's 180 s
   request window and let it finish normally.

If the new property still appears as legacy after restarting, the Bluetooth
service cache may need attention; inspect the report and capability discovery
before further trials. Do not assume the change was activated. Actual delivery
counts must still be checked even if GATT operations complete faster.

## Backup and rollback

The updater verifies the exact hardware identity and verifies that the existing
BLE UART's connection set is empty. It does not import/start BLE, reset the robot,
or edit main.py, boot.py, blerepl.py or the team library itself. IDE Run still
changes the launch wrapper as usual, hence the explicit Boot Safety step above.
An absent visible UART object causes an explicit refusal, not a guessed USB check.

Source layout/UUID/constants are validated and the transformed Python is compiled
without execution before writing. The original backup is verified byte for byte
and never overwritten. Updated source is written to a temporary file, verified,
then renamed over the target and read back. If the VFS refuses replacement by
rename, the updater fails and does not delete/truncate the original as a fallback.
It is idempotent and refuses to overwrite unrelated later edits using an old backup.

To restore: disconnect BLE, reconnect XRP-f6a2a by USB, change ACTION="restore"
in the updater, save and Run it. Expect DATA_WNR_RESTORED. Then Disable autorun
safely, disconnect the IDE session and power-cycle again. The original backup
remains on the robot. Neither successful host tests nor successful file editing
proves physical Bluetooth performance; that requires the exported receiver counts.
