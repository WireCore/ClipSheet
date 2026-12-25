/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { wirelayer } from '@wirecore/wirelayer-recipes/vite';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

const cspTag = /<meta\s+http-equiv="Content-Security-Policy"[^>]*>/;

// The dev server drops the CSP from index.html (it blocks HMR); builds give every page the same one.
function csp(): Plugin {
    let dev = false;
    return {
        name: 'csp',
        configResolved: (config) => {
            dev = config.command === 'serve';
        },
        transformIndexHtml(html) {
            if (dev) return html.replace(cspTag, '');
            if (cspTag.test(html)) return html;
            const tag = cspTag.exec(readFileSync('index.html', 'utf8'))![0];
            const secured = html.replace('<head>', `<head>${tag}`);
            if (secured === html) throw new Error('No <head> tag to put the Content-Security-Policy in');
            return secured;
        },
    };
}

// Test-only pages, built into dist-e2e and never into dist
function testPages(): string[] {
    const dir = 'tests/e2e/pages';
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
        .filter((file) => file.endsWith('.html'))
        .map((file) => `${dir}/${file}`);
}

export default defineConfig(({ mode }) => ({
    base: './',
    plugins: [csp(), wirelayer(), tailwindcss(), vue()],
    build: {
        // Inlined fonts would be data: URLs, which the CSP blocks
        assetsInlineLimit: (file: string) => (file.endsWith('.woff2') ? false : undefined),
        outDir: mode === 'e2e' ? 'dist-e2e' : 'dist',
        rolldownOptions: {
            input: ['index.html', ...(mode === 'e2e' ? testPages() : [])],
            // Mediabunny and the FFmpeg core have branches for Node.js, which never run in the browser
            onLog: (level, log, handle) => {
                if (!/"node:|__vite-browser-external/.test(log.message)) handle(level, log);
            },
        },
    },
    // Only ES modules have import.meta.url, by which the worker, whose own URL is blob:, finds its WASM file
    worker: { format: 'es' },
    test: {
        environment: 'node',
        include: ['tests/unit/**/*.test.ts'],
        maxWorkers: 1,
    },
}));
