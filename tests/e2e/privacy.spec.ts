import { expect, test as base, type Page, type Request } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { halves } from './pictures';

const SECRET = 'Geheimreise';
const fixture = (name: string) => ({
    name: `${SECRET} ${name}`,
    mimeType: 'video/x-test',
    buffer: readFileSync(`tests/fixtures/${name}`),
});
const LOGO = { name: `${SECRET}.png`, mimeType: 'image/png', buffer: halves(80, 40, [255, 0, 255]) };
const LANGUAGES = {
    Deutsch: 'de',
    English: 'en',
    Русский: 'ru',
    Français: 'fr',
    Español: 'es',
    Italiano: 'it',
    العربية: 'ar',
    Português: 'pt-BR',
    Türkçe: 'tr',
    Polski: 'pl',
    简体中文: 'zh-CN',
};
const FONTS = ['Schibsted Grotesk', 'Noto Sans', 'Oswald', 'Source Serif', 'JetBrains Mono'];
/** Parts of the app that are not in its first files */
const LATER =
    /\.(woff2|wasm|md)$|\/((engine|encode)\.worker|wirelayer-[\w-]+|de|ru|fr|es|it|ar|pt-BR|tr|pl|zh-CN)-[\w-]{8}\.js$/;

const test = base.extend({
    page: async ({ page }, use) => {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        // Downloads, like in Firefox and Safari
        await page.addInitScript(() => void delete window.showDirectoryPicker);
        await use(page);
        expect(errors).toEqual([]);
    },
});
test.use({ locale: 'de-DE', viewport: { width: 1440, height: 900 } });
test.setTimeout(90_000);

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const video = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name });
const ready = (page: Page) => expect(page.locator('[aria-busy=false] canvas')).toBeVisible({ timeout: 30_000 });
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const TITLE = 'Ein Teil von ClipSheet wurde nicht geladen';

async function pick(page: Page, click: () => Promise<void>, files: Parameters<Page['setInputFiles']>[1]) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), click()]);
    await chooser.setFiles(files);
}
const open = (page: Page, ...names: string[]) =>
    pick(page, () => button(page, 'Videos auswählen').click(), names.map(fixture));
async function add(page: Page, name: string) {
    await button(page, 'Videos hinzufügen').click();
    await pick(page, () => page.getByRole('menuitem', { name: 'Videos auswählen' }).click(), fixture(name));
    await video(page, name).click();
}
async function speak(page: Page, name: string) {
    await page.locator('header button[aria-haspopup=menu]').click();
    await page.getByRole('menuitemradio', { name, exact: true }).click();
}
/** Opens the tab with the fonts */
async function showFonts(page: Page) {
    await page.getByRole('tab', { name: 'Beschriftung' }).click();
    await page.getByRole('tabpanel', { name: 'Beschriftung' }).getByRole('button', { name: 'Mehr Optionen' }).click();
}
async function choose(page: Page, field: string, option: string) {
    await page.getByRole('combobox', { name: field }).click();
    await page.getByRole('option', { name: option }).click();
}
async function savedName(page: Page, click: () => Promise<void>) {
    const [file] = await Promise.all([page.waitForEvent('download'), click()]);
    expect(readFileSync(await file.path()).length).toBeGreaterThan(1000);
    return file.suggestedFilename();
}
const image = (page: Page) => page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
/** Everything that has to be loaded later is there; the license texts are the last file */
async function loaded(page: Page, start: () => Promise<unknown>) {
    const last = page.waitForResponse(/NOTICES.*\.md$/);
    await start();
    await (await last).finished();
}
const missingFonts = (page: Page) =>
    page.evaluate(() => [...document.fonts].filter(({ status }) => status !== 'loaded').map(({ family }) => family));
/** All addresses that are asked for from now on */
function watchRequests(page: Page) {
    const urls: string[] = [];
    page.on('request', (request) => {
        if (!/^(blob|data):/.test(request.url())) urls.push(request.url());
    });
    return urls;
}
/** The browser says that the user wants to save data */
const saveData = (page: Page) =>
    page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }));

