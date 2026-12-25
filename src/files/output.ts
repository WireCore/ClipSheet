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

/** The spelling in the folder of a name that the folder has found; undefined if that is not certain */
function spelling(listed: string[], name: string): string | undefined {
    if (listed.includes(name)) return name;
    const same = listed.filter((n) => fold(n) === fold(name));
    return same.length === 1 ? same[0] : undefined;
}

/** Writes the files of one run, which never overwrite each other. Without a folder they are downloads. */
export class Output {
    private written = new Set<string>();
    /** By folder: what was there before the first file of this run and was not overwritten yet. Only that may be. */
    private before = new Map<string, Set<string>>();
    /** A folder was found under a name that is not in the list, so any other could be the same one */
    private unsure = false;
    private target: FileSystemDirectoryHandle | null;
    private settings: Settings;

    constructor(target: FileSystemDirectoryHandle | null, s: Settings) {
        this.target = target;
        this.settings = s;
    }

    /** Resolves with the name that the file got. Aborting leaves no half file, and an existing one as it was. */
    async write(name: string, path: string[], blob: Blob, signal?: AbortSignal): Promise<string> {
        signal?.throwIfAborted();
        // Downloads all end up in one folder
        const key = (n: string) => [...(this.target ? path : []), n].map(fold).join('/');
        const used = (n: string) => this.written.has(key(n));
        let result: string;
        if (this.target) result = await this.save(this.target, name, path, blob, used, signal);
        else await download((result = freeName(name, used)), blob);
        this.written.add(key(result));
        return result;
    }

    private async save(
        target: FileSystemDirectoryHandle,
        name: string,
        path: string[],
        blob: Blob,
        used: (n: string) => boolean,
        signal?: AbortSignal
    ): Promise<string> {
        let dir = target;
        // The folder of a video exists, or it was removed in the meantime
        const create = this.settings.target === 'folder';
        const real: string[] = [];
        for (const part of path) {
            const parent = dir;
            dir = await parent.getDirectoryHandle(part, { create });
            const name = spelling(await list(parent), part);
            if (name === undefined) this.unsure = true;
            real.push(name ?? part);
        }

        // Read again for every file, because a run can take hours
        const listed = await list(dir);
        const folder = real.join('/');
        const before = this.before.get(folder) ?? new Set(this.unsure ? [] : listed);
        this.before.set(folder, before);

        const folded = new Set(listed.map(fold));
        const number = this.settings.existing === 'number';
        const taken = new Set<string>();
        let free: string;
        let old: FileSystemFileHandle | undefined;
        for (;;) {
            free = freeName(name, (n) => taken.has(n) || used(n) || (number && folded.has(fold(n))));
            if (!(await find(dir, free))) break;
            const existing = number ? undefined : spelling(listed, free);
            // Opened by its listed name, so that it is certain which file this is
            const file = existing !== undefined && before.has(existing) && (await find(dir, existing));
            if (file && file !== 'folder') {
                old = file;
                free = existing!;
                break;
            }
            taken.add(free);
        }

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
            throw error;
        }
        before.delete(free);
        return free;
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

async function download(name: string, blob: Blob) {
    const href = URL.createObjectURL(blob);
    Object.assign(document.createElement('a'), { href, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(href), REVOKE_AFTER);
    await new Promise((resolve) => setTimeout(resolve, DOWNLOAD_PAUSE));
}
