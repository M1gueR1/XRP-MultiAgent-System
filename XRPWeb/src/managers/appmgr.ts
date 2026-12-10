// Copyright (c) Experiential Inc. and other XRP contributors.
// Open Source Software; you can modify and share it under the terms of the
// GNU General Public License v.3.
// See https://www.gnu.org/licenses/
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
// See the GNU General Public License for more details
import connecionMgr from '@/managers/connectionmgr';
import mitt from 'mitt';
import Connection from '@/connections/connection';
import { ConnectionType, EditorType, FolderItem } from '@/utils/types';
import { BluetoothConnection } from '@/connections/bluetoothconnection';
import GoogleAuthService from '@/services/google-auth';
import GoogleDriveService from '@/services/google-drive';
import type { USBRobotFleetSnapshot } from '@/connections/usbFleetTypes';
import type { BLERobotFleetSnapshot } from '@/connections/bluetoothFleetTypes';
import type {
    IDERobotRunPreflight,
    IDERobotRuntimeState,
    IDERobotTargetSnapshot,
    PreferredRobotProgramRequest,
} from '@/connections/ideRobotTypes';

export enum Themes {
    DARK = 'dark',
    LIGHT = 'light'
}

export enum LoginStatus {
    LOGGED_IN = 'logged-in',
    LOGGED_OUT = 'logged-out'
}

export enum EventType {
    EVENT_FILESYS = 'filesys', // directoy tree from filesystem of the XRP
    EVENT_SHELL = 'shell', // shell updates from XRP
    EVENT_CONNECTION_STATUS = 'connection-status', // connection status updates
    EVENT_THEME = 'theme-change',    // System theme change event
    EVENT_CONNECTION = 'connection',
    EVENT_ID = 'id',    // XRP platform ID
    EVENT_EDITOR = 'editor', // editor events
    EVENT_OPEN_FILE = 'open-file', // open file event
    EVENT_EDITOR_LOAD = 'editor-load',  // loading data into editor
    EVENT_FONTCHANGE = 'font-change',   // change manoco editor fontsize
    EVENT_GENPYTHON = 'gen-python',     // change python requestion
    EVENT_GENPYTHON_DONE = 'gen-python-done',   // python code generation completed
    EVENT_SAVE_EDITOR = 'save-editor',          // save editor event
    EVENT_PROGRESS = 'progress',        // progressbar event
    EVENT_UPLOAD_DONE = 'progress-done',      // progress done event
    EVENT_MICROPYTHON_UPDATE = 'micropython-update',    // request micropythong update
    EVENT_MICROPYTHON_UPDATE_DONE = 'micropython-update-done',  // micropython update done
    EVENT_XRPLIB_UPDATE = 'xrplib-update',              // XRP update request
    EVENT_XRPLIB_UPDATE_DONE = 'xrplib-update-done',    // XRP update done
    EVENT_SHOWCHANGELOG = 'show-changelog', // show changelog
    EVENT_DASHBOARD_DATA = 'dashboard-data', // dashboard event
    EVENT_SHOWPROGRESS = 'show-progress', // show progress
    EVENT_PROGRESS_ITEM = 'progress-item', // show the item title for the progress display
    EVENT_FILESYS_STORAGE = 'filesys-storage', // storage capacity
    EVENT_MUST_UPDATE_MICROPYTHON = 'must-micropython-update', //If not an XRP version of MicroPython they must update before updating XRPLib
    EVENT_BLOCKLY_TOOLBOX_UPDATED = 'blockly-toolbox-updated', // Blockly toolbox has been updated
    EVENT_GAMEPAD_STATUS = 'gamepad-status', // Gamepad status on/off
    EVENT_ALERT = 'alert', // Alert dialog event
    EVENT_ISRUNNING = 'is-running', // XRP is running user code
    EVENT_LOGIN_STATUS = 'login-status', // Google login status
    EVENT_PROGRAM_EXECUTED = 'runstop-complete', // Run/Stop command complete
    EVENT_SHOWBLUETOOTH_CONNECTING = 'show-bluetooth-connecting', // Show Bluetooth connecting dialog
    EVENT_HIDE_BLUETOOTH_CONNECTING = 'hide-bluetooth-connecting', // Hide Bluetooth connecting dialog
    EVENT_EDITOR_NAME_CHANGED = 'editor-name-changed', // Editor name changed
    EVENT_USB_FLEET = 'usb-fleet', // multi-USB robot connection and selection updates
    EVENT_BLE_REPAIR_REQUEST = 'ble-repair-request',
    EVENT_BLE_STARTUP_STATUS = 'ble-startup-status',
    EVENT_BLE_IDE_FLEET = 'ble-ide-fleet', // multi-Bluetooth full IDE connection updates
    EVENT_CREATE_MULTI_ROBOT_EDITOR = 'create-multi-robot-editor',
    EVENT_MULTI_ROBOT_SAVE_REQUEST = 'multi-robot-save-request',
    EVENT_MULTI_ROBOT_RUN_CHOICE = 'multi-robot-run-choice',
}

