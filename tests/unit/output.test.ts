import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { DEFAULTS, type Settings } from '../../src/core/settings';
import { LockedFile, Output } from '../../src/files/output';
import { Folder } from './folder';

const file = (text: string) => new Blob([text]);

let folder: Folder;
beforeEach(() => (folder = new Folder()));
const output = (patch: Partial<Settings> = {}) =>
    new Output(folder as unknown as FileSystemDirectoryHandle, { ...DEFAULTS, target: 'folder', ...patch });

test('files of the same run are never overwritten', async () => {
    const out = output({ existing: 'overwrite' });
    expect(await out.write('a.jpg', [], file('1'))).toBe('a.jpg');
    expect(await out.write('A.jpg', [], file('2'))).toBe('A_2.jpg');
    expect(folder.files()).toEqual({ 'a.jpg': '1', 'A_2.jpg': '2' });
    // Another folder has its own names
    expect(await out.write('a.jpg', ['x', 'y'], file('3'))).toBe('a.jpg');
    expect(folder.files()).toMatchObject({ x: { y: { 'a.jpg': '3' } } });
});

test('other files are overwritten only when asked for', async () => {
    folder.put('A.jpg', 'old');
    folder.entries.set(folder.fold('b.jpg'), new Folder('b.jpg'));
    expect(await output().write('a.jpg', [], file('new'))).toBe('a_2.jpg');
    expect(folder.files()).toEqual({ 'A.jpg': 'old', 'a_2.jpg': 'new', 'b.jpg': {} });
    const over = output({ existing: 'overwrite' });
    expect(await over.write('A.jpg', [], file('newer'))).toBe('A.jpg');
    expect(await over.write('b.jpg', [], file('x'))).toBe('b_2.jpg');
    expect(folder.files()).toEqual({ 'A.jpg': 'newer', 'a_2.jpg': 'new', 'b.jpg': {}, 'b_2.jpg': 'x' });
});

test.each(['write', 'close'] as const)('a failure to %s leaves nothing behind', async (step) => {
    folder.put('old.jpg', 'old');
    folder.fail = step;
    const out = output({ existing: 'overwrite' });
    await expect(out.write('new.jpg', [], file('x'))).rejects.toThrow(DOMException);
    await expect(out.write('old.jpg', [], file('x'))).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(folder.aborted).toBe(2);
    expect(folder.files()).toEqual({ 'old.jpg': 'old' });
    folder.fail = null;
    expect(await out.write('new.jpg', [], file('x'))).toBe('new.jpg');
});

describe.each(['number', 'overwrite'] as const)('names that only the folder finds, %s', (existing) => {
    beforeEach(() => folder.put('οδος.jpg', 'old'));

    test('success', async () => {
        expect(await output({ existing }).write('ΟΔΟΣ.jpg', [], file('new'))).toBe('ΟΔΟΣ_2.jpg');
        expect(folder.files()).toEqual({ 'οδος.jpg': 'old', 'ΟΔΟΣ_2.jpg': 'new' });
    });

    test('failure', async () => {
        folder.fail = 'write';
        await expect(output({ existing }).write('ΟΔΟΣ.jpg', [], file('new'))).rejects.toThrow(DOMException);
        expect(folder.files()).toEqual({ 'οδος.jpg': 'old' });
    });

    test('a file that appears after the list was read', async () => {
        folder.listed = () => folder.put('late.jpg', 'other');
        const out = output({ existing });
        expect(await out.write('late.jpg', [], file('new'))).toBe('late_2.jpg');
        expect(folder.files()['late.jpg']).toBe('other');
        folder.fail = 'write';
        folder.put('later.jpg', 'other');
        await expect(out.write('later.jpg', [], file('new'))).rejects.toThrow(DOMException);
        expect(folder.files()['later.jpg']).toBe('other');
    });

    test('files of the same run', async () => {
        // A rule that nobody here knows
        folder.fold = (name) => name.toUpperCase().replaceAll('0', 'O');
        const out = output({ existing });
        expect(await out.write('σς.jpg', [], file('1'))).toBe('σς.jpg');
        expect(await out.write('ΣΣ.jpg', [], file('2'))).toBe('ΣΣ_2.jpg');
        expect(await out.write('xo.jpg', [], file('3'))).toBe('xo.jpg');
        expect(await out.write('x0.jpg', [], file('4'))).toBe('x0_2.jpg');
        expect(folder.files()).toMatchObject({ 'σς.jpg': '1', 'ΣΣ_2.jpg': '2', 'xo.jpg': '3', 'x0_2.jpg': '4' });
    });
});

