import { expect, test, vi } from 'vitest';
import { byPath, fileKey, fromDrop, isVideo, pickFolder, type Picked } from '../../src/files/intake';

const video = (name: string) => new File(['x'], name, { lastModified: 1 });
const fail = () => Promise.reject(new DOMException('', 'NotReadableError'));

type Entry = FileSystemFileHandle | FileSystemDirectoryHandle;
const fileHandle = (name: string, getFile = () => Promise.resolve(video(name))) =>
    ({ kind: 'file', name, getFile }) as unknown as FileSystemFileHandle;
const folderHandle = (name: string, entries: (Entry | 'broken')[]) =>
    ({
        kind: 'directory',
        name,
        async *values() {
            for (const entry of entries) yield entry === 'broken' ? await fail() : entry;
        },
    }) as unknown as FileSystemDirectoryHandle;

const names = (picked: Picked[]) => picked.map(({ path, file }) => [...path, file.name].join('/'));

test('takes the known extensions in any case', () => {
    for (const name of ['A.MKV', 'b.mp4', 'c.x.WebM', 'd.ts']) expect(isVideo(name), name).toBe(true);
    for (const name of ['a.txt', 'mp4', 'a.mp4.part', 'a.jpg', '']) expect(isVideo(name), name).toBe(false);
});

test('sorts by folder and name, numbers by value', () => {
    const pick = (path: string[], name: string) => ({ file: video(name), path, folder: null });
    const picked = [pick([], 'Tag10.mp4'), pick([], 'tag2.mp4'), pick(['b'], 'a.mp4'), pick([], 'Tag1.mp4')];
    expect(names(picked.sort(byPath))).toEqual(['b/a.mp4', 'Tag1.mp4', 'tag2.mp4', 'Tag10.mp4']);
});

test('tells files apart by path, name, size and time', () => {
    const base = { file: video('a.mp4'), path: ['x'], folder: null };
    expect(fileKey({ ...base, file: video('a.mp4') })).toBe(fileKey(base));
    for (const other of [
        { ...base, path: ['y'] },
        { ...base, file: video('b.mp4') },
        { ...base, file: new File(['xx'], 'a.mp4', { lastModified: 1 }) },
        { ...base, file: new File(['x'], 'a.mp4', { lastModified: 2 }) },
    ])
        expect(fileKey(other)).not.toBe(fileKey(base));
});

test('reads a folder with its subfolders and skips what cannot be read', async () => {
    const root = folderHandle('Trip', [
        fileHandle('a.mp4'),
        fileHandle('locked.mp4', fail),
        fileHandle('notes.txt', fail),
        folderHandle('Day 1', [fileHandle('b.MKV'), 'broken', fileHandle('never.mp4')]),
        folderHandle('Day 2', [folderHandle('Drone', [fileHandle('c.mov')])]),
    ]);
    const showDirectoryPicker = vi.fn(async () => root);
    vi.stubGlobal('window', { showDirectoryPicker });
    const picked = await pickFolder();
    vi.unstubAllGlobals();
    expect(names(picked)).toEqual(['a.mp4', 'Day 1/b.MKV', 'Day 2/Drone/c.mov']);
    expect(picked.every(({ folder }) => folder === root)).toBe(true);
    expect(showDirectoryPicker).toHaveBeenCalledWith({ mode: 'read' });
});

const drop = (items: Partial<DataTransferItem>[]) => {
    let open = true;
    // As in browsers, the items are only there until the event is over
    queueMicrotask(() => (open = false));
    const guarded = items.map((item) =>
        Object.fromEntries(
            Object.entries(item).map(([key, value]) => [
                key,
                typeof value === 'function'
                    ? () => {
                          if (!open) throw new Error('too late');
                          return (value as () => unknown)();
                      }
                    : value,
            ])
        )
    );
    return { dataTransfer: { items: guarded } } as unknown as DragEvent;
};

test('takes dropped files and folders through handles', async () => {
    const folder = folderHandle('Trip', [folderHandle('Day 1', [fileHandle('a.mp4')])]);
    const item = (handle: Entry) => ({
        kind: 'file',
        getAsFileSystemHandle: async () => handle,
        getAsFile: () => null,
    });
    const picked = await fromDrop(drop([item(folder), item(fileHandle('b.mp4')), { kind: 'string' }]));
    expect(names(picked)).toEqual(['Day 1/a.mp4', 'b.mp4']);
    expect(picked.map((p) => p.folder)).toEqual([folder, null]);
});

test('takes dropped folders through entries, which come in batches', async () => {
    const entry = (name: string, readable = true) => ({
        isFile: true,
        name,
        file: (done: (file: File) => void, failed: (error: unknown) => void) =>
            readable ? done(video(name)) : failed(new Error()),
    });
    const all = Array.from({ length: 250 }, (_, i) => entry(`${i}.mp4`, i !== 7));
    const folder = {
        isDirectory: true,
        name: 'Trip',
        createReader: () => {
            const batches = [all.slice(0, 100), all.slice(100, 200), all.slice(200), []];
            return { readEntries: (done: (entries: unknown[]) => void) => done(batches.shift()!) };
        },
    };
    const root = { ...folder, createReader: () => ({ readEntries: once([[folder], []]) }) };
    const picked = await fromDrop(
        drop([{ kind: 'file', webkitGetAsEntry: () => root as unknown as FileSystemEntry, getAsFile: () => null }])
    );
    expect(picked).toHaveLength(249);
    expect(picked[0]).toMatchObject({ path: ['Trip'], folder: null });
});

const once = (batches: unknown[][]) => (done: (entries: unknown[]) => void) => done(batches.shift()!);

test('takes a dropped file where neither handles nor entries exist', async () => {
    const files = [video('a.mp4'), video('b.txt')];
    const picked = await fromDrop(drop(files.map((file) => ({ kind: 'file', getAsFile: () => file }))));
    expect(names(picked)).toEqual(['a.mp4']);
});
