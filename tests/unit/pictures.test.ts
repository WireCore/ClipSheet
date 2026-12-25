import { afterEach, beforeEach, expect, test, vi } from 'vitest';

/** The imports that are running, to be finished in any order */
let imports: { resolve: (blob: Blob) => void; reject: (error: unknown) => void }[];
const picked = vi.fn<() => Promise<File | undefined>>();
const kv = { get: vi.fn(), set: vi.fn() };
vi.mock('../../src/store/kv', () => ({
    kvGet: (key: string) => kv.get(key),
    kvSet: (key: string, value: unknown) => kv.set(key, value),
}));
vi.mock('../../src/files/intake', () => ({ pickImage: () => picked() }));
vi.mock('../../src/files/image', async (original) => ({
    ...(await original<object>()),
    importImage: () => new Promise((resolve, reject) => imports.push({ resolve, reject })),
}));

let store: ReturnType<(typeof import('../../src/store/pictures'))['usePictures']>;
let settings: ReturnType<(typeof import('../../src/store/settings'))['useSettings']>['settings'];
let ImageError: (typeof import('../../src/files/image'))['ImageError'];
const close = vi.fn();
beforeEach(async () => {
    vi.resetModules();
    imports = [];
    close.mockClear();
    kv.get.mockReset().mockResolvedValue(undefined);
    kv.set.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => ({ size: blob.size, close: () => close(blob.size) }));
    store = (await import('../../src/store/pictures')).usePictures();
    ({ settings } = (await import('../../src/store/settings')).useSettings());
    ({ ImageError } = await import('../../src/files/image'));
});
afterEach(() => vi.unstubAllGlobals());

const tick = () => new Promise((resolve) => setTimeout(resolve));
async function choose(name: string) {
    picked.mockResolvedValueOnce(new File([], name));
    void store.choose('logo');
    await tick();
}
const blob = (size: number) => new Blob(['x'.repeat(size)]);

test('closes a picture only when it is replaced or removed', async () => {
    await choose('a.png');
    expect(store.reading.logo).toBe(true);
    imports[0]!.resolve(blob(1));
    await tick();
    expect(store.pictures.logo).toMatchObject({ name: 'a.png', bitmap: { size: 1 } });
    expect(store.pictures.image).toBeNull();
    await choose('b.png');
    expect(close).not.toHaveBeenCalled();
    imports[1]!.resolve(blob(2));
    await tick();
    expect(store.pictures.logo?.name).toBe('b.png');
    expect(close.mock.calls).toEqual([[1]]);
    store.remove('logo');
    expect(store.pictures.logo).toBeNull();
    expect(close.mock.calls).toEqual([[1], [2]]);
});

test('a slow import does not replace a newer choice', async () => {
    await choose('slow.png');
    await choose('new.png');
    imports[1]!.resolve(blob(2));
    await tick();
    imports[0]!.resolve(blob(1));
    await tick();
    expect(store.pictures.logo?.name).toBe('new.png');
    expect(close.mock.calls).toEqual([[1]]);

    await choose('broken.png');
    await choose('last.png');
    imports[2]!.reject(new ImageError('unreadable'));
    await tick();
    expect(store.errors.logo).toBeNull();
    expect(store.reading.logo).toBe(true);
    store.remove('logo');
    expect(store.reading.logo).toBe(false);
    imports[3]!.resolve(blob(4));
    await tick();
    expect(store.pictures.logo).toBeNull();
});

test('an error leaves the old picture, and cancelling changes nothing', async () => {
    await choose('a.png');
    imports[0]!.resolve(blob(1));
    await tick();
    await choose('b.png');
    imports[1]!.reject(new ImageError('tooLarge'));
    await tick();
    expect(store.errors.logo).toBe('tooLarge');
    picked.mockResolvedValueOnce(undefined);
    await store.choose('logo');
    expect(store.errors.logo).toBe('tooLarge');
    expect(store.pictures.logo?.name).toBe('a.png');
    expect(close).not.toHaveBeenCalled();
    await choose('c.png');
    expect(store.errors.logo).toBeNull();
});

