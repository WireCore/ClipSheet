import { expect, test as base, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/** A text on the sheet; places are parts of the width and height, without the shadow */
interface Painted {
    text: string;
    font: string;
    color: string;
    shadow: boolean;
    left: number;
    right: number;
    top: number;
    bottom: number;
}
declare global {
    interface Window {
        /** What was written on the last sheet of each kind */
        painted: Record<'preview' | 'saved', Painted[]>;
        /** How often frames had to be read */
        reads: number;
    }
}

const test = base.extend({
    page: async ({ page }, use) => {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (message) => {
            if (message.type() === 'error') errors.push(message.text());
        });
        await page.addInitScript(() => {
            // Otherwise all fonts are loaded ahead, before a test can hold one back
            Object.defineProperty(navigator, 'connection', { value: { saveData: true } });
            window.painted = { preview: [], saved: [] };
            for (const [kind, { prototype }] of [
                ['preview', CanvasRenderingContext2D],
                ['saved', OffscreenCanvasRenderingContext2D],
            ] as const) {
                const { fillRect, fillText } = prototype;
                prototype.fillRect = function (x, y, w, h) {
                    // The background, with which every sheet starts
                    if (w === this.canvas.width && h === this.canvas.height) window.painted[kind] = [];
                    fillRect.call(this, x, y, w, h);
                };
                prototype.fillText = function (text, x, y) {
                    const { width, height } = this.canvas;
                    const { a: zoom, e, f } = this.getTransform();
                    const box = this.measureText(text);
                    window.painted[kind].push({
                        text,
                        font: this.font,
                        color: String(this.fillStyle),
                        shadow: this.shadowColor !== 'rgba(0, 0, 0, 0)',
                        left: (e + x * zoom) / width,
                        right: (e + (x + box.width) * zoom) / width,
                        top: (f + (y - box.actualBoundingBoxAscent) * zoom) / height,
                        bottom: (f + (y + box.actualBoundingBoxDescent) * zoom) / height,
                    });
                    fillText.call(this, text, x, y);
                };
            }
        });
        await page.goto('./');
        // Downloads, like in Firefox and Safari
        await page.evaluate(() => void delete window.showDirectoryPicker);
        await use(page);
        expect(errors).toEqual([]);
    },
});
test.use({ locale: 'de-DE', viewport: { width: 1440, height: 900 } });

type File = string | { name: string; mimeType: string; buffer: Buffer };
async function open(page: Page, file: File = 'tests/fixtures/vp9.webm') {
    const button = page.getByRole('button', { name: 'Videos auswählen' });
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
    await chooser.setFiles(file as string);
    await expect(page.locator('[aria-busy=false] canvas')).toBeVisible();
    await page.getByRole('tab', { name: 'Beschriftung' }).click();
}
const panel = (page: Page) => page.getByRole('tabpanel', { name: 'Beschriftung' });
const more = (page: Page) => panel(page).getByRole('button', { name: 'Mehr Optionen' }).click();
const flip = (page: Page, name: string) => panel(page).getByText(name, { exact: true }).first().click();
const segment = (page: Page, group: string, name: string) =>
    page.getByRole('radiogroup', { name: group }).getByText(name, { exact: true }).click();
async function choose(page: Page, field: string, option: string) {
    await page.getByRole('combobox', { name: field }).click();
    await page.getByRole('option', { name: option, exact: true }).click();
}

const isTime = ({ text }: Painted) => /^\d\d:\d\d:\d\d$/.test(text);
const painted = (page: Page, kind: 'preview' | 'saved' = 'preview') =>
    page.evaluate((which) => window.painted[which], kind);
const texts = async (page: Page) => (await painted(page)).map(({ text }) => text);
const find = async (page: Page, text: string) => (await painted(page)).find((p) => p.text === text);
/** Part of the height at which the first frame starts */
const gridTop = (page: Page) =>
    page.locator('canvas').evaluate((canvas) => {
        const all = canvas.getBoundingClientRect();
        return (document.getElementById('frame-0')!.getBoundingClientRect().top - all.top) / all.height;
    });
