import { reactive, shallowReactive } from 'vue';
import type { Assets } from '../draw/sheet';
import { ImageError, importImage, type ImageErrorCode } from '../files/image';
import { pickImage } from '../files/intake';
import { kvGet, kvSet } from './kv';
import { useSettings } from './settings';

export type PictureKey = keyof Assets;
interface Picture {
    /** Shown while the app is open, and never stored; null for a picture from the storage or a template */
    name: string | null;
    blob: Blob;
    /** For the preview; an export makes its own from `blob` */
    bitmap: ImageBitmap;
}

const { settings, change } = useSettings();

const pictures = shallowReactive<Record<PictureKey, Picture | null>>({ image: null, logo: null });
const reading = reactive({ image: false, logo: false });
/** Why the last chosen file was not taken */
const errors = reactive<Record<PictureKey, ImageErrorCode | null>>({ image: null, logo: null });
/** The stored picture, or the one of the chosen template, could not be read */
const lost = reactive({ image: false, logo: false });
/** Only the last choice counts, however long the ones before it take */
const requests = { image: 0, logo: 0 };

function put(key: PictureKey, picture: Picture | null) {
    pictures[key]?.bitmap.close();
    pictures[key] = picture;
}

/** `undefined`: there is none, because it could not be read */
type Taken = Blob | null | undefined;

/** The picture that there will be if nothing else is chosen; never rejects. Only counts while `reading`. */
const jobs: Record<PictureKey, Promise<Taken>> = { image: Promise.resolve(null), logo: Promise.resolve(null) };

/** Takes the picture that `source` gives, unless there is none, or something newer comes first. `name`: of a file */
function read(key: PictureKey, source: Blob | Promise<Blob | undefined>, name: string | null): Promise<boolean> {
    const request = ++requests[key];
    reading[key] = true;
    errors[key] = null;
    lost[key] = false;
    // It stays if the new one cannot be read
    let result: Taken = pictures[key]?.blob ?? null;
    const job = async () => {
        try {
            const file = await source;
            if (!file) return false;
            const blob = await importImage(file);
            const bitmap = await createImageBitmap(blob);
            result = blob;
            if (request === requests[key]) put(key, { name, blob, bitmap });
            else bitmap.close();
            return request === requests[key];
        } catch (error) {
            result ??= undefined;
            if (request !== requests[key]) return false;
            if (name === null) lost[key] = true;
            else errors[key] = error instanceof ImageError ? error.code : 'unreadable';
            return false;
        } finally {
            if (request === requests[key]) reading[key] = false;
        }
    };
    const done = job();
    jobs[key] = done.then(() => result);
    return done;
}

/** Stores a picture for the next visit. If that fails, the one before must not come back either. */
function keep(key: PictureKey, blob?: Blob) {
    const request = requests[key];
    kvSet(key, blob)
        .catch(() => (request === requests[key] ? kvSet(key, undefined) : undefined))
        .catch(() => {});
}

/** The user has another picture now, so these are no longer the settings of a template */
function changed(key: PictureKey) {
    keep(key, pictures[key]?.blob);
    if (settings[key]) change({});
}

async function choose(key: PictureKey) {
    const file = await pickImage();
    if (file && (await read(key, file, file.name))) changed(key);
}

function drop(key: PictureKey) {
    requests[key]++;
    reading[key] = false;
    errors[key] = null;
    lost[key] = false;
    put(key, null);
}

function remove(key: PictureKey) {
    drop(key);
    changed(key);
}

/** The picture of a template */
function use(key: PictureKey, blob: Blob) {
    drop(key);
    void read(key, blob, null);
    keep(key, blob);
}

/** Brings back the stored pictures */
function restore() {
    for (const key of ['image', 'logo'] as const) void read(key, kvGet<Blob>(key), null);
}

/** The pictures that are switched on now, once they are read. What is chosen later is not among them. */
async function taken(): Promise<Record<PictureKey, Taken>> {
    const of = (key: PictureKey) => {
        if (!settings[key]) return null;
        return reading[key] ? jobs[key] : (pictures[key]?.blob ?? null);
    };
    const [image, logo] = await Promise.all([of('image'), of('logo')]);
    return { image, logo };
}

export function usePictures() {
    return { pictures, reading, errors, lost, choose, remove, use, restore, taken };
}
