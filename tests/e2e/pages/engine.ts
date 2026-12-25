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
