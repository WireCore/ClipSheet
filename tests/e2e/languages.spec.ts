import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const CODES = ['de', 'en', 'ru', 'fr', 'es', 'it', 'ar', 'pt-BR', 'tr', 'pl', 'zh-CN'] as const;
const SIZES = [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
];
const FILES = ['broken.mp4', 'mpeg4.avi', 'vp9.webm'];

const test = base.extend({
    page: async ({ page }, use) => {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (message) => {
            if (message.type() === 'error') errors.push(message.text());
        });
        await page.setViewportSize(SIZES[0]!);
        await page.goto('./');
        await use(page);
        expect(errors).toEqual([]);
    },
});

/** The texts of a language, for keys without plural forms and placeholders */
function texts(code: (typeof CODES)[number]) {
    const all = JSON.parse(readFileSync(`src/i18n/${code}.json`, 'utf8')) as Record<string, string>;
    return (key: string) => {
        if (typeof all[key] !== 'string') throw new Error(`No text: ${key}`);
        return all[key];
    };
}

/** Texts that are wider than their place, and whether the page can be scrolled sideways */
const cutOff = (page: Page) =>
    page.evaluate(() => {
        const PARTS = 'header, nav, main, aside, [role=dialog], [role=alertdialog]';
        const found: string[] = [];
        const page = document.documentElement;
        if (page.scrollWidth > innerWidth) found.push(`page: ${page.scrollWidth} px`);
        const pen = document.createElement('canvas').getContext('2d')!;
        for (const element of document.body.querySelectorAll<HTMLElement>('*')) {
            if (!(element instanceof HTMLElement) || !element.checkVisibility({ visibilityProperty: true })) continue;
            const style = getComputedStyle(element);
            if (element instanceof HTMLInputElement) {
                pen.font = style.font;
                const room = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
                if (pen.measureText(element.placeholder).width > room) found.push(`input: ${element.placeholder}`);
                continue;
            }
            // Meant to be so: tables that scroll, texts for screen readers only, and file names with their full name as title
            if (element.closest('[role=region][tabindex="0"], .sr-only, [title]')) continue;
            const text = [...element.childNodes].some((node) => node.nodeType === 3 && node.nodeValue!.trim());
            const inner = element.clientWidth > 1 && element.scrollWidth > element.clientWidth + 1;
            const hidden = style.overflowX !== 'visible' && inner;
            const [place, part] = [element.closest(PARTS)?.getBoundingClientRect(), element.getBoundingClientRect()];
            const outside = place && (part.left < place.left - 1 || part.right > place.right + 1);
            if (hidden || (text && (inner || outside)))
                found.push(`${element.tagName}.${element.className}: ${element.innerText.slice(0, 80)}`);
        }
        return found;
    });

/** In both sizes; leaves the wide one */
async function fits(page: Page, state: string) {
    for (const size of SIZES.toReversed()) {
        await page.setViewportSize(size);
        expect.soft(await cutOff(page), `${state}, ${size.width} px`).toEqual([]);
    }
}

/** Every option has to fit into its closed select, also next to a scrollbar that takes 15 px from the settings */
async function selectsFit(page: Page, panel: Locator) {
    for (const select of await panel.getByRole('combobox').all()) {
        await select.click();
        const options = await page.getByRole('option').allTextContents();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('option')).toHaveCount(0);
        const tooLong = await select.evaluate((element, texts) => {
            const scroller = element.closest<HTMLElement>('aside > div')!;
            scroller.style.paddingInlineEnd = `${parseFloat(getComputedStyle(scroller).paddingInlineEnd) + 15}px`;
            const value = [...element.querySelectorAll<HTMLElement>('*')].find(
                (one) => getComputedStyle(one).textOverflow === 'ellipsis'
            )!;
            // Vue has empty ones next to it
            const nodes = document.createTreeWalker(value, NodeFilter.SHOW_TEXT);
            let text = nodes.nextNode()!;
            while (!text.nodeValue) text = nodes.nextNode()!;
            const before = text.nodeValue;
            text.nodeValue = 'W'.repeat(100);
            const room = value.getBoundingClientRect().width;
            const range = document.createRange();
            range.selectNodeContents(value);
            const found = texts.filter((one) => {
                text.nodeValue = one;
                return range.getBoundingClientRect().width > room;
            });
            text.nodeValue = before;
            scroller.style.paddingInlineEnd = '';
            return found;
        }, options);
        expect(options.length).toBeGreaterThan(1);
        expect.soft(tooLong).toEqual([]);
    }
}

