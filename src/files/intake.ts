export interface Picked {
    file: File;
    /** The subfolders from `folder` to the file */
    path: string[];
    /** The folder the user chose; null for single files and in browsers that give no access to it */
    folder: FileSystemDirectoryHandle | null;
}

// Chromium only, therefore not in TypeScript's DOM types
declare global {
    interface Window {
        showDirectoryPicker?(options: { mode: 'read' | 'readwrite' }): Promise<FileSystemDirectoryHandle>;
    }
    interface FileSystemHandle {
        requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
    }
    interface DataTransferItem {
        getAsFileSystemHandle?(): Promise<FileSystemHandle | null>;
    }
}

export const EXTENSIONS = ['mp4', 'm4v', 'mov', 'mkv', 'webm', 'ts', 'avi', 'wmv', 'flv', 'mpg'];

export const isVideo = (name: string) => EXTENSIONS.some((ext) => name.toLowerCase().endsWith(`.${ext}`));

const collator = new Intl.Collator(undefined, { numeric: true });
const fullPath = ({ path, file }: Picked) => [...path, file.name].join('/');

export const byPath = (a: Picked, b: Picked) => collator.compare(fullPath(a), fullPath(b));

/** The same for a file that is added twice */
export const fileKey = (p: Picked) => JSON.stringify([fullPath(p), p.file.size, p.file.lastModified]);

/** Rejects with an AbortError when the user cancels, like `showDirectoryPicker` */
function ask(options: { multiple?: boolean; accept?: string; webkitdirectory?: boolean }): Promise<File[]> {
    const input = Object.assign(document.createElement('input'), { type: 'file', hidden: true, ...options });
    return new Promise<File[]>((resolve, reject) => {
        input.onchange = () => resolve([...input.files!]);
        input.oncancel = () => reject(new DOMException('cancelled', 'AbortError'));
        document.body.append(input);
        input.click();
    }).finally(() => input.remove());
}

export async function pickFiles(): Promise<Picked[]> {
    const files = await ask({ multiple: true, accept: EXTENSIONS.map((ext) => `.${ext}`).join() });
    return files.filter(({ name }) => isVideo(name)).map((file) => ({ file, path: [], folder: null }));
}

/** Gives back nothing if the user cancels */
export async function pickImage(): Promise<File | undefined> {
    return (await ask({ accept: 'image/*' }).catch(() => []))[0];
}

/** Gives back nothing if the user cancels */
export async function pickTemplate(): Promise<File | undefined> {
    return (await ask({ accept: '.json' }).catch(() => []))[0];
}

export async function pickFolder(): Promise<Picked[]> {
    if (window.showDirectoryPicker) {
        const folder = await window.showDirectoryPicker({ mode: 'read' });
        return fromHandle(folder, folder, []);
    }
    const files = await ask({ webkitdirectory: true });
    return files
        .filter(({ name }) => isVideo(name))
        .map((file) => ({ file, path: file.webkitRelativePath.split('/').slice(1, -1), folder: null }));
}

export async function fromDrop(event: DragEvent): Promise<Picked[]> {
    // Everything is asked for before the first await, after which the items are empty
    const items = [...(event.dataTransfer?.items ?? [])]
        .filter(({ kind }) => kind === 'file')
        .map((item) => ({
            handle: item.getAsFileSystemHandle?.().catch(() => null),
            entry: item.webkitGetAsEntry?.(),
            file: item.getAsFile(),
        }));
    const found: Picked[] = [];
    for (const { handle: pending, entry, file } of items) {
        const handle = (await pending) as Handle | null | undefined;
        if (handle) found.push(...(await fromHandle(handle, handle.kind === 'directory' ? handle : null, [])));
        else if (entry) found.push(...(await fromEntry(entry, [])));
        else if (file && isVideo(file.name)) found.push({ file, path: [], folder: null });
    }
    return found;
}

type Handle = FileSystemFileHandle | FileSystemDirectoryHandle;

// Both ways through a folder skip files and subfolders that cannot be read. `path` leads to the content of a folder.

async function fromHandle(handle: Handle, folder: Picked['folder'], path: string[]): Promise<Picked[]> {
    const found: Picked[] = [];
    try {
        if (handle.kind === 'directory') {
            for await (const entry of handle.values() as AsyncIterable<Handle>) {
                const inner = entry.kind === 'directory' ? [...path, entry.name] : path;
                found.push(...(await fromHandle(entry, folder, inner)));
            }
        } else if (isVideo(handle.name)) found.push({ file: await handle.getFile(), path, folder });
    } catch {
        // What was found before stays
    }
    return found;
}

async function fromEntry(entry: FileSystemEntry, path: string[]): Promise<Picked[]> {
    const found: Picked[] = [];
    try {
        if (entry.isDirectory) {
            const reader = (entry as FileSystemDirectoryEntry).createReader();
            for (;;) {
                // Chromium gives at most 100 entries at a time
                const batch = await new Promise<FileSystemEntry[]>((done, failed) => reader.readEntries(done, failed));
                if (!batch.length) break;
                for (const inner of batch)
                    found.push(...(await fromEntry(inner, inner.isDirectory ? [...path, inner.name] : path)));
            }
        } else if (isVideo(entry.name)) {
            const file = await new Promise<File>((done, failed) => (entry as FileSystemFileEntry).file(done, failed));
            found.push({ file, path, folder: null });
        }
    } catch {
        // What was found before stays
    }
    return found;
}
