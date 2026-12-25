import { layout } from '../../../src/core/layout';
import { DEFAULTS, type Settings } from '../../../src/core/settings';
import { strip } from '../../../src/core/strip';
import { encode } from '../../../src/draw/encode';
import { encodeAway } from '../../../src/draw/encoder';
import { loadFonts } from '../../../src/draw/fonts';
import { drawBase, drawFrame, drawTop, measureHeader, type SheetContent } from '../../../src/draw/sheet';

export interface Scene {
    settings?: Partial<Settings>;
    content?: Partial<SheetContent>;
    /** Size of the frames */
    frame?: [number, number];
    /** Order in which the frames are drawn; default: each one once */
    order?: readonly number[];
}

const CONTENT: SheetContent = {
    name: 'Coast_Day1.mkv',
    meta: [
        { label: 'Duration', value: '47:12' },
        { label: 'Resolution', value: '1920 × 1080' },
        { label: 'Codec', value: 'H.264' },
        { label: 'Size', value: '2.8 GB' },
    ],
    text: null,
};

function picture(width: number, height: number, draw: (ctx: OffscreenCanvasRenderingContext2D) => void) {
    const canvas = new OffscreenCanvas(width, height);
    draw(canvas.getContext('2d')!);
    return canvas.transferToImageBitmap();
}

/** Five pictures in turn. The frame shows a wrong crop, the circle a distortion. */
function synthetic(index: number, [width, height]: [number, number]) {
    const [back, front] = [
        ['#24507A', '#F2C14E'],
        ['#F3C9B0', '#5B5A68'],
        ['#1D2B24', '#7FB069'],
        ['#E9E9E7', '#B23A48'],
        ['#6A4C93', '#8AC6D0'],
    ][index % 5] as [string, string];
    return picture(width, height, (ctx) => {
        ctx.fillStyle = back;
        ctx.fillRect(0, 0, width, height);
        ctx.strokeStyle = ctx.fillStyle = front;
        ctx.lineWidth = 8;
        ctx.strokeRect(4, 4, width - 8, height - 8);
        ctx.beginPath();
        ctx.arc(width / 2, height / 2, Math.min(width, height) * 0.3, 0, 7);
        ctx.fill();
    });
}

const background = () =>
    picture(300, 200, (ctx) => {
        ctx.fillStyle = '#3A6EA5';
        ctx.fillRect(0, 0, 300, 200);
        ctx.fillStyle = '#C0D6DF';
        ctx.fillRect(0, 0, 150, 100);
    });

const logo = () =>
    picture(240, 80, (ctx) => {
        ctx.fillStyle = '#FFFFFF';
        ctx.arc(40, 40, 30, 0, 7);
        ctx.fill();
        ctx.fillRect(90, 25, 140, 30);
    });