async function open(page: Page, name: string, files: string[]) {
    const button = page.getByRole('main').getByRole('button', { name, exact: true });
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
    await chooser.setFiles(files.map((file) => `tests/fixtures/${file}`));
    await expect(page.getByRole('navigation').getByRole('listitem')).toHaveCount(files.length);
}
/** Images are downloads unless this is chosen */
async function intoFolder(page: Page, t: ReturnType<typeof texts>) {
    await page.getByRole('tab', { name: t('tab.save'), exact: true }).click();
    await page.getByRole('combobox', { name: t('save.target'), exact: true }).click();
    await page.getByRole('option', { name: t('save.folder'), exact: true }).click();
}
const video = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name });
const ready = (page: Page) => expect(page.locator('[aria-busy=false] canvas')).toBeVisible({ timeout: 30_000 });
/** The dialog cannot be automated; folders in the private storage of the page have the same interface */
const fakeFolder = (page: Page, name: string) =>
    page.evaluate((folder) => {
        if (!('showDirectoryPicker' in window)) return;
        window.showDirectoryPicker = async () =>
            (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
    }, name);
/** Chromium may need up to a second to encode an image */
const quick = (page: Page) =>
    page.evaluate(async () => {
        // Without it the page encodes itself, not a worker
        Reflect.deleteProperty(OffscreenCanvas.prototype, 'transferToImageBitmap');
        const canvas = new OffscreenCanvas(1, 1);
        canvas.getContext('2d');
        const blob = await canvas.convertToBlob({ type: 'image/jpeg' });
        OffscreenCanvas.prototype.convertToBlob = async () => blob;
    });

test('finds text that is cut off', async ({ page }) => {
    expect(await cutOff(page)).toEqual([]);
    const button = page.getByRole('main').getByRole('button').first();
    await button.evaluate((element) => (element.style.width = '60px'));
    expect(await cutOff(page)).toHaveLength(1);
    await button.evaluate((element) => (element.style.cssText = 'margin-inline-start: 3000px'));
    expect(await cutOff(page)).toContainEqual(expect.stringMatching(/^page: /));
});

for (const code of CODES)
    test.describe(code, () => {
        test.use({ locale: code });

        test('no text is cut off', async ({ page, browserName }) => {
            test.skip(browserName !== 'chromium' && code !== 'ar', 'All languages only in Chromium');
            test.setTimeout(120_000);
            const t = texts(code);
            await expect(page.locator('html')).toHaveAttribute('lang', code);
            await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('start.drop'));
            await fits(page, 'start');
            for (const name of ['help', 'licenses', 'privacy']) {
                await page.evaluate((hash) => (location.hash = hash), name);
                await expect(page.getByRole('heading', { level: 1 })).toHaveText(
                    t(name === 'licenses' ? 'app.licences' : `app.${name}`)
                );
                await fits(page, name);
            }
            await page.evaluate(() => (location.hash = ''));

            await fakeFolder(page, 'Urlaub');
            await open(page, t('start.chooseVideos'), FILES);
            await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('error.damaged.title'));
            await fits(page, 'unreadable');
            await video(page, 'mpeg4.avi').click();
            await expect(page.getByText(t('module.title'))).toBeVisible();
            await ready(page);
            await fits(page, 'add-on');
            await video(page, 'vp9.webm').click();
            await ready(page);
            await page.locator('#frame-2').click();
            await page.getByRole('navigation').locator('label').first().click();
            await fits(page, 'frame and selection');

            if (browserName === 'chromium') await intoFolder(page, t);
            for (const tab of ['grid', 'text', 'look', 'save']) {
                await page.getByRole('tab', { name: t(`tab.${tab}`), exact: true }).click();
                const panel = page.getByRole('tabpanel', { name: t(`tab.${tab}`), exact: true });
                await panel.getByRole('button', { name: t('editor.more'), exact: true }).click();
                // Switches can bring more of them
                const off = panel.locator('label:has(input[type=checkbox]:not(:checked))');
                for (let left = await off.count(); left; left = await off.count()) await off.first().click();
                await fits(page, `tab ${tab}`);
                await selectsFit(page, panel);
            }
            await ready(page);

            await page.locator('button[aria-labelledby^=template-label]').click();
            const dialog = page.getByRole('dialog');
            await dialog.getByRole('textbox').fill('Filmclub');
            await dialog.getByRole('button', { name: t('template.keep'), exact: true }).click();
            await expect(dialog.getByRole('listitem')).toHaveCount(5);
            await fits(page, 'templates');
            await dialog.getByRole('listitem').last().getByRole('button').last().click();
            await expect(page.getByRole('button', { name: t('template.deleteConfirm'), exact: true })).toBeVisible();
            await fits(page, 'delete template');
            await page.getByRole('button', { name: t('batch.cancel'), exact: true }).click();
            await page.getByRole('button', { name: t('template.done'), exact: true }).click();
            await expect(dialog).toBeHidden();

            await page.getByRole('button', { name: t('save.compare'), exact: true }).click();
            await expect(dialog.getByRole('img', { name: t('compare.original') })).toBeVisible({ timeout: 30_000 });
            await fits(page, 'compare');
            await dialog.getByRole('button', { name: t('compare.apply'), exact: true }).click();
            await expect(dialog).toBeHidden();

            await quick(page);
            await page.locator('[data-save]').click();
            const dismiss = page.getByRole('button', { name: t('save.dismiss'), exact: true });
            await expect(dismiss).toBeVisible({ timeout: 30_000 });
            await fits(page, 'saved');
            await dismiss.click();
            if (browserName === 'chromium')
                await page.evaluate(() => {
                    const { write } = FileSystemWritableFileStream.prototype;
                    FileSystemWritableFileStream.prototype.write = () => {
                        FileSystemWritableFileStream.prototype.write = write;
                        return Promise.reject(new DOMException('', 'QuotaExceededError'));
                    };
                });
            await page.locator('[data-save] ~ button').click();
            const title = page.getByRole('heading', { level: 1 });
            // Only Chromium saves into a folder, which can be full
            if (browserName === 'chromium') {
                await expect(title).toHaveText(t('batch.titlePaused'), { timeout: 30_000 });
                await expect(page.getByRole('alert')).toContainText(t('batch.stopped.full'));
                await fits(page, 'batch paused');
                await page.getByRole('button', { name: t('batch.resume'), exact: true }).click();
            }
            await expect(title).toHaveText(t('batch.titleDone'), { timeout: 60_000 });
            await fits(page, 'batch');
        });
    });

