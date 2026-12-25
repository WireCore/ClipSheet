import { expect, test as base } from '@playwright/test';
import { PRESETS } from '../../src/core/presets';
import { DEFAULTS, type Settings } from '../../src/core/settings';
import type { Scene } from './pages/draw';

const test = base.extend({
    page: async ({ page }, use) => {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.goto('./tests/e2e/pages/draw.html');
        await page.waitForFunction(() => 'drawing' in window);
        await use(page);
        expect(errors).toEqual([]);
    },
});

// The width at which the values of the settings are meant; keeps the pictures small
const width = 820 as Settings['width'];
const preset = (id: string): Partial<Settings> => ({ ...PRESETS.find((p) => p.id === id)!.patch, width });
const fonts = (patch: Partial<Settings['fonts']['value']>): Settings['fonts'] => ({
    label: { ...DEFAULTS.fonts.label, ...patch },
    value: { ...DEFAULTS.fonts.value, ...patch },
    stamp: { ...DEFAULTS.fonts.stamp, ...patch },
});
const LONG = 'Sommerreise'.repeat(20);

const GOLDEN: Record<string, Scene> = {
    standard: { settings: preset('standard') },
    dense: { settings: preset('dense') },
    print: { settings: preset('print') },
    everything: {
        settings: {
            width,
            cols: 3,
            rows: 3,
            gap: 14,
            padding: 24,
            stampPos: 'tl',
            textPlace: 'free',
            textPos: 'bc',
            fonts: {
                label: { family: 'oswald', size: 13, weight: 400, color: '#FFD166', shadow: true },
                value: { family: 'serif', size: 14, weight: 600, color: null, shadow: true },
                stamp: { family: 'noto', size: 13, weight: 700, color: '#8AC6D0', shadow: true },
            },
            headerMinHeight: 60,
            headerPadding: 10,
            headerOpacity: 80,
            headerBorder: true,
            headerShadow: true,
            radius: 12,
            image: true,
            imageFit: 'repeat',
            logo: true,
            logoPos: 'br',
            border: true,
            frameBorder: true,
            frameShadow: true,
            frameShadowOffset: 6,
            frameOpacity: 85,
        },
        content: { text: { label: 'Note', value: 'Coast_Day1, 2026-12-25' } },
    },
    'a4-portrait': {
        settings: { fixedSize: true, sizePreset: 'a4p', fixedWidth: 620, fixedHeight: 877, background: '#E9E9E7' },
        content: { text: { label: 'Note', value: 'A longer text that needs a second line. '.repeat(4) } },
    },
    'portrait-square': { settings: { width, cols: 5, rows: 3, crop: '1:1' }, frame: [180, 320] },
    // The time stamps would be wider than the frames
    'narrow-cells': {
        settings: {
            ...{ fixedSize: true, fixedWidth: 620, fixedHeight: 349, header: false, background: '#FFFFFF' },
            ...{ image: true, imageFit: 'contain', imagePos: 'ml', imageOpacity: 100 },
        },
        frame: [180, 320],
    },
    cyrillic: {
        settings: { width, rows: 1, fonts: fonts({ family: 'oswald', size: 14 }) },
        content: { name: 'Прибрежная дорога, день 1.mkv', meta: [{ label: 'Длительность', value: '47:12' }] },
    },
    arabic: {
        settings: { width, rows: 1 },
        content: {
            name: 'الطريق الساحلي 2026.mkv',
            meta: [
                { label: 'المدة', value: '47:12' },
                { label: 'الحجم', value: '2.8 غ.ب' },
            ],
        },
    },
};

for (const [name, scene] of Object.entries(GOLDEN))
    test(`looks right: ${name}`, async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'The pictures are from Chromium');
        const png = await page.evaluate((s) => window.drawing.png(s), scene);
        expect(Buffer.from(png)).toMatchSnapshot(`${name}.png`, { maxDiffPixels: 100 });
    });

