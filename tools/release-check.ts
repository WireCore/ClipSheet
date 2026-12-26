// Fails while something is missing that the published page needs, or while the Git history contains something private
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTACT } from '../src/core/contact.ts';
import { check as checkLicenses } from './check-licenses.ts';

// shortcut: text in UTF-16 is not seen, decode such files if the project ever has some
// None of these patterns matches its own source, so this file needs no exception
const PRIVATE: Record<string, RegExp> = {
    'local path': /\/home\/[\w.-]*|\/mnt\/c[\w./-]*/g,
    'link to a chat': /claude\.ai\/[\w./-]*/g,
    'e-mail address': /[\w.%+-]+@[a-z\d][a-z\d-]*(?:\.[a-z\d-]+)*\.[a-z]{2,}/gi,
    key: new RegExp(
        [
            '-----BEGIN [A-Z ]*PRIVATE KEY',
            '\\bgh[opsur]_\\w{36}',
            '\\bgithub_pat_\\w{22}',
            '\\bglpat-[\\w-]{20}',
            '\\bnpm_[a-zA-Z\\d]{36}',
            '\\bAKIA[A-Z\\d]{16}\\b',
            '\\bAIza[\\w-]{35}',
            '\\bxox[abeprs]-[\\w-]{10}',
            '\\bsk-[\\w-]{20}',
            '\\beyJ[\\w-]{10,}\\.eyJ[\\w-]{10}',
        ].join('|'),
        'g'
    ),
};
const ALLOWED = [
    // GitHub's own address and those it gives its users to hide the real one
    /^noreply@github\.com$/,
    /^[\w+-]+@users\.noreply\.github\.com$/,
    // In the messages of Dependabot
    /^support@github\.com$/,
    // The public contact of the published page, see src/core/contact.ts
    /^info@wirecore\.net$/,
    // Compiled into the FFmpeg core: the home folder that Emscripten imitates and the mailing list of FFmpeg
    /^\/home\/web_user$/,
    /^ffmpeg-devel@ffmpeg\.org$/,
];

const MESSAGE = 'message or author';

/** Everything private in all commits (messages, authors, file names, content) and tags of the repository in `root` */
function checkHistory(root: string): string[] {
    const git = (...args: string[]) =>
        execFileSync('git', ['-c', 'core.quotePath=false', '-c', 'log.showRoot=true', ...args], {
            cwd: root,
            encoding: 'utf8',
            maxBuffer: 2 ** 29,
        });
    if (git('rev-parse', '--is-shallow-repository').trim() !== 'false')
        return ['the Git history is incomplete, run git fetch --unshallow'];
    // Also what is inside of binary files and what only a merge added
    const complete = ['--all', '--text', '--diff-merges=separate', '--no-mailmap'];
    // Whatever the user has configured
    const plain = [
        '--no-renames',
        '--no-color',
        '--no-ext-diff',
        '--no-textconv',
        '--src-prefix=a/',
        '--dst-prefix=b/',
    ];
    const log = git('log', '-p', '--format=fuller', ...complete, ...plain);
    const hits = new Set<string>();
    const search = (line: string, place: string) => {
        for (const [what, pattern] of Object.entries(PRIVATE))
            for (const [found] of line.matchAll(pattern))
                if (!ALLOWED.some((one) => one.test(found))) hits.add(`${place}: ${what} ${found}`);
    };
    let commit = '';
    let file = '';
    for (const line of log.split('\n')) {
        const start = /^commit ([\da-f]{40,})/.exec(line);
        if (start) [commit, file] = [start[1]!.slice(0, 12), MESSAGE];
        file = /^diff --git a\/(.*) b\/\1$/.exec(line)?.[1] ?? file;
        // Removed and unchanged lines were added by an earlier commit
        if (file !== MESSAGE && /^[- ]/.test(line)) continue;
        search(line, `${commit} ${file}`);
    }
    // The log shows the commit of a tag, but not its own message and author
    for (const tag of git('tag', '--no-column').split('\n').filter(Boolean))
        search(
            git('for-each-ref', '--format=%(refname) %(taggername) %(taggeremail) %(contents)', `refs/tags/${tag}`),
            `tag ${tag}`
        );
    return [...hits];
}

/** Everything that speaks against publishing the project in the folder `root` */
export function check(root: string, contact = CONTACT): string[] {
    const read = (file: string) => readFileSync(join(root, file));
    const problems: string[] = [];
    if (!contact.name.trim() || !contact.contact.trim())
        problems.push('src/core/contact.ts: name and contact for the privacy page are missing');
    if (!/^\*\*Web address:\*\* <https:\/\/[^\s>]+>$/m.test(read('README.md').toString()))
        problems.push('README.md: the web address is missing, expected **Web address:** <https://...>');
    for (const file of ['src/ui/pages/LicensesPage.vue', 'THIRD_PARTY_NOTICES.md'])
        if (read(file).includes('/tree/main/tools/ffmpeg'))
            problems.push(`${file}: the link to the FFmpeg build recipe has to point to the tag of the release`);
    const core = 'src/engine/ffmpeg-core';
    const sum = createHash('sha256')
        .update(read(`${core}/ffmpeg-core.wasm`))
        .digest('hex');
    if (!read(`${core}/SHA256SUMS`).toString().split('\n').includes(`${sum}  ffmpeg-core.wasm`))
        problems.push(`${core}/ffmpeg-core.wasm: does not fit SHA256SUMS`);
    return [...problems, ...checkLicenses(root), ...checkHistory(root)];
}

if (process.argv[1] === import.meta.filename) {
    const problems = check('.');
    for (const problem of problems) console.error(problem);
    if (problems.length) process.exitCode = 1;
    else console.log('Release check: ok');
}
