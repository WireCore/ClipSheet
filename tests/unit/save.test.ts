import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Settings } from '../../src/core/settings';
import { frameRequest } from '../../src/core/times';
import type { Frame, FrameRequest, VideoInfo } from '../../src/engine/types';
import type { Video } from '../../src/store/videos';
import { Folder } from './folder';

const info = { duration: 100, width: 1920, height: 1080 } as VideoInfo;
/** The first frame is replaced by one 2 s later. `null`: nothing is answered. */
let shift: number | null;
const engine = {
    probe: async () => info,
    async *frames(_: File, request: FrameRequest): AsyncGenerator<Frame> {
        if (shift === null) await new Promise(() => {});
        for (const [index, time] of request.times.entries())
            yield {
                index,
                time: index || request.fixed[0] ? time : time + shift!,
                bitmap: { close() {} } as ImageBitmap,
            };
    },
    onModule() {},
};
const exportSheet = vi.fn();
vi.mock('../../src/engine/client', () => ({ createEngine: () => engine }));
vi.mock('../../src/draw/thumbnail', () => ({ THUMBNAIL: { width: 1, height: 1 }, thumbnail: () => 'x' }));
vi.mock('../../src/draw/export', () => ({ exportSheet: (...args: unknown[]) => exportSheet(...args) }));

/** Finishes the picture that is being read */
let imported: () => void;
vi.mock('../../src/files/image', async (original) => ({
    ...(await original<object>()),
    importImage: (blob: Blob) => new Promise((resolve) => (imported = () => resolve(blob))),
}));

type Store = typeof import('../../src/store/videos');
let videos: ReturnType<Store['useVideos']>;
let saving: ReturnType<(typeof import('../../src/store/save'))['useSave']>;
let change: ReturnType<(typeof import('../../src/store/settings'))['useSettings']>['change'];

beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', { createElement: () => ({ click() {} }) });
    shift = 2;
    exportSheet.mockReset().mockResolvedValue(new Blob(['x']));
    videos = (await import('../../src/store/videos')).useVideos();
    saving = (await import('../../src/store/save')).useSave();
    change = (await import('../../src/store/settings')).useSettings().change;
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const open = async () => {
    videos.add([{ file: new File(['x'], 'a.mp4'), path: [], folder: null }]);
    await vi.advanceTimersByTimeAsync(0);
};
async function saved() {
    const done = saving.save();
    await vi.advanceTimersByTimeAsync(1000);
    await done;
    const [, video, s] = exportSheet.mock.lastCall as [unknown, Video, Settings];
    return { ...frameRequest(info, s, video.overrides, 1), overrides: video.overrides };
}

test('a finished preview decides the frames', async () => {
    await open();
    const { times, fixed } = await saved();
    expect(times).toEqual(videos.times.value);
    expect(times[0]).toBe(4.5);
    expect(fixed).toEqual(Array(20).fill(true));
    // The frames of the user's own stay what they are
    expect(videos.current.value!.overrides).toEqual({});
});

test('times of older settings are never used', async () => {
    await open();
    videos.move(3, 1);
    change({ skipStart: 20 });
    // During the delay, in which nothing is read
    const delayed = await saved();
    expect(delayed.overrides).toEqual({ 3: 18.5 });
    expect(delayed.times[0]).toBe(22);

    shift = null;
    change({ skipStart: 40 });
    await vi.advanceTimersByTimeAsync(500);
    expect(videos.reading.value).toBe(true);
    const reading = await saved();
    expect(reading.overrides).toEqual({ 3: 18.5 });
    expect(reading.times[0]).toBe(41.5);
});

test('an empty list ends the save', async () => {
    await open();
    let signal!: AbortSignal;
    exportSheet.mockImplementation((...args: unknown[]) => {
        signal = args.at(-1) as AbortSignal;
        return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    });
    const done = saving.save();
    await vi.advanceTimersByTimeAsync(0);
    expect(saving.state.value).toMatchObject({ kind: 'running' });
    videos.remove([videos.current.value!.id]);
    await vi.advanceTimersByTimeAsync(0);
    expect(signal.aborted).toBe(true);
    await done;
    expect(saving.state.value).toEqual({ kind: 'cancelled', written: 0 });
});

type Single = (index: number, blob: Blob) => Promise<void>;

test('writes every single frame before the next one, and the sheet last', async () => {
    const names: string[] = [];
    vi.stubGlobal('document', {
        createElement: () => ({
            click: () => {},
            set download(name: string) {
                names.push(name);
            },
        }),
    });
    await open();
    exportSheet.mockImplementation(async (...args: unknown[]) => {
        const single = args[6] as Single;
        for (const index of [1, 0]) {
            await single(index, new Blob(['x']));
            expect(names.at(-1)).toBe(`a_4x5_0${index + 1}.jpg`);
        }
        return new Blob(['x']);
    });
    await saved();
    expect(names).toEqual(['a_4x5_02.jpg', 'a_4x5_01.jpg', 'a_4x5.jpg']);
    expect(saving.state.value).toMatchObject({ kind: 'saved', name: 'a_4x5.jpg', count: 3 });
});

test('counts what was written before it was cancelled', async () => {
    await open();
    exportSheet.mockImplementation(async (...args: unknown[]) => {
        for (const index of Array(20).keys()) await (args[6] as Single)(index, new Blob(['x']));
        return new Blob(['x']);
    });
    const done = saving.save();
    await vi.advanceTimersByTimeAsync(200);
    // While the second one is written, which ends
    saving.cancel();
    await vi.advanceTimersByTimeAsync(1000);
    await done;
    expect(saving.state.value).toEqual({ kind: 'cancelled', written: 2 });
});

