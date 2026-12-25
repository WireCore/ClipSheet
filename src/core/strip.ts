type Bytes = Uint8Array<ArrayBuffer>;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_CHUNKS = ['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'];

/** Removes everything from a JPEG or PNG that is not needed to show it. The image data stays as it is. */
export function strip(bytes: Bytes): Bytes {
    const parts = bytes[0] === 0xff && bytes[1] === 0xd8 ? jpeg(bytes) : png(bytes);
    const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of parts) {
        result.set(part, at);
        at += part.length;
    }
    return result;
}

const unknown = () => new Error('unknown image');

// In both loops every step moves on by at least one byte, and reading past the end gives undefined, which fails.

function jpeg(bytes: Bytes): Bytes[] {
    const parts = [bytes.subarray(0, 2)];
    let frame = false;
    let scan = false;
    let at = 2;
    for (;;) {
        if (bytes[at] !== 0xff) throw unknown();
        // Any number of 0xFF may stand before a marker
        while (bytes[at + 1] === 0xff) at++;
        const marker = bytes[at + 1];
        if (marker === undefined) throw unknown();
        if (marker === 0xd9) {
            if (!frame || !scan) throw unknown();
            return [...parts, bytes.subarray(at, at + 2)];
        }
        const length = bytes[at + 2]! * 256 + bytes[at + 3]!;
        let end = at + 2 + length;
        if (marker < 0xc0 || (marker >= 0xd0 && marker <= 0xd8) || !(length >= 2) || end > bytes.length)
            throw unknown();
        if (marker === 0xda) {
            scan = true;
            // The scan ends at the first marker other than a stuffed 0xFF or a restart
            while (bytes[end] !== 0xff || bytes[end + 1] === 0 || (bytes[end + 1]! >= 0xd0 && bytes[end + 1]! <= 0xd7))
                if (++end >= bytes.length) throw unknown();
        }
        // 0xC0 to 0xCF are the kinds of SOF, DHT and the table of arithmetic coding
        const table = marker <= 0xcf;
        if (table && ![0xc4, 0xc8, 0xcc].includes(marker)) frame = true;
        // APP0, DQT, DRI, SOS
        if (table || [0xe0, 0xdb, 0xdd, 0xda].includes(marker)) parts.push(bytes.subarray(at, end));
        at = end;
    }
}

function png(bytes: Bytes): Bytes[] {
    if (PNG_SIGNATURE.some((byte, i) => bytes[i] !== byte)) throw unknown();
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const parts = [bytes.subarray(0, 8)];
    let data = false;
    let at = 8;
    for (;;) {
        // Length, type and checksum
        if (at + 12 > bytes.length) throw unknown();
        const end = at + 12 + view.getUint32(at);
        const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
        if (end > bytes.length || (at === 8) !== (type === 'IHDR')) throw unknown();
        if (type === 'IDAT') data = true;
        if (PNG_CHUNKS.includes(type)) parts.push(bytes.subarray(at, end));
        if (type === 'IEND') {
            if (!data) throw unknown();
            return parts;
        }
        at = end;
    }
}
