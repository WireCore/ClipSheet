import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Settings } from '../../src/core/settings';
import type { Frame, FrameRequest, VideoInfo } from '../../src/engine/types';
import type { Video } from '../../src/store/videos';

const info = { duration: 100, width: 1920, height: 1080 } as VideoInfo;
/** Nothing is read any more */
let stuck: boolean;
const engine = {
    probe: vi.fn(async () => info),
    async *frames(_: File, request: FrameRequest): AsyncGenerator<Frame> {
        if (stuck) await new Promise(() => {});
        for (const [index, time] of request.times.entries())
            yield { index, time, bitmap: { close() {} } as ImageBitmap };
    },
    onModule() {},
};
class Canvas {
    width: number;
    height: number;
    constructor(width: number, height: number) {
        [this.width, this.height] = [width, height];
    }
    getContext() {
        return { drawImage() {} };
    }
}
interface Encoding {
    format: string;
    quality: number;
    finish(size: number): void;
    fail(): void;
}
/** What is being encoded: the whole image, and the part that is shown */
let whole: Encoding[];
let part: Encoding[];
const encoding = (list: Encoding[], format: string, quality: number) =>
    new Promise<Blob>((resolve, reject) =>
        list.push({
            format,
            quality,
            finish: (size) => resolve(new Blob(['x'.repeat(size)])),
            fail: () => reject(new Error()),
        })
    );
const drawSheet = vi.fn();
const exportSheet = vi.fn();
vi.mock('../../src/engine/client', () => ({ createEngine: () => engine }));
vi.mock('../../src/draw/thumbnail', () => ({ THUMBNAIL: { width: 1, height: 1 }, thumbnail: () => 'x' }));
vi.mock('../../src/draw/export', () => ({
    drawSheet: (...args: unknown[]) => drawSheet(...args),
    exportSheet: (...args: unknown[]) => exportSheet(...args),
    encodeSheet: (_: unknown, format: string, quality: number) => encoding(whole, format, quality),
}));
vi.mock('../../src/draw/encode', () => ({
    encode: (_: unknown, format: string, quality: number) => encoding(part, format, quality),
}));

let videos: ReturnType<(typeof import('../../src/store/videos'))['useVideos']>;
let comparing: ReturnType<(typeof import('../../src/store/compare'))['useCompare']>;
let saving: ReturnType<(typeof import('../../src/store/save'))['useSave']>;
let store: ReturnType<(typeof import('../../src/store/settings'))['useSettings']>;
let canvas: Canvas;
/** The object URLs that are not revoked yet */
let urls: Set<string>;
let created: number;

const tick = (time = 0) => vi.advanceTimersByTimeAsync(time);

beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', { createElement: () => ({ click() {} }) });
    vi.stubGlobal('OffscreenCanvas', Canvas);
    stuck = false;
    whole = [];
    part = [];
    urls = new Set();
    created = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
        const url = `blob:${++created}`;
        urls.add(url);
        return url;
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => void urls.delete(url));
    canvas = new Canvas(1920, 1400);
    drawSheet.mockReset().mockResolvedValue({ canvas, cells: [{ x: 500, y: 500, w: 470, h: 264 }] });
    exportSheet.mockReset().mockResolvedValue(new Blob(['x']));
    videos = (await import('../../src/store/videos')).useVideos();
    saving = (await import('../../src/store/save')).useSave();
    comparing = (await import('../../src/store/compare')).useCompare();
    store = (await import('../../src/store/settings')).useSettings();
    videos.add([{ file: new File(['x'], 'a.mp4'), path: [], folder: null }]);
    await tick();
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

/** Opens the comparison up to the point where the pictures are there and the sizes are still missing */
async function open() {
    void comparing.open();
    await tick();
    part[0]!.finish(1);
    await tick();
    part[1]!.finish(1);
    await tick();
}
/** Moves the slider and waits until the JPG is encoded again */
async function choose(quality: number) {
    comparing.choose(quality);
    await tick(300);
}
const shown = () => {
    const now = comparing.state.value;
    if (now?.kind !== 'shown') throw new Error(`state is ${now?.kind}`);
    return now;
};

test('shows the pictures first and then the real sizes, one encoding of the whole image at a time', async () => {
    await open();
    expect(part.map(({ format, quality }) => [format, quality])).toEqual([
        ['png', 100],
        ['jpg', 85],
    ]);
    expect(shown()).toMatchObject({ original: { size: null }, jpg: { quality: 85, size: null } });
    expect(whole.map(({ format }) => format)).toEqual(['jpg']);
    whole[0]!.finish(300);
    await tick();
    expect(whole.map(({ format }) => format)).toEqual(['jpg', 'png']);
    expect(shown()).toMatchObject({ original: { size: null }, jpg: { size: 300 } });
    whole[1]!.finish(900);
    await tick();
    expect(shown().original.size).toBe(900);
});

