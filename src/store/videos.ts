import { computed, ref, shallowRef, watch } from 'vue';
import { frameRequest } from '../core/times';
import { THUMBNAIL, thumbnail } from '../draw/thumbnail';
import { createEngine } from '../engine/client';
import { ReadError, type FrameRequest, type ReadErrorCode, type VideoInfo } from '../engine/types';
import { byPath, fileKey, type Picked } from '../files/intake';
import { useSettings } from './settings';

export interface Video extends Picked {
    id: number;
    info: VideoInfo | null;
    error: ReadErrorCode | null;
    /** The times of swapped frames by their position in the grid */
    overrides: Record<number, number>;
    /**
     * The overrides for other numbers of frames, by that number. A position means another part of the video there, so
     * they are put aside and come back with the grid they were made for.
     */
    otherOverrides: Record<number, Video['overrides']>;
    /** Picture for the list as a data: URL; '' if there is none, null if it was not read yet */
    thumb: string | null;
}

/** Longest side of the frames in the preview */
const PREVIEW_SIZE = 480;
/** Time without further changes before frames are read again */
const DELAY = 200;

export const engine = createEngine();
const { settings } = useSettings();

const list = ref<Video[]>([]);
const current = ref<Video | null>(null);
const selected = ref(new Set<number>());
const query = ref('');
let lastId = 0;

interface PreviewFrame {
    /** Which picture this is; it is kept as long as the same one is wanted */
    key: string;
    time: number;
    bitmap: ImageBitmap;
}
/** The pictures of the chosen video by position. An outdated one stays until the new one is there. */
const frames = shallowRef<(PreviewFrame | undefined)[]>([]);

interface Wanted extends FrameRequest {
    video: number;
    keys: string[];
}
/** What the preview needs; null while the chosen video is not known or cannot be read */
const wanted = computed<Wanted | null>(() => {
    const video = current.value;
    if (!video?.info || video.error) return null;
    const zoom = Math.min(1, PREVIEW_SIZE / Math.max(video.info.width, video.info.height));
    const request = frameRequest(video.info, settings, video.overrides, zoom);
    const { times, fixed, avoidBlank, reach } = request;
    return {
        ...request,
        video: video.id,
        keys: times.map((time, i) => `${fixed[i] ? 'fixed' : avoidBlank && reach} ${time}`),
    };
});
/** The last request whose frames are all there */
const complete = shallowRef<Wanted | null>(null);

/** The time of every frame: the one really used, or the wanted one while the picture is missing */
const times = computed(() =>
    (wanted.value?.times ?? []).map((time, i) => {
        const frame = frames.value[i];
        return frame?.key === wanted.value!.keys[i] ? frame!.time : time;
    })
);

/**
 * The times that the preview shows, as overrides for the export: blank frames, judged again in another size, could be
 * replaced by other ones. null until every frame belongs to the current video and settings.
 */
export function usedTimes(): Video['overrides'] | null {
    const { keys } = wanted.value ?? { keys: null };
    if (!keys?.every((key, i) => frames.value[i]?.key === key)) return null;
    return { ...times.value };
}

const reading = computed(() => {
    const video = current.value;
    return !!video && !video.error && (!video.info || complete.value !== wanted.value);
});

/** Percent of the frames that are there */
const progress = computed(() => {
    const { keys } = wanted.value ?? { keys: [''] };
    return (100 * keys.filter((key, i) => frames.value[i]?.key === key).length) / keys.length;
});

/** The add-on for formats that the browser cannot read is being fetched for the chosen video */
const moduleLoading = ref(false);
engine.onModule((state) => (moduleLoading.value = state === 'loading' && busyWith === current.value));

function setFrame(index: number, frame: PreviewFrame) {
    const next = [...frames.value];
    next[index]?.bitmap.close();
    next[index] = frame;
    frames.value = next;
}

/** Closes the frames from `count` on */
function dropFrames(count = 0) {
    frames.value.slice(count).forEach((frame) => frame?.bitmap.close());
    frames.value = frames.value.slice(0, count);
}

// The engine does one thing after another, so there is a single loop that always does the most urgent one: the chosen
// video, then its frames, then the other videos, then their pictures. A new choice aborts it and starts another loop.

let running: AbortController | null = null;
let busyWith: Video | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let held = false;

/** Stops all of that while `job` uses the engine, which waits by itself until it is free, and goes on afterwards */
export async function holdEngine<T>(job: () => Promise<T>): Promise<T> {
    held = true;
    clearTimeout(timer);
    running?.abort();
    running = busyWith = null;
    try {
        return await job();
    } finally {
        held = false;
        void work();
    }
}

async function work() {
    clearTimeout(timer);
    if (held) return;
    running?.abort();
    const own = (running = new AbortController());
    try {
        for (let step; (step = nextStep(own.signal)); own.signal.throwIfAborted())
            // Not after an abort: the module is still being fetched, and the next request waits for it
            await step.then(() => (moduleLoading.value = false));
        running = busyWith = null;
    } catch (error) {
        if (!own.signal.aborted) throw error;
    }
}

function workLater() {
    clearTimeout(timer);
    running?.abort();
    timer = setTimeout(work, DELAY);
}

function nextStep(signal: AbortSignal): Promise<void> | null {
    const video = current.value;
    if (video && !video.error) {
        busyWith = video;
        if (!video.info) return probe(video, signal);
        if (complete.value !== wanted.value) return readFrames(video, wanted.value!, signal);
    }
    busyWith = list.value.find((v) => !v.info && !v.error) ?? null;
    if (busyWith) return probe(busyWith, signal);
    busyWith = list.value.find((v) => v.info && !v.error && v.thumb === null) ?? null;
    return busyWith && readThumbnail(busyWith, busyWith.info!, signal);
}

