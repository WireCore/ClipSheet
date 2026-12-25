import { afterEach, beforeEach, expect, test, vi } from 'vitest';

/** Stands in for the worker; the tests answer in its place */
class FakeWorker {
    onmessage!: (event: { data: unknown }) => void;
    onerror!: (event: { preventDefault(): void }) => void;
    onmessageerror!: (event: { preventDefault(): void }) => void;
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
const bitmap = { close: vi.fn() };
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
    ['sends what cannot be read', () => workers[0]!.onmessageerror({ preventDefault() {} }), true],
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

test('an image that cannot be sent leaves nothing behind that ends a later one', async () => {
    const { startEncoder, encodeAway } = await load();
    startEncoder();
    workers[0]!.say('ready');
    workers[0]!.postMessage.mockImplementationOnce(() => {
        throw new DOMException('', 'DataCloneError');
    });
    bitmap.close.mockClear();
    await expect(encodeAway(canvas, 'png', 100)).rejects.toThrow();
    expect(bitmap.close).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    const next = encodeAway(canvas, 'png', 100);
    workers[0]!.say(away);
    expect(await next).toBe(away);
    expect(workers).toHaveLength(1);
});

test('the worker answers at once if there is no memory for the image, or it does not arrive', async () => {
    const worker = { postMessage: vi.fn() } as unknown as Record<
        'onmessage' | 'onmessageerror',
        (event?: object) => void
    >;
    vi.stubGlobal('self', worker);
    const create = vi.fn(function () {
        return { getContext: () => ({}), convertToBlob() {} };
    });
    vi.stubGlobal('OffscreenCanvas', create);
    await import('../../src/draw/encode.worker');
    const { postMessage } = worker as unknown as { postMessage: unknown };
    expect(postMessage).toHaveBeenLastCalledWith('ready');
    create.mockImplementation(() => {
        throw new RangeError();
    });
    bitmap.close.mockClear();
    await worker.onmessage({ data: { bitmap, format: 'png', quality: 100 } });
    expect(postMessage).toHaveBeenLastCalledWith(null);
    expect(bitmap.close).toHaveBeenCalled();
    worker.onmessageerror();
    expect(postMessage).toHaveBeenCalledTimes(3);
    expect(postMessage).toHaveBeenLastCalledWith(null);
});
