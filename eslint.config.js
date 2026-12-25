import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import vue from 'eslint-plugin-vue';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig([
    globalIgnores([
        'dist',
        'dist-e2e',
        'test-results',
        'playwright-report',
        '.design',
        '.superpowers',
        'docs',
        'src/engine/ffmpeg-core/ffmpeg-core.mjs',
        'tests/fixtures',
    ]),
    js.configs.recommended,
    tseslint.configs.recommended,
    vue.configs['flat/recommended'],
    {
        files: ['**/*.vue'],
        languageOptions: { parserOptions: { parser: tseslint.parser } },
    },
    {
        languageOptions: { globals: { ...globals.browser, ...globals.node } },
    },
    prettier,
]);
