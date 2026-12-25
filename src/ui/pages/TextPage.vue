<script setup lang="ts">
import { computed } from 'vue';
import { t } from '../../i18n';
import { useBatch } from '../../store/batch';
import { useSave } from '../../store/save';
import { batchTitle } from '../describe';
import { Back } from '../icons';
import PageLinks from '../PageLinks.vue';

defineProps<{ title: string; intro: string }>();

const { status, problem, jobs } = useBatch();
const { state } = useSave();
/** What went wrong with saving, which goes on while this page is open */
const trouble = computed(() => {
    if (status.value === 'idle') return state.value?.kind === 'failed' ? t(`${state.value.error}.title`) : '';
    const first = batchTitle(status.value);
    if (problem.value) return t('join.sentences', { first, second: t(`${problem.value}.title`) });
    const failed = jobs.value.filter((job) => job.state === 'failed').length;
    if (failed) return t('join.sentences', { first, second: t('batch.failedCount', { count: failed }) });
    return status.value === 'paused' ? first : '';
});
</script>

<template>
    <main class="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-7 p-4 sm:px-6 sm:pt-8">
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
            <a
                href="#"
                class="inline-flex min-h-7 items-center gap-1.5 rounded-sm text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg"
            >
                <Back class="rtl:-scale-x-100" />
                {{ t('batch.back') }}
            </a>
            <p role="status" class="font-medium text-warn">{{ trouble }}</p>
        </div>
        <div class="flex flex-col gap-2.5">
            <h1 tabindex="-1" class="text-[26px] leading-tight font-semibold tracking-[-0.03em] outline-none">
                {{ title }}
            </h1>
            <p class="text-[15px] leading-relaxed text-pretty text-muted">{{ intro }}</p>
        </div>
        <slot />
    </main>
    <footer class="mx-auto w-full max-w-3xl p-4 sm:px-6 sm:pb-8"><PageLinks /></footer>
</template>
