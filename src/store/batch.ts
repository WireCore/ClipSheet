import { ref, shallowRef, type Ref } from 'vue';
import type { Settings } from '../core/settings';
import type { Assets } from '../draw/sheet';
import { abortable } from '../engine/abortable';
import { LockedFile, Output } from '../files/output';
import { t } from '../i18n';
import {
    alone,
    busy,
    chooseFolder,
    copyLook,
    copyVideo,
    drawWith,
    imageError,
    outputPath,
    saveVideo,
    useSave,
    writeError,
    WriteError,
} from './save';
import { useTemplates } from './templates';
import { probe, type Video } from './videos';

export type JobState = 'waiting' | 'running' | 'saved' | 'skipped' | 'failed';
export interface Job {
    video: Video;
    state: JobState;
    /** Number of frames that were read */
    frames: number;
    /** Name of the saved image */
    output: string | null;
    /** Start of the keys of the texts */
    error: string | null;
}
export type Status = 'idle' | 'running' | 'paused' | 'done' | 'cancelled';
/** Without a folder: beside the videos, or as downloads */
interface Target {
    folder: FileSystemDirectoryHandle | null;
    beside: boolean;
}

const { state: single, folder, place, dismiss } = useSave();
const { title } = useTemplates();

const jobs = ref<Job[]>([]);
const status = ref<Status>('idle');
/** Why nothing can be written at all, as the start of the keys of the texts. The run is paused until that changes. */
const problem = ref<string | null>(null);
/** Access to the folder was refused again after the run was paused for that */
const refused = ref(false);
/** Counts every stop, because the same problem can come back at once */
const stops = ref(0);
/** What the run was started with; `template` is null for settings of the user's own */
const begun = shallowRef<{ template: string | null; settings: Settings } | null>(null);
const target = shallowRef<Target>({ folder: null, beside: false });

const DENIED = 'save.error.denied';

let controller: AbortController | null = null;
/** There while the run is paused */
let gate: { opened: Promise<void>; open(): void } | null = null;

function halt(reason: string | null) {
    status.value = 'paused';
    problem.value = reason;
    refused.value = false;
    stops.value++;
    if (gate) return;
    let open!: () => void;
    gate = { opened: new Promise((resolve) => (open = resolve)), open };
}

function deny() {
    const again = problem.value === DENIED;
    halt(DENIED);
    refused.value = again;
}

function go() {
    if (status.value !== 'paused') return;
    status.value = 'running';
    problem.value = null;
    gate?.open();
    gate = null;
}

/** Waits while the run is paused */
async function passed(signal: AbortSignal) {
    signal.throwIfAborted();
    while (gate) await abortable(gate.opened, signal);
}

/** Asks for all folders at once, because the browser only allows it for a moment after a click */
async function allowed(videos: Video[]): Promise<boolean> {
    const { folder, beside } = target.value;
    const folders = new Set(beside ? videos.map((video) => video.folder) : [folder]);
    const answers = [...folders].map(async (one) => {
        try {
            return !one || (await one.requestPermission({ mode: 'readwrite' })) === 'granted';
        } catch {
            return false;
        }
    });
    return (await Promise.all(answers)).every(Boolean);
}

/** The error if it concerns every file and not only this one */
async function blocked(error: unknown, folder: FileSystemDirectoryHandle | null): Promise<string | null> {
    if (!folder || error instanceof LockedFile) return null;
    const key = writeError(error);
    if (key === 'save.error.full' || key === 'save.error.denied') return key;
    try {
        await folder.values().next();
        return null;
    } catch {
        return 'save.error.gone';
    }
}

/** Has to be called directly in the click, because the browser asks the user for access */
async function start(videos: Video[]): Promise<void> {
    if (busy.value || !videos.length) return;
    busy.value = true;
    // The click counts for everything, however long the run takes
    const copies = videos.map(copyVideo);
    const look = copyLook();
    const template = title.value === t('editor.custom') ? null : title.value;
    const where = place.value;
    try {
        const chosen = where === 'folder' ? (folder.value ?? (await chooseFolder())) : null;
        if (where === 'folder' && !chosen) return;
        target.value = { folder: chosen, beside: where === 'beside' };
        const access = await allowed(videos);
        dismiss();
        jobs.value = videos.map((video) => ({
            video,
            state: video.error ? 'skipped' : 'waiting',
            frames: 0,
            output: null,
            error: video.error && `error.${video.error}`,
        }));
        begun.value = { template, settings: look.s };
        status.value = 'running';
        if (!access) halt(DENIED);
        await run(copies, look, (controller = new AbortController()).signal);
    } catch (error) {
        single.value = { kind: 'failed', error: writeError(error), video: '', written: 0 };
    } finally {
        busy.value = false;
    }
}

