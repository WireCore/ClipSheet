import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { DEFAULTS } from '../../src/core/settings';
import { sheetContent } from '../../src/draw/content';
import type { VideoInfo } from '../../src/engine/types';
import { setLang } from '../../src/i18n';

const info: VideoInfo = {
    duration: 2832,
    width: 1920,
    height: 1080,
    codec: 'H.264',
    fps: 23.976,
    audio: 'AAC',
    size: 2_800_000_000,
    reader: 'mediabunny',
};
const video = { file: new File([], 'Tag1.mkv'), info };
const all = Object.fromEntries(Object.keys(DEFAULTS.meta).map((key) => [key, true])) as typeof DEFAULTS.meta;

beforeEach(() => vi.stubGlobal('document', { documentElement: {} }));
afterEach(async () => {
    await setLang('en');
    vi.unstubAllGlobals();
});

test('shows what the settings ask for', () => {
    const { name, meta, text } = sheetContent(video, DEFAULTS);
    expect(name).toBe('Tag1.mkv');
    expect(meta.map((m) => `${m.label}: ${m.value}`)).toEqual([
        'Duration: 00:47:12',
        'Resolution: 1920 × 1080',
        'Codec: H.264',
        'Size: 2.8 GB',
    ]);
    expect(text).toBeNull();
    const none = Object.fromEntries(Object.keys(all).map((key) => [key, false])) as typeof all;
    expect(sheetContent(video, { ...DEFAULTS, meta: none })).toEqual({ name: '', meta: [], text: null });
});

test('follows the language', async () => {
    await setLang('de');
    const { meta } = sheetContent(video, { ...DEFAULTS, meta: all });
    expect(meta.map((m) => `${m.label}: ${m.value}`)).toEqual([
        'Dauer: 00:47:12',
        'Auflösung: 1920 × 1080',
        'Codec: H.264',
        'Größe: 2,8\u00a0GB',
        'Bildrate: 23,98 fps',
        'Ton: AAC',
    ]);
});

test('leaves out what is not known', () => {
    const unknown = { ...video, info: { ...info, duration: 0, fps: 0, audio: null } };
    const { meta } = sheetContent(unknown, { ...DEFAULTS, meta: all });
    expect(meta.map((m) => m.label)).toEqual(['Resolution', 'Codec', 'Size']);
});