test('everything works offline after loading', async ({ page, context }) => {
    await loaded(page, () => page.goto('./'));
    await context.setOffline(true);
    // Not even the cache of the browser is needed, which may have forgotten the files or ask the server again
    const asked = watchRequests(page);

    await open(page, 'vp9.webm');
    await ready(page);
    await showFonts(page);
    const looks = new Set<string>();
    for (const font of FONTS) {
        await choose(page, 'Schriftart', font);
        await expect.poll(async () => looks.has(await image(page))).toBe(false);
        looks.add(await image(page));
    }
    expect(await missingFonts(page)).toEqual([]);

    for (const [name, code] of Object.entries(LANGUAGES)) {
        await speak(page, name);
        await expect(page.locator('html')).toHaveAttribute('lang', code);
        const texts = JSON.parse(readFileSync(`src/i18n/${code}.json`, 'utf8')) as Record<string, string>;
        await expect(heading(page)).toHaveText(texts['preview.title']!);
    }
    await speak(page, 'Deutsch');

    await page.getByRole('link', { name: 'Hilfe', exact: true }).click();
    await expect(heading(page)).toHaveText('Hilfe');
    await page.getByRole('link', { name: 'Datenschutz', exact: true }).click();
    await expect(heading(page)).toHaveText('Datenschutz');
    await page.getByRole('link', { name: 'Lizenzen', exact: true }).click();
    await expect(page.locator('details').first()).toBeVisible();
    const texts = page.getByRole('link', { name: 'Lizenztexte der Bestandteile herunterladen' });
    expect(await savedName(page, () => texts.click())).toBe('THIRD_PARTY_NOTICES.md');
    await page.getByRole('link', { name: 'Zurück zu den Videos' }).click();

    await page.getByRole('button', { name: /^Vorlage |^Eigene Einstellungen/ }).click();
    await expect(page.getByRole('dialog', { name: 'Vorlagen' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'Speichern' }).click();
    await button(page, 'Vergleichen').click();
    await expect(page.getByRole('dialog').getByRole('img', { name: 'Original' })).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press('Escape');
    expect(await savedName(page, () => button(page, 'Diese Videovorschau speichern').click())).toMatch(/\.jpg$/);
    expect(asked).toEqual([]);

    await add(page, 'mpeg4.avi');
    await expect(heading(page)).toHaveText(TITLE);
    await expect(page.getByText('Dieser Teil wird einmal aus dem Internet geladen')).toBeVisible();
    await context.setOffline(false);
    await button(page, 'Noch einmal versuchen').click();
    await ready(page);

    await context.setOffline(true);
    asked.length = 0;
    // The engine replaces its worker after a crash, and when cancelling takes too long
    // The other worker encodes the images, and only that one is told a quality
    const workers = page.workers();
    const encodes = await Promise.all(
        workers.map((one) => one.evaluate(() => String(self.onmessage).includes('quality')))
    );
    expect([...encodes].sort()).toEqual([false, true]);
    const worker = workers[encodes.indexOf(false)]!;
    const closed = worker.waitForEvent('close');
    await worker.evaluate(() => void setTimeout(() => Promise.reject(new Error('boom')).catch(reportError)));
    await closed;
    await add(page, 'flv1.flv');
    await ready(page);
    expect(await savedName(page, () => button(page, 'Diese Videovorschau speichern').click())).toMatch(/\.jpg$/);
    expect(asked).toEqual([]);
});

test('what could not be loaded ahead is loaded with the next connection', async ({ page, context }) => {
    await page.route(LATER, (route) => route.abort());
    const failed: string[] = [];
    page.on('requestfailed', (request) => failed.push(request.url()));
    await page.goto('./');
    await expect.poll(() => failed.some((url) => url.endsWith('.md')), { timeout: 15_000 }).toBe(true);
    await expect(heading(page)).toBeVisible();
    // The start itself needs German
    await expect(page.getByText('A part of ClipSheet did not load')).toBeVisible();
    await page.unroute(LATER);
    await loaded(page, () => page.evaluate(() => window.dispatchEvent(new Event('online'))));
    await context.setOffline(true);
    const asked = watchRequests(page);
    await button(page, 'Try again').click();
    await expect(heading(page)).toHaveText('Videos oder Ordner hier ablegen');
    await expect(page.getByText(TITLE)).toHaveCount(0);
    await speak(page, 'Русский');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
    await speak(page, 'Deutsch');
    await open(page, 'vp9.webm');
    await ready(page);
    expect(await missingFonts(page)).toEqual([]);
    expect(asked).toEqual([]);
});

test('with data saving only what is needed is loaded, and a missing language leaves the app as it is', async ({
    page,
}) => {
    await saveData(page);
    const asked = watchRequests(page);
    await page.goto('./');
    await open(page, 'vp9.webm');
    await ready(page);
    await page.waitForTimeout(1500);
    expect(asked.filter((url) => /oswald|serif|NOTICES|\/(fr|ru)-|\.wasm/.test(url))).toEqual([]);

    // As after a new version, whose files have other names
    await page.route(/\/fr-/, (route) => route.fulfill({ status: 404 }));
    await speak(page, 'Français');
    await expect(page.getByText(TITLE)).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(video(page, 'vp9.webm')).toBeVisible();
    await ready(page);
    await page.unroute(/\/fr-/);
    await button(page, 'Noch einmal versuchen').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page.getByRole('button', { name: 'Réessayer' })).toHaveCount(0);
    await expect(heading(page)).toBeFocused();
    await expect(video(page, 'vp9.webm')).toBeVisible();
});

