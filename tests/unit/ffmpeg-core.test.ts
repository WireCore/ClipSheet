import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, test } from 'vitest';
import createCore from '../../src/engine/ffmpeg-core/ffmpeg-core.mjs';

// Error codes documented in tools/ffmpeg/shim.c
const DEMUXER_NOT_FOUND = -1296385272;
const DECODER_NOT_FOUND = -1128613112;
const STREAM_NOT_FOUND = -1381258232;
const INVALIDDATA = -1094995529;
const EIO = -29;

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
        let bytes = 0;
        read = (offset, length) => {
            const part = new Uint8Array(Math.min(length, data.length + hole - offset));
            const copy = (from: Uint8Array, start: number) => {
                const skip = Math.max(0, offset - start);
                if (skip < from.length && start - offset < part.length) {
                    part.set(
                        from.subarray(skip, skip + part.length - Math.max(0, start - offset)),
                        Math.max(0, start - offset)
                    );
                }
            };
            copy(data.subarray(0, moov), 0);
            copy(header, moov);
            copy(data.subarray(moov), moov + hole);
            bytes += part.length;
            return part;
        };
        const video = open(data, data.length + hole);
        expect(second(video.frame(7.5, 320, 180), 320, 180)).toBe(7);
        expect(bytes).toBeLessThan(20_000_000);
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
