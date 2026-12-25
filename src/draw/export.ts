import { layout, SizeError, type Rect } from '../core/layout';
import type { Settings } from '../core/settings';
import { frameRequest } from '../core/times';
import type { Engine } from '../engine/types';
import type { Lang } from '../i18n';
import type { Video } from '../store/videos';
import { sheetContent } from './content';
import { encode } from './encode';
import { encodeAway, startEncoder } from './encoder';
import { requireFonts } from './fonts';
import { drawBase, drawFrame, drawTop, measureHeader, type Assets } from './sheet';

/**
 * Draws the sheet of a video that has been probed, at full size. The canvas takes up to 1 GB, so whoever gets it has to
 * set its size to 0 in the end. `onBitmap` gets every frame, in the size of the video with `s.singles`. The next frame is
 * read when `onFrame` and `onBitmap` are done.
 */
export async function drawSheet(
    engine: Engine,
    v: Video,
    s: Settings,
    a: Assets,
    locale: Lang,
    onFrame: (done: number) => unknown,
    signal: AbortSignal,
    onBitmap?: (index: number, bitmap: ImageBitmap) => Promise<void>
): Promise<{ canvas: OffscreenCanvas; cells: Rect[] }> {
    const info = v.info!;
    const content = sheetContent({ file: v.file, info }, s, locale);
    await requireFonts(s, JSON.stringify(content), signal);
    const measure = new OffscreenCanvas(1, 1).getContext('2d')!;
    const l = layout(s, info.width / info.height, measureHeader(measure, s, content));
    // For a single video saving is locked
    if (l.tooLarge || l.tooTight) throw new SizeError(l.tooLarge ? 'tooLarge' : 'tooTight');
    const { w, h } = l.cells[0]!;
    const zoom = s.singles ? 1 : Math.min(1, Math.max(w / info.width, h / info.height));
    const request = frameRequest(info, s, v.overrides, zoom);

    const canvas = new OffscreenCanvas(l.width, l.height);
    // Otherwise the browser would restore a lost canvas empty, and an empty image would be saved
    canvas.addEventListener('contextlost', (event) => event.preventDefault());
    try {
        const ctx = canvas.getContext('2d')!;
        drawBase(ctx, l, s, content, a);
        let done = 0;
        for await (const { index, time, bitmap } of engine.frames(v.file, request, signal)) {
            try {
                drawFrame(ctx, l, s, index, bitmap, time);
                await onBitmap?.(index, bitmap);
            } finally {
                bitmap.close();
            }
            await onFrame(++done);
        }
        drawTop(ctx, l, s, content, a);
        signal.throwIfAborted();
        return { canvas, cells: l.cells };
    } catch (error) {
        canvas.width = canvas.height = 0;
        throw error;
    }
}

/** The file of a drawn sheet. With `encodeAway`, the canvas is empty afterwards. */
export async function encodeSheet(
    canvas: OffscreenCanvas,
    format: Settings['format'],
    quality: number,
    by = encode
): Promise<Blob> {
    // Older browsers do not have it
    if (canvas.getContext('2d')!.isContextLost?.()) throw new Error('canvas lost');
    return by(canvas, format, quality);
}

/**
 * The file of a video. With `s.singles`, `onSingle` gets every frame as an image of its own, in the size of the video and
 * without time stamp or border, as soon as it is read.
 */
export async function exportSheet(
    engine: Engine,
    v: Video,
    s: Settings,
    a: Assets,
    locale: Lang,
    onFrame: (done: number) => unknown,
    onSingle: (index: number, blob: Blob) => Promise<unknown>,
    signal: AbortSignal
): Promise<Blob> {
    startEncoder();
    const single = new OffscreenCanvas(1, 1);
    const encodeSingle = async (index: number, bitmap: ImageBitmap) => {
        single.width = bitmap.width;
        single.height = bitmap.height;
        single.getContext('2d')!.drawImage(bitmap, 0, 0);
        bitmap.close();
        await onSingle(index, await encodeAway(single, s.format, s.quality));
    };
    let canvas: OffscreenCanvas | null = null;
    try {
        ({ canvas } = await drawSheet(engine, v, s, a, locale, onFrame, signal, s.singles ? encodeSingle : undefined));
        return await encodeSheet(canvas, s.format, s.quality, encodeAway);
    } finally {
        // They would otherwise stay until the next garbage collection
        single.width = single.height = 0;
        if (canvas) canvas.width = canvas.height = 0;
    }
}