test('draws the frames of the preview, and only once', async () => {
    await open();
    const [, video, s] = drawSheet.mock.lastCall as [unknown, Video, Settings];
    expect(video.overrides).toEqual({ ...videos.times.value });
    expect(s.quality).toBe(85);
    await choose(40);
    part[2]!.finish(1);
    await tick();
    expect(drawSheet).toHaveBeenCalledTimes(1);
});

test('the slider encodes the JPG after a break, and an outdated result never replaces a newer one', async () => {
    await open();
    await choose(45);
    part[2]!.finish(1);
    await tick();
    comparing.choose(60);
    await tick(299);
    comparing.choose(50);
    await tick(299);
    expect(part).toHaveLength(3);
    await tick(1);
    expect(part[3]).toMatchObject({ format: 'jpg', quality: 50 });
    await choose(40);
    part[4]!.finish(1);
    await tick();
    expect(shown().jpg.quality).toBe(40);
    part[3]!.finish(1);
    await tick();
    expect(shown().jpg.quality).toBe(40);
    // The original and the JPG that is shown
    expect(urls).toEqual(new Set([shown().original.url, shown().jpg.url]));

    // The size for 85 comes too late. The one for 45 is not needed any more.
    whole[0]!.finish(300);
    await tick();
    expect(shown().jpg.size).toBeNull();
    whole[1]!.finish(900);
    await tick();
    expect(whole.map(({ quality }) => quality)).toEqual([85, 100, 40]);
    whole[2]!.finish(100);
    await tick();
    expect(shown().jpg).toMatchObject({ quality: 40, size: 100 });

    // Back to what is shown while something else is being encoded
    await choose(70);
    await choose(40);
    part[5]!.finish(1);
    await tick();
    expect(shown().jpg.quality).toBe(40);
});

test('closing releases everything, whatever is still running', async () => {
    await open();
    comparing.choose(50);
    comparing.close();
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
    expect(urls.size).toBe(0);
    await tick(1000);
    whole[0]!.finish(300);
    await tick();
    expect(whole).toHaveLength(1);
    expect(part).toHaveLength(2);
    expect(comparing.size.value?.measured).toBe(false);

    // While a picture is being encoded
    void comparing.open();
    await tick();
    comparing.close();
    part[2]!.finish(1);
    await tick();
    expect(urls.size).toBe(0);
});

test('closing while it is being drawn ends the drawing, and reading goes on in the background', async () => {
    let signal!: AbortSignal;
    drawSheet.mockImplementationOnce((...args: unknown[]) => {
        signal = args.at(-1) as AbortSignal;
        (args[5] as (done: number) => void)(3);
        return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    });
    void comparing.open();
    await tick();
    expect(comparing.state.value).toEqual({ kind: 'drawing', done: 3, count: 20 });
    videos.add([{ file: new File(['xx'], 'b.mp4'), path: [], folder: null }]);
    await tick();
    expect(engine.probe).not.toHaveBeenCalledWith(videos.list.value[1]!.file, expect.anything());
    comparing.close();
    await tick();
    expect(signal.aborted).toBe(true);
    expect(comparing.state.value?.kind).toBe('drawing');
    expect(videos.list.value[1]!.info).toEqual(info);
    await open();
    expect(shown().jpg.quality).toBe(85);
});

test('saving waits for the last encoding of a closed comparison, and can be cancelled', async () => {
    await open();
    comparing.close();
    const first = saving.save();
    await tick(1000);
    expect(exportSheet).not.toHaveBeenCalled();
    expect(saving.state.value).toMatchObject({ kind: 'running', done: 0, count: 20 });
    saving.cancel();
    await first;
    expect(saving.state.value).toEqual({ kind: 'cancelled', written: 0 });
    const second = saving.save();
    await tick();
    whole[0]!.finish(300);
    await tick(1000);
    await second;
    expect(exportSheet).toHaveBeenCalledTimes(1);
    expect(saving.state.value?.kind).toBe('saved');
});

test('a comparison waits for a save', async () => {
    let finish!: (result: unknown) => void;
    exportSheet.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    void saving.save();
    await tick();
    void comparing.open();
    await tick();
    expect(drawSheet).not.toHaveBeenCalled();
    finish(new Blob(['x']));
    // Until the file is written
    await tick(200);
    expect(drawSheet).toHaveBeenCalledTimes(1);
});