test('an export has its own copies of the pictures that are switched on, and closes them', async () => {
    const closed: number[] = [];
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => ({
        size: blob.size,
        close: () => closed.push(blob.size),
    }));
    const { usePictures } = await import('../../src/store/pictures');
    const store = usePictures();
    const put = async (key: 'image' | 'logo', size: number) => {
        const blob = new Blob(['x'.repeat(size)]);
        store.pictures[key] = { name: '', blob, bitmap: await createImageBitmap(blob) };
    };
    await put('image', 1);
    await put('logo', 2);
    await open();
    change({ logo: true });
    exportSheet.mockImplementationOnce(async (...args: unknown[]) => {
        expect(args[3]).toMatchObject({ image: null, logo: { size: 2 } });
        store.remove('logo');
        // The one of the preview, and not the one that is being drawn
        expect(closed).toEqual([2]);
        return new Blob(['x']);
    });
    await saved();
    expect(saving.state.value?.kind).toBe('saved');
    expect(closed).toEqual([2, 2]);
    exportSheet.mockRejectedValueOnce(new Error());
    await put('logo', 3);
    await saved();
    expect(closed).toEqual([2, 2, 3]);
});

test('waits for a picture that is still being read, and saves what was set at the click', async () => {
    vi.stubGlobal('createImageBitmap', async ({ size }: Blob) => ({ size, close() {} }));
    const store = (await import('../../src/store/pictures')).usePictures();
    const { apply } = (await import('../../src/store/settings')).useSettings();
    await open();
    videos.add([{ file: new File(['xx'], 'b.mp4'), path: [], folder: null }]);
    await vi.advanceTimersByTimeAsync(0);
    const first = videos.current.value!;
    change({ logo: true });
    store.use('logo', new Blob(['xxx']));
    await vi.advanceTimersByTimeAsync(0);
    const finish = imported;
    const times = { ...videos.times.value };
    const done = saving.save();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(exportSheet).not.toHaveBeenCalled();
    expect(saving.state.value).toMatchObject({ kind: 'running', done: 0, count: 20 });

    // Another template with another logo, a size that cannot be saved, another video, and the first one is removed
    apply('dense');
    store.use('logo', new Blob(['xxxx']));
    change({ logo: true, cols: 6, format: 'png', fixedSize: true, fixedWidth: 16384, fixedHeight: 16384 });
    videos.current.value = videos.list.value[1]!;
    videos.remove([first.id]);
    imported();
    finish();
    await vi.advanceTimersByTimeAsync(1000);
    await done;
    const [, video, s, assets] = exportSheet.mock.lastCall as [unknown, Video, Settings, unknown];
    expect(video.file.name).toBe('a.mp4');
    expect(video.overrides).toEqual(times);
    expect(s).toMatchObject({ cols: 4, format: 'jpg', fixedSize: false, logo: true });
    expect(assets).toMatchObject({ logo: { size: 3 } });
    expect(saving.state.value).toMatchObject({ kind: 'saved', name: 'a_4x5.jpg' });
});

test('fails if a picture turns out to be unreadable while it waits for it', async () => {
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error()));
    const store = (await import('../../src/store/pictures')).usePictures();
    await open();
    change({ logo: true });
    store.use('logo', new Blob(['xxx']));
    const done = saving.save();
    await vi.advanceTimersByTimeAsync(0);
    imported();
    await vi.advanceTimersByTimeAsync(1000);
    await done;
    expect(saving.state.value).toMatchObject({ kind: 'failed', error: 'image.lost.logo', written: 0 });
    expect(exportSheet).not.toHaveBeenCalled();
});

test('can be cancelled while a picture is being read', async () => {
    const store = (await import('../../src/store/pictures')).usePictures();
    await open();
    change({ logo: true });
    store.use('logo', new Blob(['xxx']));
    const done = saving.save();
    await vi.advanceTimersByTimeAsync(0);
    saving.cancel();
    await done;
    expect(saving.state.value).toEqual({ kind: 'cancelled', written: 0 });
    expect(exportSheet).not.toHaveBeenCalled();
});

test('downloads unless a folder is asked for, also when one was chosen before', async () => {
    const folder = new Folder();
    const picker = vi.fn(async () => folder);
    vi.stubGlobal('window', { showDirectoryPicker: picker });
    await open();
    await saved();
    expect(saving.state.value).toMatchObject({ kind: 'saved', download: true });
    expect(picker).not.toHaveBeenCalled();
    change({ target: 'folder' });
    await saved();
    expect(saving.state.value).toMatchObject({ kind: 'saved', download: false });
    change({ target: 'download' });
    await saved();
    expect(saving.state.value).toMatchObject({ kind: 'saved', download: true });
    expect(Object.keys(folder.files())).toHaveLength(1);
});

test.each(['readonly', 'locked'])('says that it may not write: %s', async (reason) => {
    const folder = new Folder();
    folder.put('a_4x5.jpg', 'old');
    if (reason === 'locked') folder.locked = ['a_4x5.jpg'];
    else folder.readonly = true;
    vi.stubGlobal('window', { showDirectoryPicker: async () => folder });
    await open();
    change({ existing: 'overwrite', target: 'folder' });
    await saved();
    // Its text names both reasons
    expect(saving.state.value).toMatchObject({ kind: 'failed', error: 'save.error.denied', written: 0 });
    expect(folder.files()).toEqual({ 'a_4x5.jpg': 'old' });
});
