/** Like a folder on Windows and macOS: names are found without regard to case. NTFS compares them in upper case. */
export class Folder {
    kind = 'directory';
    fold = (name: string) => name.toUpperCase();
    /** Runs when the folder has been listed, for other programs that write at the same time */
    listed = () => {};
    /** Runs while a file is being written */
    writing = () => {};
    entries = new Map<string, Folder | { kind: 'file'; name: string; text: string }>();
    fail: 'write' | 'close' | null = null;
    /** Name of the error when `fail` is set */
    error = 'QuotaExceededError';
    /** It was deleted, or its drive is not connected */
    gone = false;
    permission = 'granted';
    /** Nothing can be created, changed or removed. Chromium reports it like a file that is in use. */
    readonly = false;
    /** Names of existing files that are in use */
    locked: string[] = [];
    /** Files can be created, but not removed */
    keeps = false;
    /** Every name that was created, also if it is gone again */
    created: string[] = [];
    listings = 0;
    aborted = 0;
    name: string;
    constructor(name = 'root') {
        this.name = name;
    }
    get [Symbol.toStringTag]() {
        return 'FileSystemDirectoryHandle';
    }
    async requestPermission() {
        return this.permission;
    }
    async isSameEntry(other: unknown) {
        return this === other || (other instanceof Folder && this.entries === other.entries);
    }
    /** Another handle of the same folder */
    again(): Folder {
        return Object.create(this) as Folder;
    }
    refuse(): never {
        throw new DOMException('', 'NoModificationAllowedError');
    }
    check() {
        if (this.gone) throw new DOMException('', 'NotFoundError');
    }
    async *values() {
        this.listings++;
        this.check();
        for (const entry of this.entries.values())
            yield entry instanceof Folder ? entry : this.handle(entry as { kind: 'file'; name: string; text: string });
        this.listed();
    }
    handle(entry: { kind: 'file'; name: string; text: string }) {
        return {
            kind: 'file',
            name: entry.name,
            createWritable: async () => {
                if (this.readonly || this.locked.includes(entry.name)) this.refuse();
                let text = '';
                const check = (step: string) => {
                    if (this.fail === step) throw new DOMException('', this.error);
                };
                return {
                    write: async (blob: Blob) => {
                        check('write');
                        text += await blob.text();
                        this.writing();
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
        this.check();
        let entry = this.entries.get(this.fold(name));
        if (!entry && !create) throw new DOMException('', 'NotFoundError');
        if (!entry) {
            if (this.readonly) this.refuse();
            this.created.push(name);
            this.entries.set(this.fold(name), (entry = { kind: 'file', name, text: '' }));
        }
        if (entry instanceof Folder) throw new DOMException('', 'TypeMismatchError');
        return this.handle(entry);
    }
    async getDirectoryHandle(name: string, { create = false } = {}) {
        this.check();
        let entry = this.entries.get(this.fold(name));
        if (!entry && !create) throw new DOMException('', 'NotFoundError');
        if (!entry) this.entries.set(this.fold(name), (entry = new Folder(name)));
        return entry;
    }
    async removeEntry(name: string) {
        if (this.readonly || this.keeps) this.refuse();
        this.entries.delete(this.fold(name));
    }
    put(name: string, text: string) {
        this.entries.set(this.fold(name), { kind: 'file', name, text });
    }
    files(): Record<string, unknown> {
        return Object.fromEntries(
            [...this.entries.values()].map((e) => [e.name, e instanceof Folder ? e.files() : e.text])
        );
    }
}
