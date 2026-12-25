import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { check, isAllowed } from '../../tools/check-licenses';

test.each([
    ['MIT', true],
    ['BSD-3-Clause', true],
    ['OFL-1.1', true],
    ['(MIT OR Apache-2.0)', true],
    ['GPL-3.0-only OR MIT', true],
    ['MIT AND GPL-3.0-only', false],
    ['MIT OR GPL-2.0-only AND GPL-3.0-only', true],
    ['(MIT OR GPL-2.0-only) AND GPL-3.0-only', false],
    ['(MIT AND (ISC OR GPL-2.0-only))', true],
    ['Apache-2.0 WITH LLVM-exception', false],
    ['SEE LICENSE IN LICENSE', false],
    ['UNLICENSED', false],
    ['(MIT', false],
    ['MIT ISC', false],
    ['', false],
])('%s is allowed: %s', (expression, allowed) => {
    expect(isAllowed(expression)).toBe(allowed);
});

let root: string;
beforeEach(() => (root = mkdtempSync(join(tmpdir(), 'licenses-'))));
afterEach(() => rmSync(root, { recursive: true }));

const packages: Record<string, object> = {};
beforeEach(() => {
    for (const path of Object.keys(packages)) delete packages[path];
});
/** `manifest`: null if it is not installed */
function add(path: string, entry: object, manifest: object | null = {}, text = 'The text') {
    packages[path] = { version: '1.0.0', ...entry };
    if (!manifest) return;
    mkdirSync(join(root, path), { recursive: true });
    writeFileSync(join(root, path, 'package.json'), JSON.stringify({ version: '1.0.0', ...manifest }));
    if (text) writeFileSync(join(root, path, 'LICENSE'), text);
}
function run(notices: string) {
    writeFileSync(
        join(root, 'package-lock.json'),
        JSON.stringify({ packages: { '': { license: 'none of these' }, ...packages } })
    );
    writeFileSync(join(root, 'THIRD_PARTY_NOTICES.md'), notices);
    return check(root);
}

test('accepts what is allowed and listed, and ignores what is only for development', () => {
    add('node_modules/a', {}, { license: 'MIT' }, 'The  text\r\nof a');
    add('node_modules/a/node_modules/@s/b', {}, { license: '(MIT OR GPL-3.0-only)' });
    add('node_modules/dev', { dev: true }, { license: 'GPL-3.0-only' });
    add('node_modules/tool', { devOptional: true }, { license: 'ISC' }, 'Not in the notices');
    add('node_modules/other-system', { optional: true, license: 'MIT' }, null);
    const notices = [
        'MIT: `a`',
        '(MIT OR GPL-3.0-only): `@s/b`',
        '```text\nThe text\nof a\n```',
        '```text\nThe text\n```',
        '## Not part of the app',
        'ISC: `tool`',
        'MIT: `other-system`',
    ];
    expect(run(notices.join('\n\n'))).toEqual([]);
});

test('names every problem', () => {
    add('node_modules/copyleft', {}, { license: 'GPL-3.0-only' });
    add('node_modules/unlisted', {}, { license: 'MIT' });
    add('node_modules/none', { license: 'MIT' }, {});
    add('node_modules/old-style', {}, { license: { type: 'MIT' } });
    add('node_modules/changed', {}, { license: 'ISC' });
    add('node_modules/other-text', {}, { license: 'MIT' }, 'Another text');
    add('node_modules/no-text', {}, { license: 'MIT' }, '');
    add('node_modules/missing', { license: 'MIT' }, null);
    add('node_modules/outdated', { version: '2.0.0' }, { license: 'MIT' });
    const listed =
        'GPL-3.0-only: `copyleft`\n\nMIT: `none`, `old-style`, `changed`, `other-text`, `no-text`, `outdated`';
    expect(run(`${listed}\n\nThe text`)).toEqual([
        'copyleft: GPL-3.0-only is not allowed',
        'unlisted: missing in THIRD_PARTY_NOTICES.md',
        'none: no license field',
        'old-style: no license field',
        'changed: THIRD_PARTY_NOTICES.md says MIT instead of ISC',
        'other-text: its license text is missing in THIRD_PARTY_NOTICES.md',
        'no-text: has no license file',
        'missing: not installed as in package-lock.json, run npm ci',
        'outdated: not installed as in package-lock.json, run npm ci',
    ]);
});

test('this project is in order', () => {
    expect(check('.')).toEqual([]);
    const notices = readFileSync('THIRD_PARTY_NOTICES.md', 'utf8');
    const { version } = JSON.parse(readFileSync('node_modules/mediabunny/package.json', 'utf8'));
    expect(notices).toContain(`https://github.com/Vanilagy/mediabunny/tree/v${version}`);
    // The core and its texts are built together
    const built = /^version=(.+)$/m.exec(readFileSync('tools/ffmpeg/build.sh', 'utf8'))![1];
    expect(notices).toContain(`https://ffmpeg.org/releases/ffmpeg-${built}.tar.xz`);
    expect(notices).toContain(readFileSync('src/engine/ffmpeg-core/COPYING.LGPLv2.1', 'utf8').trim());
    expect(notices).toContain(readFileSync('LICENSE', 'utf8').trim());
    const page = readFileSync('src/ui/pages/LicensesPage.vue', 'utf8');
    expect(page).toContain(`FFMPEG = '${built}'`);
    expect(page).toContain(`MEDIABUNNY = '${version}'`);
});
