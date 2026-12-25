import { strip } from '../core/strip';

/** The image file without metadata; `quality` is 30 to 100 and only matters for JPG */
export async function encode(canvas: OffscreenCanvas, format: 'jpg' | 'png', quality: number): Promise<Blob> {
    const type = format === 'jpg' ? 'image/jpeg' : 'image/png';
    const blob = await canvas.convertToBlob({ type, quality: quality / 100 });
    return new Blob([strip(new Uint8Array(await blob.arrayBuffer()))], { type });
}
