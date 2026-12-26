import { expect, test as base, type Locator, type Page } from '@playwright/test';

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
const NARROW = { width: 390, height: 844 };
test.use({ locale: 'de-DE', viewport: { width: 1440, height: 900 } });

const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
const ready = (page: Page) => expect(page.locator('[aria-busy=false] canvas')).toBeVisible({ timeout: 30_000 });
const top = (locator: Locator) => locator.evaluate((element) => element.getBoundingClientRect().top);

async function open(page: Page, ...names: string[]) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button(page, 'Videos auswählen').click()]);
    await chooser.setFiles(names.map((name) => `tests/fixtures/${name}`));
}
const drop = (page: Page, name: string) =>
    page.evaluate((fileName) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File(['x'], fileName, { lastModified: 0 }));
        document.body.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    }, name);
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
/** Every image waits for the event `release` before it is encoded */
const hold = (page: Page) =>
    page.evaluate(() => {
        // Without it the page encodes itself, not a worker
        Reflect.deleteProperty(OffscreenCanvas.prototype, 'transferToImageBitmap');
        const real = OffscreenCanvas.prototype.convertToBlob;
        OffscreenCanvas.prototype.convertToBlob = async function (options) {
            await new Promise((resolve) => window.addEventListener('release', resolve, { once: true }));
            return real.call(this, options);
        };
    });
const release = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('release')));

test('the preview is in the middle and stays there when a frame is chosen', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1300 });
    await open(page, 'vp9.webm');
    await ready(page);
    const sheet = page.getByRole('toolbar', { name: 'Bilder, mit den Pfeiltasten wechseln' });
    const main = (await page.getByRole('main').boundingBox())!;
    const box = (await sheet.boundingBox())!;
    const off = (one: 'x' | 'y', size: 'width' | 'height') =>
        Math.abs(box[one] + box[size] / 2 - main[one] - main[size] / 2);
    expect(off('x', 'width')).toBeLessThanOrEqual(1);
    expect(off('y', 'height')).toBeLessThanOrEqual(30);
    await page.locator('#frame-2').click();
    await expect(button(page, 'Auswahl schließen')).toBeVisible();
    expect(await sheet.boundingBox()).toEqual(box);
    // One that does not fit begins below the heading and can be scrolled
    await page.setViewportSize({ width: 1440, height: 500 });
    await expect.poll(async () => (await top(sheet)) > (await top(heading(page, 'Vorschau')))).toBe(true);
});

