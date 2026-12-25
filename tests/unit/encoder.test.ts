import { afterEach, beforeEach, expect, test, vi } from 'vitest';

/** Stands in for the worker; the tests answer in its place */
class FakeWorker {
    onmessage!: (event: { data: unknown }) => void;
    onerror!: (event: { preventDefault(): void }) => void;
    postMessage = vi.fn();
    terminate = vi.fn();
    say(data: unknown) {
        this.onmessage({ data });
    }
    crash() {
        this.onerror({ preventDefault() {} });
    }
}
let workers: FakeWorker[];
const startKept = vi.fn();
const bitmap = {};
const canvas = { transferToImageBitmap: () => bitmap } as unknown as OffscreenCanvas;
const away = new Blob(['worker']);
const here = new Blob(['page']);
const encode = vi.fn(async () => here);

beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    workers = [];
    startKept.mockReset().mockImplementation(() => {
        workers.push(new FakeWorker());
        return workers.at(-1);
    });
    vi.doMock('../../src/core/kept', () => ({ startKept }));
    vi.doMock('../../src/draw/encode', () => ({ encode }));
    vi.stubGlobal('OffscreenCanvas', { prototype: canvas });
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});
const load = () => import('../../src/draw/encoder');

test('encodes in the page until the worker is ready, and then in the worker', async () => {
    const { startEncoder, encodeAway } = await load();
    startEncoder();
    expect(await encodeAway(canvas, 'jpg', 90)).toBe(here);
    expect(workers).toHaveLength(1);
    workers[0]!.say('ready');
    for (let i = 0; i < 3; i++) {
        const result = encodeAway(canvas, 'jpg', 90);
        expect(workers[0]!.postMessage).toHaveBeenLastCalledWith({ bitmap, format: 'jpg', quality: 90 }, [bitmap]);
        workers[0]!.say(away);
        expect(await result).toBe(away);
    }
    expect(workers).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
});

test.each([
    [
        'cannot be started',
        () =>
            startKept.mockImplementation(() => {
                throw new Error('blocked');
            }),
    ],
    ['is not possible in this browser', () => vi.stubGlobal('OffscreenCanvas', { prototype: {} })],
])('encodes in the page if a worker %s', async (_, prepare) => {
    prepare();
    const { encodeAway } = await load();
    expect(await encodeAway(canvas, 'png', 100)).toBe(here);
});

test('encodes in the page after the worker could not be loaded, and tries it again', async () => {
    const { startEncoder, encodeAway } = await load();
    startEncoder();
    workers[0]!.crash();
    expect(await encodeAway(canvas, 'png', 100)).toBe(here);
    expect(workers).toHaveLength(2);
});

test.each([
    ['says that it failed', () => workers[0]!.say(null), false],
    ['dies', () => workers[0]!.crash(), true],
    ['never answers', () => vi.advanceTimersByTime(180_000), true],
])('an image fails if the worker %s, and the next one works', async (_, end, replaced) => {
    const { startEncoder, encodeAway } = await load();
    startEncoder();
    workers[0]!.say('ready');
    const failed = expect(encodeAway(canvas, 'png', 100)).rejects.toThrow('not encoded');
    end();
    await failed;
    expect(workers[0]!.terminate).toHaveBeenCalledTimes(replaced ? 1 : 0);
    startEncoder();
    const worker = workers.at(-1)!;
    expect(workers).toHaveLength(replaced ? 2 : 1);
    if (replaced) worker.say('ready');
    const next = encodeAway(canvas, 'png', 100);
    worker.say(away);
    expect(await next).toBe(away);
});