async function save(page: Page) {
    const button = page.getByRole('button', { name: 'Diese Videovorschau speichern' });
    await Promise.all([page.waitForEvent('download'), button.click()]);
    return painted(page, 'saved');
}
const today = new Intl.DateTimeFormat('de', { dateStyle: 'medium' }).format();

test('shows and hides every part of the header', async ({ page }) => {
    await open(page, 'tests/fixtures/mpeg4.avi');
    const chips = panel(page).getByRole('group', { name: 'Angaben in der Kopfzeile' });
    await expect(chips.getByRole('button')).toHaveCount(7);
    const values: Record<string, string> = {
        Name: 'mpeg4.avi',
        Dauer: '00:00:10',
        Auflösung: '320 × 180',
        Codec: 'MPEG-4',
        Größe: ' kB',
        Bildrate: '25 fps',
        Ton: 'MP3',
    };
    for (const name of ['Bildrate', 'Ton']) await chips.getByRole('button', { name, exact: true }).click();
    // In the header, not on the frames
    const header = async () => {
        const end = await gridTop(page);
        return (await painted(page)).filter(({ bottom }) => bottom < end).map(({ text }) => text);
    };
    const shown = async () => {
        const all = (await header()).join('|');
        return Object.keys(values).filter((name) => all.includes(values[name]!));
    };
    await expect.poll(shown).toEqual(Object.keys(values));
    for (const name of Object.keys(values)) {
        const chip = chips.getByRole('button', { name, exact: true });
        await chip.click();
        await expect(chip).toHaveAttribute('aria-pressed', 'false');
        await expect.poll(shown).toEqual(Object.keys(values).filter((other) => other !== name));
        if (name !== 'Name') expect(await header()).not.toContain(name);
        await chip.click();
        await expect.poll(shown).toEqual(Object.keys(values));
    }
    expect((await save(page)).map(({ text }) => text)).toEqual(await texts(page));

    const before = await gridTop(page);
    await flip(page, 'Kopfzeile');
    await expect(chips).toBeHidden();
    await expect.poll(async () => (await painted(page)).every(isTime)).toBe(true);
    expect(await gridTop(page)).toBeLessThan(before);
    await flip(page, 'Zeitstempel');
    await expect.poll(() => painted(page)).toEqual([]);
});

test('leaves out what the video does not have, and keeps the switch', async ({ page }) => {
    await open(page);
    const sound = panel(page).getByRole('button', { name: 'Ton', exact: true });
    await sound.click();
    await expect(sound).toBeEnabled();
    await expect(sound).toHaveAttribute('aria-pressed', 'true');
    await flip(page, 'Codec');
    await expect.poll(() => texts(page)).not.toContain('Codec');
    expect(await texts(page)).toContain('Dauer');
    expect(await texts(page)).not.toContain('Ton');
});

