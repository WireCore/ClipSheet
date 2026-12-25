import { crc32, deflateSync } from 'node:zlib';

type Color = [r: number, g: number, b: number, a?: number];

const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
};
const png = (width: number, height: number, depth: number, colorType: number, rows: Buffer) => {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width);
    header.writeUInt32BE(height, 4);
    header.set([depth, colorType], 8);
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', header),
        chunk('tEXt', Buffer.from('Author\0SecretName', 'latin1')),
        chunk('IDAT', deflateSync(rows)),
        chunk('IEND', Buffer.alloc(0)),
    ]);
};

/** A PNG with a comment; the left half has one color and the right half another */
export function halves(width: number, height: number, left: Color, right: Color = left): Buffer {
    const rgba = ([r, g, b, a = 255]: Color) => [r, g, b, a];
    const row = Buffer.from([0, ...Array.from({ length: width }, (_, x) => rgba(x < width / 2 ? left : right)).flat()]);
    return png(width, height, 8, 6, Buffer.concat(Array<Buffer>(height).fill(row)));
}

/** Black, with one bit per pixel, so that it takes little room as a file */
export const huge = (width: number, height: number) =>
    png(width, height, 1, 0, Buffer.alloc((1 + Math.ceil(width / 8)) * height));

/** Exif data as a phone writes it: maker, place, and that the picture has to be turned clockwise by 90 degrees */
export function withExif(jpeg: Buffer): Buffer {
    const tiff = Buffer.alloc(128);
    const entry = (at: number, tag: number, type: number, count: number, value: number) => {
        tiff.writeUInt16LE(tag, at);
        tiff.writeUInt16LE(type, at + 2);
        tiff.writeUInt32LE(count, at + 4);
        tiff.writeUInt32LE(value, at + 8);
    };
    tiff.write('II*\0', 'latin1');
    tiff.writeUInt32LE(8, 4);
    tiff.writeUInt16LE(3, 8);
    entry(10, 0x010f, 2, 13, 50); // Make
    entry(22, 0x0112, 3, 1, 6); // Orientation
    entry(34, 0x8825, 4, 1, 64); // GPS
    tiff.write('SecretCamera\0', 50, 'latin1');
    tiff.writeUInt16LE(2, 64);
    entry(66, 1, 2, 2, 'N'.charCodeAt(0)); // Latitude, north
    entry(78, 2, 5, 3, 96);
    [52, 1, 31, 1, 12, 1].forEach((value, i) => tiff.writeUInt32LE(value, 96 + 4 * i));
    const data = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
    const head = Buffer.from([0xff, 0xe1, 0, 0]);
    head.writeUInt16BE(data.length + 2, 2);
    return Buffer.concat([jpeg.subarray(0, 2), head, data, jpeg.subarray(2)]);
}