test.describe('in a narrow window', () => {
    test.use({ viewport: NARROW });

    for (const file of ['vp9.webm', 'mpeg4.avi'])
        test(`the controls stay where they are while ${file} is opened`, async ({ page }) => {
            await page.evaluate(() => {
                const seen: Record<string, number[]> = {};
                const look = () => {
                    const all = [...document.querySelectorAll('button')].find((one) =>
                        one.innerText.startsWith('Alle ')
                    );
                    const parts = {
                        tabs: document.querySelector('[role=tablist]'),
                        all,
                        list: document.querySelector('nav'),
                    };
                    for (const [name, part] of Object.entries(parts))
                        if (part) (seen[name] ??= []).push(part.getBoundingClientRect().top);
                };
                // After the frame has been painted
                const next = () => requestAnimationFrame(() => setTimeout(() => (look(), next())));
                next();
                Object.assign(window, { seen });
            });
            await open(page, file, 'wmv2.wmv');
            await ready(page);
            if (file === 'mpeg4.avi') {
                await expect(page.getByText('Das Lesen dauert bei diesem Format länger')).toBeInViewport({ ratio: 1 });
                await button(page, 'Hinweis schließen').click();
            }
            const seen = await page.evaluate(() => (window as unknown as { seen: Record<string, number[]> }).seen);
            expect(Object.keys(seen)).toEqual(['tabs', 'all', 'list']);
            for (const [name, tops] of Object.entries(seen))
                expect(Math.max(...tops) - Math.min(...tops), name).toBeLessThanOrEqual(1);
        });

    test('the list stays where it is while the preview above it grows', async ({ page }) => {
        await open(page, 'short.webm', 'vp9.webm');
        await ready(page);
        const entry = page.getByRole('navigation').getByRole('button', { name: 'vp9.webm' });
        // Also after a choice, on whose way to the preview the browser must not hold on to the list
        await entry.click();
        await expect(heading(page, 'Vorschau')).toBeInViewport();
        await expect.poll(() => page.evaluate(() => document.documentElement.style.overflowAnchor)).toBe('');
        // Nothing has to be scrolled for this one
        await entry.evaluate((one: HTMLElement) => one.click());
        await expect.poll(() => page.evaluate(() => document.documentElement.style.overflowAnchor)).toBe('');
        await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
        const before = await top(entry);
        await page.getByRole('main').evaluate((main) => (main.style.paddingBottom = '300px'));
        await page.evaluate(
            () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        );
        expect(Math.abs((await top(entry)) - before)).toBeLessThanOrEqual(1);
    });

    test('Tab goes from the preview to the settings to the list', async ({ page }) => {
        await open(page, 'vp9.webm');
        await ready(page);
        const areas = () =>
            page.evaluate(() => [...document.querySelectorAll('main, aside, nav')].map(({ tagName }) => tagName));
        expect(await areas()).toEqual(['MAIN', 'ASIDE', 'NAV']);
        const search = page.getByRole('searchbox');
        await search.fill('vp9');
        // Keeps its focus and its text where the list comes first again
        await page.setViewportSize({ width: 1440, height: 900 });
        await expect.poll(areas).toEqual(['NAV', 'MAIN', 'ASIDE']);
        await expect(search).toBeFocused();
        await expect(search).toHaveValue('vp9');
    });

    test('notices cover neither the focus nor most of the window', async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 640 });
        await open(page, 'mpeg4.avi');
        await ready(page);
        await button(page, 'Mehr Optionen').click();
        await page.getByText('Feste Größe', { exact: true }).click();
        // The options are still unfolding, which moves the field
        await expect
            .poll(() => page.getByRole('complementary').evaluate((one) => one.getAnimations({ subtree: true }).length))
            .toBe(0);
        const height = page.getByRole('spinbutton', { name: 'Höhe in Pixeln' });
        await height.evaluate((one) => {
            one.focus({ preventScroll: true });
            scrollBy(0, one.getBoundingClientRect().bottom - innerHeight + 150);
        });
        const notices = page.locator('#notices');
        /** Whether what has the focus lies above the notices, or is one of them */
        const free = () =>
            notices.evaluate((element) => {
                const focused = document.activeElement!;
                const place = focused.getBoundingClientRect();
                const above = place.top >= 0 && place.bottom <= element.getBoundingClientRect().top + 1;
                return above || element.contains(focused);
            });
        const before = (await notices.boundingBox())!.height;
        // The warning appears while its own field has the focus
        await height.press('ControlOrMeta+a');
        await height.pressSequentially('16384');
        await height.press('Enter');
        await expect(page.getByRole('alert')).toContainText('Das Bild wird zu groß');
        await expect.poll(async () => (await notices.boundingBox())!.height).toBeGreaterThan(before);
        expect((await notices.boundingBox())!.height).toBeLessThanOrEqual(320);
        await expect(height).toBeFocused();
        await expect.poll(free).toBe(true);

        // The preview gets its new size only later, and the browser does not keep the field in place
        await page.evaluate(() => (document.documentElement.style.overflowAnchor = 'none'));
        await page
            .getByRole('main')
            .evaluate((main: HTMLElement) => (main.style.minHeight = `${main.offsetHeight + 300}px`));
        await expect(height).toBeFocused();
        await expect.poll(free).toBe(true);

        await page.locator('#frame-0').focus();
        for (let i = 0; i < 40; i++) {
            await page.keyboard.press('Tab');
            if (await page.evaluate(() => document.activeElement === document.body)) break;
            await expect
                .poll(free, { message: await page.evaluate(() => document.activeElement!.outerHTML.slice(0, 200)) })
                .toBe(true);
        }
    });

    test('a grid that does not fit leaves the place of the preview as it is', async ({ page }) => {
        await open(page, 'vp9.webm');
        await ready(page);
        await button(page, 'Mehr Optionen').click();
        await page.getByText('Feste Größe', { exact: true }).click();
        await page.getByText('Seitenverhältnis sperren', { exact: true }).click();
        for (const [name, pixels] of Object.entries({ Breite: '1200', Höhe: '200' })) {
            const field = page.getByRole('spinbutton', { name: `${name} in Pixeln` });
            await field.fill(pixels);
            await field.blur();
        }
        const settings = page.getByRole('complementary');
        const place = () => settings.evaluate((one) => one.getBoundingClientRect().top + scrollY);
        await expect(page.locator('#frame-0')).toBeVisible();
        const before = await place();
        for (let i = 0; i < 3; i++) await button(page, 'Zeilen erhöhen').click();
        await expect(page.getByRole('alert')).toContainText('Das Raster passt nicht');
        await expect(page.locator('#frame-0')).toHaveCount(0);
        expect(Math.abs((await place()) - before)).toBeLessThanOrEqual(1);
    });
});