test('fills the free text in the header and on the frames, also when it is saved', async ({ page }) => {
    await open(page);
    await more(page);
    await flip(page, 'Textfeld');
    const field = page.getByRole('textbox', { name: 'Text', exact: true });
    await expect(field).toHaveValue('{Videoname}, {Datum}');
    const label = page.getByRole('textbox', { name: 'Name', exact: true });
    await expect(label).toHaveValue('Notiz');
    const filled = `vp9, ${today}`;
    await expect.poll(() => texts(page)).toEqual(expect.arrayContaining(['Notiz', filled]));
    expect((await find(page, filled))!.bottom).toBeLessThan(await gridTop(page));
    await expect(page.getByRole('radiogroup', { name: 'Position auf der Videovorschau' })).toBeHidden();
    expect(await save(page)).toEqual(
        (await painted(page)).map(({ text, font, color }) => expect.objectContaining({ text, font, color }))
    );

    await segment(page, 'Platz des Textfelds', 'Frei');
    await expect.poll(async () => (await find(page, filled))!.top).toBeGreaterThan(0.9);
    const position = page.getByRole('radiogroup', { name: 'Position auf der Videovorschau' });
    await position.getByRole('radio', { name: 'Unten links' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(position.getByRole('radio', { name: 'Unten Mitte' })).toBeChecked();
    await expect.poll(async () => (await find(page, filled))!.left).toBeGreaterThan(0.3);
    const free = (await painted(page)).find(({ text }) => text === filled)!;
    const saved = (await save(page)).find(({ text }) => text === filled)!;
    for (const side of ['left', 'right', 'top', 'bottom'] as const) expect(saved[side]).toBeCloseTo(free[side], 2);

    // Placeholders in the language of the user, with the name of the part and the duration as in the header
    await field.fill('Urlaub');
    await panel(page)
        .getByRole('group', { name: 'Baustein einfügen' })
        .getByRole('button', { name: 'Dauer', exact: true })
        .click();
    await expect(field).toHaveValue('Urlaub {Dauer}');
    await label.fill('Film');
    await expect.poll(() => texts(page)).toEqual(expect.arrayContaining(['Film', 'Urlaub 00:00:10']));
    await field.fill(' ');
    await expect.poll(() => texts(page)).not.toContain('Film');
    await field.fill('{Datum}');
    // Really empty, and not the default again
    await label.fill('');
    await expect.poll(() => texts(page)).toContain(today);
    expect(await texts(page)).not.toContain('Notiz');
    await expect(label).toHaveValue('');

    await page.getByRole('button', { name: 'Sprache' }).click();
    await page.getByRole('menuitemradio', { name: 'English' }).click();
    await expect(page.getByRole('textbox', { name: 'Text', exact: true })).toHaveValue('{Date}');
    const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format();
    await expect.poll(() => texts(page)).toContain(date);
    expect(await texts(page)).not.toContain('Note');
});

test('the default label follows the language', async ({ page }) => {
    await open(page);
    await more(page);
    await flip(page, 'Textfeld');
    await expect.poll(() => texts(page)).toContain('Notiz');
    await page.getByRole('button', { name: 'Sprache' }).click();
    await page.getByRole('menuitemradio', { name: 'English' }).click();
    await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Note');
    await expect.poll(() => texts(page)).toContain('Note');
});

test('a text in the header becomes free when the header is switched off', async ({ page }) => {
    await open(page);
    await more(page);
    await flip(page, 'Textfeld');
    await expect(page.getByRole('radio', { name: 'In der Kopfzeile' })).toBeChecked();
    await flip(page, 'Kopfzeile');
    await expect(page.getByRole('radio', { name: 'Frei' })).toBeChecked();
    await expect.poll(async () => (await find(page, 'Notiz'))?.top).toBeGreaterThan(0.9);
});

test('"Auto" shows the color in the header, or of the free text without one, and takes it over', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: /^Vorlage / }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Zum Drucken' }).click();
    await page.keyboard.press('Escape');
    await more(page);
    const color = panel(page).getByRole('group', { name: 'Farbe' });
    const picker = color.getByRole('button', { name: /^Farbe/ });
    // On white, in the header
    await expect(picker).toContainText(/#5a5a5a/i);
    await flip(page, 'Textfeld');
    await segment(page, 'Platz des Textfelds', 'Frei');
    await expect.poll(async () => (await find(page, 'Notiz'))?.color).toBe('#c8c8c8');
    await expect(picker).toContainText(/#5a5a5a/i);
    await flip(page, 'Kopfzeile');
    for (const [name, hex, text] of [
        ['Bezeichnung', '#c8c8c8', 'Notiz'],
        ['Wert', '#f4f4f4', `vp9, ${today}`],
    ] as const) {
        await segment(page, 'Schrift für', name);
        await expect(picker).toContainText(new RegExp(hex, 'i'));
        await expect.poll(async () => (await find(page, text))?.color).toBe(hex);
        await color.getByRole('button', { name: 'Auto' }).click();
        await expect(color.getByRole('button', { name: 'Auto' })).toHaveAttribute('aria-pressed', 'false');
        await expect(picker).toContainText(new RegExp(hex, 'i'));
        await expect.poll(async () => (await find(page, text))?.color).toBe(hex);
    }
});

test('a text field that is switched on without a header is free', async ({ page }) => {
    await open(page);
    await more(page);
    await flip(page, 'Kopfzeile');
    await expect(page.getByRole('heading', { name: 'Aussehen der Kopfzeile' })).toBeHidden();
    await flip(page, 'Textfeld');
    await expect(page.getByRole('radio', { name: 'Frei' })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'In der Kopfzeile' })).toBeDisabled();
    await expect.poll(() => texts(page)).toContain('Notiz');
});