test('a very long word stays inside the header and makes it higher', async ({ page }) => {
    const text = { label: 'Note', value: LONG };
    const meta = [{ label: 'Codec', value: LONG }];
    const scene = { settings: { width }, content: { name: LONG, meta, text } };
    const { header } = await page.evaluate((s) => window.drawing.layout(s), scene);
    expect(header!.h).toBeGreaterThan(100);
    // The padding on both sides and the gap below show nothing but the background
    const areas: [number, number, number, number][] = [
        [0, 0, 14, header!.y + header!.h],
        [806, 0, 14, header!.y + header!.h],
        [0, header!.y + header!.h, 820, 12],
    ];
    for (const area of areas)
        expect(await page.evaluate(([s, a]) => window.drawing.colors(s, a), [scene, area] as const)).toBe(1);
});

test('a line of wrapped Arabic text that starts with a Latin word is still written right to left', async ({ page }) => {
    // The second line is `MMM… ا ا ا ا ا ا`: the thin letters belong on the left, the wide word on the right
    const name = `الطريق الساحلي ${'M'.repeat(53)}${' ا'.repeat(6)}`;
    const scene = { settings: { width, background: '#000000' }, content: { name, meta: [] } };
    const { header } = await page.evaluate((s) => window.drawing.layout(s), scene);
    expect(header!.h).toBeGreaterThan(40);
    const ink = (x: number) =>
        page.evaluate(([s, left, y]) => window.drawing.ink(s, [left, y, 40, 21]), [scene, x, header!.y + 21] as const);
    const [left, right] = [await ink(14), await ink(740)];
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(right * 0.75);
});

test('the header has at least its minimum height, and padding on top of it', async ({ page }) => {
    const height = async (settings: Partial<Settings>, content?: Scene['content']) =>
        (await page.evaluate((s) => window.drawing.layout(s), { settings: { width, ...settings }, content })).header!.h;
    expect(await height({})).toBe(21);
    expect(await height({ headerPadding: 10 })).toBe(41);
    expect(await height({ headerMinHeight: 60, headerPadding: 10 })).toBe(80);
    expect(await height({}, { name: '', meta: [] })).toBe(0);
    expect(await height({ meta: { ...DEFAULTS.meta, name: false } })).toBeLessThan(21);
    // Only the name: one line of 15 px, without a gap to anything below
    expect(await height({}, { meta: [] })).toBe(21);
    expect(await height({}, { name: LONG, meta: [] })).toBe(3 * 21);
});

test('an empty label takes no room, however large its font is', async ({ page }) => {
    const large = { ...DEFAULTS.fonts, label: { ...DEFAULTS.fonts.label, size: 24 } };
    const text = { label: '', value: 'Coast' };
    for (const textPlace of ['header', 'free'] as const) {
        const scene = { settings: { width, textPlace, fonts: large }, content: { meta: [], text } };
        const plain = { settings: { width, textPlace }, content: { meta: [], text } };
        expect(await page.evaluate(([a, b]) => window.drawing.same(a, b), [scene, plain] as const)).toBe(true);
    }
});

test('frames are cropped around their centre', async ({ page }) => {
    // One cell of 180 x 180 at 20, 20
    const settings: Partial<Settings> = {
        ...{ fixedSize: true, fixedWidth: 820, fixedHeight: 220, crop: '1:1' as const },
        ...{ cols: 1, rows: 1, padding: 20, header: false, stamp: false },
    };
    const pixels = (frame: [number, number], points: [number, number][]) =>
        page.evaluate(([s, p]) => window.drawing.pixels(s, p), [{ settings, frame }, points] as const);
    const [back, front] = ['#24507a', '#f2c14e'];
    // Wide: the lines at the top and bottom stay, those at the sides are cut off. The circle has a radius of 54.
    expect(
        await pixels(
            [320, 180],
            [
                [410, 22],
                [410, 197],
                [322, 60],
                [497, 60],
                [410 - 51, 110],
                [410 + 50, 110],
                [410, 110 - 51],
                [410 - 57, 110],
                [410 + 56, 110],
            ]
        )
    ).toEqual([front, front, back, back, front, front, front, back, back]);
    // High: the other way round
    expect(
        await pixels(
            [180, 320],
            [
                [410, 22],
                [410, 197],
                [322, 60],
                [497, 60],
            ]
        )
    ).toEqual([back, back, front, front]);
});

