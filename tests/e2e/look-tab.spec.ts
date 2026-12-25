import { expect, test as base, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { strip } from '../../src/core/strip';
import { halves, huge, withExif } from './pictures';

declare global {
    interface Window {
        /** Pictures of the preview that are compared with later ones */
        kept: ImageData;
        /** How often frames had to be read */
        lookReads: number;
    }
}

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
        await page.goto('./');
        // Downloads, like in Firefox and Safari
        await page.evaluate(() => void delete window.showDirectoryPicker);
        await use(page);
        expect(errors).toEqual([]);
    },
});
test.use({ locale: 'de-DE', viewport: { width: 1440, height: 900 } });

const GREEN: [number, number, number] = [0, 192, 0];
const BLUE: [number, number, number] = [0, 0, 192];
const picture = (buffer: Buffer, name = 'Muster.png', mimeType = 'image/png') => ({ name, mimeType, buffer });
const PICTURE = picture(halves(100, 100, GREEN, BLUE));
const LOGO = picture(halves(80, 40, [255, 0, 255]), 'Logo.png');
const NOTES = picture(Buffer.from('no picture'), 'Notizen.txt', 'text/plain');

async function open(page: Page) {
    const button = page.getByRole('button', { name: 'Videos auswählen' });
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
    await chooser.setFiles('tests/fixtures/vp9.webm');
    await expect(page.locator('[aria-busy=false] canvas')).toBeVisible();
    await page.getByRole('tab', { name: 'Aussehen' }).click();
}
const panel = (page: Page) => page.getByRole('tabpanel', { name: 'Aussehen' });
const more = (page: Page) => panel(page).getByRole('button', { name: 'Mehr Optionen' }).click();
const part = (page: Page, name: string) => panel(page).getByRole('group', { name, exact: true });
const image = (page: Page) => part(page, 'Hintergrundbild');
const logo = (page: Page) => part(page, 'Logo oder Overlay');
const flip = (page: Page, group: string, name: string) =>
    part(page, group).getByText(name, { exact: true }).first().click();
async function choose(page: Page, group: string, file: ReturnType<typeof picture>, button: 'Wählen' | 'Ersetzen') {
    const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        part(page, group).getByRole('button', { name: button }).click(),
    ]);
    await chooser.setFiles(file);
}
async function setColor(page: Page, group: string, name: string, value: string) {
    await part(page, group)
        .getByRole('group', { name, exact: true })
        .getByRole('button', { name: new RegExp(`^${name}`) })
        .click();
    const hex = page.getByRole('textbox', { name: 'Hex-Wert' });
    await hex.fill(value);
    await hex.press('Enter');
    await page.keyboard.press('Escape');
}
async function save(page: Page) {
    const button = page.getByRole('button', { name: 'Diese Videovorschau speichern' });
    const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
    return [...readFileSync(await file.path())];
}

const shot = (page: Page) => page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
const keep = (page: Page) =>
    page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
        window.kept = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    });
/**
 * What has changed since `keep`: the middle and width of that area as parts of the sheet, and with a saved file the
 * percentage of the changed pixels that look there like the preview now and not like before; edges are never all alike.
 */
const changed = (page: Page, saved?: number[]) =>
    page.locator('canvas').evaluate(async (canvas: HTMLCanvasElement, bytes) => {
        const { width, height } = canvas;
        const before = window.kept.data;
        if (before.length !== width * height * 4) throw new Error('other size');
        const now = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
        let file = now;
        if (bytes) {
            const ctx = new OffscreenCanvas(width, height).getContext('2d')!;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(await createImageBitmap(new Blob([new Uint8Array(bytes)])), 0, 0, width, height);
            file = ctx.getImageData(0, 0, width, height).data;
        }
        const distance = (a: ArrayLike<number>, b: ArrayLike<number>, i: number) =>
            [0, 1, 2].reduce((sum, c) => sum + Math.abs(a[i + c]! - b[i + c]!), 0);
        let [left, right, top, bottom, count, same] = [width, 0, height, 0, 0, 0];
        for (let i = 0; i < now.length; i += 4) {
            if (distance(now, before, i) < 30) continue;
            const [x, y] = [(i / 4) % width, Math.floor(i / 4 / width)];
            [left, right] = [Math.min(left, x), Math.max(right, x + 1)];
            [top, bottom] = [Math.min(top, y), Math.max(bottom, y + 1)];
            count++;
            if (distance(file, now, i) < distance(file, before, i)) same++;
        }
        return {
            count,
            x: (left + right) / 2 / width,
            y: (top + bottom) / 2 / height,
            width: (right - left) / width,
            saved: (100 * same) / count,
        };
    }, saved);

