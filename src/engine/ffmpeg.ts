import { abortable } from './abortable';
import { codecName } from './codecs';
import createCore, { type FFmpegCore } from './ffmpeg-core/ffmpeg-core.mjs';
import { ReadError, type Reader, type ReadErrorCode } from './types';

// TypeScript only knows it in its worker library, which excludes the DOM library
declare class FileReaderSync {
    readAsArrayBuffer(blob: Blob): ArrayBuffer;
}

// See tools/ffmpeg/shim.c. Everything else means that the file is damaged.
const errorCodes: Record<number, ReadErrorCode> = {
    [-1296385272]: 'unsupported', // container
    [-1381258232]: 'unsupported', // no video track
    [-1128613112]: 'unsupported', // codec
    [-29]: 'gone', // reading failed
    [-48]: 'crashed', // out of memory
};

let core: Promise<FFmpegCore> | null = null;
let current: File;
let onRead: () => void;

function read(offset: number, length: number) {
    onRead();
    return new Uint8Array(new FileReaderSync().readAsArrayBuffer(current.slice(offset, offset + length)));
}

let wasm: WebAssembly.Module | string;
let onCompiled: (wasm: WebAssembly.Module) => void;
/** The compiled core, or its address and who wants to have it compiled */
export function setWasm(given: typeof wasm, callback: typeof onCompiled) {
    wasm = given;
    onCompiled = callback;
}

/** Fetches the core here instead of in its own code, so that a slow download counts as progress */
async function compile(url: string, onProgress: () => void): Promise<WebAssembly.Module> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const chunks = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
        transform(chunk, controller) {
            onProgress();
            controller.enqueue(chunk);
        },
    });
    return WebAssembly.compileStreaming(
        new Response(response.body!.pipeThrough(chunks), { headers: { 'Content-Type': 'application/wasm' } })
    );
}

async function startCore(onProgress: () => void): Promise<FFmpegCore> {
    if (typeof wasm === 'string') onCompiled((wasm = await compile(wasm, onProgress)));
    const compiled = wasm;
    return new Promise((resolve, reject) => {
        createCore({
            read,
            instantiateWasm: (imports, receive) => {
                WebAssembly.instantiate(compiled, imports).then(receive).catch(reject);
            },
        }).then(resolve, reject);
    });
}

/** Loads the core with the first video that needs it */
function loadCore(onProgress: () => void, onModule: (state: 'loading' | 'ready') => void): Promise<FFmpegCore> {
    if (!core) {
        onModule('loading');
        core = startCore(onProgress).then(
            (loaded) => {
                onModule('ready');
                return loaded;
            },
            (error) => {
                core = null; // the next video tries again
                throw new ReadError('module', String(error));
            }
        );
    }
    return core;
}

/** Reads with FFmpeg. There can only be one open video. */
export async function openFfmpeg(
    file: File,
    signal: AbortSignal,
    onProgress: () => void,
    onModule: (state: 'loading' | 'ready') => void
): Promise<Reader> {
    const ffmpeg = await abortable(loadCore(onProgress, onModule), signal);
    current = file;
    onRead = onProgress;
    const result = ffmpeg._cs_open(file.size);
    if (result !== 0) throw new ReadError(errorCodes[result] ?? 'damaged', `cs_open: ${result}`);

    const { rotation, audioCodec, ...info } = JSON.parse(ffmpeg.UTF8ToString(ffmpeg._cs_info()));
    return {
        info: {
            duration: info.duration,
            width: info.width,
            height: info.height,
            codec: codecName(info.codec),
            fps: info.fps,
            audio: audioCodec && codecName(audioCodec),
            size: file.size,
            reader: 'ffmpeg',
        },
        async *canvases(times, width, height) {
            // FFmpeg's frames are not rotated yet
            const [rawWidth, rawHeight] = rotation % 180 ? [height, width] : [width, height];
            const raw = new OffscreenCanvas(rawWidth, rawHeight);
            const rawContext = raw.getContext('2d')!;
            const turned = rotation ? new OffscreenCanvas(width, height) : raw;
            const context = turned.getContext('2d')!;
            if (rotation) {
                context.translate(width / 2, height / 2);
                context.rotate((rotation * Math.PI) / 180);
            }
            for (const time of times) {
                const pointer = ffmpeg._cs_frame(time, rawWidth, rawHeight);
                if (ffmpeg.readError) throw new ReadError('gone', String(ffmpeg.readError));
                if (!pointer) throw new ReadError(errorCodes[ffmpeg._cs_error()] ?? 'damaged', 'no frame');
                const memory = ffmpeg.HEAPU8.buffer as ArrayBuffer;
                const pixels = new Uint8ClampedArray(memory, pointer, rawWidth * rawHeight * 4);
                rawContext.putImageData(new ImageData(pixels, rawWidth, rawHeight), 0, 0);
                if (rotation) context.drawImage(raw, -rawWidth / 2, -rawHeight / 2);
                yield turned;
            }
        },
        close: () => ffmpeg._cs_close(),
    };
}
