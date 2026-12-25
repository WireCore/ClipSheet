import { expect, test as base, type Page } from '@playwright/test';
import { readFileSync, truncateSync, writeFileSync } from 'node:fs';
import { halves } from './pictures';

const test = base.extend<{ brokenPicture: boolean }>({
    /** Playwright's trace fetches pictures that could not be shown once more, which the CSP forbids */
    brokenPicture: [false, { option: true }],
    page: async ({ page, brokenPicture }, use) => {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (message) => {
            if (message.type() !== 'error') return;
            if (!brokenPicture || !message.text().startsWith("Connecting to 'blob:")) errors.push(message.text());
        });
        // Downloads, like in Firefox and Safari
        await page.addInitScript(() => void delete window.showDirectoryPicker);
        await page.goto('./');
        await use(page);
        expect(errors).toEqual([]);
    },
});
test.use({ locale: 'de-DE', viewport: { width: 1440, height: 900 } });

const LOGO = { name: 'Geheim.png', mimeType: 'image/png', buffer: halves(80, 40, [255, 0, 255]) };

async function pick(page: Page, click: () => Promise<void>, files: Parameters<Page['setInputFiles']>[1]) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), click()]);
    await chooser.setFiles(files);
}
async function open(page: Page) {
    await pick(page, () => page.getByRole('button', { name: 'Videos auswählen' }).click(), 'tests/fixtures/vp9.webm');
    await expect(page.locator('[aria-busy=false] canvas')).toBeVisible();
}
const field = (page: Page) => page.getByRole('button', { name: /^Vorlage / });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Vorlagen' });
const nameField = (page: Page) => dialog(page).getByRole('textbox');
const button = (page: Page, name: string) => dialog(page).getByRole('button', { name, exact: true });
/** The button that chooses a template */
const row = (page: Page, name: string) => dialog(page).locator('[data-row]').filter({ hasText: name });
const own = (page: Page) => dialog(page).getByRole('list', { name: 'Eigene' }).locator('[data-row]');
const status = (page: Page) => dialog(page).getByRole('status');
const alert = (page: Page) => dialog(page).getByRole('alert');
async function saveAs(page: Page, name: string) {
    await nameField(page).fill(name);
    await page.keyboard.press('Enter');
}
async function close(page: Page) {
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
}
const columns = (page: Page) => page.getByRole('group', { name: 'Spalten' });
const less = (page: Page) => page.getByRole('button', { name: 'Spalten verringern' }).click();
const logo = (page: Page) => page.getByRole('group', { name: 'Logo oder Overlay' });
async function showLogo(page: Page) {
    await page.getByRole('tab', { name: 'Aussehen' }).click();
    await page.getByRole('tabpanel', { name: 'Aussehen' }).getByRole('button', { name: 'Mehr Optionen' }).click();
}
async function chooseLogo(page: Page) {
    await showLogo(page);
    await logo(page).getByText('Logo', { exact: true }).click();
    await pick(page, () => logo(page).getByRole('button', { name: 'Wählen' }).click(), LOGO);
    await expect(logo(page).getByText(LOGO.name)).toBeVisible();
}
/** Whether the color of the logo is on the sheet */
const pink = (page: Page) =>
    page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
        const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
        for (let i = 0; i < data.length; i += 4)
            if (data[i]! > 200 && data[i + 1]! < 60 && data[i + 2]! > 200) return true;
        return false;
    });
/** Everything that the browser stores for the page, as text */
const storage = (page: Page) =>
    page.evaluate(async () => {
        const text = async (value: unknown): Promise<string> => {
            if (value instanceof Blob) {
                const { name = '' } = value as File;
                return `${name} ${value.type} ${new TextDecoder('latin1').decode(await value.arrayBuffer())}`;
            }
            if (typeof value !== 'object' || value === null) return String(value);
            const parts = Object.entries(value).map(async ([key, inner]) => `${key}: ${await text(inner)}`);
            return `${value.constructor.name} ${(await Promise.all(parts)).join('\n')}`;
        };
        const done = <T>(request: IDBRequest<T>) =>
            new Promise<T>((resolve, reject) => {
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });
        const found: Record<string, string> = {
            local: await text({ ...localStorage }),
            session: await text({ ...sessionStorage }),
        };
        for (const { name } of await indexedDB.databases()) {
            const db = await done(indexedDB.open(name!));
            for (const table of db.objectStoreNames) {
                const store = db.transaction(table).objectStore(table);
                const [keys, values] = await Promise.all([done(store.getAllKeys()), done(store.getAll())]);
                for (const [i, key] of keys.entries()) found[`${name}/${table}/${key}`] = await text(values[i]);
            }
            db.close();
        }
        return found;
    });

