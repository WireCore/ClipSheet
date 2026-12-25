import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { check } from '../../tools/release-check';

const CORE = 'src/engine/ffmpeg-core';
const CONTACT = { name: 'A name', contact: 'An address' };
const NOREPLY = '1+someone@users.noreply.github.com';

let root: string;
const write = (file: string, content: string | Buffer) => writeFileSync(join(root, file), content);
/** Without the configuration of the user, who may sign commits, for example */
const git = (args: string[], mail = NOREPLY) =>
    execFileSync('git', args, {
        cwd: root,
        encoding: 'utf8',
        env: {
            ...process.env,
            GIT_CONFIG_GLOBAL: '/dev/null',
            GIT_AUTHOR_NAME: 'Someone',
            GIT_AUTHOR_EMAIL: mail,
            GIT_COMMITTER_NAME: 'Someone',
            GIT_COMMITTER_EMAIL: NOREPLY,
        },
    }).trim();
/** Returns the beginning of the new commit's hash */
function commit(message = 'change', mail?: string) {
    git(['add', '-A']);
    git(['commit', '-q', '--allow-empty', '-m', message], mail);
    return git(['rev-parse', 'HEAD']).slice(0, 12);
}

beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'release-'));
    mkdirSync(join(root, CORE), { recursive: true });
    write('README.md', '# App\n\n**Web address:** <https://example.org/app/>\n');
    write('package-lock.json', '{ "packages": {} }');
    write('THIRD_PARTY_NOTICES.md', '');
    write(`${CORE}/ffmpeg-core.wasm`, 'core');
    write(`${CORE}/SHA256SUMS`, `${createHash('sha256').update('core').digest('hex')}  ffmpeg-core.wasm\n`);
    git(['init', '-q', '-b', 'main']);
    commit();
});
afterEach(() => rmSync(root, { recursive: true }));

test('passes when everything is right', () => {
    expect(check(root, CONTACT)).toEqual([]);
});

test.each([
    { name: '', contact: 'An address' },
    { name: 'A name', contact: ' ' },
])('fails without a complete contact: %o', (contact) => {
    expect(check(root, contact)).toEqual([expect.stringContaining('src/core/contact.ts')]);
});

test('fails without a web address', () => {
    write('README.md', '# App\n\n**Web address:** not published yet\n');
    expect(check(root, CONTACT)).toEqual([expect.stringContaining('the web address is missing')]);
});

test('fails with another FFmpeg core than the recorded one', () => {
    write(`${CORE}/ffmpeg-core.wasm`, 'other');
    expect(check(root, CONTACT)).toEqual([`${CORE}/ffmpeg-core.wasm: does not fit SHA256SUMS`]);
});

test('fails with a license problem', () => {
    write('package-lock.json', JSON.stringify({ packages: { 'node_modules/a': { version: '1.0.0' } } }));
    expect(check(root, CONTACT)).toEqual(['a: not installed as in package-lock.json, run npm ci']);
});

// Put together here, so that the check does not find them in the history of this project
const key = (start: string, length: number) => start + 'a1B2'.repeat(length).slice(0, length);
const PRIVATE = [
    ['/ho', 'me/someone'].join(''),
    ['/mn', 't/c/Users'].join(''),
    ['claude', '.ai/chat/1'].join(''),
    ['someone', 'mail.example'].join('@'),
    ['-----BEGIN RSA PRIVATE', 'KEY'].join(' '),
    key('ghp_', 36),
    key('github_pat_', 22),
    key('glpat-', 20),
    key('npm_', 36),
    'AKIA' + 'A1'.repeat(8),
    key('AIza', 35),
    key('xoxb-', 10),
    key('sk-', 20),
    `${key('eyJ', 12)}.${key('eyJ', 10)}`,
];

test.each(PRIVATE)('finds what was removed again: %s', (text) => {
    write('notes.txt', `before ${text} after\n`);
    const added = commit();
    write('notes.txt', 'nothing\n');
    commit();
    expect(check(root, CONTACT)).toEqual([expect.stringMatching(`^${added} notes\\.txt: `)]);
    expect(check(root, CONTACT)[0]).toContain(text);
});

test('finds it in messages, authors, file names, binary files, merges and other branches', () => {
    const [path, , , mail] = PRIVATE as [string, string, string, string];
    const inMessage = commit(`change\n\nsee ${path}`);
    const byAuthor = commit('change', mail);
    write(`${mail}.txt`, '');
    const inName = commit();
    write('binary', Buffer.concat([Buffer.from([0, 1, 255]), Buffer.from(path), Buffer.from([0])]));
    const inBinary = commit();
    git(['checkout', '-q', '-b', 'other']);
    write('other.txt', path);
    const onBranch = commit();
    git(['checkout', '-q', 'main']);
    write('main.txt', '');
    commit();
    git(['merge', '-q', '--no-commit', 'other']);
    write('merged.txt', path);
    const inMerge = commit();
    const found = check(root, CONTACT);
    expect(found).toEqual(
        expect.arrayContaining([
            `${inMessage} message or author: local path ${path}`,
            `${byAuthor} message or author: e-mail address ${mail}`,
            `${inName} ${mail}.txt: e-mail address ${mail}.txt`,
            `${inBinary} binary: local path ${path}`,
            `${onBranch} other.txt: local path ${path}`,
            `${inMerge} merged.txt: local path ${path}`,
        ])
    );
});

test('allows only the known exceptions', () => {
    const inCore = ['/ho', 'me/web_user'].join('');
    write('core.js', `HOME:"${inCore}" ffmpeg-devel@ffmpeg.org noreply@github.com`);
    commit();
    expect(check(root, CONTACT)).toEqual([]);
    write('core.js', `${inCore}2 ${['someone', 'ffmpeg.org'].join('@')}`);
    commit();
    expect(check(root, CONTACT)).toHaveLength(2);
});

test('fails when a part of the history is missing', () => {
    commit();
    const copy = join(root, 'copy');
    git(['clone', '-q', '--depth', '1', `file://${root}`, copy]);
    expect(check(copy, CONTACT)).toEqual([expect.stringContaining('the Git history is incomplete')]);
});