test('a measured size counts until something changes that matters', async () => {
    // 1920 x 1350 pixels, see the formula
    const estimated = { bytes: Math.round(1920 * 1350 * (0.05 + 0.5 * 0.85 ** 4)), measured: false };
    const size = () => ({ ...comparing.size.value!, bytes: Math.round(comparing.size.value!.bytes) });
    const measure = async () => {
        whole = [];
        part = [];
        await open();
        whole[0]!.finish(300);
        await tick();
        comparing.close();
        whole[1]!.finish(1);
        await tick();
        expect(size()).toEqual({ bytes: 300, measured: true });
    };
    expect(size()).toEqual(estimated);
    await measure();
    store.change({ pattern: 'x', existing: 'overwrite', extMode: 'own', keepTree: false });
    expect(size().measured).toBe(true);
    // Every quality has its own size
    store.change({ quality: 40 });
    expect(size().measured).toBe(false);
    store.change({ quality: 85 });
    expect(size().measured).toBe(true);

    store.change({ stamp: false });
    expect(size()).toEqual(estimated);
    await measure();
    videos.move(2, 1);
    expect(size()).toEqual(estimated);
    await tick(1000);
    await measure();
    videos.reset(2);
    expect(size()).toEqual(estimated);
    await tick(1000);
    await measure();
    const { usePictures } = await import('../../src/store/pictures');
    usePictures().pictures.logo = { name: '', blob: new Blob(), bitmap: { close() {} } as ImageBitmap };
    expect(size()).toEqual(estimated);
    await measure();
    // The words in the header
    (await import('../../src/i18n')).lang.value = 'de';
    expect(size()).toEqual(estimated);
    await measure();
    videos.add([{ file: new File(['xx'], 'b.mp4'), path: [], folder: null }]);
    await tick();
    videos.current.value = videos.list.value[1]!;
    await tick();
    expect(size()).toEqual(estimated);
});

test('a size measured with an unfinished preview does not count, because its frames can still change', async () => {
    stuck = true;
    store.change({ skipStart: 20 });
    await tick(1000);
    expect(videos.reading.value).toBe(true);
    await open();
    whole[0]!.finish(300);
    await tick();
    expect(shown().jpg.size).toBe(300);
    expect(comparing.size.value?.measured).toBe(false);
});

test('a known size is not measured again', async () => {
    await open();
    await choose(40);
    part[2]!.finish(1);
    await tick();
    // Back while the size for 85 is still being measured
    await choose(85);
    part[3]!.finish(1);
    await tick();
    whole[0]!.finish(300);
    await tick();
    expect(shown().jpg).toMatchObject({ quality: 85, size: 300 });
    whole[1]!.finish(900);
    await tick();
    expect(whole.map(({ quality }) => quality)).toEqual([85, 100]);
    await choose(40);
    part[4]!.finish(1);
    await tick();
    whole[2]!.finish(100);
    await tick();
    await choose(85);
    part[5]!.finish(1);
    await tick();
    expect(shown().jpg).toMatchObject({ quality: 85, size: 300 });
    expect(whole).toHaveLength(3);
});

test('compares what was set when it was opened', async () => {
    let finish!: (result: unknown) => void;
    exportSheet.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    void saving.save();
    await tick();
    void comparing.open();
    store.change({ cols: 6 });
    finish(new Blob(['x']));
    // Until the file is written
    await tick(200);
    expect(drawSheet.mock.lastCall![2]).toMatchObject({ cols: 4 });
    expect(comparing.state.value).toMatchObject({ count: 20 });
    part[0]!.finish(1);
    await tick();
    part[1]!.finish(1);
    await tick();
    whole[0]!.finish(300);
    await tick();
    // It is not the size for the settings of now
    expect(shown().jpg.size).toBe(300);
    expect(comparing.size.value?.measured).toBe(false);
});

test('a save that waits for a closed comparison keeps what was set at the click', async () => {
    await open();
    comparing.close();
    const times = { ...videos.times.value };
    const done = saving.save();
    await tick();
    videos.add([{ file: new File(['xx'], 'b.mp4'), path: [], folder: null }]);
    store.change({ cols: 6, format: 'png' });
    videos.current.value = videos.list.value[1]!;
    await tick(1000);
    whole[0]!.finish(300);
    await tick(1000);
    await done;
    const [, video, s] = exportSheet.mock.lastCall as [unknown, Video, Settings];
    expect(video.file.name).toBe('a.mp4');
    expect(video.overrides).toEqual(times);
    expect(s).toMatchObject({ cols: 4, format: 'jpg' });
    expect(saving.state.value).toMatchObject({ kind: 'saved', name: 'a_4x5.jpg' });
});

test('says what went wrong and releases the canvas', async () => {
    const { ReadError } = await import('../../src/engine/types');
    drawSheet.mockRejectedValueOnce(new ReadError('gone'));
    void comparing.open();
    await tick();
    expect(comparing.state.value).toEqual({ kind: 'failed', error: 'error.gone', video: 'a.mp4' });

    await open();
    whole[0]!.fail();
    await tick();
    expect(comparing.state.value).toEqual({ kind: 'failed', error: 'save.error.image', video: 'a.mp4' });
    expect(canvas.width).toBe(0);
    expect(urls.size).toBe(0);
    // Nothing more is encoded
    await choose(50);
    expect(whole).toHaveLength(1);
    expect(part).toHaveLength(2);
});