/** In the page and in its workers: notes what breaks the policy, and every way to send data that is no request */
function watchSending() {
    const noted: string[] = [];
    Object.assign(globalThis, { noted });
    globalThis.addEventListener('securitypolicyviolation', (event) => {
        const { effectiveDirective, blockedURI } = event as SecurityPolicyViolationEvent;
        noted.push(`${effectiveDirective} ${blockedURI}`);
    });
    const all = globalThis as unknown as Record<string, new (...args: unknown[]) => object>;
    for (const name of ['WebSocket', 'EventSource', 'RTCPeerConnection', 'webkitRTCPeerConnection', 'WebTransport'])
        if (all[name])
            all[name] = new Proxy(all[name], {
                construct(target, args) {
                    noted.push(name);
                    return new target(...args);
                },
            });
    if ('sendBeacon' in navigator)
        navigator.sendBeacon = () => {
            noted.push('sendBeacon');
            return true;
        };
}
const noted = () => (globalThis as unknown as { noted: string[] }).noted;

/** Everything that the browser stores for the page, as text */
const storage = (page: Page) =>
    page.evaluate(async () => {
        const done = <T>(request: IDBRequest<T>) =>
            new Promise<T>((resolve, reject) => {
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });
        const text = async (value: unknown): Promise<string> => {
            if (value instanceof Blob)
                return `${(value as File).name} ${new TextDecoder('latin1').decode(await value.arrayBuffer())}`;
            if (typeof value !== 'object' || value === null) return String(value);
            return (await Promise.all(Object.entries(value).map(async ([k, v]) => `${k}: ${await text(v)}`))).join();
        };
        const found: Record<string, string> = {};
        for (const [key, value] of Object.entries(localStorage)) found[`local ${key}`] = value;
        for (const [key, value] of Object.entries(sessionStorage)) found[`session ${key}`] = value;
        for (const { name } of await indexedDB.databases()) {
            const db = await done(indexedDB.open(name!));
            for (const table of db.objectStoreNames) {
                const store = db.transaction(table).objectStore(table);
                const [keys, values] = await Promise.all([done(store.getAllKeys()), done(store.getAll())]);
                for (const [i, key] of keys.entries()) found[`${name} ${table} ${key}`] = await text(values[i]);
            }
            db.close();
        }
        for (const key of await caches.keys()) found[`cache ${key}`] = '';
        for (const { scope } of await navigator.serviceWorker.getRegistrations()) found[`service worker ${scope}`] = '';
        for await (const name of (await navigator.storage.getDirectory()).keys()) found[`file ${name}`] = '';
        return found;
    });

