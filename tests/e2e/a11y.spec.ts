import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

test.use({ locale: 'de-DE', viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

const SIZES = [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
];
const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Light and dark, narrow and wide; ends light and wide. `covered`: lies below something that is open for a moment. */
async function check(page: Page, state: string, covered: string[] = []) {
    for (const size of SIZES) {
        await page.setViewportSize(size);
        for (const mode of ['dark', 'light']) {
            await page.evaluate((value) => (document.documentElement.dataset.mode = value), mode);
            const axe = new AxeBuilder({ page }).withTags(RULES);
            for (const selector of covered) axe.exclude(selector);
            const { violations } = await axe.analyze();
            const found = violations.flatMap(({ id, nodes }) =>
                nodes.map(({ target, failureSummary }) => `${id}: ${target.join(' ')} ${failureSummary}`)
            );
            expect.soft(found, `${state}, ${mode}, ${size.width} px`).toEqual([]);
        }
    }
}

const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const ready = (page: Page) => expect(page.locator('[aria-busy=false] canvas')).toBeVisible({ timeout: 30_000 });
async function open(page: Page, ...names: string[]) {
    const start = page.getByRole('main').getByRole('button').first();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), start.click()]);
    await chooser.setFiles(names.map((name) => `tests/fixtures/${name}`));
}
/** The dialog cannot be automated; folders in the private storage of the page have the same interface */
const fakeFolder = (page: Page) =>
    page.evaluate(() => {
        window.showDirectoryPicker = async () =>
            (await navigator.storage.getDirectory()).getDirectoryHandle('Ziel', { create: true });
    });
/** Images are downloads unless this is chosen */
async function intoFolder(page: Page) {
    await page.getByRole('tab', { name: 'Speichern', exact: true }).click();
    await page.getByRole('combobox', { name: 'Speichern in' }).click();
    await page.getByRole('option', { name: 'Eigener Ordner' }).click();
}
/** The four tabs with everything that switches can add to them */
async function tabs(page: Page, names: string[], more: string) {
    for (const name of names) {
        await page.getByRole('tab', { name, exact: true }).click();
        const panel = page.getByRole('tabpanel', { name, exact: true });
        await button(panel, more).click();
        const off = panel.locator('label:has(input[type=checkbox]:not(:checked))');
        for (let left = await off.count(); left; left = await off.count()) await off.first().click();
        await check(page, `tab ${name}`);
    }
}

