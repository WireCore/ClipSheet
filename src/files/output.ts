import { freeName } from '../core/filename';
import type { Settings } from '../core/settings';

/** Browsers do not say when they have taken over a download */
const REVOKE_AFTER = 60_000;
/** Chromium drops downloads beyond 10 per second */
const DOWNLOAD_PAUSE = 150;

/** Windows and macOS do not tell names apart by case, macOS not by the way accents are encoded either */
const sameName = (name: string) => name.normalize().toLowerCase();

/** Writes the files of one run, which never overwrite each other. Without a folder they are downloads. */
export class Output {
    private written = new Set<string>();
    private target: FileSystemDirectoryHandle | null;
    private settings: Settings;

    constructor(target: FileSystemDirectoryHandle | null, s: Settings) {
        this.target = target;
        this.settings = s;
    }

    /** Resolves with the name that the file got */
    async write(name: string, path: string[], blob: Blob): Promise<string> {
        // Downloads all end up in one folder
        const key = (n: string) => [...(this.target ? path : []), n].map(sameName).join('/');
        const used = (n: string) => this.written.has(key(n));
        let result: string;
        if (this.target) result = await this.save(this.target, name, path, blob, used);
        else await download((result = freeName(name, used)), blob);
        this.written.add(key(result));
        return result;
    }

    private async save(
        target: FileSystemDirectoryHandle,
        name: string,
        path: string[],
        blob: Blob,
        used: (n: string) => boolean
    ): Promise<string> {
        let dir = target;
        // The folder of a video exists, or it was removed in the meantime
        const create = this.settings.target === 'folder';
        for (const part of path) dir = await dir.getDirectoryHandle(part, { create });

        const entries: (FileSystemFileHandle | FileSystemDirectoryHandle)[] = [];
        // Read again for every file, because a run can take hours
        for await (const entry of dir.values()) entries.push(entry);
        const find = (n: string) =>
            entries.find((entry) => entry.name === n) ?? entries.find((entry) => sameName(entry.name) === sameName(n));
        const keep = this.settings.existing === 'number';
        const free = freeName(name, (n) => {
            const old = find(n);
            return used(n) || (!!old && (keep || old.kind === 'directory'));
        });

        const old = find(free) as FileSystemFileHandle | undefined;
        const file = old ?? (await dir.getFileHandle(free, { create: true }));
        let stream: FileSystemWritableFileStream | undefined;
        try {
            stream = await file.createWritable();
            await stream.write(blob);
            // Only now the file gets its content
            await stream.close();
        } catch (error) {
            await stream?.abort().catch(() => {});
            if (!old) await dir.removeEntry(free).catch(() => {});
            throw error;
        }
        return file.name;
    }
}

async function download(name: string, blob: Blob) {
    const href = URL.createObjectURL(blob);
    Object.assign(document.createElement('a'), { href, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(href), REVOKE_AFTER);
    await new Promise((resolve) => setTimeout(resolve, DOWNLOAD_PAUSE));
}
