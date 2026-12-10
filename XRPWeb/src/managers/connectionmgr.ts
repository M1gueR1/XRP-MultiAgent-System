import AppMgr, { EventType } from '@/managers/appmgr';
import { ConnectionCMD, ConnectionType } from '@/utils/types';
import Connection, { ConnectionState } from '@/connections/connection';
import { USBConnection } from '@/connections/usbconnection';
import { BluetoothConnection } from '@/connections/bluetoothconnection';
import { createBootSafetyClient, findLegacyLauncher } from '@/components/dashboard/bootSafety/bootSafetyService';
import type {
    USBRobotFleetSnapshot,
    USBRobotSessionSnapshot,
    USBRobotSessionState,
} from '@/connections/usbFleetTypes';
import type {
    BLERobotFleetSnapshot,
    BLERobotSessionSnapshot,
    BLERobotSessionState,
} from '@/connections/bluetoothFleetTypes';
import { CommandToXRPMgr } from './commandstoxrpmgr';
import PluginMgr from './pluginmgr';
import type {
    IDERobotRunPreflight,
    IDERobotRuntimeState,
    IDERobotTargetSnapshot,
    PreferredRobotProgramRequest,
} from '@/connections/ideRobotTypes';
import {
    BluetoothIDETransport,
    USBIDETransport,
    getRobotFleetManager,
    MULTI_AGENT_LIBRARY_FILES,
    MULTI_AGENT_LIBRARY_MANIFEST,
    programUsesTeamCommunication,
} from '@/multiagent';

type TeamTransportMode = 'usb' | 'bluetooth' | 'bluetooth_uart';

type RobotTerminalListener = (data: string) => void;

const BLUETOOTH_PRELOAD_MARKER_PATH = '/lib/MultiAgentLib/.bluetooth_preloaded';
const BLUETOOTH_PRELOAD_MARKER_CONTENT = 'XRP_MULTI_AGENT_BLUETOOTH_PRELOADED_V1\n';

interface USBRobotSessionRecord {
    sessionId: string;
    alias: string;
    connection: USBConnection;
    state: USBRobotSessionState;
    runtimeState: IDERobotRuntimeState;
    initialized: boolean;
    usbVendorId?: number;
    usbProductId?: number;
    lastRunStartedAt?: number;
    lastRunFinishedAt?: number;
    terminalBuffer: string;
    filesystemCache?: string;
    error?: string;
    commands: CommandToXRPMgr;
    multiAgentLibraryInstalled: boolean;
    teamTransportConfigured: boolean;
    teamTransportMode?: TeamTransportMode;
    bluetoothContextPreloaded: boolean;
}

interface BLERobotSessionRecord {
    sessionId: string;
    alias: string;
    connection: BluetoothConnection;
    state: BLERobotSessionState;
    runtimeState: IDERobotRuntimeState;
    initialized: boolean;
    resumeActive: boolean;
    deviceName?: string;
    browserDeviceId?: string;
    lastRunStartedAt?: number;
    lastRunFinishedAt?: number;
    terminalBuffer: string;
    filesystemCache?: string;
    error?: string;
    commands: CommandToXRPMgr;
    multiAgentLibraryInstalled: boolean;
    teamTransportConfigured: boolean;
    teamTransportMode?: TeamTransportMode;
    bluetoothContextPreloaded: boolean;
    initializationPromise?: Promise<void>;
    checkedStartupLauncher?: boolean;
}

type IDERobotSessionRecord = USBRobotSessionRecord | BLERobotSessionRecord;

interface RobotFilesystemNode {
    name: string;
    path: string;
    children: RobotFilesystemNode[] | null;
}

const CURRENT_XRP_NAME_BLOCK_PATTERN =
    /^# BEGIN XRP IDE ROBOT IDENTITY\r?\ncurrent_XRP_name = .*\r?\n# END XRP IDE ROBOT IDENTITY\r?\n*/;

function buildRobotScopedProgramContent(content: string, alias: string): string {
    const preamble = [
        '# BEGIN XRP IDE ROBOT IDENTITY',
        `current_XRP_name = ${JSON.stringify(alias)}`,
        '# END XRP IDE ROBOT IDENTITY',
        '',
    ].join('\n');
    return preamble + content.replace(CURRENT_XRP_NAME_BLOCK_PATTERN, '');
}

/**
 * Owns the legacy active connection and the USB fleet. Only one fleet member is
 * exposed to the existing IDE at a time, while every Web Serial port remains open.
 */
export default class ConnectionMgr {
    private appMgr: AppMgr;
    private cmdToXRPMgr: CommandToXRPMgr = CommandToXRPMgr.getInstance();
    private pluginMgr: PluginMgr = PluginMgr.getInstance();
    private connections: Connection[] = [];
    private activeConnection: Connection | null = null;
    private usbSessions = new Map<string, USBRobotSessionRecord>();
    private activeUSBSessionId: string | null = null;
    private usbSessionSequence = 0;
    private switchingUSBSession = false;
    private bleSessions = new Map<string, BLERobotSessionRecord>();
    private activeBLESessionId: string | null = null;
    private bleSessionSequence = 0;
    private switchingBLESession = false;
    private bleInitializationQueue: Promise<void> = Promise.resolve();
    private terminalListeners = new Map<string, Set<RobotTerminalListener>>();
    private xrpID: string | undefined = undefined;

    constructor(appMgr: AppMgr) {
        this.appMgr = appMgr;

        // Keep authorized USB ports closed until the user explicitly chooses USB.
        this.connections[ConnectionType.USB] = new USBConnection(this, { manualOnly: true });
        this.cmdToXRPMgr.setConnection(this.connections[ConnectionType.USB]);
        this.activeConnection = this.connections[ConnectionType.USB];

        this.appMgr.on(EventType.EVENT_CONNECTION, (subType: string) => {
            switch (subType) {
                case ConnectionCMD.CONNECT_USB:
                    void this.connections[ConnectionType.USB].connect();
                    break;
                case ConnectionCMD.CONNECT_BLUETOOTH:
                    void this.addBluetoothRobot(true).catch((error: unknown) => {
                        if (!(error instanceof DOMException && error.name === 'NotFoundError')) {
                            this.appMgr.emit(EventType.EVENT_ALERT, error instanceof Error ? error.message : String(error));
                        }
                    });
                    break;
            }
        });
    }

    public requestUSBRobotPort(): Promise<SerialPort> {
        if (!('serial' in navigator)) {
            return Promise.reject(new Error('Web Serial is not available in this browser.'));
        }
        return USBConnection.requestRobotPort();
    }

    public async addUSBRobot(selectedPort?: SerialPort): Promise<void> {
        if (!('serial' in navigator)) {
            throw new Error('Web Serial is not available. Use Chrome or Edge on localhost or HTTPS.');
        }
        if (this.switchingUSBSession || this.cmdToXRPMgr.BUSY) {
            throw new Error('The active XRP is busy. Wait for the current operation to finish.');
        }

        const connection = new USBConnection(this, { manualOnly: true });
        try {
            await connection.connect(selectedPort);
            if (!connection.isConnected()) {
                throw new Error('No USB XRP was selected.');
            }
        } catch (error) {
            const record = this.findUSBSession(connection);
            if (record && !connection.isConnected()) {
                this.usbSessions.delete(record.sessionId);
                this.emitUSBFleet();
            }
            throw error;
        }
    }

