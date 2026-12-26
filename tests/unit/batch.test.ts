import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Settings } from '../../src/core/settings';
import { logText } from '../../src/core/log';
import type { Frame, FrameRequest, VideoInfo } from '../../src/engine/types';
import type { Video } from '../../src/store/videos';
import { Folder } from './folder';

const info = { duration: 100, width: 1920, height: 1080 } as VideoInfo;
/** Videos that are open in the engine at this moment, and the most there ever were */
let open: string[];
let most: number;
/** What the engine did, in this order */
let log: string[];
/** Runs before a frame is given back; for videos of the run only */
let onRead: (name: string, index: number) => unknown;
const engine = {
    probe: vi.fn(async ({ name }: File) => {
        if (name.startsWith('broken')) throw new ReadError('damaged');
        return info;
    }),
    async *frames({ name }: File, request: FrameRequest, signal?: AbortSignal): AsyncGenerator<Frame> {
        most = Math.max(most, open.push(name));
        try {
            for (const [index, time] of request.times.entries()) {
                await onRead(name, index);
                signal?.throwIfAborted();
                yield { index, time, bitmap: { close() {} } as ImageBitmap };
            }
        } finally {
            open.splice(open.indexOf(name), 1);
        }
    },
    onModule() {},
};
const encode = vi.fn<(name: string) => Promise<Blob>>();
/** Works like the real one, without drawing */
const exportSheet = vi.fn(
    async (
        source: typeof engine,
        v: Video,
        s: Settings,
        _assets: unknown,
        _locale: string,
        onFrame: (done: number) => unknown,
        onSingle: (index: number, blob: Blob) => Promise<unknown>,
        signal: AbortSignal
    ) => {
        let done = 0;
        const times = Array(s.cols * s.rows).fill(1);
        for await (const { index } of source.frames(v.file, { times } as FrameRequest, signal)) {
            if (s.singles) await onSingle(index, new Blob([`${v.file.name} ${index}`]));
            await onFrame(++done);
        }
        log.push(v.file.name);
        return encode(v.file.name);
    }
);
vi.mock('../../src/engine/client', () => ({ createEngine: () => engine }));
vi.mock('../../src/draw/thumbnail', () => ({ THUMBNAIL: { width: 1, height: 1 }, thumbnail: () => 'x' }));
vi.mock('../../src/draw/export', () => ({
    exportSheet: (...args: Parameters<typeof exportSheet>) => exportSheet(...args),
}));

// The modules are fresh for every test, and so are their classes
let ReadError: (typeof import('../../src/engine/types'))['ReadError'];
let SizeError: (typeof import('../../src/core/layout'))['SizeError'];
let videos: ReturnType<(typeof import('../../src/store/videos'))['useVideos']>;
let batch: ReturnType<(typeof import('../../src/store/batch'))['useBatch']>;
let saving: ReturnType<(typeof import('../../src/store/save'))['useSave']>;
let store: ReturnType<(typeof import('../../src/store/settings'))['useSettings']>;
let folder: Folder;
const picker = vi.fn();
const handle = (one: Folder) => one as unknown as FileSystemDirectoryHandle;

const tick = (time = 0) => vi.advanceTimersByTimeAsync(time);

beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    folder = new Folder('Geheim');
    picker.mockReset().mockImplementation(async () => handle(folder));
    vi.stubGlobal('window', { showDirectoryPicker: picker });
    [open, most, log] = [[], 0, []];
    onRead = () => {};
    exportSheet.mockClear();
    encode.mockReset().mockImplementation(async (name) => new Blob([name]));
    engine.probe.mockClear();
    ({ ReadError } = await import('../../src/engine/types'));
    ({ SizeError } = await import('../../src/core/layout'));
    videos = (await import('../../src/store/videos')).useVideos();
    saving = (await import('../../src/store/save')).useSave();
    batch = (await import('../../src/store/batch')).useBatch();
    store = (await import('../../src/store/settings')).useSettings();
    store.settings.target = 'folder';
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const names = (count: number) => Array.from({ length: count }, (_, i) => `${String(i + 1).padStart(2, '0')}.mp4`);
/** Adds videos, by name or as path/name, and waits until all are known */
async function add(...paths: string[]) {
    videos.add(
        paths.map((path) => {
            const parts = path.split('/');
            return { file: new File([path], parts.at(-1)!), path: parts.slice(0, -1), folder: null };
        })
    );
    await tick();
}
async function run() {
    const done = batch.start(videos.list.value);
    await tick(10_000);
    await done;
}
const states = () => batch.jobs.value.map(({ state }) => state);
const count = (state: string) => states().filter((one) => one === state).length;