type Events = {
    [EventType.EVENT_FILESYS]: string;
    [EventType.EVENT_SHELL]: string;
    [EventType.EVENT_CONNECTION_STATUS]: string;
    [EventType.EVENT_THEME]: string;
    [EventType.EVENT_CONNECTION]: string;
    [EventType.EVENT_ID]: string;
    [EventType.EVENT_EDITOR]: EditorType;
    [EventType.EVENT_OPEN_FILE]: string;
    [EventType.EVENT_EDITOR_LOAD]: string;
    [EventType.EVENT_FONTCHANGE]: string;
    [EventType.EVENT_GENPYTHON]: string;
    [EventType.EVENT_GENPYTHON_DONE]: string;
    [EventType.EVENT_SAVE_EDITOR]: string;
    [EventType.EVENT_PROGRESS]: string;
    [EventType.EVENT_UPLOAD_DONE]: string;
    [EventType.EVENT_MICROPYTHON_UPDATE]: string;
    [EventType.EVENT_MICROPYTHON_UPDATE_DONE]: string;
    [EventType.EVENT_XRPLIB_UPDATE]: string;
    [EventType.EVENT_XRPLIB_UPDATE_DONE]: string;
    [EventType.EVENT_SHOWCHANGELOG]: string;
    [EventType.EVENT_DASHBOARD_DATA]: string;
    [EventType.EVENT_SHOWPROGRESS]: string;
    [EventType.EVENT_PROGRESS_ITEM]: string;
    [EventType.EVENT_FILESYS_STORAGE]: string;
    [EventType.EVENT_MUST_UPDATE_MICROPYTHON]: string;
    [EventType.EVENT_BLOCKLY_TOOLBOX_UPDATED]: string;
    [EventType.EVENT_GAMEPAD_STATUS]: string;
    [EventType.EVENT_ALERT]: string;
    [EventType.EVENT_ISRUNNING]: string;
    [EventType.EVENT_LOGIN_STATUS]: string;
    [EventType.EVENT_PROGRAM_EXECUTED]: string;
    [EventType.EVENT_SHOWBLUETOOTH_CONNECTING]: string;
    [EventType.EVENT_HIDE_BLUETOOTH_CONNECTING]: string;
    [EventType.EVENT_EDITOR_NAME_CHANGED]: string;
    [EventType.EVENT_USB_FLEET]: string;
    [EventType.EVENT_BLE_IDE_FLEET]: string;
    [EventType.EVENT_BLE_REPAIR_REQUEST]: { sessionId: string; alias: string };
    [EventType.EVENT_BLE_STARTUP_STATUS]: { sessionId: string; message: string };
    [EventType.EVENT_CREATE_MULTI_ROBOT_EDITOR]: string;
    [EventType.EVENT_MULTI_ROBOT_SAVE_REQUEST]: string;
    [EventType.EVENT_MULTI_ROBOT_RUN_CHOICE]: string;
};

const MULTI_ROBOT_RUN_CHOICE_STORAGE_KEY = 'xrp-multiagent-run-choice-enabled-v1';

function readMultiRobotRunChoiceEnabled(): boolean {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(MULTI_ROBOT_RUN_CHOICE_STORAGE_KEY) === 'on';
}

/**
 * AppMgr - manages several object instances within the App such as the following
 *          Connection
 *          Filesystem
 *          Editors
 */
export default class AppMgr {
    private _theme: string | undefined;
    private static _instance: AppMgr;
    private _emitter = mitt<Events>();
    private _connectionMgr: connecionMgr | null = null;
    private _folderData : FolderItem[] | null = null;
    private _folderDataJson : string | null = null;
    private _authService: GoogleAuthService = new GoogleAuthService();
    private _driveService: GoogleDriveService = new GoogleDriveService();
    private _multiRobotRunChoiceEnabled = readMultiRobotRunChoiceEnabled();

    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    private AppMgr() {}

    public static getInstance(): AppMgr {
        if (!AppMgr._instance) {
            AppMgr._instance = new AppMgr();
        }
        return this._instance;
    }

    /**
     * driveService - return the Google Drive service instance
     * @return GoogleDriveService
     */
    public get authService(): GoogleAuthService {
        return this._authService;
    }

