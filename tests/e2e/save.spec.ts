import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { strip } from '../../src/core/strip';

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

async function open(page: Page, ...names: string[]) {
    const button = page.getByRole('button', { name: 'Videos auswählen' });
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
    await chooser.setFiles(names.map((name) => `tests/fixtures/${name}`));
    await page.getByRole('tab', { name: 'Speichern' }).click();
}
/** Like Firefox and Safari, also in Chromium */
const onlyDownloads = (page: Page) => page.evaluate(() => void delete window.showDirectoryPicker);
const ready = (page: Page) => expect(page.locator('[aria-busy=false] canvas')).toBeVisible();
const saveButton = (page: Page) => page.getByRole('button', { name: 'Diese Videovorschau speichern' });
const segment = (page: Page, group: string, name: string) =>
    page.getByRole('radiogroup', { name: group }).getByText(name, { exact: true });
// While the tab changes, both panels can be there
const more = (page: Page, tab = 'Speichern') =>
    page.getByRole('tabpanel', { name: tab }).getByRole('button', { name: 'Mehr Optionen' }).click();
const alert = (page: Page, text: string | RegExp) =>
    page.getByRole('complementary').locator('[role=alert], [role=status]:not(.sr-only)').filter({ hasText: text });

/** Whether leaving the page is questioned */
const warns = (page: Page) =>
    page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));

async function choose(page: Page, field: Locator, option: string) {
    await field.click();
    await page.getByRole('option', { name: option }).click();
}

async function download(page: Page) {
    const [file] = await Promise.all([page.waitForEvent('download'), saveButton(page).click()]);
    return { name: file.suggestedFilename(), bytes: new Uint8Array(readFileSync(await file.path())) };
}

/**
 * Size of the image, percent of its pixels that differ clearly from the preview at the same size, which are edges and
 * text, and the largest difference in brightness of a whole frame. One second makes at least 10 in the test videos.
 */
const compare = (page: Page, bytes: Uint8Array) =>
    page.locator('canvas').evaluate(
        async (canvas: HTMLCanvasElement, data) => {
            const image = await createImageBitmap(new Blob([new Uint8Array(data)]));
            const { width, height } = canvas;
            const ctx = new OffscreenCanvas(width, height).getContext('2d')!;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(image, 0, 0, width, height);
            const saved = ctx.getImageData(0, 0, width, height).data;
            ctx.drawImage(canvas, 0, 0);
            const shown = ctx.getImageData(0, 0, width, height).data;
            let different = 0;
            for (let i = 0; i < saved.length; i += 4)
                if ([0, 1, 2].some((c) => Math.abs(saved[i + c]! - shown[i + c]!) > 40)) different++;
            const all = canvas.getBoundingClientRect();
            const zoom = width / all.width;
            const frames = [...canvas.parentElement!.querySelectorAll('button')].map((button) => {
                const cell = button.getBoundingClientRect();
                const area = [cell.x - all.x, cell.y - all.y, cell.width, cell.height].map((v) => Math.round(v * zoom));
                const [x, y, w, h] = area as [number, number, number, number];
                let sum = 0;
                for (let row = y; row < y + h; row++)
                    for (let at = (row * width + x) * 4; at < (row * width + x + w) * 4; at += 4)
                        sum += saved[at]! - shown[at]!;
                return Math.abs(sum / (w * h));
            });
            return {
                width: image.width,
                different: (100 * different) / (width * height),
                frames: Math.max(...frames),
            };
        },
        [...bytes]
    );

/** The dialog cannot be automated; the private folder of the page has the same interface */
const fakeFolders = (page: Page) =>
    page.evaluate(() => {
        window.showDirectoryPicker = async () => navigator.storage.getDirectory();
    });