test('saves a template as a copy, chooses it again and shows later changes', async ({ page }) => {
    await open(page);
    await less(page);
    await page.getByRole('tab', { name: 'Aussehen' }).click();
    await page.getByRole('slider', { name: 'Ecken abrunden' }).press('End');
    await expect(field(page)).toHaveText('Eigene Einstellungen');
    await field(page).click();
    await expect(own(page)).toHaveCount(0);
    await expect(dialog(page).locator('[aria-pressed=true]')).toHaveCount(0);

    await button(page, 'Sichern').click();
    await expect(dialog(page).getByText('Gib der Vorlage einen Namen.')).toBeVisible();
    await saveAs(page, 'Filmclub');
    await expect(status(page)).toHaveText('Vorlage Filmclub gesichert');
    await expect(nameField(page)).toHaveValue('');
    await expect(own(page)).toHaveText([/^Filmclub\s*Runde Ecken, JPG\s*3 × 5$/]);
    await expect(row(page, 'Filmclub')).toHaveAttribute('aria-pressed', 'true');
    // Never replaced silently
    await saveAs(page, 'filmclub');
    await expect(own(page).filter({ hasText: 'filmclub (2)' })).toHaveAttribute('aria-pressed', 'true');
    await saveAs(page, 'Dicht');
    await expect(row(page, 'Dicht (2)')).toBeVisible();
    await row(page, 'Filmclub').first().click();
    await close(page);
    await expect(field(page)).toHaveText('Filmclub');
    await expect(field(page)).toBeFocused();

    await page.getByRole('tab', { name: 'Raster' }).click();
    await less(page);
    await expect(field(page)).toHaveText('Eigene Einstellungen');
    await field(page).click();
    await row(page, 'Zum Drucken').click();
    await expect(row(page, 'Zum Drucken')).toHaveAttribute('aria-pressed', 'true');
    await expect(own(page).first()).toContainText('3 × 5');
    await own(page).first().click();
    await button(page, 'Fertig').click();
    await expect(columns(page)).toHaveText('3');
});

test('a template brings its logo back, a built-in one only switches it off', async ({ page }) => {
    await open(page);
    await chooseLogo(page);
    await expect.poll(() => pink(page)).toBe(true);
    await field(page).click();
    await saveAs(page, 'Mit Logo');
    await expect(own(page)).toHaveText([/^Mit Logo\s*Eigenes Logo, JPG\s*4 × 5$/]);
    await row(page, 'Standard').click();
    await close(page);
    await expect.poll(() => pink(page)).toBe(false);
    await logo(page).getByText('Logo', { exact: true }).click();
    await expect(logo(page).getByText(LOGO.name)).toBeVisible();
    await logo(page).getByRole('button', { name: 'Bild entfernen' }).click();
    await expect.poll(() => pink(page)).toBe(false);

    await field(page).click();
    await row(page, 'Mit Logo').click();
    await close(page);
    await expect.poll(() => pink(page)).toBe(true);
    await expect(logo(page).getByText('Gespeichertes Bild')).toBeVisible();
    await expect(field(page)).toHaveText('Mit Logo');
    await logo(page).getByRole('button', { name: 'Bild entfernen' }).click();
    await expect(field(page)).toHaveText('Eigene Einstellungen');
});