    /**
     * driveService - return the Google Drive service instance
     * @return GoogleDriveService
     */
    public get driveService(): GoogleDriveService {
        return this._driveService;
    }

    /**
     * Start and Initialize system objects
     */
    public start(): void {
        // onload theme selection
        this.onThemeChange(window.matchMedia('(prefers-color-scheme: dark)').matches ? Themes.DARK : Themes.LIGHT);
        // listen to system theme change event
        window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => this.onThemeChange(e.matches ? Themes.DARK : Themes.LIGHT));
        this._connectionMgr = new connecionMgr(this);
        const themeFromLocalStorage = localStorage.getItem('Theme')?.replace(/"/g, '');
        if (themeFromLocalStorage) {
            this.onThemeChange(themeFromLocalStorage);
            this._theme = themeFromLocalStorage;
        }
    }

    /**
     * stop clean up connection and object etcs.
     */
    public stop(): void {
        this._connectionMgr?.stop();
        this.off();
    }

    /**
     * onThemeChange event
     * @param theme
     */
    private onThemeChange(theme:string) {
        if (theme === Themes.DARK) {
            this._theme = Themes.DARK;
            this._emitter.emit(EventType.EVENT_THEME, this._theme);
            document.documentElement.classList.add(theme)
            document.documentElement.classList.remove(Themes.LIGHT);
        } else {
            this._theme = Themes.LIGHT;
            this._emitter.emit(EventType.EVENT_THEME, this._theme);
            document.documentElement.classList.add(theme)
            document.documentElement.classList.remove(Themes.DARK);
        }
    }

    /**
     * getTheme
     * @returns theme
     */
    public getTheme(): string {
        return this._theme || Themes.LIGHT;
    }

    /**
     * setTheme
     * @param theme 
     */
    public setTheme(theme: Themes): void {
        this._theme = theme;
        this._emitter.emit(EventType.EVENT_THEME, this._theme);
    }        

    public isMultiRobotRunChoiceEnabled(): boolean {
        return this._multiRobotRunChoiceEnabled;
    }

