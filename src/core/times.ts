import type { FrameRequest, VideoInfo } from '../engine/types';
import type { Settings } from './settings';

/** The time of every cell, row by row: the middle of its part of the video, or the one chosen by hand */
export function frameTimes(
    duration: number,
    s: Pick<Settings, 'cols' | 'rows' | 'skipStart' | 'skipEnd'>,
    overrides: Record<number, number>
): number[] {
    const end = Number.isFinite(duration) && duration > 0 ? duration : 0;
    const count = s.cols * s.rows;
    let start = s.skipStart;
    let range = end - s.skipStart - s.skipEnd;
    if (range <= 0) [start, range] = [0, end];
    return Array.from({ length: count }, (_, i) => {
        const chosen = overrides[i];
        const time = Number.isFinite(chosen) ? chosen! : start + (range * (i + 0.5)) / count;
        return Math.min(end, Math.max(0, time));
    });
}

/** What preview and export ask for, so that both show the same frames. `zoom` makes the pictures smaller. */
export function frameRequest(
    { duration, width, height }: VideoInfo,
    s: Pick<Settings, 'cols' | 'rows' | 'skipStart' | 'skipEnd' | 'avoidBlank'>,
    overrides: Record<number, number>,
    zoom: number
): FrameRequest {
    const { cols, rows, skipStart, skipEnd, avoidBlank } = s;
    const times = frameTimes(duration, s, overrides);
    // The distance in a grid with twice the frames: a replacement stays in its own part of the video
    const [a, b] = frameTimes(duration, { cols, rows: 2 * rows, skipStart, skipEnd }, {}) as [number, number];
    return {
        times,
        width: Math.max(1, Math.round(width * zoom)),
        height: Math.max(1, Math.round(height * zoom)),
        avoidBlank,
        fixed: times.map((_, i) => i in overrides),
        reach: b - a,
    };
}
