import { beforeEach, expect, test, vi } from 'vitest';
import { nextTick } from 'vue';
import { DEFAULTS, type Settings } from '../../src/core/settings';
import type { Picked } from '../../src/files/intake';
import type { Frame, FrameRequest, VideoInfo } from '../../src/engine/types';

vi.mock('../../src/draw/thumbnail', () => ({
    THUMBNAIL: { width: 112, height: 64 },
    thumbnail: () => 'data:thumb',
}));
vi.mock('../../src/engine/client', () => ({ createEngine: () => engine }));

interface Call {
    type: 'probe' | 'frames';
    name: string;
    request?: FrameRequest;
    signal: AbortSignal;
    answer(value: unknown): void;
    fail(error: Error): void;
}
let calls: Call[] = [];
let bitmaps: { close: ReturnType<typeof vi.fn> }[] = [];

function ask(type: Call['type'], file: File, signal: AbortSignal, request?: FrameRequest) {
    return new Promise<unknown>((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason));
        calls.push({ type, name: file.name, request, signal, answer: resolve, fail: reject });
    });
}
/** The tests answer in the place of the worker; a request for frames is answered with the times that were used */
const engine = {
    probe: (file: File, signal: AbortSignal) => ask('probe', file, signal),
    async *frames(file: File, request: FrameRequest, signal: AbortSignal): AsyncGenerator<Frame> {
        const times = ((await ask('frames', file, signal, request)) as number[] | undefined) ?? request.times;
        for (const [index, time] of times.entries()) {
            const bitmap = { close: vi.fn() };
            bitmaps.push(bitmap);
            yield { index, time, bitmap: bitmap as unknown as ImageBitmap };
        }
    },
    onModule: (callback: typeof module) => void (module = callback),
};
let module: (state: 'loading' | 'ready') => void;

const info = { duration: 100, width: 1920, height: 1080 } as VideoInfo;
const pick = (name: string, extra: Partial<Picked> = {}): Picked => ({
    file: new File(['x'], name, { lastModified: 1 }),
    path: [],
    folder: null,
    ...extra,
});
const settle = () => vi.advanceTimersByTimeAsync(0);
const last = () => calls.at(-1)!;
const log = () => calls.map((c) => `${c.type} ${c.name}`);

type Videos = ReturnType<(typeof import('../../src/store/videos'))['useVideos']>;
let videos: Videos;
let holdEngine: (typeof import('../../src/store/videos'))['holdEngine'];
let ReadError: (typeof import('../../src/engine/types'))['ReadError'];
let change: ReturnType<(typeof import('../../src/store/settings'))['useSettings']>['change'];

beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    calls = [];
    bitmaps = [];
    ({ ReadError } = await import('../../src/engine/types'));
    const store = await import('../../src/store/videos');
    videos = store.useVideos();
    holdEngine = store.holdEngine;
    change = (await import('../../src/store/settings')).useSettings().change;
});

/** Adds a video and answers everything that is asked for it */
async function open(name = 'a.mp4') {
    videos.add([pick(name)]);
    last().answer(info);
    await settle();
    last().answer(undefined);
    await settle();
}

test('adds each file once and sorts all of them', () => {
    videos.add([pick('b10.mp4'), pick('b2.mp4'), pick('b2.mp4')]);
    videos.add([pick('a.mp4'), pick('b2.mp4')]);
    expect(videos.list.value.map((v) => v.file.name)).toEqual(['a.mp4', 'b2.mp4', 'b10.mp4']);
    expect(new Set(videos.list.value.map((v) => v.id)).size).toBe(3);
    // The first one of the first time stays the chosen one
    expect(videos.current.value!.file.name).toBe('b2.mp4');
});

test('a known video gets the folder it is opened from later', () => {
    const folder = {} as FileSystemDirectoryHandle;
    videos.add([pick('a.mp4')]);
    videos.add([pick('a.mp4', { folder })]);
    expect(videos.list.value).toHaveLength(1);
    expect(videos.list.value[0]!.folder).toEqual(folder);
});

