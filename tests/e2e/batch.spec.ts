import { expect, test as base, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const test = base.extend({
    page: async ({ page }, use) => {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (message) => {
            if (message.type() === 'error') errors.push(message.text());
        });
        await page.goto('./');
        await use(page);
        expect(errors).toEqual([]);
    },
});
test.use({ locale: 'de-DE', viewport: { width: 1440, height: 900 } });

const VIDEOS = ['broken.mp4', 'h264.ts', 'short.webm', 'vp9.webm'];

async function open(page: Page, ...names: string[]) {
    const button = page.getByRole('button', { name: 'Videos auswählen' });
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
    await chooser.setFiles(names.map((name) => `tests/fixtures/${name}`));
    await expect(page.getByRole('navigation').getByRole('listitem')).toHaveCount(names.length);
}
/** Like Firefox and Safari, also in Chromium */
const onlyDownloads = (page: Page) => page.evaluate(() => void delete window.showDirectoryPicker);
/** The dialog cannot be automated; folders in the private storage of the page have the same interface */
const fakeFolder = (page: Page, name: string) =>
    page.evaluate((folder) => {
        window.showDirectoryPicker = async () =>
            (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
    }, name);
/** Images are downloads unless this is chosen */
async function intoFolder(page: Page) {
    await page.getByRole('tab', { name: 'Speichern', exact: true }).click();
    await page.getByRole('combobox', { name: 'Speichern in' }).click();
    await page.getByRole('option', { name: 'Eigener Ordner' }).click();
}
const files = (page: Page, folder: string) =>
    page.evaluate(async (name) => {
        const root = await navigator.storage.getDirectory();
        const names: string[] = [];
        for await (const entry of (await root.getDirectoryHandle(name, { create: true })).values())
            names.push(entry.name);
        return names.sort();
    }, folder);
/** Every image takes this long to encode. Chromium may need up to a second for a real one, so they are all the same. */
const slow = (page: Page, time: number) =>
    page.evaluate(async (delay) => {
        // Without it the page encodes itself, not a worker
        Reflect.deleteProperty(OffscreenCanvas.prototype, 'transferToImageBitmap');
        const canvas = new OffscreenCanvas(1, 1);
        canvas.getContext('2d');
        const blob = await canvas.convertToBlob({ type: 'image/jpeg' });
        OffscreenCanvas.prototype.convertToBlob = async () => {
            await new Promise((resolve) => setTimeout(resolve, delay));
            return blob;
        };
    }, time);
async function singles(page: Page) {
    await page.getByRole('tab', { name: 'Speichern' }).click();
    await page.getByRole('tabpanel', { name: 'Speichern' }).getByRole('button', { name: 'Mehr Optionen' }).click();
    await page.getByText('Einzelbilder speichern', { exact: true }).click();
}
const saveAll = (page: Page) => page.getByRole('button', { name: /^Alle \d+ speichern$|^\d+ speichern$/ });
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const row = (page: Page, name: string) => page.getByRole('row', { name });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** Whether leaving the page is questioned */
async function warns(page: Page) {
    return page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
}

test('saves the selection as downloads and says where they are', async ({ page }) => {
    await onlyDownloads(page);
    await open(page, ...VIDEOS);
    const list = page.getByRole('navigation');
    await expect(list.getByText('Nicht lesbar, beschädigt')).toBeVisible();
    // The checkboxes themselves are hidden below what is drawn for them
    const tick = (name: string) => list.locator('label', { has: page.getByRole('checkbox', { name }) }).click();
    await tick('Auswählen: broken.mp4');
    await expect(button(page, 'Auswahl speichern')).toBeDisabled();
    await tick('Auswählen: vp9.webm');
    await tick('Auswählen: short.webm');
    const downloads: string[] = [];
    page.on('download', (file) => downloads.push(file.suggestedFilename()));
    expect(await warns(page)).toBe(false);
    await button(page, 'Auswahl speichern').click();
    await expect(heading(page, 'Speichern abgeschlossen')).toBeVisible();
    await expect(page.getByText('2 von 2 gespeichert, 1 übersprungen').last()).toBeVisible();
    await expect(page.getByText('Speicherort: Download-Ordner')).toBeVisible();
    await expect(page.getByText('Firefox und Safari legen die Bilder im Download-Ordner ab')).toBeVisible();
    await expect(button(page, 'Ordner ändern')).toBeHidden();
    await expect.poll(() => downloads).toEqual(['short_4x5.jpg', 'vp9_4x5.jpg']);
    expect(await warns(page)).toBe(false);

    await button(page, 'Zurück zu den Videos').click();
    await expect(heading(page, 'Dieses Video ist beschädigt')).toBeFocused();
    await expect(page.getByText('3 von 4 ausgewählt')).toBeVisible();
});

test('shows every video with its result, and writes a log without folders', async ({ page }) => {
    await onlyDownloads(page);
    await open(page, ...VIDEOS);
    await expect(saveAll(page)).toHaveText('Alle 3 speichern');
    await saveAll(page).click();
    await expect(heading(page, 'Speichern abgeschlossen')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Vorlage Standard, 4 × 5 Bilder, JPG')).toBeVisible();
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
    // Spoken with every video, not with every frame
    await expect(page.getByRole('progressbar')).toHaveAttribute(
        'aria-valuetext',
        '3 von 3 gespeichert, 1 übersprungen'
    );
    await expect(row(page, 'broken.mp4')).toContainText('Nicht lesbar');
    await expect(row(page, 'broken.mp4')).toContainText('Übersprungen, die Datei ist beschädigt');
    await expect(row(page, 'vp9.webm')).toContainText(/webm00:10.*kB.*Gespeichert.*vp9_4x5\.jpg/);
    const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Protokoll herunterladen').click()]);
    const lines = readFileSync(await file.path(), 'utf8').split('\n');
    expect(lines[0]).toBe('Protokoll von ClipSheet');
    expect(lines.slice(2)).toEqual([
        'Vorlage Standard, 4 × 5 Bilder, JPG',
        '20 Bilder, 1920 px breit',
        '3 von 3 gespeichert, 1 übersprungen',
        '',
        'broken.mp4: Übersprungen, die Datei ist beschädigt',
        'h264.ts: Gespeichert, h264_4x5.jpg',
        'short.webm: Gespeichert, short_4x5.jpg',
        'vp9.webm: Gespeichert, vp9_4x5.jpg',
        '',
    ]);
});

test('pauses after the current frame, goes on and can be cancelled', async ({ page }) => {
    await onlyDownloads(page);
    await open(page, 'short.webm', 'vp9.webm');
    await singles(page);
    await slow(page, 100);
    await saveAll(page).click();
    await expect(heading(page, 'Videovorschauen werden gespeichert')).toBeFocused();
    const state = row(page, 'short.webm').getByText(/^\d+ von 20 Bildern$/);
    await expect(state).toHaveText(/^([3-9]|1\d) von 20 Bildern$/);
    expect(await warns(page)).toBe(true);
    await button(page, 'Anhalten').click();
    await expect(heading(page, 'Speichern angehalten')).toBeVisible();
    await expect(button(page, 'Weiter')).toBeFocused();
    await page.waitForTimeout(1000);
    const before = await state.textContent();
    await page.waitForTimeout(1500);
    expect(await state.textContent()).toBe(before);
    expect(await warns(page)).toBe(true);
    await expect(row(page, 'vp9.webm')).toContainText('Wartet');
    await button(page, 'Weiter').click();
    await expect(row(page, 'short.webm')).toContainText('Gespeichert', { timeout: 30_000 });
    await expect(row(page, 'vp9.webm')).toContainText(/[1-9]\d* von 20 Bildern/);
    await button(page, 'Abbrechen').click();
    await expect(heading(page, 'Speichern abgebrochen')).toBeFocused();
    await expect(row(page, 'vp9.webm')).toContainText('Nicht gespeichert');
    await expect(page.getByText('1 von 2 gespeichert').last()).toBeVisible();
    expect(await warns(page)).toBe(false);
    await button(page, 'Zurück zu den Videos').click();
    await expect(heading(page, 'Vorschau')).toBeFocused();
    // Reading in the background goes on
    await expect(page.getByRole('navigation').locator('img')).toHaveCount(2);
    await expect(page.locator('[aria-busy=false] canvas')).toBeVisible();
});

test('fits on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await onlyDownloads(page);
    await open(page, ...VIDEOS);
    await saveAll(page).click();
    await expect(heading(page, 'Speichern abgeschlossen')).toBeInViewport({ timeout: 30_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    // Only the table scrolls sideways, also with the keyboard
    const table = page.getByRole('region', { name: 'Videos' });
    await table.focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => table.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
});

test.describe('in a folder', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium can write into folders');

    test('closing the dialog starts nothing', async ({ page }) => {
        await page.evaluate(() => {
            window.showDirectoryPicker = () => Promise.reject(new DOMException('', 'AbortError'));
        });
        await open(page, 'short.webm', 'vp9.webm');
        await intoFolder(page);
        await saveAll(page).click();
        await expect(heading(page, 'Vorschau')).toBeVisible();
        await expect(page.getByRole('alert')).toHaveCount(0);
        await expect(saveAll(page)).toBeEnabled();
    });

    test('a full disk pauses the run until there is another folder', async ({ page }) => {
        await fakeFolder(page, 'Voll');
        await open(page, ...VIDEOS);
        await intoFolder(page);
        await page.evaluate(() => {
            const write = FileSystemWritableFileStream.prototype.write;
            let writes = 0;
            FileSystemWritableFileStream.prototype.write = function (data) {
                if (++writes === 2) return Promise.reject(new DOMException('', 'QuotaExceededError'));
                return write.call(this, data);
            };
        });
        await saveAll(page).click();
        await expect(page.getByRole('alert')).toContainText('Der Speicherplatz reicht nicht', { timeout: 30_000 });
        await expect(page.getByRole('alert')).toContainText('wähle einen anderen Ordner');
        await expect(heading(page, 'Speichern angehalten')).toBeVisible();
        await expect(page.getByText('Speicherort: Voll')).toBeVisible();
        expect(await files(page, 'Voll')).toEqual(['h264_4x5.jpg']);
        await fakeFolder(page, 'Neu');
        await button(page, 'Ordner ändern').click();
        await expect(heading(page, 'Speichern abgeschlossen')).toBeVisible({ timeout: 30_000 });
        await expect(page.getByRole('alert')).toHaveCount(0);
        await expect(page.getByText('Speicherort: Neu')).toBeVisible();
        expect(await files(page, 'Voll')).toEqual(['h264_4x5.jpg']);
        expect(await files(page, 'Neu')).toEqual(['short_4x5.jpg', 'vp9_4x5.jpg']);
    });

    test('cancelling while a file is written leaves no half one', async ({ page }) => {
        await fakeFolder(page, 'Ziel');
        await open(page, 'short.webm', 'vp9.webm');
        await intoFolder(page);
        await page.evaluate(() => {
            const write = FileSystemWritableFileStream.prototype.write;
            let writes = 0;
            FileSystemWritableFileStream.prototype.write = function (data) {
                // The second file never ends
                return ++writes === 2 ? new Promise(() => {}) : write.call(this, data);
            };
        });
        await saveAll(page).click();
        await expect(row(page, 'vp9.webm')).toContainText('20 von 20 Bildern', { timeout: 30_000 });
        await expect.poll(() => files(page, 'Ziel')).toContain('vp9_4x5.jpg');
        await button(page, 'Abbrechen').click();
        await expect(heading(page, 'Speichern abgebrochen')).toBeVisible();
        expect(await files(page, 'Ziel')).toEqual(['short_4x5.jpg']);
    });
});
