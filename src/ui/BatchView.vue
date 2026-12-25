<script setup lang="ts">
import { Alert, Badge, Button, Progress } from '@wirecore/wirelayer-vue';
import { computed, nextTick, ref, watch, watchEffect } from 'vue';
import { bytes, durationText } from '../core/format';
import { logText, resultText, stateText } from '../core/log';
import { fileKey } from '../files/intake';
import { download } from '../files/output';
import { lang, t } from '../i18n';
import { useBatch, type Job } from '../store/batch';
import { imageName } from '../store/save';
import { useVideos } from '../store/videos';
import { percent } from './controls';
import { batchTitle } from './describe';
import { focusHeading } from './focus';
import { Download, Film, Folder, Pause, Warning } from './icons';
import PageLinks from './PageLinks.vue';

const { jobs, status, problem, refused, stops, begun, target, pause, resume, cancel, changeFolder, close } = useBatch();

const active = computed(() => status.value === 'running' || status.value === 'paused');
const settings = computed(() => begun.value!.settings);
const frames = computed(() => settings.value.cols * settings.value.rows);

const title = computed(() => batchTitle(status.value));
const summary = computed(() => {
    const { cols, rows, format } = settings.value;
    const { template } = begun.value!;
    const from = template === null ? t('editor.custom') : t('batch.template', { name: template });
    return t('batch.summary', { template: from, cols, rows, count: frames.value, format: format.toUpperCase() });
});

const count = (state: Job['state']) => jobs.value.filter((job) => job.state === state).length;
/** Skipped videos do not count */
const total = computed(() => jobs.value.length - count('skipped'));
const counts = computed(() => {
    const [skipped, failed] = [count('skipped'), count('failed')];
    return [
        t('batch.counts', { done: count('saved'), count: total.value }),
        skipped && t('batch.skippedCount', { count: skipped }),
        failed && t('batch.failedCount', { count: failed }),
    ]
        .filter(Boolean)
        .join(t('template.has.separator'));
});
const progress = computed(() => {
    if (!total.value) return 100;
    const running = jobs.value.find(({ state }) => state === 'running')?.frames ?? 0;
    return Math.floor((100 * (count('saved') + count('failed') + running / frames.value)) / total.value);
});
/** Changes with every video, but not with every frame. A problem is announced by its alert. */
const announced = computed(() => {
    if (problem.value) return '';
    return status.value === 'running'
        ? counts.value
        : t('join.sentences', { first: title.value, second: counts.value });
});

const place = computed(() => {
    if (target.value.beside) return t('save.beside');
    return target.value.folder?.name ?? t('batch.downloads');
});

const { taken } = useVideos();
/** How often videos were dropped that the run does not contain */
const added = ref(0);
watch(taken, (picked) => {
    const known = new Set(jobs.value.map(({ video }) => fileKey(video)));
    if (picked.some((one) => !known.has(fileKey(one)))) added.value++;
});

const VARIANTS = { waiting: 'soft', running: 'info', saved: 'success', skipped: 'warn', failed: 'danger' } as const;
const state = (job: Job) =>
    job.state === 'running'
        ? t('batch.reading', { done: job.frames, count: frames.value })
        : stateText(job, t, !active.value);
/** Until there is a result: the name that the image is going to have */
function result(job: Job): string {
    if (job.output || job.error) return resultText(job, t);
    return active.value && job.video.info ? imageName(job.video, settings.value) : '';
}

function saveLog() {
    const now = new Date();
    const date = new Intl.DateTimeFormat(lang.value, { dateStyle: 'medium', timeStyle: 'short' }).format(now);
    const { fixedSize, fixedWidth, fixedHeight, width } = settings.value;
    const size = fixedSize
        ? t('preview.sizeFixed', { count: frames.value, width: fixedWidth, height: fixedHeight })
        : t('preview.sizeWidth', { count: frames.value, width });
    const text = logText(jobs.value, t, [date, summary.value, size, counts.value], !active.value);
    void download('clipsheet-log.txt', new Blob([text], { type: 'text/plain;charset=utf-8' }));
}

const warn = (event: BeforeUnloadEvent) => event.preventDefault();
watchEffect((onCleanup) => {
    if (!active.value) return;
    window.addEventListener('beforeunload', warn);
    onCleanup(() => window.removeEventListener('beforeunload', warn));
});

// Buttons of the run disappear at its end, one of which may have the focus
watch(active, async () => {
    const focused = document.activeElement !== document.body;
    await nextTick();
    if (focused && document.activeElement === document.body) void focusHeading();
});
</script>

