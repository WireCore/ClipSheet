// Fails if a production dependency has a license that is not allowed, or is missing in THIRD_PARTY_NOTICES.md
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ALLOWED = ['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', '0BSD', 'OFL-1.1', 'MPL-2.0'];
const NOTICES = 'THIRD_PARTY_NOTICES.md';

/** Of an SPDX expression: OR needs one allowed side, AND both. Whatever is not understood is not allowed. */
export function isAllowed(expression: string): boolean {
    const tokens = expression.match(/[()]|[^\s()]+/g) ?? [];
    let at = 0;
    const one = (): boolean => {
        const token = tokens[at++];
        if (token !== '(') return ALLOWED.includes(token ?? '');
        const inner = or();
        return tokens[at++] === ')' && inner;
    };
    const and = (): boolean => {
        let allowed = one();
        for (; tokens[at] === 'AND'; allowed = one() && allowed) at++;
        return allowed;
    };
    const or = (): boolean => {
        let allowed = and();
        for (; tokens[at] === 'OR'; allowed = and() || allowed) at++;
        return allowed;
    };
    const allowed = or();
    return at === tokens.length && allowed;
}

interface LockEntry {
    version: string;
    license?: string;
    dev?: boolean;
    optional?: boolean;
}

const words = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Everything that is wrong with the project in the folder `root` */
export function check(root: string): string[] {
    const read = (...path: string[]) => readFileSync(join(root, ...path), 'utf8');
    const notices = read(NOTICES);
    // Lines such as "MIT: `vue`, `@vue/shared`"
    const listed = new Map<string, string>();
    for (const [, license, names] of notices.matchAll(/^([^`\n]+): (`[^`\n]+`(?:, `[^`\n]+`)*)$/gm))
        for (const name of names!.split(', ')) listed.set(name.slice(1, -1), license!);
    // Only what users get needs its text
    const [shipped, tools = ''] = notices.split('\n## Not part of the app\n');
    const texts = words(shipped!);

    const problemOf = (path: string, name: string, entry: LockEntry): string | null => {
        const folder = join(root, path);
        const installed = existsSync(join(folder, 'package.json')) ? JSON.parse(read(path, 'package.json')) : null;
        // Those for other systems are not installed
        if (installed ? installed.version !== entry.version : !entry.optional)
            return 'not installed as in package-lock.json, run npm ci';
        const { license } = installed ?? entry;
        if (typeof license !== 'string') return 'no license field';
        if (!isAllowed(license)) return `${license} is not allowed`;
        const noted = listed.get(name);
        if (!noted) return `missing in ${NOTICES}`;
        if (noted !== license) return `${NOTICES} says ${noted} instead of ${license}`;
        if (!installed || tools.includes(`\`${name}\``)) return null;
        const file = readdirSync(folder).find((one) => /^licen[cs]e/i.test(one));
        if (!file) return 'has no license file';
        return texts.includes(words(read(path, file))) ? null : `its license text is missing in ${NOTICES}`;
    };

    const { packages } = JSON.parse(read('package-lock.json')) as { packages: Record<string, LockEntry> };
    return Object.entries(packages).flatMap(([path, entry]) => {
        if (!path || entry.dev) return [];
        const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
        const problem = problemOf(path, name, entry);
        return problem ? `${name}: ${problem}` : [];
    });
}

if (process.argv[1] === import.meta.filename) {
    const problems = check('.');
    for (const problem of problems) console.error(problem);
    if (problems.length) process.exitCode = 1;
    else console.log('Licenses: ok');
}
