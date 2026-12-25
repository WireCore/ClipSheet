<script setup lang="ts">
import { Button } from '@wirecore/wirelayer-vue';
import { computed } from 'vue';
import type { ReadErrorCode } from '../engine/types';
import { fileKey, pickFiles } from '../files/intake';
import { t } from '../i18n';
import { useVideos, type Video } from '../store/videos';
import { focusHeading } from './focus';
import FormatList from './FormatList.vue';
import { Film, Warning } from './icons';

const props = defineProps<{ video: Video; error: ReadErrorCode }>();
const { list, current, remove, retry, take } = useVideos();

// The texts of these errors ask to try again
const retryable = computed(() => ['crashed', 'timeout', 'module'].includes(props.error));

function drop() {
    remove([props.video.id]);
    void focusHeading();
}

function again() {
    retry(props.video);
    void focusHeading();
}

async function chooseOther() {
    const [first] = await take(pickFiles());
    if (!first) return;
    current.value = list.value.find((video) => fileKey(video) === fileKey(first)) ?? null;
    void focusHeading();
}
</script>

<template>
    <div class="flex min-h-[420px] flex-1 flex-col items-center justify-center gap-5 text-center">
        <span class="flex size-12 items-center justify-center rounded-xl bg-warn/14 text-warn">
            <Warning class="size-[22px]!" />
        </span>
        <div class="flex max-w-[480px] flex-col gap-2">
            <h1
                tabindex="-1"
                class="text-[26px] leading-tight font-semibold tracking-[-0.03em] text-balance outline-none"
            >
                {{ t(`error.${error}.title`) }}
            </h1>
            <p class="text-[15px] leading-normal text-pretty wrap-anywhere text-muted">
                {{ t(`error.${error}.text`, { name: video.file.name }) }}
            </p>
        </div>
        <div class="flex flex-wrap justify-center gap-2">
            <Button v-if="retryable" @click="again">{{ t('error.retry') }}</Button>
            <Button :variant="retryable ? 'outline' : 'primary'" @click="drop">{{ t('list.remove') }}</Button>
            <Button variant="outline" :leading-icon="Film" @click="chooseOther">{{ t('error.chooseOther') }}</Button>
        </div>
        <div class="flex flex-col items-center gap-2 pt-3">
            <p class="text-[13px] leading-normal text-pretty text-muted">{{ t('error.formats') }}</p>
            <FormatList />
        </div>
    </div>
</template>
