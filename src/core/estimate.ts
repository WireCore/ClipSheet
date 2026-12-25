import { cellRatio } from './layout';
import type { Settings } from './settings';

/** Roughly how many bytes the JPG will have. `aspect` is the display aspect ratio of the video. */
export function estimateJpg(s: Settings, aspect: number): number {
    const pixels = s.fixedSize ? s.fixedWidth * s.fixedHeight : (s.width ** 2 * s.rows) / s.cols / cellRatio(s, aspect);
    return pixels * (0.05 + 0.5 * (s.quality / 100) ** 4);
}
