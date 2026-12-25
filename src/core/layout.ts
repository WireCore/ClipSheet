import type { Settings } from './settings';

export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface Layout {
    width: number;
    height: number;
    /** Factor for all pixel values of the settings */
    scale: number;
    header: Rect | null;
    /** Row by row */
    cells: Rect[];
    tooLarge: boolean;
    /** The grid does not fit the fixed size: cells outside of the image or too small to see anything */
    tooTight: boolean;
}

/** The image cannot be made in this size; `reason` as in `Layout` */
export class SizeError extends Error {
    reason: 'tooLarge' | 'tooTight';
    constructor(reason: SizeError['reason']) {
        super('size of the image');
        this.reason = reason;
    }
}

/** The width at which the pixel values of the settings are meant */
export const BASE_WIDTH = 820;
const HEADER_GAP = 12;
const MAX_SIDE = 16384;
const MAX_PIXELS = 268_000_000;
const MIN_CELL = 8;

export function cellRatio(s: Settings, aspect: number): number {
    const [cropW, cropH] = s.crop === 'auto' ? [aspect, 1] : s.crop.split(':').map(Number);
    const ratio = cropW! / cropH!;
    return Number.isFinite(ratio) && ratio > 0 ? ratio : 16 / 9;
}

/**
 * `aspect` is the display aspect ratio of the video. `headerHeight` is the whole height of the header at a width of
 * 820 px. The outer border takes space, so everything starts inside border and padding.
 */
export function layout(s: Settings, aspect: number, headerHeight: number): Layout {
    const width = s.fixedSize ? s.fixedWidth : s.width;
    const scale = width / BASE_WIDTH;
    const px = (value: number) => Math.round(value * scale);

    const ratio = cellRatio(s, aspect);

    const inset = px(s.padding + (s.border ? s.borderWidth : 0));
    const gap = px(s.gap);
    const contentW = width - 2 * inset;
    const header = s.header ? { x: inset, y: inset, w: contentW, h: px(headerHeight) } : null;
    const top = header ? inset + header.h + px(HEADER_GAP) : inset;

    const gapsW = gap * (s.cols - 1);
    const gapsH = gap * (s.rows - 1);
    // Room for one cell in a fixed size; a free size has as much height as the grid needs
    const roomH = s.fixedSize ? Math.floor((s.fixedHeight - inset - top - gapsH) / s.rows) : Infinity;
    const roomW = Math.floor((contentW - gapsW) / s.cols);
    const w = Math.max(1, Math.min(roomW, Math.floor(roomH * ratio)));
    const h = Math.max(1, Math.min(Math.round(w / ratio), roomH));

    const gridW = w * s.cols + gapsW;
    const gridH = h * s.rows + gapsH;
    const height = s.fixedSize ? s.fixedHeight : top + gridH + inset;
    const x = inset + Math.max(0, Math.floor((contentW - gridW) / 2));
    const y = top + Math.max(0, Math.floor((height - inset - top - gridH) / 2));
    // A fixed size centres header and grid as one block; in a free size there is nothing to move
    if (header) header.y += y - top;
    const cells = Array.from({ length: s.cols * s.rows }, (_, i) => ({
        x: x + (i % s.cols) * (w + gap),
        y: y + Math.floor(i / s.cols) * (h + gap),
        w,
        h,
    }));

    const tooLarge = width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS;
    const outside = x + gridW > width || y + gridH > height;
    const tooTight = s.fixedSize && (outside || w < MIN_CELL || h < MIN_CELL);
    return { width, height, scale, header, cells, tooLarge, tooTight };
}
