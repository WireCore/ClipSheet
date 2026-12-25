import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { startEngine } from '../../src/engine/client';
import type { Frame, FrameRequest } from '../../src/engine/types';

/** Stands in for the engine worker; the tests answer in its place */
class FakeWorker {
    posted: { type: string }[] = [];
    terminated = false;
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onerror: ((event: { preventDefault(): void; message: string }) => void) | null = null;
    postMessage(message: { type: string }) {
        this.posted.push(message);
    }
    terminate() {
        this.terminated = true;
    }
    say(data: unknown) {
        this.onmessage!({ data });
    }
    crash() {
        this.onerror!({ preventDefault() {}, message: 'boom' });
    }
    get types() {
        return this.posted.map((message) => message.type);
    }
}

let workers: FakeWorker[] = [];
const engine = () =>
    startEngine(() => {
        const worker = new FakeWorker();
        workers.push(worker);
        queueMicrotask(() => worker.say({ type: 'started' }));
        return worker as unknown as Worker;
    }, 1000);

const file = new File(['x'], 'video.mp4');
const request: FrameRequest = { times: [1, 2, 3], width: 4, height: 2, avoidBlank: false, fixed: [], reach: 0 };
const info = { duration: 10 };
const frame = (index: number) => ({ index, time: index, bitmap: { close: vi.fn() } }) as unknown as Frame;
/** Lets all pending promise callbacks run */
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
    workers = [];
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
});

test('hands on the information about a video', async () => {
    const result = engine().probe(file);
    await settle();
    expect(workers[0]!.posted[0]).toEqual({ type: 'probe', file });
    workers[0]!.say({ type: 'value', value: info });
    await expect(result).resolves.toEqual(info);
});

test('asks for a frame only when the one before is processed', async () => {
    const frames = engine().frames(file, request);
    const first = frames.next();
    await settle();
    const worker = workers[0]!;
    worker.say({ type: 'value', value: frame(0) });
    await expect(first).resolves.toMatchObject({ value: { index: 0 } });
    await vi.advanceTimersByTimeAsync(5000); // a slow consumer is no timeout
    expect(worker.types).toEqual(['frames']);

    const second = frames.next();
    await settle();
    expect(worker.types).toEqual(['frames', 'next']);
    worker.say({ type: 'value', value: frame(1) });
    await second;
    const last = frames.next();
    await settle();
    worker.say({ type: 'done' });
    await expect(last).resolves.toEqual({ value: undefined, done: true });
});

test('works on one request after another', async () => {
    const client = engine();
    const first = client.probe(file);
    const second = client.probe(file);
    await settle();
    const worker = workers[0]!;
    expect(worker.types).toEqual(['probe']);
    worker.say({ type: 'value', value: info });
    await first;
    await settle();
    expect(worker.types).toEqual(['probe', 'cancel', 'probe']);
    worker.say({ type: 'value', value: info });
    await second;
});

test('a failed request does not block the next one', async () => {
    const client = engine();
    const first = client.probe(file);
    first.catch(() => {});
    const second = client.probe(file);
    await settle();
    workers[0]!.say({ type: 'error', code: 'damaged', message: 'cut off' });
    await expect(first).rejects.toMatchObject({ name: 'ReadError', code: 'damaged', message: 'cut off' });
    await settle();
    workers[0]!.say({ type: 'value', value: info });
    await expect(second).resolves.toEqual(info);
    expect(workers).toHaveLength(1);
});

test('abort rejects at once, closes the undelivered bitmap and lets the next request start', async () => {
    const client = engine();
    const controller = new AbortController();
    const pending = client.frames(file, request, controller.signal).next();
    pending.catch(() => {});
    const next = client.probe(file);
    await settle();
    const worker = workers[0]!;
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    // The worker still owes the answer to the aborted request
    expect(worker.types).toEqual(['frames', 'cancel']);
    const late = frame(0);
    worker.say({ type: 'value', value: late });
    await settle();
    expect(late.bitmap.close).toHaveBeenCalledOnce();
    expect(worker.types.at(-1)).toBe('probe');
    worker.say({ type: 'value', value: info });
    await expect(next).resolves.toEqual(info);
});

test('abort between two frames frees the engine even if nobody asks for another frame', async () => {
    const client = engine();
    const controller = new AbortController();
    const frames = client.frames(file, request, controller.signal);
    const first = frames.next();
    await settle();
    workers[0]!.say({ type: 'value', value: frame(0) });
    await first;
    controller.abort();
    void client.probe(file);
    await settle();
    expect(workers[0]!.types).toEqual(['frames', 'cancel', 'probe']);
    await expect(frames.next()).rejects.toMatchObject({ name: 'AbortError' });
    expect(workers[0]!.types.at(-1)).toBe('probe');
});