test('deletes own templates after a question', async ({ page }) => {
    await open(page);
    await field(page).click();
    await expect(dialog(page).getByRole('button', { name: /löschen$/ })).toHaveCount(0);
    for (const name of ['Eins', 'Zwei', 'Zyan']) {
        await saveAs(page, name);
        await expect(status(page)).toHaveText(`Vorlage ${name} gesichert`);
    }
    const question = page.getByRole('alertdialog');
    const trash = (name: string) => button(page, `Vorlage ${name} löschen`);
    await trash('Zwei').click();
    await expect(question).toContainText('Vorlage „Zwei“ löschen?');
    await expect(question.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
    await expect(dialog(page)).toBeVisible();
    await expect(trash('Zwei')).toBeFocused();
    await expect(own(page)).toHaveCount(3);

    const confirm = async (name: string) => {
        await trash(name).click();
        await question.getByRole('button', { name: 'Löschen' }).click();
        await expect(status(page)).toHaveText(`Vorlage ${name} gelöscht`);
        await expect(question).toHaveCount(0);
    };
    await confirm('Zwei');
    await expect(row(page, 'Zyan')).toBeFocused();
    await expect(row(page, 'Zyan')).toHaveAttribute('aria-pressed', 'true');
    await confirm('Zyan');
    await expect(own(page)).toBeFocused();
    await expect(dialog(page).locator('[aria-pressed=true]')).toHaveCount(0);
    await confirm('Eins');
    await expect(row(page, 'Zum Drucken')).toBeFocused();
    await close(page);
    await expect(field(page)).toHaveText('Eigene Einstellungen');
    await page.reload();
    expect(Object.keys(await storage(page)).filter((key) => key.includes('template'))).toEqual([]);
});

test('the dialog keeps the focus and gives it back', async ({ page }) => {
    await open(page);
    await field(page).focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeVisible();
    for (let i = 0; i < 12; i++) {
        await page.keyboard.press('Tab');
        expect(await dialog(page).evaluate((element) => element.contains(document.activeElement))).toBe(true);
    }
    await close(page);
    await expect(field(page)).toBeFocused();
});

test('settings, template, logo, language and mode are still there after a reload', async ({ page }) => {
    await open(page);
    await chooseLogo(page);
    await field(page).click();
    await saveAs(page, 'Mit Logo');
    await expect(status(page)).toContainText('gesichert');
    await close(page);
    await page.getByRole('button', { name: 'Hell oder dunkel' }).click();
    await page.getByRole('button', { name: 'Sprache' }).click();
    await page.getByRole('menuitemradio', { name: 'English' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page
        .getByRole('button', { name: 'Sprache' })
        .or(page.getByRole('button', { name: 'Language' }))
        .click();
    await page.getByRole('menuitemradio', { name: 'Deutsch' }).click();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
    await open(page);
    await expect(field(page)).toHaveText('Mit Logo');
    await expect.poll(() => pink(page)).toBe(true);
    await showLogo(page);
    await expect(logo(page).getByText('Gespeichertes Bild')).toBeVisible();

    // Without any time between the last change and the end of the page
    await page.getByRole('tab', { name: 'Raster' }).click();
    await less(page);
    await page.reload();
    await open(page);
    await expect(columns(page)).toHaveText('3');
    await expect(field(page)).toHaveText('Eigene Einstellungen');
    await expect.poll(() => pink(page)).toBe(true);
});

test('language and mode are right from the first moment', async ({ page, context }) => {
    await page.getByRole('button', { name: 'Sprache' }).click();
    await page.getByRole('menuitemradio', { name: 'English' }).click();
    await page.getByRole('button', { name: 'Light or dark' }).click();
    const next = await context.newPage();
    await next.addInitScript(() => {
        const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
        new MutationObserver(() => {
            const title = document.querySelector('h1')?.textContent.trim();
            if (title) seen.push(`${title} ${document.documentElement.dataset.mode}`);
        }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true });
    });
    await next.goto('./');
    await expect(next.getByRole('heading', { level: 1 })).toBeVisible();
    const seen = await next.evaluate(() => (window as unknown as { seen: string[] }).seen);
    expect([...new Set(seen)]).toEqual(['Drop videos or folders here dark']);
    // Already before the app itself has been loaded
    await next.route('**/assets/*.js', () => {});
    await next.reload({ waitUntil: 'commit' });
    await expect(next.locator('body')).toHaveCSS('background-color', 'rgb(5, 5, 5)');
});

test('stores no file names, whatever the user does', async ({ page }) => {
    await open(page);
    await chooseLogo(page);
    await page.getByText('Eigenes Bild', { exact: true }).click();
    const image = page.getByRole('group', { name: 'Hintergrundbild' });
    await pick(page, () => image.getByRole('button', { name: 'Wählen' }).click(), LOGO);
    await expect(image.getByText(LOGO.name)).toBeVisible();
    await field(page).click();
    await saveAs(page, 'Filmclub');
    await expect(status(page)).toContainText('gesichert');
    const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Exportieren').click()]);
    const buffer = readFileSync(await file.path());
    await pick(page, () => button(page, 'Importieren').click(), {
        name: 'Quelldatei.json',
        mimeType: 'application/json',
        buffer,
    });
    await expect(own(page)).toHaveCount(2);
    await close(page);
    await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Diese Videovorschau speichern' }).click(),
    ]);
    await page.reload();
    const stored = await storage(page);
    // Two templates, two pictures, and the settings
    expect(Object.keys(stored)).toHaveLength(6);
    expect(stored).toHaveProperty(['clipsheet/kv/logo'], expect.stringContaining('PNG'));
    expect(stored.local).toContain('"logo":true');
    expect(Object.values(stored).join()).not.toMatch(/vp9|webm|Geheim|Quelldatei|SecretName/i);
});