test('saves all but the damaged one, strictly one after another', async () => {
    await add(...names(19), 'broken.mp4');
    most = 0;
    await run();
    expect(batch.status.value).toBe('done');
    expect([count('saved'), count('skipped')]).toEqual([19, 1]);
    expect(batch.jobs.value.at(-1)).toMatchObject({ state: 'skipped', error: 'error.damaged', output: null });
    expect(batch.jobs.value[2]).toMatchObject({ output: '03_4x5.jpg', frames: 20 });
    expect(Object.keys(folder.files())).toHaveLength(19);
    expect(most).toBe(1);
    expect(picker).toHaveBeenCalledTimes(1);
});

test('one file that cannot be written does not stop the others', async () => {
    await add(...names(20));
    let writes = 0;
    folder.error = 'InvalidStateError';
    encode.mockImplementation(async (name) => {
        folder.fail = ++writes === 3 ? 'write' : null;
        return new Blob([name]);
    });
    await run();
    expect(batch.jobs.value[2]).toMatchObject({ state: 'failed', error: 'save.error.write' });
    expect(count('saved')).toBe(19);
    expect(folder.files()).not.toHaveProperty('03_4x5.jpg');
});

test('an existing file that is locked only concerns this one', async () => {
    await add(...names(3));
    store.change({ existing: 'overwrite' });
    folder.put('02_4x5.jpg', 'old');
    folder.locked = ['02_4x5.jpg'];
    await run();
    expect(batch.status.value).toBe('done');
    expect(states()).toEqual(['saved', 'failed', 'saved']);
    expect(folder.files()).toEqual({ '01_4x5.jpg': '01.mp4', '02_4x5.jpg': 'old', '03_4x5.jpg': '03.mp4' });
});

test('a folder that refuses everything pauses, also if all images are there already', async () => {
    await add(...names(3));
    store.change({ existing: 'overwrite' });
    for (const name of names(3)) folder.put(name.replace('.mp4', '_4x5.jpg'), 'old');
    folder.readonly = true;
    const done = batch.start(videos.list.value);
    await tick(10_000);
    expect(batch.status.value).toBe('paused');
    expect(batch.problem.value).toBe('save.error.denied');
    expect(states()).toEqual(['running', 'waiting', 'waiting']);
    const other = new Folder('Neu');
    picker.mockResolvedValueOnce(handle(other));
    await batch.changeFolder();
    await tick(10_000);
    await done;
    expect(count('saved')).toBe(3);
    expect(other.files()).toEqual({ '01_4x5.jpg': '01.mp4', '02_4x5.jpg': '02.mp4', '03_4x5.jpg': '03.mp4' });
    expect(Object.values(folder.files())).toEqual(['old', 'old', 'old']);
    // The same image, not drawn again
    expect(log).toEqual(names(3));
});

test('a crash of the engine or an impossible size does not stop the others either', async () => {
    await add(...names(20));
    onRead = (name, index) => {
        if (name === '05.mp4' && index === 7) throw new ReadError('crashed');
    };
    exportSheet.mockImplementationOnce(async () => {
        throw new SizeError('tooLarge');
    });
    await run();
    expect(batch.jobs.value[4]).toMatchObject({ state: 'failed', error: 'error.crashed', frames: 7 });
    expect(batch.jobs.value[0]).toMatchObject({ state: 'failed', error: 'preview.tooLarge' });
    expect(count('saved')).toBe(18);
    expect(open).toEqual([]);
});

