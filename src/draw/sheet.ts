import { clock } from '../core/format';
import { BASE_WIDTH, type Layout, type Rect } from '../core/layout';
import type { FontStyle, Pos9, Settings } from '../core/settings';
import { cssFont, nameStyle } from './fonts';

export interface SheetContent {
    name: string;
    meta: { label: string; value: string }[];
    text: { label: string; value: string } | null;
}
export interface Assets {
    image: ImageBitmap | null;
    logo: ImageBitmap | null;
}
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

// Text is laid out at a width of 820 px and scaled when it is drawn, so that lines break the same at every size.

interface Span {
    text: string;
    font: FontStyle;
    color: string;
}
/** `x` is the left end, `y` the baseline */
interface Piece extends Span {
    direction: 'ltr' | 'rtl';
    x: number;
    y: number;
    w: number;
}
interface Block {
    w: number;
    h: number;
    pieces: Piece[];
}

const LINE_HEIGHT = 1.4;
const ROW_GAP = 2;
const NAME_GAP = 16;
const META_GAP = 12;
const PLATE = 'rgba(0,0,0,.66)';

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefe\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;
const graphemes = new Intl.Segmenter();

/** Like dir="auto": the first letter decides, for all lines of a text */
const directionOf = (text: string) => (RTL.test(/\p{L}/u.exec(text)?.[0] ?? '') ? 'rtl' : 'ltr');

function setFont(ctx: Ctx, font: FontStyle, direction: 'ltr' | 'rtl') {
    ctx.font = cssFont(font);
    ctx.direction = direction;
    // Widths that do not depend on the scale
    ctx.textRendering = 'geometricPrecision';
}

/** Puts texts one after the other and breaks lines at spaces, and inside of words that are longer than a line */
function flow(ctx: Ctx, all: Span[], maxWidth: number, lineHeight = LINE_HEIGHT): Block {
    // Empty ones must not make the lines higher
    const spans = all.filter(({ text }) => text.trim());
    const size = Math.max(...spans.map(({ font }) => font.size));
    const pieces: Piece[] = [];
    let line = 0;
    let x = 0;
    let w = 0;
    ctx.save();
    for (const span of spans) {
        const direction = directionOf(span.text);
        setFont(ctx, span.font, direction);
        const width = (text: string) => ctx.measureText(text).width;
        let piece: Piece | null = null;
        const put = (part: string, glue: string) => {
            let text = piece ? piece.text + glue + part : part;
            let start = piece ? piece.x : x && x + width(' ');
            if (x > 0 && start + width(text) > maxWidth) {
                line++;
                piece = null;
                text = part;
                start = 0;
            }
            if (!piece) {
                // Half the height of capital letters below the middle of the line
                const y = size * ((line + 0.5) * lineHeight + 0.35);
                piece = { ...span, direction, x: start, y, w: 0 };
                pieces.push(piece);
            }
            piece.text = text;
            piece.w = width(text);
            x = start + piece.w;
            w = Math.max(w, x);
        };
        for (const word of span.text.split(/[ \t\r\n]+/).filter(Boolean)) {
            if (width(word) <= maxWidth) put(word, ' ');
            else [...graphemes.segment(word)].forEach(({ segment }, i) => put(segment, i ? '' : ' '));
        }
    }
    ctx.restore();
    // The first text decides for all: a value is to the left of its Arabic label
    if (spans[0] && directionOf(spans[0].text) === 'rtl') for (const piece of pieces) piece.x = w - piece.x - piece.w;
    return { w, h: pieces.length && (line + 1) * size * lineHeight, pieces };
}

function join(a: Block, b: Block, x: number, y: number): Block {
    if (!b.h) return a;
    const moved = b.pieces.map((piece) => ({ ...piece, x: piece.x + x, y: piece.y + y }));
    return { w: Math.max(a.w, x + b.w), h: Math.max(a.h, y + b.h), pieces: [...a.pieces, ...moved] };
}

const below = (a: Block) => a.h && a.h + ROW_GAP;

