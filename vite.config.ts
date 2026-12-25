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
            return html.replace('<head>', `<head>${tag}`);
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
        ...(mode === 'e2e' && { outDir: 'dist-e2e', rollupOptions: { input: ['index.html', ...testPages()] } }),
    },
    test: {
        environment: 'node',
        include: ['tests/unit/**/*.test.ts'],
        maxWorkers: 1,
        passWithNoTests: true,
    },
}));
