import { reactive, shallowReactive } from 'vue';
import type { Assets } from '../draw/sheet';
import { ImageError, importImage, type ImageErrorCode } from '../files/image';
import { pickImage } from '../files/intake';

export type PictureKey = keyof Assets;
interface Picture {
    /** Shown while the app is open, and never stored */
    name: string;
    blob: Blob;
    /** For the preview; an export makes its own from `blob` */
    bitmap: ImageBitmap;
}

const pictures = shallowReactive<Record<PictureKey, Picture | null>>({ image: null, logo: null });
const reading = reactive({ image: false, logo: false });
/** Why the last chosen file was not taken */
const errors = reactive<Record<PictureKey, ImageErrorCode | null>>({ image: null, logo: null });
/** Only the last choice counts, however long the ones before it take */
const requests = { image: 0, logo: 0 };

function put(key: PictureKey, picture: Picture | null) {
    pictures[key]?.bitmap.close();
    pictures[key] = picture;
}

async function choose(key: PictureKey) {
    const file = await pickImage();
    if (!file) return;
    const request = ++requests[key];
    reading[key] = true;
    errors[key] = null;
    try {
        const blob = await importImage(file);
        const bitmap = await createImageBitmap(blob);
        if (request === requests[key]) put(key, { name: file.name, blob, bitmap });
        else bitmap.close();
    } catch (error) {
        if (request === requests[key]) errors[key] = error instanceof ImageError ? error.code : 'unreadable';
    } finally {
        if (request === requests[key]) reading[key] = false;
    }
}

function remove(key: PictureKey) {
    requests[key]++;
    reading[key] = false;
    errors[key] = null;
    put(key, null);
}

export function usePictures() {
    return { pictures, reading, errors, choose, remove };
}