function headerText(ctx: Ctx, s: Settings, c: SheetContent, light: boolean): Block {
    const outside = s.padding + (s.border ? s.borderWidth : 0) + s.headerPadding + (s.headerBorder ? 1 : 0);
    const width = BASE_WIDTH - 2 * outside;
    const auto = autoColors(light);
    const color = s.fonts.value.color ?? auto.value;
    const pair = ({ label, value }: { label: string; value: string }) =>
        flow(
            ctx,
            [
                { text: label, font: s.fonts.label, color: s.fonts.label.color ?? auto.label },
                { text: value, font: s.fonts.value, color },
            ],
            width
        );

    const name = flow(ctx, [{ text: s.meta.name ? c.name : '', font: nameStyle(s), color }], width);
    let meta: Block = { w: 0, h: 0, pieces: [] };
    let x = 0;
    let y = 0;
    let total = 0;
    for (const item of c.meta.map(pair)) {
        if (x > 0 && x + item.w > width) {
            x = 0;
            y = below(meta);
        }
        meta = join(meta, item, x, y);
        x += item.w + META_GAP;
        total += item.w + META_GAP;
    }
    total -= META_GAP;

    // Name on the left and the rest on the right, or below each other if there is not enough room
    let all = join(name, meta, 0, below(name));
    if (name.w && meta.w && name.w + NAME_GAP + total <= width) {
        const h = Math.max(name.h, meta.h);
        const left = join({ w: 0, h, pieces: [] }, name, 0, (h - name.h) / 2);
        all = join(left, meta, width - total, (h - meta.h) / 2);
    }
    return c.text && s.textPlace === 'header' ? join(all, pair(c.text), 0, below(all)) : all;
}

/** The whole height of the header at a width of 820 px, for `layout()` */
export function measureHeader(ctx: Ctx, s: Settings, c: SheetContent): number {
    return Math.max(s.headerMinHeight, headerText(ctx, s, c, false).h) + 2 * s.headerPadding;
}

/** The colors of texts without one of their own, in the header and on the frames */
export const autoColors = (light: boolean) => ({
    label: light ? '#5A5A5A' : '#A8A8A8',
    value: light ? '#0A0A0A' : '#F4F4F4',
    stamp: '#FFFFFF',
});

/** The same for the free text on its dark plate */
export const PLATE_COLORS = { label: '#C8C8C8', value: '#F4F4F4' };

function isLight(hex: string): boolean {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
    return 0.3 * r + 0.59 * g + 0.11 * b > 140;
}

/** The header lies on a light background, which a picture can cover */
export const onLight = (s: Settings, picture: boolean) => isLight(s.background) && !(picture && s.imageOpacity > 60);

const inset = ({ x, y, w, h }: Rect, by: number): Rect => ({
    x: x + by,
    y: y + by,
    w: Math.max(0, w - 2 * by),
    h: Math.max(0, h - 2 * by),
});

/** Whole pixels, so that lines are sharp */
const lineWidth = (l: Layout, width: number) => Math.max(1, Math.round(width * l.scale));

/** The sheet inside its border */
const inside = (l: Layout, s: Settings): Rect =>
    inset({ x: 0, y: 0, w: l.width, h: l.height }, s.border ? lineWidth(l, s.borderWidth) : 0);

function place(pos: Pos9, box: Rect, w: number, h: number, offset: number): Rect {
    const x = { l: 0, c: 0.5, r: 1 }[pos[1] as 'l' | 'c' | 'r'];
    const y = { t: 0, m: 0.5, b: 1 }[pos[0] as 't' | 'm' | 'b'];
    return {
        x: box.x + offset + (box.w - 2 * offset - w) * x,
        y: box.y + offset + (box.h - 2 * offset - h) * y,
        w,
        h,
    };
}

function rounded(ctx: Ctx, { x, y, w, h }: Rect, radius: number) {
    ctx.roundRect(x, y, w, h, Math.max(0, radius));
}

/** A border inside of `box` */
function drawBorder(ctx: Ctx, box: Rect, width: number, color: string, radius = 0) {
    ctx.beginPath();
    rounded(ctx, box, radius);
    rounded(ctx, inset(box, width), radius - width);
    ctx.fillStyle = color;
    ctx.fill('evenodd');
}

