import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { DEFAULTS, type Settings } from '../../src/core/settings';
import { Output } from '../../src/files/output';

const file = (text: string) => new Blob([text]);

/** Like a folder on Windows and macOS: names are found without regard to case */
class Folder {
    kind = 'directory';
    entries = new Map<string, Folder | { kind: 'file'; name: string; text: string }>();
    fail: 'write' | 'close' | null = null;
    aborted = 0;
    name: string;
    constructor(name = 'root') {
        this.name = name;
    }
    async *values() {
        for (const entry of this.entries.values())
            yield entry instanceof Folder ? entry : this.handle(entry as { kind: 'file'; name: string; text: string });
    }
    handle(entry: { kind: 'file'; name: string; text: string }) {
        return {
            kind: 'file',
            name: entry.name,
            createWritable: async () => {
                let text = '';
                const check = (step: string) => {
                    if (this.fail === step) throw new DOMException('', 'QuotaExceededError');
                };
                return {
                    write: async (blob: Blob) => {
                        check('write');
                        text += await blob.text();
                    },
                    close: async () => {
                        check('close');
                        entry.text = text;
                    },
                    abort: async () => {
                        this.aborted++;
                        if (this.fail === 'close') throw new TypeError('closed');
                    },
                };
            },
        };
    }
    async getFileHandle(name: string, { create = false } = {}) {
        let entry = this.entries.get(name.toLowerCase());
        if (!entry && !create) throw new DOMException('', 'NotFoundError');
        if (!entry) this.entries.set(name.toLowerCase(), (entry = { kind: 'file', name, text: '' }));
        if (entry instanceof Folder) throw new DOMException('', 'TypeMismatchError');
        return this.handle(entry);
    }
    async getDirectoryHandle(name: string, { create = false } = {}) {
        let entry = this.entries.get(name.toLowerCase());
        if (!entry && !create) throw new DOMException('', 'NotFoundError');
        if (!entry) this.entries.set(name.toLowerCase(), (entry = new Folder(name)));
        return entry;
    }
    async removeEntry(name: string) {
        this.entries.delete(name.toLowerCase());
    }
    put(name: string, text: string) {
        this.entries.set(name.toLowerCase(), { kind: 'file', name, text });
    }
    files(): Record<string, unknown> {
        return Object.fromEntries(
            [...this.entries.values()].map((e) => [e.name, e instanceof Folder ? e.files() : e.text])
        );
    }
}

let folder: Folder;
beforeEach(() => (folder = new Folder()));
const output = (patch: Partial<Settings> = {}) =>
    new Output(folder as unknown as FileSystemDirectoryHandle, { ...DEFAULTS, ...patch });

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
    folder.entries.set('b.jpg', new Folder('b.jpg'));
    expect(await output().write('a.jpg', [], file('new'))).toBe('a_2.jpg');
    expect(folder.files()).toEqual({ 'A.jpg': 'old', 'a_2.jpg': 'new', 'b.jpg': {} });
    const over = output({ existing: 'overwrite' });
    // The name that the file really has
    expect(await over.write('a.jpg', [], file('newer'))).toBe('A.jpg');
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