test.describe('axe', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'The rules do not depend on the browser');
    test.slow();

    test('start and pages', async ({ page }) => {
        // Nothing is loaded ahead, so that a language can be missing below
        await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }));
        await page.goto('./');
        await check(page, 'start');
        await page.getByRole('button', { name: 'Sprache' }).click();
        await expect(page.getByRole('menuitemradio')).toHaveCount(11);
        await check(page, 'languages');
        await page.keyboard.press('Escape');
        await page.evaluate(() => {
            const dataTransfer = new DataTransfer();
            dataTransfer.items.add(new File(['x'], 'notes.txt'));
            document.body.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
        });
        await expect(page.getByText('Darin sind keine Videos')).toBeVisible();
        await check(page, 'no videos');
        for (const [hash, name] of [
            ['help', 'Hilfe'],
            ['licenses', 'Lizenzen'],
            ['privacy', 'Datenschutz'],
        ] as const) {
            await page.evaluate((to) => (location.hash = to), hash);
            await expect(heading(page, name)).toBeVisible();
            if (hash === 'licenses') await page.locator('summary').first().click();
            await check(page, name);
        }
        await page.route('**/*.js', (route) => route.abort());
        await page.getByRole('button', { name: 'Sprache' }).click();
        await page.getByRole('menuitemradio', { name: 'Polski' }).click();
        await expect(page.getByText('Ein Teil von ClipSheet wurde nicht geladen')).toBeVisible();
        await check(page, 'missing language');
    });

    test('editor', async ({ page }) => {
        await page.goto('./');
        await fakeFolder(page);
        await open(page, 'broken.mp4', 'mpeg4.avi', 'vp9.webm');
        await expect(heading(page, 'Dieses Video ist beschädigt')).toBeVisible();
        await check(page, 'unreadable');
        const list = page.getByRole('navigation');
        await button(list, 'Videos hinzufügen').click();
        await expect(page.getByRole('menuitem')).toHaveCount(2);
        await check(page, 'menu to add videos');
        await page.keyboard.press('Escape');
        await list.getByRole('button', { name: 'mpeg4.avi' }).click();
        await expect(page.getByText('Das Lesen dauert bei diesem Format länger')).toBeVisible();
        await ready(page);
        await check(page, 'add-on');
        await list.getByRole('searchbox').fill('nichts');
        await check(page, 'no match');
        await list.getByRole('searchbox').fill('');
        await list.getByRole('button', { name: 'vp9.webm' }).click();
        await ready(page);
        await page.locator('#frame-2').click();
        await list.locator('label').first().click();
        await check(page, 'frame and selection');
        await intoFolder(page);
        await tabs(page, ['Raster', 'Beschriftung', 'Aussehen', 'Speichern'], 'Mehr Optionen');

        await page.getByRole('combobox', { name: 'Dateiendung' }).click();
        await expect(page.getByRole('option')).toHaveCount(3);
        await check(page, 'open select', ['[aria-controls=save-more]']);
        await page.keyboard.press('Escape');
        await page.getByRole('tab', { name: 'Aussehen' }).click();
        await page.getByRole('group', { name: 'Eigene Farbe' }).getByRole('button').click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await check(page, 'color picker');
        await page.keyboard.press('Escape');

        await page.getByRole('tab', { name: 'Raster' }).click();
        const height = page.getByRole('spinbutton', { name: 'Höhe in Pixeln' });
        for (const [value, title] of [
            ['16384', 'Das Bild wird zu groß'],
            ['200', 'Das Raster passt nicht in diese Bildgröße'],
        ] as const) {
            await height.fill(value);
            await height.blur();
            await expect(page.getByRole('alert')).toContainText(title);
            await check(page, title);
            await page.getByRole('switch', { name: 'Seitenverhältnis sperren' }).setChecked(false, { force: true });
        }
    });

    test('dialogs and messages', async ({ page }) => {
        await page.goto('./');
        await fakeFolder(page);
        await open(page, 'vp9.webm');
        await ready(page);
        await page.getByRole('button', { name: 'Vorlage Standard' }).click();
        const dialog = page.getByRole('dialog');
        await button(dialog, 'Sichern').click();
        await check(page, 'template without a name');
        await dialog.getByRole('textbox').fill('Filmclub');
        await button(dialog, 'Sichern').click();
        await expect(dialog.getByRole('listitem')).toHaveCount(5);
        await check(page, 'templates');
        await button(dialog, 'Vorlage Filmclub löschen').click();
        await expect(button(page, 'Löschen')).toBeVisible();
        await check(page, 'delete template');
        await button(page, 'Abbrechen').click();
        await button(page, 'Fertig').click();

        await intoFolder(page);
        await button(page, 'Vergleichen').click();
        await expect(dialog.getByRole('img', { name: 'Original' })).toBeVisible({ timeout: 30_000 });
        await check(page, 'compare');
        await button(page, 'Übernehmen').click();

        await button(page, 'Diese Videovorschau speichern').click();
        await expect(page.getByText('Gespeichert als vp9_4x5.jpg').last()).toBeVisible({ timeout: 30_000 });
        await check(page, 'saved');
        await page.evaluate(() => {
            FileSystemWritableFileStream.prototype.write = () =>
                Promise.reject(new DOMException('', 'QuotaExceededError'));
        });
        await button(page, 'Diese Videovorschau speichern').click();
        await expect(page.getByRole('alert')).toContainText('Der Speicherplatz reicht nicht', { timeout: 30_000 });
        await check(page, 'not saved');
    });

    test('run of many videos', async ({ page }) => {
        await page.goto('./');
        await fakeFolder(page);
        await open(page, 'broken.mp4', 'short.webm', 'vp9.webm');
        await page.evaluate(() => {
            const { write } = FileSystemWritableFileStream.prototype;
            FileSystemWritableFileStream.prototype.write = function (data) {
                return new Promise((resolve) =>
                    window.addEventListener('release', () => resolve(write.call(this, data)), { once: true })
                );
            };
        });
        const release = () => page.evaluate(() => window.dispatchEvent(new Event('release')));
        await intoFolder(page);
        await button(page, 'Alle 2 speichern').click();
        await expect(page.getByRole('row', { name: 'short.webm' })).toContainText('20 von 20');
        await check(page, 'running');
        await button(page, 'Anhalten').click();
        await check(page, 'paused');
        await page.evaluate(() => {
            const real = FileSystemHandle.prototype.requestPermission;
            FileSystemHandle.prototype.requestPermission = async () => 'denied';
            window.showDirectoryPicker = () => {
                FileSystemHandle.prototype.requestPermission = real;
                return Promise.reject(new DOMException('', 'SecurityError'));
            };
        });
        await button(page, 'Ordner ändern').click();
        await expect(page.getByRole('alert')).toContainText('ClipSheet darf hier nicht speichern');
        await check(page, 'paused by an error');
        await button(page, 'Weiter').click();
        await expect(async () => {
            await release();
            await expect(heading(page, 'Speichern abgeschlossen')).toBeVisible({ timeout: 500 });
        }).toPass();
        await check(page, 'finished');
    });

    test('editor in Arabic', async ({ page }) => {
        await page.goto('./');
        await page.getByRole('button', { name: 'Sprache' }).click();
        await page.getByRole('menuitemradio', { name: 'العربية' }).click();
        await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
        await open(page, 'vp9.webm');
        await ready(page);
        await page.locator('#frame-2').click();
        await tabs(page, ['الشبكة', 'النصوص', 'المظهر', 'الحفظ'], 'خيارات أكثر');
    });
});