/** As on macOS, where ẞ, ß and ss are the same, and so are Greek letters with their accents apart, but not ı and i */
const macos = (name: string) => name.normalize('NFD').toLowerCase().replaceAll('ß', 'ss').replaceAll('ς', 'σ');

describe('overwriting on macOS', () => {
    beforeEach(() => {
        folder.fold = macos;
    });

    test.each([
        ['STRAẞE', 'Straße'],
        ['Straße', 'STRAẞE'],
        ['ΐ', 'Ϊ́'],
    ])('%s and %s of one run are two files', async (first, second) => {
        expect(macos(first)).toBe(macos(second));
        folder.put(`${first}.jpg`, 'old');
        const out = output({ existing: 'overwrite' });
        expect(await out.write(`${first}.jpg`, [], file('1'))).toBe(`${first}.jpg`);
        expect(await out.write(`${second}.jpg`, [], file('2'))).toBe(`${second}_2.jpg`);
        expect(folder.files()).toEqual({ [`${first}.jpg`]: '1', [`${second}_2.jpg`]: '2' });
    });

    test.each([
        ['STRAẞE', 'Straße'],
        ['Straße', 'STRAẞE'],
    ])('also in the folders %s and %s, which are one', async (first, second) => {
        folder.entries.set(macos('Straße'), new Folder('Straße'));
        (folder.entries.get(macos('Straße')) as Folder).fold = macos;
        const out = output({ existing: 'overwrite' });
        expect(await out.write('a.jpg', [first], file('1'))).toBe('a.jpg');
        expect(await out.write('a.jpg', [second], file('2'))).toBe('a_2.jpg');
        expect(folder.files()).toEqual({ Straße: { 'a.jpg': '1', 'a_2.jpg': '2' } });
    });

    test('a file with a similar name is kept', async () => {
        folder.put('Tır Straße.jpg', '1');
        folder.put('Tir STRAẞE.jpg', '2');
        const out = output({ existing: 'overwrite' });
        expect(await out.write('Tır STRAẞE.jpg', [], file('new'))).toBe('Tır STRAẞE_2.jpg');
        expect(folder.files()).toEqual({ 'Tır Straße.jpg': '1', 'Tir STRAẞE.jpg': '2', 'Tır STRAẞE_2.jpg': 'new' });
    });
});

test('an existing file is overwritten once in a run', async () => {
    folder.put('A.jpg', 'old');
    const out = output({ existing: 'overwrite' });
    // Not the same name
    expect(await out.write('a.jpg', [], file('0'))).toBe('a_2.jpg');
    folder.fail = 'write';
    await expect(out.write('A.jpg', [], file('0'))).rejects.toThrow(DOMException);
    folder.fail = null;
    // The failure left it as it was
    expect(await out.write('A.jpg', [], file('1'))).toBe('A.jpg');
    expect(await out.write('A.jpg', [], file('2'))).toBe('A_3.jpg');
    expect(folder.files()).toEqual({ 'A.jpg': '1', 'a_2.jpg': '0', 'A_3.jpg': '2' });
    // In each folder
    for (const name of ['x', 'y']) {
        const sub = new Folder(name);
        sub.put('a.jpg', 'old');
        folder.entries.set(folder.fold(name), sub);
        expect(await out.write('a.jpg', [name], file(name))).toBe('a.jpg');
        expect(sub.files()).toEqual({ 'a.jpg': name });
    }
});