async function draw({ settings, content, frame = [320, 180], order }: Scene) {
    const s: Settings = { ...DEFAULTS, ...settings };
    const c = { ...CONTENT, ...content };
    await loadFonts(s, JSON.stringify(c));
    const measure = new OffscreenCanvas(1, 1).getContext('2d')!;
    const l = layout(s, frame[0] / frame[1], measureHeader(measure, s, c));
    const canvas = new OffscreenCanvas(l.width, l.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const assets = { image: s.image ? background() : null, logo: s.logo ? logo() : null };
    drawBase(ctx, l, s, c, assets);
    for (const index of order ?? l.cells.keys()) {
        const bitmap = synthetic(index, frame);
        drawFrame(ctx, l, s, index, bitmap, 71 + index * 141.6);
        if (!bitmap.width) throw new Error('drawFrame closed the bitmap');
        bitmap.close();
    }
    drawTop(ctx, l, s, c, assets);
    return { canvas, ctx, l };
}

const api = {
    /** The bytes of the file */
    async png(scene: Scene) {
        const blob = await encode((await draw(scene)).canvas, 'png', 100);
        return [...new Uint8Array(await blob.arrayBuffer())];
    },
    async layout(scene: Scene) {
        return (await draw(scene)).l;
    },
    /** Colours of single pixels as #rrggbb */
    async pixels(scene: Scene, points: [number, number][]) {
        const { ctx } = await draw(scene);
        return points.map(([x, y]) => {
            const [r, g, b] = ctx.getImageData(x, y, 1, 1).data;
            return `#${[r, g, b].map((value) => value!.toString(16).padStart(2, '0')).join('')}`;
        });
    },
    /** Number of different pixel values in a part of the sheet */
    async colors(scene: Scene, area: [number, number, number, number]) {
        const { ctx } = await draw(scene);
        return new Set(new Uint32Array(ctx.getImageData(...area).data.buffer)).size;
    },
    /** Number of pixels in a part of the sheet that are not black */
    async ink(scene: Scene, area: [number, number, number, number]) {
        const { ctx } = await draw(scene);
        return new Uint32Array(ctx.getImageData(...area).data.buffer).filter((value) => value !== 0xff000000).length;
    },
    async same(a: Scene, b: Scene) {
        const [one, two] = [await draw(a), await draw(b)].map(
            ({ ctx, l }) => new Uint32Array(ctx.getImageData(0, 0, l.width, l.height).data.buffer)
        );
        return one!.length === two!.length && one!.every((value, i) => value === two![i]);
    },
    async encode(format: 'jpg' | 'png', quality: number) {
        const { canvas } = await draw({ settings: { fixedSize: true, fixedWidth: 400, fixedHeight: 300 } });
        const blob = await encode(canvas, format, quality);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const { width, height } = await createImageBitmap(blob);
        return { type: blob.type, size: blob.size, clean: strip(bytes).length === bytes.length, width, height };
    },
    /** Encodes the same picture in the page and in the worker, and compares the files and their pixels */
    async encodeBoth(format: 'jpg' | 'png', quality: number) {
        const paint = () => {
            const canvas = new OffscreenCanvas(301, 203);
            const ctx = canvas.getContext('2d')!;
            const colors = ctx.createLinearGradient(0, 0, 301, 203);
            colors.addColorStop(0, 'rgba(255, 0, 40, 0.1)');
            colors.addColorStop(0.5, 'rgba(20, 200, 90, 0.6)');
            colors.addColorStop(1, 'rgb(10, 30, 255)');
            ctx.fillStyle = colors;
            ctx.fillRect(0, 20, 301, 203);
            return canvas;
        };
        const pixels = async (blob: Blob) => {
            const image = await createImageBitmap(blob);
            const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
            ctx.drawImage(image, 0, 0);
            return [image.width, image.height, ...ctx.getImageData(0, 0, image.width, image.height).data].join();
        };
        const here = await encode(paint(), format, quality);
        // The page encodes itself until the worker is ready
        const { convertToBlob } = OffscreenCanvas.prototype;
        let inPage = true;
        OffscreenCanvas.prototype.convertToBlob = function (options) {
            inPage = true;
            return convertToBlob.call(this, options);
        };
        let away = here;
        for (const end = performance.now() + 10_000; inPage && performance.now() < end;) {
            await new Promise((resolve) => setTimeout(resolve, 50));
            inPage = false;
            away = await encodeAway(paint(), format, quality);
        }
        OffscreenCanvas.prototype.convertToBlob = convertToBlob;
        const [a, b] = await Promise.all([here, away].map(async (blob) => new Uint8Array(await blob.arrayBuffer())));
        return {
            inPage,
            type: away.type,
            clean: strip(b!).length === b!.length,
            sameBytes: a!.join() === b!.join(),
            samePixels: (await pixels(here)) === (await pixels(away)),
        };
    },
    async encodeSize(width: number, height: number) {
        const canvas = new OffscreenCanvas(width, height);
        canvas.getContext('2d');
        return encode(canvas, 'png', 100).then(
            () => 'encoded',
            () => 'rejected'
        );
    },
    loadFonts: (settings: Partial<Settings>, text: string) => loadFonts({ ...DEFAULTS, ...settings }, text),
    /** Families that are loaded, one entry per file */
    loaded: () =>
        [...document.fonts].filter(({ status }) => status === 'loaded').map(({ family }) => family.replace(/"/g, '')),
};

declare global {
    interface Window {
        drawing: typeof api;
    }
}
window.drawing = api;
