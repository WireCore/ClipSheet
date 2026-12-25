export interface VideoInfo {
    /** Seconds; 0 if unknown */
    duration: number;
    /** Display size: rotation and pixel aspect are applied */
    width: number;
    height: number;
    /** Display name such as "H.264" */
    codec: string;
    /** 0 if unknown */
    fps: number;
    /** Display name of the audio codec, null without sound */
    audio: string | null;
    /** Bytes */
    size: number;
    reader: 'mediabunny' | 'ffmpeg';
}

/**
 * - `damaged`: a known kind of file, but unreadable
 * - `unsupported`: unknown container or codec, or no video in it
 * - `gone`: the file was moved, its drive removed or the permission withdrawn
 * - `crashed`: the worker or the FFmpeg core failed or ran out of memory
 * - `timeout`: no progress for a minute
 * - `module`: a part of the app could not be downloaded, e.g. offline; the next request tries again
 */
export type ReadErrorCode = 'damaged' | 'unsupported' | 'gone' | 'crashed' | 'timeout' | 'module';

export class ReadError extends Error {
    override name = 'ReadError';
    code: ReadErrorCode;
    constructor(code: ReadErrorCode, message: string = code) {
        super(message);
        this.code = code;
    }
}

export interface FrameRequest {
    /** Seconds from the start of the video, in display order; times past the end give the last frame */
    times: number[];
    /** Exact size of the bitmaps, for the picture as it is displayed (rotated) */
    width: number;
    height: number;
    /** Replaces black, white and single-coloured frames by ones nearby */
    avoidBlank: boolean;
    /** `fixed[i]`: `times[i]` is never moved */
    fixed: boolean[];
    /** How far a replacement may be away, in seconds */
    reach: number;
}

export interface Frame {
    /** Position in `FrameRequest.times` */
    index: number;
    /** The time actually used */
    time: number;
    /** The receiver has to close it */
    bitmap: ImageBitmap;
}

/** Works on one request after another. Failures are `ReadError`s; an aborted request rejects with the signal's reason. */
export interface Engine {
    probe(file: File, signal?: AbortSignal): Promise<VideoInfo>;
    /**
     * Yields the frames in any order. The next frame is only read when it is asked for. Other requests wait until the
     * generator is finished, left (`for await` does that) or aborted.
     */
    frames(file: File, request: FrameRequest, signal?: AbortSignal): AsyncGenerator<Frame>;
    /** `loading`: the FFmpeg core is being fetched, `ready`: it can be used. If that fails, the request says so. */
    onModule(callback: (state: 'loading' | 'ready') => void): void;
}

/** An open video, inside the worker */
export interface Reader {
    info: VideoInfo;
    /** Draws the frames at `times` (ascending). A canvas is valid until the next one is asked for. */
    canvases(times: number[], width: number, height: number): AsyncGenerator<OffscreenCanvas>;
    close(): void;
}

export type Request = { type: 'probe'; file: File } | { type: 'frames'; file: File; request: FrameRequest };
/** Each request and each `next` is answered by exactly one `value`, `done` or `error` */
export type ToWorker =
    | Request
    | { type: 'next' }
    | { type: 'cancel' }
    /** The FFmpeg core or its address, before everything else and without an answer */
    | { type: 'wasm'; wasm: WebAssembly.Module | string };
export type FromWorker =
    | { type: 'started' }
    | { type: 'progress' }
    | { type: 'module'; state: 'loading' | 'ready' }
    /** The compiled FFmpeg core, for the next worker */
    | { type: 'wasm'; wasm: WebAssembly.Module }
    | { type: 'value'; value: VideoInfo | Frame }
    | { type: 'done' }
    | { type: 'error'; code: ReadErrorCode; message: string };
