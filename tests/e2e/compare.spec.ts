import { expect, test as base, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { bytes } from '../../src/core/format';

const test = base.extend({
    page: async ({ page }, use) => {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (message) => {
            if (message.type() === 'error') errors.push(message.text());
        });
        await page.addInitScript(() => {
            // Downloads, like in Firefox and Safari
            delete window.showDirectoryPicker;
            const { createObjectURL, revokeObjectURL } = URL;
            window.urls = new Set();
            URL.createObjectURL = (blob) => {
                const url = createObjectURL.call(URL, blob);
                window.urls.add(url);
                return url;
            };
            URL.revokeObjectURL = (url) => {
                window.urls.delete(url);
                revokeObjectURL.call(URL, url);
            };
        });
        await page.goto('./');
        await use(page);
        expect(errors).toEqual([]);
    },
});
test.use({ locale: 'de-DE', viewport: { width: 1440, height: 900 } });

declare global {
    interface Window {
        /** The object URLs that are not revoked yet */
        urls: Set<string>;
        shown: ImageData;
    }
}

async function open(page: Page, ...names: string[]) {
    const button = page.getByRole('button', { name: 'Videos auswählen' });
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
    await chooser.setFiles(names.map((name) => `tests/fixtures/${name}`));
    await page.getByRole('tab', { name: 'Speichern' }).click();
}
const ready = (page: Page) => expect(page.locator('[aria-busy=false] canvas')).toBeVisible();
const panel = (page: Page) => page.getByRole('tabpanel', { name: 'Speichern' });
const compareButton = (page: Page) => panel(page).getByRole('button', { name: 'Vergleichen' });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Qualität vergleichen' });
const quality = (page: Page) => dialog(page).getByRole('slider', { name: 'Qualität', exact: true });
const divider = (page: Page) => dialog(page).getByRole('slider', { name: 'Trennlinie zwischen Original und JPG' });
const original = (page: Page) => dialog(page).locator('[data-size=original]');
const jpg = (page: Page) => dialog(page).locator('[data-size=jpg]');
/** Chromium encodes when the page is idle. While it is busy, every one of the encodings waits for more than a second. */
const ENCODING = { timeout: 15_000 };
const measured = /^\d[\d.,]* [kM]B$/;
/** Moves the slider in the dialog, whose lowest value is 30 */
async function moveTo(page: Page, value: number) {
    await quality(page).press('Home');
    for (let i = 30; i < value; i++) await quality(page).press('ArrowRight');
}
async function download(page: Page) {
    const button = page.getByRole('button', { name: 'Diese Videovorschau speichern' });
    const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
    return readFileSync(await file.path());
}
const segment = (page: Page, name: string) =>
    page.getByRole('radiogroup', { name: 'Bildformat' }).getByText(name, { exact: true });

test('shows the sizes of the files that are saved, and pixels of the JPG that is saved', async ({ page }) => {
    await open(page, 'vp9.webm');
    await ready(page);
    await expect(panel(page).getByText(/^Etwa \d/)).toBeVisible();
    await compareButton(page).click();
    await expect(original(page)).toHaveText(measured, ENCODING);
    await expect(jpg(page)).toHaveText(measured, ENCODING);
    const [png85, jpg85] = [await original(page).textContent(), await jpg(page).textContent()];
    await expect(dialog(page).getByRole('status')).toHaveText(`Original: ${png85}. JPG, 85 %: ${jpg85}`);
    // The part that is shown, encoded alone
    await dialog(page)
        .getByRole('img', { name: 'JPG, 85 %' })
        .evaluate((image: HTMLImageElement) => {
            const { naturalWidth: width, naturalHeight: height } = image;
            const ctx = new OffscreenCanvas(width, height).getContext('2d')!;
            ctx.drawImage(image, 0, 0);
            window.shown = ctx.getImageData(0, 0, width, height);
        });
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(compareButton(page)).toBeFocused();
    await expect(panel(page).getByText(jpg85!, { exact: true })).toBeVisible();

    const saved = await download(page);
    expect(bytes(saved.length, 'de')).toBe(jpg85);
    // It is one of the places on the grid of 16 pixels, and the same there except for the edge
    const different = await page.evaluate(
        async (file) => {
            const image = await createImageBitmap(new Blob([new Uint8Array(file)]));
            const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
            ctx.drawImage(image, 0, 0);
            const all = ctx.getImageData(0, 0, image.width, image.height).data;
            const { width, height, data } = window.shown;
            const count = (left: number, top: number, limit: number) => {
                let found = 0;
                for (let y = 2; y < height - 2; y++)
                    for (let x = 2; x < width - 2; x++) {
                        const at = ((top + y) * image.width + left + x) * 4;
                        if ([0, 1, 2].some((c) => all[at + c] !== data[(y * width + x) * 4 + c])) found++;
                        if (found > limit) return found;
                    }
                return found;
            };
            let best = Infinity;
            for (let top = 0; top + height <= image.height; top += 16)
                for (let left = 0; left + width <= image.width; left += 16)
                    best = Math.min(best, count(left, top, 100));
            return best;
        },
        [...saved]
    );
    expect(different).toBe(0);

    await segment(page, 'PNG').click();
    expect(bytes((await download(page)).length, 'de')).toBe(png85);
});

