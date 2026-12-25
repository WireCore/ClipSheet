import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { codecName } from './codecs';
import type { Reader } from './types';

/** Reads with the browser's own decoders (WebCodecs). Any failure means: try FFmpeg. */
export async function openMediabunny(file: File, signal: AbortSignal, onProgress: () => void): Promise<Reader> {
    const source = new BlobSource(file, {
        // Failed reading ahead: the read that needs the data fails as well
        handleUnhandledError: () => {},
    });
    source.on('read', onProgress);
    const input = new Input({ source, formats: ALL_FORMATS });
    const close = () => input.dispose();
    // Also cancels whatever is being read or decoded at that moment
    signal.addEventListener('abort', close);
    try {
        const track = await input.getPrimaryVideoTrack();
        const codec = await track?.getCodec();
        if (!track || !codec || !(await track.canDecode())) throw new Error('not supported by the browser');

        // Frames before 0 are not meant to be shown
        const start = Math.max(0, await track.getFirstTimestamp());
        const end = (await track.getDurationFromMetadata()) ?? (await track.computeDuration());
        const rate = await track.computeFrameRateMetrics({ targetPacketCount: 60 });
        const audio = await input.getPrimaryAudioTrack();
        const audioCodec = audio && ((await audio.getCodec()) ?? String(await audio.getInternalCodecId()));

        return {
            info: {
                duration: Math.max(0, end - start),
                width: Math.round(await track.getDisplayWidth()),
                height: Math.round(await track.getDisplayHeight()),
                codec: codecName(codec),
                fps: rate.probedPacketCount > 1 ? rate.bestGuessFrameRate : 0,
                audio: audioCodec && codecName(audioCodec),
                size: file.size,
                reader: 'mediabunny',
            },
            async *canvases(times, width, height) {
                const sink = new CanvasSink(track, { width, height, fit: 'fill', poolSize: 1 });
                for await (const frame of sink.canvasesAtTimestamps(times.map((time) => start + time))) {
                    if (!frame) throw new Error('no frame');
                    yield frame.canvas as OffscreenCanvas; // there is no other kind in a worker
                }
            },
            close,
        };
    } catch (error) {
        close();
        throw error;
    }
}
