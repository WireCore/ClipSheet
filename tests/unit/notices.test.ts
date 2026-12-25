import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseNotices } from '../../src/core/notices';

test('splits the notices into their parts', () => {
    const markdown = [
        '# Title',
        'Introduction',
        '## Part of the app',
        '### One',
        'Source: <https://example.org>',
        'MIT: `a`, `@b/c`',
        '```text\nFirst\n\nlast\n```',
        '## Not part of the app',
        'ISC: `d`',
    ].join('\n\n');
    expect(parseNotices(`${markdown}\n`)).toEqual([
        { title: 'One', note: 'Source: https://example.org\n\nMIT: a, @b/c', text: 'First\n\nlast' },
        { title: 'Not part of the app', note: 'ISC: d', text: '' },
    ]);
});

test('finds every text of the real file', () => {
    const parts = parseNotices(readFileSync('THIRD_PARTY_NOTICES.md', 'utf8'));
    expect(parts.filter(({ text }) => !text).map(({ title }) => title)).toEqual(['Not part of the app']);
    expect(parts.find(({ title }) => title.startsWith('FFmpeg'))!.text).toMatch(
        /LESSER GENERAL PUBLIC[^]*END OF TERMS/
    );
    for (const { title, note, text } of parts) expect(note + text, title).not.toContain('```');
});