/** Shadows as in CSS: never below the boxes themselves, even if those are transparent */
function drawShadows(
    ctx: Ctx,
    l: Layout,
    boxes: Rect[],
    shadow: { x: number; y: number; blur: number; opacity: number },
    radius = 0
) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, l.width, l.height);
    for (const box of boxes) rounded(ctx, box, radius);
    ctx.clip('evenodd');
    // The boxes are drawn beside the canvas, so that only their shadows can be seen
    ctx.shadowColor = `rgba(0,0,0,${shadow.opacity})`;
    ctx.shadowBlur = shadow.blur * l.scale;
    ctx.shadowOffsetX = shadow.x * l.scale + 2 * l.width;
    ctx.shadowOffsetY = shadow.y * l.scale;
    for (const box of boxes) {
        ctx.beginPath();
        rounded(ctx, { ...box, x: box.x - 2 * l.width }, radius);
        ctx.fill();
    }
    ctx.restore();
}

function drawText(ctx: Ctx, { pieces }: Block, x: number, y: number, scale: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.textAlign = 'left';
    for (const piece of pieces) {
        setFont(ctx, piece.font, piece.direction);
        ctx.fillStyle = piece.color;
        // Shadows are not scaled with the rest
        ctx.shadowColor = piece.font.shadow ? 'rgba(0,0,0,.8)' : 'transparent';
        ctx.shadowOffsetX = ctx.shadowOffsetY = scale;
        ctx.shadowBlur = 2 * scale;
        ctx.fillText(piece.text, piece.x, piece.y);
    }
    ctx.restore();
}

/** Text on a dark plate; paddings, radius and offset are multiplied by `scale` */
function drawPlate(
    ctx: Ctx,
    text: Block,
    pos: Pos9,
    box: Rect,
    scale: number,
    plate: { offset: number; x: number; y: number; radius: number }
) {
    const w = (text.w + 2 * plate.x) * scale;
    const h = (text.h + 2 * plate.y) * scale;
    const at = place(pos, box, w, h, plate.offset * scale);
    ctx.beginPath();
    rounded(ctx, at, plate.radius * scale);
    ctx.fillStyle = PLATE;
    ctx.fill();
    drawText(ctx, text, at.x + plate.x * scale, at.y + plate.y * scale, scale);
}

function drawImage(ctx: Ctx, l: Layout, s: Settings, image: ImageBitmap) {
    const box = inside(l, s);
    const [x, y] = [box.w / image.width, box.h / image.height];
    // A tile is as wide as 30 % of the sheet
    const zoom = { cover: Math.max(x, y), contain: Math.min(x, y), repeat: 0.3 * x }[s.imageFit];
    const at = place(s.imagePos, box, image.width * zoom, image.height * zoom, 0);
    ctx.save();
    ctx.globalAlpha = s.imageOpacity / 100;
    ctx.imageSmoothingQuality = 'high';
    ctx.beginPath();
    rounded(ctx, box, 0);
    ctx.clip();
    if (s.imageFit === 'repeat') {
        const pattern = ctx.createPattern(image, 'repeat')!;
        pattern.setTransform({ a: zoom, d: zoom, e: at.x, f: at.y });
        ctx.fillStyle = pattern;
        ctx.fill();
    } else ctx.drawImage(image, at.x, at.y, at.w, at.h);
    ctx.restore();
}

/**
 * Background, image, header and the shadows of all frames: drawn with the frames, the shadow of one would fall on its
 * neighbours, depending on their order.
 */
