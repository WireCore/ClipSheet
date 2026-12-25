import { fill, nameParts } from '../core/filename';
import { bytes, clock } from '../core/format';
import type { Settings } from '../core/settings';
import type { VideoInfo } from '../engine/types';
import { lang, t } from '../i18n';
import type { SheetContent } from './sheet';

/** The texts of the sheet in the chosen language. What is switched off or not known is left out. */
export function sheetContent({ file, info }: { file: File; info: VideoInfo }, s: Settings): SheetContent {
    const fps = new Intl.NumberFormat(lang.value, { maximumFractionDigits: 2 }).format(info.fps);
    const duration = info.duration > 0 ? clock(info.duration) : '';
    const values = {
        duration,
        resolution: `${info.width} × ${info.height}`,
        codec: info.codec,
        size: bytes(info.size, lang.value),
        fps: info.fps > 0 && t('unit.fps', { value: fps }),
        audio: info.audio,
    };
    const meta = Object.entries(values).flatMap(([key, value]) =>
        value && s.meta[key as keyof typeof values] ? [{ label: t(`meta.${key}`), value }] : []
    );
    const date = new Intl.DateTimeFormat(lang.value, { dateStyle: 'medium' }).format();
    const value = s.text ? fill(s.textValue, { ...nameParts(file.name, info.duration, s), date, duration }).trim() : '';
    const text = value ? { label: s.textLabel ?? t('text.defaultName'), value } : null;
    return { name: s.meta.name ? file.name : '', meta, text };
}
