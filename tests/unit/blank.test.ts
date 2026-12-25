import { expect, test } from 'vitest';
import { isBlank } from '../../src/engine/blank';

/** A 32 x 18 picture whose pixels are gray (one number) or coloured */
function picture(color: (index: number) => number | [number, number, number]) {
    const rgba = new Uint8ClampedArray(32 * 18 * 4);
    for (let i = 0; i < 32 * 18; i++) {
        const value = color(i);
        const [r, g, b] = typeof value === 'number' ? [value, value, value] : value;
        rgba.set([r, g, b, 255], i * 4);
    }
    return rgba;
}
/** Mean and standard deviation of the brightness are exact: half of the pixels lie above, half below */
const spread = (mean: number, deviation: number) => picture((i) => (i % 2 ? mean + deviation : mean - deviation));

test('one colour is blank', () => {
    expect(isBlank(picture(() => 0))).toBe(true);
    expect(isBlank(picture(() => 255))).toBe(true);
    expect(isBlank(picture(() => [0, 0, 255]))).toBe(true);
});

test('a gradient is not blank', () => {
    expect(isBlank(picture((i) => 40 + ((i % 32) * 160) / 31))).toBe(false);
});

test('a dark scene is not blank', () => {
    expect(isBlank(spread(25, 12))).toBe(false);
});

test('follows the limits of the rule', () => {
    expect(isBlank(spread(100, 4))).toBe(true);
    expect(isBlank(spread(100, 6))).toBe(false);
    expect(isBlank(spread(14, 7))).toBe(true);
    expect(isBlank(spread(14, 9))).toBe(false);
    expect(isBlank(spread(18, 7))).toBe(false);
});