    public setMultiRobotRunChoiceEnabled(enabled: boolean): void {
        this._multiRobotRunChoiceEnabled = enabled;
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(MULTI_ROBOT_RUN_CHOICE_STORAGE_KEY, enabled ? 'on' : 'off');
        }
        this.emit(EventType.EVENT_MULTI_ROBOT_RUN_CHOICE, enabled ? 'on' : 'off');
    }

    /**
     * Subscribe to events
     * @param eventName
     * @param handler
     */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    public on(eventName: EventType, handler: (...args: any[]) => void): void {
        this._emitter.on(eventName, handler);
    }

    /**
     * eventOff - turn off an event subscription
     * @param eventName 
     */
    public eventOff(eventName: EventType, handler?: (...args: any[]) => void) {
        this._emitter.off(eventName, handler);
    }

    /**
     * Emit events
     * @param eventName
     * @param eventData
     */
    public emit<K extends EventType>(eventName: K, eventData: Events[K]): void {
        this._emitter.emit(eventName, eventData);
    }

    /**
     * Remove listeners for a given event or all listeners if no event is provided
     */
    public off(eventName?: EventType): void {
        if (eventName) {
            this._emitter.off(eventName);
        } else {
            this._emitter.all.clear();
        }
    }

    /**
     * getConnection - return the active connection
     */
    public getConnection(): Connection | null {
        if (!this._connectionMgr) {
            throw new Error('Connection manager is not initialized');
        }
        return this._connectionMgr.getConnection();
    }

    public async addUSBRobot(): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.addUSBRobot();
    }

    public requestUSBRobotPort(): Promise<SerialPort> {
        if (!this._connectionMgr) return Promise.reject(new Error('Connection manager is not initialized'));
        return this._connectionMgr.requestUSBRobotPort();
    }

    public async selectUSBRobot(sessionId: string): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.selectUSBRobot(sessionId);
    }

    public async prepareUSBRobotForBluetooth(sessionId: string): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.prepareUSBRobotForBluetooth(sessionId);
    }

    public async reconnectUSBRobot(sessionId: string): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.reconnectUSBRobot(sessionId);
    }

    public async disconnectUSBRobot(sessionId: string): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.disconnectUSBRobot(sessionId);
    }

    public async removeUSBRobot(sessionId: string): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.removeUSBRobot(sessionId);
    }

    public renameUSBRobot(sessionId: string, alias: string): void {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        this._connectionMgr.renameUSBRobot(sessionId, alias);
    }

    public async disconnectAllUSBRobots(): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.disconnectAllUSB();
    }

    public getUSBFleetSnapshot(): USBRobotFleetSnapshot {
        return this._connectionMgr?.getUSBFleetSnapshot() ?? {
            supported: typeof navigator !== 'undefined' && 'serial' in navigator,
            activeSessionId: null,
            sessions: [],
        };
    }

    public getActiveRobotSessionId(): string | null {
        return this._connectionMgr?.getActiveRobotSessionId() ?? null;
    }

    public isActiveIDERobotReady(): boolean {
        return this._connectionMgr?.isActiveIDERobotReady() ?? false;
    }

    public getActiveRobotRuntimeState(): IDERobotRuntimeState {
        return this._connectionMgr?.getActiveRobotRuntimeState() ?? 'idle';
    }

    public getActiveRobotTerminalBuffer(): string {
        return this._connectionMgr?.getActiveRobotTerminalBuffer() ?? '';
    }

    public consumeActiveRobotTerminalBuffer(): string {
        return this._connectionMgr?.consumeActiveRobotTerminalBuffer() ?? '';
    }

    public appendActiveRobotTerminalBuffer(data: string): void {
        this._connectionMgr?.appendActiveRobotTerminalBuffer(data);
    }

    public appendRobotTerminalBuffer(sessionId: string, data: string): void {
        this._connectionMgr?.appendRobotTerminalBuffer(sessionId, data);
    }

    public getRobotTerminalBuffer(sessionId: string): string {
        return this._connectionMgr?.getRobotTerminalBuffer(sessionId) ?? '';
    }

    public setRobotTerminalBuffer(sessionId: string, data: string): void {
        this._connectionMgr?.setRobotTerminalBuffer(sessionId, data);
    }

    public subscribeRobotTerminal(sessionId: string, listener: (data: string) => void): () => void {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        return this._connectionMgr.subscribeRobotTerminal(sessionId, listener);
    }

    public writeRobotTerminalData(sessionId: string, data: string): void {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        this._connectionMgr.writeRobotTerminalData(sessionId, data);
    }

    public markActiveRobotRuntimeState(runtimeState: IDERobotRuntimeState): void {
        this._connectionMgr?.markActiveRobotRuntimeState(runtimeState);
    }

    public markRobotRuntimeState(sessionId: string, runtimeState: IDERobotRuntimeState): void {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        this._connectionMgr.markRobotRuntimeState(sessionId, runtimeState);
    }

    public async getRobotRunPreflight(sessionId: string): Promise<IDERobotRunPreflight> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        return this._connectionMgr.getRobotRunPreflight(sessionId);
    }

    public async addBluetoothIDERobot(): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.addBluetoothRobot();
    }

    public async selectBluetoothIDERobot(sessionId: string): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.selectBluetoothRobot(sessionId);
    }

    public async reconnectBluetoothIDERobot(sessionId: string): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.reconnectBluetoothRobot(sessionId);
    }

    public async retryBluetoothIDERobot(sessionId: string): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.retryBluetoothRobot(sessionId);
    }

    public async repairBluetoothIDERobotOverUSB(sessionId: string, port: SerialPort, onProgress?: (percent: number, message: string) => void): Promise<string | undefined> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        return this._connectionMgr.repairBluetoothRobotOverUSB(sessionId, port, onProgress);
    }

    public async reconnectBluetoothIDERobotWithChooser(sessionId: string): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.reconnectBluetoothRobotWithChooser(sessionId);
    }

    public async disconnectBluetoothIDERobot(sessionId: string): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.disconnectBluetoothRobot(sessionId);
    }

    public async removeBluetoothIDERobot(sessionId: string): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.removeBluetoothRobot(sessionId);
    }

    public renameBluetoothIDERobot(sessionId: string, alias: string): void {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        this._connectionMgr.renameBluetoothRobot(sessionId, alias);
    }

    public async disconnectAllBluetoothIDERobots(): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.disconnectAllBluetooth();
    }

    public getBluetoothIDEFleetSnapshot(): BLERobotFleetSnapshot {
        return this._connectionMgr?.getBLEFleetSnapshot() ?? {
            supported: typeof navigator !== 'undefined' && Boolean(navigator.bluetooth),
            activeSessionId: null,
            sessions: [],
        };
    }

    public getConnectedIDERobots(sessionIds?: string[]): IDERobotTargetSnapshot[] {
        return this._connectionMgr?.getConnectedIDERobots(sessionIds) ?? [];
    }

    public async saveFileToRobots(sessionIds: string[], path: string, content: string): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.saveFileToRobots(sessionIds, path, content);
    }

    public async runProgramOnRobots(sessionIds: string[], path: string, content: string): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.runProgramOnRobots(sessionIds, path, content);
    }

    public async runPreferredProgramsOnRobots(requests: PreferredRobotProgramRequest[]): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.runPreferredProgramsOnRobots(requests);
    }

    public async stopProgramsOnRobots(sessionIds: string[]): Promise<void> {
        if (!this._connectionMgr) throw new Error('Connection manager is not initialized');
        await this._connectionMgr.stopProgramsOnRobots(sessionIds);
    }

    /**
     * getConnectionType - return the type of active connection, i.e., bluetooth or USB
     * @returns ConnectionType
     */
    public getConnectionType(): ConnectionType {
        const connection = this._connectionMgr?.getConnection() 
        return connection instanceof BluetoothConnection ? ConnectionType.BLUETOOTH : ConnectionType.USB;
    }

    /**
     * setFolderData - save a list of folder names for use with New File dialog
     * @param folderData 
     */
    public setFoderData(folderJson: string) {
        this._folderData = JSON.parse(folderJson);
        this._folderDataJson = folderJson;
    }

    /**
     * Fileter out folders that do not have children, but including the root folder
     * @param folders 
     * @returns 
     */
    private filterFolders(folders: FolderItem[]): FolderItem[] | null {
        for (let i=0; i < folders.length; i++) {
            const children = folders[i].children;
            if (children !== null) {
                folders[i].children = children.filter(folder => (folder.children !== null)).map(folder => ({
                    name: folder.name,
                    id: folder.id,
                    isReadOnly: folder.isReadOnly,
                    path: folder.path.endsWith('/') ? folder.path + folder.name + '/' : folder.path + '/' + folder.name + '/',
                    children: folder.children        
                }))
                this.filterFolders(children);
            }
        }
        return folders;
    }

    /**
     * IsFileExists - check if a file exists in the folder data
     * @param foldername
     * @param filename 
     * @returns true if file exists, false otherwise
     */
    public IsFileExists(foldername: string, filename: string): boolean {
        if (!this._folderDataJson) {
            return false;
        }

        const checkFileInFolders = (folders: FolderItem[]): boolean => {
            for (const folder of folders) {
                if (folder.children) {
                    for (const item of folder.children) {
                        if (folder.name === foldername && item.name === filename) {
                            return true;
                        }
                    }
                    if (checkFileInFolders(folder.children)) {
                        return true;
                    }
                }
            }
            return false;
        };

        return checkFileInFolders(JSON.parse(this._folderDataJson));
    }

    /**
     * getFolderList - return a list of XRP folder except the 'lib' directory
     */
    public getFolderList() : FolderItem[] | null {
        if (!this._folderData) {
            return null;
        }

        if (this._folderData?.at(0)?.children?.length === 0  || this._folderData?.at(0)?.children === null) {
            return this._folderData;
        }

        // remove the non folder items
        const folders = this._folderData?.at(0)?.children?.filter(folder => (folder.children !== null)).map(folder => ({ 
            name: folder.name,
            id: folder.id,
            isReadOnly: folder.isReadOnly,
            path: folder.path + folder.name + '/',
            children: folder.children
        })) ?? null;

        const filteredFolders = this.filterFolders(folders || []);
        const returnfolders = {
            name: this._folderData.at(0)?.name || '',
            id: this._folderData.at(0)?.id || '',
            isReadOnly: this._folderData.at(0)?.isReadOnly || false,
            path: this._folderData.at(0)?.path || '',
            children: filteredFolders
        }
        
        return returnfolders ? [returnfolders] : null;
    }

    /**
     * getUserFolderList - return a list of user folders
     * @returns a list of user folders
     *          if no user folders, return null
     */
    public getUserFolderList(): FolderItem[] | null {
        if (!this._folderData) {
            return null;
        }

        // find the user folder
        const userFolders = this._folderData?.at(0)?.children?.filter(folder => (folder.name === 'users' && folder.children !== null)).map(folder => ({ 
            name: folder.name,
            id: folder.id,
            isReadOnly: folder.isReadOnly,
            path: folder.path,
            children: folder.children
        })) ?? null;

        let userlist: FolderItem[] | null = null;
        // if users folder's children not null, list all of the users folder's children
        if (userFolders && userFolders.length > 0 && userFolders[0].children) {
            // filter out folders that do not have children
            userlist = userFolders[0].children.filter(folder => (folder.children !== null)).map(folder => ({
                name: folder.name,
                id: folder.id,
                isReadOnly: folder.isReadOnly,
                path: folder.path,
                children: folder.children
            }));
        }

        return userlist;
    }
}