export function drawBase(ctx: Ctx, l: Layout, s: Settings, c: SheetContent, a: Assets): void {
    ctx.save();
    ctx.fillStyle = s.background;
    ctx.fillRect(0, 0, l.width, l.height);
    const image = s.image ? a.image : null;
    if (image) drawImage(ctx, l, s, image);

    if (l.header) {
        const { x, y, w, h } = l.header;
        const light = onLight(s, !!image);
        if (s.headerShadow) drawShadows(ctx, l, [l.header], { x: 0, y: 4, blur: 12, opacity: 0.5 });
        ctx.globalAlpha = s.headerOpacity / 100;
        ctx.fillStyle = s.headerColor;
        ctx.fillRect(x, y, w, h);
        ctx.globalAlpha = 1;
        if (s.headerBorder) drawBorder(ctx, l.header, lineWidth(l, 1), autoColors(light).label);
        const text = headerText(ctx, s, c, light);
        const left = (s.headerPadding + (s.headerBorder ? 1 : 0)) * l.scale;
        drawText(ctx, text, x + left, y + (h - text.h * l.scale) / 2, l.scale);
    }

    if (s.frameShadow) {
        const offset = s.frameShadowOffset;
        const shadow = { x: offset, y: offset, blur: offset + 4, opacity: s.frameShadowOpacity / 100 };
        drawShadows(ctx, l, l.cells, shadow, s.radius * l.scale);
    }
    ctx.restore();
}

/** One frame with its border and time stamp. The caller closes the bitmap. */
export function drawFrame(ctx: Ctx, l: Layout, s: Settings, index: number, bitmap: ImageBitmap, time: number): void {
    const cell = l.cells[index]!;
    const border = s.frameBorder ? lineWidth(l, s.frameBorderWidth) : 0;
    const box = inset(cell, border);
    const radius = s.radius * l.scale;
    ctx.save();
    if (border) drawBorder(ctx, cell, border, s.frameBorderColor, radius);
    ctx.beginPath();
    rounded(ctx, box, radius - border);
    ctx.clip();

    const zoom = Math.max(box.w / bitmap.width, box.h / bitmap.height);
    const [w, h] = [box.w / zoom, box.h / zoom];
    ctx.globalAlpha = s.frameOpacity / 100;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, (bitmap.width - w) / 2, (bitmap.height - h) / 2, w, h, box.x, box.y, box.w, box.h);
    ctx.globalAlpha = 1;

    if (s.stamp) {
        // Smaller in narrow columns: 7.6 / cols % of the width inside the padding, for a size of 11
        const room = BASE_WIDTH - 2 * (s.padding + (s.border ? s.borderWidth : 0));
        const { stamp } = s.fonts;
        const size = Math.min(stamp.size, ((7.6 / s.cols) * stamp.size * room) / 11 / 100);
        const span = { text: clock(time), font: { ...stamp, size }, color: stamp.color ?? autoColors(false).stamp };
        const text = flow(ctx, [span], Infinity, 1.35);
        const plate = { offset: s.stampOffset, x: 4, y: 1, radius: 3 };
        // The cells of a fixed size can be narrower than the time
        const fit = box.w / (text.w + 2 * (plate.x + plate.offset));
        drawPlate(ctx, text, s.stampPos, box, Math.min(l.scale, fit), plate);
    }
    ctx.restore();
}

/** Border, free text and logo, which lie above the frames */
export function drawTop(ctx: Ctx, l: Layout, s: Settings, c: SheetContent, a: Assets): void {
    ctx.save();
    const box = inside(l, s);
    const sheet = { x: 0, y: 0, w: l.width, h: l.height };
    if (s.border) drawBorder(ctx, sheet, lineWidth(l, s.borderWidth), s.borderColor);
    if (c.text && s.textPlace === 'free') {
        const { label, value } = s.fonts;
        const spans = [
            { text: c.text.label, font: label, color: label.color ?? PLATE_COLORS.label },
            { text: c.text.value, font: value, color: value.color ?? PLATE_COLORS.value },
        ];
        const text = flow(ctx, spans, (0.8 * box.w) / l.scale);
        const plate = { offset: Math.max(12, s.padding + 8), x: 8, y: 4, radius: 4 };
        if (text.w) drawPlate(ctx, text, s.textPos, box, l.scale, plate);
    }
    if (s.logo && a.logo) {
        const w = (box.w * s.logoSize) / 100;
        const at = place(s.logoPos, box, w, (w * a.logo.height) / a.logo.width, (s.padding + 10) * l.scale);
        ctx.globalAlpha = s.logoOpacity / 100;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(a.logo, at.x, at.y, at.w, at.h);
    }
    ctx.restore();
}
