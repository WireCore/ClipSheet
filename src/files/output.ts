import { freeName } from '../core/filename';
import type { Settings } from '../core/settings';
import { abortable } from '../engine/abortable';

/** Browsers do not say when they have taken over a download */
const REVOKE_AFTER = 60_000;
/** Chromium ignores a download when 10 others came within a second (kBurstDownloadLimit in its local_frame.cc) */
const DOWNLOAD_PAUSE = 150;

/**
 * The same for names that some system may not tell apart, by case or by the way accents are encoded. No system compares
 * exactly like this, so whether a name is free is up to the folder.
 */
const fold = (name: string) => name.normalize().toUpperCase().toLowerCase();

/** An existing file cannot be replaced, for example because another program has it open. Others may still work. */
export class LockedFile extends DOMException {
    constructor() {
        super('', 'NoModificationAllowedError');
    }
}

/** What is known about a folder that gets files of this run */
interface Place {
    root: FileSystemDirectoryHandle;
    path: string;
    dir: FileSystemDirectoryHandle;
    /** Its path is spelled exactly as the folders are. Otherwise it could be the same one as any other. */
    exact: boolean;
    /** Folded names of the files that were there before this run */
    listed: Set<string>;
    /** Those that were not overwritten yet. Only they may be. */
    before: Set<string>;
    /** Folded names of the files of this run */
    written: Set<string>;
    /** Files can be created here, but not removed, so there must not be another test file */
    keepsFiles?: boolean;
}

/** Writes the files of one run, which never overwrite each other. Without a folder they are downloads. */
export class Output {
    /** Can be another one for the next file */
    target: FileSystemDirectoryHandle | null;
    /** Number of finished files */
    count = 0;
    /** Resolves when no file is being written any more, also after aborting */
    settled: Promise<unknown> = Promise.resolve();
    private settings: Settings;
    private places: Place[] = [];
    /** Folded names of the files of this run in folders that are not `exact`, and so maybe in any folder */
    private anywhere = new Set<string>();
    private downloads = new Set<string>();

    constructor(target: FileSystemDirectoryHandle | null, s: Settings) {
        this.target = target;
        this.settings = s;
    }

    /** Resolves with the name that the file got. Aborting leaves no half file, and an existing one as it was. */
    write(name: string, path: string[], blob: Blob, signal?: AbortSignal): Promise<string> {
        const result = this.target ? this.save(name, path, blob, signal) : this.download(name, blob, signal);
        this.settled = result.catch(() => {});
        return result;
    }

    /** The name that a file would get now */
    async nameFor(name: string, path: string[]): Promise<string> {
        return this.target ? (await this.find(name, path)).free : this.freeDownload(name);
    }

    /** Downloads all end up in one folder */
    private freeDownload(name: string) {
        return freeName(name, (n) => this.downloads.has(fold(n)));
    }

    private async download(name: string, blob: Blob, signal?: AbortSignal): Promise<string> {
        signal?.throwIfAborted();
        const free = this.freeDownload(name);
        this.downloads.add(fold(free));
        await download(free, blob);
        this.count++;
        return free;
    }

    private async save(name: string, path: string[], blob: Blob, signal?: AbortSignal): Promise<string> {
        signal?.throwIfAborted();
        const { dir, place, free, old } = await this.find(name, path);
        const file = old ?? (await dir.getFileHandle(free, { create: true }));
        let stream: FileSystemWritableFileStream | undefined;
        try {
            stream = await file.createWritable();
            await abortable(stream.write(blob), signal);
            // Only now the file gets its content
            await stream.close();
        } catch (error) {
            await stream?.abort().catch(() => {});
            if (!old) await dir.removeEntry(free).catch(() => {});
            // Chromium reports a folder that cannot be written to in the same way
            else if (
                error instanceof DOMException &&
                error.name === 'NoModificationAllowedError' &&
                (await this.canCreate(dir, place))
            )
                throw new LockedFile();
            throw error;
        }
        this.count++;
        place.before.delete(free);
        place.written.add(fold(free));
        if (!place.exact) this.anywhere.add(fold(free));
        return free;
    }

    /** Tries it with an empty file. Its name is never the one of an image, so removing it cannot hit another file. */
    private async canCreate(dir: FileSystemDirectoryHandle, place: Place): Promise<boolean> {
        if (place.keepsFiles) return true;
        const name = `clipsheet-${crypto.randomUUID()}.tmp`;
        try {
            await dir.getFileHandle(name, { create: true });
        } catch {
            return false;
        }
        await dir.removeEntry(name).catch(() => (place.keepsFiles = true));
        return true;
    }

    /** The first free name, or the one of a file that may be overwritten, which is `old` */
    private async find(name: string, path: string[]) {
        const { dir, place } = await this.open(path);
        const number = this.settings.existing === 'number';
        const taken = new Set<string>();
        for (;;) {
            const free = freeName(
                name,
                (n) => taken.has(n) || place.written.has(fold(n)) || (number && place.listed.has(fold(n)))
            );
            const old = await find(dir, free);
            if (!old) return { dir, place, free, old };
            // Only the same name is certainly the same file. Listed again, because a run can take hours.
            if (old !== 'folder' && !number && place.before.has(free) && (await list(dir)).includes(free))
                return { dir, place, free, old };
            taken.add(free);
        }
    }

    private async open(path: string[]): Promise<{ dir: FileSystemDirectoryHandle; place: Place }> {
        const root = this.target!;
        // The folder of a video exists, or it was removed in the meantime
        const create = this.settings.target === 'folder';
        const parents = [];
        let dir = root;
        for (const part of path) {
            parents.push(dir);
            dir = await dir.getDirectoryHandle(part, { create });
        }

        const key = path.join('/');
        let place = this.places.find((one) => one.root === root && one.path === key);
        if (place) return { dir, place };
        // The user can choose the same folder again, or one inside of another
        for (const one of this.places)
            if (one.root !== root && (await one.dir.isSameEntry(dir))) {
                this.places.push((place = { ...one, root, path: key }));
                return { dir, place };
            }

        let exact = true;
        for (const [i, part] of path.entries()) exact &&= (await list(parents[i]!)).includes(part);
        const names = await list(dir);
        place = {
            root,
            path: key,
            dir,
            exact,
            listed: new Set(names.map(fold)),
            before: new Set(exact ? names.filter((name) => !this.anywhere.has(fold(name))) : []),
            written: new Set(),
        };
        this.places.push(place);
        return { dir, place };
    }
}

async function list(dir: FileSystemDirectoryHandle): Promise<string[]> {
    const names: string[] = [];
    for await (const entry of dir.values()) names.push(entry.name);
    return names;
}

/** What the folder itself has under this name; null if the name is free */
async function find(dir: FileSystemDirectoryHandle, name: string): Promise<FileSystemFileHandle | 'folder' | null> {
    try {
        return await dir.getFileHandle(name);
    } catch (error) {
        const reason = error instanceof DOMException && error.name;
        if (reason === 'NotFoundError') return null;
        if (reason === 'TypeMismatchError') return 'folder';
        throw error;
    }
}

export async function download(name: string, blob: Blob) {
    const href = URL.createObjectURL(blob);
    Object.assign(document.createElement('a'), { href, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(href), REVOKE_AFTER);
    await new Promise((resolve) => setTimeout(resolve, DOWNLOAD_PAUSE));
}
