import { describe, expect, it } from 'vitest';
import { frameTimes } from '../../src/core/times';

const g = { cols: 4, rows: 5, skipStart: 0, skipEnd: 0 };

describe('frameTimes', () => {
    it('takes the middle of each of the parts', () => {
        expect(frameTimes(100, g, {})).toHaveLength(20);
        expect(frameTimes(100, g, {})[0]).toBe(2.5);
        expect(frameTimes(100, g, {})[19]).toBe(97.5);
        expect(frameTimes(120, { ...g, skipStart: 10, skipEnd: 10 }, {})[0]).toBe(12.5);
    });

    it('ignores skipping that leaves nothing', () => {
        expect(frameTimes(3, { ...g, skipStart: 60 }, {})).toEqual(frameTimes(3, g, {}));
        expect(frameTimes(20, { ...g, skipStart: 10, skipEnd: 10 }, {})).toEqual(frameTimes(20, g, {}));
    });

    it('lets a manual choice win, within the video', () => {
        expect(frameTimes(100, g, { 0: 42 })[0]).toBe(42);
        expect(frameTimes(100, g, { 0: 999 })[0]).toBe(100);
        expect(frameTimes(100, g, { 0: -5 })[0]).toBe(0);
        expect(frameTimes(100, g, { 0: NaN })[0]).toBe(2.5);
    });

    it('stays within a very short or unknown duration', () => {
        for (const t of frameTimes(0.04, { ...g, skipStart: 300, skipEnd: 300 }, {})) {
            expect(t).toBeGreaterThan(0);
            expect(t).toBeLessThan(0.04);
        }
        for (const duration of [0, NaN, Infinity, -1])
            expect(frameTimes(duration, g, { 3: 7 })).toEqual(Array(20).fill(0));
    });
});
