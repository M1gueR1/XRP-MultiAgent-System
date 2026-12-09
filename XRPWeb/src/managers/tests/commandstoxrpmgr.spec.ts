import type Connection from '@/connections/connection';
import { CommandToXRPMgr } from '@/managers/commandstoxrpmgr';
import { describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { encodeHex, fileDigest } from '@/managers/fileTransferProtocol';

function fileConnection() {
    let tag = '';
    return {
        XRP_SEND_BLOCK_SIZE: 8,
        isConnected: () => true,
        writeUtilityCmdRaw: vi.fn(async (script: string) => {
            tag = script.match(/XRPFILE_[0-9a-f]{16}/)?.[0] ?? '';
            return ['OK' + tag + '_READY'];
        }),
        startReaduntil: vi.fn(),
        writeToDevice: vi.fn(async (_data: Uint8Array) => {}),
        haltUntilRead: vi.fn(async () => [tag + '_SAVED']),
        getToNormal: vi.fn(async () => undefined),
    };
}

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((resolvePromise) => {
        resolve = resolvePromise;
    });
    return { promise, resolve };
}

describe('CommandToXRPMgr session isolation', () => {
    it('validates a BLE file before creating directories or opening the remote file', async () => {
        const connection = {
            isConnected: () => true,
            assertFileUploadSafe: vi.fn(() => { throw new Error('reserved restart marker'); }),
            writeUtilityCmdRaw: vi.fn(), writeToDevice: vi.fn(),
        } as unknown as Connection;
        const commands = new CommandToXRPMgr(false);
        commands.setConnection(connection);
        const buildPath = vi.spyOn(commands, 'buildPath');
        await expect(commands.uploadFile('/lib/test.py', '# ##XRP' + 'STOP##')).rejects.toThrow('reserved restart marker');
        expect(buildPath).not.toHaveBeenCalled();
        expect(connection.writeUtilityCmdRaw).not.toHaveBeenCalled();
        expect(connection.writeToDevice).not.toHaveBeenCalled();
        expect(commands.BUSY).toBe(false);
    });

    it('validates the concatenated bundle before writing, including a marker across file boundaries', async () => {
        const connection = {
            isConnected: () => true,
            assertFileUploadSafe: vi.fn((_path: string, bytes: Uint8Array) => {
                if (new TextDecoder().decode(bytes).includes('##XRP' + 'STOP##')) throw new Error('reserved restart marker');
            }),
            writeUtilityCmdRaw: vi.fn(), writeToDevice: vi.fn(),
        } as unknown as Connection;
        const commands = new CommandToXRPMgr(false);
        commands.setConnection(connection);
        const buildPath = vi.spyOn(commands, 'buildPath');
        await expect(commands.uploadFileBatch([
            { path: '/lib/a.py', content: '##XRP' }, { path: '/lib/b.py', content: 'STOP##' },
        ])).rejects.toThrow('reserved restart marker');
        expect(buildPath).not.toHaveBeenCalled();
        expect(connection.writeUtilityCmdRaw).not.toHaveBeenCalled();
        expect(connection.writeToDevice).not.toHaveBeenCalled();
        expect(commands.BUSY).toBe(false);
    });
    it('prepares a cold XRP REPL and always releases the busy lock', async () => {
        const connection = {
            isConnected: () => true,
            getToREPL: vi.fn(async () => true),
            getToNormal: vi.fn(async () => undefined),
        } as unknown as Connection;
        const commands = new CommandToXRPMgr(false);
        commands.setConnection(connection);

        await commands.prepareForRun();

        expect(connection.getToREPL).toHaveBeenCalledOnce();
        expect(connection.getToNormal).toHaveBeenCalledWith(3);
        expect(commands.BUSY).toBe(false);
    });

    it('finishes a battery check on the connection where it started', async () => {
        const result = deferred<string[]>();
        const first = {
            isConnected: () => true,
            writeUtilityCmdRaw: vi.fn(() => result.promise),
            getToNormal: vi.fn(async () => undefined),
        } as unknown as Connection;
        const second = {
            isConnected: () => true,
            writeUtilityCmdRaw: vi.fn(async () => ['OK0']),
            getToNormal: vi.fn(async () => undefined),
        } as unknown as Connection;
        const commands = new CommandToXRPMgr(false);
        commands.setConnection(first);

        const voltagePromise = commands.batteryVoltage();
        await Promise.resolve();
        commands.setConnection(second);
        result.resolve(['OK32768']);

        await expect(voltagePromise).resolves.toBeCloseTo(7, 3);
        expect(first.writeUtilityCmdRaw).toHaveBeenCalledOnce();
        expect(first.getToNormal).toHaveBeenCalledOnce();
        expect(second.writeUtilityCmdRaw).not.toHaveBeenCalled();
        expect(second.getToNormal).not.toHaveBeenCalled();
    });

    it('verifies uploaded file sizes and releases the busy lock', async () => {
        const connection = {
            isConnected: () => true,
            writeUtilityCmdRaw: vi.fn(async () => [
                'OKXRPVERIFY:/receiver.py:12',
                'XRPVERIFY_DONE',
            ]),
            getToNormal: vi.fn(async () => undefined),
        } as unknown as Connection;
        const commands = new CommandToXRPMgr(false);
        commands.setConnection(connection);

        await expect(commands.verifyUploadedFiles([
            { path: '/receiver.py', byteLength: 12 },
        ])).resolves.toBeUndefined();

        expect(connection.writeUtilityCmdRaw).toHaveBeenCalledOnce();
        expect(connection.getToNormal).toHaveBeenCalledOnce();
        expect(commands.BUSY).toBe(false);
    });

    it('rejects a truncated upload verification and releases the busy lock', async () => {
        const connection = {
            isConnected: () => true,
            writeUtilityCmdRaw: vi.fn(async () => [
                'OKXRPVERIFY:/sender.py:4',
                'XRPVERIFY_DONE',
            ]),
            getToNormal: vi.fn(async () => undefined),
        } as unknown as Connection;
        const commands = new CommandToXRPMgr(false);
        commands.setConnection(connection);

        await expect(commands.verifyUploadedFiles([
            { path: '/sender.py', byteLength: 40 },
        ])).rejects.toThrow('upload verification failed');

        expect(connection.writeUtilityCmdRaw).toHaveBeenCalledTimes(2);
        expect(connection.getToNormal).toHaveBeenCalledTimes(2);
        expect(commands.BUSY).toBe(false);
    });

    it('retries a transient BLE verification response before failing the Run', async () => {
        const connection = {
            isConnected: () => true,
            writeUtilityCmdRaw: vi.fn()
                .mockResolvedValueOnce(['XRPVERIFY_DONE'])
                .mockResolvedValueOnce([
                    'XRPVERIFY:/sender.py:40',
                    'XRPVERIFY_DONE',
                ]),
            getToNormal: vi.fn(async () => undefined),
        } as unknown as Connection;
        const commands = new CommandToXRPMgr(false);
        commands.setConnection(connection);

        await expect(commands.verifyUploadedFiles([
            { path: '/sender.py', byteLength: 40 },
        ])).resolves.toBeUndefined();

        expect(connection.writeUtilityCmdRaw).toHaveBeenCalledTimes(2);
        expect(commands.BUSY).toBe(false);
    });

    it('uploads a multi-file bundle through one Raw REPL stream', async () => {
        const writes: number[][] = [];
        const connection = {
            XRP_SEND_BLOCK_SIZE: 4,
            isConnected: () => true,
            writeUtilityCmdRaw: vi.fn(async () => ['XRPBATCH_STARTED']),
            startReaduntil: vi.fn(),
            writeToDevice: vi.fn(async (value: Uint8Array) => {
                writes.push(Array.from(value));
            }),
            haltUntilRead: vi.fn(async () => ['XRPBATCH_DONE']),
            getToNormal: vi.fn(async () => undefined),
        } as unknown as Connection;
        const commands = new CommandToXRPMgr(false);
        commands.setConnection(connection);
        const buildPath = vi.spyOn(commands, 'buildPath').mockResolvedValue(undefined);

        await commands.uploadFileBatch([
            { path: '/lib/MultiAgentLib/a.py', content: 'abc' },
            { path: '/lib/MultiAgentLib/b.py', content: new Uint8Array([1, 2]) },
        ]);

        expect(connection.writeUtilityCmdRaw).toHaveBeenCalledOnce();
        const uploadScript = vi.mocked(connection.writeUtilityCmdRaw).mock.calls[0][0];
        expect(uploadScript).toContain('("/lib/MultiAgentLib/a.py", 3)');
        expect(uploadScript).toContain('("/lib/MultiAgentLib/b.py", 2)');
        expect(connection.startReaduntil).toHaveBeenCalledWith('XRPBATCH_DONE');
        expect(writes).toEqual([
            [97, 98, 99, 1],
            [2, 255, 255, 255],
        ]);
        expect(buildPath).toHaveBeenCalledOnce();
        expect(buildPath).toHaveBeenCalledWith('/lib/MultiAgentLib');
        expect(connection.getToNormal).toHaveBeenCalledOnce();
        expect(commands.BUSY).toBe(false);
    });

    it('does not enter Raw REPL just to build a root directory', async () => {
        const connection = fileConnection();
        const commands = new CommandToXRPMgr(false);
        commands.setConnection(connection as unknown as Connection);
        const buildPath = vi.spyOn(commands, 'buildPath');
        vi.stubGlobal('crypto', webcrypto);
        try {
            await commands.uploadFile('/sender.py', 'print("hello")');
        } finally { vi.unstubAllGlobals(); }

        expect(buildPath).not.toHaveBeenCalled();
        expect(connection.writeUtilityCmdRaw).toHaveBeenCalledOnce();
        expect(commands.BUSY).toBe(false);
    });

    it('keeps upload chunks and REPL cleanup on the original XRP if the active connection changes', async () => {
        const first = fileConnection(), second = fileConnection();
        const switched = new CommandToXRPMgr(false), sameXrp = new CommandToXRPMgr(false);
        switched.setConnection(first as unknown as Connection);
        sameXrp.setConnection(first as unknown as Connection);
        const bytes = new TextEncoder().encode('# ñ\r\nimport time\nprint("🌎")');
        first.writeToDevice.mockImplementationOnce(async () => {
            switched.setConnection(second as unknown as Connection);
            await expect(sameXrp.getFileContents('/demo.py')).rejects.toThrow('busy');
        });
        vi.stubGlobal('crypto', webcrypto);
        try {
            await switched.uploadFile('/demo.py', bytes);
            const wire = first.writeToDevice.mock.calls.map(([part]) => new TextDecoder().decode(part)).join('');
            expect(wire).toBe(encodeHex(bytes) + '\n');
            expect(first.getToNormal).toHaveBeenCalledOnce();
            expect(second.writeToDevice).not.toHaveBeenCalled();
            expect(second.getToNormal).not.toHaveBeenCalled();
            expect(sameXrp.BUSY).toBe(false);
        } finally { vi.unstubAllGlobals(); }
    });

    it('rejects an unconfirmed save and releases the transfer lock', async () => {
        const connection = fileConnection();
        connection.haltUntilRead.mockResolvedValue(['Upload verification failed']);
        const commands = new CommandToXRPMgr(false);
        commands.setConnection(connection as unknown as Connection);
        vi.stubGlobal('crypto', webcrypto);
        try {
            await expect(commands.uploadFile('/demo.py', '')).rejects.toThrow('did not confirm');
            expect(connection.writeToDevice.mock.calls.map(([data]) => Array.from(data))).toEqual([[10]]);
            expect(commands.BUSY).toBe(false);
        } finally { vi.unstubAllGlobals(); }
    });

    it('preserves exact newlines and multibyte characters and rejects a missing middle record', async () => {
        const connection = fileConnection();
        const commands = new CommandToXRPMgr(false);
        commands.setConnection(connection as unknown as Connection);
        const bytes = new TextEncoder().encode('# ñ\r\nimport time\n\nprint("🌎")');
        vi.stubGlobal('crypto', webcrypto);
        try {
            const digest = await fileDigest(bytes);
            connection.writeUtilityCmdRaw.mockImplementation(async (script) => {
                const tag = script.match(/XRPFILE_[0-9a-f]{16}/)?.[0];
                return [`OK${tag}:0:${encodeHex(bytes.subarray(0, 3))}`, `${tag}:3:${encodeHex(bytes.subarray(3, 7))}`,
                    `${tag}:7:${encodeHex(bytes.subarray(7))}`, `${tag}_END:${bytes.length}:${digest}`, '\x04\x04>'];
            });
            await expect(commands.getFileContents('/demo.py')).resolves.toEqual(Array.from(bytes));
            const read = connection.writeUtilityCmdRaw.getMockImplementation()!;
            connection.writeUtilityCmdRaw.mockImplementation(async (script) => (await read(script)).filter((_line, index) => index !== 1));
            await expect(commands.getFileContents('/demo.py')).rejects.toThrow('missing');
            expect(commands.BUSY).toBe(false);
        } finally { vi.unstubAllGlobals(); }
    });

    it('does not verify an unchanged main.py twice', async () => {
        const commands = new CommandToXRPMgr(false);
        const uploadFile = vi.spyOn(commands, 'uploadFile').mockResolvedValue(undefined);
        const verify = vi.spyOn(commands, 'verifyUploadedFiles').mockResolvedValue(undefined);

        await commands.updateMainFile('/sender.py', false);
        await commands.updateMainFile('/sender.py', false);

        expect(uploadFile).toHaveBeenCalledOnce();
        expect(verify).toHaveBeenCalledTimes(2);
        expect(commands.BUSY).toBe(false);
    });

    it('releases the busy lock when BLE program execution fails', async () => {
        const connection = {
            goCommand: vi.fn(async () => {
                throw new Error('GATT write failed');
            }),
        } as unknown as Connection;
        const commands = new CommandToXRPMgr(false);
        commands.setConnection(connection);

        await expect(commands.executeLines('print("test")', {
            refreshFilesystem: false,
            emitProgramExecuted: false,
        })).rejects.toThrow('GATT write failed');

        expect(commands.BUSY).toBe(false);
    });
});
