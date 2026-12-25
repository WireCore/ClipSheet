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