test.describe('Arabic', () => {
    test.use({ locale: 'ar' });

    test('is mirrored, but not the order of the frames', async ({ page }) => {
        const t = texts('ar');
        await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
        await open(page, t('start.chooseVideos'), ['vp9.webm']);
        await ready(page);
        const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
        const [list, preview, settings] = [await box('nav'), await box('main'), await box('aside')];
        expect(list.x).toBeGreaterThan(preview.x);
        expect(preview.x).toBeGreaterThan(settings.x);
        const [first, second, fifth] = [await box('#frame-0'), await box('#frame-1'), await box('#frame-4')];
        expect(second.x).toBeGreaterThan(first.x);
        expect(fifth.y).toBeGreaterThan(first.y);
        await expect(video(page, 'vp9.webm')).toHaveText(/webm\s*00:10 · 7\.0 كيلوبايت$/);
        await page.locator('#frame-2').click();
        // Back on the left, forward on the right, like the frames
        const step = (name: string) => page.getByRole('button', { name }).boundingBox();
        expect((await step('ثانية واحدة للخلف'))!.x).toBeLessThan((await step('ثانية واحدة للأمام'))!.x);
    });

    test('a color is written with its # first', async ({ page }) => {
        const t = texts('ar');
        await open(page, t('start.chooseVideos'), ['vp9.webm']);
        await page.getByRole('tab', { name: t('tab.look'), exact: true }).click();
        const color = page.getByRole('group', { name: t('look.ownColor'), exact: true });
        await expect(color.getByText('#0B0B0B')).toHaveCSS('direction', 'ltr');
        await color.getByRole('button').click();
        await expect(page.getByRole('dialog').getByRole('textbox')).toHaveCSS('direction', 'ltr');
    });

    test('the sizes in the comparison are written from right to left', async ({ page }) => {
        const t = texts('ar');
        await open(page, t('start.chooseVideos'), ['vp9.webm']);
        await ready(page);
        await page.getByRole('tab', { name: t('tab.save'), exact: true }).click();
        await page.getByRole('button', { name: t('save.compare'), exact: true }).click();
        const size = page.getByRole('dialog').getByText(/^\d.* كيلوبايت$/);
        await expect(size).toHaveCount(2, { timeout: 30_000 });
        for (const one of await size.all()) await expect(one).toHaveCSS('direction', 'rtl');
    });
});

