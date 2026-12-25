import type { Translate } from '../i18n';
import type { Job } from '../store/batch';

/** `over`: the run has ended, so nothing waits any more */
export function stateText({ state }: Pick<Job, 'state'>, t: Translate, over: boolean): string {
    if (state === 'skipped') return t('batch.unreadable');
    return t(`batch.${state === 'waiting' && over ? 'notSaved' : state}`);
}

/** The name of the saved image, or why there is none */
export function resultText({ state, output, error }: Pick<Job, 'state' | 'output' | 'error'>, t: Translate): string {
    if (!error) return output ?? '';
    // Only errors of reading have short texts. A missing part can also be a font, and then the video was read.
    if (!error.startsWith('error.') || (error === 'error.module' && state === 'failed')) return t(`${error}.title`);
    return t(`${error}.${state === 'skipped' ? 'skipped' : 'short'}`);
}

/** A name can contain line breaks */
const oneLine = (text: string) => text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ');

/** One line for every video, below the lines of `head`. Contains file names and errors, but never a folder. */
export function logText(jobs: Job[], t: Translate, head: string[] = [], over = true): string {
    const lines = jobs.map((job) => {
        const result = resultText(job, t);
        // "Skipped, ..." says it already
        const state = job.state === 'skipped' ? '' : stateText(job, t, over);
        const value = [state, result].filter(Boolean).join(t('template.has.separator'));
        return t('join.pair', { label: job.video.file.name, value });
    });
    return (
        [t('batch.logTitle'), ...head, ...lines]
            .map(oneLine)
            .toSpliced(1 + head.length, 0, '')
            .join('\n') + '\n'
    );
}