test.each([
    ['NotAllowedError', 'save.error.denied'],
    ['QuotaExceededError', 'save.error.full'],
    ['NotFoundError', 'save.error.gone'],
])('%s pauses until there is another folder, and nothing is saved twice', async (error, problem) => {
    await add(...names(5));
    folder.error = error;
    encode.mockImplementation(async (name) => {
        if (name === '03.mp4') {
            folder.fail = 'write';
            folder.gone = error === 'NotFoundError';
        }
        return new Blob([name]);
    });
    void batch.start(videos.list.value);
    await tick(10_000);
    expect(batch.status.value).toBe('paused');
    expect(batch.problem.value).toBe(problem);
    expect(states()).toEqual(['saved', 'saved', 'running', 'waiting', 'waiting']);

    // Closing the dialog changes nothing
    picker.mockRejectedValueOnce(new DOMException('', 'AbortError'));
    await batch.changeFolder();
    await tick(1000);
    expect(batch.status.value).toBe('paused');

    const other = new Folder('Neu');
    picker.mockResolvedValueOnce(handle(other));
    await batch.changeFolder();
    await tick(10_000);
    expect(batch.status.value).toBe('done');
    expect(batch.problem.value).toBeNull();
    expect(count('saved')).toBe(5);
    folder.gone = false;
    expect(Object.keys(folder.files())).toEqual(['01_4x5.jpg', '02_4x5.jpg']);
    expect(Object.keys(other.files())).toEqual(['03_4x5.jpg', '04_4x5.jpg', '05_4x5.jpg']);
    // The finished image was kept
    expect(log).toEqual(names(5));
});

test('goes on in the same folder once it can be written to again', async () => {
    await add(...names(2));
    folder.fail = 'write';
    void batch.start(videos.list.value);
    await tick(1000);
    expect(batch.problem.value).toBe('save.error.full');
    folder.fail = null;
    folder.permission = 'denied';
    batch.resume();
    await tick(1000);
    expect(batch.status.value).toBe('paused');
    folder.permission = 'granted';
    batch.resume();
    await tick(1000);
    expect(batch.status.value).toBe('done');
    expect(Object.keys(folder.files())).toEqual(['01_4x5.jpg', '02_4x5.jpg']);
});

test('without access it starts paused and reads nothing', async () => {
    await add(...names(2));
    folder.permission = 'denied';
    const done = batch.start(videos.list.value);
    await tick(1000);
    expect(batch.status.value).toBe('paused');
    expect(batch.problem.value).toBe('save.error.denied');
    expect(exportSheet).not.toHaveBeenCalled();
    expect(batch.refused.value).toBe(false);
    // Every further refusal can be told apart from the one before
    const before = batch.stops.value;
    for (const times of [1, 2]) {
        batch.resume();
        await tick();
        expect(batch.status.value).toBe('paused');
        expect(batch.refused.value).toBe(true);
        expect(batch.stops.value).toBe(before + times);
    }
    // The dialog did not open, so "choose another folder" would be the wrong advice
    picker.mockRejectedValueOnce(new DOMException('', 'SecurityError'));
    await batch.changeFolder();
    expect(batch.problem.value).toBe('save.error.denied');
    expect(batch.refused.value).toBe(false);
    expect(batch.stops.value).toBe(before + 3);
    batch.cancel();
    await tick();
    await done;
    expect(batch.status.value).toBe('cancelled');
});

test('closing the dialog starts nothing, and it opens before anything else', async () => {
    await add(...names(2));
    picker.mockRejectedValue(new DOMException('', 'AbortError'));
    const done = batch.start(videos.list.value);
    expect(picker).toHaveBeenCalledTimes(1);
    await done;
    expect(batch.status.value).toBe('idle');
    expect(batch.jobs.value).toEqual([]);
    picker.mockImplementation(async () => handle(folder));
    await run();
    expect(count('saved')).toBe(2);
});

test('pausing takes effect after the current frame, and goes on with the same video', async () => {
    await add(...names(2));
    onRead = () => new Promise((resolve) => setTimeout(resolve, 100));
    const done = batch.start(videos.list.value);
    await tick(550);
    expect(batch.jobs.value[0]).toMatchObject({ state: 'running', frames: 5 });
    batch.pause();
    expect(batch.status.value).toBe('paused');
    await tick(60_000);
    expect(batch.jobs.value[0]!.frames).toBe(6);
    expect(open).toEqual(['01.mp4']);
    batch.resume();
    await tick(60_000);
    await done;
    expect(states()).toEqual(['saved', 'saved']);
    expect(exportSheet).toHaveBeenCalledTimes(2);
});

