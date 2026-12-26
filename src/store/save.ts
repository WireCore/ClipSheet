import { computed, ref, shallowRef, toRaw, watch } from 'vue';
import { SizeError } from '../core/layout';
import { nameParts, outputName, safeName, withSuffix } from '../core/filename';
import type { Settings } from '../core/settings';
import { exportSheet } from '../draw/export';
import type { Assets } from '../draw/sheet';
import { abortable } from '../engine/abortable';
import { ReadError } from '../engine/types';
import { Output } from '../files/output';
import { lang, type Lang } from '../i18n';
import { usePictures } from './pictures';
import { useSettings } from './settings';
import { engine, holdEngine, usedTimes, useVideos, type Video } from './videos';

/** `done`, `count`: frames; `written`: files finished before the end; `error`: start of the keys of the texts */
type SaveState =
    | { kind: 'running'; video: string; done: number; count: number }
    | { kind: 'saved'; name: string; count: number; download: boolean }
    | { kind: 'cancelled'; written: number }
    | { kind: 'failed'; error: string; video: string; written: number };

const { settings } = useSettings();
const { list, current } = useVideos();
const { taken } = usePictures();

const state = ref<SaveState | null>(null);
/** Kept in memory only */
const folder = shallowRef<FileSystemDirectoryHandle | null>(null);
/** The videos were all opened as part of a folder */
const besideOffered = computed(() => list.value.every((video) => video.folder));
const place = computed<Settings['target']>(() => {
    if (!window.showDirectoryPicker || settings.target === 'download') return 'download';
    return settings.target === 'beside' && besideOffered.value ? 'beside' : 'folder';
});

let controller: AbortController | null = null;

// What happened to one video says nothing about the next one
watch(current, () => {
    if (state.value?.kind !== 'running') state.value = null;
});

// Nothing would show the progress any more, nor offer to cancel
watch(
    () => list.value.length,
    (count) => {
        if (!count) controller?.abort();
    }
);

/** The name under which the image of a video is saved, as long as there is no such file */
export function imageName({ file, info }: Pick<Video, 'file' | 'info'>, s: Settings): string {
    const extension = file.name.slice(file.name.lastIndexOf('.') + 1);
    return outputName(s, nameParts(file.name, info?.duration ?? 0, s), extension);
}

const errorOf = (error: unknown) => (error instanceof Error || error instanceof DOMException ? error.name : '');

/** Start of the keys of the texts */
export function writeError(error: unknown): string {
    const texts: Record<string, string> = {
        NotAllowedError: 'denied',
        SecurityError: 'denied',
        NoModificationAllowedError: 'denied',
        QuotaExceededError: 'full',
        NotFoundError: 'gone',
    };
    return `save.error.${texts[errorOf(error)] ?? 'write'}`;
}

/** Gives back nothing if the user closes the dialog */
export async function chooseFolder(): Promise<FileSystemDirectoryHandle | null> {
    try {
        return (folder.value = await window.showDirectoryPicker!({ mode: 'readwrite' }));
    } catch (error) {
        if (errorOf(error) !== 'AbortError') throw error;
        return null;
    }
}

/** A picture that is switched on could not be read; `key`: start of the keys of the texts */
class LostPicture extends Error {
    key: string;
    constructor(picture: keyof Assets) {
        super(picture);
        this.key = `image.lost.${picture}`;
    }
}

/** Bitmaps of its own for an export, because the user can replace or remove the pictures in the meantime */
async function withAssets<T>(
    { image, logo }: Awaited<ReturnType<typeof taken>>,
    job: (assets: Assets) => Promise<T>
): Promise<T> {
    if (image === undefined) throw new LostPicture('image');
    if (logo === undefined) throw new LostPicture('logo');
    const assets: Assets = { image: null, logo: null };
    try {
        if (image) assets.image = await createImageBitmap(image);
        if (logo) assets.logo = await createImageBitmap(logo);
        return await job(assets);
    } finally {
        assets.image?.close();
        assets.logo?.close();
    }
}

/** Ends when nothing draws or encodes a whole image any more; that takes up to 1 GB, so there is only one at a time */
let turn: Promise<unknown> = Promise.resolve();

/** `signal` ends the waiting at once, but `job` keeps its turn until it is really over: encoding cannot be stopped */
export function alone<T>(signal: AbortSignal, job: () => Promise<T>): Promise<T> {
    const run = turn.then(() => {
        signal.throwIfAborted();
        return job();
    });
    turn = run.catch(() => {});
    return abortable(run, signal);
}

/** A video with the frames that it has at this moment */
export const copyVideo = (video: Video): Video => ({
    ...video,
    overrides: (current.value === video && usedTimes()) || { ...video.overrides },
});

/** What belongs into every image at this moment, whatever changes until it is drawn */
export const copyLook = () => ({
    s: structuredClone(toRaw(settings)),
    /** Never rejects */
    pictures: taken(),
    locale: lang.value,
});