/** Images are downloads unless this is chosen */
const saveIn = (page: Page, place: string) => choose(page, page.getByRole('combobox', { name: 'Speichern in' }), place);
/** All files in the private folder with their sizes */
const files = (page: Page) =>
    page.evaluate(async () => {
        const found: Record<string, number> = {};
        const read = async (dir: FileSystemDirectoryHandle, path: string) => {
            for await (const entry of dir.values() as AsyncIterable<FileSystemFileHandle | FileSystemDirectoryHandle>)
                if (entry.kind === 'directory') await read(entry, `${path}${entry.name}/`);
                else found[path + entry.name] = (await entry.getFile()).size;
        };
        await read(await navigator.storage.getDirectory(), '');
        return found;
    });

test('saves the sheet as JPG and PNG, as the preview shows it and without metadata', async ({ page }) => {
    await onlyDownloads(page);
    await open(page, 'vp9.webm');
    await expect(page.getByText('In einen Ordner speichern können nur Chrome und Edge')).toBeVisible();
    await expect(page.getByText('Speichern in')).toBeHidden();
    await ready(page);
    for (const [format, signature] of [
        ['jpg', [0xff, 0xd8]],
        ['png', [0x89, 0x50]],
    ] as const) {
        await segment(page, 'Bildformat', format.toUpperCase()).click();
        await expect(page.getByRole('slider', { name: 'Qualität' })).toBeVisible({ visible: format === 'jpg' });
        const { name, bytes } = await download(page);
        expect(name).toBe(`vp9_4x5.${format}`);
        await expect(alert(page, `Als Download gespeichert: vp9_4x5.${format}`)).toBeVisible();
        await expect(page.getByRole('status').filter({ hasText: name }).first()).toBeAttached();
        await expect(saveButton(page)).toBeFocused();
        expect([...bytes.subarray(0, 2)]).toEqual(signature);
        expect(strip(bytes)).toEqual(bytes);
        const { width, different, frames } = await compare(page, bytes);
        expect(width).toBe(1920);
        expect(different).toBeLessThan(2);
        expect(frames).toBeLessThan(3);
    }
});

test('shows swapped frames and other sizes like the preview', async ({ page }) => {
    await onlyDownloads(page);
    await open(page, 'rotated-vp9.mp4');
    await ready(page);
    await page.getByRole('button', { name: /^Bild 3 von 20/ }).click();
    await page.getByRole('button', { name: '1 Sekunde vor' }).click();
    await ready(page);
    await segment(page, 'Breite der Videovorschau', '1280').click();
    const { bytes } = await download(page);
    const { width, different, frames } = await compare(page, bytes);
    expect(width).toBe(1280);
    expect(different).toBeLessThan(2);
    expect(frames).toBeLessThan(3);
});

test('saves every frame as its own file, also as downloads', async ({ page }) => {
    await onlyDownloads(page);
    await open(page, 'vp9.webm');
    await more(page);
    await page.getByText('Einzelbilder speichern', { exact: true }).click();
    const downloads: { name: string; path: Promise<string> }[] = [];
    page.on('download', (file) => downloads.push({ name: file.suggestedFilename(), path: file.path() }));
    const inPage = await page.evaluateHandle(() => {
        const encode = OffscreenCanvas.prototype.convertToBlob;
        const count = { value: 0 };
        OffscreenCanvas.prototype.convertToBlob = function (options) {
            count.value++;
            return encode.call(this, options);
        };
        return count;
    });
    await saveButton(page).click();
    await expect(alert(page, '21 Dateien als Download gespeichert: vp9_4x5.jpg')).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => downloads.length).toBe(21);
    // Only while the worker starts: in a hidden tab each takes a second
    expect(await inPage.evaluate(({ value }) => value)).toBeLessThan(10);
    const numbers = Array.from({ length: 20 }, (_, i) => `vp9_4x5_${String(i + 1).padStart(2, '0')}.jpg`);
    expect(downloads.map(({ name }) => name)).toEqual([...numbers, 'vp9_4x5.jpg']);
    for (const { path } of downloads) {
        const bytes = new Uint8Array(readFileSync(await path));
        expect(strip(bytes)).toEqual(bytes);
    }
    const last = [...readFileSync(await downloads.at(-2)!.path)];
    const size = await page.evaluate(async (data) => {
        const { width, height } = await createImageBitmap(new Blob([new Uint8Array(data)]));
        return [width, height];
    }, last);
    // The size of the video
    expect(size).toEqual([320, 180]);
});