test('cancelling leaves finished files and no half one', async () => {
    await add(...names(5));
    let writes = 0;
    folder.writing = () => {
        if (++writes === 3) batch.cancel();
    };
    await run();
    expect(batch.status.value).toBe('cancelled');
    expect(states()).toEqual(['saved', 'saved', 'waiting', 'waiting', 'waiting']);
    expect(folder.files()).toEqual({ '01_4x5.jpg': '01.mp4', '02_4x5.jpg': '02.mp4' });
    expect(open).toEqual([]);
});

test('cancelling does not wait for the encoding, but the next run does', async () => {
    await add(...names(2));
    let finish!: (blob: Blob) => void;
    encode.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const done = batch.start(videos.list.value);
    await tick(1000);
    batch.cancel();
    await tick();
    await done;
    expect(batch.status.value).toBe('cancelled');
    batch.close();
    const again = batch.start(videos.list.value);
    await tick(1000);
    expect(exportSheet).toHaveBeenCalledTimes(1);
    finish(new Blob(['late']));
    await tick(1000);
    await again;
    expect(states()).toEqual(['saved', 'saved']);
    expect(Object.keys(folder.files())).toEqual(['01_4x5.jpg', '02_4x5.jpg']);
    expect(folder.files()['01_4x5.jpg']).toBe('01.mp4');
});

test('reads videos that are not known yet, and goes on in the background afterwards', async () => {
    // The first one keeps the engine busy
    let first!: () => void;
    engine.probe.mockImplementationOnce(() => new Promise((resolve) => (first = () => resolve(info))));
    videos.add(['a.mp4', 'b.mp4', 'broken.mp4'].map((n) => ({ file: new File([n], n), path: [], folder: null })));
    await tick();
    expect(videos.list.value.map((v) => v.info)).toEqual([null, null, null]);
    const done = batch.start(videos.list.value.slice(1));
    first();
    await tick(1000);
    await done;
    expect(states()).toEqual(['saved', 'skipped']);
    expect(videos.list.value[2]).toMatchObject({ error: 'damaged' });
    expect(batch.jobs.value[0]!.video.info).toEqual(info);
    // The one that was not part of the run
    expect(videos.list.value[0]!.info).toEqual(info);
    await tick(1000);
    expect(videos.list.value[1]!.thumb).toBe('x');
});

test('everything is as it was at the click', async () => {
    await add(...names(3));
    videos.list.value[1]!.overrides = { 3: 7 };
    const { lang } = await import('../../src/i18n');
    lang.value = 'de';
    const done = batch.start(videos.list.value);
    store.change({ cols: 2, format: 'png', singles: true, pattern: 'x' });
    lang.value = 'en';
    videos.list.value[1]!.overrides = {};
    await tick(1000);
    await done;
    expect(Object.keys(folder.files())).toEqual(['01_4x5.jpg', '02_4x5.jpg', '03_4x5.jpg']);
    const calls = exportSheet.mock.calls;
    expect(calls.map((call) => call[4])).toEqual(['de', 'de', 'de']);
    expect(calls[0]![1].overrides).toMatchObject({ 0: 2.5 });
    expect(calls[1]![1].overrides).toEqual({ 3: 7 });
    expect(store.settings).toMatchObject({ cols: 2, target: 'folder' });
    expect(videos.list.value).toHaveLength(3);
});

test('single frames are written during the run and counted by the name of their sheet', async () => {
    store.change({ cols: 1, rows: 2, singles: true, keepTree: false });
    await add('x/a.mp4', 'y/a.mp4');
    await run();
    expect(Object.keys(folder.files())).toEqual([
        'a_1x2_01.jpg',
        'a_1x2_02.jpg',
        'a_1x2.jpg',
        'a_1x2_2_01.jpg',
        'a_1x2_2_02.jpg',
        'a_1x2_2.jpg',
    ]);
    expect(folder.files()).toMatchObject({ 'a_1x2_01.jpg': 'a.mp4 0', 'a_1x2_2_02.jpg': 'a.mp4 1' });
});

