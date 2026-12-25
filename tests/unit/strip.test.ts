import { expect, test } from 'vitest';
import { strip } from '../../src/core/strip';

const join = (...parts: (number[] | Uint8Array)[]) => new Uint8Array(parts.flatMap((part) => [...part]));
const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));

const segment = (marker: number, ...data: number[]) => [0xff, marker, 0, data.length + 2, ...data];
const SOI = [0xff, 0xd8];
const APP0 = segment(0xe0, ...ascii('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0);
const DQT = segment(0xdb, 0, 1, 2, 3);
const SOF = segment(0xc0, 8, 0, 1, 0, 1, 1, 1, 0x11, 0);
const DHT = segment(0xc4, 0, 1, 2);
const DRI = segment(0xdd, 0, 4);
// Stuffed bytes and restart markers belong to the scan
const SCAN = [...segment(0xda, 1, 1, 0, 0, 63, 0), 1, 0xff, 0, 2, 0xff, 0xd0, 3, 0xff, 0xd7, 0xff, 0, 4];
const EOI = [0xff, 0xd9];
const JPEG = join(SOI, APP0, DQT, SOF, DHT, DRI, SCAN, DHT, SCAN, EOI);

const chunk = (type: string, ...data: number[]) => [0, 0, 0, data.length, ...ascii(type), ...data, 9, 8, 7, 6];
const SIGNATURE = [0x89, ...ascii('PNG\r\n'), 0x1a, 0x0a];
const IHDR = chunk('IHDR', 0, 0, 0, 1, 0, 0, 0, 1, 8, 3, 0, 0, 0);
const IDAT = chunk('IDAT', ...ascii('tEXt'), 0xff, 0xd9);
const PNG = join(SIGNATURE, IHDR, chunk('PLTE', 1, 2, 3), chunk('tRNS', 4), IDAT, IDAT, chunk('IEND'));

test('a JPEG keeps only what is needed to show it', () => {
    const exif = segment(0xe1, ...ascii('Exif\0\0'), 0xff, 0xd9);
    const xmp = segment(0xe1, ...ascii('http://ns.adobe.com/xap/1.0/\0<x/>'));
    const icc = segment(0xe2, ...ascii('ICC_PROFILE\0'));
    const iptc = segment(0xed, ...ascii('Photoshop 3.0\0'));
    const comment = segment(0xfe, ...ascii('hello'));
    const full = join(
        ...[SOI, APP0, exif, xmp, icc, DQT, [0xff, 0xff], SOF, iptc, DHT, DRI, comment, SCAN],
        ...[comment, DHT, SCAN, exif, EOI, ascii('trailer')]
    );
    expect(strip(full)).toEqual(JPEG);
    expect(strip(JPEG)).toEqual(JPEG);
});

test('a PNG keeps only what is needed to show it', () => {
    const extra = ['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME', 'iCCP'].flatMap((type) => chunk(type, 1, 2, 3));
    const full = join(
        ...[SIGNATURE, IHDR, extra, chunk('PLTE', 1, 2, 3), chunk('tRNS', 4), extra],
        ...[IDAT, IDAT, extra, chunk('IEND'), ascii('trailer')]
    );
    expect(strip(full)).toEqual(PNG);
    expect(strip(PNG)).toEqual(PNG);
});

test('works on a view into a larger buffer', () => {
    for (const image of [JPEG, PNG]) {
        const larger = join([1, 2, 3], image, [4]);
        expect(strip(larger.subarray(3, 3 + image.length))).toEqual(image);
    }
});

test('anything else is an unknown image', () => {
    const others = [
        join([]),
        join(ascii('GIF89a')),
        join(SOI, EOI),
        join(SOI, APP0, DQT, SOF, EOI),
        join(SOI, SCAN, EOI),
        join(SOI, APP0, [1, 2, 3, 4], EOI),
        join(SOI, [0xff, 0xe1, 0, 1], SOF, SCAN, EOI),
        join(SOI, [0xff, 0xe1, 0xff, 0xff], SOF, SCAN, EOI),
        join(SIGNATURE, IDAT, chunk('IEND')),
        join(SIGNATURE, IHDR, chunk('IEND')),
        join(SIGNATURE, IHDR, [0xff, 0xff, 0xff, 0xff], ascii('IDAT'), [1, 2, 3, 4], chunk('IEND')),
    ];
    for (const bytes of others) expect(() => strip(bytes)).toThrow(new Error('unknown image'));
});

test('a file cut off anywhere is an unknown image', () => {
    for (const image of [JPEG, PNG])
        for (let length = 0; length < image.length; length++)
            expect(() => strip(image.slice(0, length)), `${length} bytes`).toThrow(new Error('unknown image'));
});