test('puts the time stamps into every corner of their frames', async ({ page }) => {
    await open(page);
    await more(page);
    const picker = page.getByRole('radiogroup', { name: 'Position im Bild' });
    const stamps = async () => (await painted(page)).filter(isTime).slice(-20);
    const cells = await page.locator('canvas').evaluate((canvas) => {
        const all = canvas.getBoundingClientRect();
        return [...canvas.parentElement!.querySelectorAll('button')].map((button) => {
            const cell = button.getBoundingClientRect();
            return {
                left: (cell.left - all.left) / all.width,
                right: (cell.right - all.left) / all.width,
                top: (cell.top - all.top) / all.height,
                bottom: (cell.bottom - all.top) / all.height,
            };
        });
    });
    for (const offset of ['Home', 'End']) {
        await page.getByRole('slider', { name: 'Abstand zum Rand' }).press(offset);
        const seen = new Set<string>();
        for (const radio of await picker.getByRole('radio').all()) {
            await radio.focus();
            await page.keyboard.press('Space');
            await expect(radio).toBeChecked();
            await expect.poll(async () => seen.has(JSON.stringify(await stamps()))).toBe(false);
            const all = await stamps();
            seen.add(JSON.stringify(all));
            for (const [i, cell] of cells.entries()) {
                expect(all[i]!.left).toBeGreaterThan(cell.left);
                expect(all[i]!.right).toBeLessThan(cell.right);
                expect(all[i]!.top).toBeGreaterThan(cell.top);
                expect(all[i]!.bottom).toBeLessThan(cell.bottom);
            }
        }
        expect(seen.size).toBe(9);
    }
});

test('has separate fonts for names, values and times', async ({ page }) => {
    await open(page);
    await more(page);
    const looks = async () => {
        const all = await painted(page);
        const [label, value, stamp] = [
            all.find(({ text }) => text === 'Codec')!,
            all.find(({ text }) => text === 'VP9')!,
            all.at(-1)!,
        ];
        return { label, value, stamp };
    };
    const color = panel(page).getByRole('group', { name: 'Farbe' });
    const auto = color.getByRole('button', { name: 'Auto' });
    const before = await looks();
    for (const [name, family, css, own] of [
        ['Bezeichnung', 'Oswald', 'Oswald Variable', '#ff0000'],
        ['Wert', 'Source Serif', 'Source Serif 4 Variable', '#00ff00'],
        ['Zeit', 'Noto Sans', 'Noto Sans Variable', '#0000ff'],
    ] as const) {
        const part = ({ Bezeichnung: 'label', Wert: 'value', Zeit: 'stamp' } as const)[name];
        const others = (all: typeof before) => ({ ...all, [part]: null });
        const start = await looks();
        await segment(page, 'Schrift für', name);
        await expect(page.getByRole('combobox', { name: 'Schriftart' })).toHaveText('JetBrains Mono');
        await expect(auto).toHaveAttribute('aria-pressed', 'true');
        await choose(page, 'Schriftart', family);
        await expect.poll(async () => (await looks())[part].font).toContain(css);
        await choose(page, 'Schnitt', 'Fett');
        await expect.poll(async () => (await looks())[part].font).toMatch(/^(700|bold) /);
        await flip(page, 'Textschatten');
        await expect.poll(async () => (await looks())[part].shadow).toBe(true);
        await color.getByRole('button', { name: /^Farbe/ }).click();
        const hex = page.getByRole('textbox', { name: 'Hex-Wert' });
        await hex.fill(own);
        await hex.press('Enter');
        await expect.poll(async () => (await looks())[part].color).toBe(own);
        await expect(auto).toHaveAttribute('aria-pressed', 'false');
        await page.keyboard.press('Escape');
        const fonts = ({ label, value, stamp }: ReturnType<typeof others>) =>
            [label, value, stamp].map((p) => p && [p.font, p.color, p.shadow]);
        expect(fonts(others(await looks()))).toEqual(fonts(others(start)));
    }
    // Also in the file: copying the settings for it must work with every change
    expect(await save(page)).toEqual(
        (await painted(page)).map(({ text, font, color, shadow }) =>
            expect.objectContaining({ text, font, color, shadow })
        )
    );

    await segment(page, 'Schrift für', 'Bezeichnung');
    await page.getByRole('slider', { name: 'Größe' }).press('End');
    await expect.poll(async () => (await looks()).label.font).toContain('24px');
    await auto.click();
    await expect(auto).toBeFocused();
    await expect(auto).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await looks()).label.color).toBe(before.label.color);
    expect((await looks()).value.color).toBe('#00ff00');
});