    public async selectUSBRobot(sessionId: string): Promise<void> {
        const record = this.requireUSBSession(sessionId);
        if (!record.connection.isConnected()) {
            throw new Error(`${record.alias} is disconnected.`);
        }
        if (this.switchingUSBSession || this.getActiveRobotRecord()?.state === 'initializing') {
            throw new Error('The active XRP is busy. Wait before changing robots.');
        }
        if (sessionId === this.activeUSBSessionId && this.activeConnection === record.connection) {
            if (record.runtimeState === 'idle') {
                await this.refreshFilesystemForRecord(record);
            } else {
                this.emitCachedFilesystem(record);
            }
            return;
        }

        this.switchingUSBSession = true;
        try {
            this.activateUSBRecord(record);
            this.appMgr.emit(EventType.EVENT_CONNECTION_STATUS, ConnectionState.Connected.toString());
            if (record.runtimeState !== 'idle') {
                this.emitCachedFilesystem(record);
            } else {
                await this.refreshFilesystemForRecord(record);
            }
        } finally {
            this.switchingUSBSession = false;
            this.emitUSBFleet();
        }
    }

    public async reconnectUSBRobot(sessionId: string): Promise<void> {
        const record = this.requireUSBSession(sessionId);
        record.state = 'connecting';
        record.error = undefined;
        this.emitUSBFleet();
        if (record.connection.isConnected()) {
            await this.initializeUSBSession(record);
        } else {
            await record.connection.reconnect();
        }
        if (!record.connection.isConnected()) {
            record.state = 'disconnected';
            this.emitUSBFleet();
            throw new Error(`Could not reconnect ${record.alias}.`);
        }
    }

    public async disconnectUSBRobot(sessionId: string): Promise<void> {
        const record = this.requireUSBSession(sessionId);
        await record.connection.disconnect();
    }

    public async removeUSBRobot(sessionId: string): Promise<void> {
        const record = this.requireUSBSession(sessionId);
        if (record.connection.isConnected()) await record.connection.disconnect();
        this.usbSessions.delete(sessionId);
        await getRobotFleetManager().removeExternalRobot(this.runtimeExternalKey('usb', sessionId));
        if (this.activeUSBSessionId === sessionId) this.activeUSBSessionId = null;
        this.emitUSBFleet();
    }

    public renameUSBRobot(sessionId: string, alias: string): void {
        const record = this.requireUSBSession(sessionId);
        const normalized = this.normalizeTeamAlias(alias);
        if (!normalized) throw new Error('Robot alias cannot be empty.');
        record.alias = normalized;
        getRobotFleetManager().renameExternalRobot(this.runtimeExternalKey('usb', sessionId), normalized);
        this.emitUSBFleet();
    }

    public async disconnectAllUSB(): Promise<void> {
        const connected = [...this.usbSessions.values()].filter((record) => record.connection.isConnected());
        for (const record of connected) await record.connection.disconnect();
    }

    public getUSBFleetSnapshot(): USBRobotFleetSnapshot {
        const sessions: USBRobotSessionSnapshot[] = [...this.usbSessions.values()].map((record) => ({
            sessionId: record.sessionId,
            alias: record.alias,
            state: record.state,
            runtimeState: record.runtimeState,
            active: record.sessionId === this.activeUSBSessionId,
            usbVendorId: record.usbVendorId,
            usbProductId: record.usbProductId,
            bluetoothContextPreloaded: record.bluetoothContextPreloaded,
            programFiles: this.getProgramFilesForRecord(record),
            lastRunStartedAt: record.lastRunStartedAt,
            lastRunFinishedAt: record.lastRunFinishedAt,
            error: record.error,
        }));
        return {
            supported: typeof navigator !== 'undefined' && 'serial' in navigator,
            activeSessionId: this.activeUSBSessionId,
            sessions,
        };
    }

    public getActiveUSBSessionId(): string | null {
        return this.activeUSBSessionId;
    }

    public async prepareUSBRobotForBluetooth(sessionId: string): Promise<void> {
        const record = this.requireUSBSession(sessionId);
        if (!record.connection.isConnected()) throw new Error(`${record.alias} is disconnected.`);
        if (record.state !== 'connected') {
            throw new Error(`${record.alias} is not ready. Wait for the USB connection to finish initializing.`);
        }
        if (record.runtimeState !== 'idle') {
            throw new Error(`${record.alias} is running a program. Stop it before preparing Bluetooth.`);
        }
        if (record.commands.BUSY) {
            throw new Error(`${record.alias} is busy. Wait for its current IDE operation to finish.`);
        }

        record.error = undefined;
        this.emitUSBFleet();
        try {
            // XRP firmware without a dedicated BLE DATA characteristic uses the
            // Nordic UART channel. Dedicated-DATA firmware will replace this tiny
            // config file on its first Bluetooth run while reusing the full bundle.
            await this.prepareTeamLibraryForRecord(record, 'bluetooth_uart');
            await record.commands.uploadFile(
                BLUETOOTH_PRELOAD_MARKER_PATH,
                BLUETOOTH_PRELOAD_MARKER_CONTENT,
                false,
            );
            await record.commands.verifyUploadedFiles([{
                path: BLUETOOTH_PRELOAD_MARKER_PATH,
                byteLength: new TextEncoder().encode(BLUETOOTH_PRELOAD_MARKER_CONTENT).length,
            }]);
            record.bluetoothContextPreloaded = true;
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            const message = `${record.alias} Bluetooth preparation failed: ${detail}`;
            record.error = message;
            throw new Error(message);
        } finally {
            this.emitUSBFleet();
        }
    }

    public isUSBPortClaimed(port: SerialPort, requester: USBConnection): boolean {
        return [...this.usbSessions.values()].some((record) =>
            record.connection !== requester && record.connection.getPortHandle() === port,
        );
    }

    public async addBluetoothRobot(reportSelectedErrorsInGame = false): Promise<void> {
        if (!navigator.bluetooth) {
            throw new Error('Web Bluetooth is not available. Use Chrome or Edge on localhost or HTTPS.');
        }
        if (this.switchingBLESession || this.cmdToXRPMgr.BUSY) {
            throw new Error('The active XRP is busy. Wait for the current operation to finish.');
        }

        const device = await BluetoothConnection.requestDevice();
        const previous = [...this.bleSessions.values()].find((record) => record.connection.getDevice()?.id === device.id);
        if (previous) {
            if (previous.state === 'connected' || previous.initializationPromise) {
                throw new Error('That XRP is already connected or initializing.');
            }
            try {
                await this.reconnectBluetoothRobot(previous.sessionId);
            } catch (error) {
                if (!reportSelectedErrorsInGame) throw error;
            }
            return;
        }

        const connection = new BluetoothConnection(this, { autoReconnect: true });
        const connecting = connection.connect(device);
        const record = this.ensureBLESession(connection);
        this.emitBLEFleet();
        try {
            await connecting;
        } catch (error) {
            if (!connection.wasManuallyDisconnected()) {
                record.state = 'error';
                record.error = error instanceof Error ? error.message : String(error);
                this.emitBLEFleet();
            }
            if (!reportSelectedErrorsInGame) throw error;
        }
    }

    public async selectBluetoothRobot(sessionId: string): Promise<void> {
        const record = this.requireBLESession(sessionId);
        if (!record.connection.isConnected()) throw new Error(`${record.alias} is disconnected.`);
        if (record.state !== 'connected' || this.switchingBLESession || this.cmdToXRPMgr.BUSY ||
            this.getActiveRobotRecord()?.state === 'initializing') {
            throw new Error('The active XRP is busy. Wait before changing robots.');
        }

        this.switchingBLESession = true;
        try {
            this.activateBLERecord(record);
            this.appMgr.emit(EventType.EVENT_CONNECTION_STATUS, ConnectionState.Connected.toString());
            if (record.runtimeState !== 'idle') {
                this.emitCachedFilesystem(record);
            } else {
                await this.refreshFilesystemForRecord(record);
            }
            record.state = 'connected';
            record.error = undefined;
        } finally {
            this.switchingBLESession = false;
            this.emitBLEFleet();
        }
    }

