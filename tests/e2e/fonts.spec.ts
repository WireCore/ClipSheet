import { expect, test as base, type Page } from '@playwright/test';

declare global {
    interface Window {
        /** The width of the last "Codec" on each kind of sheet, for a font size of 1. It tells the fonts apart. */
        widths: Partial<Record<'preview' | 'saved', number>>;
    }
}

const test = base.extend({
    page: async ({ page }, use) => {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.addInitScript(() => {
            // Downloads, like in Firefox and Safari
            delete window.showDirectoryPicker;
            if (!localStorage.getItem('clipsheet.settings')) {
                const font = { family: 'oswald', size: 40, color: '#FFFFFF', weight: 400 };
                const settings = { fonts: { label: font, value: font, stamp: font } };
                localStorage.setItem('clipsheet.settings', JSON.stringify({ settings, template: null }));
            }
            window.widths = {};
            for (const [kind, { prototype }] of [
                ['preview', CanvasRenderingContext2D],
                ['saved', OffscreenCanvasRenderingContext2D],
            ] as const) {
                const { fillText } = prototype;
                prototype.fillText = function (...args) {
                    const size = Number(/([\d.]+)px/.exec(this.font)![1]);
                    if (args[0] === 'Codec') window.widths[kind] = this.measureText('Codec').width / size;
                    return fillText.apply(this, args);
                };
            }
        });
        await use(page);
        expect(errors).toEqual([]);
    },
});
test.use({ locale: 'de-DE', viewport: { width: 1440, height: 900 } });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function open(page: Page, ...names: string[]) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button(page, 'Videos auswählen').click()]);
    await chooser.setFiles(names.map((name) => `tests/fixtures/${name}`));
    await expect(page.locator('[aria-busy=false] canvas')).toBeVisible();
}
const width = (page: Page, kind: 'preview' | 'saved') => page.evaluate((k) => window.widths[k]!, kind);
async function save(page: Page) {
    await Promise.all([page.waitForEvent('download'), button(page, 'Diese Videovorschau speichern').click()]);
    return width(page, 'saved');
}

test('loading ahead leaves the font of the preview alone', async ({ page }) => {
    const last = page.waitForResponse(/NOTICES.*\.md$/, { timeout: 30_000 });
    // As on a slow line: the first font is still on its way when the preview is there
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/jetbrains-mono-cyrillic-ext/, async (route) => {
        await held;
        await route.continue();
    });
    await page.goto('./');
    await open(page, 'vp9.webm');
    const before = await width(page, 'preview');
    // What is there must not be needed again
    const again: string[] = [];
    await page.route(/oswald-latin-wght/, async (route) => {
        again.push(route.request().url());
        await route.abort();
    });
    release();
    await (await last).finished();
    await page.getByRole('tab', { name: 'Aussehen' }).click();
    await page.evaluate(() => (window.widths = {}));
    await page.getByRole('slider', { name: 'Ecken abrunden' }).press('End');
    await expect.poll(() => width(page, 'preview')).toBeDefined();
    const after = await width(page, 'preview');
    expect(after).toBeCloseTo(before, 1);
    expect(await save(page)).toBeCloseTo(after, 1);
    expect(again).toEqual([]);
});

const TITLE = 'Ein Teil von ClipSheet wurde nicht geladen';
const notice = (page: Page) => page.getByRole('main').getByRole('alert').filter({ hasText: TITLE });
const failure = (page: Page) => page.getByRole('complementary').getByRole('alert').filter({ hasText: TITLE });
/** Oswald cannot be loaded; gives back how to end that */
async function breakFont(page: Page, status: number | null) {
    const broken = /oswald-latin-wght/;
    await page.route(broken, (route) => (status ? route.fulfill({ status }) : route.abort('internetdisconnected')));
    return () => page.unroute(broken);
}
const saveData = (page: Page) =>
    page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }));
/** The font of the preview is there, and saving uses it, too */
async function same(page: Page, fallback: number) {
    await expect(notice(page)).toHaveCount(0);
    await expect.poll(async () => Math.abs((await width(page, 'preview')) - fallback)).toBeGreaterThan(0.1);
    expect(await save(page)).toBeCloseTo(await width(page, 'preview'), 1);
}

