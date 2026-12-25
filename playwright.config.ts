import { defineConfig, devices } from '@playwright/test';

// BASE_URL tests a deployed copy; without it the test build is served locally.
const external = process.env.BASE_URL?.replace(/\/?$/, '/');

export default defineConfig({
    testDir: 'tests/e2e',
    workers: 1,
    forbidOnly: !!process.env.CI,
    use: { baseURL: external ?? 'http://localhost:4173/' },
    projects: [
        { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
        { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    ],
    webServer: external
        ? undefined
        : { command: 'npm run build:e2e && npm run preview:e2e', url: 'http://localhost:4173/' },
});
