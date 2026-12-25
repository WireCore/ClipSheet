import { afterEach, expect, test, vi } from 'vitest';
import { logText, stateText } from '../../src/core/log';
import { setLang, t } from '../../src/i18n';
import type { Job, JobState } from '../../src/store/batch';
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
        job('m.mp4', { state: 'failed', error: 'error.module' }),
        job('n.mp4', { state: 'skipped', error: 'error.module' }),
        job('f.mp4', { state: 'skipped', error: 'error.unsupported' }),
        job('g.mp4', {}),
        job('h.mp4', { state: 'running', frames: 3 }),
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
        'm.mp4: Failed, A part of ClipSheet did not load',
        'n.mp4: Skipped, a part of the app did not load',
        'f.mp4: Skipped, the format is unknown',
        'g.mp4: Not saved',
        'h.mp4: Saving',
        '',
    ]);
    expect(lines(false)).toContain('g.mp4: Waiting');
    expect(lines(true).join()).not.toContain('Secret');
});

afterEach(() => vi.unstubAllGlobals());

test.each([
    ['fr', 'a.mp4\u00a0: Enregistré, a.jpg'],
    ['zh-CN', 'a.mp4：已保存，a.jpg'],
] as const)('a line has the punctuation of its language: %s', async (locale, line) => {
    vi.stubGlobal('document', { documentElement: {} });
    await setLang(locale);
    expect(logText([job('a.mp4', { state: 'saved', output: 'a.jpg' })], t).split('\n')).toContain(line);
});

test.each(['de', 'en'] as const)('every state has a text: %s', async (locale) => {
    vi.stubGlobal('document', { documentElement: {} });
    await setLang(locale);
    const states: Record<JobState, true> = { waiting: true, running: true, saved: true, skipped: true, failed: true };
    for (const state of Object.keys(states) as JobState[])
        for (const over of [true, false]) expect(stateText({ state }, t, over)).not.toMatch(/^$|batch\./);
});