test('exports a template with its logo and imports it beside the old one', async ({ page }) => {
    await open(page);
    await chooseLogo(page);
    await field(page).click();
    await saveAs(page, 'Film/Club: 1');
    await expect(status(page)).toContainText('gesichert');
    const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Exportieren').click()]);
    expect(file.suggestedFilename()).toBe('clipsheet-Film_Club_ 1.json');
    await expect(status(page)).toHaveText('Vorlage Film/Club: 1 exportiert');
    const content = JSON.parse(readFileSync(await file.path(), 'utf8'));
    expect(content).toMatchObject({ app: 'clipsheet', version: 1, name: 'Film/Club: 1', image: null });
    expect(Buffer.from(content.logo, 'base64').subarray(1, 4).toString()).toBe('PNG');

    await row(page, 'Standard').click();
    await pick(page, () => button(page, 'Importieren').click(), await file.path());
    await expect(status(page)).toHaveText('Vorlage Film/Club: 1 (2) importiert');
    await expect(own(page)).toHaveCount(2);
    // The current settings are left alone
    await expect(row(page, 'Standard')).toHaveAttribute('aria-pressed', 'true');
    await row(page, '(2)').click();
    await close(page);
    await expect.poll(() => pink(page)).toBe(true);
});

test.describe('damaged pictures', () => {
    test.use({ brokenPicture: true });

    test('refuses other files with a message and changes nothing', async ({ page }, testInfo) => {
        await open(page);
        await field(page).click();
        const good = { app: 'clipsheet', version: 1, name: 'A', settings: {} };
        const picture = Buffer.from('no picture').toString('base64');
        for (const [content, message] of [
            ['no json', 'Das ist keine Vorlage von ClipSheet'],
            [JSON.stringify({ ...good, app: 'other' }), 'Das ist keine Vorlage von ClipSheet'],
            [JSON.stringify({ ...good, version: 2 }), 'Diese Vorlage kommt aus einer anderen Version'],
            [JSON.stringify({ ...good, logo: picture }), 'Ein Bild in dieser Vorlage ist beschädigt'],
        ] as const) {
            await pick(page, () => button(page, 'Importieren').click(), {
                name: 'x.json',
                mimeType: 'application/json',
                buffer: Buffer.from(content),
            });
            await expect(alert(page)).toContainText(message);
            await expect(own(page)).toHaveCount(0);
        }
        // Takes no room on the disk
        const huge = testInfo.outputPath('huge.json');
        writeFileSync(huge, '');
        truncateSync(huge, 100 * 1024 * 1024 + 1);
        await pick(page, () => button(page, 'Importieren').click(), huge);
        await expect(alert(page)).toContainText('Diese Datei ist zu groß');
        await expect(row(page, 'Standard')).toHaveAttribute('aria-pressed', 'true');
        await button(page, 'Meldung schließen').click();
        await expect(alert(page)).toHaveCount(0);
        await expect(nameField(page)).toBeFocused();
        expect(Object.keys(await storage(page)).filter((key) => key.includes('template'))).toEqual([]);
    });

    test('starts with damaged data', async ({ page }) => {
        await page.evaluate(async () => {
            localStorage.setItem('clipsheet.settings', '{"settings":{"cols":"x","rows":99,"logo":true},"template":7}');
            localStorage.setItem('clipsheet.lang', 'xx');
            localStorage.setItem('clipsheet.mode', '"><b>');
            const db = await new Promise<IDBDatabase>((resolve) => {
                const request = indexedDB.open('clipsheet', 1);
                request.onsuccess = () => resolve(request.result);
            });
            const store = db.transaction('kv', 'readwrite').objectStore('kv');
            store.put(new Blob(['no picture']), 'logo');
            store.put(5, 'image');
            store.put({ name: 'Halb', settings: 'x', image: 3 }, 'template:a');
            store.put('x', 'template:b');
            store.put(
                { name: 'Kaputt', settings: { logo: true }, image: null, logo: new Blob(['no picture']) },
                'template:d'
            );
            store.put({ name: {}, settings: {} }, 'template:c');
            await new Promise((resolve) => (store.transaction.oncomplete = resolve));
            db.close();
        });
        await page.reload();
        await expect(page.locator('html')).toHaveAttribute('lang', 'de');
        await expect(page.locator('html')).not.toHaveAttribute('data-mode');
        await open(page);
        await expect(columns(page)).toHaveText('4');
        await expect(page.getByRole('group', { name: 'Zeilen' })).toHaveText('8');
        const lost = page.getByRole('complementary').getByRole('alert');
        await expect(lost).toContainText('Das Logo fehlt');
        await lost.getByRole('button', { name: 'Meldung schließen' }).click();
        await expect(lost).toHaveCount(0);
        await expect(field(page)).toBeFocused();
        await field(page).click();
        await expect(own(page)).toHaveText([/^Halb\s*Zeitstempel, Kopfzeile, JPG\s*4 × 5$/, /^Kaputt/]);
        await own(page).first().click();
        await expect(own(page).first()).toHaveAttribute('aria-pressed', 'true');
        await expect(alert(page)).toHaveCount(0);
        await row(page, 'Kaputt').click();
        await expect(alert(page)).toContainText('Das Logo fehlt');
    });
});