test('an inexact folder name does not keep other folders from being overwritten', async () => {
    for (const name of ['One', 'Two']) {
        const sub = new Folder(name);
        sub.put('a.jpg', 'old');
        folder.entries.set(folder.fold(name), sub);
    }
    const out = output({ existing: 'overwrite' });
    expect(await out.write('a.jpg', ['one'], file('1'))).toBe('a_2.jpg');
    expect(await out.write('b.jpg', ['one'], file('2'))).toBe('b.jpg');
    expect(await out.write('a.jpg', ['Two'], file('3'))).toBe('a.jpg');
    // The same folder, now spelled right: only what is not from this run
    expect(await out.write('b.jpg', ['One'], file('4'))).toBe('b_2.jpg');
    expect(await out.write('a.jpg', ['One'], file('5'))).toBe('a.jpg');
    expect(folder.files()).toEqual({
        One: { 'a.jpg': '5', 'a_2.jpg': '1', 'b.jpg': '2', 'b_2.jpg': '4' },
        Two: { 'a.jpg': '3' },
    });
});

test('another target can be the same folder, or be inside of the first one', async () => {
    const sub = new Folder('x');
    sub.put('b.jpg', 'old');
    folder.entries.set(folder.fold('x'), sub);
    const out = output({ existing: 'overwrite' });
    expect(await out.write('a.jpg', [], file('1'))).toBe('a.jpg');
    expect(await out.write('a.jpg', ['x'], file('2'))).toBe('a.jpg');
    out.target = folder.again() as unknown as FileSystemDirectoryHandle;
    expect(await out.write('a.jpg', [], file('3'))).toBe('a_2.jpg');
    out.target = sub.again() as unknown as FileSystemDirectoryHandle;
    expect(await out.write('a.jpg', [], file('4'))).toBe('a_2.jpg');
    expect(await out.write('b.jpg', [], file('5'))).toBe('b.jpg');
    expect(folder.files()).toEqual({
        'a.jpg': '1',
        'a_2.jpg': '3',
        x: { 'a.jpg': '2', 'a_2.jpg': '4', 'b.jpg': '5' },
    });
});

test('looks at the folders above only once', async () => {
    const out = output();
    for (let i = 0; i < 20; i++) await out.write('a.jpg', ['x', 'y'], file('1'));
    expect(folder.listings).toBe(1);
});

test('tells one file that cannot be replaced from a folder that cannot be written to', async () => {
    folder.put('old.jpg', 'old');
    folder.fail = 'write';
    folder.error = 'NoModificationAllowedError';
    const out = output({ existing: 'overwrite' });
    await expect(out.write('old.jpg', [], file('x'))).rejects.toThrow(LockedFile);
    await expect(out.write('new.jpg', [], file('x'))).rejects.not.toThrow(LockedFile);
    expect(folder.files()).toEqual({ 'old.jpg': 'old' });
});

test('a locked file is only one when others can be created, which leaves nothing behind', async () => {
    for (const name of ['a.jpg', 'b.jpg']) folder.put(name, 'old');
    folder.locked = ['a.jpg'];
    const out = output({ existing: 'overwrite' });
    await expect(out.write('a.jpg', [], file('x'))).rejects.toThrow(LockedFile);
    expect(folder.created).toEqual([expect.stringMatching(/^clipsheet-[\da-f-]{36}\.tmp$/)]);
    expect(folder.files()).toEqual({ 'a.jpg': 'old', 'b.jpg': 'old' });
    expect(await out.write('b.jpg', [], file('new'))).toBe('b.jpg');

    folder.readonly = true;
    const error = await out.write('a.jpg', [], file('x')).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ name: 'NoModificationAllowedError' });
    expect(error).not.toBeInstanceOf(LockedFile);
    expect(folder.files()).toEqual({ 'a.jpg': 'old', 'b.jpg': 'new' });
});

