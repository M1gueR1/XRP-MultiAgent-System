import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import AppMgr, { EventType } from '@/managers/appmgr';

type BLERepairDialog = {
  sessionId: string;
  alias: string;
  stage: "disconnecting" | "ready" | "working" | "complete" | "error";
  progress: number;
  message: string;
  backupPath?: string;
};

export default function BluetoothRepairDialog() {
  const appMgr = AppMgr.getInstance();
  const [bleRepairDialog, setBLERepairDialog] = useState<BLERepairDialog | null>(null);
  const repairActive = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const visible = bleRepairDialog !== null;

  useEffect(() => {
    const element = dialog.current;
    if (!visible || !element) return;
    element.showModal();
    return () => element.close();
  }, [visible]);

  useEffect(() => {
    const openBLERepair = async ({ sessionId, alias }: { sessionId: string; alias: string }) => {
      if (repairActive.current) return;
      repairActive.current = true;
      setBLERepairDialog({ sessionId, alias, stage: "disconnecting", progress: 5, message: "Disconnecting Bluetooth..." });
      try {
        await appMgr.disconnectBluetoothIDERobot(sessionId);
        setBLERepairDialog((current) => current?.sessionId === sessionId
          ? { ...current, stage: "ready", progress: 10, message: "Connect this XRP by USB, then grant USB access." }
          : current);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        setBLERepairDialog((current) => current?.sessionId === sessionId
          ? { ...current, stage: "error", message: `Could not disconnect Bluetooth: ${detail}` }
          : current);
      }
    };
    appMgr.on(EventType.EVENT_BLE_REPAIR_REQUEST, openBLERepair);
    return () => appMgr.eventOff(EventType.EVENT_BLE_REPAIR_REQUEST, openBLERepair);
  }, [appMgr]);

  const repairBLEOverUSB = (sessionId: string) => {
    setBLERepairDialog((current) => current?.sessionId === sessionId
      ? { ...current, stage: "working", progress: 15, message: "Waiting for USB access..." }
      : current);
    const portPromise = appMgr.requestUSBRobotPort();
    void (async () => {
      try {
        const port = await portPromise;
        const backupPath = await appMgr.repairBluetoothIDERobotOverUSB(sessionId, port, (progress, message) => {
          setBLERepairDialog((current) => current?.sessionId === sessionId
            ? { ...current, progress, message }
            : current);
        });
        setBLERepairDialog((current) => current?.sessionId === sessionId
          ? { ...current, stage: "complete", progress: 100, message: "Connection restored", backupPath }
          : current);
      } catch (error) {
        if (error instanceof DOMException && error.name === "NotFoundError") {
          setBLERepairDialog((current) => current?.sessionId === sessionId
            ? { ...current, stage: "ready", progress: 10, message: "USB selection was canceled. Select this XRP to continue." }
            : current);
          return;
        }
        const detail = error instanceof Error ? error.message : String(error);
        setBLERepairDialog((current) => current?.sessionId === sessionId
          ? { ...current, stage: "error", message: detail }
          : current);
      }
    })();
  };

  const close = () => {
    repairActive.current = false;
    setBLERepairDialog(null);
  };

  const connectRepairedBluetooth = (sessionId: string) => {
    const reconnect = appMgr.reconnectBluetoothIDERobotWithChooser(sessionId);
    close();
    void reconnect.catch(() => {
      // The fleet and connection window report the retry result.
    });
  };

  if (!bleRepairDialog) return null;

  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby="ble-repair-title"
      className="fixed inset-0 m-auto w-[calc(100vw-2rem)] max-w-md rounded border border-cyan-300 bg-zinc-950 p-5 text-white shadow-2xl backdrop:bg-black/75"
      onCancel={(event) => {
        event.preventDefault();
        if (bleRepairDialog.stage === "ready" || bleRepairDialog.stage === "error") close();
      }}
    >
          <h2 id="ble-repair-title" className="text-base font-semibold">Repair Bluetooth connection</h2>
          <p className="mt-3 text-sm text-zinc-200">The repair will access {bleRepairDialog.alias} over USB, run a clean program, and disable autorun safely. The previous /main.py will be backed up if it needs to be replaced. Select the same XRP in the USB port chooser. Its USB cable can stay connected for power.</p>
          <p className={`mt-4 text-sm ${bleRepairDialog.stage === "error" ? "text-red-300" : bleRepairDialog.stage === "complete" ? "text-green-300" : "text-zinc-200"}`} role="status">{bleRepairDialog.message}</p>
          <div className="mt-3 h-2 overflow-hidden rounded bg-zinc-700" role="progressbar" aria-valuenow={bleRepairDialog.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Connection repair progress"><div className="h-full bg-cyan-400 transition-all duration-300" style={{ width: `${bleRepairDialog.progress}%` }} /></div>
          {bleRepairDialog.backupPath && <p className="mt-3 break-all text-xs text-zinc-400">Previous /main.py backed up to {bleRepairDialog.backupPath}.</p>}
          <div className="mt-5 flex justify-end gap-2 text-sm">
            {(bleRepairDialog.stage === "ready" || bleRepairDialog.stage === "error") && <button type="button" className="rounded border border-zinc-500 px-3 py-2 text-zinc-100 hover:bg-zinc-800" onClick={() => { close(); }}>Cancel</button>}
            {bleRepairDialog.stage === "ready" && <button type="button" autoFocus className="rounded border border-cyan-300 bg-cyan-600 px-3 py-2 font-semibold text-white hover:bg-cyan-500" onClick={() => repairBLEOverUSB(bleRepairDialog.sessionId)}>Access USB</button>}
            {bleRepairDialog.stage === "complete" && <button type="button" autoFocus className="rounded border border-green-300 bg-green-600 px-3 py-2 font-semibold text-white hover:bg-green-500" onClick={() => connectRepairedBluetooth(bleRepairDialog.sessionId)}>Exit</button>}
          </div>
    </dialog>,
    document.body,
  );
}
