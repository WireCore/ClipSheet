import { layout } from '../core/layout';
import type { Settings } from '../core/settings';
import { frameRequest } from '../core/times';
import type { Engine } from '../engine/types';
import type { Video } from '../store/videos';
import { sheetContent } from './content';
import { encode } from './encode';
import { loadFonts } from './fonts';
import { drawBase, drawFrame, drawTop, measureHeader, type Assets } from './sheet';

/**
 * Draws the sheet of a video that has been probed, at full size. With `s.singles` every frame is also an image of its
 * own, in the size of the video and without time stamp or border.
 */
export async function exportSheet(
    engine: Engine,
    v: Video,
    s: Settings,
    a: Assets,
    onFrame: (done: number) => void,
    signal: AbortSignal
): Promise<{ sheet: Blob; singles: { index: number; time: number; blob: Blob }[] }> {
    const info = v.info!;
    const content = sheetContent({ file: v.file, info }, s);
    await loadFonts(s, JSON.stringify(content));
    const measure = new OffscreenCanvas(1, 1).getContext('2d')!;
    const l = layout(s, info.width / info.height, measureHeader(measure, s, content));
    const { w, h } = l.cells[0]!;
    const zoom = s.singles ? 1 : Math.min(1, Math.max(w / info.width, h / info.height));
    const request = frameRequest(info, s, v.overrides, zoom);

    const canvas = new OffscreenCanvas(l.width, l.height);
    // Otherwise the browser would restore a lost canvas empty, and an empty image would be saved
    canvas.addEventListener('contextlost', (event) => event.preventDefault());
    const single = new OffscreenCanvas(1, 1);
    const singles: { index: number; time: number; blob: Blob }[] = [];
    try {
        const ctx = canvas.getContext('2d')!;
        drawBase(ctx, l, s, content, a);
        let done = 0;
        for await (const { index, time, bitmap } of engine.frames(v.file, request, signal)) {
            try {
                drawFrame(ctx, l, s, index, bitmap, time);
                if (s.singles) {
                    single.width = bitmap.width;
                    single.height = bitmap.height;
                    single.getContext('2d')!.drawImage(bitmap, 0, 0);
                }
            } finally {
                bitmap.close();
            }
            if (s.singles) singles.push({ index, time, blob: await encode(single, s.format, s.quality) });
            onFrame(++done);
        }
        drawTop(ctx, l, s, content, a);
        signal.throwIfAborted();
        // Older browsers do not have it
        if (ctx.isContextLost?.()) throw new Error('canvas lost');
        const sheet = await encode(canvas, s.format, s.quality);
        signal.throwIfAborted();
        return { sheet, singles: singles.sort((one, other) => one.index - other.index) };
    } finally {
        // Up to 1 GB, which would otherwise stay until the next garbage collection
        canvas.width = canvas.height = single.width = single.height = 0;
    }
}
