import { describe, expect, it } from 'vitest';
import { layout, type Layout, type Rect } from '../../src/core/layout';
import { DEFAULTS, LIMITS, SIZES, type Settings } from '../../src/core/settings';

const make = (patch: Partial<Settings>, aspect = 16 / 9, headerHeight = 0) =>
    layout({ ...DEFAULTS, ...patch }, aspect, headerHeight);
const rects = (l: Layout): Rect[] => (l.header ? [l.header, ...l.cells] : l.cells);

/** Integers, equal cells, rows aligned, nothing over the inset */
function check(l: Layout, inset: number) {
    const first = l.cells[0]!;
    for (const r of rects(l)) {
        for (const v of [r.x, r.y, r.w, r.h]) expect(Number.isInteger(v)).toBe(true);
        expect(r.x).toBeGreaterThanOrEqual(inset);
        expect(r.y).toBeGreaterThanOrEqual(inset);
        expect(r.x + r.w).toBeLessThanOrEqual(l.width - inset);
        expect(r.y + r.h).toBeLessThanOrEqual(l.height - inset);
    }
    for (const c of l.cells) expect(c).toMatchObject({ w: first.w, h: first.h });
}

describe('layout', () => {
    it('follows the grid in free size', () => {
        const l = make({ header: false });
        expect(l.width).toBe(1920);
        expect(l.scale).toBe(1920 / 820);
        expect(l.header).toBeNull();
        expect(l.cells).toHaveLength(20);
        expect(l.cells[1]!.x).toBeGreaterThan(l.cells[0]!.x);
        expect(l.cells[4]!.y).toBeGreaterThan(l.cells[0]!.y);
        const last = l.cells[19]!;
        expect(l.height).toBe(last.y + last.h + l.cells[0]!.y);
        expect(l.tooLarge).toBe(false);
        check(l, 33); // padding 14 at 1920 px
    });

    it('ignores the header height without a header', () => {
        expect(make({ header: false }, 16 / 9, 40)).toEqual(make({ header: false }));
    });

    it('puts the header above the grid, 12 px apart', () => {
        const l = make({ width: 3840 }, 16 / 9, 41);
        const scale = 3840 / 820;
        const inset = Math.round(14 * scale);
        expect(l.header).toEqual({ x: inset, y: inset, w: 3840 - 2 * inset, h: Math.round(41 * scale) });
        expect(l.cells[0]!.y).toBe(inset + l.header!.h + Math.round(12 * scale));
        check(l, inset);
    });

    it('lets the outer border take space', () => {
        const l = make({ border: true, borderWidth: 6 });
        expect(l.cells[0]!.x).toBeGreaterThanOrEqual(Math.round(20 * l.scale));
        expect(l.cells[0]!.w).toBeLessThan(make({}).cells[0]!.w);
    });

    it('keeps a fixed size and centres header and grid as one block', () => {
        const fixed = { fixedSize: true, fixedWidth: 2480, fixedHeight: 3508 };
        const tall = make(fixed, 16 / 9, 40);
        expect(tall).toMatchObject({ width: 2480, height: 3508, tooLarge: false });
        check(tall, 42);
        expect(tall.cells[0]!.y).toBe(tall.header!.y + tall.header!.h + Math.round(12 * tall.scale));
        const above = tall.header!.y - 42;
        const below = tall.height - 42 - (tall.cells[19]!.y + tall.cells[19]!.h);
        expect(Math.abs(above - below)).toBeLessThanOrEqual(1);

        const wide = make({ ...fixed, fixedWidth: 3508, fixedHeight: 1000 }, 16 / 9, 40);
        check(wide, 60);
        const left = wide.cells[0]!.x;
        const right = wide.width - (wide.cells[3]!.x + wide.cells[3]!.w);
        expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
        expect(wide.cells[0]!.w / wide.cells[0]!.h).toBeCloseTo(16 / 9, 1);
    });

    it('never pushes a cell over the padding by rounding', () => {
        for (const cols of [1, 3, 5, 6])
            for (const rows of [1, 7, 8])
                for (const aspect of [16 / 9, 4 / 3, 9 / 16, 2.39]) {
                    const free = make({ cols, rows, gap: 7, width: 1280 }, aspect, 33);
                    check(free, Math.round((14 * 1280) / 820));
                    const fixed = make(
                        { cols, rows, gap: 7, fixedSize: true, fixedWidth: 1999, fixedHeight: 1117 },
                        aspect,
                        33
                    );
                    check(fixed, Math.round((14 * 1999) / 820));
                }
    });

    it('uses the crop ratio for the cells', () => {
        const c = make({ crop: '1:1' }, 9 / 16).cells[0]!;
        expect(Math.abs(c.w - c.h)).toBeLessThanOrEqual(1);
    });

    it('reports images that are too large', () => {
        expect(make({ cols: 1, rows: 8, width: 3840 }, 9 / 16).tooLarge).toBe(true); // a side over 16384
        const most = { fixedSize: true, fixedWidth: 16384 };
        expect(make({ ...most, fixedHeight: 16384 }).tooLarge).toBe(true); // over 268 million pixels
        expect(make({ ...most, fixedHeight: 16000 }).tooLarge).toBe(false);
    });

    it('keeps cells at 1 px or more for absurd settings', () => {
        const absurd = { cols: 6, rows: 8, gap: LIMITS.gap[1], padding: LIMITS.padding[1], fixedSize: true };
        for (const [fixedWidth, fixedHeight] of [
            [16384, 200],
            [200, 16384],
            [200, 200],
        ] as const)
            for (const aspect of [100, 0.01, 0, NaN, Infinity])
                for (const r of make({ ...absurd, fixedWidth, fixedHeight }, aspect, 5000).cells) {
                    for (const v of [r.x, r.y, r.w, r.h]) expect(Number.isInteger(v)).toBe(true);
                    expect(r.w).toBeGreaterThanOrEqual(1);
                    expect(r.h).toBeGreaterThanOrEqual(1);
                }
    });

    it('says when the grid does not fit a fixed size', () => {
        const flat = { fixedSize: true, fixedWidth: 16384, fixedHeight: 200 } as const;
        expect(make(flat, 16 / 9, 40).tooTight).toBe(true);
        expect(make({ fixedSize: true, fixedWidth: 200, fixedHeight: 200, cols: 6, rows: 8 }, 5).tooTight).toBe(true);
        expect(make({ fixedSize: true, fixedWidth: 200, fixedHeight: 200, cols: 2, rows: 2 }).tooTight).toBe(false);
        // In a free size the picture grows with the grid
        expect(make({ cols: 6, rows: 8, padding: 60 }, 50).tooTight).toBe(false);
    });

    it('fits every grid into the preset sizes', () => {
        for (const [fixedWidth, fixedHeight] of Object.values(SIZES))
            for (const crop of ['auto', '16:9', '4:3', '1:1', '9:16'] as const)
                for (let cols = LIMITS.cols[0]; cols <= LIMITS.cols[1]; cols++)
                    for (let rows = LIMITS.rows[0]; rows <= LIMITS.rows[1]; rows++) {
                        const l = make({ fixedSize: true, fixedWidth, fixedHeight, crop, cols, rows }, 16 / 9, 60);
                        expect(l, `${fixedWidth} ${crop} ${cols} ${rows}`).toMatchObject({
                            tooTight: false,
                            tooLarge: false,
                        });
                    }
    });
});
