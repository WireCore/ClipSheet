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