/** The colors along the lower edge, below the frames: g and b for the two halves of the picture, - for black */
const stripe = (page: Page, saved?: number[]) =>
    page.locator('canvas').evaluate(async (canvas: HTMLCanvasElement, bytes) => {
        const source = bytes ? await createImageBitmap(new Blob([new Uint8Array(bytes)])) : canvas;
        const { width, height } = source;
        const ctx = new OffscreenCanvas(width, height).getContext('2d')!;
        ctx.drawImage(source, 0, 0);
        const row = ctx.getImageData(0, Math.round(height - (6 * width) / 820), width, 1).data;
        let found = '';
        for (let x = 2; x < width - 2; x++) {
            const [g, b] = [row[4 * x + 1]!, row[4 * x + 2]!];
            const now = g > b + 100 ? 'g' : b > g + 100 ? 'b' : g + b < 60 ? '-' : '';
            if (now && !found.endsWith(now)) found += now;
        }
        return found;
    }, saved);

test('imports a photo upright and without its metadata', async ({ page }) => {
    await page.goto('tests/e2e/pages/image.html');
    const jpeg = await page.evaluate(async () => {
        const canvas = new OffscreenCanvas(60, 40);
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#f00';
        ctx.fillRect(0, 0, 30, 40);
        ctx.fillStyle = '#00f';
        ctx.fillRect(30, 0, 30, 40);
        const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 1 });
        return [...new Uint8Array(await blob.arrayBuffer())];
    });
    const photo = withExif(Buffer.from(jpeg));
    expect(photo.includes('SecretCamera')).toBe(true);
    const result = await page.evaluate((data) => window.importImage(data, 'image/jpeg'), [...photo]);
    if (typeof result === 'string') throw new Error(result);
    expect(result).toMatchObject({ type: 'image/png', width: 40, height: 60 });
    // The left side is at the top now
    const [, top, , bottom] = result.colors;
    expect(top![0]).toBeGreaterThan(200);
    expect(bottom![2]).toBeGreaterThan(200);
    const bytes = Buffer.from(result.bytes);
    expect(bytes.subarray(1, 4).toString()).toBe('PNG');
    for (const word of ['Exif', 'eXIf', 'Secret']) expect(bytes.includes(word)).toBe(false);
    expect(strip(new Uint8Array(bytes))).toEqual(new Uint8Array(bytes));
});

test('keeps transparency and makes large pictures smaller', async ({ page }) => {
    await page.goto('tests/e2e/pages/image.html');
    const run = (data: Buffer, type = 'image/png') =>
        page.evaluate(([bytes, mime]) => window.importImage(bytes, mime), [[...data], type] as [number[], string]);
    const clear = await run(halves(40, 20, [255, 0, 0], [0, 0, 0, 0]));
    expect(clear).toMatchObject({ width: 40, height: 20 });
    if (typeof clear === 'string') throw new Error(clear);
    expect(clear.colors[0]).toEqual([255, 0, 0, 255]);
    expect(clear.colors[2]![3]).toBe(0);
    expect(Buffer.from(clear.bytes).includes('Secret')).toBe(false);
    expect(await run(halves(5000, 10, GREEN))).toMatchObject({ width: 3840, height: 8 });
    expect(await run(halves(5000, 1, GREEN))).toMatchObject({ width: 3840, height: 1 });
});

test.describe('broken pictures: import', () => {
    test.use({ brokenPicture: true });
    test('refuses what is no picture, damaged or far too large', async ({ page }) => {
        await page.goto('tests/e2e/pages/image.html');
        const run = (data: Buffer, type = 'image/png') =>
            page.evaluate(([bytes, mime]) => window.importImage(bytes, mime), [[...data], type] as [number[], string]);
        expect(await run(Buffer.from('no picture'), 'text/plain')).toBe('unreadable');
        expect(await run(Buffer.alloc(0))).toBe('unreadable');
        expect(await run(Buffer.from('<svg'), 'image/svg+xml')).toBe('unreadable');
        expect(await run(halves(200, 200, GREEN).subarray(0, 60))).toBe('unreadable');
        expect(await run(huge(20_000, 20_000))).toBe('tooLarge');
    });
});

