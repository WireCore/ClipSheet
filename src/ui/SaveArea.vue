<script setup lang="ts">
import { Alert, Button, Progress } from '@wirecore/wirelayer-vue';
import { computed, nextTick, ref, watch } from 'vue';
import { t } from '../i18n';
import { useBatch } from '../store/batch';
import { useSave } from '../store/save';
import { useVideos } from '../store/videos';
import { focusHeading } from './focus';
import { Download } from './icons';

/** `locked`: why the sheet cannot be saved, or '' */
const props = defineProps<{ locked: string }>();
const { state, save, cancel, dismiss } = useSave();
const { start } = useBatch();
const { list } = useVideos();

const readable = computed(() => list.value.filter(({ error }) => !error).length);

/** They all keep their place, so that nothing around them moves */
const reasons = computed(() =>
    ['save.lockedReading', 'save.lockedUnreadable', 'preview.tooLarge.title', 'preview.tooTight.title'].map((key) =>
        t(key)
    )
);
const locked = computed(() => (state.value?.kind === 'running' ? '' : props.locked));

const result = computed(() => {
    const now = state.value;
    if (now?.kind === 'saved')
        return { title: t(now.download ? 'save.downloaded' : 'save.saved', { count: now.count, name: now.name }) };
    if (now?.kind === 'cancelled') return { title: t('save.cancelled') };
    if (now?.kind === 'failed')
        return { title: t(`${now.error}.title`), text: t(`${now.error}.text`, { name: now.video }) };
    return null;
});
const written = computed(() => {
    const now = state.value;
    return now && 'written' in now && now.written ? t('save.written', { count: now.written }) : '';
});
/** Errors are announced by their alert */
const announced = computed(() => {
    const now = state.value;
    if (now?.kind === 'running') return t('save.running', { name: now.video });
    if (!result.value || now?.kind === 'failed') return '';
    const { title } = result.value;
    return written.value ? t('join.sentences', { first: title, second: written.value }) : title;
});

const progress = computed(() => {
    const now = state.value;
    if (now?.kind !== 'running') return '';
    return t('batch.reading', { done: now.done, count: now.count });
});

const root = ref<HTMLElement>();
// The focused button to cancel or to close the message disappears, and saving may be locked by now
watch(
    () => state.value?.kind,
    async () => {
        if (!root.value?.contains(document.activeElement)) return;
        await nextTick();
        const button = root.value?.querySelector<HTMLButtonElement>('[data-save]:enabled');
        if (button) button.focus();
        else void focusHeading();
    }
);
</script>

<template>
    <div ref="root" class="flex shrink-0 flex-col gap-3 border-t border-line px-5 pt-4 pb-2.5">
        <p role="status" class="sr-only">{{ announced }}</p>
        <div v-if="state?.kind === 'running'" class="flex items-end gap-3">
            <div class="min-w-0 flex-1">
                <p class="mb-1.5 truncate text-[13px] text-muted">{{ t('save.running', { name: state.video }) }}</p>
                <Progress
                    :value="state.done"
                    :max="state.count"
                    :label="t('batch.progress')"
                    hide-label
                    :value-text="() => progress"
                    :classes="{ range: 'transition-none' }"
                />
            </div>
            <Button variant="outline" size="sm" @click="cancel">{{ t('batch.cancel') }}</Button>
        </div>
        <Alert
            v-else-if="result"
            :status="state?.kind === 'saved' ? 'success' : state?.kind === 'failed' ? 'danger' : 'neutral'"
            :title="result.title"
            :aria-live="state?.kind === 'failed' ? undefined : 'off'"
            dismissible
            :dismiss-label="t('save.dismiss')"
            class="wrap-anywhere"
            @dismiss="dismiss"
        >
            <p v-if="result.text" class="text-pretty">{{ result.text }}</p>
            <p v-if="written">{{ written }}</p>
        </Alert>
        <Button
            data-save
            class="h-11! w-full text-[15px]!"
            :leading-icon="Download"
            :loading="state?.kind === 'running'"
            :disabled="!!locked"
            :aria-describedby="locked ? 'save-locked' : undefined"
            @click="save"
        >
            {{ t('editor.save') }}
        </Button>
        <Button
            v-if="list.length > 1"
            variant="outline"
            class="h-11! w-full text-[15px]!"
            :disabled="!readable || state?.kind === 'running'"
            @click="start(list)"
        >
            {{ t('editor.saveAll', { count: readable }) }}
        </Button>
        <p class="grid text-center text-[13px] leading-normal text-pretty text-muted *:[grid-area:1/1]">
            <span
                v-for="reason in reasons"
                :id="reason === locked ? 'save-locked' : undefined"
                :key="reason"
                :class="{ invisible: reason !== locked }"
            >
                {{ reason }}
            </span>
        </p>
    </div>
</template>