test('builds the name from placeholders in the chosen language', async ({ page }) => {
    await open(page, 'vp9.webm');
    const field = page.getByRole('textbox', { name: 'Dateiname' });
    const example = page.getByRole('tabpanel', { name: 'Speichern' }).locator('p[dir=ltr]');
    await expect(field).toHaveValue('{Videoname}_{Raster}');
    await expect(example).toHaveText('vp9_4x5.jpg');
    await page.getByRole('group', { name: 'Baustein einfügen' }).getByRole('button', { name: 'Datum' }).click();
    await expect(field).toHaveValue('{Videoname}_{Raster}_{Datum}');
    await expect(example).toHaveText(/^vp9_4x5_\d{4}-\d\d-\d\d\.jpg$/);
    await field.fill('');
    await expect(example).toHaveText('1.jpg');
    await field.pressSequentially('{Dauer} a/b');
    await expect(example).toHaveText('00-10 a_b.jpg');
    await more(page);
    await choose(page, page.getByRole('combobox', { name: 'Dateiendung' }), 'Eigene Endung davor');
    await page.getByRole('textbox', { name: 'Eigene Endung' }).fill('klein');
    await expect(example).toHaveText('00-10 a_b.klein.jpg');
    await page.getByRole('button', { name: 'Sprache' }).click();
    await page.getByRole('menuitemradio', { name: 'English' }).click();
    await expect(page.getByRole('textbox', { name: 'File name' })).toHaveValue('{Duration} a/b');
});

test('is locked with a reason', async ({ page }) => {
    await onlyDownloads(page);
    await open(page, 'broken.mp4', 'vp9.webm');
    const button = saveButton(page);
    const isLocked = async (reason: string) => {
        await expect(button).toBeDisabled();
        await expect(button).toHaveAccessibleDescription(reason);
        await expect(page.locator('#save-locked')).toBeVisible();
    };
    await isLocked('Dieses Video kann ClipSheet nicht lesen.');
    await page.getByRole('navigation').getByRole('button', { name: 'vp9.webm' }).click();
    await ready(page);
    await expect(button).toBeEnabled();

    await page.getByRole('tab', { name: 'Raster' }).click();
    await more(page, 'Raster');
    await page.getByText('Feste Größe', { exact: true }).click();
    await page.getByText('Seitenverhältnis sperren', { exact: true }).click();
    const side = async (name: string, value: string) => {
        const field = page.getByRole('spinbutton', { name });
        await field.click();
        await field.press('ControlOrMeta+a');
        await field.pressSequentially(value);
        await field.blur();
    };
    await side('Breite in Pixeln', '16384');
    await side('Höhe in Pixeln', '16384');
    await isLocked('Das Bild wird zu groß');
    await side('Höhe in Pixeln', '200');
    await isLocked('Das Raster passt nicht in diese Bildgröße');
    await page.getByText('Feste Größe', { exact: true }).click();
    await expect(button).toBeEnabled();
});

test('saving goes before reading in the background, which is finished later', async ({ page }) => {
    await onlyDownloads(page);
    const names = ['anamorphic.avi', 'h264.mp4', 'mpeg4.avi', 'short.webm', 'vp9.mkv', 'vp9.webm', 'wmv2.wmv'];
    await open(page, ...names);
    const items = page.getByRole('navigation').getByRole('listitem');
    await expect(saveButton(page)).toBeEnabled();
    expect((await download(page)).name).toBe('anamorphic_4x5.jpg');
    await expect(alert(page, 'Als Download gespeichert')).toBeVisible();
    await expect(items.locator('img')).toHaveCount(names.length, { timeout: 60_000 });
    await ready(page);
});

