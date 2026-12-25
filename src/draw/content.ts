import { fill, INVISIBLE, nameParts } from '../core/filename';
import { bytes, durationText } from '../core/format';
import type { Settings } from '../core/settings';
import type { VideoInfo } from '../engine/types';
import { lang, t } from '../i18n';
import type { SheetContent } from './sheet';

/** The texts of the sheet in the language `locale`. What is switched off or not known is left out. */
export function sheetContent(
    { file, info }: { file: File; info: VideoInfo },
    s: Settings,
    locale = lang.value
): SheetContent {
    const fps = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(info.fps);
    const duration = info.duration > 0 ? durationText(info.duration) : '';
    const values = {
        duration,
        resolution: `${info.width} × ${info.height}`,
        codec: info.codec,
        size: bytes(info.size, locale),
        fps: info.fps > 0 && t('unit.fps', { value: fps }, locale),
        audio: info.audio,
    };
    const meta = Object.entries(values).flatMap(([key, value]) =>
        value && s.meta[key as keyof typeof values] ? [{ label: t(`meta.${key}`, {}, locale), value }] : []
    );
    // The direction marks of an Arabic date would turn it around next to Latin text
    const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format().replace(INVISIBLE, '');
    const value = s.text ? fill(s.textValue, { ...nameParts(file.name, info.duration, s), date, duration }).trim() : '';
    const text = value ? { label: s.textLabel ?? t('text.defaultName', {}, locale), value } : null;
    return { name: s.meta.name ? file.name : '', meta, text };
}
