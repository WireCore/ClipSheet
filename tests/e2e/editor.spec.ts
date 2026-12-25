import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';

const test = base.extend({
    page: async ({ page }, use) => {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (message) => {
            if (message.type() === 'error') errors.push(message.text());
        });
        await page.goto('./');
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('Videos oder Ordner hier ablegen');
        await use(page);
        expect(errors).toEqual([]);
    },
});
test.use({ locale: 'de-DE' });

const fixture = (name: string) => `tests/fixtures/${name}`;

async function choose(page: Page, button: Locator, files: string | string[]) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
    await chooser.setFiles(files);
}
const open = (page: Page, ...names: string[]) =>
    choose(page, page.getByRole('button', { name: 'Videos auswählen' }), names.map(fixture));

/** The buttons over the preview; `count` is the number of frames */
const frames = (page: Page, count = 20) => page.getByRole('button', { name: new RegExp(`^Bild \\d+ von ${count}, `) });
const video = (page: Page, name: string) =>
    page.getByRole('navigation', { name: 'Videos' }).getByRole('button', { name });
/** All frames are read */
const ready = (page: Page) => expect(page.locator('[aria-busy=false] canvas')).toBeVisible();

/** The pixels of every cell on the canvas, as a checksum */
const cells = (page: Page) =>
    page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
        const all = canvas.getBoundingClientRect();
        const zoom = canvas.width / all.width;
        return [...canvas.parentElement!.querySelectorAll('button')].map((button) => {
            const cell = button.getBoundingClientRect();
            const at = [cell.x - all.x + 4, cell.y - all.y + 4, cell.width - 8, cell.height - 8];
            const [x, y, w, h] = at.map((v) => Math.round(v * zoom)) as [number, number, number, number];
            const { data } = canvas.getContext('2d')!.getImageData(x, y, w, h);
            return data.reduce((sum, value) => (sum * 31 + value) % 1_000_003, 7);
        });
    });

test('shows a chosen video with 20 time stamps', async ({ page }) => {
    await open(page, 'vp9.webm');
    await expect(page.getByRole('heading', { level: 1, name: 'Vorschau' })).toBeFocused();
    await expect(frames(page)).toHaveCount(20);
    await expect(frames(page).first()).toHaveAccessibleName('Bild 1 von 20, 00:00:00');
    await expect(frames(page).last()).toHaveAccessibleName('Bild 20 von 20, 00:00:09');
    await expect(page.getByText('20 Bilder, 1920 px breit')).toBeVisible();
    await ready(page);
    // Every second of the test video looks different
    expect(new Set(await cells(page)).size).toBeGreaterThanOrEqual(10);
    await expect(video(page, 'vp9.webm')).toContainText('00:00:10 · 7,0 kB');
    await expect(video(page, 'vp9.webm').locator('img')).toBeVisible();
});

test('changes the grid and the preset', async ({ page }) => {
    await open(page, 'vp9.webm');
    const preset = page.getByRole('button', { name: /^Vorlage / });
    await expect(preset).toHaveText('Standard');
    const more = page.getByRole('button', { name: 'Spalten erhöhen' });
    await more.click();
    await more.click();
    await expect(frames(page, 30)).toHaveCount(30);
    await expect(preset).toHaveText('Eigene Einstellungen');
    // The limit is reached
    await expect(more).toHaveAttribute('aria-disabled', 'true');
    await more.press('Enter');
    await expect(page.getByRole('group', { name: 'Spalten' })).toHaveText('6');
    await ready(page);

    await preset.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Nur Bilder' }).click();
    await page.keyboard.press('Escape');
    await expect(frames(page, 9)).toHaveCount(9);
    await expect(preset).toHaveText('Nur Bilder');
});

test('redraws for a new gap without reading', async ({ page }) => {
    await open(page, 'vp9.webm');
    await ready(page);
    const second = frames(page).nth(1);
    const before = (await second.boundingBox())!;
    await page.getByRole('slider', { name: 'Abstand' }).press('End');
    await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
    expect((await second.boundingBox())!.width).toBeLessThan(before.width);
    expect(new Set(await cells(page)).size).toBeGreaterThanOrEqual(10);
});