    public async reconnectBluetoothRobot(sessionId: string): Promise<void> {
        const record = this.requireBLESession(sessionId);
        record.initialized = false;
        record.state = 'connecting';
        record.error = undefined;
        this.emitBLEFleet();
        try {
            await record.connection.reconnect(true);
            if (this.requireBLESession(sessionId).state !== 'connected') {
                throw new Error(`The IDE did not finish initializing ${record.alias}.`);
            }
        } catch (error) {
            record.state = 'error';
            record.error = error instanceof Error ? error.message : String(error);
            this.emitBLEFleet();
            throw error;
        }
    }

    public async reconnectBluetoothRobotWithChooser(sessionId: string): Promise<void> {
        const record = this.requireBLESession(sessionId);
        record.error = undefined;
        record.initialized = false;
        try {
            await record.connection.reconnectWithDeviceChooser(() => {
                record.state = 'connecting';
                this.emitBLEFleet();
            });
            if (this.requireBLESession(sessionId).state !== 'connected') {
                throw new Error(`The IDE did not finish initializing ${record.alias}.`);
            }
        } catch (error) {
            if (error instanceof DOMException && error.name === 'NotFoundError') {
                record.state = 'disconnected';
                this.emitBLEFleet();
                return;
            }
            record.state = 'error';
            record.error = error instanceof Error ? error.message : String(error);
            this.emitBLEFleet();
            throw error;
        }
    }

    public async retryBluetoothRobot(sessionId: string): Promise<void> {
        const record = this.requireBLESession(sessionId);
        await record.connection.disconnect();
        if (record.initializationPromise) {
            await this.waitForBLEInitialization(record);
        }
        record.initialized = false;
        await this.reconnectBluetoothRobot(sessionId);
    }

    public async repairBluetoothRobotOverUSB(
        sessionId: string,
        port: SerialPort,
        onProgress: (percent: number, message: string) => void = () => undefined,
    ): Promise<string | undefined> {
        const bluetooth = this.requireBLESession(sessionId);
        const advertisedSuffix = bluetooth.deviceName?.match(/^XRP-([0-9a-f]{5})$/i)?.[1].toLowerCase();
        if (!advertisedSuffix) {
            throw new Error('Cannot verify this Bluetooth XRP against a USB port. No robot files were changed.');
        }

        if (bluetooth.connection.isConnected()) await bluetooth.connection.disconnect();
        if (bluetooth.initializationPromise) await this.waitForBLEInitialization(bluetooth);

        onProgress(20, 'Opening the USB connection...');
        let usb = [...this.usbSessions.values()].find((record) => record.connection.getPortHandle() === port);
        if (usb && !usb.connection.isConnected()) await usb.connection.reconnect();
        if (!usb) {
            await this.addUSBRobot(port);
            usb = [...this.usbSessions.values()].find((record) => record.connection.getPortHandle() === port);
        }
        if (!usb?.connection.isConnected() || usb.state !== 'connected') {
            throw new Error('The selected USB XRP did not finish initializing. No robot files were changed.');
        }
        if (usb.runtimeState !== 'idle' || usb.commands.BUSY) {
            throw new Error('The selected USB XRP is busy. Stop its program before repairing Bluetooth.');
        }

        onProgress(35, 'Verifying the XRP identity...');
        const identityOutput = await usb.commands.executeRawUtility(
            "import machine\nprint('XRP_REPAIR_ID=' + ''.join('{:02x}'.format(byte) for byte in machine.unique_id()))\nprint('XRP_REPAIR_ID_DONE')",
            'XRP_REPAIR_ID_DONE',
        );
        const usbIdentity = identityOutput.join('\n').match(/XRP_REPAIR_ID=([0-9a-f]+)/i)?.[1].toLowerCase();
        if (!usbIdentity || !usbIdentity.endsWith(advertisedSuffix)) {
            throw new Error(`The selected USB port is not ${bluetooth.deviceName}. No robot files were changed.`);
        }

        onProgress(50, 'Running a clean program on the XRP...');
        await usb.commands.prepareForRun();
        const cleanupPath = `/__xrp_ble_repair_${Date.now().toString(36)}.py`;
        await usb.commands.uploadFile(cleanupPath, 'print("A")\n', false);
        try {
            const output = await usb.commands.executeRawUtility(
                `exec(open(${JSON.stringify(cleanupPath)}).read())\nprint('XRP_REPAIR_PROGRAM_DONE')`,
                'XRP_REPAIR_PROGRAM_DONE',
            );
            if (!output.some((line) => line.includes('XRP_REPAIR_PROGRAM_DONE'))) {
                throw new Error('The cleanup program did not finish. Boot files were not changed.');
            }
        } finally {
            await usb.commands.executeRawUtility(
                `import os\nos.remove(${JSON.stringify(cleanupPath)})\nprint('XRP_REPAIR_CLEANUP_DONE')`,
                'XRP_REPAIR_CLEANUP_DONE',
            );
        }

        onProgress(70, 'Backing up main.py and disabling autorun safely...');
        const bootSafety = createBootSafetyClient(
            async (script) => (await usb.commands.executeRawUtility(script, 'BOOT_SAFETY:SCRIPT_DONE')).join('\r\n'),
            () => usb.connection.isConnected(),
        );
        const report = await bootSafety.disableAutorun();
        if (report.mainIsSafe !== true) throw new Error('The XRP did not confirm safe startup.');
        const backupPath = report.backupPath;
        bluetooth.initialized = false;
        bluetooth.checkedStartupLauncher = true;
        try {
            onProgress(85, 'Resetting the XRP and closing the USB session...');
            try {
                await usb.connection.writeToDevice('import machine; machine.reset()\r');
                await new Promise((resolve) => setTimeout(resolve, 250));
            } finally {
                await usb.connection.disconnect();
            }
            await new Promise((resolve) => setTimeout(resolve, 1200));
            onProgress(100, 'Connection restored. Ready to select the XRP over Bluetooth.');
            return backupPath;
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            throw new Error(`Safe startup is installed${backupPath ? ` (backup: ${backupPath})` : ''}, but reset or USB cleanup failed: ${detail}`);
        }
    }