test('a complete run sends and stores nothing about the videos', async ({ page, context, baseURL }) => {
    const requests: Request[] = [];
    const problems: string[] = [];
    context.on('request', (request) => requests.push(request));
    page.on('websocket', (socket) => problems.push(`WebSocket ${socket.url()}`));
    page.on('console', (message) => {
        if (message.type() === 'error' || /content.security.policy/i.test(message.text()))
            problems.push(message.text());
    });
    const watched: Promise<void>[] = [];
    page.on('worker', (worker) => watched.push(worker.evaluate(watchSending)));
    await page.addInitScript(watchSending);
    await loaded(page, () => page.goto('./'));

    await open(page, 'vp9.webm', 'mpeg4.avi', 'broken.mp4');
    await video(page, 'mpeg4.avi').click();
    await ready(page);
    await video(page, 'vp9.webm').click();
    await ready(page);
    await button(page, 'Spalten verringern').click();
    await page.locator('#frame-2').click();
    await page.getByRole('button', { name: '1 Sekunde vor' }).click();
    await showFonts(page);
    await choose(page, 'Schriftart', 'Oswald');
    await page.getByRole('tab', { name: 'Aussehen' }).click();
    await page.getByRole('tabpanel', { name: 'Aussehen' }).getByRole('button', { name: 'Mehr Optionen' }).click();
    const logo = page.getByRole('group', { name: 'Logo oder Overlay' });
    await logo.getByText('Logo', { exact: true }).click();
    await pick(page, () => logo.getByRole('button', { name: 'Wählen' }).click(), LOGO);
    await expect(logo.getByText(LOGO.name)).toBeVisible();

    await page.getByRole('button', { name: 'Eigene Einstellungen' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox').fill('Filmclub');
    await page.keyboard.press('Enter');
    const rows = dialog.getByRole('list', { name: 'Eigene' }).locator('[data-row]');
    await expect(rows).toHaveCount(1);
    const [template] = await Promise.all([
        page.waitForEvent('download'),
        dialog.getByRole('button', { name: 'Exportieren' }).click(),
    ]);
    const file = { name: `${SECRET}.json`, mimeType: 'application/json', buffer: readFileSync(await template.path()) };
    await pick(page, () => dialog.getByRole('button', { name: 'Importieren' }).click(), file);
    await expect(rows).toHaveCount(2);
    await page.keyboard.press('Escape');

    await page.getByRole('tab', { name: 'Speichern' }).click();
    await button(page, 'Vergleichen').click();
    await expect(dialog.getByRole('img', { name: 'Original' })).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    await page.locator('header').getByRole('button').last().click();
    await speak(page, 'English');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    for (const name of ['Help', 'Licenses', 'Privacy']) {
        await page.getByRole('link', { name, exact: true }).click();
        await expect(heading(page)).toHaveText(name);
    }
    await page.goto('./#');

    expect(await savedName(page, () => page.locator('[data-save]').click())).toContain(SECRET);
    await expect(page.locator('[data-save]')).toBeEnabled();
    const files: string[] = [];
    page.on('download', (download) => files.push(download.suggestedFilename()));
    await page.locator('[data-save] ~ button').click();
    await expect(heading(page)).toHaveText('Saving finished', { timeout: 60_000 });
    await expect.poll(() => files.length).toBe(2);
    // Settings are stored after a moment
    await page.waitForTimeout(500);

    await Promise.all(watched);
    expect(watched.length).toBeGreaterThan(0);
    expect(await page.evaluate(noted)).toEqual([]);
    for (const worker of page.workers()) expect(await worker.evaluate(noted)).toEqual([]);
    expect(problems).toEqual([]);

    const sent = requests.filter((request) => !/^(blob|data):/.test(request.url()));
    // Also those of the worker are seen
    expect(sent.filter((request) => request.url().endsWith('.wasm'))).toHaveLength(1);
    for (const request of sent) {
        const url = request.url();
        expect(url.startsWith(baseURL!), url).toBe(true);
        // Only files of the app: no parameters, and no name that something could be hidden in
        expect(url.slice(baseURL!.length)).toMatch(/^(#?|mode\.js|icon\.svg|assets\/[\w.-]+\.(js|css|woff2|wasm|md))$/);
        expect(request.method(), url).toBe('GET');
        expect(request.postDataBuffer(), url).toBeNull();
        expect(decodeURIComponent(url + JSON.stringify(await request.allHeaders()))).not.toContain(SECRET);
    }

    expect(await context.cookies()).toEqual([]);
    const stored = await storage(page);
    const known = /^local clipsheet\.(settings|lang|mode)$|^clipsheet kv (logo|template:[\w-]+)$/;
    expect(Object.keys(stored).filter((key) => !known.test(key))).toEqual([]);
    expect(Object.keys(stored)).toHaveLength(6);
    expect(Object.entries(stored).join()).not.toMatch(new RegExp(`${SECRET}|vp9|mpeg4|broken|webm|\\.avi`, 'i'));
});
