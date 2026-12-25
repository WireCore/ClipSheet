import { freeName } from '../core/filename';
import type { Settings } from '../core/settings';
import { abortable } from '../engine/abortable';

/** Browsers do not say when they have taken over a download */
const REVOKE_AFTER = 60_000;
/** Chromium ignores a download when 10 others came within a second (kBurstDownloadLimit in its local_frame.cc) */
const DOWNLOAD_PAUSE = 150;

/**
 * The same for names that some system may not tell apart, by case or by the way accents are encoded. No system compares
 * exactly like this, so it only serves to avoid names; which file a name belongs to is up to the folder.
 */
const fold = (name: string) => name.normalize().toUpperCase().toLowerCase();

/** Writes the files of one run, which never overwrite each other. Without a folder they are downloads. */
export class Output {
    private written = new Set<string>();
    private files: FileSystemFileHandle[] = [];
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
        for (const part of path) dir = await dir.getDirectoryHandle(part, { create });

        const listed: string[] = [];
        // Read again for every file, because a run can take hours
        for await (const entry of dir.values()) listed.push(entry.name);
        const folded = new Set(listed.map(fold));
        const number = this.settings.existing === 'number';
        const taken = new Set<string>();
        let free: string;
        let old: FileSystemFileHandle | 'folder' | null;
        for (;;) {
            free = freeName(name, (n) => taken.has(n) || used(n) || (number && folded.has(fold(n))));
            old = await find(dir, free);
            if (!old || (old !== 'folder' && !number && !(await this.isOwn(old)))) break;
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
        this.files.push(file);
        // An existing file keeps its spelling
        return listed.find((n) => n === free) ?? (old && listed.find((n) => fold(n) === fold(free))) ?? free;
    }

    private async isOwn(file: FileSystemFileHandle): Promise<boolean> {
        for (const own of this.files) if (await own.isSameEntry(file)) return true;
        return false;
    }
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