/** Fills in `info` or `error` */
export async function probe(video: Video, signal: AbortSignal) {
    try {
        video.info = await engine.probe(video.file, signal);
    } catch (error) {
        fail(video, error, signal);
    }
}

function fail(video: Video, error: unknown, signal: AbortSignal) {
    if (signal.aborted) throw error;
    video.error = error instanceof ReadError ? error.code : 'crashed';
}

async function readFrames(video: Video, request: Wanted, signal: AbortSignal) {
    const { keys } = request;
    dropFrames(keys.length);
    const missing = keys.flatMap((key, i) => (frames.value[i]?.key === key ? [] : [i]));
    try {
        const part = {
            ...request,
            times: missing.map((i) => request.times[i]!),
            fixed: missing.map((i) => request.fixed[i]!),
        };
        if (missing.length)
            for await (const { index, time, bitmap } of engine.frames(video.file, part, signal)) {
                if (signal.aborted) return bitmap.close();
                video.thumb ||= thumbnail(bitmap);
                const at = missing[index]!;
                setFrame(at, { key: keys[at]!, time, bitmap });
            }
        complete.value = request;
    } catch (error) {
        fail(video, error, signal);
        dropFrames();
    }
}

async function readThumbnail(video: Video, { duration, width, height }: VideoInfo, signal: AbortSignal) {
    const zoom = Math.min(1, Math.max(THUMBNAIL.width / width, THUMBNAIL.height / height));
    const request = {
        times: [duration / 10],
        width: Math.max(1, Math.round(width * zoom)),
        height: Math.max(1, Math.round(height * zoom)),
        avoidBlank: true,
        fixed: [false],
        reach: Math.min(8, duration / 10),
    };
    try {
        for await (const { bitmap } of engine.frames(video.file, request, signal)) {
            video.thumb = thumbnail(bitmap);
            bitmap.close();
        }
    } catch (error) {
        if (signal.aborted) throw error;
    }
    // Not an error of the video: that shows when it is opened
    video.thumb ??= '';
}

// Synchronous, so that nothing of the last video is left when the new one is shown
watch(
    current,
    () => {
        dropFrames();
        complete.value = null;
        moduleLoading.value = false;
        void work();
    },
    { flush: 'sync' }
);

// Another video, or one that has just been probed, is already being worked on
watch(wanted, (now, before) => {
    if (now && now.video === before?.video) workLater();
});

watch(
    () => settings.cols * settings.rows,
    (now, before) => {
        for (const video of list.value) {
            video.otherOverrides[before] = video.overrides;
            video.overrides = video.otherOverrides[now] ?? {};
        }
    },
    { flush: 'sync' }
);

function add(picked: Picked[]) {
    let again = false;
    const known = new Map(list.value.map((video) => [fileKey(video), video]));
    for (const { file, path, folder } of picked) {
        const key = fileKey({ file, path, folder });
        const video = known.get(key);
        if (!video)
            known.set(key, {
                file,
                path,
                folder,
                id: ++lastId,
                info: null,
                error: null,
                overrides: {},
                otherOverrides: {},
                thumb: null,
            });
        else {
            // Only a video from a folder can be saved beside
            video.folder ??= folder;
            if (video.error) {
                Object.assign(video, { file, info: null, error: null });
                again ||= video === current.value;
            }
        }
    }
    list.value = [...known.values()].sort(byPath);
    current.value ??= list.value[0] ?? null;
    if (!running || again) void work();
}

function remove(ids: number[]) {
    const gone = new Set(ids);
    list.value = list.value.filter((video) => !gone.has(video.id));
    if (!list.value.length) query.value = '';
    selected.value = new Set([...selected.value].filter((id) => !gone.has(id)));
    if (current.value && gone.has(current.value.id)) current.value = list.value[0] ?? null;
    else if (busyWith && gone.has(busyWith.id)) void work();
}

function retry(video: Video) {
    Object.assign(video, { info: null, error: null });
    void work();
}

/** Moves a frame of the chosen video by some seconds */
function move(index: number, seconds: number) {
    const video = current.value;
    if (!video?.info) return;
    const time = Math.min(video.info.duration, Math.max(0, times.value[index]! + seconds));
    video.overrides = { ...video.overrides, [index]: time };
}

function reset(index: number) {
    if (current.value) delete current.value.overrides[index];
}

/** Files are being chosen, or a folder is being searched for videos */
const taking = ref(false);
/** What was chosen last, also if it was in the list before */
const taken = shallowRef<Picked[]>([]);
/** The last choice contained no videos */
const nothingFound = ref(false);

/** Adds what the user chooses; gives back nothing if that is cancelled */
async function take(source: Promise<Picked[]>): Promise<Picked[]> {
    nothingFound.value = false;
    taking.value = true;
    try {
        const picked = await source;
        nothingFound.value = !picked.length;
        add(picked);
        taken.value = picked;
        return picked;
    } catch (error) {
        nothingFound.value = !(error instanceof DOMException && error.name === 'AbortError');
        return [];
    } finally {
        taking.value = false;
    }
}

export function useVideos() {
    return {
        list,
        current,
        selected,
        query,
        add,
        remove,
        take,
        taken,
        taking,
        nothingFound,
        retry,
        frames,
        times,
        reading,
        progress,
        moduleLoading,
        move,
        reset,
    };
}
