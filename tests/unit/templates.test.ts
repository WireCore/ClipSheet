import { beforeEach, expect, test, vi } from 'vitest';
import { DEFAULTS } from '../../src/core/settings';
import {
    cleanName,
    exportTemplate,
    freeTitle,
    importTemplate,
    parseTemplate,
    type Template,
} from '../../src/core/templates';
import { ImageError } from '../../src/files/image';

const imported = vi.hoisted(() => vi.fn());
vi.mock('../../src/files/image', async (original) => ({ ...(await original<object>()), importImage: imported }));
beforeEach(() => void imported.mockReset().mockImplementation(async (blob: Blob) => blob));

// More than one part of the conversion to base64, and every byte
const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => i % 256);
const template = (rest: Partial<Template> = {}): Template => ({
    id: 'old',
    name: 'Filmclub',
    settings: { ...structuredClone(DEFAULTS), cols: 3, logo: true, textValue: 'Zoë 影片' },
    image: null,
    logo: new Blob([bytes], { type: 'image/png' }),
    ...rest,
});
const file = (content: unknown) => new Blob([typeof content === 'string' ? content : JSON.stringify(content)]);
const good = { app: 'clipsheet', version: 1, name: 'A', settings: {}, image: null, logo: null };

test('export and import give the same template with its logo and a new id', async () => {
    const json = await exportTemplate(template());
    expect(JSON.parse(json)).toMatchObject({ app: 'clipsheet', version: 1, name: 'Filmclub', image: null });
    expect(json).not.toContain('"old"');
    const back = await importTemplate(file(json));
    expect(back).toMatchObject({ name: 'Filmclub', settings: template().settings, image: null });
    expect(new Uint8Array(await back.logo!.arrayBuffer())).toEqual(bytes);
    expect(back.logo!.type).toBe('image/png');
    expect(imported).toHaveBeenCalledTimes(1);
    expect(back.id).not.toBe('old');
    expect((await importTemplate(file(json))).id).not.toBe(back.id);
});

test('refuses foreign files and other versions', async () => {
    for (const content of [
        '',
        'no json',
        '5',
        'null',
        '[]',
        '{}',
        { version: 1 },
        { ...good, app: 'other' },
        { ...good, settings: 'x' },
        { ...good, settings: null },
        { ...good, name: 7 },
        { ...good, name: ' \u0000\u202e ' },
    ])
        await expect(importTemplate(file(content)), JSON.stringify(content)).rejects.toMatchObject({ code: 'foreign' });
    for (const version of [2, 0, '1', undefined])
        await expect(importTemplate(file({ ...good, version }))).rejects.toMatchObject({ code: 'version' });
});

test('refuses files over 100 MB without reading them, and never writes one', async () => {
    const read = vi.fn();
    // Only says that it is so large
    const huge = (size: number) =>
        Object.defineProperties(new Blob(), {
            size: { value: size },
            text: { value: read },
            arrayBuffer: { value: read },
        });
    await expect(importTemplate(huge(100 * 1024 * 1024 + 1))).rejects.toMatchObject({ code: 'tooLarge' });
    // In base64, 3 bytes take 4
    await expect(exportTemplate(template({ logo: huge(75 * 1024 * 1024) }))).rejects.toMatchObject({ code: 'export' });
    expect(read).not.toHaveBeenCalled();
});

test('a large photo is no problem', async () => {
    const logo = new Blob([new Uint8Array(16 * 1024 * 1024)]);
    const back = await importTemplate(file(await exportTemplate(template({ logo }))));
    expect(back.logo!.size).toBe(logo.size);
});

test('refuses damaged pictures', async () => {
    for (const logo of ['%%%', 5, {}])
        await expect(importTemplate(file({ ...good, logo }))).rejects.toMatchObject({ code: 'picture' });
    imported.mockRejectedValue(new ImageError('unreadable'));
    await expect(importTemplate(file({ ...good, image: btoa('no picture') }))).rejects.toMatchObject({
        code: 'picture',
    });
});

test('imported and stored values are checked', async () => {
    const settings = { cols: 99, rows: 'x', background: 'url(x)', evil: 1 };
    const { settings: parsed } = await importTemplate(file({ ...good, settings }));
    expect(parsed).toEqual({ ...DEFAULTS, cols: 6 });

    expect(parseTemplate('id', { name: 'A\nB', settings, image: 'x', logo: new Blob() })).toEqual({
        id: 'id',
        name: 'A B',
        settings: { ...DEFAULTS, cols: 6 },
        image: null,
        logo: expect.any(Blob),
    });
    // Without a picture there is nothing to show
    expect(parseTemplate('id', { name: 'A', settings: { logo: true, image: true } })!.settings).toEqual(DEFAULTS);
    expect((await importTemplate(file({ ...good, settings: { logo: true } }))).settings).toEqual(DEFAULTS);
    for (const raw of [undefined, null, 5, [], {}, { name: '' }]) expect(parseTemplate('id', raw)).toBeNull();
});

test('an imported template never overwrites files, one from the storage may', async () => {
    const settings = { ...DEFAULTS, existing: 'overwrite' as const };
    const json = await exportTemplate(template({ settings }));
    expect((await importTemplate(file(json))).settings.existing).toBe('number');
    expect(parseTemplate('id', { name: 'A', settings })!.settings.existing).toBe('overwrite');
});

test('names are cleaned, limited and never taken twice', () => {
    expect(cleanName('  Film\u0000\u0007 \n club\u202e ')).toBe('Film club');
    expect(cleanName('👩\u200d👩\u200d👧 影片')).toBe('👩\u200d👩\u200d👧 影片');
    expect(cleanName(undefined)).toBe('');
    const long = cleanName('影'.repeat(500));
    expect(long.length).toBeLessThan(80);
    expect(freeTitle('A', [])).toBe('A');
    expect(freeTitle('a', ['A', 'A (2)'])).toBe('a (3)');
    const numbered = freeTitle(long, [long]);
    expect(numbered).toMatch(/影 \(2\)$/);
    // Still the same after it was stored and read again
    expect(cleanName(numbered)).toBe(numbered);
});