test('reads the chosen video first, then probes the others', async () => {
    videos.add([pick('a.mp4'), pick('b.mp4'), pick('c.mp4')]);
    expect(log()).toEqual(['probe a.mp4']);
    last().answer(info);
    await settle();
    expect(log().slice(1)).toEqual(['frames a.mp4']);
    expect(last().request).toMatchObject({ width: 480, height: 270, avoidBlank: true, reach: 2.5 });
    expect(last().request!.times).toHaveLength(20);
    expect(videos.reading.value).toBe(true);
    last().answer(undefined);
    await settle();
    expect(videos.reading.value).toBe(false);
    expect(log().slice(2)).toEqual(['probe b.mp4']);

    // Another choice does not wait for the queue
    const waiting = last();
    videos.current.value = videos.list.value[2]!;
    expect(waiting.signal.aborted).toBe(true);
    expect(last().name).toBe('c.mp4');
    last().answer(info);
    await settle();
    expect(log().at(-1)).toBe('frames c.mp4');
    last().answer(undefined);
    await settle();
    expect(log().at(-1)).toBe('probe b.mp4');
    last().answer(info);
    await settle();
    // Only the picture for the list is left
    expect(last()).toMatchObject({ type: 'frames', name: 'b.mp4', request: { times: [10] } });
    last().answer(undefined);
    await settle();
    expect(videos.list.value.map((v) => v.thumb)).toEqual(['data:thumb', 'data:thumb', 'data:thumb']);
    expect(calls).toHaveLength(7);
});

test('frames never appear with another video and are closed', async () => {
    await open();
    expect(videos.frames.value).toHaveLength(20);
    videos.add([pick('b.mp4')]);
    videos.current.value = videos.list.value[1]!;
    expect(videos.frames.value).toEqual([]);
    expect(bitmaps.every((b) => b.close.mock.calls.length === 1)).toBe(true);
    videos.remove(videos.list.value.map((v) => v.id));
    expect(videos.current.value).toBeNull();
});

test('a frame that still arrives after the abort is closed and not shown', async () => {
    videos.add([pick('a.mp4'), pick('b.mp4')]);
    let deliver!: () => void;
    const late = { close: vi.fn() };
    vi.spyOn(engine, 'frames').mockImplementationOnce(async function* () {
        await new Promise<void>((resolve) => (deliver = resolve));
        yield { index: 0, time: 1, bitmap: late as unknown as ImageBitmap };
    });
    last().answer(info);
    await settle();
    videos.current.value = videos.list.value[1]!;
    deliver();
    await settle();
    expect(late.close).toHaveBeenCalledOnce();
    expect(videos.frames.value).toEqual([]);
    expect(videos.list.value[0]!.thumb).toBeNull();
});

test('says when the add-on is loaded for the chosen video, until the request ends', async () => {
    videos.add([pick('a.mp4'), pick('b.mp4')]);
    last().answer(info);
    await settle();
    // The browser fails to decode, FFmpeg takes over
    module('loading');
    expect(videos.moduleLoading.value).toBe(true);
    last().fail(new ReadError('module'));
    await settle();
    expect(videos.moduleLoading.value).toBe(false);

    videos.retry(videos.current.value!);
    module('loading');
    expect(videos.moduleLoading.value).toBe(true);
    videos.current.value = videos.list.value[1]!;
    await settle();
    expect(videos.moduleLoading.value).toBe(false);

    last().answer(info);
    await settle();
    last().answer(undefined);
    await settle();
    // Another video in the background is no reason to explain anything
    videos.add([pick('c.mp4')]);
    expect(last().name).not.toBe('b.mp4');
    module('loading');
    expect(videos.moduleLoading.value).toBe(false);
});