test('imports SVG sharply and without loading anything', async ({ page }) => {
    await page.goto('tests/e2e/pages/image.html');
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    const outside = new URL('./probe.png', page.url()).href;
    const svg = (size: string) =>
        `<svg xmlns="http://www.w3.org/2000/svg" ${size}><style>@import url("${outside}?css");</style>
        <rect width="10" height="20" fill="#f00"/><image href="${outside}" x="10" width="10" height="6"/>
        <script>fetch("${outside}?script")</script></svg>`;
    for (const size of ['viewBox="0 0 20 20"', 'width="20" height="20"', 'width="100%" viewBox="0 0 20 20"']) {
        const result = await page.evaluate(
            (data) => window.importImage(data, 'image/svg+xml'),
            [...Buffer.from(svg(size))]
        );
        if (typeof result === 'string') throw new Error(`${size}: ${result}`);
        expect(result, size).toMatchObject({ width: 3840, height: 3840 });
        expect(result.colors[0], size).toEqual([255, 0, 0, 255]);
        expect(result.colors[2]![3], size).toBe(0);
    }
    expect(requests.filter((url) => !url.startsWith('blob:'))).toEqual([]);
});

test('changes the background color', async ({ page }) => {
    await open(page);
    const corner = () =>
        page
            .locator('canvas')
            .evaluate((canvas: HTMLCanvasElement) => [
                ...canvas.getContext('2d')!.getImageData(3, 3, 1, 1).data.slice(0, 3),
            ]);
    const colors = part(page, 'Hintergrund');
    await expect(colors.getByRole('button', { name: 'Schwarz' })).toHaveAttribute('aria-pressed', 'true');
    for (const [name, color] of [
        ['Dunkelgrau', [0x2b, 0x2b, 0x2d]],
        ['Hellgrau', [0xe9, 0xe9, 0xe7]],
        ['Weiß', [255, 255, 255]],
        ['Schwarz', [11, 11, 11]],
    ] as const) {
        await colors.getByRole('button', { name }).focus();
        await page.keyboard.press('Enter');
        await expect(colors.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
        await expect(colors.locator('[aria-pressed=true]')).toHaveCount(1);
        await expect.poll(corner).toEqual(color);
    }
    await panel(page)
        .getByRole('button', { name: /^Eigene Farbe/ })
        .click();
    const hex = page.getByRole('textbox', { name: 'Hex-Wert' });
    await hex.fill('#336699');
    await hex.press('Enter');
    await expect.poll(corner).toEqual([0x33, 0x66, 0x99]);
    await expect(colors.locator('[aria-pressed=true]')).toHaveCount(0);
});

test('fills, fits and tiles the background picture, also when it is saved', async ({ page }) => {
    test.slow();
    await open(page);
    await more(page);
    const before = await shot(page);
    await expect(image(page).getByRole('button')).toHaveCount(0);
    await flip(page, 'Hintergrundbild', 'Eigenes Bild');
    // Nothing to scale or to align yet
    await expect(image(page).getByRole('button', { name: 'Wählen' })).toBeVisible();
    await expect(image(page).getByRole('slider')).toHaveCount(0);
    expect(await shot(page)).toBe(before);
    await choose(page, 'Hintergrundbild', PICTURE, 'Wählen');
    await expect(image(page).getByText('Muster.png')).toBeVisible();
    await image(page).getByRole('slider', { name: 'Deckkraft' }).press('End');
    const align = async (name: string) => {
        await image(page).getByRole('radio', { name, exact: true }).focus();
        await page.keyboard.press('Space');
    };
    const scale = async (name: string) => {
        await image(page).getByRole('combobox', { name: 'Skalierung' }).click();
        await page.getByRole('option', { name }).click();
    };
    await expect.poll(() => stripe(page)).toBe('gb');
    expect(await stripe(page, await save(page))).toBe('gb');
    await scale('Einpassen');
    await expect.poll(() => stripe(page)).toBe('-gb-');
    expect(await stripe(page, await save(page))).toBe('-gb-');
    await align('Mitte links');
    await expect.poll(() => stripe(page)).toBe('gb-');
    await align('Mitte rechts');
    await expect.poll(() => stripe(page)).toBe('-gb');
    await scale('Kacheln');
    await expect.poll(() => stripe(page)).toBe('bgbgbgb');
    await align('Mitte');
    await expect.poll(() => stripe(page)).toBe('bgbgbgbg');
    expect(await stripe(page, await save(page))).toBe('bgbgbgbg');

    // Switched off, the picture is kept
    await flip(page, 'Hintergrundbild', 'Eigenes Bild');
    await expect.poll(() => shot(page)).toBe(before);
    await flip(page, 'Hintergrundbild', 'Eigenes Bild');
    await expect.poll(() => stripe(page)).toBe('bgbgbgbg');
    await choose(page, 'Hintergrundbild', picture(halves(50, 50, GREEN), 'Neu.png'), 'Ersetzen');
    await expect.poll(() => stripe(page)).toBe('g');
    await image(page).getByRole('button', { name: 'Bild entfernen' }).click();
    await expect.poll(() => shot(page)).toBe(before);
    await expect(image(page).getByRole('button', { name: 'Wählen' })).toBeFocused();
    await expect(image(page).getByText('Neu.png')).toHaveCount(0);
});

test('puts the logo into nine places', async ({ page }) => {
    test.slow();
    await open(page);
    await more(page);
    await keep(page);
    await flip(page, 'Logo oder Overlay', 'Logo');
    await choose(page, 'Logo oder Overlay', LOGO, 'Wählen');
    await logo(page).getByRole('slider', { name: 'Deckkraft' }).press('End');
    const names = ['Oben', 'Mitte', 'Unten'].flatMap((row) => [`${row} links`, `${row} Mitte`, `${row} rechts`]);
    names[4] = 'Mitte';
    for (const [i, name] of names.entries()) {
        await logo(page).getByRole('radio', { name, exact: true }).focus();
        await page.keyboard.press('Space');
        const place = async () => {
            const { x, y } = await changed(page);
            return [Math.floor(3 * x), Math.floor(3 * y)];
        };
        await expect.poll(place, name).toEqual([i % 3, Math.floor(i / 3)]);
        if (i % 4 === 0) expect((await changed(page, await save(page))).saved, name).toBeGreaterThan(95);
    }
    expect((await changed(page)).width).toBeCloseTo(0.18, 2);
    await logo(page).getByRole('slider', { name: 'Größe' }).press('End');
    await expect.poll(async () => (await changed(page)).width).toBeCloseTo(0.5, 2);
});

test('borders, corners, shadow and opacity look the same in the preview and in the file', async ({ page }) => {
    test.setTimeout(120_000);
    await open(page);
    await more(page);
    await panel(page).getByRole('button', { name: 'Hellgrau' }).click();
    const slide = (group: string, name: string, key: string) =>
        part(page, group).getByRole('slider', { name, exact: true }).press(key);
    const steps: [string, () => Promise<void>][] = [
        ['radius', () => panel(page).getByRole('slider', { name: 'Ecken abrunden' }).press('End')],
        [
            'shadow',
            async () => {
                await expect(part(page, 'Bilder').getByRole('slider', { name: 'Versatz' })).toHaveCount(0);
                await flip(page, 'Bilder', 'Schatten');
                await slide('Bilder', 'Versatz', 'End');
                await slide('Bilder', 'Deckkraft des Schattens', 'End');
            },
        ],
        [
            'frame border',
            async () => {
                await expect(part(page, 'Bilder').getByRole('slider', { name: 'Stärke' })).toHaveCount(0);
                await flip(page, 'Bilder', 'Rahmen');
                await slide('Bilder', 'Stärke', 'End');
                await setColor(page, 'Bilder', 'Farbe', '#ff0000');
            },
        ],
        ['opacity', () => slide('Bilder', 'Deckkraft der Bilder', 'Home')],
        [
            'border',
            async () => {
                const border = part(page, 'Rahmen der Videovorschau');
                await expect(border.getByRole('slider')).toHaveCount(0);
                await flip(page, 'Rahmen der Videovorschau', 'Rahmen');
                await setColor(page, 'Rahmen der Videovorschau', 'Farbe', '#0000ff');
                await border.getByRole('slider', { name: 'Stärke' }).press('Home');
            },
        ],
    ];
    for (const [name, step] of steps) {
        const before = await shot(page);
        await keep(page);
        await step();
        await expect.poll(() => shot(page), name).not.toBe(before);
        // The border changes the size of the preview
        if (name === 'border') continue;
        await expect.poll(async () => (await changed(page)).count, name).toBeGreaterThan(200);
        expect((await changed(page, await save(page))).saved, name).toBeGreaterThan(80);
    }
    const edge = (saved?: number[]) =>
        page.locator('canvas').evaluate(async (canvas: HTMLCanvasElement, bytes) => {
            const source = bytes ? await createImageBitmap(new Blob([new Uint8Array(bytes)])) : canvas;
            const ctx = new OffscreenCanvas(source.width, source.height).getContext('2d')!;
            ctx.drawImage(source, 0, 0);
            return [...ctx.getImageData(0, source.height / 2, 1, 1).data.slice(0, 3)];
        }, saved);
    expect(await edge()).toEqual([0, 0, 255]);
    const [red, , blue] = await edge(await save(page));
    expect(red).toBeLessThan(80);
    expect(blue).toBeGreaterThan(200);
});

test.describe('broken pictures: tab', () => {
    test.use({ brokenPicture: true });
    test('refuses other files with a message and keeps the old picture', async ({ page }) => {
        await open(page);
        await more(page);
        await flip(page, 'Logo oder Overlay', 'Logo');
        await choose(page, 'Logo oder Overlay', NOTES, 'Wählen');
        const alert = logo(page).getByRole('alert');
        await expect(alert).toContainText('Dieses Bild kann ClipSheet nicht lesen');
        await choose(page, 'Logo oder Overlay', LOGO, 'Wählen');
        await expect(logo(page).getByText('Logo.png')).toBeVisible();
        await expect(alert).toHaveCount(0);
        const before = await shot(page);
        await choose(page, 'Logo oder Overlay', picture(huge(20_000, 20_000)), 'Ersetzen');
        await expect(alert).toContainText('Dieses Bild ist zu groß');
        await expect(logo(page).getByText('Logo.png')).toBeVisible();
        expect(await shot(page)).toBe(before);
        await alert.getByRole('button', { name: 'Meldung schließen' }).click();
        await expect(alert).toHaveCount(0);
        await expect(logo(page).getByRole('button', { name: 'Ersetzen' })).toBeFocused();
    });
});

test('draws again without reading the video', async ({ page }) => {
    await open(page);
    await more(page);
    for (const [group, name] of [
        ['Hintergrundbild', 'Eigenes Bild'],
        ['Logo oder Overlay', 'Logo'],
    ] as const) {
        await flip(page, group, name);
        await choose(page, group, LOGO, 'Wählen');
    }
    await page.evaluate(() => {
        window.lookReads = 0;
        new MutationObserver(() => window.lookReads++).observe(document.querySelector('[aria-busy]')!, {
            attributeFilter: ['aria-busy'],
        });
    });
    const before = await shot(page);
    await flip(page, 'Rahmen der Videovorschau', 'Rahmen');
    await flip(page, 'Bilder', 'Rahmen');
    await flip(page, 'Bilder', 'Schatten');
    await expect(panel(page).getByRole('slider')).toHaveCount(9);
    for (const slider of await panel(page).getByRole('slider').all()) await slider.press('ArrowLeft');
    await panel(page).getByRole('button', { name: 'Weiß' }).click();
    await expect.poll(() => shot(page)).not.toBe(before);
    // Longer than the time after which changed frames are read
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => window.lookReads)).toBe(0);
});

