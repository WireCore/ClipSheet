import { expect, test as base, type Page } from '@playwright/test';

const test = base.extend({
    page: async ({ page, baseURL }, use) => {
        const problems: string[] = [];
        page.on('pageerror', (error) => problems.push(error.message));
        page.on('console', (message) => {
            if (message.type() === 'error') problems.push(message.text());
        });
        page.on('request', (request) => {
            if (!/^(blob|data):/.test(request.url()) && !request.url().startsWith(baseURL!))
                problems.push(request.url());
        });
        await page.goto('./');
        await use(page);
        expect(problems).toEqual([]);
    },
});
test.use({ locale: 'de-DE', viewport: { width: 1440, height: 900 } });

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function open(page: Page, ...names: string[]) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button(page, 'Videos auswählen').click()]);
    await chooser.setFiles(names.map((name) => `tests/fixtures/${name}`));
    await expect(page.getByRole('navigation').getByRole('listitem')).toHaveCount(names.length);
}
/** Nothing is loaded ahead any more */
async function saveData(page: Page) {
    await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }));
    await page.reload();
}
const warns = (page: Page) =>
    page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));

test('coming back keeps videos, settings, swapped frames and the open tab', async ({ page }) => {
    await open(page, 'short.webm', 'vp9.webm');
    const list = page.getByRole('navigation');
    await list.getByRole('button', { name: 'vp9.webm' }).click();
    await list.locator('label', { has: page.getByRole('checkbox', { name: 'Auswählen: short.webm' }) }).click();
    await button(page, 'Spalten erhöhen').click();
    const frame = page.getByRole('button', { name: /^Bild 1 von 25, / });
    await frame.click();
    await page.getByRole('button', { name: '1 Sekunde vor' }).click();
    await expect(frame).toHaveAccessibleName('Bild 1 von 25, 00:00:01');
    await page.getByRole('tab', { name: 'Aussehen' }).click();

    await link(page, 'Hilfe').click();
    await expect(heading(page, 'Hilfe')).toBeFocused();
    await expect(page).toHaveTitle('Hilfe | ClipSheet');
    await expect(page.getByRole('navigation')).toBeHidden();
    await expect(link(page, 'Hilfe')).toHaveAttribute('aria-current', 'page');

    await link(page, 'Zurück zu den Videos').click();
    await expect(link(page, 'Hilfe')).toBeFocused();
    await expect(page).toHaveTitle('ClipSheet');
    await expect(list.getByRole('button', { name: 'vp9.webm' })).toHaveAttribute('aria-current', 'true');
    await expect(list.getByText('1 von 2 ausgewählt')).toBeVisible();
    await expect(frame).toHaveAccessibleName('Bild 1 von 25, 00:00:01');
    await expect(page.getByRole('region', { name: 'Bild austauschen' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Aussehen' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[aria-busy=false] canvas')).toBeVisible();
});

test('back and forward of the browser work, an unknown address is the app', async ({ page }) => {
    await link(page, 'Lizenzen').click();
    // Otherwise the next click could wait for the link of the view that is just being hidden
    await expect(heading(page, 'Lizenzen')).toBeFocused();
    await link(page, 'Datenschutz').click();
    await expect(heading(page, 'Datenschutz')).toBeFocused();
    await page.goBack();
    await expect(heading(page, 'Lizenzen')).toBeFocused();
    await page.goBack();
    await expect(link(page, 'Lizenzen')).toBeFocused();
    await expect(heading(page, 'Videos oder Ordner hier ablegen')).toBeVisible();
    await page.goForward();
    await expect(heading(page, 'Lizenzen')).toBeFocused();
    await page.evaluate(() => (location.hash = '#nothing'));
    await expect(heading(page, 'Videos oder Ordner hier ablegen')).toBeVisible();
    // Opened directly there was no link before
    await page.goto('./#help');
    await page.reload();
    await expect(heading(page, 'Hilfe')).toBeVisible();
    await link(page, 'Zurück zu den Videos').click();
    await expect(heading(page, 'Videos oder Ordner hier ablegen')).toBeFocused();
});

test('a run goes on while a page is open', async ({ page }) => {
    await page.evaluate(() => {
        delete window.showDirectoryPicker;
        // Without it the page encodes itself, not a worker
        Reflect.deleteProperty(OffscreenCanvas.prototype, 'transferToImageBitmap');
        const real = OffscreenCanvas.prototype.convertToBlob;
        OffscreenCanvas.prototype.convertToBlob = async function (options) {
            await new Promise((resolve) => ((window as unknown as { go: unknown }).go = resolve));
            return real.call(this, options);
        };
    });
    await open(page, 'short.webm');
    await page
        .getByRole('navigation')
        .locator('label', { has: page.getByRole('checkbox', { name: 'Auswählen: short.webm' }) })
        .click();
    await button(page, 'Auswahl speichern').click();
    await expect(heading(page, 'Videovorschauen werden gespeichert')).toBeVisible();
    await link(page, 'Hilfe').click();
    await expect(heading(page, 'Hilfe')).toBeFocused();
    expect(await warns(page)).toBe(true);
    await page.waitForFunction(() => 'go' in window);
    const [file] = await Promise.all([
        page.waitForEvent('download'),
        page.evaluate(() => (window as unknown as { go(): void }).go()),
    ]);
    expect(file.suggestedFilename()).toBe('short_4x5.jpg');
    await expect.poll(() => warns(page)).toBe(false);
    await expect(heading(page, 'Hilfe')).toBeFocused();
    await link(page, 'Zurück zu den Videos').click();
    await expect(heading(page, 'Speichern abgeschlossen')).toBeVisible();
});

test('a dialog does not stay on top of a page', async ({ page }) => {
    await open(page, 'short.webm');
    await link(page, 'Hilfe').click();
    await link(page, 'Zurück zu den Videos').click();
    await page.getByRole('button', { name: 'Vorlage Standard' }).click();
    await expect(page.getByRole('dialog', { name: 'Vorlagen' })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(heading(page, 'Hilfe')).toBeFocused();

    // The question before deleting a template neither, and it counts as answered with no
    await link(page, 'Zurück zu den Videos').click();
    await page.getByRole('button', { name: 'Vorlage Standard' }).click();
    await page.getByRole('dialog', { name: 'Vorlagen' }).getByRole('textbox').fill('Eins');
    await page.keyboard.press('Enter');
    const question = page.getByRole('alertdialog');
    const trash = button(page, 'Vorlage Eins löschen');
    await trash.click();
    await expect(question).toBeVisible();
    await page.goBack();
    await expect(question).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(heading(page, 'Hilfe')).toBeFocused();
    await link(page, 'Lizenzen').click();
    await expect(heading(page, 'Lizenzen')).toBeFocused();
    await link(page, 'Zurück zu den Videos').click();
    await page.getByRole('button', { name: 'Vorlage Eins' }).click();
    await expect(trash).toBeVisible();
    await expect(question).toHaveCount(0);
    await trash.click();
    await expect(question.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
    await question.getByRole('button', { name: 'Löschen' }).click();
    await expect(trash).toHaveCount(0);
});

test('videos dropped on a page show up in the app', async ({ page }) => {
    await link(page, 'Hilfe').click();
    await expect(heading(page, 'Hilfe')).toBeFocused();
    await page.evaluate(() => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File(['no video'], 'a.mp4'));
        document.body.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    });
    await expect(page.getByRole('navigation').getByRole('listitem')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
});

test('the license page loads all texts, with data saving only when it is opened', async ({ page }) => {
    await saveData(page);
    const loaded: string[] = [];
    page.on('request', (request) => loaded.push(request.url()));
    await link(page, 'Hilfe').click();
    await expect(heading(page, 'Hilfe')).toBeVisible();
    expect(loaded.filter((url) => url.includes('NOTICES'))).toEqual([]);
    await link(page, 'Lizenzen').click();
    await expect(page.getByRole('row', { name: /^FFmpeg LGPL-2\.1\+/ })).toBeVisible();
    const text = page.locator('details', { hasText: 'FFmpeg 9.1' }).locator('pre');
    await expect(text).toContainText('GNU LESSER GENERAL PUBLIC LICENSE');
    await expect(text).toBeHidden();
    await page.locator('summary', { hasText: 'FFmpeg 9.1' }).press('Enter');
    await expect(text).toBeVisible();
    for (const name of ['ClipSheet', 'WireLayer', 'Mediabunny', 'Source Serif 4', 'musl', 'Independent JPEG Group'])
        await expect(page.locator('summary').getByText(name, { exact: true })).toHaveCount(1);
    const [file] = await Promise.all([
        page.waitForEvent('download'),
        link(page, 'Lizenztexte der Bestandteile herunterladen').click(),
    ]);
    expect(file.suggestedFilename()).toBe('THIRD_PARTY_NOTICES.md');
    await expect(page.getByRole('main')).not.toContainText('ffmpeg.wasm');
});

test('the license texts can be asked for again', async ({ page }) => {
    await saveData(page);
    // An answer with an error: a request that fails completely is reported in the console
    await page.evaluate(() => {
        const real = window.fetch;
        window.fetch = async () => {
            window.fetch = real;
            return new Response('', { status: 404 });
        };
    });
    await link(page, 'Lizenzen').click();
    await expect(page.getByText('Die Lizenztexte konnten nicht geladen werden')).toBeVisible();
    await button(page, 'Noch einmal versuchen').click();
    await expect(page.locator('details').first()).toBeVisible();
    await expect(page.getByText('Die Lizenztexte konnten nicht geladen werden')).toBeHidden();
});

for (const name of ['Hilfe', 'Lizenzen', 'Datenschutz'])
    test(`${name}: structure, external links and narrow windows`, async ({ page }) => {
        await link(page, name).click();
        await expect(heading(page, name)).toBeVisible();
        await expect(page.getByRole('main')).toHaveCount(1);
        await expect(page.getByRole('contentinfo')).toHaveCount(1);
        const levels = await page
            .getByRole('heading')
            .evaluateAll((all) => all.map((one) => Number(one.tagName.slice(1))));
        expect(levels).toEqual([1, ...levels.slice(1).map(() => 2)]);
        for (const external of await page.locator('a[href^=http]:not([download])').all()) {
            await expect(external).toHaveAttribute('rel', 'noopener noreferrer');
            await expect(external).toHaveAttribute('target', '_blank');
        }
        await expect(page.locator('body')).not.toContainText(/Kontaktb|Bogen/);
        await page.setViewportSize({ width: 390, height: 844 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    });
