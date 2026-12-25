import { expect, test } from 'vitest';
import { fill, freeName, outputName, readVars, safeName, showVars } from '../../src/core/filename';
import { DEFAULTS } from '../../src/core/settings';

const p = { name: 'Tag1', grid: '4x5', date: '2026-12-25', duration: '00:47:12' };
const named = (pattern: string, name = 'Tag1') => outputName({ ...DEFAULTS, pattern }, { ...p, name }, 'mkv');
const size = (text: string) => new TextEncoder().encode(text).length;

test('fills placeholders once', () => {
    expect(fill('{name} {grid} {date} {duration} {other}', p)).toBe('Tag1 4x5 2026-12-25 00:47:12 {other}');
    expect(fill('{name}', { ...p, name: '{grid} $&' })).toBe('{grid} $&');
});

test('builds the name of the file', () => {
    expect(outputName(DEFAULTS, p, 'mkv')).toBe('Tag1_4x5.jpg');
    expect(outputName({ ...DEFAULTS, format: 'png' }, p, 'mkv')).toBe('Tag1_4x5.png');
    expect(outputName({ ...DEFAULTS, extMode: 'video' }, p, 'mkv')).toBe('Tag1_4x5.mkv.jpg');
    expect(outputName({ ...DEFAULTS, extMode: 'video' }, p, '')).toBe('Tag1_4x5.jpg');
    expect(outputName({ ...DEFAULTS, extMode: 'own' }, p, 'mkv')).toBe('Tag1_4x5.preview.jpg');
    expect(outputName({ ...DEFAULTS, extMode: 'own', extOwn: '.a/b. ' }, p, 'mkv')).toBe('Tag1_4x5.a_b.jpg');
    expect(outputName({ ...DEFAULTS, extMode: 'own', extOwn: ' ' }, p, 'mkv')).toBe('Tag1_4x5.jpg');
    expect(named('a/b:c*{duration}')).toBe('a_b_c_00-47-12.jpg');
    expect(named('')).toBe('1.jpg');
    expect(named(' .. ')).toBe('1.jpg');
});

test('avoids what a system does not allow', () => {
    expect(named('CON')).toBe('_CON.jpg');
    expect(named('com1.x')).toBe('_com1.x.jpg');
    expect(named('nul .x')).toBe('_nul .x.jpg');
    expect(named('Console')).toBe('Console.jpg');
    expect(outputName({ ...DEFAULTS, pattern: 'aux', extMode: 'video' }, p, 'mkv')).toBe('_aux.mkv.jpg');
    expect(named('{name}', ' ..a"<>|?\\\u0000\n\u007fb. . ')).toBe('a_________b.jpg');
    // Bidi controls could make an extension look like another one
    expect(named('{name}', 'x\u202egpj\u2066\u200f')).toBe('xgpj.jpg');
    expect(named('{name}', 'a\ud800b')).toBe('a_b.jpg');
    // Joiners belong to the text
    expect(named('{name}', 'می\u200cخواهم 👩\u200d👧')).toBe('می\u200cخواهم 👩\u200d👧.jpg');
    expect(safeName('..')).toBe('');
});

test('long names are cut between characters and leave room for suffixes', () => {
    for (const char of ['a', 'ä', 'e\u0301', '👩\u200d👧', '漢']) {
        const name = named('{name}', char.repeat(300));
        const stem = name.slice(0, -'.jpg'.length);
        expect(size(name)).toBeGreaterThan(200);
        // Chromium writes to <name>.crswap first
        expect(size(name) + size('_1000_48.crswap')).toBeLessThanOrEqual(255);
        expect(stem).toBe(char.repeat(stem.length / char.length));
    }
    expect(named('{name}', `${'a'.repeat(225)} . b`)).toBe(`${'a'.repeat(225)}.jpg`);
    const own = { ...DEFAULTS, extMode: 'own' as const, extOwn: 'é'.repeat(500) };
    expect(size(outputName(own, p, 'mkv'))).toBeLessThanOrEqual(230);
    expect(outputName(own, p, 'mkv')).toMatch(/^Tag1_4x5\.é+\.jpg$/);
});

test('finds a free name', () => {
    expect(freeName('a.jpg', () => false)).toBe('a.jpg');
    expect(freeName('a.jpg', (n) => ['a.jpg', 'a_2.jpg'].includes(n))).toBe('a_3.jpg');
    expect(freeName('a.mkv.jpg', (n) => n === 'a.mkv.jpg')).toBe('a.mkv_2.jpg');
});

test('placeholders are shown in the chosen language and kept in the neutral form', () => {
    const labels = { name: 'Videoname', grid: 'Raster', date: 'Datum', duration: 'Dauer' };
    expect(showVars('{name}_{grid} {x}', labels)).toBe('{Videoname}_{Raster} {x}');
    expect(readVars('{Videoname}_{raster} {x} {name} {Video', labels)).toBe('{name}_{grid} {x} {name} {Video');
});
