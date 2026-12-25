import { expect, test as base, type Page, type Worker } from '@playwright/test';
import { copyFileSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { VideoInfo } from '../../src/engine/types';

const fixture = (name: string) => `tests/fixtures/${name}`;

type Choose = (file: string | { name: string; mimeType: string; buffer: Buffer }) => Promise<void>;
/** Sends the WASM file in the place of the normal server */
type SendWasm = (response: ServerResponse, wasm: Buffer) => void;

const test = base.extend<{ choose: Choose; serve: (send: SendWasm) => Promise<string> }>({
    page: async ({ page }, use) => {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.goto('./tests/e2e/pages/engine.html');
        await page.waitForFunction(() => 'api' in window);
        await use(page);
        expect(errors).toEqual([]);
    },
    choose: async ({ page }, use) => use((file) => page.locator('input').setInputFiles(file)),
    // The app behind a server whose WASM file a test can delay, which Playwright's routes cannot
    serve: async ({ request: api }, use) => {
        let send: SendWasm;
        const server = createServer(async (request, response) => {
            const original = await api.get(`.${request.url}`);
            const body = await original.body();
            response.writeHead(original.status(), { 'Content-Type': original.headers()['content-type'] ?? '' });
            if (request.url!.endsWith('.wasm')) send(response, body);
            else response.end(body);
        });
        await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
        await use(async (sendWasm) => {
            send = sendWasm;
            return `http://localhost:${(server.address() as AddressInfo).port}/tests/e2e/pages/engine.html`;
        });
        server.closeAllConnections();
        server.close();
    },
});

const probe = (page: Page) => page.evaluate(() => window.api.probe());
const frames = (page: Page, request: Parameters<typeof window.api.frames>[0]) =>
    page.evaluate((r) => window.api.frames(r), request);

/** The engine's worker, which starts with the first request */
async function engineWorker(page: Page, choose: Choose): Promise<Worker> {
    await choose(fixture('vp9.webm'));
    await probe(page);
    return page.workers().at(-1)!;
}

// `null`: some browsers decode H.264 themselves, others need FFmpeg. Neither of Playwright's browsers has H.265.
for (const [file, reader, codec, audio] of [
    ['vp9.webm', 'mediabunny', 'VP9', null],
    ['vp9.mkv', 'mediabunny', 'VP9', null],
    ['mpeg4.avi', 'ffmpeg', 'MPEG-4', 'MP3'],
    ['wmv2.wmv', 'ffmpeg', 'WMV2', null],
    ['flv1.flv', 'ffmpeg', 'FLV1', null],
    ['mpeg2.mpg', 'ffmpeg', 'MPEG-2', 'MP2'],
    ['hevc.mp4', 'ffmpeg', 'H.265', null],
    ['h264.mp4', null, 'H.264', null],
    ['h264.ts', null, 'H.264', null],
] as const) {
    test(`reads ${file}`, async ({ page, choose }, testInfo) => {
        await choose(fixture(file));
        // Without a probe before it, and in the order of the request
        const shown = await frames(page, { times: [7.5, 2.5, 0.5, 99] });
        expect(shown).toHaveLength(4);
        const byIndex = Object.fromEntries((shown as { index: number }[]).map((frame) => [frame.index, frame]));
        for (const [index, second] of [7, 2, 0, 9].entries())
            expect(byIndex[index]).toMatchObject({ second, width: 320, height: 180 });
        expect(byIndex[1]).toMatchObject({ time: 2.5 });

        const info = (await probe(page)) as VideoInfo;
        testInfo.annotations.push({ type: 'reader', description: info.reader });
        expect(Object.keys(info).sort()).toEqual(
            ['audio', 'codec', 'duration', 'fps', 'height', 'reader', 'size', 'width'].sort()
        );
        expect(info).toMatchObject({ width: 320, height: 180, codec, audio });
        expect(info.duration).toBeCloseTo(10, 0);
        expect(info.fps).toBeCloseTo(25, 1);
        expect(info.size).toBeGreaterThan(5000);
        if (reader) expect(info.reader).toBe(reader);
        expect(await page.evaluate(() => window.api.modules)).toEqual(
            info.reader === 'ffmpeg' ? ['loading', 'ready'] : []
        );
    });
}

test('rotated and anamorphic videos', async ({ page, choose }) => {
    for (const [file, width, height] of [
        ['rotated.mp4', 180, 320],
        ['rotated-vp9.mp4', 180, 320],
        ['anamorphic.avi', 768, 576],
    ] as const) {
        await choose(fixture(file));
        expect(await probe(page)).toMatchObject({ width, height });
        // The second is at the bottom, so this also checks the direction of the turn
        expect(await frames(page, { times: [7.5], width, height })).toEqual([
            { index: 0, time: 7.5, second: 7, width, height },
        ]);
    }
});

test('FFmpeg takes over when the browser lacks the codec, and turns the picture, too', async ({ page, choose }) => {
    const worker = await engineWorker(page, choose);
    await worker.evaluate(() => {
        VideoDecoder.isConfigSupported = async (config) => ({ config, supported: false });
    });
    await choose(fixture('rotated-vp9.mp4'));
    expect(await probe(page)).toMatchObject({ width: 180, height: 320, reader: 'ffmpeg' });
    expect(await frames(page, { times: [7.5], width: 90, height: 160 })).toMatchObject([
        { second: 7, width: 90, height: 160 },
    ]);
    await choose(fixture('black-start.webm'));
    const [frame] = (await frames(page, { times: [1], avoidBlank: true, reach: 5 })) as { time: number }[];
    expect(frame!.time).toBe(3);
});

test('black start is avoided', async ({ page, choose }) => {
    await choose(fixture('black-start.webm'));
    const [frame] = (await frames(page, { times: [1], avoidBlank: true, reach: 5 })) as { time: number }[];
    expect(frame!.time).toBe(3);
    // Out of reach: the original stays
    expect(await frames(page, { times: [1, 5], avoidBlank: true, reach: 1 })).toMatchObject([
        { index: 0, time: 1, second: 0 },
        { index: 1, time: 5, second: 5 },
    ]);
    expect(await frames(page, { times: [1], avoidBlank: false, reach: 5 })).toMatchObject([{ time: 1 }]);
});

test('fixed frames are never moved', async ({ page, choose }) => {
    await choose(fixture('black-start.webm'));
    expect(await frames(page, { times: [1], avoidBlank: true, reach: 5, fixed: [true] })).toMatchObject([
        { index: 0, time: 1 },
    ]);
});

test('broken.mp4 rejects with damaged, the next video still works', async ({ page, choose }) => {
    await choose(fixture('broken.mp4'));
    expect(await probe(page)).toEqual({ name: 'ReadError', code: 'damaged' });
    expect(await frames(page, { times: [1] })).toEqual({ name: 'ReadError', code: 'damaged' });
    await choose(fixture('vp9.webm'));
    expect(await probe(page)).toMatchObject({ reader: 'mediabunny' });
});

test('something that is no video rejects with unsupported', async ({ page, choose }) => {
    await choose('package.json');
    expect(await probe(page)).toEqual({ name: 'ReadError', code: 'unsupported' });
});

test('a file that disappears rejects with gone', async ({ page, choose }, testInfo) => {
    for (const name of ['vp9.webm', 'mpeg4.avi']) {
        const path = testInfo.outputPath(name);
        copyFileSync(fixture(name), path);
        await choose(path);
        expect(await probe(page)).toMatchObject({ codec: name === 'vp9.webm' ? 'VP9' : 'MPEG-4' });
        rmSync(path);
        expect(await frames(page, { times: [5] })).toEqual({ name: 'ReadError', code: 'gone' });
    }
    await choose(fixture('vp9.webm'));
    expect(await probe(page)).toMatchObject({ codec: 'VP9' });
});

test('FFmpeg takes over when the browser fails to decode', async ({ page, choose }) => {
    const worker = await engineWorker(page, choose);
    await worker.evaluate(() => {
        VideoDecoder.prototype.decode = () => {
            throw new Error('decoder failed');
        };
    });
    expect(await probe(page)).toMatchObject({ reader: 'ffmpeg', codec: 'VP9' });
    expect(await frames(page, { times: [2.5, 7.5] })).toMatchObject([{ second: 2 }, { second: 7 }]);
});

test('FFmpeg reads the rest when the browser fails halfway', async ({ page, choose }) => {
    const worker = await engineWorker(page, choose);
    await worker.evaluate(() => {
        const { decode } = VideoDecoder.prototype;
        let count = 0;
        VideoDecoder.prototype.decode = function (chunk) {
            if (++count > 100) throw new Error('decoder failed');
            decode.call(this, chunk);
        };
    });
    const shown = (await frames(page, { times: [0.5, 1.5, 2.5, 7.5] })) as { index: number; second: number }[];
    expect(shown.map(({ index, second }) => [index, second])).toEqual([
        [0, 0],
        [1, 1],
        [2, 2],
        [3, 7],
    ]);
});

test('abort and early exit free the engine for the next request', async ({ page, choose }) => {
    const times = Array.from({ length: 200 }, (_, i) => i / 20);
    for (const file of ['vp9.webm', 'mpeg4.avi']) {
        await choose(fixture(file));
        await probe(page);
        const [aborted, early, info] = await page.evaluate(async (times) => {
            const controller = new AbortController();
            const running = window.api.frames({ times }, Infinity, controller.signal);
            setTimeout(() => controller.abort(), 50);
            return [await running, await window.api.frames({ times }, 2), await window.api.probe()];
        }, times);
        expect(aborted).toMatchObject({ name: 'AbortError' });
        expect(early).toHaveLength(2);
        expect(info).toMatchObject({ width: 320 });
    }
});

test('a crashed worker is replaced and the next video works', async ({ page, choose }) => {
    let worker = await engineWorker(page, choose);
    await worker.evaluate(() => {
        VideoDecoder.isConfigSupported = () => {
            setTimeout(() => {
                throw new Error('boom');
            });
            return new Promise(() => {});
        };
    });
    expect(await probe(page)).toEqual({ name: 'ReadError', code: 'crashed' });

    // A trap in the FFmpeg core
    worker = await engineWorker(page, choose);
    await worker.evaluate(() => {
        self.ImageData = class {
            constructor() {
                throw new WebAssembly.RuntimeError('unreachable');
            }
        } as unknown as typeof ImageData;
    });
    await choose(fixture('mpeg4.avi'));
    expect(await probe(page)).toEqual({ name: 'ReadError', code: 'crashed' });
    expect(await probe(page)).toMatchObject({ codec: 'MPEG-4' });
});

test('a worker that hangs is replaced after the timeout', async ({ page, choose }) => {
    await page.evaluate(() => window.api.start(3000));
    const worker = await engineWorker(page, choose);
    await worker.evaluate(() => {
        VideoDecoder.isConfigSupported = () => new Promise(() => {});
    });
    expect(await probe(page)).toEqual({ name: 'ReadError', code: 'timeout' });
    expect(await probe(page)).toMatchObject({ codec: 'VP9' });
});

test('a slow download of the FFmpeg core is no timeout', async ({ page, choose, serve }) => {
    const url = await serve(async (response, wasm) => {
        const part = Math.ceil(wasm.length / 12);
        for (let at = 0; at < wasm.length; at += part) {
            response.write(wasm.subarray(at, at + part));
            await new Promise((resolve) => setTimeout(resolve, 500));
        }
        response.end();
    });
    await page.goto(url);
    await page.evaluate(() => window.api.start(3000));
    await choose(fixture('mpeg4.avi'));
    expect(await probe(page)).toMatchObject({ codec: 'MPEG-4' });
});

test('a download that stops halfway ends with a timeout or, if it is cut off, with module', async ({
    page,
    choose,
    serve,
}) => {
    const ends: SendWasm[] = [
        () => {},
        (response) => response.destroy(),
        (response, wasm) => response.end(wasm.subarray(wasm.length / 2)),
    ];
    const url = await serve((response, wasm) => {
        response.write(wasm.subarray(0, wasm.length / 2));
        setTimeout(() => ends.shift()!(response, wasm), 200);
    });
    await page.goto(url);
    await page.evaluate(() => window.api.start(3000));
    await choose(fixture('mpeg4.avi'));
    expect(await probe(page)).toEqual({ name: 'ReadError', code: 'timeout' });
    expect(await probe(page)).toEqual({ name: 'ReadError', code: 'module' });
    expect(await probe(page)).toMatchObject({ codec: 'MPEG-4' });
});

test('an FFmpeg core that does not start rejects with module', async ({ page, choose }) => {
    const worker = await engineWorker(page, choose);
    await worker.evaluate(() => {
        const fail = async () => {
            throw new WebAssembly.LinkError('import missing');
        };
        WebAssembly.instantiate = fail;
        WebAssembly.instantiateStreaming = fail;
    });
    await choose(fixture('mpeg4.avi'));
    expect(await probe(page)).toEqual({ name: 'ReadError', code: 'module' });
});

test('a frame that does not fit into the memory rejects with crashed', async ({ page, choose }) => {
    await choose(fixture('mpeg4.avi'));
    expect(await frames(page, { times: [1], width: 16384, height: 16384 })).toEqual({
        name: 'ReadError',
        code: 'crashed',
    });
    expect(await probe(page)).toMatchObject({ codec: 'MPEG-4' });
});

test('a damaged video is not unsupported only because FFmpeg lacks its codec', async ({ page, choose }) => {
    // The browser can decode AV1, but this is VP9 with a wrong label
    const buffer = readFileSync(fixture('vp9.webm'));
    buffer.write('V_AV1', buffer.indexOf('V_VP9'));
    await choose({ name: 'av1.webm', mimeType: 'video/webm', buffer });
    expect(await probe(page)).toEqual({ name: 'ReadError', code: 'damaged' });
});

test('without a connection the FFmpeg core can be loaded later', async ({ page, choose, context }) => {
    // The worker itself is there already
    await engineWorker(page, choose);
    await context.setOffline(true);
    await choose(fixture('mpeg4.avi'));
    expect(await probe(page)).toEqual({ name: 'ReadError', code: 'module' });
    await context.setOffline(false);
    expect(await probe(page)).toMatchObject({ codec: 'MPEG-4' });
    expect(await page.evaluate(() => window.api.modules)).toEqual(['loading', 'loading', 'ready']);
});

test('worker cannot reach foreign hosts', async ({ page, choose }) => {
    const worker = await engineWorker(page, choose);
    const [blocked, message] = await worker.evaluate(async () => {
        // The event tells the policy apart from a missing connection
        const violation = new Promise<string>((resolve) => {
            self.addEventListener('securitypolicyviolation', (event) => resolve(event.effectiveDirective));
        });
        const failed = await fetch('https://example.org').then(
            () => 'reached',
            () => 'blocked'
        );
        return [await violation, failed];
    });
    expect(blocked).toBe('connect-src');
    expect(message).toBe('blocked');
});