<template>
    <main class="mx-auto flex w-full max-w-[1080px] flex-col gap-5 p-4 sm:px-6 sm:py-7">
        <p role="status" class="sr-only">{{ announced }}</p>
        <div class="flex flex-wrap items-end gap-4">
            <div class="flex min-w-0 flex-[1_1_320px] flex-col gap-1.5">
                <h1 tabindex="-1" class="text-[26px] leading-tight font-semibold tracking-[-0.03em] outline-none">
                    {{ title }}
                </h1>
                <p class="text-[15px] leading-normal wrap-anywhere text-muted">{{ summary }}</p>
                <div role="status" class="empty:-mt-1.5">
                    <p v-if="added && active" :key="added" class="text-pretty">{{ t('batch.added') }}</p>
                </div>
            </div>
            <div class="flex gap-2">
                <template v-if="active">
                    <Button
                        :variant="status === 'paused' ? 'primary' : 'outline'"
                        :leading-icon="status === 'paused' ? undefined : Pause"
                        @click="status === 'paused' ? resume() : pause()"
                    >
                        {{ t(status === 'paused' ? 'batch.resume' : 'batch.pause') }}
                    </Button>
                    <Button variant="text" @click="cancel">{{ t('batch.cancel') }}</Button>
                </template>
                <Button v-else @click="close">{{ t('batch.back') }}</Button>
            </div>
        </div>
        <section
            :aria-label="t('batch.progress')"
            class="flex flex-col gap-3.5 rounded-[20px] border border-line bg-card px-4 py-5 sm:px-6"
        >
            <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p class="text-lg font-semibold tracking-[-0.015em]">{{ counts }}</p>
                <span class="font-mono text-[13px] text-muted">{{ percent(progress) }}</span>
            </div>
            <Progress
                :value="progress"
                :label="t('batch.progress')"
                hide-label
                :show-value="false"
                :value-text="() => counts"
                :classes="{ range: 'transition-none' }"
            />
            <!-- A new one after every refusal, so that it is announced again -->
            <Alert v-if="problem" :key="stops" status="danger" :title="t(`${problem}.title`)">
                <p class="text-pretty">
                    {{ t(refused ? 'batch.stopped.refused' : problem.replace('save.error', 'batch.stopped')) }}
                </p>
            </Alert>
            <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span class="flex min-w-0 flex-[1_1_260px] items-center gap-2 text-muted">
                    <Folder />
                    <span class="min-w-0 wrap-anywhere">{{ t('batch.place', { folder: place }) }}</span>
                </span>
                <Button variant="outline" size="sm" :leading-icon="Download" @click="saveLog">
                    {{ t('batch.log') }}
                </Button>
                <Button
                    v-if="active && (target.beside || target.folder)"
                    variant="outline"
                    size="sm"
                    @click="changeFolder"
                >
                    {{ t('batch.changeFolder') }}
                </Button>
            </div>
        </section>
        <!-- Focusable, because on a narrow screen it can be scrolled sideways -->
        <div
            role="region"
            :aria-label="t('list.title')"
            tabindex="0"
            class="overflow-x-auto rounded-[20px] border border-line bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg"
        >
            <table class="w-full min-w-[820px] table-fixed border-separate border-spacing-0 text-start">
                <thead>
                    <tr
                        class="text-xs text-muted *:border-b *:border-line *:px-4 *:py-2.5 *:text-start *:font-semibold"
                    >
                        <th scope="col" class="w-[31%]">{{ t('batch.video') }}</th>
                        <th scope="col" class="w-[11%]">{{ t('batch.duration') }}</th>
                        <th scope="col" class="w-[11%]">{{ t('batch.size') }}</th>
                        <th scope="col" class="w-[18%]">{{ t('batch.state') }}</th>
                        <th scope="col" class="w-[29%]">{{ t('batch.preview') }}</th>
                    </tr>
                </thead>
                <tbody>
                    <!-- Hundreds of rows, of which one changes with every frame -->
                    <tr
                        v-for="(job, i) in jobs"
                        :key="i"
                        v-memo="[job.state, job.frames, job.output, job.video.info, job.video.thumb, active, lang]"
                        class="*:border-b *:border-line *:px-4 *:py-[11px] *:text-start last:*:border-b-0"
                    >
                        <th scope="row" class="font-medium">
                            <span class="flex items-center gap-3">
                                <span
                                    class="flex h-9 w-16 shrink-0 items-center justify-center overflow-hidden rounded bg-line"
                                    :class="job.state === 'skipped' ? 'text-warn' : 'text-muted'"
                                >
                                    <Warning v-if="job.state === 'skipped'" />
                                    <img
                                        v-else-if="job.video.thumb"
                                        :src="job.video.thumb"
                                        alt=""
                                        class="size-full object-cover"
                                    />
                                    <Film v-else />
                                </span>
                                <bdi class="min-w-0 wrap-anywhere">{{ job.video.file.name }}</bdi>
                            </span>
                        </th>
                        <td class="font-mono text-[13px] text-muted">
                            {{ job.video.info?.duration ? durationText(job.video.info.duration) : '' }}
                        </td>
                        <td class="font-mono text-[13px] text-muted">
                            <bdi>{{ bytes(job.video.file.size, lang) }}</bdi>
                        </td>
                        <td>
                            <Badge :variant="VARIANTS[job.state]">{{ state(job) }}</Badge>
                        </td>
                        <td class="wrap-anywhere" :class="{ 'text-muted': !job.error }">
                            <bdi>{{ result(job) }}</bdi>
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>
        <div class="flex flex-col gap-1 text-[13px] leading-normal text-pretty text-muted">
            <p>{{ t('batch.folderHint') }}</p>
            <p>{{ t('batch.logHint') }}</p>
        </div>
        <PageLinks />
    </main>
</template>