test('a lower quality makes a smaller file; closing keeps the settings and applying changes them', async ({ page }) => {
    await open(page, 'vp9.webm');
    await ready(page);
    const setting = panel(page).getByRole('slider', { name: 'Qualität' });
    const template = page.getByRole('button', { name: /^Vorlage / });
    await compareButton(page).click();
    await expect(jpg(page)).toHaveText(measured, ENCODING);
    const size = async () => parseFloat((await jpg(page).textContent())!.replace(',', '.'));
    await moveTo(page, 90);
    await expect(dialog(page).locator('dt').filter({ hasText: 'JPG, 90 %' })).toBeVisible(ENCODING);
    await expect(jpg(page)).toHaveText(measured, ENCODING);
    const high = await size();
    await moveTo(page, 40);
    await expect(dialog(page).locator('dt').filter({ hasText: 'JPG, 40 %' })).toBeVisible(ENCODING);
    await expect(jpg(page)).toHaveText(measured, ENCODING);
    // It has been there all the time, although the picture and the sizes have changed
    await expect(quality(page)).toBeFocused();
    const low = await jpg(page).textContent();
    expect(await size()).toBeLessThan(high);
    await dialog(page).getByRole('button', { name: 'Schließen' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(setting).toHaveAttribute('aria-valuenow', '85');
    await expect(template).toHaveAccessibleName('Vorlage Standard');

    await compareButton(page).click();
    // It starts with the settings again
    await expect(quality(page)).toHaveAttribute('aria-valuenow', '85');
    await moveTo(page, 40);
    await expect(dialog(page).locator('dt').filter({ hasText: 'JPG, 40 %' })).toBeVisible(ENCODING);
    await expect(jpg(page)).toHaveText(measured, ENCODING);
    await dialog(page).getByRole('button', { name: 'Übernehmen' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(compareButton(page)).toBeFocused();
    await expect(setting).toHaveAttribute('aria-valuenow', '40');
    await expect(template).toHaveAccessibleName('Vorlage Eigene Einstellungen');
    await expect(panel(page).getByText(low!, { exact: true })).toBeVisible();
    expect(bytes((await download(page)).length, 'de')).toBe(low);

    await panel(page).getByText('1280', { exact: true }).click();
    await expect(panel(page).getByText(/^Etwa \d/)).toBeVisible();
});

test('can be closed at any time, and leaves nothing behind', async ({ page }) => {
    await open(page, 'vp9.webm', 'short.webm', 'vp9.mkv');
    await expect(compareButton(page)).toBeEnabled();
    // While it is being drawn
    await compareButton(page).click();
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(compareButton(page)).toBeFocused();

    // While the whole image is being encoded, which nobody can stop
    await page.evaluate(() => {
        const encode = OffscreenCanvas.prototype.convertToBlob;
        const released = new Promise((resolve) => window.addEventListener('release', resolve, { once: true }));
        OffscreenCanvas.prototype.convertToBlob = async function (options) {
            const whole = this.width > 1000;
            const blob = await encode.call(this, options);
            if (whole) await released;
            return blob;
        };
    });
    await compareButton(page).click();
    await expect(divider(page)).toBeVisible(ENCODING);
    await expect(jpg(page)).toHaveText('Wird gemessen');
    await moveTo(page, 40);
    await expect(dialog(page).getByRole('img', { name: 'JPG, 40 %' })).toBeVisible(ENCODING);
    await expect(original(page)).toHaveText('Wird gemessen');
    expect(await page.evaluate(() => window.urls.size)).toBeGreaterThan(1);
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.urls.size)).toBe(0);
    await page.evaluate(() => window.dispatchEvent(new Event('release')));
    expect((await download(page)).length).toBeGreaterThan(1000);
    // Reading in the background has gone on
    await expect(page.getByRole('navigation').getByRole('listitem').locator('img')).toHaveCount(3);
});

test('works with the keyboard, and from left to right in every language', async ({ page }) => {
    await open(page, 'vp9.webm');
    await ready(page);
    await page.evaluate(() => (document.documentElement.dir = 'rtl'));
    await compareButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(divider(page)).toHaveAttribute('aria-valuetext', 'Original: 50 %, JPG: 50 %');
    await divider(page).focus();
    for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowRight');
    await expect(divider(page)).toHaveAttribute('aria-valuetext', 'Original: 70 %, JPG: 30 %');
    const left = dialog(page).getByRole('img', { name: 'Original' });
    expect(await left.evaluate((image) => image.style.clipPath)).toMatch(/^inset\(0(px)? 30% 0(px)? 0(px)?\)$/);
    const room = (await divider(page).boundingBox())!;
    const line = (await dialog(page).locator('[data-compare] svg').boundingBox())!;
    expect(line.x + line.width / 2).toBeCloseTo(room.x + room.width * 0.7, -0.5);
    // The focus stays in the dialog
    for (let i = 0; i < 6; i++) {
        await page.keyboard.press('Tab');
        expect(await dialog(page).evaluate((element) => element.contains(document.activeElement))).toBe(true);
    }
});

test('is locked with a reason, and not offered for PNG', async ({ page }) => {
    await open(page, 'broken.mp4', 'vp9.webm');
    await expect(compareButton(page)).toBeDisabled();
    await expect(compareButton(page)).toHaveAccessibleDescription('Dieses Video kann ClipSheet nicht lesen.');
    await expect(page.locator('#save-locked')).toHaveText('Dieses Video kann ClipSheet nicht lesen.');
    await expect(panel(page).getByText(/^Etwa/)).toHaveCount(0);
    await page.getByRole('navigation').getByRole('button', { name: 'vp9.webm' }).click();
    await expect(compareButton(page)).toBeEnabled();
    await expect(page.locator('#save-locked')).toHaveCount(0);

    await ready(page);
    await page.evaluate(() => {
        // Without it the page encodes itself, not a worker
        Reflect.deleteProperty(OffscreenCanvas.prototype, 'transferToImageBitmap');
        const encode = OffscreenCanvas.prototype.convertToBlob;
        OffscreenCanvas.prototype.convertToBlob = async function (options) {
            await new Promise((resolve) => setTimeout(resolve, 1500));
            return encode.call(this, options);
        };
    });
    await page.getByRole('button', { name: 'Diese Videovorschau speichern' }).click();
    await expect(compareButton(page)).toBeDisabled();
    await expect(compareButton(page)).toHaveAccessibleDescription('vp9.webm wird gespeichert');
    await expect(compareButton(page)).toBeEnabled();

    await segment(page, 'PNG').click();
    await expect(compareButton(page)).toHaveCount(0);
    await expect(panel(page).getByText(/^Etwa/)).toHaveCount(0);
});

test('compares up to 64 megapixels, and saves more', async ({ page }) => {
    await open(page, 'vp9.webm');
    await ready(page);
    await page.getByRole('tab', { name: 'Raster' }).click();
    await page.getByRole('tabpanel', { name: 'Raster' }).getByRole('button', { name: 'Mehr Optionen' }).click();
    await page.getByText('Feste Größe', { exact: true }).click();
    await page.getByText('Seitenverhältnis sperren', { exact: true }).click();
    const side = async (name: string, value: string) => {
        const field = page.getByRole('spinbutton', { name });
        await field.fill(value);
        await field.blur();
    };
    await side('Breite in Pixeln', '8000');
    await side('Höhe in Pixeln', '8000');
    await page.getByRole('tab', { name: 'Speichern' }).click();
    await expect(compareButton(page)).toBeEnabled();
    await page.getByRole('tab', { name: 'Raster' }).click();
    await side('Breite in Pixeln', '8001');
    await page.getByRole('tab', { name: 'Speichern' }).click();
    await expect(compareButton(page)).toBeDisabled();
    await expect(compareButton(page)).toHaveAccessibleDescription('Vergleichen geht nur bis 64 Megapixel.');
    await expect(page.locator('#compare-locked')).toBeVisible();
    await expect(panel(page).getByText(/^Etwa \d/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Diese Videovorschau speichern' })).toBeEnabled();
});

test('says when the image cannot be created', async ({ page }) => {
    await open(page, 'vp9.webm');
    await ready(page);
    await page.evaluate(() => {
        const encode = OffscreenCanvas.prototype.convertToBlob;
        OffscreenCanvas.prototype.convertToBlob = function (options) {
            return this.width > 1000
                ? Promise.reject(new DOMException('', 'EncodingError'))
                : encode.call(this, options);
        };
    });
    await compareButton(page).click();
    await expect(dialog(page).getByRole('alert')).toContainText('Das Bild konnte nicht erstellt werden');
    await expect(dialog(page).getByRole('alert')).toContainText('versuche es noch einmal');
    await expect(divider(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.urls.size)).toBe(0);
    await dialog(page).getByRole('button', { name: 'Schließen' }).click();
    await expect(compareButton(page)).toBeFocused();
});

test('fits on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, 'vp9.webm');
    await compareButton(page).click();
    await expect(original(page)).toHaveText(measured, ENCODING);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    expect(await dialog(page).evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await expect(dialog(page).getByRole('button', { name: 'Übernehmen' })).toBeInViewport({ ratio: 1 });
});