test('swaps one frame of one video, also with the keyboard', async ({ page }) => {
    await open(page, 'vp9.webm', 'vp9.mkv');
    await video(page, 'vp9.webm').click();
    await ready(page);
    const before = await cells(page);
    const third = frames(page).nth(2);
    await expect(third).toHaveAccessibleName('Bild 3 von 20, 00:00:01');
    await third.focus();
    await page.keyboard.press('Enter');
    await expect(third).toHaveAttribute('aria-pressed', 'true');

    const bar = page.getByRole('region', { name: 'Bild austauschen' });
    await expect(bar).toContainText('Bild 3 von 20');
    await bar.getByRole('button', { name: '1 Sekunde vor' }).click();
    await bar.getByRole('button', { name: '1 Sekunde vor' }).click();
    await expect(bar).toContainText('00:00:03');
    await expect(third).toHaveAccessibleName('Bild 3 von 20, 00:00:03');
    await expect.poll(async () => (await cells(page))[2]).not.toBe(before[2]);
    await ready(page);
    const after = await cells(page);
    expect(after.filter((cell, i) => cell !== before[i])).toHaveLength(1);
    // Not beyond the end of the video
    await bar.getByRole('button', { name: '10 Sekunden vor' }).click();
    await expect(third).toHaveAccessibleName('Bild 3 von 20, 00:00:10');

    await video(page, 'vp9.mkv').click();
    await expect(bar).toBeHidden();
    await expect(third).toHaveAccessibleName('Bild 3 von 20, 00:00:01');
    await video(page, 'vp9.webm').click();
    await expect(third).toHaveAccessibleName('Bild 3 von 20, 00:00:10');

    // It belongs to a grid of 20 frames and comes back with it
    await page.getByRole('button', { name: 'Zeilen erhöhen' }).click();
    await expect(frames(page, 24).nth(2)).toHaveAccessibleName('Bild 3 von 24, 00:00:01');
    await page.getByRole('button', { name: 'Zeilen verringern' }).click();
    await expect(third).toHaveAccessibleName('Bild 3 von 20, 00:00:10');

    await third.click();
    await bar.getByRole('button', { name: 'Zurücksetzen' }).click();
    await expect(third).toHaveAccessibleName('Bild 3 von 20, 00:00:01');
    await page.keyboard.press('Escape');
    await expect(bar).toBeHidden();
    await expect(third).toBeFocused();
    await ready(page);
    expect(await cells(page)).toEqual(before);
});

test('the frames are one tab stop with arrow keys', async ({ page }) => {
    await open(page, 'vp9.webm');
    await ready(page);
    const group = page.getByRole('toolbar', { name: 'Bilder, mit den Pfeiltasten wechseln' });
    const stop = group.locator('button[tabindex="0"]');
    const frame = (number: number) => group.getByRole('button', { name: `Bild ${number} von ` });
    await expect(stop).toHaveCount(1);
    await frame(1).focus();
    for (const [key, number] of [
        ['ArrowLeft', 1],
        ['ArrowUp', 1],
        ['ArrowRight', 2],
        ['ArrowDown', 6],
        ['ArrowLeft', 5],
        ['ArrowLeft', 4],
        ['End', 20],
        ['ArrowRight', 20],
        ['ArrowDown', 20],
        ['ArrowUp', 16],
        ['Home', 1],
        ['ArrowDown', 5],
    ] as const) {
        await page.keyboard.press(key);
        await expect(frame(number)).toBeFocused();
        await expect(stop).toHaveCount(1);
    }
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: '10 Sekunden zurück' })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(frame(5)).toBeFocused();

    // A click makes a frame the tab stop, a smaller grid the last one that is left
    await frame(19).click();
    await expect(stop).toHaveAccessibleName(/^Bild 19 /);
    await page.getByRole('button', { name: 'Zeilen verringern' }).click();
    await expect(stop).toHaveAccessibleName(/^Bild 16 von 16/);
});

test('shows the time that was really used instead of a black frame', async ({ page }) => {
    await open(page, 'black-start.webm');
    await ready(page);
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Spalten verringern' }).click();
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Zeilen verringern' }).click();
    // The first 3 s are black, the middle of the first half is at 2.5 s
    await expect(frames(page, 2).first()).toHaveAccessibleName('Bild 1 von 2, 00:00:03');
    await page.getByText('Leere Bilder auslassen', { exact: true }).click();
    await expect(frames(page, 2).first()).toHaveAccessibleName('Bild 1 von 2, 00:00:02');
});