test('changes the look of the header', async ({ page }) => {
    await open(page);
    await more(page);
    const pixel = () =>
        page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
            // Between the name and the rest
            const zoom = canvas.width / 820;
            return [
                ...canvas
                    .getContext('2d')!
                    .getImageData(200 * zoom, 20 * zoom, 1, 1)
                    .data.slice(0, 3),
            ];
        });
    expect(await pixel()).toEqual([11, 11, 11]);
    const height = page.getByRole('slider', { name: 'Mindesthöhe' });
    await expect(height).toHaveAttribute('aria-valuetext', 'Auto');
    const before = await gridTop(page);
    await height.press('End');
    await expect(height).toHaveAttribute('aria-valuetext', '120 px');
    await expect.poll(() => gridTop(page)).toBeGreaterThan(before);
    await page.getByRole('slider', { name: 'Innenabstand' }).press('End');

    // Can be seen at once, although the header has no color at first
    const color = panel(page).getByRole('group', { name: 'Hintergrund' });
    await expect(color.getByRole('button', { name: 'Auto' })).toHaveCount(0);
    await color.getByRole('button').click();
    const hex = page.getByRole('textbox', { name: 'Hex-Wert' });
    await hex.fill('#336699');
    await hex.press('Enter');
    await expect.poll(pixel).toEqual([0x33, 0x66, 0x99]);
    await page.keyboard.press('Escape');
    const opacity = page.getByRole('slider', { name: 'Deckkraft' });
    await expect(opacity).toHaveAttribute('aria-valuetext', '100 %');
    await opacity.press('Home');
    await expect.poll(pixel).toEqual([11, 11, 11]);
    for (const [name, label] of [
        ['Rahmen der Kopfzeile', 'Rahmen'],
        ['Schatten der Kopfzeile', 'Schatten'],
    ] as const) {
        const image = () => page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
        const plain = await image();
        await flip(page, label);
        await expect(page.getByRole('switch', { name })).toBeChecked();
        await expect.poll(image).not.toBe(plain);
    }
});

test('a very long name breaks into lines and covers nothing', async ({ page }) => {
    const name = `${'Sommerreise'.repeat(18)}.webm`;
    expect(name.length).toBeGreaterThan(200);
    await open(page, { name, mimeType: 'video/webm', buffer: readFileSync('tests/fixtures/vp9.webm') });
    await expect
        .poll(async () => (await painted(page)).filter(({ text }) => text.length > 25).length)
        .toBeGreaterThan(1);
    const end = await gridTop(page);
    const all = (await painted(page)).filter(({ top }) => top < end);
    const lines = all.filter(({ text }) => name.includes(text));
    expect(lines.map(({ text }) => text).join('')).toBe(name);
    const meta = all.filter((p) => !lines.includes(p));
    expect(meta.length).toBeGreaterThan(4);
    for (const { left, right, bottom } of all) {
        expect(left).toBeGreaterThanOrEqual(0.016);
        expect(right).toBeLessThanOrEqual(0.984);
        expect(bottom).toBeLessThan(end);
    }
    // One below the other, and the rest below the name
    for (const [i, line] of lines.slice(1).entries()) expect(line.top).toBeGreaterThan(lines[i]!.bottom);
    for (const { top } of meta) expect(top).toBeGreaterThan(lines.at(-1)!.bottom);
});

