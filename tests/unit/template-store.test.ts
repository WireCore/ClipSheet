import { beforeEach, expect, test, vi } from 'vitest';
import { DEFAULTS, type Settings } from '../../src/core/settings';

/** What is in the storage, the pictures that are being read, and a write that waits */
let stored: Map<string, unknown>;
let imports: { resolve: () => void; reject: (error: unknown) => void }[];
let hold: Promise<void> | undefined;
vi.mock('../../src/store/kv', () => ({
    kvGet: async (key: string) => stored.get(key),
    kvSet: async (key: string, value: unknown) => {
        if (key.startsWith('template:')) await hold;
        if (value === undefined) stored.delete(key);
        else stored.set(key, value);
    },
    kvAll: async (prefix: string) =>
        [...stored].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => [key.slice(prefix.length), value]),
    localGet: () => null,
    localSet: () => {},
}));
vi.mock('../../src/files/image', async (original) => ({
    ...(await original<object>()),
    importImage: (blob: Blob) =>
        new Promise((resolve, reject) => imports.push({ resolve: () => resolve(blob), reject })),
}));
const download = vi.fn<(name: string, blob: Blob) => void>();
vi.mock('../../src/files/output', () => ({ download: (name: string, blob: Blob) => download(name, blob) }));

let templates: ReturnType<(typeof import('../../src/store/templates'))['useTemplates']>;
let pictures: ReturnType<(typeof import('../../src/store/pictures'))['usePictures']>;
let store: ReturnType<(typeof import('../../src/store/settings'))['useSettings']>;
const LOGO = new Blob(['logo A']);
beforeEach(async () => {
    vi.resetModules();
    vi.stubGlobal('createImageBitmap', async () => ({ close() {} }));
    imports = [];
    hold = undefined;
    download.mockReset();
    const entry = (name: string, settings: Partial<Settings>, logo: Blob | null = null) => ({
        name,
        settings: { ...DEFAULTS, ...settings },
        image: null,
        logo,
    });
    stored = new Map([
        ['template:a', entry('A', { cols: 2, logo: true }, LOGO)],
        ['template:b', entry('B', { cols: 5 })],
        ['template:none', entry('None', { logo: true })],
    ]);
    templates = (await import('../../src/store/templates')).useTemplates();
    pictures = (await import('../../src/store/pictures')).usePictures();
    store = (await import('../../src/store/settings')).useSettings();
    await templates.load();
});
const tick = () => new Promise((resolve) => setTimeout(resolve));
const named = (name: string) => templates.own.value.find((one) => one.name === name)!;
async function chooseA() {
    templates.choose('a');
    await tick();
    imports.at(-1)!.resolve();
    await tick();
}
const exported = async () => JSON.parse(await download.mock.lastCall![1].text());

test('a template saved while its logo is still being read gets it, and nothing else is chosen meanwhile', async () => {
    templates.choose('a');
    const saving = templates.save('X');
    await tick();
    templates.choose('b');
    await tick();
    imports[0]!.resolve();
    await saving;
    expect(named('X')).toMatchObject({ settings: { cols: 2, logo: true }, logo: LOGO });
    expect(stored.get(`template:${named('X').id}`)).toMatchObject({ settings: { cols: 2, logo: true }, logo: LOGO });
    expect(store.settings.cols).toBe(2);
    expect(store.presetId.value).toBe(named('X').id);
    templates.choose('b');
    expect(store.settings.cols).toBe(5);
});

test('a change while the template is being written is not part of it', async () => {
    for (const change of [() => store.change({ gap: 1 }), () => pictures.remove('logo')]) {
        await chooseA();
        let write!: () => void;
        hold = new Promise((resolve) => (write = resolve));
        const saving = templates.save('X');
        await tick();
        change();
        write();
        const name = await saving;
        expect(named(name)).toMatchObject({ settings: { gap: 6, logo: true }, logo: LOGO });
        expect(store.presetId.value).toBeNull();
    }
});

test('a template gets what was set at the click, also when its logo is still being read', async () => {
    templates.choose('a');
    const saving = templates.save('X');
    const exporting = templates.exportCurrent();
    store.change({ gap: 1 });
    await tick();
    imports[0]!.resolve();
    const name = await saving;
    await exporting;
    expect(named(name)).toMatchObject({ settings: { gap: 6, logo: true }, logo: LOGO });
    expect(store.presetId.value).toBeNull();
});

test('a template without a picture leaves the one of the user alone', async () => {
    await chooseA();
    expect(stored.get('logo')).toBe(LOGO);
    templates.choose('none');
    await tick();
    expect(store.settings.logo).toBe(false);
    expect(pictures.pictures.logo?.blob).toBe(LOGO);
    expect(stored.get('logo')).toBe(LOGO);

    pictures.remove('logo');
    store.change({ logo: true });
    await templates.save('Empty');
    expect(named('Empty').settings.logo).toBe(false);
    expect(store.presetId.value).toBe(named('Empty').id);
});

test('a template saved while its logo turns out to be unreadable has none', async () => {
    templates.choose('a');
    const saving = templates.save('X');
    await tick();
    imports[0]!.reject(new Error());
    await saving;
    expect(stored.get(`template:${named('X').id}`)).toMatchObject({ settings: { logo: false }, logo: null });
});

test('exports the chosen template as it is stored, whatever is shown', async () => {
    await chooseA();
    // Like after a reload, when another tab has stored its logo
    pictures.use('logo', new Blob(['other']));
    await tick();
    imports.at(-1)!.resolve();
    await tick();
    expect(await templates.exportCurrent()).toBe('A');
    expect(await exported()).toMatchObject({ name: 'A', settings: { logo: true }, logo: btoa('logo A') });
});

test('a picture that cannot be read is reported and never missing in an export', async () => {
    templates.choose('a');
    await tick();
    imports[0]!.reject(new Error());
    await tick();
    expect(pictures.lost.logo).toBe(true);
    store.change({ gap: 1 });
    await templates.exportCurrent();
    expect(await exported()).toMatchObject({ settings: { gap: 1, logo: false }, logo: null });
});