test('the automatic text color follows the background picture', async ({ page }) => {
    await open(page);
    await more(page);
    await panel(page).getByRole('button', { name: 'Weiß' }).click();
    await flip(page, 'Hintergrundbild', 'Eigenes Bild');
    const auto = async (color: RegExp) => {
        await page.getByRole('tab', { name: 'Beschriftung' }).click();
        const text = page.getByRole('tabpanel', { name: 'Beschriftung' });
        // It stays open while another tab is shown
        const options = text.getByRole('button', { name: 'Mehr Optionen' });
        if ((await options.getAttribute('aria-expanded')) === 'false') await options.click();
        await expect(text.getByRole('button', { name: /^Farbe/ })).toContainText(color);
        await page.getByRole('tab', { name: 'Aussehen' }).click();
    };
    // Without a picture the background stays white, whatever the opacity is
    await auto(/#5a5a5a/i);
    await choose(page, 'Hintergrundbild', PICTURE, 'Wählen');
    await image(page).getByRole('slider', { name: 'Deckkraft' }).press('End');
    await auto(/#a8a8a8/i);
});

test('all four tabs fit into the panel', async ({ page }) => {
    await open(page);
    const list = page.getByRole('tablist');
    await expect(list.getByRole('tab')).toHaveText(['Raster', 'Beschriftung', 'Aussehen', 'Speichern']);
    expect(await list.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
});

test('fits into a narrow window', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await more(page);
    await flip(page, 'Logo oder Overlay', 'Logo');
    await choose(page, 'Logo oder Overlay', { ...LOGO, name: `${'Sommerreise'.repeat(9)}.png` }, 'Wählen');
    await expect(logo(page).getByRole('button', { name: 'Ersetzen' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});
