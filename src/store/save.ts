import { computed, ref, shallowRef, toRaw, watch } from 'vue';
import { nameParts, outputName, safeName, withSuffix } from '../core/filename';
import type { Settings } from '../core/settings';
import { exportSheet } from '../draw/export';
import type { Assets } from '../draw/sheet';
import { abortable } from '../engine/abortable';
import { ReadError } from '../engine/types';
import { Output } from '../files/output';
import { usePictures } from './pictures';
import { useSettings } from './settings';
import { engine, holdEngine, usedTimes, useVideos, type Video } from './videos';

/** `unit`: what is counted; `written`: files finished before the end; `error`: start of the keys of the texts */
type SaveState =
    | { kind: 'running'; video: string; unit: 'frames' | 'files'; done: number; count: number }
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
const place = computed(() => {
    if (!window.showDirectoryPicker) return 'download';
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

function writeError(error: unknown): string {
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
async function chooseFolder(): Promise<FileSystemDirectoryHandle | null> {
    try {
        return (folder.value = await window.showDirectoryPicker!({ mode: 'readwrite' }));
    } catch (error) {
        if (errorOf(error) !== 'AbortError') throw error;
        return null;
    }
}

/** Bitmaps of its own for an export, because the user can replace or remove the pictures in the meantime */
async function withAssets<T>(
    { image, logo }: Record<keyof Assets, Blob | null>,
    job: (assets: Assets) => Promise<T>
): Promise<T> {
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

/** What belongs into the image of a video at this moment, whatever changes until it is drawn */
export function snapshot(video: Video) {
    const times = current.value === video ? usedTimes() : null;
    return {
        v: { ...video, overrides: times ?? { ...video.overrides } } as Video,
        s: structuredClone(toRaw(settings)),
        /** Never rejects */
        pictures: taken(),
        /** The preview has all its frames, so they are the ones of every image with these settings */
        final: !!times,
    };
}

/** Holds the engine for `draw`, once the pictures are read */
export async function drawWith<T>(
    { v, s, pictures }: ReturnType<typeof snapshot>,
    signal: AbortSignal,
    draw: (v: Video, s: Settings, assets: Assets) => Promise<T>
): Promise<T> {
    const blobs = await abortable(pictures, signal);
    return withAssets(blobs, (assets) => holdEngine(() => draw(v, s, assets)));
}

/** Start of the keys of the texts for an image that could not be made */
export const imageError = (error: unknown) => (error instanceof ReadError ? `error.${error.code}` : 'save.error.image');

let busy = false;

/** Has to be called directly in the click, because the browser asks the user for access */
async function save(): Promise<void> {
    const video = current.value;
    if (busy || !video?.info || video.error) return;
    const beside = place.value === 'beside';
    // The click counts for everything, however long the dialogs and the waiting take
    const image = snapshot(video);
    const { v, s } = image;
    s.target = beside ? 'beside' : 'folder';
    busy = true;
    const own = (controller = new AbortController());
    let written = 0;
    let errorKey: (error: unknown) => string = writeError;
    try {
        let target = beside ? video.folder : folder.value;
        if (place.value === 'folder') target ??= await chooseFolder();
        if (!target && place.value !== 'download') return;
        if (target && (await target.requestPermission({ mode: 'readwrite' })) !== 'granted')
            throw new DOMException('', 'NotAllowedError');

        const running = (unit: 'frames' | 'files', done: number, count: number) =>
            (state.value = { kind: 'running', video: video.file.name, unit, done, count });
        const progress = (done: number) => {
            if (!own.signal.aborted) running('frames', done, s.cols * s.rows);
        };
        progress(0);
        errorKey = imageError;
        const { sheet, singles } = await alone(own.signal, () =>
            drawWith(image, own.signal, (v, s, assets) => exportSheet(engine, v, s, assets, progress, own.signal))
        );

        errorKey = writeError;
        const output = new Output(target, s);
        const path = beside ? v.path : s.keepTree ? v.path.map(safeName).filter(Boolean) : [];
        const write = async (name: string, blob: Blob) => {
            running('files', written, 1 + singles.length);
            const result = await output.write(name, path, blob, own.signal);
            written++;
            return result;
        };
        const name = await write(imageName(v, s), sheet);
        for (const { index, blob } of singles)
            await write(withSuffix(name, `_${String(index + 1).padStart(2, '0')}`), blob);
        state.value = { kind: 'saved', name, count: written, download: !target };
    } catch (error) {
        state.value = own.signal.aborted
            ? { kind: 'cancelled', written }
            : { kind: 'failed', error: errorKey(error), video: video.file.name, written };
    } finally {
        busy = false;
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