test('cancels, and leaves the finished files', async ({ page }) => {
    await onlyDownloads(page);
    await open(page, 'vp9.webm');
    await ready(page);
    await more(page);
    await page.getByText('Einzelbilder speichern', { exact: true }).click();
    // Slow enough to be seen
    await page.evaluate(() => {
        // Without it the page encodes itself, not a worker
        Reflect.deleteProperty(OffscreenCanvas.prototype, 'transferToImageBitmap');
        const encode = OffscreenCanvas.prototype.convertToBlob;
        OffscreenCanvas.prototype.convertToBlob = async function (options) {
            await new Promise((resolve) => setTimeout(resolve, 200));
            return encode.call(this, options);
        };
    });
    let downloads = 0;
    page.on('download', () => downloads++);
    expect(await warns(page)).toBe(false);
    await saveButton(page).click();
    // Not a second time
    await saveButton(page).press('Enter');
    await expect(saveButton(page)).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByRole('progressbar')).toBeVisible();
    await expect.poll(() => downloads, { timeout: 30_000 }).toBeGreaterThan(1);
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuetext', /^([2-9]|1\d) von 20 Bildern$/);
    expect(await warns(page)).toBe(true);
    await page.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(alert(page, /Speichern abgebrochen.*Dateien sind schon gespeichert/)).toBeVisible();
    expect(downloads).toBeLessThan(21);
    expect(await warns(page)).toBe(false);
    await page.getByRole('button', { name: 'Meldung schließen' }).click();
    await expect(alert(page, 'Speichern abgebrochen')).toBeHidden();
    await expect(saveButton(page)).toBeFocused();
});

test('cancels while the worker encodes, and saves again', async ({ page }) => {
    await onlyDownloads(page);
    await open(page, 'vp9.webm');
    await ready(page);
    await more(page);
    await page.getByText('Einzelbilder speichern', { exact: true }).click();
    const downloads: { name: string; path: Promise<string> }[] = [];
    page.on('download', (file) => downloads.push({ name: file.suggestedFilename(), path: file.path() }));
    // The third image from now on that goes to the worker is held back until `release`
    await page.evaluate(() => {
        const post = Worker.prototype.postMessage;
        let count = 0;
        Worker.prototype.postMessage = function (this: Worker, ...args: Parameters<typeof post>) {
            const send = () => post.apply(this, args);
            if (!(args[0] as { bitmap?: ImageBitmap }).bitmap || ++count !== 3) return send();
            document.documentElement.dataset.held = '';
            window.addEventListener('release', send, { once: true });
        } as typeof post;
    });
    await saveButton(page).click();
    await expect(page.locator('html[data-held]')).toBeAttached();
    await page.getByRole('button', { name: 'Abbrechen' }).click();
    // At once, although the worker has not answered
    await expect(alert(page, /Speichern abgebrochen.*Dateien sind schon gespeichert/)).toBeVisible();
    const before = downloads.length;
    expect(before).toBeLessThan(20);

    // Waits for the image that is still being encoded
    await saveButton(page).click();
    await expect(saveButton(page)).toHaveAttribute('aria-busy', 'true');
    expect(downloads).toHaveLength(before);
    await page.evaluate(() => window.dispatchEvent(new Event('release')));
    await expect(alert(page, '21 Dateien als Download gespeichert: vp9_4x5.jpg')).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => downloads.length).toBe(before + 21);

    // The same files as from an undisturbed run: the late image is not among them
    await page.getByRole('button', { name: 'Meldung schließen' }).click();
    await saveButton(page).click();
    await expect.poll(() => downloads.length, { timeout: 30_000 }).toBe(before + 42);
    const files = await Promise.all(
        downloads.slice(before).map(async ({ name, path }) => ({ name, bytes: readFileSync(await path) }))
    );
    const numbers = Array.from({ length: 20 }, (_, i) => `vp9_4x5_${String(i + 1).padStart(2, '0')}.jpg`);
    expect(files.slice(0, 21).map(({ name }) => name)).toEqual([...numbers, 'vp9_4x5.jpg']);
    for (const [i, { name, bytes }] of files.slice(0, 21).entries())
        expect(bytes.equals(files[i + 21]!.bytes), name).toBe(true);
});