test('where nothing can be removed, at most one test file stays', async () => {
    const names = ['a.jpg', 'b.jpg'];
    for (const name of names) folder.put(name, 'old');
    folder.locked = names;
    folder.keeps = true;
    const out = output({ existing: 'overwrite' });
    for (const name of names) await expect(out.write(name, [], file('x'))).rejects.toThrow(LockedFile);
    expect(folder.created).toHaveLength(1);
});

test('knows the name of the next file', async () => {
    folder.put('a.jpg', 'old');
    const out = output();
    expect(await out.nameFor('a.jpg', [])).toBe('a_2.jpg');
    expect(await out.write('a.jpg', [], file('1'))).toBe('a_2.jpg');
    expect(await out.nameFor('a.jpg', [])).toBe('a_3.jpg');
});

test('a file that another program wrote during the run is kept', async () => {
    const out = output({ existing: 'overwrite' });
    await out.write('a.jpg', [], file('1'));
    folder.put('b.jpg', 'other');
    expect(await out.write('b.jpg', [], file('2'))).toBe('b_2.jpg');
    expect(folder.files()).toEqual({ 'a.jpg': '1', 'b.jpg': 'other', 'b_2.jpg': '2' });
});

test('a folder that tells case apart keeps both files', async () => {
    folder.fold = (name) => name;
    folder.put('A.jpg', 'other');
    expect(await output({ existing: 'overwrite' }).write('a.jpg', [], file('new'))).toBe('a.jpg');
    expect(folder.files()).toEqual({ 'A.jpg': 'other', 'a.jpg': 'new' });
});

test('nor does it lose one when the other appears after the list was read', async () => {
    folder.fold = (name) => name;
    folder.put('A.jpg', 'old');
    folder.listed = () => folder.put('a.jpg', 'other');
    expect(await output({ existing: 'overwrite' }).write('a.jpg', [], file('new'))).toBe('a_2.jpg');
    expect(folder.files()).toEqual({ 'A.jpg': 'old', 'a.jpg': 'other', 'a_2.jpg': 'new' });
});

test('cancelling while a file is written keeps the old one and leaves no half one', async () => {
    folder.put('old.jpg', 'old');
    for (const name of ['old.jpg', 'new.jpg']) {
        const controller = new AbortController();
        folder.writing = () => controller.abort();
        const out = output({ existing: 'overwrite' });
        await expect(out.write(name, [], file('x'), controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
        // Nor does it start with another one
        await expect(out.write('b.jpg', [], file('x'), controller.signal)).rejects.toMatchObject({
            name: 'AbortError',
        });
    }
    expect(folder.aborted).toBe(2);
    expect(folder.files()).toEqual({ 'old.jpg': 'old' });
});

test('the folder of a video is not created again', async () => {
    await expect(output({ target: 'beside' }).write('a.jpg', ['gone'], file('x'))).rejects.toMatchObject({
        name: 'NotFoundError',
    });
    expect(folder.files()).toEqual({});
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

test('without a folder the files are downloads', async () => {
    vi.useFakeTimers();
    const started: string[] = [];
    const link = { href: '', download: '', click: () => started.push(`${link.download} ${link.href}`) };
    vi.stubGlobal('document', { createElement: () => link });
    let urls = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++urls}`);
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const out = new Output(null, DEFAULTS);
    const first = out.write('a.jpg', ['x'], file('1'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(await first).toBe('a.jpg');
    const second = out.write('a.jpg', ['y'], file('2'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(await second).toBe('a_2.jpg');
    expect(started).toEqual(['a.jpg blob:1', 'a_2.jpg blob:2']);
    expect(revoke).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(revoke.mock.calls).toEqual([['blob:1'], ['blob:2']]);
});
