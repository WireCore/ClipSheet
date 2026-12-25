import { isBlank } from './blank';
import { openFfmpeg, setWasm } from './ffmpeg';
import { openMediabunny } from './mediabunny';
import {
    ReadError,
    type Frame,
    type FrameRequest,
    type FromWorker,
    type Reader,
    type ToWorker,
    type VideoInfo,
} from './types';

const post = (message: FromWorker, transfer: Transferable[] = []) => self.postMessage(message, { transfer });

let lastProgress = 0;
function onProgress() {
    if (performance.now() - lastProgress < 1000) return;
    lastProgress = performance.now();
    post({ type: 'progress' });
}

/** Runs `work` with Mediabunny and, if that fails at any point, with FFmpeg, whose verdict counts */
async function* withReader<T>(
    file: File,
    signal: AbortSignal,
    work: (reader: Reader) => AsyncGenerator<T>
): AsyncGenerator<T> {
    let reader: Reader | undefined;
    try {
        reader = await openMediabunny(file, signal, onProgress);
        yield* work(reader);
        return;
    } catch {
        signal.throwIfAborted();
    } finally {
        reader?.close();
    }

    // The browsers report a missing file differently while streaming it. This also saves the download of the core.
    await file
        .slice(0, 1)
        .arrayBuffer()
        .catch((error) => {
            throw new ReadError('gone', String(error));
        });
    signal.throwIfAborted();

    const known = reader !== undefined;
    reader = undefined;
    try {
        reader = await openFfmpeg(file, signal, onProgress, (state) => post({ type: 'module', state }));
        yield* work(reader);
    } catch (error) {
        // The browser knows the codec, e.g. AV1, which the core lacks: then it is the file that is damaged
        if (known && error instanceof ReadError && error.code === 'unsupported')
            throw new ReadError('damaged', error.message);
        throw error;
    } finally {
        reader?.close();
    }
}

function probe(file: File, signal: AbortSignal) {
    return withReader(file, signal, async function* (reader) {
        // Only a decoded frame proves that the reader can handle the video
        for await (const canvas of reader.canvases([0], 32, 18)) void canvas;
        yield reader.info;
    });
}

const small = new OffscreenCanvas(32, 18).getContext('2d', { willReadFrequently: true })!;
function looksBlank(canvas: OffscreenCanvas) {
    small.drawImage(canvas, 0, 0, 32, 18);
    return isBlank(small.getImageData(0, 0, 32, 18).data);
}

function frames(file: File, { times, width, height, avoidBlank, fixed, reach }: FrameRequest, signal: AbortSignal) {
    const left = times.map((time, index) => ({ time, index })).sort((a, b) => a.time - b.time);

    return withReader(file, signal, async function* (reader): AsyncGenerator<Frame> {
        const end = reader.info.duration || Infinity;
        const clamped = left.map(({ time }) => Math.min(Math.max(time, 0), end));

        /** The nearest frame that shows something */
        async function findBetter(time: number) {
            for (let distance = 1; distance <= reach; distance *= 2) {
                for (const candidate of [time + distance, time - distance]) {
                    if (candidate < 0 || candidate > end) continue;
                    // FFmpeg works synchronously: let a `cancel` get through
                    await new Promise((resolve) => setTimeout(resolve));
                    signal.throwIfAborted();
                    for await (const canvas of reader.canvases([candidate], width, height))
                        if (!looksBlank(canvas)) return { time: candidate, canvas };
                }
            }
            return null;
        }

        let position = 0;
        for await (const canvas of reader.canvases(clamped, width, height)) {
            const time = clamped[position++]!;
            const { index } = left[0]!;
            const better = avoidBlank && !fixed[index] && looksBlank(canvas) ? await findBetter(time) : null;
            const bitmap = (better?.canvas ?? canvas).transferToImageBitmap();
            // Should Mediabunny fail later on, FFmpeg only has to read the rest
            left.shift();
            yield { index, time: better?.time ?? time, bitmap };
        }
    });
}

let controller = new AbortController();
let steps: AsyncGenerator<VideoInfo | Frame> | undefined;

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
    if (data.type === 'wasm') return setWasm(data.wasm, (wasm) => post({ type: 'wasm', wasm }));
    if (data.type === 'cancel') {
        controller.abort();
        // A failure to close is no answer; whatever it broke shows with the next request
        await steps?.return(undefined).catch(() => {});
        return;
    }
    let previous: typeof steps;
    if (data.type !== 'next') {
        previous = steps;
        controller = new AbortController();
        // Generators do nothing before their first next()
        steps =
            data.type === 'probe'
                ? probe(data.file, controller.signal)
                : frames(data.file, data.request, controller.signal);
    }
    try {
        // There must never be two open videos
        await previous?.return(undefined);
        const { value, done } = await steps!.next();
        if (done) post({ type: 'done' });
        else post({ type: 'value', value }, 'bitmap' in value ? [value.bitmap] : []);
    } catch (error) {
        // Everything unexpected counts as a crash: a trap in the core, no memory for a canvas...
        let code = error instanceof ReadError ? error.code : 'crashed';
        // ... but not the end of an aborted request, whose answer nobody looks at
        if (controller.signal.aborted && error === controller.signal.reason) code = 'damaged';
        post({ type: 'error', code, message: String(error) });
    }
};
post({ type: 'started' });
