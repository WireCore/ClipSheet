/** The low-level interface of the core. tools/ffmpeg/shim.c describes the functions and the error codes. */
export interface FFmpegCore {
    _cs_open(size: number): number;
    _cs_info(): number;
    _cs_frame(seconds: number, width: number, height: number): number;
    _cs_close(): void;
    UTF8ToString(pointer: number): string;
    /** Replaced when the memory grows, so read it again after every call */
    HEAPU8: Uint8Array;
    /** What `read` threw during the last cs_open or cs_frame, otherwise null */
    readError: unknown;
}

export default function createCore(options: {
    /** Synchronous. May return fewer bytes than asked for; 0 bytes mean the end of the file. */
    read(offset: number, length: number): Uint8Array;
}): Promise<FFmpegCore>;