test.each(['number', 'overwrite'] as const)('videos with the same name both survive, %s', async (existing) => {
    store.change({ existing });
    await add('x/a.mp4', 'y/a.mp4');
    await run();
    expect(folder.files()).toEqual({ x: { 'a_4x5.jpg': 'a.mp4' }, y: { 'a_4x5.jpg': 'a.mp4' } });
    folder.entries.clear();
    store.change({ keepTree: false });
    await run();
    expect(folder.files()).toEqual({ 'a_4x5.jpg': 'a.mp4', 'a_4x5_2.jpg': 'a.mp4' });
    expect(batch.jobs.value.map(({ output }) => output)).toEqual(['a_4x5.jpg', 'a_4x5_2.jpg']);
});

test('saves beside the videos, whose folders are asked for in the click', async () => {
    const roots = [new Folder('one'), new Folder('two')];
    const asked = roots.map((root) => vi.spyOn(root, 'requestPermission'));
    videos.add(roots.map((root, i) => ({ file: new File(['x'], `${i}.mp4`), path: [], folder: handle(root) })));
    await tick();
    store.change({ target: 'beside' });
    const done = batch.start(videos.list.value);
    for (const ask of asked) expect(ask).toHaveBeenCalledTimes(1);
    await tick(1000);
    await done;
    expect(roots.map((root) => Object.keys(root.files()))).toEqual([['0_4x5.jpg'], ['1_4x5.jpg']]);
    expect(picker).not.toHaveBeenCalled();
});

test('a single save and a run never overlap', async () => {
    await add(...names(2));
    let finish!: (blob: Blob) => void;
    encode.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const one = saving.save();
    await tick(100);
    await batch.start(videos.list.value);
    expect(batch.status.value).toBe('idle');
    finish(new Blob(['x']));
    await tick(100);
    await one;
    onRead = () => new Promise((resolve) => setTimeout(resolve, 10));
    const many = batch.start(videos.list.value);
    await tick(100);
    expect(saving.state.value).toBeNull();
    await saving.save();
    expect(saving.state.value).toBeNull();
    await tick(1000);
    await many;
    expect(count('saved')).toBe(2);
});

test('a picture that cannot be used fails all of them, and nothing hangs', async () => {
    const pictures = (await import('../../src/store/pictures')).usePictures();
    await add(...names(2));
    store.change({ logo: true });
    pictures.pictures.logo = { name: '', blob: new Blob(['x']), bitmap: { close() {} } as ImageBitmap };
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error()));
    await run();
    expect(batch.status.value).toBe('done');
    expect(batch.jobs.value.map(({ error }) => error)).toEqual(['save.error.image', 'save.error.image']);
});

test('a picture that turns out to be unreadable fails all of them, with the reason', async () => {
    const pictures = (await import('../../src/store/pictures')).usePictures();
    await add(...names(2));
    store.change({ image: true });
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error()));
    pictures.use('image', new Blob(['x']));
    await run();
    expect(batch.status.value).toBe('done');
    expect(batch.jobs.value.map(({ error }) => error)).toEqual(['image.lost.image', 'image.lost.image']);
    expect(folder.files()).toEqual({});
    const { t } = await import('../../src/i18n');
    expect(logText(batch.jobs.value, t)).toContain('01.mp4: Failed, The background image is missing');
});

test('downloads have pauses between them', async () => {
    const times: number[] = [];
    const clicked: string[] = [];
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', {
        createElement: () => ({
            click(this: { download: string }) {
                times.push(Date.now());
                clicked.push(this.download);
            },
        }),
    });
    await add('x/a.mp4', 'y/a.mp4', 'z/b.mp4');
    await run();
    expect(clicked).toEqual(['a_4x5.jpg', 'a_4x5_2.jpg', 'b_4x5.jpg']);
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(150);
    expect(times[2]! - times[1]!).toBeGreaterThanOrEqual(150);
});

test('the log has names and reasons, but no folders', async () => {
    const { t } = await import('../../src/i18n');
    await add('Privat/01.mp4', 'Privat/broken.mp4', 'Privat/03.mp4');
    onRead = (name) => {
        if (name === '03.mp4') throw new ReadError('gone');
    };
    await run();
    const text = logText(batch.jobs.value, t, ['head']);
    expect(text).toBe(
        [
            'ClipSheet log',
            'head',
            '',
            '01.mp4: Saved, 01_4x5.jpg',
            '03.mp4: Failed, Not readable, out of reach',
            'broken.mp4: Skipped, the file is damaged',
            '',
        ].join('\n')
    );
    expect(text).not.toMatch(/Privat|Geheim/);
});