for (const width of [720, 320])
    test(`everything fits into ${width} px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 450 });
        const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        expect(await overflow()).toBe(0);
        await open(page, 'broken.mp4', 'vp9.webm');
        await expect(heading(page, 'Dieses Video ist beschädigt')).toBeVisible();
        expect(await overflow()).toBe(0);
        await page.getByRole('navigation').getByRole('button', { name: 'vp9.webm' }).click();
        await ready(page);
        await page.locator('#frame-2').click();
        for (const name of ['Raster', 'Beschriftung', 'Aussehen', 'Speichern']) {
            await tab(page, name).click();
            await button(page.getByRole('tabpanel', { name, exact: true }), 'Mehr Optionen').click();
            expect(await overflow(), name).toBe(0);
        }
        await page.getByRole('button', { name: 'Vorlage Standard' }).click();
        await expect(button(page, 'Fertig')).toBeVisible();
        expect(await page.getByRole('dialog').evaluate((one) => one.scrollWidth - one.clientWidth)).toBe(0);
    });

test('a page says that saving is paused', async ({ page }) => {
    await page.evaluate(() => delete window.showDirectoryPicker);
    await open(page, 'short.webm', 'vp9.webm');
    await hold(page);
    await button(page, 'Alle 2 speichern').click();
    await link(page, 'Hilfe').click();
    await expect(heading(page, 'Hilfe')).toBeFocused();
    const status = page.getByRole('main').getByRole('status');
    await expect(status).toBeEmpty();
    await link(page, 'Zurück zu den Videos').click();
    await button(page, 'Anhalten').click();
    await link(page, 'Hilfe').click();
    await expect(heading(page, 'Hilfe')).toBeFocused();
    await expect(status).toHaveText('Speichern angehalten');
    await link(page, 'Zurück zu den Videos').click();
});

test('a page says that saving failed', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium can save into a folder');
    await fakeFolder(page);
    await open(page, 'short.webm', 'vp9.webm');
    await intoFolder(page);
    await hold(page);
    await page.evaluate(() => {
        FileSystemWritableFileStream.prototype.write = () => Promise.reject(new DOMException('', 'QuotaExceededError'));
    });
    await button(page, 'Alle 2 speichern').click();
    await link(page, 'Datenschutz').click();
    await expect(heading(page, 'Datenschutz')).toBeFocused();
    const status = page.getByRole('main').getByRole('status');
    await expect(status).toBeEmpty();
    await expect(async () => {
        await release(page);
        await expect(status).toHaveText('Speichern angehalten. Der Speicherplatz reicht nicht', { timeout: 500 });
    }).toPass();
    await expect(heading(page, 'Datenschutz')).toBeFocused();
});

test('every refusal of access is shown and announced', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium can save into a folder');
    await fakeFolder(page);
    await page.evaluate(() => (FileSystemHandle.prototype.requestPermission = async () => 'denied'));
    await open(page, 'short.webm', 'vp9.webm');
    await intoFolder(page);
    await button(page, 'Alle 2 speichern').click();
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Klicke auf „Weiter“');
    // Only a new element is announced again although its text is the same
    for (let i = 0; i < 2; i++) {
        await alert.evaluate((element) => element.setAttribute('data-old', ''));
        await button(page, 'Weiter').click();
        await expect(page.locator('[role=alert]:not([data-old])')).toContainText('Der Zugriff wurde wieder abgelehnt');
        await expect(alert).toHaveCount(1);
        await expect(button(page, 'Weiter')).toBeFocused();
    }
});

test('a run says what happens to dropped videos, and the open tab stays', async ({ page }) => {
    await page.evaluate(() => delete window.showDirectoryPicker);
    await open(page, 'short.webm', 'vp9.webm');
    await tab(page, 'Aussehen').click();
    await hold(page);
    await button(page, 'Alle 2 speichern').click();
    await expect(heading(page, 'Videovorschauen werden gespeichert')).toBeFocused();
    const added = page.getByRole('status').getByText('Neue Videos hinzugefügt');
    await expect(added).toHaveCount(0);
    await drop(page, 'new.mp4');
    await expect(added).toBeVisible();
    await button(page, 'Abbrechen').click();
    await expect(button(page, 'Zurück zu den Videos')).toBeVisible();
    await expect(added).toHaveCount(0);
    await button(page, 'Zurück zu den Videos').click();
    await expect(page.getByRole('navigation').getByRole('listitem')).toHaveCount(3);
    await expect(tab(page, 'Aussehen')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel', { name: 'Aussehen' })).toBeVisible();
});

test('a run also says it about dropped videos that are in the list, but not in the run', async ({ page }) => {
    await page.evaluate(() => delete window.showDirectoryPicker);
    await open(page, 'vp9.webm');
    await drop(page, 'other.mp4');
    const list = page.getByRole('navigation');
    await expect(list.getByRole('listitem')).toHaveCount(2);
    await list.getByRole('listitem').filter({ hasText: 'vp9.webm' }).locator('label').click();
    await hold(page);
    await button(list, 'Auswahl speichern').click();
    await expect(page.getByRole('row')).toHaveCount(2);
    await drop(page, 'other.mp4');
    await expect(page.getByRole('status').getByText('Neue Videos hinzugefügt')).toBeVisible();
    await button(page, 'Abbrechen').click();
    await button(page, 'Zurück zu den Videos').click();
    await expect(list.getByRole('listitem')).toHaveCount(2);
});

test('the selection counts and saves videos that the search hides', async ({ page }) => {
    await page.evaluate(() => delete window.showDirectoryPicker);
    await open(page, 'short.webm', 'vp9.webm');
    const list = page.getByRole('navigation');
    await list.locator('label').first().click();
    await list.getByRole('searchbox').fill('vp9');
    await expect(list.getByRole('listitem')).toHaveCount(1);
    await expect(list.getByText('2 von 2 ausgewählt')).toBeVisible();
    await button(list, 'Auswahl speichern').click();
    await expect(page.getByRole('row')).toHaveCount(3);
});

test('with the keyboard only: add a video, swap a frame, change every tab and save', async ({ page }) => {
    await page.evaluate(() => delete window.showDirectoryPicker);
    /** Presses Tab until `target` has the focus, which has to be visible all the way */
    const reach = async (target: Locator, key = 'Tab') => {
        for (let i = 0; i < 60; i++) {
            const stop = await page.evaluate(() => {
                const focused = document.activeElement!;
                const { top, bottom, left, right } = focused.getBoundingClientRect();
                const inside = top >= 0 && left >= 0 && bottom <= innerHeight && right <= innerWidth;
                // The ring of a field is around its frame, that of a hidden checkbox around its label or a part of it
                const label = focused.closest('label');
                const ring = [
                    focused,
                    focused.parentElement!,
                    ...(label ? [label, ...label.querySelectorAll('*')] : []),
                ].some((one) => {
                    const { outlineStyle, outlineWidth } = getComputedStyle(one);
                    return outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2;
                });
                return {
                    visible: focused === document.body || (inside && ring),
                    what: focused.outerHTML.slice(0, 200),
                };
            });
            if (i) expect(stop.visible, stop.what).toBe(true);
            if (await target.evaluate((element) => element === document.activeElement)) return;
            await page.keyboard.press(key);
        }
        throw new Error(`Not reached: ${target}`);
    };
    const choose = button(page, 'Videos auswählen');
    await reach(choose);
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Enter')]);
    await chooser.setFiles('tests/fixtures/vp9.webm');
    await expect(heading(page, 'Vorschau')).toBeFocused();
    await ready(page);

    await page.keyboard.press('Tab');
    await expect(page.locator('#frame-0')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#frame-1')).toHaveAccessibleName('Bild 2 von 20, 00:00:00');
    await page.keyboard.press('Enter');
    await reach(page.getByRole('button', { name: '1 Sekunde vor' }));
    await page.keyboard.press('Enter');
    await expect(page.locator('#frame-1')).toHaveAccessibleName('Bild 2 von 20, 00:00:01');
    await page.keyboard.press('Escape');
    await expect(page.locator('#frame-1')).toBeFocused();

    await reach(tab(page, 'Raster'));
    await reach(button(page, 'Spalten verringern'));
    await page.keyboard.press('Space');
    await expect(page.getByRole('group', { name: 'Spalten' })).toHaveText('3');
    await reach(tab(page, 'Raster'), 'Shift+Tab');
    await page.keyboard.press('ArrowRight');
    await reach(page.getByRole('switch', { name: 'Kopfzeile' }));
    await page.keyboard.press('Space');
    await expect(page.getByRole('switch', { name: 'Kopfzeile' })).not.toBeChecked();
    await reach(tab(page, 'Beschriftung'), 'Shift+Tab');
    await page.keyboard.press('ArrowRight');
    await reach(button(page, 'Weiß'));
    await page.keyboard.press('Enter');
    await expect(button(page, 'Weiß')).toHaveAttribute('aria-pressed', 'true');
    await reach(tab(page, 'Aussehen'), 'Shift+Tab');
    await page.keyboard.press('ArrowRight');
    await reach(page.getByRole('radio', { name: 'JPG' }));
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('radio', { name: 'PNG' })).toBeChecked();
    await reach(button(page, 'Diese Videovorschau speichern'));
    const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
    expect(file.suggestedFilename()).toBe('vp9_3x5.png');
    await expect(page.getByText('Als Download gespeichert: vp9_3x5.png').last()).toBeVisible();
    await expect(button(page, 'Diese Videovorschau speichern')).toBeFocused();
});

test('forced colors keep the swatches and show what is chosen', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium can imitate them');
    await page.emulateMedia({ forcedColors: 'active' });
    await open(page, 'vp9.webm');
    await ready(page);
    await page.locator('#frame-2').click();
    await expect(page.locator('#frame-2')).not.toHaveCSS('box-shadow', 'none');
    await tab(page, 'Aussehen').click();
    await expect(button(page, 'Schwarz')).toHaveCSS('background-color', 'rgb(11, 11, 11)');
});