test('offline before everything is loaded: says so, does not save, and draws again when online', async ({ page }) => {
    const repair = await breakFont(page, null);
    await page.goto('./');
    await open(page, 'vp9.webm');
    await expect(notice(page)).toBeVisible();
    const fallback = await width(page, 'preview');
    await button(page, 'Diese Videovorschau speichern').click();
    await expect(failure(page)).toBeVisible();
    expect(await width(page, 'saved')).toBeUndefined();

    // Closed, it stays closed for this font, but the preview is still repaired
    await notice(page).getByRole('button', { name: 'Hinweis schließen' }).click();
    await expect(notice(page)).toHaveCount(0);
    await repair();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await same(page, fallback);
});

for (const [name, status, prepare] of [
    ['a font that is gone from the server', 404, async () => {}],
    ['a missing font with data saving', null, saveData],
] as const)
    test(`${name} can be loaded with the button`, async ({ page }) => {
        await prepare(page);
        const repair = await breakFont(page, status);
        // Otherwise loading ahead could repair it first
        const last = status && page.waitForResponse(/NOTICES.*\.md$/, { timeout: 30_000 });
        await page.goto('./');
        await open(page, 'vp9.webm');
        await last;
        await expect(notice(page)).toBeVisible();
        const fallback = await width(page, 'preview');
        const retry = notice(page).getByRole('button', { name: 'Noch einmal versuchen' });
        await retry.click();
        await expect(notice(page)).toBeVisible();
        await repair();
        await retry.click();
        await same(page, fallback);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    });

test('a run saves no image with another font, but the ones after the repair', async ({ page }) => {
    await saveData(page);
    const repair = await breakFont(page, 404);
    await page.goto('./');
    await open(page, 'short.webm', 'vp9.webm');
    const files: string[] = [];
    page.on('download', (file) => files.push(file.suggestedFilename()));
    await button(page, 'Alle 2 speichern').click();
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveText('Speichern abgeschlossen');
    await expect(page.getByRole('row', { name: 'vp9.webm' })).toContainText(TITLE);
    expect(files).toEqual([]);
    await repair();
    await button(page, 'Zurück zu den Videos').click();
    await button(page, 'Alle 2 speichern').click();
    await expect(title).toHaveText('Speichern abgeschlossen');
    await expect.poll(() => files.length).toBe(2);
});

test('starts with style sheets of others, for example of browser extensions, and leaves them alone', async ({
    page,
}) => {
    const foreign = 'https://foreign.example/style.css';
    await page.route(foreign, (route) => route.fulfill({ contentType: 'text/css', body: 'b { color: red }' }));
    // Without the policy, which does not hold for extensions
    await page.route(/\/(index\.html)?$/, async (route) => {
        const html = await (await route.fetch()).text();
        const sheets = `<link rel="stylesheet" href="${foreign}"><style id="other">
            @font-face { font-family: Local; src: local('Arial') }
            @font-face { font-family: Far; src: url(https://foreign.example/far.woff2) }
            @font-face { font-family: Broken; src: url(https://) }
        </style>`;
        const body = html
            .replace(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/, '')
            .replace('<head>', `<head>${sheets}`);
        await route.fulfill({ contentType: 'text/html', body });
    });
    await page.goto('./');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const [readable, others, own] = await page.evaluate(() => {
        const sheets = [...document.styleSheets];
        const rules = (sheet: CSSStyleSheet) => [...sheet.cssRules].filter((rule) => rule instanceof CSSFontFaceRule);
        const readable = sheets.map((sheet) => {
            try {
                return !!sheet.cssRules;
            } catch {
                return false;
            }
        });
        const other = document.querySelector<HTMLStyleElement>('#other')!.sheet!;
        const own = sheets.filter((sheet, i) => readable[i] && sheet !== other).flatMap(rules);
        return [readable, rules(other).length, own.length];
    });
    expect(readable[0]).toBe(false);
    expect(others).toBe(3);
    expect(own).toBe(0);
    await open(page, 'vp9.webm');
    expect(await save(page)).toBeCloseTo(await width(page, 'preview'), 1);
});

test('the notice stays while trying again takes long', async ({ page }) => {
    await saveData(page);
    const repair = await breakFont(page, null);
    await page.goto('./');
    await open(page, 'vp9.webm');
    const retry = notice(page).getByRole('button', { name: 'Noch einmal versuchen' });
    await expect(retry).toBeVisible();
    const fallback = await width(page, 'preview');
    await repair();
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/oswald-latin-wght/, async (route) => {
        await held;
        await route.continue();
    });
    await retry.click();
    // Longer than the preview waits
    await page.waitForTimeout(4000);
    await expect(retry).toBeFocused();
    expect(await width(page, 'preview')).toBeCloseTo(fallback, 1);
    release();
    await expect(notice(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await same(page, fallback);
});
