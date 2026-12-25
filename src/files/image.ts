import { encode } from '../draw/encode';

export type ImageErrorCode = 'unreadable' | 'tooLarge';
export class ImageError extends Error {
    code: ImageErrorCode;
    constructor(code: ImageErrorCode) {
        super(code);
        this.code = code;
    }
}

const MAX_SIDE = 3840;
/** Above what cameras make; decoded, every megapixel takes 4 MB */
const MAX_PIXELS = 120e6;

/** Any picture that the browser can show, drawn anew as a PNG: upright, not too large and without metadata */
export async function importImage(file: Blob): Promise<Blob> {
    // Unlike createImageBitmap, this also takes SVG, which can neither run scripts nor load anything in there
    const image = new Image();
    const url = URL.createObjectURL(file);
    const canvas = new OffscreenCanvas(0, 0);
    try {
        await new Promise((resolve, reject) => {
            image.onload = resolve;
            image.onerror = reject;
            image.src = url;
        });
        const { naturalWidth: width, naturalHeight: height } = image;
        const vector = file.type === 'image/svg+xml';
        // Checked before the pixels are decoded
        if (!vector && width * height > MAX_PIXELS) throw new ImageError('tooLarge');
        await image.decode();
        const zoom = MAX_SIDE / Math.max(width, height);
        const side = (length: number) => Math.max(1, Math.round(length * (vector ? zoom : Math.min(1, zoom))));
        canvas.width = side(width);
        canvas.height = side(height);
        const ctx = canvas.getContext('2d')!;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        return await encode(canvas, 'png', 100);
    } catch (error) {
        throw error instanceof ImageError ? error : new ImageError('unreadable');
    } finally {
        // Up to 59 MB, which would otherwise stay until the next garbage collection
        canvas.width = canvas.height = 0;
        URL.revokeObjectURL(url);
    }
}
