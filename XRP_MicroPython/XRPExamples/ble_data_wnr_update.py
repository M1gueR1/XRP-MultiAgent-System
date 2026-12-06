"""USB-only, backed-up DATA write capability experiment for XRP-f6a2a.

Run this file in the USB IDE. It never starts BLE or resets the board.
Set ACTION to 'restore' to restore the exact original saved file via USB.
"""
import os
import sys

ACTION = "apply"
EXPECTED_ID = "54f8a1b27a2f6a2a"
TARGET = "/lib/ble/ble_uart_peripheral.py"


def patched_source(raw):
    text = raw.decode("utf-8")
    crlf = "\r\n" in text
    if crlf and text.count("\r\n") != text.count("\n"):
        raise ValueError("Mixed line endings; source was not changed")
    text = text.replace("\r\n", "\n")
    if "\r" in text:
        raise ValueError("Unsupported line endings")
    flag = "_FLAG_WRITE_NO_RESPONSE = const(0x0004)\n"
    anchor = "_FLAG_WRITE = const(0x0008)\n"
    if text.count(anchor) != 1:
        raise ValueError("Unrecognized WRITE constant; source was not changed")
    if "_FLAG_WRITE_NO_RESPONSE =" not in text:
        text = text.replace(anchor, anchor + flag, 1)
    elif text.count(flag) != 1:
        raise ValueError("Unrecognized existing no-response constant")
    header = "_UART_DATA_RX = (\n"
    if text.count(header) != 1:
        raise ValueError("Unrecognized DATA RX declaration")
    start = text.index(header)
    end = text.index("\n)", start) + 2
    block = text[start:end]
    if 'bluetooth.UUID("92ae6088-f24d-4360-b1b1-a432a8ed36ff")' not in block:
        raise ValueError("Unexpected DATA RX UUID")
    old_flag = "    _FLAG_WRITE,\n"
    new_flag = "    _FLAG_WRITE | _FLAG_WRITE_NO_RESPONSE,\n"
    if old_flag in block:
        block = block.replace(old_flag, new_flag, 1)
    elif new_flag not in block:
        raise ValueError("Unexpected DATA RX flags")
    text = text[:start] + block + text[end:]
    buffer_anchor = "        self._ble.gatts_set_buffer(self._rx_handle, rxbuf, True)\n"
    buffer_line = "        self._ble.gatts_set_buffer(self._data_rx_handle, rxbuf, True)\n"
    if text.count(buffer_anchor) != 1:
        raise ValueError("Unrecognized UART buffer setup")
    if "gatts_set_buffer(self._data_rx_handle" not in text:
        text = text.replace(buffer_anchor, buffer_anchor + buffer_line, 1)
    elif text.count(buffer_line) != 1:
        raise ValueError("Unexpected existing DATA buffer setup")
    # Compile without importing/executing the modified Bluetooth initializer.
    compile(text, TARGET, "exec")
    return text.replace("\n", "\r\n").encode("utf-8") if crlf else text.encode("utf-8")


def read_bytes(path):
    with open(path, "rb") as file:
        return file.read()


def exists(path):
    try:
        os.stat(path)
        return True
    except OSError as error:
        if error.args and error.args[0] == 2:
            return False
        raise


def replace_verified(path, data):
    temporary = path + ".data_wnr.tmp"
    with open(temporary, "wb") as file:
        file.write(data)
    if read_bytes(temporary) != data:
        raise OSError("Temporary file verification failed; original not replaced")
    # No delete-first fallback: if this VFS cannot replace by rename, leave
    # the original in place and report the failure with its backup preserved.
    os.rename(temporary, path)
    if read_bytes(path) != data:
        raise OSError("Written file verification failed; keep the backup")


def update_file(path, action):
    if action not in ("apply", "restore"):
        raise ValueError("ACTION must be apply or restore")
    backup = path + ".before_data_wnr.bak"
    current = read_bytes(path)
    if action == "restore":
        original = read_bytes(backup)
        # Never overwrite later, unrelated changes using an old backup.
        if current == original:
            return "ALREADY_RESTORED", backup
        if current != patched_source(original):
            raise ValueError("Current source differs from this experiment; restore refused")
        replace_verified(path, original)
        return "RESTORED", backup
    if exists(backup):
        original = read_bytes(backup)
        updated = patched_source(original)
        if current == updated:
            return "ALREADY_APPLIED", backup
        if current != original:
            raise ValueError("Existing backup does not match current source; update refused")
    else:
        original = current
        updated = patched_source(original)
        with open(backup, "wb") as file:
            file.write(original)
        if read_bytes(backup) != original:
            raise OSError("Backup verification failed; source was not changed")
    replace_verified(path, updated)
    return "APPLIED", backup


def verify_target():
    import machine
    try:
        import ubinascii as binascii
    except ImportError:
        import binascii
    identity = binascii.hexlify(machine.unique_id()).decode()
    if identity != EXPECTED_ID:
        raise RuntimeError("Wrong XRP: " + identity + "; no files changed")
    module = sys.modules.get("ble.blerepl") or sys.modules.get("blerepl")
    uart = getattr(module, "uart", None)
    connections = getattr(uart, "_connections", None)
    if connections is None:
        raise RuntimeError("Cannot verify BLE is disconnected; no files changed")
    if len(connections):
        raise RuntimeError("Disconnect Bluetooth and run this file through USB; no files changed")
    return identity


def main():
    try:
        print("DATA_WNR_TARGET:", verify_target())
        status, backup = update_file(TARGET, ACTION)
        print("DATA_WNR_" + status)
        print("BACKUP:", backup)
        print("RESTART_REQUIRED: use Disable autorun safely via USB, then power-cycle and reconnect BLE")
        print("Expected next test writeMode: without-response; verify in exported JSON")
    except Exception as error:
        print("DATA_WNR_ERROR:", repr(error))
        raise


if __name__ == "__main__":
    main()