/** One video after another. The engine and the memory for a whole image are held until the end. */
async function run(copies: Video[], look: ReturnType<typeof copyLook>, signal: AbortSignal): Promise<void> {
    const { s, pictures, locale } = look;
    const list = jobs.value;
    const output = new Output(null, s);

    async function save(job: Job, v: Video, assets: Assets): Promise<string> {
        const aim = () => {
            const { folder, beside } = target.value;
            s.target = beside ? 'beside' : 'folder';
            output.target = beside ? v.folder : folder;
        };
        /** Tries again once the user has solved what concerns every file */
        const attempt = async <T>(write: () => Promise<T>): Promise<T> => {
            for (;;) {
                try {
                    return await write();
                } catch (error) {
                    signal.throwIfAborted();
                    const reason = await blocked(error, output.target);
                    signal.throwIfAborted();
                    if (!reason) throw new WriteError(error);
                    halt(reason);
                    await passed(signal);
                    aim();
                }
            }
        };
        aim();
        const files = {
            nameFor: (name: string) => attempt(() => output.nameFor(name, outputPath(v, s))),
            write: (name: string, blob: Blob) => attempt(() => output.write(name, outputPath(v, s), blob, signal)),
        };
        const onFrame = (done: number) => {
            if (!signal.aborted) job.frames = done;
            return passed(signal);
        };
        return saveVideo({ v, s, locale }, assets, files, onFrame, signal);
    }

    async function work(job: Job, v: Video, assets: Assets) {
        const { video } = job;
        job.state = 'running';
        try {
            if (!video.info && !video.error) await probe(video, signal);
            if (video.error) {
                job.state = 'skipped';
                job.error = `error.${video.error}`;
                return;
            }
            v.info = video.info;
            job.output = await save(job, v, assets);
            job.state = 'saved';
        } catch (error) {
            if (signal.aborted) throw error;
            job.state = 'failed';
            job.error = imageError(error);
        }
    }

    try {
        await alone(signal, () =>
            drawWith(pictures, signal, async (assets) => {
                for (const [i, job] of list.entries()) {
                    await passed(signal);
                    if (job.state === 'waiting') await work(job, copies[i]!, assets);
                }
            })
        );
        status.value = 'done';
    } catch (error) {
        // Cancelling does not wait for the image, but for the file: only then it is known whether it is saved
        await output.settled;
        for (const job of list) {
            if (signal.aborted) {
                if (job.state === 'running') job.state = 'waiting';
            } else if (job.state === 'waiting') Object.assign(job, { state: 'failed', error: imageError(error) });
        }
        status.value = signal.aborted ? 'cancelled' : 'done';
    }
    problem.value = gate = null;
}

/** Takes effect after the current frame */
function pause() {
    if (status.value === 'running') halt(null);
}

/** Has to be called directly in the click, because the browser may ask for access again */
async function resume() {
    if (!problem.value || (await allowed(jobs.value.map(({ video }) => video)))) go();
    // Not if the run was cancelled in the meantime
    else if (gate) deny();
}

/** For what is written from now on; a video that has been started is finished in the folder before */
async function changeFolder(): Promise<void> {
    try {
        const chosen = await chooseFolder();
        if (!chosen) return;
        target.value = { folder: chosen, beside: false };
        if (problem.value) go();
    } catch {
        // The browser did not even show the dialog
        if (gate || status.value === 'running') halt(DENIED);
    }
}

/** Back to the editor */
function close() {
    if (gate || status.value === 'running') return;
    status.value = 'idle';
    jobs.value = [];
}

export function useBatch(): {
    jobs: Ref<Job[]>;
    status: Ref<Status>;
    problem: Ref<string | null>;
    refused: Ref<boolean>;
    stops: Ref<number>;
    /** What the run was started with */
    begun: Ref<{ template: string | null; settings: Settings } | null>;
    target: Ref<Target>;
    start(videos: Video[]): Promise<void>;
    pause(): void;
    resume(): void;
    cancel(): void;
    changeFolder(): Promise<void>;
    close(): void;
} {
    return {
        jobs,
        status,
        problem,
        refused,
        stops,
        begun,
        target,
        start,
        pause,
        resume,
        cancel: () => controller?.abort(),
        changeFolder,
        close,
    };
}
