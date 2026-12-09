const hex = '0123456789abcdef';

export function encodeHex(bytes: Uint8Array): string {
    return Array.from(bytes, (byte) => hex[byte >> 4] + hex[byte & 15]).join('');
}

export async function fileDigest(bytes: Uint8Array): Promise<string> {
    return encodeHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

export function pythonPath(path: string): string {
    return `binascii.unhexlify('${encodeHex(new TextEncoder().encode(path))}').decode('utf-8')`;
}

export const pythonTransferImports = [
    'try:',
    '    import binascii',
    'except ImportError:',
    '    import ubinascii as binascii',
    'try:',
    '    import hashlib',
    'except ImportError:',
    '    import uhashlib as hashlib',
].join('\n') + '\n';

export function transferTag(): string {
    return 'XRPFILE_' + encodeHex(crypto.getRandomValues(new Uint8Array(8)));
}

export function responseHasMarker(response: string[] | undefined, marker: string): boolean {
    return response?.some((line) => line === marker || line === 'OK' + marker || line === '>OK' + marker) ?? false;
}

export function readFileScript(path: string, tag: string): string {
    return pythonTransferImports + [
        'digest = hashlib.sha256()',
        'size = 0',
        `with open(${pythonPath(path)}, 'rb') as file:`,
        '    while True:',
        '        data = file.read(96)',
        '        if not data:',
        '            break',
        '        digest.update(data)',
        `        print('${tag}:%d:%s' % (size, binascii.hexlify(data).decode()))`,
        '        size += len(data)',
        `print('${tag}_END:%d:%s' % (size, binascii.hexlify(digest.digest()).decode()))`,
    ].join('\n') + '\n';
}

export async function decodeFileResponse(response: string[] | undefined, tag: string): Promise<number[]> {
    const dataPattern = new RegExp(`^(?:>?OK)?${tag}:(\\d+):([0-9a-f]+)$`);
    const endPattern = new RegExp(`^(?:>?OK)?${tag}_END:(\\d+):([0-9a-f]{64})$`);
    const bytes: number[] = [];
    let end: RegExpMatchArray | null = null;
    for (const line of response ?? []) {
        const data = line.match(dataPattern);
        if (data) {
            if (end || Number(data[1]) !== bytes.length || data[2].length % 2 !== 0) {
                throw new Error('The XRP returned a missing, repeated or incomplete file fragment.');
            }
            for (let i = 0; i < data[2].length; i += 2) bytes.push(parseInt(data[2].slice(i, i + 2), 16));
        } else {
            const trailer = line.match(endPattern);
            if (trailer) {
                if (end) throw new Error('The XRP returned more than one file confirmation.');
                end = trailer;
            } else if (line.includes(tag)) {
                throw new Error('The XRP returned a damaged file response.');
            }
        }
    }
    if (!end || Number(end[1]) !== bytes.length || end[2] !== await fileDigest(Uint8Array.from(bytes))) {
        throw new Error('The XRP did not return a complete, verified copy of the file.');
    }
    return bytes;
}

export function writeFileScript(path: string, tag: string, size: number, digest: string, blockSize: number): string {
    return pythonTransferImports + [
        'import os, sys',
        `target = ${pythonPath(path)}`,
        `temp = target.rsplit('/', 1)[0] + '/.${tag}.tmp' if '/' in target else '.${tag}.tmp'`,
        'try:',
        "    with open(temp, 'wb') as file:",
        '        remaining = ' + (size * 2 + 1),
        '        pending = b""',
        `        buffer = bytearray(${blockSize})`,
        '        view = memoryview(buffer)',
        `        print('${tag}_READY')`,
        '        while remaining:',
        '            count = sys.stdin.buffer.readinto(buffer, min(remaining, len(buffer)))',
        '            if count is None:',
        '                continue',
        '            if count <= 0:',
        "                raise OSError('Incomplete upload')",
        '            remaining -= count',
        '            data = pending + bytes(view[:count])',
        '            if remaining == 0:',
        "                if not data.endswith(b'\\n'):",
        "                    raise ValueError('Invalid upload terminator')",
        '                data = data[:-1]',
        '            even = len(data) & ~1',
        '            pending = data[even:]',
        '            decoded = binascii.unhexlify(data[:even])',
        '            if file.write(decoded) != len(decoded):',
        "                raise OSError('Short file write')",
        '        if pending:',
        "            raise ValueError('Incomplete hex byte')",
        '    digest = hashlib.sha256()',
        '    size = 0',
        "    with open(temp, 'rb') as file:",
        '        while True:',
        '            data = file.read(512)',
        '            if not data:',
        '                break',
        '            size += len(data)',
        '            digest.update(data)',
        `    if size != ${size} or binascii.hexlify(digest.digest()).decode() != '${digest}':`,
        "        raise ValueError('Upload verification failed')",
        '    os.rename(temp, target)',
        `    print('${tag}_SAVED')`,
        'finally:',
        '    try:',
        '        os.remove(temp)',
        '    except OSError:',
        '        pass',
    ].join('\n') + '\n';
}
