import ConnectionMgr from '@/managers/connectionmgr';
import { describe, expect, it, vi } from 'vitest';
import { ConnectionState } from '@/connections/connection';
import { EventType } from '@/managers/appmgr';

function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((resolvePromise) => {
        resolve = resolvePromise;
    });
    return { promise, resolve };
}

function getUploadedContent(commands: { uploadFile: unknown }, callIndex = 0): string {
    const mock = commands.uploadFile as { mock: { calls: unknown[][] } };
    return String(mock.mock.calls[callIndex]?.[1] ?? '');
}

describe('ConnectionMgr session-bound runs', () => {
    it('prepares multi-robot targets sequentially and launches only after every target is ready', async () => {
        const order: string[] = [];
        const makeCommands = (alias: string) => ({
            BUSY: false,
            prepareForRun: vi.fn(async () => { order.push(`prepare-${alias}`); }),
            uploadFile: vi.fn(async () => { order.push(`upload-${alias}`); }),
            verifyUploadedFiles: vi.fn(async () => { order.push(`verify-${alias}`); }),
            runProgram: vi.fn(async () => { order.push(`execute-${alias}`); }),
        });
        const connection = { isConnected: () => true };
        const firstCommands = makeCommands('a');
        const secondCommands = makeCommands('b');
        const first = {
            sessionId: 'usb-a',
            alias: 'XRP A',
            connection,
            state: 'connected',
            runtimeState: 'idle',
            initialized: true,
            terminalBuffer: '',
            commands: firstCommands,
            multiAgentLibraryInstalled: false,
            teamTransportConfigured: false,
        };
        const second = {
            ...first,
            sessionId: 'usb-b',
            alias: 'XRP B',
            commands: secondCommands,
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            appMgr: { emit: vi.fn() },
            usbSessions: new Map([
                [first.sessionId, first],
                [second.sessionId, second],
            ]),
            bleSessions: new Map(),
            activeUSBSessionId: null,
            activeBLESessionId: null,
            activeConnection: null,
        });

        await manager.runProgramOnRobots(
            [first.sessionId, second.sessionId],
            '/shared.py',
            'print("shared")',
        );

        expect(order).toEqual([
            'prepare-a',
            'prepare-b',
            'upload-a',
            'verify-a',
            'upload-b',
            'verify-b',
            'execute-a',
            'execute-b',
        ]);
    });

    it('injects each robot alias before uploading a shared program', async () => {
        const makeCommands = () => ({
            BUSY: false,
            prepareForRun: vi.fn(async () => undefined),
            uploadFile: vi.fn(async () => undefined),
            verifyUploadedFiles: vi.fn(async () => undefined),
            runProgram: vi.fn(async () => undefined),
        });
        const connection = { isConnected: () => true };
        const firstCommands = makeCommands();
        const secondCommands = makeCommands();
        const first = {
            sessionId: 'usb-a',
            alias: 'xrp_usb_a',
            connection,
            state: 'connected',
            runtimeState: 'idle',
            initialized: true,
            terminalBuffer: '',
            commands: firstCommands,
            multiAgentLibraryInstalled: false,
            teamTransportConfigured: false,
        };
        const second = {
            ...first,
            sessionId: 'usb-b',
            alias: 'xrp_usb_b',
            commands: secondCommands,
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            appMgr: { emit: vi.fn() },
            usbSessions: new Map([
                [first.sessionId, first],
                [second.sessionId, second],
            ]),
            bleSessions: new Map(),
            activeUSBSessionId: null,
            activeBLESessionId: null,
            activeConnection: null,
        });

        await manager.runProgramOnRobots(
            [first.sessionId, second.sessionId],
            '/shared.py',
            'print(current_XRP_name)',
        );

        const firstUpload = getUploadedContent(firstCommands);
        const secondUpload = getUploadedContent(secondCommands);
        expect(firstUpload).toContain('current_XRP_name = "xrp_usb_a"');
        expect(secondUpload).toContain('current_XRP_name = "xrp_usb_b"');
        expect(firstUpload).toContain('print(current_XRP_name)');
        expect(secondUpload).toContain('print(current_XRP_name)');
        expect(firstUpload).not.toContain('current_XRP_name = "xrp_usb_b"');
        expect(secondUpload).not.toContain('current_XRP_name = "xrp_usb_a"');
    });

    it('runs each selected preferred program without uploading shared editor content', async () => {
        const order: string[] = [];
        const makeCommands = (alias: string) => ({
            BUSY: false,
            prepareForRun: vi.fn(async () => { order.push(`prepare-${alias}`); }),
            getFileContents: vi.fn(async () => {
                order.push(`read-${alias}`);
                return Array.from(new TextEncoder().encode(`print("${alias}")`));
            }),
            uploadFile: vi.fn(async () => { order.push(`upload-${alias}`); }),
            runProgram: vi.fn(async () => { order.push(`execute-${alias}`); }),
        });
        const connection = { isConnected: () => true };
        const firstCommands = makeCommands('a');
        const secondCommands = makeCommands('b');
        const first = {
            sessionId: 'usb-a',
            alias: 'XRP A',
            connection,
            state: 'connected',
            runtimeState: 'idle',
            initialized: true,
            terminalBuffer: '',
            filesystemCache: JSON.stringify([{
                name: '/',
                path: '/',
                children: [{ name: 'a.py', path: '/', children: null }],
            }]),
            commands: firstCommands,
            multiAgentLibraryInstalled: false,
            teamTransportConfigured: false,
        };
        const second = {
            ...first,
            sessionId: 'usb-b',
            alias: 'XRP B',
            filesystemCache: JSON.stringify([{
                name: '/',
                path: '/',
                children: [{ name: 'b.blocks', path: '/', children: null }],
            }]),
            commands: secondCommands,
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            appMgr: { emit: vi.fn() },
            usbSessions: new Map([
                [first.sessionId, first],
                [second.sessionId, second],
            ]),
            bleSessions: new Map(),
            activeUSBSessionId: null,
            activeBLESessionId: null,
            activeConnection: null,
        });

        await manager.runPreferredProgramsOnRobots([
            { sessionId: first.sessionId, path: '/a.py' },
            { sessionId: second.sessionId, path: '/b.blocks' },
        ]);

        expect(firstCommands.uploadFile).not.toHaveBeenCalled();
        expect(secondCommands.uploadFile).not.toHaveBeenCalled();
        expect(firstCommands.runProgram).toHaveBeenCalledWith('/a.py', expect.anything());
        expect(secondCommands.runProgram).toHaveBeenCalledWith('/b.blocks', expect.anything());
        expect(order).toEqual([
            'prepare-a',
            'prepare-b',
            'read-a',
            'read-b',
            'execute-a',
            'execute-b',
        ]);
    });

    it('lists Python and Blockly programs from nested XRP filesystem folders', async () => {
        const record = {
            sessionId: 'usb-a',
            alias: 'XRP A',
            connection: { isConnected: () => true },
            state: 'connected',
            runtimeState: 'idle',
            initialized: true,
            terminalBuffer: '',
            filesystemCache: JSON.stringify([{
                name: '/',
                path: '/',
                children: [
                    { name: 'main.py', path: '/', children: null },
                    { name: 'root.blocks', path: '/', children: null },
                    { name: 'notes.txt', path: '/', children: null },
                    {
                        name: 'lib',
                        path: '/',
                        children: [
                            { name: 'helper.py', path: '/lib', children: null },
                            { name: 'team.blocks', path: '/lib', children: null },
                            {
                                name: 'nested',
                                path: '/lib',
                                children: [
                                    { name: 'deep.py', path: '/lib/nested', children: null },
                                ],
                            },
                        ],
                    },
                ],
            }]),
            commands: { BUSY: false },
            multiAgentLibraryInstalled: false,
            teamTransportConfigured: false,
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            appMgr: { emit: vi.fn() },
            usbSessions: new Map([[record.sessionId, record]]),
            bleSessions: new Map(),
            activeUSBSessionId: null,
            activeBLESessionId: null,
            activeConnection: null,
        });

        expect(manager.getUSBFleetSnapshot().sessions[0].programFiles).toEqual([
            '/lib/helper.py',
            '/lib/nested/deep.py',
            '/lib/team.blocks',
            '/root.blocks',
        ]);
    });

    it('coalesces concurrent BLE initialization callbacks into one initialization', async () => {
        const initialization = deferred();
        const performInitialization = vi.fn(() => initialization.promise);
        const record = {
            initializationPromise: undefined as Promise<void> | undefined,
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            performBLESessionInitialization: performInitialization,
            bleInitializationQueue: Promise.resolve(),
        });
        const initialize = (
            manager as unknown as {
                initializeBLESession: (session: typeof record) => Promise<void>;
            }
        ).initializeBLESession.bind(manager);

        const first = initialize(record);
        const second = initialize(record);
        await vi.waitFor(() => expect(performInitialization).toHaveBeenCalledOnce());
        initialization.resolve();
        await Promise.all([first, second]);
        expect(record.initializationPromise).toBeUndefined();
    });

    it('initializes two BLE IDE sessions one at a time', async () => {
        const firstInitialization = deferred();
        const performInitialization = vi.fn()
            .mockImplementationOnce(() => firstInitialization.promise)
            .mockResolvedValueOnce(undefined);
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            performBLESessionInitialization: performInitialization,
            bleInitializationQueue: Promise.resolve(),
        });
        const initialize = (
            manager as unknown as {
                initializeBLESession: (session: { initializationPromise?: Promise<void> }) => Promise<void>;
            }
        ).initializeBLESession.bind(manager);
        const first = initialize({});
        const second = initialize({});
        await vi.waitFor(() => expect(performInitialization).toHaveBeenCalledTimes(1));

        firstInitialization.resolve();
        await Promise.all([first, second]);

        expect(performInitialization).toHaveBeenCalledTimes(2);
    });

    it('publishes the BLE filesystem only after initialization releases the console', async () => {
        const plugins = deferred();
        const emit = vi.fn();
        const record = {
            state: 'connecting',
            commands: { copyHardwareStateFrom: vi.fn() },
            filesystemCache: '[{"name":"demo.py"}]',
            checkedStartupLauncher: true,
            connection: {
                isConnected: () => true,
                wasManuallyDisconnected: () => false,
                getDeviceName: () => 'XRP-724e7',
                getBrowserDeviceId: () => 'ble-device',
                getToREPL: vi.fn(async () => true),
                checkPrompt: vi.fn(async () => true),
            },
        };
        const refresh = vi.fn(async () => undefined);
        const manager = Object.assign(Object.create(ConnectionMgr.prototype), {
            appMgr: { emit },
            activateBLERecord: vi.fn(),
            emitBLEFleet: vi.fn(),
            refreshFilesystemForRecord: refresh,
            updateBluetoothPreloadState: vi.fn(),
            cmdToXRPMgr: { clearIsRunning: vi.fn(), checkIfNeedUpdate: vi.fn() },
            pluginMgr: { pluginCheck: () => plugins.promise },
            IDSet: vi.fn(),
        }) as { performBLESessionInitialization: (record: unknown) => Promise<void> };
        const initialization = manager.performBLESessionInitialization(record);
        await vi.waitFor(() => expect(refresh).toHaveBeenCalledWith(record, false));
        expect(emit).not.toHaveBeenCalledWith(EventType.EVENT_CONNECTION_STATUS, ConnectionState.Connected.toString());
        expect(emit).not.toHaveBeenCalledWith(EventType.EVENT_FILESYS, record.filesystemCache);
        plugins.resolve();
        await initialization;
        expect(record.state).toBe('connected');
        expect(emit).toHaveBeenCalledWith(EventType.EVENT_CONNECTION_STATUS, ConnectionState.Connected.toString());
        expect(emit).toHaveBeenCalledWith(EventType.EVENT_FILESYS, record.filesystemCache);
    });

    it('migrates a recognized launch file once after confirmation', async () => {
        const digest = 'a'.repeat(64);
        const executeRawUtility = vi.fn(async (_script: string) => [
            'BOOT_SAFETY:STATUS=OK',
            'BOOT_SAFETY:MAIN_IS_SAFE=1',
            `BOOT_SAFETY:LEGACY_LAUNCHER=${digest}`,
            'BOOT_SAFETY:BACKUP_PATH=/main_autorun_backup.py',
            'BOOT_SAFETY:SCRIPT_DONE',
        ]);
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
        const emit = vi.fn();
        const record = {
            alias: 'XRP A',
            sessionId: 'ble-a',
            connection: { isConnected: () => true },
            commands: { executeRawUtility },
        };
        const manager = Object.assign(Object.create(ConnectionMgr.prototype), {
            appMgr: { emit },
        }) as { migrateBluetoothStartup: (record: unknown) => Promise<void> };
        try {
            await manager.migrateBluetoothStartup(record);
            await manager.migrateBluetoothStartup(record);
            expect(confirm).toHaveBeenCalledOnce();
            expect(executeRawUtility).toHaveBeenCalledTimes(2);
            expect(executeRawUtility.mock.calls[1][0]).toContain(`!= "${digest}"`);
            expect(emit).toHaveBeenCalledWith(EventType.EVENT_BLE_STARTUP_STATUS, {
                sessionId: 'ble-a',
                message: expect.stringContaining('/main_autorun_backup.py'),
            });
        } finally {
            confirm.mockRestore();
        }
    });

    it('forces a BLE channel refresh when reconnecting an errored IDE session', async () => {
        const reconnect = vi.fn(async () => undefined);
        const initializeBLESession = vi.fn(async () => undefined);
        const record = {
            sessionId: 'ble-error',
            alias: 'XRP B',
            state: 'error',
            error: 'REPL write failed',
            connection: { isConnected: () => true, reconnect },
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            appMgr: { emit: vi.fn() },
            bleSessions: new Map([[record.sessionId, record]]),
            initializeBLESession,
        });
        reconnect.mockImplementation(async () => { record.state = 'connected'; });

        await manager.reconnectBluetoothRobot(record.sessionId);

        expect(reconnect).toHaveBeenCalledWith(true);
        expect(initializeBLESession).not.toHaveBeenCalled();
    });

    it('closes the old BLE link before retrying a full IDE initialization', async () => {
        const order: string[] = [];
        const record = {
            sessionId: 'ble-retry',
            initialized: true,
            connection: { disconnect: vi.fn(async () => { order.push('disconnect'); }) },
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            bleSessions: new Map([[record.sessionId, record]]),
            reconnectBluetoothRobot: vi.fn(async () => {
                expect(record.initialized).toBe(false);
                order.push('reconnect');
            }),
        });

        await manager.retryBluetoothRobot(record.sessionId);

        expect(order).toEqual(['disconnect', 'reconnect']);
    });

    it('does not change boot files when the chosen USB port belongs to another XRP', async () => {
        const port = {} as SerialPort;
        const executeRawUtility = vi.fn(async () => ['XRP_REPAIR_ID=001122fffff']);
        const usb = {
            sessionId: 'usb-other',
            connection: { getPortHandle: () => port, isConnected: () => true },
            state: 'connected',
            runtimeState: 'idle',
            commands: { BUSY: false, executeRawUtility },
        };
        const bluetooth = {
            sessionId: 'ble-target',
            deviceName: 'XRP-abcde',
            connection: { isConnected: () => false },
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            usbSessions: new Map([[usb.sessionId, usb]]),
            bleSessions: new Map([[bluetooth.sessionId, bluetooth]]),
        });

        await expect(manager.repairBluetoothRobotOverUSB(bluetooth.sessionId, port))
            .rejects.toThrow('not XRP-abcde');

        expect(executeRawUtility).toHaveBeenCalledOnce();
    });

    it('runs a temporary print program before safe boot, then closes USB without reconnecting BLE', async () => {
        const port = {} as SerialPort;
        const order: string[] = [];
        const progress: number[] = [];
        const executeRawUtility = vi.fn(async (_script: string, sentinel: string) => {
            if (sentinel === 'XRP_REPAIR_ID_DONE') return ['XRP_REPAIR_ID=001122abcde'];
            if (sentinel === 'XRP_REPAIR_PROGRAM_DONE') {
                order.push('run-clean-program');
                return ['A', 'XRP_REPAIR_PROGRAM_DONE'];
            }
            if (sentinel === 'XRP_REPAIR_CLEANUP_DONE') {
                order.push('remove-clean-program');
                return ['XRP_REPAIR_CLEANUP_DONE'];
            }
            order.push('safe-boot');
            return [
                'BOOT_SAFETY:STATUS=OK',
                'BOOT_SAFETY:MAIN_IS_SAFE=1',
                'BOOT_SAFETY:BACKUP_PATH=/main_autorun_backup.py',
                'BOOT_SAFETY:SCRIPT_DONE',
            ];
        });
        const usb = {
            sessionId: 'usb-target',
            connection: {
                getPortHandle: () => port,
                isConnected: () => true,
                writeToDevice: vi.fn(async () => { order.push('reset'); }),
                disconnect: vi.fn(async () => { order.push('close-usb'); }),
            },
            state: 'connected',
            runtimeState: 'idle',
            commands: {
                BUSY: false,
                executeRawUtility,
                prepareForRun: vi.fn(async () => { order.push('prepare'); }),
                uploadFile: vi.fn(async () => { order.push('upload-clean-program'); }),
            },
        };
        const bluetooth = {
            sessionId: 'ble-target',
            deviceName: 'XRP-abcde',
            connection: { isConnected: () => false },
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            usbSessions: new Map([[usb.sessionId, usb]]),
            bleSessions: new Map([[bluetooth.sessionId, bluetooth]]),
            reconnectBluetoothRobot: vi.fn(async () => { order.push('retry-ble'); }),
        });

        const backup = await manager.repairBluetoothRobotOverUSB(
            bluetooth.sessionId,
            port,
            (percent) => progress.push(percent),
        );

        expect(backup).toBe('/main_autorun_backup.py');
        expect(usb.commands.uploadFile).toHaveBeenCalledWith(expect.stringMatching(/^\/__xrp_ble_repair_.*\.py$/), 'print("A")\n', false);
        expect(usb.connection.writeToDevice).toHaveBeenCalledWith('import machine; machine.reset()\r');
        expect(order).toEqual(['prepare', 'upload-clean-program', 'run-clean-program', 'remove-clean-program', 'safe-boot', 'reset', 'close-usb']);
        expect(progress.at(-1)).toBe(100);
        expect(manager.reconnectBluetoothRobot).not.toHaveBeenCalled();
    });

    it('keeps the active IDE session and files visible while GATT is automatically reconnecting', async () => {
        const { BluetoothConnection } = await import('@/connections/bluetoothconnection');
        const { ConnectionState } = await import('@/connections/connection');
        const { ConnectionType } = await import('@/utils/types');
        const connection = Object.create(
            BluetoothConnection.prototype,
        ) as InstanceType<typeof BluetoothConnection>;
        vi.spyOn(connection, 'isRecovering').mockReturnValue(true);
        const record = {
            sessionId: 'ble-recovering',
            alias: 'XRP B',
            connection,
            state: 'connected',
            runtimeState: 'idle',
            initialized: false,
            resumeActive: false,
            terminalBuffer: 'Receiver ready\r\n',
            filesystemCache: '{"name":"/"}',
            commands: {},
            multiAgentLibraryInstalled: false,
            teamTransportConfigured: false,
        };
        const emit = vi.fn();
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            appMgr: { emit },
            usbSessions: new Map(),
            bleSessions: new Map([[record.sessionId, record]]),
            activeUSBSessionId: null,
            activeBLESessionId: record.sessionId,
            activeConnection: connection,
        });

        await manager.connectCallback(
            ConnectionState.Disconnected,
            ConnectionType.BLUETOOTH,
            connection,
        );

        expect(record.state).toBe('reconnecting');
        expect(record.resumeActive).toBe(true);
        expect((manager as unknown as { activeBLESessionId: string | null }).activeBLESessionId)
            .toBe(record.sessionId);
        expect((
            manager as unknown as {
                activeConnection: InstanceType<typeof BluetoothConnection> | null;
            }
        ).activeConnection)
            .toBe(connection);
        expect(emit).not.toHaveBeenCalledWith(expect.anything(), '{}');
    });

    it('keeps terminal history available across repeated IDE switches', async () => {
        const first = {
            sessionId: 'usb-b',
            alias: 'XRP B',
            connection: { isConnected: () => true },
            state: 'connected',
            runtimeState: 'running',
            initialized: true,
            terminalBuffer: 'Receiver ready\r\n',
            commands: {},
            multiAgentLibraryInstalled: true,
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            usbSessions: new Map([[first.sessionId, first]]),
            bleSessions: new Map(),
            activeUSBSessionId: first.sessionId,
            activeBLESessionId: null,
            activeConnection: first.connection,
        });

        expect(manager.consumeActiveRobotTerminalBuffer()).toBe('Receiver ready\r\n');
        expect(manager.consumeActiveRobotTerminalBuffer()).toBe('Receiver ready\r\n');

        manager.appendActiveRobotTerminalBuffer('Message received: Hiiii from A\r\n');

        expect(manager.consumeActiveRobotTerminalBuffer()).toContain('Receiver ready');
        expect(manager.consumeActiveRobotTerminalBuffer()).toContain('Message received: Hiiii from A');
    });

    it('routes late terminal output to the originating robot instead of the active robot', async () => {
        const receiver = {
            sessionId: 'ble-b',
            alias: 'XRP B',
            connection: { isConnected: () => true },
            state: 'connected',
            runtimeState: 'running',
            initialized: true,
            resumeActive: false,
            terminalBuffer: '',
            commands: {},
            multiAgentLibraryInstalled: true,
            teamTransportConfigured: true,
        };
        const sender = {
            ...receiver,
            sessionId: 'ble-a',
            alias: 'XRP A',
            runtimeState: 'idle',
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            usbSessions: new Map(),
            bleSessions: new Map([
                [receiver.sessionId, receiver],
                [sender.sessionId, sender],
            ]),
            activeUSBSessionId: null,
            activeBLESessionId: sender.sessionId,
            activeConnection: sender.connection,
        });

        manager.appendRobotTerminalBuffer(receiver.sessionId, 'Receiver message\r\n');

        expect(receiver.terminalBuffer).toContain('Receiver message');
        expect(sender.terminalBuffer).toBe('');
    });

    it('keeps terminal widget subscriptions isolated by XRP session', async () => {
        const connection = {
            isConnected: () => true,
            isBusy: () => false,
            writeToDevice: vi.fn(),
        };
        const first = {
            sessionId: 'usb-a',
            alias: 'XRP A',
            connection,
            state: 'connected',
            runtimeState: 'idle',
            initialized: true,
            terminalBuffer: 'A history\r\n',
            commands: {},
            multiAgentLibraryInstalled: false,
            teamTransportConfigured: false,
        };
        const second = {
            ...first,
            sessionId: 'usb-b',
            alias: 'XRP B',
            connection: {
                isConnected: () => true,
                isBusy: () => false,
                writeToDevice: vi.fn(),
            },
            terminalBuffer: 'B history\r\n',
        };

        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            usbSessions: new Map([
                [first.sessionId, first],
                [second.sessionId, second],
            ]),
            bleSessions: new Map(),
            activeUSBSessionId: second.sessionId,
            activeBLESessionId: null,
            activeConnection: second.connection,
            terminalListeners: new Map(),
        });

        const firstOutput: string[] = [];
        const secondOutput: string[] = [];
        const unsubscribeFirst = manager.subscribeRobotTerminal(first.sessionId, (data) => firstOutput.push(data));
        const unsubscribeSecond = manager.subscribeRobotTerminal(second.sessionId, (data) => secondOutput.push(data));

        expect(manager.getRobotTerminalBuffer(first.sessionId)).toBe('A history\r\n');
        expect(manager.getRobotTerminalBuffer(second.sessionId)).toBe('B history\r\n');

        manager.appendRobotTerminalBuffer(first.sessionId, 'A live\r\n');
        expect(firstOutput).toEqual(['A live\r\n']);
        expect(secondOutput).toEqual([]);

        manager.appendRobotTerminalBuffer(second.sessionId, 'B live\r\n');
        expect(firstOutput).toEqual(['A live\r\n']);
        expect(secondOutput).toEqual(['B live\r\n']);

        unsubscribeFirst();
        manager.appendRobotTerminalBuffer(first.sessionId, 'A after close\r\n');
        expect(firstOutput).toEqual(['A live\r\n']);

        unsubscribeSecond();
    });

    it('writes terminal input to the requested XRP instead of the active IDE robot', async () => {
        const firstConnection = {
            isConnected: () => true,
            isBusy: () => false,
            writeToDevice: vi.fn(),
        };
        const secondConnection = {
            isConnected: () => true,
            isBusy: () => false,
            writeToDevice: vi.fn(),
        };
        const first = {
            sessionId: 'usb-a',
            alias: 'XRP A',
            connection: firstConnection,
            state: 'connected',
            runtimeState: 'idle',
            initialized: true,
            terminalBuffer: '',
            commands: {},
            multiAgentLibraryInstalled: false,
            teamTransportConfigured: false,
        };
        const second = {
            ...first,
            sessionId: 'usb-b',
            alias: 'XRP B',
            connection: secondConnection,
        };

        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            usbSessions: new Map([
                [first.sessionId, first],
                [second.sessionId, second],
            ]),
            bleSessions: new Map(),
            activeUSBSessionId: second.sessionId,
            activeBLESessionId: null,
            activeConnection: secondConnection,
        });

        manager.writeRobotTerminalData(first.sessionId, 'print("A")\r');

        expect(firstConnection.writeToDevice).toHaveBeenCalledWith('print("A")\r');
        expect(secondConnection.writeToDevice).not.toHaveBeenCalled();

        firstConnection.isBusy = () => true;
        manager.writeRobotTerminalData(first.sessionId, 'ignored');
        expect(firstConnection.writeToDevice).toHaveBeenCalledTimes(1);
    });

    it('keeps a pending receiver on its original robot while a sender starts in the newly active IDE', async () => {
        const upload = deferred();
        const firstCommands = {
            BUSY: false,
            uploadFile: vi.fn(() => upload.promise),
            verifyUploadedFiles: vi.fn(async () => undefined),
            runProgram: vi.fn(async () => undefined),
            getOnBoardFSTree: vi.fn(async () => '{}'),
        };
        const secondCommands = {
            BUSY: false,
            uploadFile: vi.fn(async () => undefined),
            verifyUploadedFiles: vi.fn(async () => undefined),
            runProgram: vi.fn(async () => undefined),
            getOnBoardFSTree: vi.fn(async () => '{}'),
        };
        const connected = { isConnected: () => true };
        const first = {
            sessionId: 'usb-b',
            alias: 'XRP B',
            connection: connected,
            state: 'connected',
            runtimeState: 'idle',
            initialized: true,
            terminalBuffer: '',
            commands: firstCommands,
            multiAgentLibraryInstalled: true,
        };
        const second = {
            ...first,
            sessionId: 'usb-a',
            alias: 'XRP A',
            runtimeState: 'idle',
            commands: secondCommands,
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            appMgr: { emit: vi.fn() },
            usbSessions: new Map([
                [first.sessionId, first],
                [second.sessionId, second],
            ]),
            bleSessions: new Map(),
            activeUSBSessionId: first.sessionId,
            activeBLESessionId: null,
            activeConnection: first.connection,
        });

        const run = manager.runProgramOnRobots(
            [first.sessionId],
            '/receiver.py',
            'print("receiver")',
        );
        await vi.waitFor(() => expect(first.runtimeState).toBe('starting'));

        Object.assign(manager, {
            activeUSBSessionId: second.sessionId,
            activeConnection: second.connection,
        });
        await manager.runProgramOnRobots(
            [second.sessionId],
            '/sender.py',
            'print("sender")',
        );
        upload.resolve();
        await run;

        expect(firstCommands.uploadFile).toHaveBeenCalledOnce();
        expect(firstCommands.runProgram).toHaveBeenCalledOnce();
        expect(secondCommands.uploadFile).toHaveBeenCalledOnce();
        expect(secondCommands.runProgram).toHaveBeenCalledOnce();
        expect(first.runtimeState).toBe('idle');
        expect(second.runtimeState).toBe('idle');
    });

    it('uses the same verified run pipeline for a Bluetooth IDE robot', async () => {
        const commands = {
            BUSY: false,
            uploadFile: vi.fn(async () => undefined),
            verifyUploadedFiles: vi.fn(async () => undefined),
            runProgram: vi.fn(async () => undefined),
            getOnBoardFSTree: vi.fn(async () => '{}'),
        };
        const connection = { isConnected: () => true };
        const bluetooth = {
            sessionId: 'ble-a',
            alias: 'XRP A',
            connection,
            state: 'connected',
            runtimeState: 'idle',
            initialized: true,
            resumeActive: false,
            terminalBuffer: '',
            commands,
            multiAgentLibraryInstalled: true,
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            appMgr: { emit: vi.fn() },
            usbSessions: new Map(),
            bleSessions: new Map([[bluetooth.sessionId, bluetooth]]),
            activeUSBSessionId: null,
            activeBLESessionId: bluetooth.sessionId,
            activeConnection: connection,
        });

        await manager.runProgramOnRobots(
            [bluetooth.sessionId],
            '/sender.py',
            'print("sender")',
        );

        const uploadedContent = getUploadedContent(commands);
        expect(commands.uploadFile).toHaveBeenCalledWith(
            '/sender.py',
            expect.stringContaining('current_XRP_name = "XRP A"'),
            false,
        );
        expect(uploadedContent).toContain('print("sender")');
        expect(commands.verifyUploadedFiles).toHaveBeenCalledWith([{
            path: '/sender.py',
            byteLength: new TextEncoder().encode(uploadedContent).length,
        }]);
        expect(commands.runProgram).toHaveBeenCalledOnce();
        expect(bluetooth.runtimeState).toBe('idle');
    });

    it('starts the team handshake only after BLE uploads finish', async () => {
        const order: string[] = [];
        const commands = {
            BUSY: false,
            uploadFile: vi.fn(async () => { order.push('upload'); }),
            verifyUploadedFiles: vi.fn(async () => { order.push('verify'); }),
            runProgram: vi.fn(async () => { order.push('execute'); }),
        };
        const bluetooth = {
            sessionId: 'ble-b',
            alias: 'XRP B',
            connection: { isConnected: () => true },
            state: 'connected',
            runtimeState: 'idle',
            initialized: true,
            resumeActive: false,
            terminalBuffer: '',
            error: undefined as string | undefined,
            commands,
            multiAgentLibraryInstalled: true,
            teamTransportConfigured: true,
        };
        const prepareFiles = vi.fn(async () => { order.push('team-files'); });
        const prepareRuntime = vi.fn(async () => { order.push('team-runtime'); });
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            appMgr: { emit: vi.fn() },
            usbSessions: new Map(),
            bleSessions: new Map([[bluetooth.sessionId, bluetooth]]),
            activeUSBSessionId: null,
            activeBLESessionId: null,
            activeConnection: null,
            prepareTeamCommunication: prepareFiles,
            prepareTeamRuntime: prepareRuntime,
        });

        await manager.runProgramOnRobots(
            [bluetooth.sessionId],
            '/receiver.py',
            'from MultiAgentLib.team import get_default_team',
        );

        expect(order).toEqual([
            'team-files',
            'upload',
            'verify',
            'team-runtime',
            'execute',
        ]);
    });

    it('reports the exact BLE Run phase instead of silently returning to idle', async () => {
        const commands = {
            BUSY: false,
            uploadFile: vi.fn(async () => undefined),
            verifyUploadedFiles: vi.fn(async () => {
                throw new Error('empty verification response');
            }),
        };
        const bluetooth = {
            sessionId: 'ble-a',
            alias: 'XRP A',
            connection: { isConnected: () => true },
            state: 'connected',
            runtimeState: 'idle',
            initialized: true,
            resumeActive: false,
            terminalBuffer: '',
            error: undefined as string | undefined,
            commands,
            multiAgentLibraryInstalled: true,
            teamTransportConfigured: true,
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            appMgr: { emit: vi.fn() },
            usbSessions: new Map(),
            bleSessions: new Map([[bluetooth.sessionId, bluetooth]]),
            activeUSBSessionId: null,
            activeBLESessionId: null,
            activeConnection: null,
        });

        await expect(manager.runProgramOnRobots(
            [bluetooth.sessionId],
            '/emisor.py',
            'print("Sender starting")',
        )).rejects.toThrow(
            'XRP A Run failed while verifying /emisor.py: empty verification response',
        );

        expect(bluetooth.runtimeState).toBe('idle');
        expect(bluetooth.error).toContain('verifying /emisor.py');
    });

    it('selects Bluetooth UART framing for XRP firmware without DATA characteristics', async () => {
        const commands = {
            uploadFile: vi.fn(async () => undefined),
            verifyUploadedFiles: vi.fn(async () => undefined),
        };
        const bluetooth = {
            sessionId: 'ble-legacy',
            alias: 'XRP-724e7',
            connection: {
                hasRuntimeDataChannel: () => true,
                hasDedicatedRuntimeDataChannel: () => false,
                supportsRuntimeUartWithoutResponse: () => false,
            },
            state: 'connected',
            runtimeState: 'idle',
            initialized: true,
            resumeActive: false,
            terminalBuffer: '',
            commands,
            multiAgentLibraryInstalled: true,
            teamTransportConfigured: false,
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            usbSessions: new Map(),
            bleSessions: new Map([[bluetooth.sessionId, bluetooth]]),
        });

        await (
            manager as unknown as {
                prepareTeamCommunication: (sessionIds: string[]) => Promise<void>;
            }
        ).prepareTeamCommunication([bluetooth.sessionId]);

        expect(commands.uploadFile).toHaveBeenCalledWith(
            '/lib/MultiAgentLib/_transport_config.py',
            'TRANSPORT = "bluetooth_uart"\n',
            false,
        );
        expect(bluetooth.teamTransportConfigured).toBe(true);
    });

    it('installs MultiAgentLib as one batch and reuses the session cache', async () => {
        const commands = {
            uploadFileBatch: vi.fn(async (
                _files: ReadonlyArray<{ path: string; content: string | Uint8Array }>,
            ) => undefined),
            uploadFile: vi.fn(async () => undefined),
            verifyUploadedFiles: vi.fn()
                .mockRejectedValueOnce(new Error('bundle manifest missing'))
                .mockResolvedValue(undefined),
        };
        const bluetooth = {
            sessionId: 'ble-first-install',
            alias: 'XRP A',
            connection: {
                hasRuntimeDataChannel: () => true,
                hasDedicatedRuntimeDataChannel: () => false,
                supportsRuntimeUartWithoutResponse: () => false,
            },
            state: 'connected',
            runtimeState: 'idle',
            initialized: true,
            resumeActive: false,
            terminalBuffer: '',
            commands,
            multiAgentLibraryInstalled: false,
            teamTransportConfigured: false,
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            usbSessions: new Map(),
            bleSessions: new Map([[bluetooth.sessionId, bluetooth]]),
        });
        const prepare = (
            manager as unknown as {
                prepareTeamCommunication: (sessionIds: string[]) => Promise<void>;
            }
        ).prepareTeamCommunication.bind(manager);

        await prepare([bluetooth.sessionId]);
        await prepare([bluetooth.sessionId]);

        expect(commands.uploadFileBatch).toHaveBeenCalledOnce();
        // Includes the optional Python adapter added by the native-code prototype.
        expect(commands.uploadFileBatch.mock.calls[0][0]).toHaveLength(13);
        expect(commands.uploadFile).not.toHaveBeenCalled();
        expect(bluetooth.multiAgentLibraryInstalled).toBe(true);
        expect(bluetooth.teamTransportConfigured).toBe(true);
    });

    it('preloads the Bluetooth team library over USB without preparing or running main.py', async () => {
        const commands = {
            BUSY: false,
            uploadFileBatch: vi.fn(async (
                _files: ReadonlyArray<{ path: string; content: string | Uint8Array }>,
            ) => undefined),
            uploadFile: vi.fn(async () => undefined),
            verifyUploadedFiles: vi.fn()
                .mockRejectedValueOnce(new Error('bundle manifest missing'))
                .mockResolvedValue(undefined),
            runProgram: vi.fn(async () => undefined),
        };
        const usb = {
            sessionId: 'usb-preload',
            alias: 'XRP A',
            connection: {
                isConnected: () => true,
                hasRuntimeDataChannel: () => true,
            },
            state: 'connected',
            runtimeState: 'idle',
            initialized: true,
            terminalBuffer: '',
            error: undefined as string | undefined,
            commands,
            multiAgentLibraryInstalled: false,
            teamTransportConfigured: false,
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            appMgr: { emit: vi.fn() },
            usbSessions: new Map([[usb.sessionId, usb]]),
            bleSessions: new Map(),
            activeUSBSessionId: usb.sessionId,
            activeBLESessionId: null,
        });

        await manager.prepareUSBRobotForBluetooth(usb.sessionId);

        expect(commands.uploadFileBatch).toHaveBeenCalledOnce();
        expect(commands.uploadFileBatch.mock.calls[0][0]).toContainEqual({
            path: '/lib/MultiAgentLib/_transport_config.py',
            content: 'TRANSPORT = "bluetooth_uart"\n',
        });
        expect(commands.uploadFile).toHaveBeenCalledWith(
            '/lib/MultiAgentLib/.bluetooth_preloaded',
            'XRP_MULTI_AGENT_BLUETOOTH_PRELOADED_V1\n',
            false,
        );
        expect(commands.runProgram).not.toHaveBeenCalled();
        expect(usb.multiAgentLibraryInstalled).toBe(true);
        expect(usb.teamTransportConfigured).toBe(true);
        expect((usb as typeof usb & { bluetoothContextPreloaded?: boolean }).bluetoothContextPreloaded).toBe(true);
        expect((usb as typeof usb & { teamTransportMode?: string }).teamTransportMode).toBe('bluetooth_uart');
    });

    it('recognizes a preloaded context from the marker on a later Bluetooth session', async () => {
        const bluetooth = {
            sessionId: 'ble-preloaded',
            alias: 'XRP B',
            connection: {},
            state: 'connected',
            runtimeState: 'idle',
            initialized: true,
            resumeActive: false,
            terminalBuffer: '',
            filesystemCache: JSON.stringify([{
                name: '/',
                path: '/',
                children: [{
                    name: 'lib',
                    path: '/',
                    children: [{
                        name: 'MultiAgentLib',
                        path: '/lib',
                        children: [{
                            name: '.bluetooth_preloaded',
                            path: '/lib/MultiAgentLib',
                            children: null,
                        }],
                    }],
                }],
            }]),
            commands: { BUSY: false },
            multiAgentLibraryInstalled: false,
            teamTransportConfigured: false,
            bluetoothContextPreloaded: false,
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            usbSessions: new Map(),
            bleSessions: new Map([[bluetooth.sessionId, bluetooth]]),
            activeUSBSessionId: null,
            activeBLESessionId: bluetooth.sessionId,
        });

        (
            manager as unknown as {
                updateBluetoothPreloadState: (record: typeof bluetooth) => void;
            }
        ).updateBluetoothPreloadState(bluetooth);

        expect(bluetooth.bluetoothContextPreloaded).toBe(true);
        expect(manager.getBLEFleetSnapshot().sessions[0].bluetoothContextPreloaded).toBe(true);
    });

    it('switches the cached transport configuration when moving between Bluetooth preparation and USB runs', async () => {
        const commands = {
            BUSY: false,
            uploadFileBatch: vi.fn(async () => undefined),
            uploadFile: vi.fn(async () => undefined),
            verifyUploadedFiles: vi.fn(async () => undefined),
        };
        const usb = {
            sessionId: 'usb-transport-switch',
            alias: 'XRP A',
            connection: {
                isConnected: () => true,
                hasRuntimeDataChannel: () => true,
            },
            state: 'connected',
            runtimeState: 'idle',
            initialized: true,
            terminalBuffer: '',
            commands,
            multiAgentLibraryInstalled: true,
            teamTransportConfigured: true,
            teamTransportMode: 'usb',
        };
        const manager = Object.create(
            ConnectionMgr.prototype,
        ) as ConnectionMgr & Record<string, unknown>;
        Object.assign(manager, {
            appMgr: { emit: vi.fn() },
            usbSessions: new Map([[usb.sessionId, usb]]),
            bleSessions: new Map(),
            activeUSBSessionId: usb.sessionId,
            activeBLESessionId: null,
        });

        await manager.prepareUSBRobotForBluetooth(usb.sessionId);
        await (
            manager as unknown as {
                prepareTeamCommunication: (sessionIds: string[]) => Promise<void>;
            }
        ).prepareTeamCommunication([usb.sessionId]);

        expect(commands.uploadFile).toHaveBeenNthCalledWith(
            1,
            '/lib/MultiAgentLib/_transport_config.py',
            'TRANSPORT = "bluetooth_uart"\n',
            false,
        );
        expect(commands.uploadFile).toHaveBeenNthCalledWith(
            2,
            '/lib/MultiAgentLib/.bluetooth_preloaded',
            'XRP_MULTI_AGENT_BLUETOOTH_PRELOADED_V1\n',
            false,
        );
        expect(commands.uploadFile).toHaveBeenNthCalledWith(
            3,
            '/lib/MultiAgentLib/_transport_config.py',
            'TRANSPORT = "usb"\n',
            false,
        );
        expect(usb.teamTransportMode).toBe('usb');
    });
});