    private async waitForBLEInitialization(record: BLERobotSessionRecord): Promise<void> {
        const initialization = record.initializationPromise;
        if (!initialization) return;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
            await Promise.race([
                initialization.catch(() => undefined),
                new Promise<never>((_, reject) => {
                    timeout = setTimeout(() => reject(new Error('The previous Bluetooth initialization is still stopping. Try again shortly.')), 10000);
                }),
            ]);
        } finally {
            if (timeout) clearTimeout(timeout);
        }
    }

    public async disconnectBluetoothRobot(sessionId: string): Promise<void> {
        await this.requireBLESession(sessionId).connection.disconnect();
    }

    public async removeBluetoothRobot(sessionId: string): Promise<void> {
        const record = this.requireBLESession(sessionId);
        if (record.connection.isConnected() || record.connection.getDevice()?.gatt?.connected) {
            await record.connection.disconnect();
        }
        this.bleSessions.delete(sessionId);
        await getRobotFleetManager().removeExternalRobot(this.runtimeExternalKey('bluetooth', sessionId));
        if (this.activeBLESessionId === sessionId) this.activeBLESessionId = null;
        this.emitBLEFleet();
    }

    public renameBluetoothRobot(sessionId: string, alias: string): void {
        const record = this.requireBLESession(sessionId);
        const normalized = this.normalizeTeamAlias(alias);
        if (!normalized) throw new Error('Robot alias cannot be empty.');
        record.alias = normalized;
        getRobotFleetManager().renameExternalRobot(this.runtimeExternalKey('bluetooth', sessionId), normalized);
        this.emitBLEFleet();
    }

    public async disconnectAllBluetooth(): Promise<void> {
        const connected = [...this.bleSessions.values()].filter((record) =>
            record.connection.isConnected() || record.connection.getDevice()?.gatt?.connected,
        );
        for (const record of connected) await record.connection.disconnect();
    }

    public getBLEFleetSnapshot(): BLERobotFleetSnapshot {
        const sessions: BLERobotSessionSnapshot[] = [...this.bleSessions.values()].map((record) => ({
            sessionId: record.sessionId,
            alias: record.alias,
            state: record.state,
            runtimeState: record.runtimeState,
            active: record.sessionId === this.activeBLESessionId,
            deviceName: record.deviceName,
            browserDeviceId: record.browserDeviceId,
            bluetoothContextPreloaded: record.bluetoothContextPreloaded,
            programFiles: this.getProgramFilesForRecord(record),
            lastRunStartedAt: record.lastRunStartedAt,
            lastRunFinishedAt: record.lastRunFinishedAt,
            error: record.error,
        }));
        return {
            supported: typeof navigator !== 'undefined' && Boolean(navigator.bluetooth),
            activeSessionId: this.activeBLESessionId,
            sessions,
        };
    }

    public isBluetoothDeviceClaimed(device: BluetoothDevice, requester: BluetoothConnection): boolean {
        return [...this.bleSessions.values()].some((record) =>
            record.connection !== requester && record.connection.getDevice()?.id === device.id,
        );
    }

    public getActiveRobotSessionId(): string | null {
        return this.activeUSBSessionId ?? this.activeBLESessionId;
    }

    public isActiveIDERobotReady(): boolean {
        const record = this.getActiveRobotRecord();
        return record?.state === 'connected' && record.connection.isConnected();
    }

    public getActiveRobotRuntimeState(): IDERobotRuntimeState {
        const active = this.getActiveRobotRecord();
        return active?.runtimeState ?? 'idle';
    }

    public getActiveRobotTerminalBuffer(): string {
        return this.getActiveRobotRecord()?.terminalBuffer ?? '';
    }

    public consumeActiveRobotTerminalBuffer(): string {
        return this.getActiveRobotTerminalBuffer();
    }

    public appendActiveRobotTerminalBuffer(data: string): void {
        const active = this.getActiveRobotRecord();
        if (!active || !data) return;
        this.appendTerminalBuffer(active, data);
    }

    public appendRobotTerminalBuffer(sessionId: string, data: string): void {
        const record = this.getRobotRecord(sessionId);
        if (!record || !data) return;
        this.appendTerminalBuffer(record, data);
    }

    public getRobotTerminalBuffer(sessionId: string): string {
        return this.getRobotRecord(sessionId)?.terminalBuffer ?? '';
    }

    public setRobotTerminalBuffer(sessionId: string, data: string): void {
        const record = this.getRobotRecord(sessionId);
        if (!record) return;
        record.terminalBuffer = data;
    }

    public subscribeRobotTerminal(sessionId: string, listener: RobotTerminalListener): () => void {
        if (!this.getRobotRecord(sessionId)) {
            throw new Error(`Unknown XRP session: ${sessionId}`);
        }
        if (!this.terminalListeners) this.terminalListeners = new Map<string, Set<RobotTerminalListener>>();
        let listeners = this.terminalListeners.get(sessionId);
        if (!listeners) {
            listeners = new Set<RobotTerminalListener>();
            this.terminalListeners.set(sessionId, listeners);
        }
        listeners.add(listener);
        return () => {
            const current = this.terminalListeners.get(sessionId);
            current?.delete(listener);
            if (current?.size === 0) this.terminalListeners.delete(sessionId);
        };
    }

    public writeRobotTerminalData(sessionId: string, data: string): void {
        if (!data) return;
        const record = this.getRobotRecord(sessionId);
        if (!record) throw new Error(`Unknown XRP session: ${sessionId}`);
        if (!record.connection.isConnected()) return;
        if (record.connection.isBusy()) return;
        record.connection.writeToDevice(data);
    }

    public markActiveRobotRuntimeState(runtimeState: IDERobotRuntimeState): void {
        const active = this.getActiveRobotRecord();
        if (!active) return;
        this.setRobotRuntimeState(active, runtimeState);
    }

    public markRobotRuntimeState(sessionId: string, runtimeState: IDERobotRuntimeState): void {
        const record = this.getRobotRecord(sessionId);
        if (!record) throw new Error(`Unknown XRP session: ${sessionId}`);
        this.setRobotRuntimeState(record, runtimeState);
    }

    public async getRobotRunPreflight(sessionId: string): Promise<IDERobotRunPreflight> {
        const record = this.getRobotRecord(sessionId);
        if (!record) throw new Error(`Unknown XRP session: ${sessionId}`);
        if (!record.connection.isConnected()) throw new Error(`${record.alias} is disconnected.`);
        const transport = this.usbSessions.has(sessionId) ? 'usb' : 'bluetooth';
        return {
            voltage: await record.commands.batteryVoltage(),
            isNanoXRP: record.commands.isNanoXRP(),
            xrpDrive: record.commands.getXRPDrive(),
            transport,
        };
    }

    public getConnectedIDERobots(sessionIds?: string[]): IDERobotTargetSnapshot[] {
        const requested = sessionIds ? new Set(sessionIds) : null;
        const usb = [...this.usbSessions.values()]
            .filter((record) => record.connection.isConnected() && (!requested || requested.has(record.sessionId)))
            .map((record): IDERobotTargetSnapshot => ({
                sessionId: record.sessionId,
                alias: record.alias,
                transport: 'usb',
            }));
        const bluetooth = [...this.bleSessions.values()]
            .filter((record) => record.state === 'connected' && record.connection.isConnected() &&
                (!requested || requested.has(record.sessionId)))
            .map((record): IDERobotTargetSnapshot => ({
                sessionId: record.sessionId,
                alias: record.alias,
                transport: 'bluetooth',
            }));
        return [...usb, ...bluetooth];
    }

    public async saveFileToRobots(
        sessionIds: string[],
        path: string,
        content: string,
    ): Promise<void> {
        const targets = this.resolveCommandTargets(sessionIds);
        await Promise.all(targets.map(({ commands }) => commands.uploadFile(path, content, false)));
        if (sessionIds.includes(this.getActiveRobotSessionId() ?? '')) {
            const active = this.getActiveRobotRecord();
            if (active) {
                if (active.runtimeState === 'idle') {
                    await this.refreshFilesystemForRecord(active);
                } else {
                    this.emitCachedFilesystem(active);
                }
            }
        }
    }

    public async runProgramOnRobots(
        sessionIds: string[],
        path: string,
        content: string,
    ): Promise<void> {
        CommandToXRPMgr.assertSessionProgramPath(path);
        const targets = this.resolveCommandTargets(sessionIds);
        const records = targets.flatMap(({ sessionId }) => {
            const record = this.getRobotRecord(sessionId);
            return record ? [record] : [];
        });
        for (const record of records) {
            record.error = undefined;
            this.setRobotRuntimeState(record, 'starting');
        }

        let phase = 'preparing the run';
        try {
            if (targets.length > 1) {
                for (const { sessionId, commands } of targets) {
                    const record = this.getRobotRecord(sessionId);
                    phase = `preparing ${record?.alias ?? sessionId} for the run`;
                    await commands.prepareForRun();
                }
            }
            const usesTeamCommunication = programUsesTeamCommunication(content);
            if (usesTeamCommunication) {
                phase = 'checking the team communication library';
                await this.prepareTeamCommunication(sessionIds);
            }
            for (const { sessionId, commands } of targets) {
                const record = this.getRobotRecord(sessionId);
                const alias = record?.alias ?? sessionId;
                const robotScopedContent = buildRobotScopedProgramContent(content, alias);
                const programByteLength = new TextEncoder().encode(robotScopedContent).length;
                const targetSuffix = targets.length > 1 ? ` to ${alias}` : "";
                phase = `uploading ${path}${targetSuffix}`;
                await commands.uploadFile(path, robotScopedContent, false);
                phase = `verifying ${path}${targets.length > 1 ? ` on ${alias}` : ""}`;
                await commands.verifyUploadedFiles([{
                    path,
                    byteLength: programByteLength,
                }]);
            }
            if (usesTeamCommunication) {
                phase = 'starting the team coordinator';
                await this.prepareTeamRuntime(sessionIds);
            }
            phase = `executing ${path}`;
            await Promise.all(targets.map(async ({ sessionId, commands }) => {
                const record = this.getRobotRecord(sessionId);
                if (record) this.setRobotRuntimeState(record, 'running');
                try {
                    await commands.runProgram(path, { refreshFilesystem: false, emitProgramExecuted: false });
                } finally {
                    if (record) this.setRobotRuntimeState(record, 'idle');
                }
            }));
            if (sessionIds.includes(this.getActiveRobotSessionId() ?? '')) {
                phase = 'refreshing the XRP filesystem';
                const active = this.getActiveRobotRecord();
                if (active) await this.refreshFilesystemForRecord(active);
            }
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            const aliases = records.map((record) => record.alias).join(', ') || 'XRP';
            const message = `${aliases} Run failed while ${phase}: ${detail}`;
            for (const record of records) record.error = message;
            this.emitUSBFleet();
            this.emitBLEFleet();
            throw new Error(message);
        } finally {
            for (const record of records) {
                if (record.runtimeState !== 'idle') this.setRobotRuntimeState(record, 'idle');
            }
        }
    }

    public async runPreferredProgramsOnRobots(requests: PreferredRobotProgramRequest[]): Promise<void> {
        const normalizedRequests = this.normalizePreferredProgramRequests(requests);
        const targets = this.resolveCommandTargets(normalizedRequests.map((request) => request.sessionId));
        const pathBySessionId = new Map(normalizedRequests.map((request) => [request.sessionId, request.path]));
        const records = targets.flatMap(({ sessionId }) => {
            const record = this.getRobotRecord(sessionId);
            return record ? [record] : [];
        });
        for (const record of records) {
            record.error = undefined;
            this.setRobotRuntimeState(record, 'starting');
        }

        let phase = 'preparing the preferred program run';
        try {
            if (targets.length > 1) {
                for (const { sessionId, commands } of targets) {
                    const record = this.getRobotRecord(sessionId);
                    phase = `preparing ${record?.alias ?? sessionId} for the run`;
                    await commands.prepareForRun();
                }
            }

            const sourceBySessionId = new Map<string, string>();
            for (const { sessionId, commands } of targets) {
                const path = pathBySessionId.get(sessionId)!;
                const record = this.getRobotRecord(sessionId);
                phase = `reading ${path} on ${record?.alias ?? sessionId}`;
                const bytes = await commands.getFileContents(path);
                sourceBySessionId.set(sessionId, new TextDecoder().decode(new Uint8Array(bytes)));
            }

            const usesTeamCommunication = [...sourceBySessionId.values()].some(programUsesTeamCommunication);
            if (usesTeamCommunication) {
                phase = 'checking the team communication library';
                await this.prepareTeamCommunication(normalizedRequests.map((request) => request.sessionId));
            }

            if (usesTeamCommunication) {
                phase = 'starting the team coordinator';
                await this.prepareTeamRuntime(normalizedRequests.map((request) => request.sessionId));
            }

            phase = 'executing preferred programs';
            await Promise.all(targets.map(async ({ sessionId, commands }) => {
                const record = this.getRobotRecord(sessionId);
                if (record) this.setRobotRuntimeState(record, 'running');
                try {
                    await commands.runProgram(pathBySessionId.get(sessionId)!, { refreshFilesystem: false, emitProgramExecuted: false });
                } finally {
                    if (record) this.setRobotRuntimeState(record, 'idle');
                }
            }));

            if (normalizedRequests.some((request) => request.sessionId === this.getActiveRobotSessionId())) {
                phase = 'refreshing the XRP filesystem';
                const active = this.getActiveRobotRecord();
                if (active) await this.refreshFilesystemForRecord(active);
            }
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            const aliases = records.map((record) => record.alias).join(', ') || 'XRP';
            const message = `${aliases} Preferred run failed while ${phase}: ${detail}`;
            for (const record of records) record.error = message;
            this.emitUSBFleet();
            this.emitBLEFleet();
            throw new Error(message);
        } finally {
            for (const record of records) {
                if (record.runtimeState !== 'idle') this.setRobotRuntimeState(record, 'idle');
            }
        }
    }

    public async stopProgramsOnRobots(sessionIds: string[]): Promise<void> {
        const targets = [...new Set(sessionIds)].flatMap((sessionId) => {
            const usb = this.usbSessions.get(sessionId);
            if (usb?.connection.isConnected()) return [{ sessionId, commands: usb.commands }];
            const bluetooth = this.bleSessions.get(sessionId);
            if (bluetooth?.connection.isConnected()) return [{ sessionId, commands: bluetooth.commands }];
            return [];
        });
        for (const { sessionId } of targets) {
            const record = this.getRobotRecord(sessionId);
            if (record) this.setRobotRuntimeState(record, 'stopping');
        }
        await Promise.all(targets.map(async ({ sessionId, commands }) => {
            try {
                await commands.stopProgram();
            } finally {
                const record = this.getRobotRecord(sessionId);
                if (record) this.setRobotRuntimeState(record, 'idle');
            }
        }));
    }

    private resolveCommandTargets(
        sessionIds: string[],
        requireConnected: boolean = true,
    ): Array<{ sessionId: string; commands: CommandToXRPMgr }> {
        const uniqueIds = [...new Set(sessionIds)];
        if (uniqueIds.length === 0) throw new Error('No XRP robots are assigned to this multi-robot tab.');
        return uniqueIds.map((sessionId) => {
            const usb = this.usbSessions.get(sessionId);
            if (usb) {
                if (requireConnected && !usb.connection.isConnected()) throw new Error(`${usb.alias} is disconnected.`);
                if (usb.commands.BUSY) {
                    throw new Error(`${usb.alias} is busy. Wait for its current IDE operation to finish.`);
                }
                return { sessionId, commands: usb.commands };
            }
            const bluetooth = this.bleSessions.get(sessionId);
            if (bluetooth) {
                if (requireConnected && (!bluetooth.connection.isConnected() || bluetooth.state !== 'connected')) {
                    throw new Error(`${bluetooth.alias} Bluetooth IDE is not ready.`);
                }
                if (bluetooth.commands.BUSY) {
                    throw new Error(`${bluetooth.alias} is busy. Wait for its current IDE operation to finish.`);
                }
                return { sessionId, commands: bluetooth.commands };
            }
            throw new Error(`Unknown XRP session: ${sessionId}`);
        });
    }

    private async prepareTeamCommunication(sessionIds: string[]): Promise<void> {
        const uniqueIds = [...new Set(sessionIds)];
        const usbRecords: USBRobotSessionRecord[] = [];
        const bluetoothRecords: BLERobotSessionRecord[] = [];
        for (const sessionId of uniqueIds) {
            const usb = this.usbSessions.get(sessionId);
            if (usb) {
                if (!usb.connection.hasRuntimeDataChannel()) {
                    throw new Error(`${usb.alias} USB serial channel is unavailable for team messaging.`);
                }
                usbRecords.push(usb);
                continue;
            }
            const bluetooth = this.bleSessions.get(sessionId);
            if (!bluetooth) throw new Error(`Unknown XRP session: ${sessionId}`);
            if (!bluetooth.connection.hasRuntimeDataChannel()) {
                throw new Error(`${bluetooth.alias} firmware does not expose the BLE DATA channel required for team messaging.`);
            }
            bluetoothRecords.push(bluetooth);
        }

        const plans: Array<{
            record: IDERobotSessionRecord;
            transportMode: TeamTransportMode;
        }> = [
            ...usbRecords.map((record) => ({
                record,
                transportMode: 'usb' as const,
            })),
            ...bluetoothRecords.map((record) => ({
                record,
                transportMode: record.connection.hasDedicatedRuntimeDataChannel()
                    ? 'bluetooth' as const
                    : 'bluetooth_uart' as const,
            })),
        ];

        for (const { record, transportMode } of plans) {
            await this.prepareTeamLibraryForRecord(record, transportMode);
        }
    }

    private async prepareTeamLibraryForRecord(
        record: IDERobotSessionRecord,
        transportMode: TeamTransportMode,
    ): Promise<void> {
        const encoder = new TextEncoder();
        const libraryFileSizes = MULTI_AGENT_LIBRARY_FILES.map((file) => ({
            path: file.path,
            byteLength: encoder.encode(file.content).length,
        }));
        const manifestFile = {
            path: MULTI_AGENT_LIBRARY_MANIFEST.path,
            byteLength: encoder.encode(MULTI_AGENT_LIBRARY_MANIFEST.content).length,
        };
        const transportPath = '/lib/MultiAgentLib/_transport_config.py';
        const transportContent = `TRANSPORT = "${transportMode}"\n`;
        const transportFile = {
            path: transportPath,
            byteLength: encoder.encode(transportContent).length,
        };

        if (!record.multiAgentLibraryInstalled) {
            try {
                await record.commands.verifyUploadedFiles([manifestFile]);
                record.multiAgentLibraryInstalled = true;
            } catch {
                await record.commands.uploadFileBatch(
                    [
                        ...MULTI_AGENT_LIBRARY_FILES.map((file) => ({
                            path: file.path,
                            content: file.content,
                        })),
                        {
                            path: MULTI_AGENT_LIBRARY_MANIFEST.path,
                            content: MULTI_AGENT_LIBRARY_MANIFEST.content,
                        },
                        {
                            path: transportPath,
                            content: transportContent,
                        },
                    ],
                );
                await record.commands.verifyUploadedFiles([
                    ...libraryFileSizes,
                    manifestFile,
                    transportFile,
                ]);
                record.multiAgentLibraryInstalled = true;
                record.teamTransportConfigured = true;
                record.teamTransportMode = transportMode;
            }
        }
        if (!record.teamTransportConfigured || record.teamTransportMode !== transportMode) {
            await record.commands.uploadFile(transportPath, transportContent, false);
            await record.commands.verifyUploadedFiles([transportFile]);
            record.teamTransportConfigured = true;
            record.teamTransportMode = transportMode;
        }
    }

    private async prepareTeamRuntime(sessionIds: string[]): Promise<void> {
        const uniqueIds = [...new Set(sessionIds)];
        const usbRecords = uniqueIds.flatMap((sessionId) => {
            const record = this.usbSessions.get(sessionId);
            return record ? [record] : [];
        });
        const bluetoothRecords = uniqueIds.flatMap((sessionId) => {
            const record = this.bleSessions.get(sessionId);
            return record ? [record] : [];
        });
        const fleet = getRobotFleetManager();
        await Promise.all(usbRecords.map((record) => fleet.attachExternalRobot(
            this.runtimeExternalKey('usb', record.sessionId),
            new USBIDETransport(record.connection),
            record.alias,
        )));
        await Promise.all(bluetoothRecords.map((record) => fleet.attachExternalRobot(
            this.runtimeExternalKey('bluetooth', record.sessionId),
            new BluetoothIDETransport(record.connection),
            record.alias,
        )));
        for (const record of usbRecords) {
            fleet.prepareExternalRobotRun(this.runtimeExternalKey('usb', record.sessionId));
        }
        for (const record of bluetoothRecords) {
            fleet.prepareExternalRobotRun(this.runtimeExternalKey('bluetooth', record.sessionId));
        }
    }

    private runtimeExternalKey(transport: 'usb' | 'bluetooth', sessionId: string): string {
        return `${transport}-ide:${sessionId}`;
    }

    private normalizeTeamAlias(alias: string): string {
        let normalized = alias.trim();
        const encoder = new TextEncoder();
        while (normalized && encoder.encode(normalized).length > 32) {
            normalized = normalized.slice(0, -1);
        }
        return normalized;
    }

    /** Called by connection implementations whenever their physical state changes. */
    public async connectCallback(
        state: ConnectionState,
        connType: ConnectionType,
        source?: Connection,
    ): Promise<void> {
        if (connType === ConnectionType.USB) {
            const usbConnection = source instanceof USBConnection
                ? source
                : this.connections[ConnectionType.USB] as USBConnection;
            const record = this.ensureUSBSession(usbConnection);

            if (state === ConnectionState.Connected) {
                await this.initializeUSBSession(record);
            } else if (state === ConnectionState.Disconnected) {
                record.runtimeState = 'idle';
                record.state = 'disconnected';
                record.error = undefined;
                if (record.sessionId === this.activeUSBSessionId) {
                    record.connection.setIDEActive(false);
                    this.activeUSBSessionId = null;
                    this.activeConnection = null;
                    this.appMgr.emit(EventType.EVENT_CONNECTION_STATUS, ConnectionState.Disconnected.toString());
                    this.appMgr.emit(EventType.EVENT_FILESYS, '{}');
                }
                this.emitUSBFleet();
            }
            return;
        }

        if (!(source instanceof BluetoothConnection)) return;
        const bluetooth = source;
        const record = this.ensureBLESession(bluetooth);
        if (state === ConnectionState.Connected) {
            const shouldResume = record.resumeActive && (!this.activeConnection || this.activeConnection === bluetooth);
            if (!record.initialized || shouldResume || !this.activeConnection) {
                await this.initializeBLESession(record);
            } else {
                record.resumeActive = false;
                record.state = 'connected';
                record.error = undefined;
                record.connection.setIDEActive(false);
                this.emitBLEFleet();
            }
        } else if (state === ConnectionState.Disconnected) {
            const wasActive = record.sessionId === this.activeBLESessionId;
            record.runtimeState = 'idle';
            if (bluetooth.isRecovering()) {
                record.state = 'reconnecting';
                record.error = undefined;
                record.resumeActive = wasActive;
                this.emitBLEFleet();
                return;
            }
            record.state = 'disconnected';
            record.initialized = false;
            record.resumeActive = wasActive;
            record.connection.setIDEActive(false);
            if (wasActive) {
                this.activeBLESessionId = null;
                this.activeConnection = null;
                this.appMgr.emit(EventType.EVENT_CONNECTION_STATUS, ConnectionState.Disconnected.toString());
                this.appMgr.emit(EventType.EVENT_FILESYS, '{}');
            }
            this.emitBLEFleet();
        }
    }

    private async initializeBLESession(record: BLERobotSessionRecord): Promise<void> {
        if (record.initializationPromise) {
            await record.initializationPromise;
            return;
        }
        const initialization = this.bleInitializationQueue
            .catch(() => undefined)
            .then(() => this.performBLESessionInitialization(record));
        this.bleInitializationQueue = initialization.catch(() => undefined);
        record.initializationPromise = initialization;
        try {
            await initialization;
        } finally {
            if (record.initializationPromise === initialization) {
                record.initializationPromise = undefined;
            }
        }
    }

    private async performBLESessionInitialization(record: BLERobotSessionRecord): Promise<void> {
        if (!record.connection.isConnected() || record.connection.wasManuallyDisconnected()) return;
        record.state = 'initializing';
        record.error = undefined;
        record.deviceName = record.connection.getDeviceName();
        record.browserDeviceId = record.connection.getBrowserDeviceId();
        this.activateBLERecord(record);
        this.appMgr.emit(EventType.EVENT_CONNECTION_STATUS, ConnectionState.Busy.toString());
        this.appMgr.emit(EventType.EVENT_FILESYS, '{}');
        this.emitBLEFleet();

        let phase = 'entering the MicroPython REPL';
        try {
            if (!(await record.connection.getToREPL())) {
                throw new Error('The XRP did not return to the MicroPython console. Use Repair connection to continue over USB.');
            }
            phase = 'checking the startup file';
            await this.migrateBluetoothStartup(record);
            if (record.connection.wasManuallyDisconnected()) return;
            phase = 'reading the XRP filesystem';
            await this.refreshFilesystemForRecord(record, false);
            this.updateBluetoothPreloadState(record);
            phase = 'clearing the previous run state';
            await this.cmdToXRPMgr.clearIsRunning();
            phase = 'checking the XRP firmware';
            this.xrpID = await this.cmdToXRPMgr.checkIfNeedUpdate();
            record.commands.copyHardwareStateFrom(this.cmdToXRPMgr);
            this.IDSet(ConnectionType.BLUETOOTH);
            phase = 'checking installed plugins';
            await this.pluginMgr.pluginCheck();
            phase = 'confirming the MicroPython prompt';
            if (record.connection.wasManuallyDisconnected()) return;
            if (!(await record.connection.checkPrompt())) {
                throw new Error('The XRP console is not ready for file operations.');
            }
            record.initialized = true;
            record.resumeActive = false;
            record.state = 'connected';
            this.appMgr.emit(EventType.EVENT_CONNECTION_STATUS, ConnectionState.Connected.toString());
            this.emitCachedFilesystem(record);
        } catch (error) {
            record.initialized = false;
            if (record.connection.wasManuallyDisconnected()) return;
            record.state = 'error';
            const detail = error instanceof Error ? error.message : String(error);
            record.error = `${phase} failed: ${detail}`;
            throw new Error(record.error);
        } finally {
            this.appMgr.emit(EventType.EVENT_HIDE_BLUETOOTH_CONNECTING, 'hide-bluetooth-connecting');
            this.emitBLEFleet();
        }
    }

    private async migrateBluetoothStartup(record: BLERobotSessionRecord): Promise<void> {
        if (record.checkedStartupLauncher) return;
        const execute = async (script: string) => {
            const marker = 'BOOT_SAFETY:SCRIPT_DONE';
            const output = await record.commands.executeRawUtility(script, marker, 35);
            if (!output.some((line) => line.trim().endsWith(marker))) {
                throw new Error('The startup check did not finish.');
            }
            return output.join('\r\n');
        };
        try {
            const digest = await findLegacyLauncher(execute);
            if (!record.connection.isConnected()) return;
            if (digest && window.confirm(
                `${record.alias} is set to run the last program at startup. Back up /main.py and enable safe startup?`,
            )) {
                const bootSafety = createBootSafetyClient(execute, () => record.connection.isConnected());
                const report = await bootSafety.disableAutorun(digest);
                if (report.mainIsSafe !== true) throw new Error('Safe startup could not be verified.');
                this.appMgr.emit(EventType.EVENT_BLE_STARTUP_STATUS, {
                    sessionId: record.sessionId,
                    message: report.backupPath
                        ? `Safe startup enabled. Previous /main.py backed up to ${report.backupPath}.`
                        : 'Safe startup is enabled.',
                });
            }
            record.checkedStartupLauncher = true;
        } catch (error) {
            console.warn('Could not check or migrate the XRP startup file:', error);
            if (record.connection.isConnected()) {
                this.appMgr.emit(EventType.EVENT_BLE_STARTUP_STATUS, {
                    sessionId: record.sessionId,
                    message: 'Startup verification could not finish. Use Boot Safety over USB if the connection problem returns.',
                });
            }
        }
    }

    private activateBLERecord(record: BLERobotSessionRecord): void {
        const previous = this.getActiveRobotRecord();
        if (previous && previous.connection !== record.connection) {
            this.routeOutputToBuffer(previous);
        }
        for (const session of this.usbSessions.values()) session.connection.setIDEActive(false);
        for (const session of this.bleSessions.values()) {
            session.connection.setIDEActive(session.connection === record.connection);
        }
        this.activeConnection = record.connection;
        this.activeUSBSessionId = null;
        this.activeBLESessionId = record.sessionId;
        this.cmdToXRPMgr.setConnection(record.connection);
        this.broadcastActiveRuntimeState();
        this.emitUSBFleet();
    }

    private ensureBLESession(connection: BluetoothConnection): BLERobotSessionRecord {
        const existing = this.findBLESession(connection);
        if (existing) return existing;
        this.bleSessionSequence += 1;
        const deviceName = connection.getDeviceName();
        const record: BLERobotSessionRecord = {
            sessionId: `ble-xrp-${Date.now()}-${this.bleSessionSequence}`,
            alias: deviceName || `XRP Bluetooth ${this.bleSessionSequence}`,
            connection,
            state: 'connecting',
            initialized: false,
            resumeActive: false,
            runtimeState: 'idle',
            deviceName,
            browserDeviceId: connection.getBrowserDeviceId(),
            terminalBuffer: '',
            commands: this.createSessionCommandManager(connection),
            multiAgentLibraryInstalled: false,
            teamTransportConfigured: false,
            bluetoothContextPreloaded: false,
        };
        this.bleSessions.set(record.sessionId, record);
        return record;
    }

    private findBLESession(connection: BluetoothConnection): BLERobotSessionRecord | undefined {
        return [...this.bleSessions.values()].find((record) => record.connection === connection);
    }

    private requireBLESession(sessionId: string): BLERobotSessionRecord {
        const record = this.bleSessions.get(sessionId);
        if (!record) throw new Error(`Unknown Bluetooth XRP session: ${sessionId}`);
        return record;
    }

    private emitBLEFleet(): void {
        this.appMgr.emit(EventType.EVENT_BLE_IDE_FLEET, JSON.stringify(this.getBLEFleetSnapshot()));
    }

    private async initializeUSBSession(record: USBRobotSessionRecord): Promise<void> {
        record.state = 'initializing';
        record.error = undefined;
        const portInfo = record.connection.getPortInfo();
        record.usbVendorId = portInfo?.usbVendorId;
        record.usbProductId = portInfo?.usbProductId;
        this.activateUSBRecord(record);
        this.emitUSBFleet();

        try {
            if (!(await record.connection.getToREPL())) {
                throw new Error('The XRP did not enter the MicroPython REPL. Reset it and try again.');
            }
            this.appMgr.emit(EventType.EVENT_CONNECTION_STATUS, ConnectionState.Connected.toString());
            await this.refreshFilesystemForRecord(record);
            this.updateBluetoothPreloadState(record);
            await record.connection.getToNormal();
            await this.cmdToXRPMgr.resetTerminal();
            await this.cmdToXRPMgr.clearIsRunning();
            this.xrpID = await this.cmdToXRPMgr.checkIfNeedUpdate();
            record.commands.copyHardwareStateFrom(this.cmdToXRPMgr);
            this.IDSet(ConnectionType.USB);
            await this.pluginMgr.pluginCheck();
            record.initialized = true;
            record.state = 'connected';
        } catch (error) {
            record.state = 'error';
            record.error = error instanceof Error ? error.message : String(error);
            throw error;
        } finally {
            this.emitUSBFleet();
        }
    }

    private activateUSBRecord(record: USBRobotSessionRecord): void {
        const previous = this.getActiveRobotRecord();
        if (previous && previous.connection !== record.connection) {
            this.routeOutputToBuffer(previous);
        }
        for (const session of this.usbSessions.values()) {
            session.connection.setIDEActive(session.connection === record.connection);
        }
        for (const session of this.bleSessions.values()) session.connection.setIDEActive(false);
        this.activeConnection = record.connection;
        this.activeUSBSessionId = record.sessionId;
        this.activeBLESessionId = null;
        this.connections[ConnectionType.USB] = record.connection;
        this.cmdToXRPMgr.setConnection(record.connection);
        this.broadcastActiveRuntimeState();
        this.emitBLEFleet();
    }

    private ensureUSBSession(connection: USBConnection): USBRobotSessionRecord {
        const existing = this.findUSBSession(connection);
        if (existing) return existing;

        this.usbSessionSequence += 1;
        const record: USBRobotSessionRecord = {
            sessionId: `usb-xrp-${Date.now()}-${this.usbSessionSequence}`,
            alias: `XRP USB ${this.usbSessionSequence}`,
            connection,
            state: 'connecting',
            initialized: false,
            runtimeState: 'idle',
            terminalBuffer: '',
            commands: this.createSessionCommandManager(connection),
            multiAgentLibraryInstalled: false,
            teamTransportConfigured: false,
            bluetoothContextPreloaded: false,
        };
        this.usbSessions.set(record.sessionId, record);
        return record;
    }

    private findUSBSession(connection: USBConnection): USBRobotSessionRecord | undefined {
        return [...this.usbSessions.values()].find((record) => record.connection === connection);
    }

    private requireUSBSession(sessionId: string): USBRobotSessionRecord {
        const record = this.usbSessions.get(sessionId);
        if (!record) throw new Error(`Unknown USB XRP session: ${sessionId}`);
        return record;
    }

    private emitUSBFleet(): void {
        this.appMgr.emit(EventType.EVENT_USB_FLEET, JSON.stringify(this.getUSBFleetSnapshot()));
    }

    private getRobotRecord(sessionId: string): IDERobotSessionRecord | undefined {
        return this.usbSessions.get(sessionId) ?? this.bleSessions.get(sessionId);
    }

    private getActiveRobotRecord(): IDERobotSessionRecord | undefined {
        const activeUSB = this.activeUSBSessionId ? this.usbSessions.get(this.activeUSBSessionId) : undefined;
        if (activeUSB) return activeUSB;
        return this.activeBLESessionId ? this.bleSessions.get(this.activeBLESessionId) : undefined;
    }

    private appendTerminalBuffer(record: IDERobotSessionRecord, data: string): void {
        const maximumLength = 12000;
        record.terminalBuffer = (record.terminalBuffer + data).slice(-maximumLength);
        const listeners = this.terminalListeners?.get(record.sessionId);
        if (!listeners) return;
        for (const listener of listeners) {
            try {
                listener(data);
            } catch (error) {
                console.warn(`Terminal listener failed for ${record.alias}:`, error);
            }
        }
    }

    private async refreshFilesystemForRecord(record: IDERobotSessionRecord, publish = true): Promise<void> {
        const filesystemJson = await record.commands.getOnBoardFSTree(false);
        if (filesystemJson) record.filesystemCache = filesystemJson;
        if (publish && record === this.getActiveRobotRecord()) this.emitCachedFilesystem(record);
    }

    private emitCachedFilesystem(record: IDERobotSessionRecord): void {
        if (record.filesystemCache) {
            this.appMgr.emit(EventType.EVENT_FILESYS, record.filesystemCache);
        }
    }

    private updateBluetoothPreloadState(record: IDERobotSessionRecord): void {
        record.bluetoothContextPreloaded = this.filesystemContainsFile(
            record,
            BLUETOOTH_PRELOAD_MARKER_PATH,
        );
    }

    private filesystemContainsFile(record: IDERobotSessionRecord, targetPath: string): boolean {
        if (!record.filesystemCache) return false;
        try {
            const roots = JSON.parse(record.filesystemCache) as RobotFilesystemNode[];
            const visit = (node: RobotFilesystemNode): boolean => {
                if (node.children === null) {
                    const filePath = node.path === '/' ? `/${node.name}` : `${node.path}/${node.name}`;
                    return filePath === targetPath;
                }
                return (node.children ?? []).some(visit);
            };
            return roots.some(visit);
        } catch {
            return false;
        }
    }

    private getProgramFilesForRecord(record: IDERobotSessionRecord): string[] {
        if (!record.filesystemCache) return [];
        try {
            const roots = JSON.parse(record.filesystemCache) as RobotFilesystemNode[];
            const files: string[] = [];
            const visit = (node: RobotFilesystemNode) => {
                if (node.children === null) {
                    const filePath = node.path === '/' ? `/${node.name}` : `${node.path}/${node.name}`;
                    if ((filePath.endsWith('.py') || filePath.endsWith('.blocks')) && filePath !== '/main.py') files.push(filePath);
                    return;
                }
                for (const child of node.children ?? []) visit(child);
            };
            for (const root of roots) visit(root);
            return [...new Set(files)].sort((first, second) => first.localeCompare(second));
        } catch {
            return [];
        }
    }

    private normalizePreferredProgramRequests(requests: PreferredRobotProgramRequest[]): PreferredRobotProgramRequest[] {
        const normalized = requests.map((request) => ({
            sessionId: request.sessionId,
            path: this.normalizeRobotProgramPath(request.path),
        }));
        if (normalized.length === 0) throw new Error('Choose at least one preferred XRP program.');
        const seen = new Set<string>();
        for (const request of normalized) {
            if (seen.has(request.sessionId)) {
                throw new Error('Each XRP can only have one preferred program in a run.');
            }
            seen.add(request.sessionId);
            CommandToXRPMgr.assertSessionProgramPath(request.path);
            const record = this.getRobotRecord(request.sessionId);
            if (!record) throw new Error(`Unknown XRP session: ${request.sessionId}`);
            const files = this.getProgramFilesForRecord(record);
            if (files.length > 0 && !files.includes(request.path)) {
                throw new Error(`${record.alias} does not list ${request.path}. Refresh its filesystem and choose again.`);
            }
        }
        return normalized;
    }

    private normalizeRobotProgramPath(path: string): string {
        const normalized = path.trim();
        if (!normalized) throw new Error('Preferred program path cannot be empty.');
        if (normalized.includes('\r') || normalized.includes('\n') || normalized.includes("'")) {
            throw new Error('Preferred program path contains unsupported characters.');
        }
        if (!normalized.endsWith('.py') && !normalized.endsWith('.blocks')) {
            throw new Error('Preferred programs must be Python or Blockly files.');
        }
        return normalized.startsWith('/') ? normalized : `/${normalized}`;
    }

    private routeOutputToBuffer(record: IDERobotSessionRecord): void {
        record.connection.onData = (data: string) => {
            this.appendTerminalBuffer(record, data);
        };
    }

    private setRobotRuntimeState(record: IDERobotSessionRecord, runtimeState: IDERobotRuntimeState): void {
        if (record.runtimeState === runtimeState) return;
        record.runtimeState = runtimeState;
        if (runtimeState === 'starting') {
            record.lastRunStartedAt = undefined;
            record.lastRunFinishedAt = undefined;
            record.terminalBuffer = '';
        } else if (runtimeState === 'running') {
            record.lastRunStartedAt = Date.now();
            record.lastRunFinishedAt = undefined;
        } else if (runtimeState === 'idle') {
            record.lastRunFinishedAt = Date.now();
        }
        this.emitUSBFleet();
        this.emitBLEFleet();
        if (record.sessionId === this.getActiveRobotSessionId()) {
            this.broadcastActiveRuntimeState();
        }
    }

    private broadcastActiveRuntimeState(): void {
        this.appMgr.emit(
            EventType.EVENT_ISRUNNING,
            this.getActiveRobotRuntimeState() !== 'idle' ? 'running' : 'stopped',
        );
    }

    private createSessionCommandManager(connection: Connection): CommandToXRPMgr {
        const commands = new CommandToXRPMgr(false);
        commands.setConnection(connection);
        return commands;
    }

    IDSet = (connType: ConnectionType) => {
        if (this.xrpID != undefined) {
            const data = {
                XRPID: this.xrpID.slice(-5),
                platform: 'XRP-react',
                BLE: connType === ConnectionType.BLUETOOTH,
            };
            try {
                void fetch('https://xrpid-464879733234.us-central1.run.app/data', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(data),
                });
            } catch (err) {
                console.log(err);
            }
            this.appMgr.emit(EventType.EVENT_ID, JSON.stringify(data));
        }
    };

    public getConnection(): Connection | null {
        return this.activeConnection;
    }

    public stop(): void {
        void this.disconnectAllUSB();
        void this.disconnectAllBluetooth();
    }
}
