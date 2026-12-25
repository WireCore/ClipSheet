import type { Template } from '../core/templates';
import { lang, t } from '../i18n';
import type { Status } from '../store/batch';

export function batchTitle(status: Status): string {
    if (status === 'paused') return t('batch.titlePaused');
    if (status === 'done') return t('batch.titleDone');
    return t(status === 'cancelled' ? 'save.cancelled' : 'batch.title');
}

/** What is special about a template of the user, or else what it writes on the sheet; and the format */
export function describe({ settings: s, image, logo }: Template): string {
    const special = [
        s.logo && logo && 'logo',
        s.image && image && 'image',
        s.radius && 'radius',
        s.border && 'border',
        s.text && 'text',
    ].filter(Boolean);
    const labels =
        s.stamp || s.header ? [s.stamp ? 'stamp' : 'noStamp', s.header ? 'header' : 'noHeader'] : ['noLabels'];
    const parts = (special.length ? special : labels).map((part) => t(`template.has.${part}`));
    const text = [...parts, s.format.toUpperCase()].join(t('template.has.separator'));
    const [first = ''] = text;
    return first.toLocaleUpperCase(lang.value) + text.slice(first.length);
}