test('keeps a picture without its name and brings it back', async () => {
    await choose('Secret.png');
    expect(kv.set).not.toHaveBeenCalled();
    imports[0]!.resolve(blob(1));
    await tick();
    expect(kv.set.mock.calls).toEqual([['logo', expect.any(Blob)]]);
    expect(kv.set.mock.calls[0]![1]).not.toBeInstanceOf(File);
    store.remove('logo');
    expect(kv.set).toHaveBeenLastCalledWith('logo', undefined);

    kv.get.mockImplementation(async (key) => (key === 'logo' ? blob(3) : undefined));
    store.restore();
    await tick();
    expect(store.reading).toEqual({ image: false, logo: true });
    imports[1]!.resolve(blob(3));
    await tick();
    expect(store.pictures.logo).toMatchObject({ name: null, bitmap: { size: 3 } });
    expect(store.pictures.image).toBeNull();
    expect(kv.set).toHaveBeenCalledTimes(2);
});

test('a stored picture never replaces a newer choice', async () => {
    let answer!: (value: Blob) => void;
    kv.get.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    store.restore();
    await choose('new.png');
    imports[0]!.resolve(blob(2));
    await tick();
    answer(blob(1));
    await tick();
    imports[1]?.resolve(blob(1));
    await tick();
    expect(store.pictures.logo?.name).toBe('new.png');
    expect(store.reading.logo).toBe(false);
});

test('storage that fails is reported as a lost picture, and an older picture does not come back', async () => {
    kv.get.mockRejectedValue(new Error('none'));
    store.restore();
    await tick();
    expect(store.reading).toEqual({ image: false, logo: false });
    expect(store.errors).toEqual({ image: null, logo: null });
    expect(store.lost).toEqual({ image: true, logo: true });
    kv.set.mockRejectedValueOnce(new Error('full'));
    await choose('a.png');
    imports[0]!.resolve(blob(1));
    await tick();
    expect(store.pictures.logo?.name).toBe('a.png');
    expect(kv.set).toHaveBeenLastCalledWith('logo', undefined);
});

test('a picture of a template replaces the one before, even when it cannot be read', async () => {
    await choose('a.png');
    imports[0]!.resolve(blob(1));
    await tick();
    store.use('logo', blob(2));
    expect(store.pictures.logo).toBeNull();
    let done = false;
    settings.logo = true;
    void store.taken().then(({ logo }) => (done = logo === undefined));
    await tick();
    expect(done).toBe(false);
    imports[1]!.reject(new ImageError('unreadable'));
    await tick();
    expect(done).toBe(true);
    expect(store.pictures.logo).toBeNull();
    // Not as an error of a file that the user has just chosen
    expect(store.errors.logo).toBeNull();
    expect(store.lost).toEqual({ image: false, logo: true });
    store.remove('logo');
    expect(store.lost.logo).toBe(false);
});

test('another picture means settings of the user', async () => {
    const { useSettings } = await import('../../src/store/settings');
    const { settings, presetId } = useSettings();
    settings.logo = true;
    for (const step of [() => imports[0]!.resolve(blob(1)), () => store.remove('logo')]) {
        if (!imports.length) await choose('a.png');
        presetId.value = 'mine';
        step();
        await tick();
        expect(presetId.value).toBeNull();
    }
});

test('gives the pictures of now, whatever is chosen while they are being read', async () => {
    settings.logo = true;
    const sizes = async (taken: ReturnType<typeof store.taken>) => {
        const { image, logo } = await taken;
        return [image?.size, logo?.size];
    };
    const none = store.taken();
    store.use('logo', blob(1));
    const first = store.taken();
    store.use('logo', blob(2));
    const second = store.taken();
    store.remove('logo');
    const removed = store.taken();
    await tick();
    imports[1]!.resolve(blob(2));
    imports[0]!.resolve(blob(1));
    expect(await Promise.all([none, first, second, removed].map(sizes))).toEqual([
        [undefined, undefined],
        [undefined, 1],
        [undefined, 2],
        [undefined, undefined],
    ]);

    // One that cannot be read leaves the one that is shown
    await choose('a.png');
    imports[2]!.resolve(blob(3));
    await tick();
    await choose('outdated.png');
    await choose('broken.png');
    const kept = store.taken();
    imports[3]!.resolve(blob(4));
    imports[4]!.reject(new ImageError('unreadable'));
    expect(await sizes(kept)).toEqual([undefined, 3]);
    settings.logo = false;
    expect(await sizes(store.taken())).toEqual([undefined, undefined]);
});