test('says why a video cannot be read and goes on with the others', async ({ page }) => {
    await open(page, 'broken.mp4', 'vp9.webm');
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toHaveText('Dieses Video ist beschädigt');
    await expect(page.getByRole('main')).toContainText('broken.mp4 ist unvollständig oder beschädigt');
    await expect(video(page, 'broken.mp4')).toContainText('Nicht lesbar, beschädigt');
    await expect(video(page, 'vp9.webm')).toContainText('00:00:10');
    await page.getByRole('main').getByRole('button', { name: 'Aus der Liste entfernen' }).click();
    await expect(heading).toHaveText('Vorschau');
    await expect(heading).toBeFocused();
    await ready(page);
    await expect(video(page, 'broken.mp4')).toHaveCount(0);
});

test('chooses another video instead of an unreadable one', async ({ page }) => {
    await open(page, 'broken.mp4');
    await choose(page, page.getByRole('button', { name: 'Anderes Video wählen' }), fixture('vp9.webm'));
    await expect(video(page, 'vp9.webm')).toHaveAttribute('aria-current', 'true');
    await expect(frames(page)).toHaveCount(20);
});

for (const file of ['mpeg4.avi', 'hevc.mp4'])
    test(`explains the add-on for ${file}`, async ({ page }) => {
        await open(page, 'vp9.webm');
        await ready(page);
        const notice = page.getByText('Das Lesen dauert bei diesem Format länger');
        await expect(notice).toBeHidden();
        await page.getByRole('button', { name: 'Videos hinzufügen' }).click();
        await choose(page, page.getByRole('menuitem', { name: 'Videos auswählen' }), fixture(file));
        await video(page, file).click();
        await expect(notice).toBeVisible();
        await ready(page);
        expect(new Set(await cells(page)).size).toBeGreaterThanOrEqual(10);
        await page.getByRole('button', { name: 'Hinweis schließen' }).click();
        await expect(notice).toBeHidden();
        await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    });