export const snapshot = (video: Video) => ({
    v: copyVideo(video),
    ...copyLook(),
    /** The preview has all its frames, so they are the ones of every image with these settings */
    final: current.value === video && !!usedTimes(),
});

/** Holds the engine for `job`, once the pictures are read */
export async function drawWith<T>(
    pictures: ReturnType<typeof taken>,
    signal: AbortSignal,
    job: (assets: Assets) => Promise<T>
): Promise<T> {
    const blobs = await abortable(pictures, signal);
    return withAssets(blobs, (assets) => holdEngine(() => job(assets)));
}

/** A file could not be written; `key`: start of the keys of the texts */
export class WriteError extends Error {
    key: string;
    constructor(error: unknown) {
        super(String(error));
        this.key = writeError(error);
    }
}

/** Start of the keys of the texts for an image that could not be made or saved */
export function imageError(error: unknown): string {
    if (error instanceof ReadError) return `error.${error.code}`;
    if (error instanceof SizeError) return `preview.${error.reason}`;
    return error instanceof WriteError || error instanceof LostPicture ? error.key : 'save.error.image';
}

/** The subfolders into which the image of a video goes */
export const outputPath = ({ path }: Video, s: Settings) => {
    if (s.target === 'beside') return path;
    return s.keepTree ? path.map(safeName).filter(Boolean) : [];
};

/**
 * Makes the files of a video that has been probed and writes each as soon as it is there, the sheet last. Gives back the
 * name of the sheet. `files` works like `Output`.
 */
export async function saveVideo(
    { v, s, locale }: { v: Video; s: Settings; locale: Lang },
    assets: Assets,
    files: { nameFor(name: string): Promise<string>; write(name: string, blob: Blob): Promise<string> },
    onFrame: (done: number) => unknown,
    signal: AbortSignal
): Promise<string> {
    const name = imageName(v, s);
    /** The single frames are named after it */
    let sheetName: string | undefined;
    const single = async (index: number, blob: Blob) => {
        sheetName ??= await files.nameFor(name);
        await files.write(withSuffix(sheetName, `_${String(index + 1).padStart(2, '0')}`), blob);
    };
    return files.write(name, await exportSheet(engine, v, s, assets, locale, onFrame, single, signal));
}

/** Only one image or one run of many at a time is saved, from the click to the end */
export const busy = ref(false);

/** Has to be called directly in the click, because the browser asks the user for access */
async function save(): Promise<void> {
    const video = current.value;
    if (busy.value || !video?.info || video.error) return;
    const beside = place.value === 'beside';
    // The click counts for everything, however long the dialogs and the waiting take
    const image = snapshot(video);
    const { v, s } = image;
    s.target = beside ? 'beside' : 'folder';
    busy.value = true;
    const own = (controller = new AbortController());
    let output: Output | null = null;
    let errorKey: (error: unknown) => string = writeError;
    try {
        const where = place.value;
        let target = beside ? video.folder : null;
        if (where === 'folder') target = folder.value ?? (await chooseFolder());
        if (!target && where !== 'download') return;
        if (target && (await target.requestPermission({ mode: 'readwrite' })) !== 'granted')
            throw new DOMException('', 'NotAllowedError');

        errorKey = imageError;
        const progress = (done: number) => {
            if (own.signal.aborted) return;
            state.value = { kind: 'running', video: video.file.name, done, count: s.cols * s.rows };
        };
        progress(0);
        const out = (output = new Output(target, s));
        const path = outputPath(v, s);
        const failed = (error: unknown) => {
            throw new WriteError(error);
        };
        const files = {
            nameFor: (name: string) => out.nameFor(name, path).catch(failed),
            write: (name: string, blob: Blob) => out.write(name, path, blob, own.signal).catch(failed),
        };
        const name = await alone(own.signal, () =>
            drawWith(image.pictures, own.signal, (assets) => saveVideo(image, assets, files, progress, own.signal))
        );
        state.value = { kind: 'saved', name, count: out.count, download: !target };
    } catch (error) {
        // Cancelling does not wait for the image, but for the file: only then it is known whether it counts
        await output?.settled;
        const written = output?.count ?? 0;
        state.value = own.signal.aborted
            ? { kind: 'cancelled', written }
            : { kind: 'failed', error: errorKey(error), video: video.file.name, written };
    } finally {
        busy.value = false;
    }
}

/** For the button in the settings; a dialog that does not open shows as an error like the ones of saving */
async function changeFolder() {
    try {
        await chooseFolder();
    } catch (error) {
        state.value = { kind: 'failed', error: writeError(error), video: '', written: 0 };
    }
}

export function useSave() {
    return {
        state,
        folder,
        place,
        besideOffered,
        save,
        changeFolder,
        cancel: () => controller?.abort(),
        dismiss: () => (state.value = null),
    };
}
