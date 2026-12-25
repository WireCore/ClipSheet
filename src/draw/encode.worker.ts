import { encode } from './encode';

/** One image at a time; `null` instead of a file means that it could not be encoded */
export interface ToEncode {
    bitmap: ImageBitmap;
    format: 'jpg' | 'png';
    quality: number;
}
export type FromEncoder = 'ready' | Blob | null;

const post = (message: FromEncoder) => self.postMessage(message);

self.onmessage = async ({ data: { bitmap, format, quality } }: MessageEvent<ToEncode>) => {
    let canvas: OffscreenCanvas | undefined;
    let result: Blob | null = null;
    try {
        canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        // The same as for the canvas of the sheet: once lost it stays lost
        canvas.addEventListener('contextlost', (event) => event.preventDefault());
        // In Chromium a bitmaprenderer needs more memory: it copies the pixels to encode them, and keeps them afterwards
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        // An empty image would be saved. Older browsers do not have it.
        if (ctx.isContextLost?.()) throw new Error('canvas lost');
        result = await encode(canvas, format, quality);
    } catch {
        // The page has one message for all reasons
    } finally {
        bitmap.close();
        if (canvas) canvas.width = canvas.height = 0;
    }
    post(result);
};
// The image did not arrive, for example for lack of memory
self.onmessageerror = () => post(null);

// Fails here if the browser lacks something, and then the page goes on without this worker
const test = new OffscreenCanvas(1, 1);
if (!test.getContext('2d') || !test.convertToBlob) throw new Error('unsupported');
post('ready');