test.describe('during a run', () => {
    test.use({ locale: 'ru' });

    test('another language does not change the images', async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'Only Chromium can save into a folder');
        const t = texts('ru');
        await open(page, t('start.chooseVideos'), ['short.webm', 'vp9.webm']);
        await intoFolder(page, t);
        const run = async (folder: string, meanwhile: () => Promise<void>) => {
            await fakeFolder(page, folder);
            await page.locator('[data-save] ~ button').click();
            await meanwhile();
            const main = page.getByRole('main');
            await expect(main.getByRole('row').nth(2).getByText('vp9_4x5')).toBeVisible();
            // Not the progress: it is at 100 before the last file is closed
            const done = [t, texts('ar')].map((text) => text('batch.titleDone')).join('|');
            await expect(main.getByRole('heading', { level: 1 })).toHaveText(new RegExp(done));
            await main.getByRole('button').first().click();
            return page.evaluate(async (name) => {
                const root = await navigator.storage.getDirectory();
                const files: Record<string, string> = {};
                for await (const entry of (await root.getDirectoryHandle(name)).values()) {
                    const data = await (await (entry as FileSystemFileHandle).getFile()).arrayBuffer();
                    files[entry.name] = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].join();
                }
                return files;
            }, folder);
        };
        const plain = await run('one', async () => {});
        expect(Object.keys(plain)).toHaveLength(2);
        await page.getByRole('tab', { name: t('tab.save'), exact: true }).click();
        await fakeFolder(page, 'two');
        await page
            .getByRole('tabpanel')
            .getByRole('button', { name: t('save.change'), exact: true })
            .click();
        // The first image is not written before the language has changed
        await page.evaluate(() => {
            const { write } = FileSystemWritableFileStream.prototype;
            const released = new Promise((resolve) => window.addEventListener('release', resolve, { once: true }));
            FileSystemWritableFileStream.prototype.write = async function (data) {
                await released;
                return write.call(this, data);
            };
        });
        const switched = await run('two', async () => {
            await page.getByRole('button', { name: t('app.language') }).click();
            await page.getByRole('menuitemradio', { name: 'العربية' }).click();
            await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
            await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts('ar')('batch.title'));
            await page.evaluate(() => window.dispatchEvent(new Event('release')));
        });
        expect(switched).toEqual(plain);
    });
});
