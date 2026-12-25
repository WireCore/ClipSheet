import { expect, test } from '@playwright/test';

test('loads without CSP violations or foreign requests', async ({ page, baseURL }) => {
    const foreign: string[] = [];
    const errors: string[] = [];
    page.on('request', (r) => {
        if (!/^(blob|data):/.test(r.url()) && !r.url().startsWith(baseURL!)) foreign.push(r.url());
    });
    page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('./');
    await expect(page.getByRole('heading', { name: 'Drop videos or folders here' })).toBeVisible();
    expect(foreign).toEqual([]);
    expect(errors).toEqual([]);
});

const TOO_OLD = 'ClipSheet could not start';

test('says so when the browser is too old', async ({ page }) => {
    await page.addInitScript(() => Reflect.deleteProperty(Intl, 'Segmenter'));
    await page.goto('./');
    await expect(page.getByText(TOO_OLD)).toBeVisible();
});

test('shows no hint during a normal start', async ({ page }) => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/assets\/.*\.js$/, async (route) => {
        await held;
        await route.continue();
    });
    await page.goto('./', { waitUntil: 'commit' });
    await expect(page.getByText(TOO_OLD)).toBeAttached();
    await expect(page.getByText('ClipSheet').filter({ visible: true })).toHaveCount(0);
    release();
    await expect(page.getByRole('heading', { name: 'Drop videos or folders here' })).toBeVisible();
    await expect(page.getByText(TOO_OLD)).toHaveCount(0);
});

test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('says that it is needed', async ({ page }) => {
        await page.goto('./');
        // Only what is shown; getByText does not find anything in a noscript
        const text = 'ClipSheet needs JavaScript. Switch it on and reload the page.';
        await expect(page.locator('body')).toHaveText(text, { useInnerText: true });
    });
});
