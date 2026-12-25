import { kept } from '../core/kept';
import { abortable } from './abortable';
import workerUrl from './engine.worker.ts?worker&url';
import wasmUrl from './ffmpeg-core/ffmpeg-core.wasm?url';
import {
    ReadError,
    type Engine,
    type Frame,
    type FromWorker,
    type Request,
    type ToWorker,
    type VideoInfo,
} from './types';

type Answer = VideoInfo | Frame | null;

/** How long an aborted request may keep the worker busy before the worker is replaced */
const STOP_TIME = 2000;

export function createEngine(): Engine {
    return startEngine(startWorker, 60_000);
}

export const workerFile = () => new URL(workerUrl, import.meta.url).href;

/** The compiled FFmpeg core, once a worker has loaded it, so that the ones after it need no connection */
let wasm: WebAssembly.Module | null = null;

/**
 * A worker with a normal URL would ignore the Content-Security-Policy of the page's <meta> tag; one with a blob: URL
 * inherits it.
 */
export function startWorker(): Worker {
    const code = kept(workerFile()) ?? `import ${JSON.stringify(workerFile())}`;
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    const worker = new Worker(url, { type: 'module' });
    // It has been loaded once the worker says something or failed
    for (const event of ['message', 'error'])
        worker.addEventListener(event, () => URL.revokeObjectURL(url), { once: true });
    worker.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
        if (data.type === 'wasm') wasm = data.wasm;
    });
    const core = wasm ?? new URL(wasmUrl, import.meta.url).href;
    worker.postMessage({ type: 'wasm', wasm: core } satisfies ToWorker);
    return worker;
}

/** Exported for tests, which need their own workers and a shorter timeout (milliseconds without progress) */
export function startEngine(createWorker: () => Worker, timeout: number): Engine {
    const listeners: ((state: 'loading' | 'ready') => void)[] = [];
    let worker: Worker | null = null;
    let waiting: { resolve(answer: Answer): void; reject(error: Error): void } | null = null;
    let timer: ReturnType<typeof setTimeout>;
    let last: Promise<unknown> = Promise.resolve();

    function answer(settle: (request: NonNullable<typeof waiting>) => void) {
        clearTimeout(timer);
        if (waiting) settle(waiting);
        waiting = null;
    }

    /** The next request starts a new worker */
    function dropWorker(error: ReadError) {
        worker?.terminate();
        worker = null;
        answer(({ reject }) => reject(error));
    }

    function restartTimer() {
        clearTimeout(timer);
        if (waiting) timer = setTimeout(() => dropWorker(new ReadError('timeout')), timeout);
    }

    function launch() {
        const launched = createWorker();
        let started = false;
        launched.onmessage = ({ data }: MessageEvent<FromWorker>) => {
            if (launched !== worker) return;
            switch (data.type) {
                case 'started':
                    started = true;
                    return restartTimer();
                case 'module':
                    listeners.forEach((callback) => callback(data.state));
                    return restartTimer();
                case 'progress':
                    return restartTimer();
                case 'value':
                    return answer(({ resolve }) => resolve(data.value));
                case 'done':
                    return answer(({ resolve }) => resolve(null));
                case 'error': {
                    const error = new ReadError(data.code, data.message);
                    // After a trap the memory of the core is in an unknown state
                    return data.code === 'crashed' ? dropWorker(error) : answer(({ reject }) => reject(error));
                }
            }
        };
        launched.onerror = (event) => {
            event.preventDefault();
            if (launched === worker) dropWorker(new ReadError(started ? 'crashed' : 'module', event.message));
        };
        return launched;
    }

    function ask(message: ToWorker): Promise<Answer> {
        return new Promise((resolve, reject) => {
            waiting = { resolve, reject };
            try {
                worker ??= launch();
            } catch (error) {
                return dropWorker(new ReadError('crashed', String(error)));
            }
            worker.postMessage(message);
            restartTimer();
        });
    }

    /** Resolves when the worker is free again. `pending` is the answer that it still owes. */
    async function stop(pending: Promise<Answer> | null) {
        worker?.postMessage({ type: 'cancel' } satisfies ToWorker);
        if (!pending) return;
        const giveUp = setTimeout(() => dropWorker(new ReadError('timeout')), STOP_TIME);
        const undelivered = await pending.catch(() => null);
        clearTimeout(giveUp);
        if (undelivered && 'bitmap' in undelivered) undelivered.bitmap.close();
    }

    async function* run(request: Request, signal?: AbortSignal): AsyncGenerator<NonNullable<Answer>> {
        const before = last;
        let release!: (when: Promise<unknown>) => void;
        last = new Promise((resolve) => (release = resolve));
        try {
            await abortable(before, signal);
        } catch (error) {
            release(before);
            throw error;
        }

        let pending: Promise<Answer> | null = null;
        let ended = false;
        const end = () => {
            if (!ended) release(stop(pending));
            ended = true;
        };
        // Right away, because the caller may never ask for another frame after aborting
        signal?.addEventListener('abort', end);
        try {
            pending = ask(request);
            const own = worker;
            for (;;) {
                const value = await abortable(pending, signal);
                pending = null;
                if (!value) return;
                yield value;
                signal?.throwIfAborted();
                if (worker !== own) throw new ReadError('crashed');
                pending = ask({ type: 'next' });
            }
        } finally {
            signal?.removeEventListener('abort', end);
            end();
        }
    }

    return {
        async probe(file, signal) {
            const steps = run({ type: 'probe', file }, signal);
            const { value } = await steps.next();
            await steps.return(undefined);
            return value as VideoInfo;
        },
        frames: (file, request, signal) => run({ type: 'frames', file, request }, signal) as AsyncGenerator<Frame>,
        onModule: (callback) => void listeners.push(callback),
    };
}
