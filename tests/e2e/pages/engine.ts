import { startEngine, startWorker } from '../../../src/engine/client';
import type { Engine, FrameRequest } from '../../../src/engine/types';

const input = document.querySelector('input')!;
const context = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;

/** The second a frame of the test pattern shows. Rotated videos have the brightness of the second at the bottom. */
function second(bitmap: ImageBitmap) {
    const { width, height } = bitmap;
    const [x, y] = height > width ? [width / 2, height * 0.75] : [width * 0.75, height / 2];
    context.drawImage(bitmap, -Math.floor(x), -Math.floor(y));
    // RGB of limited-range luma
    return Math.round((context.getImageData(0, 0, 1, 1).data[0]! * 219) / 255 / 20);
}

/**
 * The second in the files of tools/bigfiles.sh: a row of 12 cells with 10 bits (lowest first), a white and a black one.
 * null if the row does not look like that.
 */
function codedSecond(canvas: HTMLCanvasElement) {
    const { data } = canvas.getContext('2d')!.getImageData(0, Math.floor(canvas.height / 18), canvas.width, 1);
    let code = 0;
    for (let cell = 0; cell < 12; cell++) {
        const value = data[Math.floor(((cell + 0.5) * canvas.width) / 12) * 4]!;
        if (value > 64 && value < 192) return null;
        if (value >= 192) code += 2 ** cell;
    }
    return code >= 1024 && code < 2048 ? code - 1024 : null;
}

const modules: string[] = [];
let engine: Engine;

const api = {
    modules,
    start(timeout = 60_000) {
        engine = startEngine(startWorker, timeout);
        engine.onModule((state) => modules.push(state));
    },
    /** The file chosen in the input */
    file: () => input.files![0]!,
    /** Failures come back as `{ code, name }`, so that tests can compare them */
    async probe(signal?: AbortSignal) {
        return engine.probe(api.file(), signal).catch(failure);
    },
    async frames(request: Partial<FrameRequest> & { times: number[] }, stopAfter = Infinity, signal?: AbortSignal) {
        const defaults = {
            width: 320,
            height: 180,
            avoidBlank: false,
            fixed: request.times.map(() => false),
            reach: 0,
        };
        const frames = [];
        try {
            for await (const { index, time, bitmap } of engine.frames(
                api.file(),
                { ...defaults, ...request },
                signal
            )) {
                frames.push({ index, time, second: second(bitmap), width: bitmap.width, height: bitmap.height });
                bitmap.close();
                if (frames.length >= stopAfter) break;
            }
        } catch (error) {
            return failure(error);
        }
        return frames;
    },
    /** For tests/manual/bigfiles.md: shows the frames and tells their seconds and how long each one took */
    async bigfile(times: number[], width = 480, height = 270) {
        document.querySelectorAll('canvas').forEach((canvas) => canvas.remove());
        const request = { times, width, height, avoidBlank: true, fixed: times.map(() => false), reach: 0 };
        const frames = [];
        let last = performance.now();
        try {
            for await (const { index, time, bitmap } of engine.frames(api.file(), request)) {
                const ms = Math.round(performance.now() - last);
                const canvas = document.body.appendChild(document.createElement('canvas'));
                Object.assign(canvas, { width, height });
                canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
                bitmap.close();
                frames.push({ index, time, second: codedSecond(canvas), ms });
                last = performance.now();
            }
        } catch (error) {
            return { ...failure(error), frames };
        }
        return frames;
    },
};

function failure(error: unknown) {
    const { name, code } = error as Error & { code?: unknown };
    return { name, code };
}

declare global {
    interface Window {
        api: typeof api;
    }
}
api.start();
window.api = api;
