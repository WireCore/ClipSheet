import { messages as wirelayer } from '@wirecore/wirelayer-recipes';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AVAILABLE, detectLang, lang, LANGS, setLang, t } from '../../src/i18n';
import { ru } from '../../src/i18n/wirelayer-ru';
import { zhCN } from '../../src/i18n/wirelayer-zh-CN';
import type { ReadErrorCode } from '../../src/engine/types';
import { DEFAULTS, type Settings } from '../../src/core/settings';
import type { TemplateErrorCode } from '../../src/core/templates';
import type { ImageErrorCode } from '../../src/files/image';
import { describe as describeTemplate } from '../../src/ui/describe';

type Message = string | Partial<Record<Intl.LDMLPluralRule, string>>;
const files = import.meta.glob<Record<string, Message>>('../../src/i18n/*.json', { eager: true, import: 'default' });
const de = files['../../src/i18n/de.json']!;
const forms = (message: Message) => (typeof message === 'string' ? [message] : Object.values(message));
const placeholders = (message: Message) =>
    [
        ...new Set(
            forms(message)
                .join(' ')
                .match(/\{\w+\}/g)
        ),
    ].sort();

const root = { lang: '', dir: '' };
beforeEach(() => vi.stubGlobal('document', { documentElement: root }));
afterEach(async () => {
    await setLang('en');
    vi.unstubAllGlobals();
});

test('detects the language of the browser', () => {
    expect(detectLang(['pt-PT'])).toBe('pt-BR');
    expect(detectLang(['zh-TW'])).toBe('zh-CN');
    expect(detectLang(['nl', 'fr-CH'])).toBe('fr');
    expect(detectLang(['nl'])).toBe('en');
    expect(detectLang([])).toBe('en');
});

test('lists eleven languages and knows which have texts', () => {
    expect(LANGS.map((l) => l.code).join(' ')).toBe('de en ru fr es it ar pt-BR tr pl zh-CN');
    expect(LANGS.filter((l) => l.dir === 'rtl').map((l) => l.code)).toEqual(['ar']);
    expect([...AVAILABLE].sort()).toEqual(['de', 'en']);
});

test('chooses the plural form and follows the language', async () => {
    expect(t('frames', { count: 1 })).toBe('1 frame');
    await setLang('de');
    expect(t('frames', { count: 1 })).toBe('1 Bild');
    expect(t('frames', { count: 20 })).toBe('20 Bilder');
    expect(t('app.lock')).toBe('Videos bleiben auf diesem PC');
    expect(root).toEqual({ lang: 'de', dir: 'ltr' });
});

test('fills placeholders and gives back an unknown key', () => {
    expect(t('list.select', { name: 'a {count}.mp4' })).toBe('Select: a {count}.mp4');
    expect(t('no.such.key')).toBe('no.such.key');
});

test('describes a template in the chosen language', async () => {
    const of = (settings: Partial<Settings>, logo: Blob | null = null) =>
        describeTemplate({ id: '', name: '', settings: { ...DEFAULTS, ...settings }, image: null, logo });
    expect(of({})).toBe('Timestamps, header, JPG');
    await setLang('de');
    expect(of({ logo: true, radius: 8 }, new Blob())).toBe('Eigenes Logo, runde Ecken, JPG');
    // There is no picture to be seen
    expect(of({ logo: true, image: true, format: 'png' })).toBe('Zeitstempel, Kopfzeile, PNG');
    expect(of({ stamp: false })).toBe('Ohne Zeitstempel, Kopfzeile, JPG');
    expect(of({ header: false })).toBe('Zeitstempel, ohne Kopfzeile, JPG');
    expect(of({ stamp: false, header: false })).toBe('Ohne Beschriftung, JPG');
    expect(of({ border: true, text: true })).toBe('Rahmen, Textfeld, JPG');
});

test('a language without a file falls back to English', async () => {
    await setLang('de');
    await setLang('ar');
    expect(lang.value).toBe('en');
    expect(root).toEqual({ lang: 'en', dir: 'ltr' });
    expect(t('app.lock')).toBe('Videos stay on this PC');
});

test('the last call of setLang wins', async () => {
    const slow = setLang('de');
    await setLang('en');
    await slow;
    expect(lang.value).toBe('en');
});

test('a key missing in a language is taken from English', async () => {
    vi.resetModules();
    vi.doMock('../../src/i18n/de.json', () => ({ default: {} }));
    const fresh = await import('../../src/i18n');
    await fresh.setLang('de');
    expect(fresh.lang.value).toBe('de');
    expect(fresh.t('frames', { count: 1 })).toBe('1 frame');
    vi.doUnmock('../../src/i18n/de.json');
});

test.each(Object.entries(files))('%s matches de.json', (path, texts) => {
    const code = path.slice(path.lastIndexOf('/') + 1, -'.json'.length);
    const categories = new Intl.PluralRules(code).resolvedOptions().pluralCategories;
    expect(Object.keys(texts).sort()).toEqual(Object.keys(de).sort());
    for (const [key, message] of Object.entries(texts)) {
        expect(typeof message, key).toBe(typeof de[key]);
        expect(placeholders(message), key).toEqual(placeholders(de[key]!));
        if (typeof message !== 'string') expect(Object.keys(message), key).toEqual(expect.arrayContaining(categories));
        for (const form of forms(message)) expect(form, key).not.toMatch(/^\s*$|Kontaktb|Bogen/);
    }
});

test('every read error has its texts', () => {
    const codes: Record<ReadErrorCode, true> = {
        damaged: true,
        unsupported: true,
        gone: true,
        crashed: true,
        timeout: true,
        module: true,
    };
    for (const code of Object.keys(codes))
        for (const part of ['title', 'text', 'short', 'skipped'])
            expect(de, `${code}.${part}`).toHaveProperty([`error.${code}.${part}`]);
});

test('every error while saving has its texts', () => {
    for (const code of ['denied', 'full', 'gone', 'image', 'write'])
        for (const part of ['title', 'text']) expect(de).toHaveProperty([`save.error.${code}.${part}`]);
    // These pause a run
    for (const code of ['denied', 'full', 'gone']) expect(de).toHaveProperty([`batch.stopped.${code}`]);
});

test('every error of a picture has its texts', () => {
    const codes: Record<ImageErrorCode, true> = { unreadable: true, tooLarge: true };
    for (const code of Object.keys(codes))
        for (const part of ['title', 'text']) expect(de).toHaveProperty([`image.error.${code}.${part}`]);
    for (const key of ['image', 'logo'])
        for (const part of ['title', 'text']) expect(de).toHaveProperty([`image.lost.${key}.${part}`]);
});

test('every error of a template has its texts', () => {
    const codes: Record<TemplateErrorCode | 'store' | 'remove', true> = {
        foreign: true,
        version: true,
        picture: true,
        tooLarge: true,
        export: true,
        store: true,
        remove: true,
    };
    for (const code of Object.keys(codes))
        for (const part of ['title', 'text']) expect(de).toHaveProperty([`template.error.${code}.${part}`]);
});

test.each([ru, zhCN])('WireLayer texts are complete', (texts) => {
    const shape = (value: unknown): unknown =>
        value && typeof value === 'object'
            ? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, shape(inner)]))
            : typeof value;
    expect(shape(texts)).toEqual(shape(wirelayer.en));
    expect(texts.common.close).not.toBe(wirelayer.en.common.close);
});