test('draws again without reading the video', async ({ page }) => {
    await open(page);
    await more(page);
    await flip(page, 'Textfeld');
    await page.evaluate(() => {
        window.reads = 0;
        new MutationObserver(() => window.reads++).observe(document.querySelector('[aria-busy]')!, {
            attributeFilter: ['aria-busy'],
        });
    });
    for (const chip of await panel(page).getByRole('group', { name: 'Angaben' }).getByRole('button').all())
        await chip.click();
    for (const slider of await panel(page).getByRole('slider').all()) await slider.press('ArrowRight');
    await page.getByRole('textbox', { name: 'Text', exact: true }).fill('Urlaub {Raster}');
    await choose(page, 'Schriftart', 'Oswald');
    await segment(page, 'Platz des Textfelds', 'Frei');
    for (const toggle of ['Zeitstempel', 'Zeitstempel', 'Kopfzeile', 'Textschatten']) await flip(page, toggle);
    await expect.poll(() => texts(page)).toContain('Urlaub 4x5');
    // Longer than the time after which changed frames are read
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => window.reads)).toBe(0);
});

test('waits for a font, and forgets one that is no longer wanted', async ({ page }) => {
    await open(page);
    await more(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/oswald.*\.woff2/, async (route) => {
        await held;
        await route.continue();
    });
    const families = async () => new Set((await painted(page)).map(({ font }) => /"([^"]+)"/.exec(font)?.[1]));
    const before = await families();
    const requested = page.waitForRequest(/oswald.*\.woff2/);
    await choose(page, 'Schriftart', 'Oswald');
    await requested;
    // Other settings do not wait
    await flip(page, 'Codec');
    await expect(panel(page).getByRole('button', { name: 'Codec', exact: true })).toHaveAttribute(
        'aria-pressed',
        'false'
    );
    expect(await families()).toEqual(before);

    await choose(page, 'Schriftart', 'Source Serif');
    await expect.poll(families).toContain('Source Serif 4 Variable');
    const image = () => page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
    const serif = await image();
    const arrived = page.waitForResponse(/oswald.*\.woff2/);
    release();
    await (await arrived).finished();
    await page.evaluate(() => document.fonts.ready);
    expect(await image()).toBe(serif);
    expect(await families()).not.toContain('Oswald Variable');
    await choose(page, 'Schriftart', 'Oswald');
    await expect.poll(families).toContain('Oswald Variable');
});

test('goes on without a font that does not arrive, and draws again when it does', async ({ page }) => {
    await open(page);
    await more(page);
    await flip(page, 'Textfeld');
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/oswald.*\.woff2/, async (route) => {
        await held;
        await route.continue();
    });
    await choose(page, 'Schriftart', 'Oswald');
    await expect.poll(async () => (await find(page, 'Notiz'))?.font, { timeout: 10_000 }).toContain('Oswald Variable');
    // Does not wait again for every change
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Film');
    await expect.poll(() => texts(page), { timeout: 1500 }).toContain('Film');
    const image = () => page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
    const fallback = await image();
    release();
    await expect.poll(image).not.toBe(fallback);
});

test('does not save with another font when the chosen one never arrives', async ({ page }) => {
    await open(page);
    await more(page);
    await page.route(/oswald.*\.woff2/, () => {});
    await choose(page, 'Schriftart', 'Oswald');
    await page.getByRole('button', { name: 'Diese Videovorschau speichern' }).click();
    const alert = page.getByRole('complementary').getByRole('alert');
    await expect(alert).toContainText('Ein Teil von ClipSheet wurde nicht geladen', { timeout: 15_000 });
});

test('fits into a narrow window', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await more(page);
    await flip(page, 'Textfeld');
    await segment(page, 'Platz des Textfelds', 'Frei');
    await expect(page.getByRole('radiogroup', { name: 'Position auf der Videovorschau' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});
