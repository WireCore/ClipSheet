import { afterEach, beforeEach, expect, test, vi } from 'vitest';

/** The imports that are running, to be finished in any order */
let imports: { resolve: (blob: Blob) => void; reject: (error: unknown) => void }[];
const picked = vi.fn<() => Promise<File | undefined>>();
vi.mock('../../src/files/intake', () => ({ pickImage: () => picked() }));
vi.mock('../../src/files/image', async (original) => ({
    ...(await original<object>()),
    importImage: () => new Promise((resolve, reject) => imports.push({ resolve, reject })),
}));

let store: ReturnType<(typeof import('../../src/store/pictures'))['usePictures']>;
let ImageError: (typeof import('../../src/files/image'))['ImageError'];
const close = vi.fn();
beforeEach(async () => {
    vi.resetModules();
    imports = [];
    close.mockClear();
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => ({ size: blob.size, close: () => close(blob.size) }));
    store = (await import('../../src/store/pictures')).usePictures();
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
