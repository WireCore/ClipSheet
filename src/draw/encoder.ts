import { startKept } from '../core/kept';
import { encode } from './encode';
import workerUrl from './encode.worker.ts?worker&url';
import type { FromEncoder, ToEncode } from './encode.worker';

/** The largest image takes about 10 s as PNG. Only a worker that the browser has stopped silently needs the limit. */
const TIMEOUT = 180_000;

export const encoderFile = () => new URL(workerUrl, import.meta.url).href;

let worker: Worker | null = null;
let ready = false;
/** Ends the encoding that is running */
let settle: ((blob: Blob | null) => void) | null = null;

function drop() {
    worker?.terminate();
    worker = null;
    ready = false;
    settle?.(null);
}

/** Starts the worker, so that it is ready when the first image is */
export function startEncoder(): void {
    if (worker || !OffscreenCanvas.prototype.transferToImageBitmap) return;
    try {
        const started = startKept(encoderFile());
        worker = started;
        started.onmessage = ({ data }: MessageEvent<FromEncoder>) => {
            if (data === 'ready') ready = true;
            else settle?.(data);
        };
        started.onerror = started.onmessageerror = (event: Event) => {
            event.preventDefault();
            if (started === worker) drop();
        };
    } catch {
        // Then the page encodes
    }
}

/**
 * Like `encode`, but in a worker, because Chromium lets a page encode only when it is idle, which costs a second per
 * image in a hidden tab. The canvas is empty afterwards. One image at a time.
 */
export async function encodeAway(canvas: OffscreenCanvas, format: 'jpg' | 'png', quality: number): Promise<Blob> {
    startEncoder();
    if (!ready) return encode(canvas, format, quality);
    const bitmap = canvas.transferToImageBitmap();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        const blob = await new Promise<Blob | null>((resolve) => {
            settle = resolve;
            timer = setTimeout(drop, TIMEOUT);
            worker!.postMessage({ bitmap, format, quality } satisfies ToEncode, [bitmap]);
        });
        if (!blob) throw new Error('image not encoded');
        return blob;
    } finally {
        clearTimeout(timer);
        settle = null;
        // Only still there if it could not be sent
        bitmap.close();
    }
}