test('says it on while the add-on is still loaded after a change of the settings', async () => {
    await open();
    change({ cols: 5 });
    await vi.advanceTimersByTimeAsync(200);
    module('loading');
    change({ cols: 6 });
    await vi.advanceTimersByTimeAsync(100);
    expect(videos.moduleLoading.value).toBe(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(videos.moduleLoading.value).toBe(true);
    last().answer(undefined);
    await settle();
    expect(videos.moduleLoading.value).toBe(false);
});

test('new times are read after 200 ms, and only the frames that changed', async () => {
    await open();
    change({ gap: 10 });
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toHaveLength(2);

    videos.move(2, 10);
    expect(videos.times.value[2]).toBe(22.5);
    await nextTick();
    videos.move(2, 1);
    await vi.advanceTimersByTimeAsync(199);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(last().request).toMatchObject({ times: [23.5], fixed: [true] });
    const old = bitmaps[2]!;
    expect(old.close).not.toHaveBeenCalled();
    last().answer(undefined);
    await settle();
    expect(old.close).toHaveBeenCalledOnce();
    expect(bitmaps.filter((b) => b.close.mock.calls.length)).toEqual([old]);

    change({ skipStart: 10 });
    await vi.advanceTimersByTimeAsync(200);
    expect(last().request!.times).toHaveLength(19);
    const outdated = last();
    change({ skipStart: 20 });
    await nextTick();
    expect(outdated.signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(last().request!.times[0]).toBe(22);
});

test('times are the ones really used', async () => {
    videos.add([pick('a.mp4')]);
    last().answer(info);
    await settle();
    expect(videos.times.value[0]).toBe(2.5);
    last().answer([4.5, ...last().request!.times.slice(1)]);
    await settle();
    expect(videos.times.value[0]).toBe(4.5);
    videos.move(0, 1);
    expect(videos.times.value[0]).toBe(5.5);
    videos.move(0, -10);
    expect(videos.times.value[0]).toBe(0);
    videos.reset(0);
    expect(videos.current.value!.overrides).toEqual({});
});

test('swapped frames belong to one video and one number of frames', async () => {
    await open();
    videos.add([pick('b.mp4')]);
    videos.move(3, 1);
    const [a, b] = videos.list.value;
    expect(a!.overrides).toEqual({ 3: 18.5 });
    expect(b!.overrides).toEqual({});
    change({ padding: 0, skipStart: 5 });
    expect(a!.overrides).toEqual({ 3: 18.5 });
    change({ cols: 5 });
    expect(a!.overrides).toEqual({});
    change({ cols: 4 });
    expect(a!.overrides).toEqual({ 3: 18.5 });
});

test('an unreadable video does not stop the others', async () => {
    videos.add([pick('a.mp4'), pick('b.mp4')]);
    last().fail(new ReadError('damaged'));
    await settle();
    expect(videos.current.value!.error).toBe('damaged');
    expect(videos.reading.value).toBe(false);
    expect(last().name).toBe('b.mp4');
    last().answer(info);
    await settle();
    // The picture for the list is no reason to call a video unreadable
    last().fail(new ReadError('timeout'));
    await settle();
    expect(videos.list.value[1]).toMatchObject({ error: null, thumb: '' });

    videos.retry(videos.current.value!);
    expect(videos.current.value!.error).toBeNull();
    expect(last()).toMatchObject({ type: 'probe', name: 'a.mp4' });
});

test('an error while reading frames drops them; adding the file again reads it anew', async () => {
    await open();
    change({ rows: 6 });
    await vi.advanceTimersByTimeAsync(200);
    last().fail(new ReadError('gone'));
    await settle();
    expect(videos.current.value!.error).toBe('gone');
    expect(videos.frames.value).toEqual([]);
    const again = pick('a.mp4');
    videos.add([again]);
    expect(videos.list.value).toHaveLength(1);
    expect(videos.list.value[0]!.file).toBe(again.file);
    expect(last()).toMatchObject({ type: 'probe', name: 'a.mp4' });
});

test('adding the unreadable chosen video again does not wait for the others', async () => {
    videos.add([pick('a.mp4'), pick('b.mp4')]);
    last().fail(new ReadError('damaged'));
    await settle();
    const running = last();
    expect(running.name).toBe('b.mp4');
    videos.add([pick('a.mp4')]);
    expect(running.signal.aborted).toBe(true);
    expect(last()).toMatchObject({ type: 'probe', name: 'a.mp4' });
});

test('the search ends with the list', () => {
    videos.add([pick('a.mp4'), pick('b.mp4')]);
    videos.query.value = 'a';
    videos.remove([videos.list.value[1]!.id]);
    expect(videos.query.value).toBe('a');
    videos.remove([videos.list.value[0]!.id]);
    expect(videos.query.value).toBe('');
});

test('removing keeps a choice and stops what is no longer needed', async () => {
    await open();
    videos.add([pick('b.mp4'), pick('c.mp4')]);
    const [a, b, c] = videos.list.value.map((v) => v.id) as [number, number, number];
    const running = last();
    expect(running.name).toBe('b.mp4');
    videos.selected.value = new Set([b, c]);
    videos.remove([b]);
    expect(running.signal.aborted).toBe(true);
    expect([...videos.selected.value]).toEqual([c]);
    expect(videos.current.value!.id).toBe(a);
    videos.remove([a]);
    expect(videos.current.value!.id).toBe(c);
});

test('says when a choice contains no videos, but not when it is cancelled', async () => {
    await videos.take(Promise.reject(new DOMException('', 'AbortError')));
    expect(videos.nothingFound.value).toBe(false);
    await videos.take(Promise.resolve([]));
    expect(videos.nothingFound.value).toBe(true);
    await videos.take(Promise.resolve([pick('a.mp4')]));
    expect(videos.nothingFound.value).toBe(false);
    expect(videos.list.value).toHaveLength(1);
});

test('saving stops the work in the background, which goes on afterwards', async () => {
    videos.add([pick('a.mp4'), pick('b.mp4')]);
    last().answer(info);
    await settle();
    const running = last();
    let finish!: (value: string) => void;
    const job = holdEngine(() => new Promise<string>((resolve) => (finish = resolve)));
    expect(running.signal.aborted).toBe(true);
    // Nothing starts it before the end: no change, no other choice, no new video
    change({ skipStart: 5 });
    videos.current.value = videos.list.value[1]!;
    videos.add([pick('c.mp4')]);
    videos.retry(videos.current.value!);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(2);
    finish('done');
    expect(await job).toBe('done');
    await settle();
    expect(log().slice(2)).toEqual(['probe b.mp4']);

    await expect(holdEngine(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
    await settle();
    expect(log().slice(3)).toEqual(['probe b.mp4']);
});

test('gives the times of the preview only while they belong to the video and the settings', async () => {
    const usedTimes = async () => (await import('../../src/store/videos')).usedTimes();
    videos.add([pick('a.mp4'), pick('b.mp4')]);
    expect(await usedTimes()).toBeNull();
    last().answer(info);
    await settle();
    // Being read
    expect(await usedTimes()).toBeNull();
    const used = [4.5, ...last().request!.times.slice(1)];
    last().answer(used);
    await settle();
    expect(await usedTimes()).toEqual({ ...used });

    // The delay before anything is read again
    for (const patch of [{ skipStart: 10 }, { avoidBlank: false }, { rows: 4 }, { rows: 6 }]) {
        const before = Object.fromEntries(Object.keys(patch).map((key) => [key, DEFAULTS[key as keyof Settings]]));
        change(patch);
        expect(await usedTimes()).toBeNull();
        change(before);
        expect(await usedTimes()).toEqual({ ...used });
    }
    videos.move(2, 1);
    expect(await usedTimes()).toBeNull();
    videos.reset(2);
    // No other frames, only another look
    change({ gap: 12 });
    expect(await usedTimes()).toEqual({ ...used });

    videos.current.value = videos.list.value[1]!;
    expect(await usedTimes()).toBeNull();
});

test('a frame is read again when only the search for a replacement changes', async () => {
    change({ cols: 1, rows: 1 });
    await open();
    expect(last().request).toMatchObject({ times: [50] });
    const before = last().request!.reach;
    // The same at both ends, so the time stays
    change({ skipStart: 20, skipEnd: 20 });
    const { usedTimes } = await import('../../src/store/videos');
    expect(usedTimes()).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(last().request).toMatchObject({ times: [50] });
    expect(last().request!.reach).toBeLessThan(before);
});
