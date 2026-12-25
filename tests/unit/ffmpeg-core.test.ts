import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import createCore from '../../src/engine/ffmpeg-core/ffmpeg-core.mjs';

// Error codes documented in tools/ffmpeg/shim.c
const DEMUXER_NOT_FOUND = -1296385272;
const DECODER_NOT_FOUND = -1128613112;
const STREAM_NOT_FOUND = -1381258232;
const INVALIDDATA = -1094995529;
const EIO = -29;
const ENOMEM = -48;

// Some decode for seconds, longer on a busy machine
vi.setConfig({ testTimeout: 30_000 });

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../fixtures/${name}`, import.meta.url)));

let source = new Uint8Array();
let sourceSize = 0;
let read = (offset: number, length: number) => source.subarray(offset, offset + length);
const readSource = read;
// One instance for all tests, the way the worker reads many videos
const core = await createCore({ read: (offset, length) => read(offset, length) });

beforeEach(() => {
    read = readSource;
});

function openCode(file: string | Uint8Array<ArrayBuffer>, size?: number) {
    source = typeof file === 'string' ? fixture(file) : file;
    sourceSize = size ?? source.length;
    return core._cs_open(sourceSize);
}

function open(file: string | Uint8Array<ArrayBuffer>, size?: number) {
    const code = openCode(file, size);
    if (code !== 0) throw core.readError ?? new Error(`cs_open: ${code}`);
    return {
        info: () => JSON.parse(core.UTF8ToString(core._cs_info())),
        frame(seconds: number, width: number, height: number) {
            const pointer = core._cs_frame(seconds, width, height);
            if (core.readError) throw core.readError;
            if (!pointer) throw new Error('no frame');
            return core.HEAPU8.slice(pointer, pointer + width * height * 4);
        },
    };
}

const second = (rgba: Uint8Array, w: number, h: number) => {
    const y = rgba[((h >> 1) * w + Math.floor(w * 0.75)) * 4]!; // RGB of limited-range luma
    return Math.round((y * 219) / 255 / 20);
};

function indexOf(data: Uint8Array, bytes: number[]) {
    const at = Buffer.from(data.buffer, data.byteOffset, data.length).indexOf(Buffer.from(bytes));
    if (at < 0) throw new Error('pattern not found');
    return at;
}

// The parts of an AVI file
const u32 = (...values: number[]) => Buffer.from(new Uint32Array(values).buffer);
const chunk = (id: string, ...content: Uint8Array[]) => {
    const body = Buffer.concat(content);
    return Buffer.concat([Buffer.from(id), u32(body.length), body]);
};
const list = (id: string, ...content: Uint8Array[]) => chunk('LIST', Buffer.from(id), ...content);

/** Reads `file` as if `count` zeros followed its first `at` bytes */
const withZeros = (file: Uint8Array<ArrayBuffer>, at: number, count: number) => (offset: number, length: number) => {
    if (offset < at) return file.subarray(offset, Math.min(at, offset + length));
    if (offset < at + count) return new Uint8Array(Math.min(length, at + count - offset));
    return file.subarray(offset - count, offset - count + length);
};

/** Installs `next` as the read callback and returns a counter of the bytes read */
function countBytes(next: typeof read) {
    let bytes = 0;
    read = (offset, length) => {
        const part = next(offset, length);
        bytes += part.length;
        return part;
    };
    return () => bytes;
}

const videos = [
    'mpeg4.avi',
    'wmv2.wmv',
    'flv1.flv',
    'mpeg2.mpg',
    'h264.mp4',
    'h264.ts',
    'hevc.mp4',
    'vp9.webm',
    'vp9.mkv',
];

describe('frames', () => {
    test.each(videos)('%s seeks to the right second', (f) => {
        const video = open(f);
        expect(video.info().duration).toBeCloseTo(10, 0);
        for (const t of [7.5, 2.5, 0.5]) expect(second(video.frame(t, 320, 180), 320, 180)).toBe(Math.floor(t));
    });

    test.each(videos)('%s returns the first frame at 0 and the last one past the end', (f) => {
        const video = open(f);
        expect(second(video.frame(0, 320, 180), 320, 180)).toBe(0);
        expect(second(video.frame(99, 320, 180), 320, 180)).toBe(9);
        expect(second(video.frame(3, 320, 180), 320, 180)).toBe(3);
    });

    test('odd times count as the start', () => {
        const video = open('mpeg4.avi');
        for (const t of [-5, NaN]) expect(second(video.frame(t, 320, 180), 320, 180)).toBe(0);
        expect(second(video.frame(Infinity, 320, 180), 320, 180)).toBe(9);
    });

    test('scales to the given size, opaque and gray', () => {
        const video = open('h264.mp4');
        for (const [w, h] of [
            [160, 90],
            [641, 361],
            [1, 1],
        ] as const) {
            const rgba = video.frame(5.5, w, h);
            expect(rgba.length).toBe(w * h * 4);
            for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) throw new Error(`alpha at ${i}`);
        }
        const rgba = video.frame(5.5, 320, 180);
        const left = rgba.slice((90 * 320 + 80) * 4, (90 * 320 + 80) * 4 + 3);
        // Luma 120 of the gradient is RGB 121
        for (const channel of left) expect(Math.abs(channel - 121)).toBeLessThan(6);
    });

    test.each([
        [0, 10],
        [10, -1],
        [100000, 100000],
    ])('rejects the size %i x %i', (w, h) => {
        open('h264.mp4');
        expect(core._cs_frame(1, w, h)).toBe(0);
    });

    // AVI stores no presentation times: once with B-frames, once without
    test.each(['mpeg4.avi', 'anamorphic.avi'])('%s is exact to the frame', (f) => {
        const video = open(f);
        for (let t = 9; t > 0; t--) {
            expect(second(video.frame(t, 320, 180), 320, 180)).toBe(t);
            expect(second(video.frame(t - 0.04, 320, 180), 320, 180)).toBe(t - 1);
        }
    });

    test('a full-range part does not change the colors of the rest', () => {
        const pixel = (rgba: Uint8Array) => rgba[(90 * 320 + 240) * 4]!;
        const plain = open('vp9.webm').frame(7.5, 320, 180);
        const data = fixture('vp9.webm');
        // Sets the range bit of the first keyframe, behind the VP9 sync code; the next keyframe follows after 5 s
        data[indexOf(data, [0x49, 0x83, 0x42]) + 3]! |= 0x10;
        const video = open(data);
        // Luma 56: 56 in full range, 47 in limited range
        expect(pixel(video.frame(2.5, 320, 180))).toBeGreaterThan(52);
        expect(pixel(video.frame(7.5, 320, 180))).toBe(pixel(plain));
    });

    test('black start', () => {
        const video = open('black-start.webm');
        expect(second(video.frame(1, 320, 180), 320, 180)).toBe(0);
        expect(second(video.frame(4.5, 320, 180), 320, 180)).toBe(4);
    });
});

describe('info', () => {
    test('reports what the demuxer knows', () => {
        expect(open('mpeg4.avi').info()).toMatchObject({
            width: 320,
            height: 180,
            rotation: 0,
            codec: 'mpeg4',
            fps: 25,
            audioCodec: 'mp3',
        });
        expect(open('mpeg2.mpg').info()).toMatchObject({ codec: 'mpeg2video', audioCodec: 'mp2' });
        expect(open('h264.mp4').info()).toMatchObject({ codec: 'h264', audioCodec: null });
        expect(open('short.webm').info().duration).toBeCloseTo(3, 1);
    });

    test('applies the pixel aspect ratio', () => {
        expect(open('anamorphic.avi').info()).toMatchObject({ width: 768, height: 576 });
    });

    test.each(['rotated.mp4', 'rotated-vp9.mp4'])('%s is turned clockwise and reports the turned size', (f) => {
        const video = open(f);
        expect(video.info()).toMatchObject({ width: 180, height: 320, rotation: 90 });
        // The frame itself stays unrotated
        expect(second(video.frame(4.5, 320, 180), 320, 180)).toBe(4);
    });

    test('counterclockwise matrix', () => {
        const data = fixture('rotated.mp4');
        // Matrix a, b, u, c, d in the track header: b = 1, c = -1 turns clockwise
        const at = indexOf(data, [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0xff, 0xff, 0, 0, 0, 0, 0, 0]);
        data.set([0xff, 0xff, 0, 0], at + 4);
        data.set([0, 1, 0, 0], at + 12);
        expect(open(data).info()).toMatchObject({ width: 180, height: 320, rotation: 270 });
    });

    test('estimates a missing duration', () => {
        const data = fixture('vp9.webm');
        // Turns the Duration element (id 0x4489, 8 bytes) into a Void element of the same length
        data.set([0xec, 0x89], indexOf(data, [0x44, 0x89, 0x88]));
        const video = open(data);
        expect(video.info().duration).toBeGreaterThan(5);
        expect(video.info().duration).toBeLessThan(20);
        expect(second(video.frame(7.5, 320, 180), 320, 180)).toBe(7);
    });
});

/** The header of an AVI with a single video track */
const aviHeader = (codec: string, ...extradata: Uint8Array[]) =>
    list(
        'hdrl',
        chunk('avih', u32(40000, 0, 0, 0, 0, 0, 1, 0, 320, 180, 0, 0, 0, 0)),
        list(
            'strl',
            chunk('strh', Buffer.from('vids' + codec), u32(0, 0, 0, 1, 25, 0, 0, 0, 0xffffffff, 0, 0, 0)),
            chunk(
                'strf',
                u32(40 + Buffer.concat(extradata).length, 320, 180, 0x180001),
                Buffer.from(codec),
                u32(172800, 0, 0, 0, 0),
                ...extradata
            )
        )
    );

/** The frames of h264.mp4, padded so that the size of the read buffer does not matter, and the parts around them */
function paddedH264() {
    const data = Buffer.from(fixture('h264.mp4'));
    // A NAL unit of filler data
    const filler = Buffer.alloc(6004, 0xff);
    filler.writeUInt32BE(6000);
    filler[4] = 12;
    filler[6003] = 0x80;
    const table = (name: string) => data.indexOf(name) + 12;
    const [sizes, chunks, runs] = [table('stsz') + 4, table('stco'), table('stsc')];
    const samples: Buffer[] = [];
    const chunkStarts: number[] = [];
    for (let i = 0; i < data.readUInt32BE(chunks - 4); i++) {
        let count = 0;
        for (let run = 0; run < data.readUInt32BE(runs - 4); run++)
            if (data.readUInt32BE(runs + run * 12) <= i + 1) count = data.readUInt32BE(runs + run * 12 + 4);
        chunkStarts.push(samples.length);
        for (let at = data.readUInt32BE(chunks + i * 4); count > 0; count--) {
            const size = data.readUInt32BE(sizes + samples.length * 4);
            samples.push(Buffer.concat([data.subarray(at, at + size), filler]));
            at += size;
        }
    }
    const avcC = data.indexOf('avcC');
    const config = data.subarray(avcC + 4, avcC - 4 + data.readUInt32BE(avcC - 4));

    // The same MP4 with the padded frames
    const moov = Buffer.from(data.subarray(data.indexOf('moov') - 4));
    const shift = data.length - moov.length;
    const ftyp = data.subarray(0, data.readUInt32BE(0));
    const media = Buffer.concat(samples);
    const mdat = Buffer.alloc(8, 'mdatmdat');
    mdat.writeUInt32BE(8 + media.length);
    samples.forEach((sample, i) => moov.writeUInt32BE(sample.length, sizes - shift + i * 4));
    chunkStarts.forEach((first, i) => {
        const before = Buffer.concat(samples.slice(0, first)).length;
        moov.writeUInt32BE(ftyp.length + 8 + before, chunks - shift + i * 4);
    });
    return { samples, config, mp4: new Uint8Array(Buffer.concat([ftyp, mdat, media, moov])) };
}

/** h264.ts over and over, with timestamps that go on and ten empty packets after each one */
function longTs(repetitions: number) {
    const data = Buffer.from(fixture('h264.ts'));
    const counters: Record<number, number> = {};
    const shift = (file: Buffer, at: number, seconds: number) => {
        const bits =
            ((file[at]! >> 1) & 7) * 2 ** 30 +
            (file.readUInt16BE(at + 1) >> 1) * 2 ** 15 +
            (file.readUInt16BE(at + 3) >> 1) +
            seconds * 90_000;
        file[at] = (file[at]! & 0xf1) | (Math.floor(bits / 2 ** 30) << 1);
        file.writeUInt16BE((Math.floor(bits / 2 ** 15) % 2 ** 15) * 2 + 1, at + 1);
        file.writeUInt16BE((bits % 2 ** 15) * 2 + 1, at + 3);
    };
    const parts = Array.from({ length: repetitions }, (_, i) => {
        const part = Buffer.from(data);
        for (let at = 0; at < part.length; at += 188) {
            const [pid, flags] = [part.readUInt16BE(at + 1) & 0x1fff, part[at + 3]! >> 4];
            let body = at + 4;
            if (flags & 1) {
                counters[pid] = ((counters[pid] ?? -1) + 1) % 16;
                part[at + 3] = (part[at + 3]! & 0xf0) | counters[pid];
            }
            if (flags & 2) {
                // The clock: its upper 32 of 33 bits
                if (part[body]! > 0 && part[body + 1]! & 0x10)
                    part.writeUInt32BE(part.readUInt32BE(body + 2) + i * 10 * 45_000, body + 2);
                body += 1 + part[body]!;
            }
            const isStart = flags & 1 && part[at + 1]! & 0x40 && part.readUIntBE(body, 3) === 1;
            if (!isStart) continue;
            if (part[body + 7]! & 0x80) shift(part, body + 9, i * 10);
            if (part[body + 7]! & 0x40) shift(part, body + 14, i * 10);
        }
        return part;
    });
    const empty = Buffer.alloc(188, 0xff);
    empty.set([0x47, 0x1f, 0xff, 0x10]);
    const padding = Buffer.concat(Array.from({ length: 10 }, () => empty));
    const packets = parts.flatMap((part) =>
        Array.from({ length: part.length / 188 }, (_, i) => [part.subarray(i * 188, (i + 1) * 188), padding])
    );
    return new Uint8Array(Buffer.concat(packets.flat()));
}

/** An AVI of 80 s without any index and without stated lengths, like a recording that was cut off */
function unindexed(codec: 'mpeg4' | 'flv1' | 'h264') {
    const chunks: Buffer[] = [];
    let header: Buffer;
    if (codec === 'mpeg4') {
        const data = Buffer.from(fixture('mpeg4.avi'));
        const movi = data.indexOf('movi');
        header = data.subarray(12, movi - 8);
        header.fill(0, header.indexOf('avih') + 24, header.indexOf('avih') + 28);
        for (let at = -1; (at = header.indexOf('strh', at + 1)) >= 0;) header.fill(0, at + 40, at + 44);
        for (let at = movi + 4; data.toString('latin1', at, at + 4) !== 'idx1';) {
            const size = data.readUInt32LE(at + 4);
            // Padded, so that the size of the read buffer does not matter
            const padding = data.toString('latin1', at, at + 4) === '00dc' && size ? 6000 : 0;
            const content = data.subarray(at + 8, at + 8 + size + (size % 2));
            chunks.push(chunk(data.toString('latin1', at, at + 4), content, new Uint8Array(padding)));
            at += 8 + content.length;
        }
    } else if (codec === 'h264') {
        const { samples, config } = paddedH264();
        header = aviHeader('H264', config);
        for (const sample of samples) chunks.push(chunk('00dc', sample, new Uint8Array(sample.length % 2)));
    } else {
        const data = Buffer.from(fixture('flv1.flv'));
        header = aviHeader('FLV1');
        for (let at = 13; at + 11 <= data.length;) {
            const size = data.readUIntBE(at + 1, 3);
            const content = data.subarray(at + 12, at + 11 + size);
            const padding = new Uint8Array(6000 + (content.length % 2));
            if (data[at] === 9) chunks.push(chunk('00dc', content, padding));
            at += 15 + size;
        }
    }
    const frames = chunks.filter((part) => part.toString('latin1', 0, 4) === '00dc').length;
    const movi = list('movi', ...Array.from({ length: 8 }, () => chunks).flat());
    return { file: new Uint8Array(chunk('RIFF', Buffer.from('AVI '), header, movi)), loop: frames / 25 };
}

describe('order of the frames', () => {
    /** Reads evenly spread frames from an AVI without index, there and back. `read` is the bytes of the way there. */
    function readUnindexed(codec: 'mpeg4' | 'flv1' | 'h264', count: number) {
        const { file, loop } = unindexed(codec);
        const video = open(file);
        const bytes = countBytes(readSource);
        const times = Array.from({ length: count }, (_, i) => (i * 80) / count + 0.5);
        const check = (t: number) => expect(second(video.frame(t, 320, 180), 320, 180)).toBe(Math.floor(t % loop));
        times.forEach(check);
        const read = bytes();
        times.reverse().forEach(check);
        return { read, size: file.length };
    }

    test('MPEG-4 without index is read about once for ascending times', () => {
        const { read, size } = readUnindexed('mpeg4', 10);
        expect(read).toBeLessThan(size * 1.5);
    });

    // FFmpeg takes every packet for a keyframe here, so each frame is searched anew, 1, 4, 16... s before its time
    test.each([
        ['flv1', 0.48],
        ['h264', 10],
    ] as const)(
        '%s without index costs a few keyframe intervals per frame',
        (codec, interval) => {
            const few = readUnindexed(codec, 10);
            const many = readUnindexed(codec, 20);
            const perFrame = (many.read - few.read) / 10;
            const intervalSize = (few.size / 80) * interval;
            // Plus three fillings of the read buffer
            expect(perFrame).toBeLessThan(3 * intervalSize + 3 * 256 * 1024);
        },
        30_000
    );

    test.each(['mpeg4', 'flv1', 'h264'] as const)('%s without index gives the same frames in small steps', (codec) => {
        const { file } = unindexed(codec);
        // Closer than the keyframes, and behind the part that is read while opening
        const times = Array.from({ length: 30 }, (_, i) => 60 + i * 0.2);
        const expected = times.map((t) => Buffer.from(open(file).frame(t, 320, 180)));
        const video = open(file);
        times.forEach((t, i) => {
            if (!expected[i]!.equals(video.frame(t, 320, 180))) throw new Error(`other frame at ${t}`);
        });
    });

    test('a read error on the way to a frame far ahead does not stay', () => {
        const { file, loop } = unindexed('mpeg4');
        const video = open(file);
        video.frame(45.5, 320, 180);
        read = (offset, length) => {
            if (offset > file.length * 0.7) throw new Error('disk gone');
            return readSource(offset, length);
        };
        expect(() => video.frame(70.5, 320, 180)).toThrow('disk gone');
        read = readSource;
        for (const t of [45.7, 70.5]) expect(second(video.frame(t, 320, 180), 320, 180)).toBe(Math.floor(t % loop));
    });

    test.each([...videos, 'anamorphic.avi'])('%s gives the same frames in any order', (f) => {
        const ascending = Array.from({ length: 34 }, (_, i) => i * 0.31);
        const expected = new Map(
            ascending.map((t) => {
                const video = open(f);
                return [t, Buffer.from(video.frame(t, 320, 180))];
            })
        );
        const mixed = ascending.map((_, i) => ascending[(i * 13) % 34]!);
        for (const times of [ascending, [...ascending].reverse(), mixed]) {
            const video = open(f);
            for (const t of times)
                if (!expected.get(t)!.equals(video.frame(t, 320, 180))) throw new Error(`other frame at ${t}`);
        }
    });

    test('decodes on where a seek would not get closer', () => {
        // 10 s with a single keyframe, in steps longer than those that are always decoded
        const { mp4 } = paddedH264();
        const video = open(mp4);
        const bytes = countBytes(readSource);
        for (const t of [0.5, 2.8, 5.1, 7.4, 9.7])
            expect(second(video.frame(t, 320, 180), 320, 180)).toBe(Math.floor(t));
        expect(bytes()).toBeLessThan(mp4.length * 1.5);
    });

    test('without index and with a single keyframe, the file is read twice at most', () => {
        // Once to find the keyframes, once to decode. Which frames there are does not matter here.
        const { file } = unindexed('mpeg4');
        const data = Buffer.from(file);
        let keyframes = 0;
        for (let at = 0; (at = data.indexOf(Buffer.from([0, 0, 1, 0xb6]), at)) >= 0; at += 5)
            // Turns all I frames but the first into P frames
            if (!(data[at + 4]! & 0xc0) && keyframes++) data[at + 4]! |= 0x40;
        expect(keyframes).toBeGreaterThan(100);
        const video = open(file);
        const bytes = countBytes(readSource);
        for (let t = 0.5; t < 80; t += 8) video.frame(t, 320, 180);
        expect(bytes()).toBeLessThan(file.length * 2.2);
    });

    test('a long MPEG-TS is not decoded from one frame to the next', () => {
        // FFmpeg only knows the places in it that a search has visited, which says nothing about those in between
        const file = longTs(60);
        const times = Array.from({ length: 10 }, (_, i) => i * 61 + 0.5);
        const bytes = countBytes(readSource);
        let alone = 0;
        for (const t of times) {
            const video = open(file);
            const before = bytes();
            expect(second(video.frame(t, 320, 180), 320, 180)).toBe(Math.floor(t % 10));
            alone += bytes() - before;
        }
        const video = open(file);
        const before = bytes();
        for (const t of times) expect(second(video.frame(t, 320, 180), 320, 180)).toBe(Math.floor(t % 10));
        expect(bytes() - before).toBeLessThan(alone * 1.1);
    });
});

describe('damaged files', () => {
    test('broken file reports an error', () => expect(() => open('broken.mp4')).toThrow());

    test('tells unknown files from damaged ones', () => {
        const noVideoCodec = fixture('h264.mp4');
        noVideoCodec.set([0x7a, 0x7a, 0x7a, 0x7a], indexOf(noVideoCodec, [...Buffer.from('avc1\0\0\0\0\0\0')]));
        const noVideoTrack = fixture('mpeg4.avi');
        noVideoTrack.set(Buffer.from('txts'), indexOf(noVideoTrack, [...Buffer.from('vids')]));

        expect(openCode('broken.mp4')).toBe(INVALIDDATA);
        expect(openCode(new TextEncoder().encode('just some text\n'.repeat(1000)))).toBe(DEMUXER_NOT_FOUND);
        expect(openCode(new Uint8Array())).toBe(DEMUXER_NOT_FOUND);
        expect(openCode(noVideoCodec)).toBe(DECODER_NOT_FOUND);
        expect(openCode(noVideoTrack)).toBe(STREAM_NOT_FOUND);
        expect(core._cs_frame(0, 320, 180)).toBe(0);

        expect(second(open('h264.mp4').frame(2.5, 320, 180), 320, 180)).toBe(2);
    });

    test('a truncated AVI has no index and still seeks to the right second', () => {
        const data = fixture('mpeg4.avi');
        const video = open(data.slice(0, data.length * 0.6));
        for (const t of [4.5, 1.5, 3.5]) expect(second(video.frame(t, 320, 180), 320, 180)).toBe(Math.floor(t));
        expect(second(video.frame(9.5, 320, 180), 320, 180)).toBe(6);
    });

    test.each(['mpeg2.mpg', 'h264.ts', 'mpeg4.avi', 'flv1.flv', 'wmv2.wmv'])('%s with trailing garbage', (f) => {
        const data = fixture(f);
        const garbage = new Uint8Array(200_000).map((_, i) => (i * 7919) >> 5);
        const video = open(new Uint8Array([...data, ...garbage]));
        expect(second(video.frame(2.5, 320, 180), 320, 180)).toBe(2);
        expect(second(video.frame(99, 320, 180), 320, 180)).toBe(9);
    });

    test.each(['mpeg2.mpg', 'h264.ts', 'mpeg4.avi'])('%s with a hole in the middle', (f) => {
        const data = fixture(f);
        data.fill(0xa5, data.length * 0.4, data.length * 0.6);
        const video = open(data);
        for (const t of [0.5, 9.5]) expect(second(video.frame(t, 320, 180), 320, 180)).toBe(Math.floor(t));
        // Inside the hole: the nearest frame that decodes, whatever it shows
        video.frame(5, 320, 180);
    });

    test('a timestamp gap with large packets does not leak', () => {
        // flv1.flv, but from frame 200 on 40 s later and padded by 200 KB per frame
        const data = Buffer.from(fixture('flv1.flv'));
        const parts: Uint8Array[] = [data.subarray(0, 13)];
        let frames = 0;
        for (let at = 13; at + 11 <= data.length;) {
            const size = data.readUIntBE(at + 1, 3);
            const header = Buffer.from(data.subarray(at, at + 11));
            const late = header[0] === 9 && frames++ >= 200;
            const padding = late ? 200_000 : 0;
            header.writeUIntBE(size + padding, 1, 3);
            if (late) header.writeUIntBE(header.readUIntBE(4, 3) + 40_000, 4, 3);
            const end = Buffer.alloc(4);
            end.writeUInt32BE(11 + size + padding);
            parts.push(header, data.subarray(at + 11, at + 11 + size), new Uint8Array(padding), end);
            at += 15 + size;
        }
        const video = open(new Uint8Array(Buffer.concat(parts)));
        const frame = () => expect(second(video.frame(8, 320, 180), 320, 180)).toBe(7);
        for (let i = 0; i < 10; i++) frame();
        const settled = core.HEAPU8.length;
        // One lost packet per call would be 60 MB
        for (let i = 0; i < 300; i++) frame();
        expect(core.HEAPU8.length).toBe(settled);
    });

    test('gives up on a video in which nothing decodes', () => {
        const [packets, size] = [10_000, 4000];
        const garbage = chunk('00dc', new Uint8Array(size).fill(0xff));
        const file = chunk(
            'RIFF',
            Buffer.from('AVI '),
            list(
                'hdrl',
                chunk('avih', u32(40000, 0, 0, 0x10, packets, 0, 1, size, 320, 180, 0, 0, 0, 0)),
                list(
                    'strl',
                    chunk('strh', Buffer.from('vidsH264'), u32(0, 0, 0, 1, 25, 0, packets, size, 0xffffffff, 0, 0, 0)),
                    chunk('strf', u32(40, 320, 180, 0x180001), Buffer.from('H264'), u32(172800, 0, 0, 0, 0))
                )
            ),
            list('movi', ...Array.from({ length: packets }, () => garbage)),
            chunk(
                'idx1',
                ...Array.from({ length: packets }, (_, i) =>
                    Buffer.concat([Buffer.from('00dc'), u32(16, 4 + i * (size + 8), size)])
                )
            )
        );
        openCode(new Uint8Array(file));
        const bytes = countBytes(readSource);
        // From the start there is a single attempt: 3000 packets of 4 KB
        expect(core._cs_frame(0, 320, 180)).toBe(0);
        expect(core.readError).toBeNull();
        expect(bytes()).toBeLessThan(13_000_000);
    });

    test('gives up on garbage without any packets', () => {
        // mpeg4.avi with 1 GB of zeros between the last frame and the index
        const file = fixture('mpeg4.avi');
        const zeros = 1024 ** 3;
        const view = new DataView(file.buffer);
        const index = indexOf(file, [...Buffer.from('idx1')]);
        for (const at of [4, indexOf(file, [...Buffer.from('movi')]) - 4]) {
            view.setUint32(at, view.getUint32(at, true) + zeros, true);
        }
        const bytes = countBytes(withZeros(file, index, zeros));
        const video = open(file, file.length + zeros);
        const before = bytes();
        expect(second(video.frame(99, 320, 180), 320, 180)).toBe(9);
        expect(bytes() - before).toBeLessThan(170_000_000);
    }, 30_000);
});

describe('large frames', () => {
    test('running out of memory is told apart from a missing frame', () => {
        const video = open('h264.mp4');
        // 1 GB of RGBA, as much as the whole memory may have
        expect(core._cs_frame(1, 16384, 16384)).toBe(0);
        expect(core._cs_error()).toBe(ENOMEM);
        expect(core._cs_frame(1, 0, 0)).toBe(0);
        expect(core._cs_error()).toBe(0);
        expect(second(video.frame(2.5, 320, 180), 320, 180)).toBe(2);
        expect(core._cs_error()).toBe(0);
    });

    test('an uncompressed 8K frame fits into the read limit', async () => {
        // An own instance, because the memory never shrinks
        const big = await createCore({ read: (offset, length) => read(offset, length) });
        const [width, height] = [7680, 4320];
        const size = width * height * 4;
        const head = Buffer.concat([
            list(
                'hdrl',
                chunk('avih', u32(40000, 0, 0, 0, 1, 0, 1, size, width, height, 0, 0, 0, 0)),
                list(
                    'strl',
                    chunk('strh', Buffer.from('vidsDIB '), u32(0, 0, 0, 1, 25, 0, 1, size, 0xffffffff, 0, 0, 0)),
                    chunk('strf', u32(40, width, height, 0x200001, 0, size, 0, 0, 0, 0))
                )
            ),
            Buffer.from('LIST'),
            u32(12 + size),
            Buffer.from('movi00db'),
            u32(size),
        ]);
        const file = new Uint8Array(
            Buffer.concat([Buffer.from('RIFF'), u32(4 + head.length + size), Buffer.from('AVI '), head])
        );
        // A gray picture, as bytes behind the end of `file`. It arrives in pieces: the limit is checked before each one.
        read = (offset, length) =>
            offset < file.length
                ? file.subarray(offset, offset + length)
                : new Uint8Array(Math.min(length, 2 ** 24)).fill(0x80);
        expect(big._cs_open(file.length + size)).toBe(0);
        expect(JSON.parse(big.UTF8ToString(big._cs_info()))).toMatchObject({ width, height, codec: 'rawvideo' });
        const pointer = big._cs_frame(0, 64, 36);
        expect(pointer).not.toBe(0);
        const rgba = big.HEAPU8.slice(pointer, pointer + 64 * 36 * 4);
        // The part of a cut packet that is missing would be black
        expect(rgba.every((value, i) => i % 4 === 3 || Math.abs(value - 0x80) < 3)).toBe(true);
        big._cs_close();
    }, 30_000);
});

describe('reading', () => {
    test('an error while opening is not the end of the file', () => {
        const failure = new Error('disk gone');
        read = () => {
            throw failure;
        };
        expect(openCode('mpeg4.avi')).toBe(EIO);
        expect(core.readError).toBe(failure);
    });

    test('an error while decoding surfaces, and the next frame works again', () => {
        // Reading the zeros at the end pushes the video out of the read buffer
        const video = open(new Uint8Array([...fixture('mpeg4.avi'), ...new Uint8Array(1_000_000)]));
        video.frame(99, 320, 180);
        read = () => {
            throw new Error('disk gone');
        };
        expect(() => video.frame(2.5, 320, 180)).toThrow('disk gone');
        read = readSource;
        expect(second(video.frame(2.5, 320, 180), 320, 180)).toBe(2);
        expect(core.readError).toBeNull();
    });

    test.each([null, undefined])('a callback that throws %s still counts as an error', (nothing) => {
        read = () => {
            throw nothing;
        };
        expect(openCode('mpeg4.avi')).toBe(EIO);
        expect(core.readError).toBeInstanceOf(Error);
    });

    test('short reads are fine', () => {
        read = (offset, length) => readSource(offset, Math.min(length, 1000));
        expect(second(open('h264.mp4').frame(7.5, 320, 180), 320, 180)).toBe(7);
    });

    test('offsets beyond 4 GB arrive intact', () => {
        // h264.mp4 with a 6 GB hole of zeros between its media data and the moov atom, as a "free" atom
        const data = fixture('h264.mp4');
        const moov = indexOf(data, [...Buffer.from('moov')]) - 4;
        const hole = 6 * 1024 ** 3;
        const header = new Uint8Array(16);
        new DataView(header.buffer).setUint32(0, 1);
        header.set(Buffer.from('free'), 4);
        new DataView(header.buffer).setBigUint64(8, BigInt(hole));
        const file = new Uint8Array([...data.subarray(0, moov), ...header, ...data.subarray(moov)]);
        const bytes = countBytes(withZeros(file, moov + header.length, hole - header.length));
        const video = open(file, data.length + hole);
        expect(second(video.frame(7.5, 320, 180), 320, 180)).toBe(7);
        expect(bytes()).toBeLessThan(20_000_000);
    });
});

test('opening and closing many times does not leak', () => {
    const cycle = () => {
        for (const f of ['h264.mp4', 'mpeg4.avi', 'h264.ts']) {
            open(f).frame(5, 320, 180);
            core._cs_close();
        }
        expect(openCode('broken.mp4')).toBe(INVALIDDATA);
    };
    for (let i = 0; i < 10; i++) cycle();
    const settled = core.HEAPU8.length;
    for (let i = 0; i < 50; i++) cycle();
    expect(core.HEAPU8.length).toBe(settled);
    core._cs_close();
    core._cs_close();
}, 30_000);