for (const [name, break_] of [
    ['no storage', () => Object.defineProperty(window, 'indexedDB', { value: undefined })],
    [
        'forbidden storage',
        () => {
            for (const key of ['indexedDB', 'localStorage'])
                Object.defineProperty(window, key, {
                    get: () => {
                        throw new DOMException('', 'SecurityError');
                    },
                });
        },
    ],
    [
        'a full disk',
        () => {
            const { put } = IDBObjectStore.prototype;
            IDBObjectStore.prototype.put = function (...args) {
                const request = put.apply(this, args);
                this.transaction.abort();
                return request;
            };
        },
    ],
] as const)
    test(`works with ${name} and says that a template could not be saved`, async ({ page }) => {
        await page.addInitScript(break_);
        await page.reload();
        await open(page);
        await chooseLogo(page);
        await expect.poll(() => pink(page)).toBe(true);
        await field(page).click();
        await saveAs(page, 'Filmclub');
        await expect(alert(page)).toContainText('Die Vorlage konnte nicht gesichert werden');
        await expect(nameField(page)).toHaveValue('Filmclub');
        await expect(own(page)).toHaveCount(0);
        await row(page, 'Dicht').click();
        await close(page);
        await page.getByRole('tab', { name: 'Raster' }).click();
        await expect(columns(page)).toHaveText('6');
    });