test('the order of the frames does not matter, and an opaque one can be drawn again', async ({ page }) => {
    const settings: Partial<Settings> = { width, cols: 3, rows: 2, gap: 2, frameShadow: true, frameBorder: true };
    const same = await page.evaluate(([a, b]) => window.drawing.same(a, b), [
        { settings },
        { settings, order: [5, 2, 0, 3, 1, 4, 2] },
    ] as const);
    expect(same).toBe(true);
});

test('light backgrounds get dark text, unless a picture covers them', async ({ page }) => {
    const colors = async (settings: Partial<Settings>) => {
        const scene = { settings: { width, headerBorder: true, ...settings } };
        return (await page.evaluate((s) => window.drawing.pixels(s, [[400, 14]]), scene))[0];
    };
    expect(await colors({ background: '#8C8C8C' })).toBe('#a8a8a8');
    expect(await colors({ background: '#8D8D8D' })).toBe('#5a5a5a');
    expect(await colors({ background: '#FFFFFF', image: true, imageOpacity: 60 })).toBe('#5a5a5a');
    expect(await colors({ background: '#FFFFFF', image: true, imageOpacity: 61 })).toBe('#a8a8a8');
});

test('saves both formats without metadata', async ({ page }) => {
    const encode = (format: 'jpg' | 'png', quality: number) =>
        page.evaluate(([f, q]) => window.drawing.encode(f, q), [format, quality] as const);
    const [low, high, png] = [await encode('jpg', 30), await encode('jpg', 100), await encode('png', 30)];
    expect(low).toMatchObject({ type: 'image/jpeg', clean: true, width: 400, height: 300 });
    expect(high.size).toBeGreaterThan(low.size * 1.5);
    expect(png).toMatchObject({ type: 'image/png', clean: true, width: 400, height: 300 });
});

test('the worker makes the same files as the page', async ({ page }) => {
    for (const [format, quality] of [
        ['jpg', 30],
        ['jpg', 92],
        ['png', 100],
    ] as const)
        expect(await page.evaluate(([f, q]) => window.drawing.encodeBoth(f, q), [format, quality] as const)).toEqual({
            inPage: false,
            type: format === 'jpg' ? 'image/jpeg' : 'image/png',
            clean: true,
            sameBytes: true,
            samePixels: true,
        });
});

test('a canvas that cannot be saved is an error', async ({ page }) => {
    expect(await page.evaluate(() => window.drawing.encodeSize(0, 0))).toBe('rejected');
    expect(await page.evaluate(() => window.drawing.encodeSize(70_000, 70_000))).toBe('rejected');
});

test('loads the fonts in use for the characters that are drawn', async ({ page }) => {
    const files: string[] = [];
    page.on('request', (request) => files.push(...(/[\w-]+(?=-wght-normal)/.exec(request.url()) ?? [])));
    await page.evaluate(() => window.drawing.loadFonts({}, 'Дорога'));
    expect(files).toContain('jetbrains-mono-cyrillic');
    // For the time stamps
    expect(files).toContain('jetbrains-mono-latin');
    expect(files.filter((file) => /arabic-arabic|oswald|serif/.test(file))).toEqual([]);
    await page.evaluate(() => window.drawing.loadFonts({}, 'الطريق'));
    expect(files).toContain('noto-sans-arabic-arabic');
    expect(await page.evaluate(() => window.drawing.loaded())).toContain('Noto Sans Arabic Variable');
});

test('draws without the fonts if they cannot be loaded', async ({ page }) => {
    await page.route('**/*.woff2', (route) => route.abort());
    expect((await page.evaluate(() => window.drawing.layout({}))).cells).toHaveLength(20);
    expect(await page.evaluate(() => window.drawing.loaded())).toEqual([]);
});