test('says when the image cannot be created', async ({ page }) => {
    await onlyDownloads(page);
    await open(page, 'vp9.webm');
    await page.evaluate(() => {
        // In the page, and on the way to the worker
        OffscreenCanvas.prototype.convertToBlob = () => Promise.reject(new DOMException('', 'EncodingError'));
        OffscreenCanvas.prototype.transferToImageBitmap = () => {
            throw new DOMException('', 'InvalidStateError');
        };
    });
    await saveButton(page).click();
    await expect(page.getByRole('alert')).toContainText('Das Bild konnte nicht erstellt werden');
    await expect(page.getByRole('alert')).toContainText('Schließe andere Tabs');
    // The preview is not affected
    await ready(page);
});

test('does not save an image that the browser has lost', async ({ page }) => {
    await onlyDownloads(page);
    await open(page, 'vp9.webm');
    await page.evaluate(() => {
        OffscreenCanvasRenderingContext2D.prototype.isContextLost = () => true;
    });
    await saveButton(page).click();
    await expect(page.getByRole('alert')).toContainText('Das Bild konnte nicht erstellt werden');
});

test.describe('in a folder', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium can write into folders');

    test('asks for the folder once and numbers or overwrites', async ({ page }) => {
        await page.evaluate(() => {
            window.showDirectoryPicker = () => Promise.reject(new DOMException('', 'AbortError'));
        });
        await open(page, 'vp9.webm');
        await ready(page);
        // Without a choice nothing is asked
        expect((await download(page)).name).toBe('vp9_4x5.jpg');
        await page.getByRole('button', { name: 'Meldung schließen' }).click();
        await saveIn(page, 'Eigener Ordner');
        await expect(page.getByText('Wird beim Speichern gewählt')).toBeVisible();
        await page.getByRole('combobox', { name: 'Speichern in' }).click();
        await expect(page.getByRole('option', { name: 'Neben den Videos' })).toBeDisabled();
        await page.keyboard.press('Escape');
        await expect(page.getByText('„Neben den Videos“ geht')).toBeVisible();
        // Closing the dialog is no error
        await saveButton(page).click();
        await expect(page.getByRole('progressbar')).toBeHidden();
        await expect(alert(page, /./)).toHaveCount(0);
        await expect(saveButton(page)).not.toHaveAttribute('aria-busy');

        await fakeFolders(page);
        await saveButton(page).click();
        await expect(alert(page, 'Gespeichert als vp9_4x5.jpg')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Ändern' })).toBeVisible();
        // Not asked again
        await page.evaluate(() => {
            window.showDirectoryPicker = () => Promise.reject(new Error('asked again'));
        });
        await saveButton(page).click();
        await expect(alert(page, 'Gespeichert als vp9_4x5_2.jpg')).toBeVisible();
        expect(Object.keys(await files(page)).sort()).toEqual(['vp9_4x5.jpg', 'vp9_4x5_2.jpg']);

        await more(page);
        await choose(page, page.getByRole('combobox', { name: 'Wenn die Datei schon da ist' }), 'Überschreiben');
        await page.getByRole('slider', { name: 'Qualität' }).press('Home');
        const before = await files(page);
        await saveButton(page).click();
        await expect(alert(page, 'Gespeichert als vp9_4x5.jpg')).toBeVisible();
        const after = await files(page);
        expect(Object.keys(after)).toHaveLength(2);
        expect(after['vp9_4x5.jpg']).toBeLessThan(before['vp9_4x5.jpg']!);
        expect(after['vp9_4x5_2.jpg']).toBe(before['vp9_4x5_2.jpg']);
    });

    /** A real video in a subfolder of the private folder, opened with "Ordner öffnen" */
    async function openFolder(page: Page) {
        const video = [...readFileSync('tests/fixtures/vp9.webm')];
        await page.evaluate(async (data) => {
            const root = await navigator.storage.getDirectory();
            const videos = await root.getDirectoryHandle('Videos', { create: true });
            const day = await videos.getDirectoryHandle('Tag 1', { create: true });
            const stream = await (await day.getFileHandle('a.webm', { create: true })).createWritable();
            await stream.write(new Uint8Array(data));
            await stream.close();
            window.showDirectoryPicker = async () => videos;
        }, video);
        await page.getByRole('button', { name: 'Ordner öffnen' }).click();
        await page.getByRole('tab', { name: 'Speichern' }).click();
        await ready(page);
    }

    test('saves beside the video, or with the same subfolders elsewhere', async ({ page }) => {
        await openFolder(page);
        await saveIn(page, 'Neben den Videos');
        await saveButton(page).click();
        await expect(alert(page, 'Gespeichert als a_4x5.jpg')).toBeVisible();
        const video = readFileSync('tests/fixtures/vp9.webm').length;
        expect(await files(page)).toEqual({
            'Videos/Tag 1/a.webm': video,
            'Videos/Tag 1/a_4x5.jpg': expect.any(Number),
        });

        await fakeFolders(page);
        await saveIn(page, 'Eigener Ordner');
        await saveButton(page).click();
        await expect.poll(async () => Object.keys(await files(page))).toContain('Tag 1/a_4x5.jpg');
        await more(page);
        await page.getByText('Unterordner übernehmen', { exact: true }).click();
        await page.getByText('Einzelbilder speichern', { exact: true }).click();
        await saveButton(page).click();
        await expect(alert(page, '21 Dateien gespeichert: a_4x5.jpg und die Einzelbilder')).toBeVisible();
        const all = Object.keys(await files(page));
        expect(all).toHaveLength(24);
        expect(all).toEqual(expect.arrayContaining(['a_4x5.jpg', 'a_4x5_01.jpg', 'a_4x5_20.jpg']));

        // A video from elsewhere has no folder
        await saveIn(page, 'Neben den Videos');
        await page.getByRole('button', { name: 'Videos hinzufügen' }).click();
        const item = page.getByRole('menuitem', { name: 'Videos auswählen' });
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), item.click()]);
        await chooser.setFiles('tests/fixtures/short.webm');
        await expect(page.getByRole('combobox', { name: 'Speichern in' })).toHaveText('Eigener Ordner');
    });

    test('says why it cannot write and leaves no half file', async ({ page }) => {
        await fakeFolders(page);
        await open(page, 'vp9.webm');
        await ready(page);
        await saveIn(page, 'Eigener Ordner');
        await page.evaluate(() => {
            FileSystemHandle.prototype.requestPermission = async () => 'denied';
        });
        await saveButton(page).click();
        await expect(page.getByRole('alert')).toContainText('ClipSheet darf hier nicht speichern');
        expect(await files(page)).toEqual({});

        for (const [error, title] of [
            ['QuotaExceededError', 'Der Speicherplatz reicht nicht'],
            ['NotFoundError', 'Der Ordner ist nicht mehr da'],
            ['InvalidStateError', 'Die Datei konnte nicht gespeichert werden'],
        ] as const) {
            await page.evaluate((name) => {
                FileSystemHandle.prototype.requestPermission = async () => 'granted';
                FileSystemWritableFileStream.prototype.write = async () => {
                    throw new DOMException('', name);
                };
            }, error);
            await saveButton(page).click();
            await expect(page.getByRole('alert')).toContainText(title);
            expect(await files(page)).toEqual({});
        }
    });
});