test('two tabs do not lose templates of each other', async ({ page, context }) => {
    const other = await context.newPage();
    await other.addInitScript(() => void delete window.showDirectoryPicker);
    await other.goto('./');
    for (const tab of [page, other]) {
        await open(tab);
        await field(tab).click();
        await expect(dialog(tab)).toBeVisible();
    }
    // Both lists are open and empty
    await saveAs(page, 'Eins');
    await expect(own(page)).toHaveCount(1);
    await saveAs(other, 'Eins');
    await expect(status(other)).toHaveText('Vorlage Eins (2) gesichert');
    await expect(own(other)).toHaveCount(2);
    await saveAs(page, 'Drei');
    await expect(own(page)).toHaveCount(3);
    // Deleted there, it does not come back from here
    await button(other, 'Vorlage Eins löschen').click();
    await other.getByRole('alertdialog').getByRole('button', { name: 'Löschen' }).click();
    await expect(status(other)).toContainText('gelöscht');
    await saveAs(page, 'Vier');
    await expect(own(page)).toHaveText([/^Drei/, /^Eins \(2\)/, /^Vier/]);
    await close(page);
    await close(other);

    // The last change wins; closing the other tab later does not undo it
    await less(other);
    await less(page);
    await less(page);
    await page.waitForTimeout(500);
    await other.close();
    await page.reload();
    await open(page);
    await expect(columns(page)).toHaveText('2');
    await field(page).click();
    await expect(own(page)).toHaveCount(3);
});

test('the dialog fits into a narrow window', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await field(page).click();
    await saveAs(page, 'Sommerreise'.repeat(12));
    await expect(own(page)).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    const inside = await dialog(page).evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(inside).toBeLessThanOrEqual(0);
    await expect(button(page, 'Fertig')).toBeInViewport();
});

test('nothing else can be started while a template is being saved, and the focus stays', async ({ page }) => {
    await open(page);
    await field(page).click();
    await saveAs(page, 'Eins');
    await expect(own(page)).toHaveCount(1);
    // Storage that takes a while
    await page.evaluate(() => {
        const { open: real } = IDBFactory.prototype;
        IDBFactory.prototype.open = function (...args) {
            const request = real.apply(this, args);
            const proxy = { result: null as unknown, error: null, onsuccess: () => {}, onerror: () => {} };
            request.onsuccess = () =>
                setTimeout(() => {
                    proxy.result = request.result;
                    proxy.onsuccess();
                }, 700);
            return proxy as unknown as IDBOpenDBRequest;
        };
    });
    await nameField(page).fill('Zwei');
    await button(page, 'Sichern').click();
    for (const name of ['Importieren', 'Exportieren', 'Vorlage Eins löschen', 'Sichern'])
        await expect(button(page, name)).toBeDisabled();
    await expect(row(page, 'Dicht')).toHaveAttribute('aria-disabled', 'true');
    await row(page, 'Dicht').click({ force: true });
    await button(page, 'Vorlage Eins löschen').click({ force: true });
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await button(page, 'Sichern').focus();
    await expect(button(page, 'Sichern')).toBeFocused();
    await expect(status(page)).toHaveText('Vorlage Zwei gesichert');
    await expect(button(page, 'Sichern')).toBeFocused();
    await expect(row(page, 'Zwei')).toHaveAttribute('aria-pressed', 'true');
    await expect(button(page, 'Importieren')).toBeEnabled();
});

test('an image saved right after a template was chosen has its logo', async ({ page }) => {
    await open(page);
    await chooseLogo(page);
    await field(page).click();
    await saveAs(page, 'Mit Logo');
    await row(page, 'Standard').click();
    // Reading a picture takes a while
    await page.evaluate(() => {
        const { decode } = HTMLImageElement.prototype;
        HTMLImageElement.prototype.decode = async function () {
            await new Promise((resolve) => setTimeout(resolve, 1500));
            return decode.call(this);
        };
    });
    await row(page, 'Mit Logo').click();
    await close(page);
    expect(await pink(page)).toBe(false);
    const [file] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Diese Videovorschau speichern' }).click(),
    ]);
    const found = await page.evaluate(
        async (bytes) => {
            const image = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
            const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
            ctx.drawImage(image, 0, 0);
            const { data } = ctx.getImageData(0, 0, image.width, image.height);
            for (let i = 0; i < data.length; i += 4)
                if (data[i]! > 200 && data[i + 1]! < 60 && data[i + 2]! > 200) return true;
            return false;
        },
        [...readFileSync(await file.path())]
    );
    expect(found).toBe(true);
});