test('a request that is aborted while it waits never reaches the worker', async () => {
    const client = engine();
    const controller = new AbortController();
    const first = client.probe(file);
    const second = client.probe(file, controller.signal);
    second.catch(() => {});
    await settle();
    controller.abort();
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
    const third = client.probe(file);
    await settle();
    expect(workers[0]!.types).toEqual(['probe']); // still the first one
    workers[0]!.say({ type: 'value', value: info });
    await first;
    await settle();
    workers[0]!.say({ type: 'value', value: info });
    await expect(third).resolves.toEqual(info);

    await expect(client.probe(file, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
});

test('leaving the loop early stops the worker', async () => {
    const client = engine();
    const loop = (async () => {
        for await (const { index } of client.frames(file, request)) return index;
    })();
    await settle();
    workers[0]!.say({ type: 'value', value: frame(0) });
    await expect(loop).resolves.toBe(0);
    expect(workers[0]!.types).toEqual(['frames', 'cancel']);
});

test('replaces a worker that is too busy to stop', async () => {
    const client = engine();
    const controller = new AbortController();
    const pending = client.probe(file, controller.signal);
    pending.catch(() => {});
    const next = client.probe(file);
    await settle();
    // Reading goes on, but the worker does not get round to its messages
    controller.abort();
    for (let i = 0; i < 25; i++) {
        workers[0]!.say({ type: 'progress' });
        await vi.advanceTimersByTimeAsync(100);
    }
    expect(workers[0]!.terminated).toBe(true);
    workers[1]!.say({ type: 'value', value: info });
    await expect(next).resolves.toEqual(info);
});

test('replaces a crashed worker', async () => {
    const client = engine();
    const first = client.probe(file);
    first.catch(() => {});
    await settle();
    workers[0]!.crash();
    await expect(first).rejects.toMatchObject({ code: 'crashed' });
    expect(workers[0]!.terminated).toBe(true);
    const second = client.probe(file);
    await settle();
    workers[1]!.say({ type: 'value', value: info });
    await expect(second).resolves.toEqual(info);
});

test.each([
    ['crashed', true],
    ['module', false], // it can still read other videos, and load the module later
    ['damaged', false],
])('a worker that reports %s is replaced: %s', async (code, replaced) => {
    const first = engine().probe(file);
    first.catch(() => {});
    await settle();
    workers[0]!.say({ type: 'error', code, message: '' });
    await expect(first).rejects.toMatchObject({ code });
    expect(workers[0]!.terminated).toBe(replaced);
});

test('a worker that cannot be loaded is no crash', async () => {
    const worker = new FakeWorker();
    const first = startEngine(() => worker as unknown as Worker, 1000).probe(file);
    first.catch(() => {});
    await settle();
    worker.crash();
    await expect(first).rejects.toMatchObject({ code: 'module' });
    expect(worker.terminated).toBe(true);
});

test('a crash between two frames is reported with the next one', async () => {
    const frames = engine().frames(file, request);
    const first = frames.next();
    await settle();
    workers[0]!.say({ type: 'value', value: frame(0) });
    await first;
    workers[0]!.crash();
    await expect(frames.next()).rejects.toMatchObject({ code: 'crashed' });
});

test('gives up only after a time without progress', async () => {
    const result = engine().probe(file);
    result.catch(() => {});
    await vi.advanceTimersByTimeAsync(900);
    workers[0]!.say({ type: 'progress' });
    await vi.advanceTimersByTimeAsync(900);
    expect(workers[0]!.terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    await expect(result).rejects.toMatchObject({ code: 'timeout' });
    expect(workers[0]!.terminated).toBe(true);
});

test('tells every listener about the FFmpeg module', async () => {
    const client = engine();
    const states: string[] = [];
    client.onModule((state) => states.push(`a ${state}`));
    client.onModule((state) => states.push(`b ${state}`));
    void client.probe(file);
    await settle();
    workers[0]!.say({ type: 'module', state: 'loading' });
    workers[0]!.say({ type: 'module', state: 'ready' });
    expect(states).toEqual(['a loading', 'b loading', 'a ready', 'b ready']);
});

test('a worker that cannot be created is a crash, and the next request tries again', async () => {
    let failures = 1;
    const client = startEngine(() => {
        if (failures--) throw new Error('no workers');
        workers.push(new FakeWorker());
        return workers[0] as unknown as Worker;
    }, 1000);
    await expect(client.probe(file)).rejects.toMatchObject({ name: 'ReadError', code: 'crashed' });
    const second = client.probe(file);
    await settle();
    workers[0]!.say({ type: 'value', value: info });
    await expect(second).resolves.toEqual(info);
});
