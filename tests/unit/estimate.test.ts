import { expect, test } from 'vitest';
import { estimateJpg } from '../../src/core/estimate';
import { DEFAULTS } from '../../src/core/settings';

test('estimates the size of a JPG from its pixels and its quality', () => {
    const of = (patch: Partial<typeof DEFAULTS>, aspect = 16 / 9) =>
        Math.round(estimateJpg({ ...DEFAULTS, ...patch }, aspect));
    expect(of({ quality: 100 })).toBe(Math.round(1920 * 1350 * 0.55));
    expect(of({ quality: 50 })).toBe(Math.round(1920 * 1350 * 0.08125));
    expect(of({ quality: 100, crop: '1:1', cols: 5 })).toBe(Math.round(1920 * 1920 * 0.55));
    expect(of({ quality: 100, fixedSize: true, fixedWidth: 1000, fixedHeight: 500 })).toBe(275_000);
});
