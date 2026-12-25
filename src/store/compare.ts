import { computed, ref, shallowRef, watch } from 'vue';
import { estimateJpg } from '../core/estimate';
import type { Rect } from '../core/layout';
import type { Settings } from '../core/settings';
import { drawSheet, encodeSheet } from '../draw/export';
import { encode } from '../draw/encode';
import { abortable } from '../engine/abortable';
import { lang } from '../i18n';
import { usePictures } from './pictures';
import { alone, drawWith, imageError, snapshot } from './save';
import { useSettings } from './settings';
import { engine, useVideos } from './videos';

/** `url`: a part of the image; `size`: bytes of the whole file, null until it is known */
interface Side {
    url: string;
    size: number | null;
}
/** `error`: start of the keys of the texts */
type Comparison =
    | { kind: 'drawing'; done: number; count: number }
    | { kind: 'shown'; original: Side; jpg: Side & { quality: number } }
    | { kind: 'failed'; error: string; video: string };

/** Largest part that is shown, at least as large as the room for it in the dialog */
const PART = { width: 880, height: 496 };
/** JPG is made of blocks of this size. On their grid, a part encoded alone looks exactly as in the whole image. */
const BLOCK = 16;
/** Time without further changes before the JPG is encoded again */
const DELAY = 300;
/** More pixels need several GB while the PNG is encoded */
const MAX_PIXELS = 64_000_000;

const { settings } = useSettings();
const { current } = useVideos();
const { pictures } = usePictures();

const state = shallowRef<Comparison | null>(null);
/** The one of the slider in the dialog */
const quality = ref(settings.quality);

/** Measured sizes of the JPG by its quality, for the chosen video and the current settings */
const sizes = ref<Record<number, number>>({});
/** Everything else that changes the image. What only concerns the file does not count. */
const look = computed(() => {
    const file = {
        quality: 0,
        format: '',
        pattern: '',
        extMode: '',
        extOwn: '',
        existing: '',
        target: '',
        keepTree: 0,
    };
    return JSON.stringify([current.value?.id, current.value?.overrides, lang.value, { ...settings, ...file }]);
});
watch([look, () => pictures.image, () => pictures.logo], () => (sizes.value = {}), { flush: 'sync' });

/** Bytes of the JPG with the current settings; null while the video is not known */
const size = computed(() => {
    const info = current.value?.info;
    if (!info) return null;
    const measured = sizes.value[settings.quality];
    return { bytes: measured ?? estimateJpg(settings, info.width / info.height), measured: measured !== undefined };
});

/** Can be saved, but not compared. Other sizes than a fixed one always have fewer pixels. */
const tooLarge = computed(() => settings.fixedSize && settings.fixedWidth * settings.fixedHeight > MAX_PIXELS);

let controller: AbortController | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Encodes the JPG with the quality of the slider; null while there is no image */
let update: (() => Promise<void>) | null = null;

/** Copies the part around a frame in the middle */
function cut(canvas: OffscreenCanvas, cells: Rect[], { cols, rows }: Settings, part: OffscreenCanvas) {
    const cell = cells[Math.floor(rows / 2) * cols + Math.floor(cols / 2)] ?? cells[0]!;
    const width = (part.width = Math.min(PART.width, canvas.width));
    const height = (part.height = Math.min(PART.height, canvas.height));
    const start = (middle: number, length: number, whole: number) =>
        Math.floor(Math.min(whole - length, Math.max(0, middle - length / 2)) / BLOCK) * BLOCK;
    const x = start(cell.x + cell.w / 2, width, canvas.width);
    const y = start(cell.y + cell.h / 2, height, canvas.height);
    part.getContext('2d')!.drawImage(canvas, x, y, width, height, 0, 0, width, height);
}

/**
 * Shows the image, and keeps it up to date until `signal` is aborted or something fails. `known`: measured sizes of the
 * JPG by its quality, to which new ones are added.
 */
async function show(
    { canvas, cells }: Awaited<ReturnType<typeof drawSheet>>,
    s: Settings,
    known: Record<number, number>,
    signal: AbortSignal
): Promise<void> {
    const urls = new Set<string>();
    const revoke = (url: string) => {
        urls.delete(url);
        URL.revokeObjectURL(url);
    };
    const part = new OffscreenCanvas(1, 1);
    /** Encodings of the whole image, one after another, because each needs a lot of memory */
    let queue = Promise.resolve();
    let over = false;
    const release = () => {
        over = true;
        canvas.width = canvas.height = part.width = part.height = 0;
        urls.forEach(revoke);
    };
    signal.addEventListener('abort', release);
    try {
        const side = async (format: 'jpg' | 'png', q: number) => {
            const blob = await encode(part, format, q);
            if (over) throw new Error('closed');
            const url = URL.createObjectURL(blob);
            urls.add(url);
            return { url, quality: q, size: (format === 'jpg' && known[q]) || null };
        };
        signal.throwIfAborted();
        cut(canvas, cells, s, part);
        const original = await side('png', 100);
        let jpg = await side('jpg', quality.value);
        const publish = () => (state.value = { kind: 'shown', original, jpg });
        publish();

        const failure = new Promise<never>((_, reject) => {
            const fail = (error: unknown) => {
                over = true;
                reject(error);
            };
            const measure = (format: 'jpg' | 'png', one: typeof jpg) => {
                const job = async () => {
                    if (over || one.size !== null || (one !== jpg && one !== original)) return;
                    const { size } = await encodeSheet(canvas, format, one.quality);
                    if (over) return;
                    if (format === 'jpg') known[one.quality] = size;
                    // The slider can have left and come back in the meantime
                    const now = format === 'jpg' ? jpg : original;
                    if (now.quality === one.quality) now.size = size;
                    publish();
                };
                queue = queue.then(job).catch(fail);
            };
            let requests = 0;
            update = async () => {
                const request = ++requests;
                if (quality.value === jpg.quality) return;
                try {
                    const next = await side('jpg', quality.value);
                    if (request !== requests) return revoke(next.url);
                    const { url } = jpg;
                    jpg = next;
                    publish();
                    revoke(url);
                    measure('jpg', jpg);
                } catch (error) {
                    fail(error);
                }
            };
            measure('jpg', jpg);
            measure('png', original);
            // The slider can have been moved in the meantime
            void update();
        });
        await abortable(failure, signal);
    } finally {
        update = null;
        release();
        await queue;
    }
}

async function open(): Promise<void> {
    const video = current.value;
    if (!video?.info || video.error) return;
    const { signal } = (controller = new AbortController());
    const image = snapshot(video);
    const { v, s, locale } = image;
    const before = look.value;
    quality.value = s.quality;
    const progress = (done: number) => {
        if (!signal.aborted) state.value = { kind: 'drawing', done, count: s.cols * s.rows };
    };
    progress(0);
    try {
        await alone(signal, async () => {
            const sheet = await drawWith(image.pictures, signal, (assets) =>
                drawSheet(engine, v, s, assets, locale, progress, signal)
            );
            // Frames that the preview has not decided yet can be other ones when the image is saved
            const lasting = image.final && look.value === before;
            await show(sheet, s, lasting ? sizes.value : {}, signal);
        });
    } catch (error) {
        if (!signal.aborted) state.value = { kind: 'failed', error: imageError(error), video: video.file.name };
    }
}

function close() {
    clearTimeout(timer);
    controller?.abort();
}

/** Moves the slider */
function choose(value: number) {
    quality.value = value;
    clearTimeout(timer);
    timer = setTimeout(() => update?.(), DELAY);
}

export function useCompare() {
    return { state, quality, size, tooLarge, open, close, choose };
}