test('searches, selects and removes videos', async ({ page }) => {
    await open(page, 'vp9.webm', 'vp9.mkv', 'short.webm');
    const list = page.getByRole('navigation', { name: 'Videos' });
    const search = list.getByRole('searchbox');
    // The checkboxes themselves are hidden below what is drawn for them
    const tick = (name: string) => list.locator('label', { has: page.getByRole('checkbox', { name }) }).click();
    await search.fill('Urlaub');
    await expect(list.getByText('Kein Video mit diesem Namen')).toBeVisible();
    await expect(list.getByRole('listitem')).toHaveCount(0);

    await search.fill('VP9');
    await expect(list.getByRole('listitem')).toHaveCount(2);
    await tick('Alle auswählen');
    await expect(list.getByText('2 von 3 ausgewählt')).toBeVisible();
    await search.fill('Urlaub');
    // Still says what the button below would remove
    await expect(list.getByText('2 von 3 ausgewählt')).toBeVisible();
    await search.fill('');
    await expect(list.getByRole('checkbox', { name: 'Auswählen: short.webm' })).not.toBeChecked();
    await list.getByRole('button', { name: 'Aus der Liste entfernen' }).click();
    await expect(list.getByRole('listitem')).toHaveCount(1);
    await expect(list.getByRole('checkbox', { name: 'Alle auswählen' })).toBeFocused();

    // The same while a search leaves nothing to show
    await page.getByRole('button', { name: 'Videos hinzufügen' }).click();
    await choose(page, page.getByRole('menuitem', { name: 'Videos auswählen' }), fixture('vp9.webm'));
    await search.fill('VP9');
    await tick('Alle auswählen');
    await list.getByRole('button', { name: 'Aus der Liste entfernen' }).click();
    await expect(list.getByRole('listitem')).toHaveCount(0);
    await expect(search).toBeFocused();
    await search.fill('');

    await tick('Auswählen: short.webm');
    await list.getByRole('button', { name: 'Aus der Liste entfernen' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Videos oder Ordner hier ablegen');
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
});

test('sets a fixed size and says when it cannot work', async ({ page }) => {
    await open(page, 'vp9.webm');
    await page.getByRole('button', { name: 'Mehr Optionen' }).click();
    await page.getByText('Feste Größe', { exact: true }).click();
    await expect(page.getByText('20 Bilder, 1920 × 1080 px')).toBeVisible();
    await page.getByRole('combobox', { name: 'Größenvorlage' }).click();
    await page.getByRole('option', { name: 'Quadrat' }).click();
    await expect(page.getByText('20 Bilder, 2000 × 2000 px')).toBeVisible();

    const width = page.getByRole('spinbutton', { name: 'Breite in Pixeln' });
    const height = page.getByRole('spinbutton', { name: 'Höhe in Pixeln' });
    await width.click();
    await width.press('ControlOrMeta+a');
    await width.pressSequentially('16384');
    await expect(height).toHaveValue('16384');
    await expect(page.getByRole('combobox', { name: 'Größenvorlage' })).toHaveText('Eigene Größe');
    await expect(page.getByRole('main').getByText('Das Bild wird zu groß')).toBeVisible();
    await expect(frames(page)).toHaveCount(20);

    await page.getByText('Seitenverhältnis sperren', { exact: true }).click();
    await height.click();
    await height.press('ControlOrMeta+a');
    await height.pressSequentially('50');
    await height.blur();
    await expect(height).toHaveValue('200');
    await expect(page.getByText('16384 × 200 px')).toBeVisible();
    await expect(page.getByRole('main').getByText('Das Raster passt nicht in diese Bildgröße')).toBeVisible();
    await expect(page.getByRole('main').getByText('Das Bild wird zu groß')).toBeHidden();
    await expect(frames(page)).toHaveCount(0);
    await expect(page.getByText('Bild anklicken')).toBeHidden();

    await page.getByText('Feste Größe', { exact: true }).click();
    await expect(frames(page)).toHaveCount(20);
    await ready(page);
    expect(new Set(await cells(page)).size).toBeGreaterThanOrEqual(10);
});

test('opens a folder with its subfolders', async ({ page, browserName }, testInfo) => {
    const folder = testInfo.outputPath('Trip');
    mkdirSync(`${folder}/Day 1`, { recursive: true });
    copyFileSync(fixture('vp9.webm'), `${folder}/Tag10.webm`);
    copyFileSync(fixture('short.webm'), `${folder}/Tag2.webm`);
    copyFileSync(fixture('vp9.mkv'), `${folder}/Day 1/Hafen.MKV`);
    copyFileSync('package.json', `${folder}/notes.txt`);
    const button = page.getByRole('button', { name: 'Ordner öffnen' });
    if (browserName === 'chromium') {
        // Playwright cannot use the dialog; the private folder of the page has the same interface
        const files = ['Tag10.webm', 'Tag2.webm', 'Day 1/Hafen.MKV', 'notes.txt'];
        await page.evaluate(async (names) => {
            const root = await navigator.storage.getDirectory();
            for (const name of names) {
                const parts = name.split('/');
                const dir = parts[1] ? await root.getDirectoryHandle(parts[0]!, { create: true }) : root;
                const stream = await (await dir.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
                await stream.write('no video');
                await stream.close();
            }
            window.showDirectoryPicker = async () => root;
        }, files);
        await button.click();
    } else await choose(page, button, folder);
    const items = page.getByRole('navigation', { name: 'Videos' }).getByRole('listitem');
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toContainText('Hafen.MKV');
    await expect(items.nth(1)).toContainText('Tag2.webm');
    await expect(items.nth(2)).toContainText('Tag10.webm');
});

test('reads every kind of video in one list', async ({ page }) => {
    test.slow();
    const names = readdirSync('tests/fixtures').sort();
    await open(page, ...names);
    const items = page.getByRole('navigation', { name: 'Videos' }).getByRole('listitem');
    await expect(items).toHaveCount(names.length);
    await expect(items.filter({ hasText: /00:00:\d\d · / })).toHaveCount(names.length - 1, { timeout: 60_000 });
    await expect(items.filter({ hasText: 'Nicht lesbar' })).toHaveCount(1);
    await expect(items.locator('img')).toHaveCount(names.length - 1, { timeout: 60_000 });
});

test('takes dropped videos everywhere and refuses other files', async ({ page }) => {
    const drop = (name: string) =>
        page.evaluate((fileName) => {
            const dataTransfer = new DataTransfer();
            dataTransfer.items.add(new File(['x'], fileName));
            const event = new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true });
            document.querySelector('main')!.dispatchEvent(event);
            return event.defaultPrevented;
        }, name);
    expect(await drop('notes.txt')).toBe(true);
    await expect(page.getByText('Darin sind keine Videos')).toBeVisible();
    await drop('a.mp4');
    await expect(video(page, 'a.mp4')).toBeVisible();
    await drop('b.mp4');
    await expect(video(page, 'b.mp4')).toBeVisible();
});

test('dropped links and text only go into text fields', async ({ page }) => {
    await open(page, 'vp9.webm');
    const drag = (selector: string, type = 'text/uri-list') =>
        page
            .locator(selector)
            .first()
            .evaluate((element, format) => {
                return ['dragover', 'drop'].map((name) => {
                    const dataTransfer = new DataTransfer();
                    dataTransfer.setData(format, 'https://example.com/');
                    const event = new DragEvent(name, { dataTransfer, bubbles: true, cancelable: true });
                    element.dispatchEvent(event);
                    return event.defaultPrevented;
                });
            }, type);
    // Otherwise the browser would open the link, and the list would be lost
    expect(await drag('main')).toEqual([true, true]);
    expect(await drag('main', 'text/plain')).toEqual([true, true]);
    expect(await drag('nav input[type=checkbox]')).toEqual([true, true]);
    expect(await drag('nav input[type=search]')).toEqual([false, false]);
    expect(await drag('nav input[type=search]', 'text/plain')).toEqual([false, false]);
    await expect(page.getByText('Darin sind keine Videos')).toBeHidden();
    await expect(video(page, 'vp9.webm')).toBeVisible();
});

test('changes language and mode', async ({ page }) => {
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await page.getByRole('button', { name: 'Sprache' }).click();
    await expect(page.getByRole('menuitemradio')).toHaveText(['Deutsch', 'English']);
    await page.getByRole('menuitemradio', { name: 'English' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Drop videos or folders here');
    const background = () => page.evaluate(() => getComputedStyle(document.querySelector('header')!).backgroundColor);
    const light = await background();
    await page.getByRole('button', { name: 'Light or dark' }).click();
    expect(await background()).not.toBe(light);
    await page.getByRole('button', { name: 'Light or dark' }).click();
    expect(await background()).toBe(light);
});

test('has no sideways scrolling in a narrow window', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(await overflow()).toBe(0);
    await open(page, 'vp9.webm');
    await ready(page);
    expect(await overflow()).toBe(0);
    // The preview first, then the settings, then the list
    const top = async (locator: Locator) => (await locator.boundingBox())!.y;
    const [main, aside, nav] = [
        await top(page.getByRole('main')),
        await top(page.getByRole('complementary')),
        await top(page.getByRole('navigation')),
    ];
    expect(main).toBeLessThan(aside);
    expect(aside).toBeLessThan(nav);
});

for (const reducedMotion of ['reduce', 'no-preference'] as const)
    test(`shows the preview after a choice in a narrow window, motion: ${reducedMotion}`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion });
        await page.setViewportSize({ width: 390, height: 844 });
        await open(page, 'vp9.webm', 'mpeg4.avi', 'broken.mp4');
        for (const [name, title] of [
            ['vp9.webm', 'Vorschau'],
            ['mpeg4.avi', 'Vorschau'],
            ['broken.mp4', 'Dieses Video ist beschädigt'],
        ] as const) {
            await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
            await video(page, name).focus();
            await page.keyboard.press('Enter');
            await expect(page.getByRole('heading', { level: 1, name: title })).toBeInViewport();
            // The end of the movement, which would otherwise disturb the next one: only the header is out of view
            await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(57);
            await expect(video(page, name)).toBeFocused();
        }
    });

test('position picker works with the keyboard', async ({ page }) => {
    await page.goto('./tests/e2e/pages/nine.html');
    const picker = page.getByRole('radiogroup', { name: 'Position' });
    await expect(picker.getByRole('radio')).toHaveCount(9);
    await expect(picker.getByRole('radio', { name: 'Bottom right' })).toBeChecked();
    await picker.getByRole('radio', { name: 'Bottom right' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('output')).toHaveText('bc');
    await picker.getByTitle('Top left').click();
    await expect(page.locator('output')).toHaveText('tl');
});
