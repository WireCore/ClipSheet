import { afterEach, expect, test, vi } from 'vitest';
import { DEFAULTS, type Settings } from '../../src/core/settings';
import { drawSheet } from '../../src/draw/export';
import type { Engine } from '../../src/engine/types';
import type { Video } from '../../src/store/videos';

vi.mock('../../src/draw/fonts', () => ({ requireFonts: async () => {} }));
vi.mock('../../src/draw/content', () => ({ sheetContent: () => ({}) }));
vi.mock('../../src/draw/sheet', () => ({ measureHeader: () => 0 }));
afterEach(() => vi.unstubAllGlobals());

test('refuses a size that cannot be saved, before it takes any memory', async () => {
    const canvas = vi.fn(function () {
        return { getContext() {} };
    });
    vi.stubGlobal('OffscreenCanvas', canvas);
    const video = { info: { duration: 10, width: 1920, height: 1080 } } as Video;
    const draw = (patch: Partial<Settings>) =>
        drawSheet(
            {} as Engine,
            video,
            { ...DEFAULTS, fixedSize: true, ...patch },
            { image: null, logo: null },
            'en',
            () => {},
            new AbortController().signal
        );
    await expect(draw({ fixedWidth: 16384, fixedHeight: 16384 })).rejects.toThrow('size');
    await expect(draw({ fixedWidth: 16384, fixedHeight: 200 })).rejects.toThrow('size');
    // The ones to measure the text
    expect(canvas.mock.calls).toEqual([
        [1, 1],
        [1, 1],
    ]);
});
