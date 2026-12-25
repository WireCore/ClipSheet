<script setup lang="ts">
import { LocaleProvider } from '@wirecore/wirelayer-vue';
import { onMounted, onUnmounted, watch } from 'vue';
import { fromDrop } from './files/intake';
import { lang } from './i18n';
import { useVideos } from './store/videos';
import AppHeader from './ui/AppHeader.vue';
import EditorView from './ui/EditorView.vue';
import { focusHeading } from './ui/focus';
import StartView from './ui/StartView.vue';

const { list, take } = useVideos();

watch(() => list.value.length > 0, focusHeading);

// On the whole window: anywhere else the browser would leave the page and open the dropped video
const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files');
const allow = (event: DragEvent) => {
    if (hasFiles(event)) event.preventDefault();
};
const drop = (event: DragEvent) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    void take(fromDrop(event));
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
            <EditorView v-if="list.length" />
            <StartView v-else />
        </div>
    </LocaleProvider>
</template>
