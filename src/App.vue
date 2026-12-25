<script setup lang="ts">
import { LocaleProvider } from '@wirecore/wirelayer-vue';
import { onMounted, onUnmounted, watch } from 'vue';
import { fromDrop } from './files/intake';
import { lang } from './i18n';
import { useBatch } from './store/batch';
import { useVideos } from './store/videos';
import AppHeader from './ui/AppHeader.vue';
import BatchView from './ui/BatchView.vue';
import EditorView from './ui/EditorView.vue';
import { focusHeading } from './ui/focus';
import StartView from './ui/StartView.vue';

const { list, take } = useVideos();
const { status } = useBatch();

watch([() => list.value.length > 0, () => status.value === 'idle'], focusHeading);

// On the whole window: the browser would leave the page and open a dropped video or link, and the list would be lost
const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files');
/** Text and links, which can only be dropped into text fields */
const intoField = ({ target }: DragEvent) => target instanceof Element && target.matches(':read-write');
const allow = (event: DragEvent) => {
    if (!hasFiles(event)) {
        if (intoField(event)) return;
        event.dataTransfer!.dropEffect = 'none';
    }
    event.preventDefault();
};
const drop = (event: DragEvent) => {
    if (!hasFiles(event) && intoField(event)) return;
    event.preventDefault();
    if (hasFiles(event)) void take(fromDrop(event));
};
onMounted(() => {
    window.addEventListener('dragover', allow);
    window.addEventListener('drop', drop);
});
onUnmounted(() => {
    window.removeEventListener('dragover', allow);
    window.removeEventListener('drop', drop);
});
</script>

<template>
    <LocaleProvider :locale="lang">
        <div class="flex min-h-dvh flex-col bg-bg font-sans text-sm leading-[1.4] text-fg">
            <AppHeader />
            <BatchView v-if="status !== 'idle'" />
            <EditorView v-else-if="list.length" />
            <StartView v-else />
        </div>
    </LocaleProvider>
</template>
