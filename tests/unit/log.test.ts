import { expect, test } from 'vitest';
import { logText } from '../../src/core/log';
import { t } from '../../src/i18n';
import type { Job } from '../../src/store/batch';
import type { Video } from '../../src/store/videos';

const job = (name: string, patch: Partial<Job>): Job => ({
    video: { file: new File([], name), path: ['Secret'] } as unknown as Video,
    state: 'waiting',
    frames: 0,
    output: null,
    error: null,
    ...patch,
});

test('one line for every video', () => {
    const jobs = [
        job('a\nb.mp4', { state: 'saved', output: 'a_b.jpg' }),
        job('c.mp4', { state: 'failed', error: 'save.error.write' }),
        job('d.mp4', { state: 'failed', error: 'preview.tooLarge' }),
        job('e.mp4', { state: 'failed', error: 'error.crashed' }),
        job('f.mp4', { state: 'skipped', error: 'error.unsupported' }),
        job('g.mp4', {}),
    ];
    const lines = (over: boolean) => logText(jobs, t, ['x', 'y'], over).split('\n');
    expect(lines(true)).toEqual([
        'ClipSheet log',
        'x',
        'y',
        '',
        'a b.mp4: Saved, a_b.jpg',
        `c.mp4: Failed, ${t('save.error.write.title')}`,
        `d.mp4: Failed, ${t('preview.tooLarge.title')}`,
        'e.mp4: Failed, Not readable, reading stopped',
        'f.mp4: Skipped, the format is unknown',
        'g.mp4: Not saved',
        '',
    ]);
    expect(lines(false)).toContain('g.mp4: Waiting');
    expect(lines(true).join()).not.toContain('Secret');
});
