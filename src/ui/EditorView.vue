<script lang="ts">
/** Outlives this view, which a run of many videos replaces */
const tab = ref('grid');
</script>

<script setup lang="ts">
import { Tabs, TabsContent, TabsList, TabsTrigger, useElementSize } from '@wirecore/wirelayer-vue';
import { computed, nextTick, onUnmounted, ref, watch } from 'vue';
import { t } from '../i18n';
import { useSettings } from '../store/settings';
import { useVideos } from '../store/videos';
import PresetDialog from './dialogs/PresetDialog.vue';
import { focusHeading } from './focus';
import FrameBar from './FrameBar.vue';
import { useMedia } from './media';
import ModuleNotice from './ModuleNotice.vue';
import SaveArea from './SaveArea.vue';
import SheetPreview from './SheetPreview.vue';
import GridTab from './tabs/GridTab.vue';
import LookTab from './tabs/LookTab.vue';
import SaveTab from './tabs/SaveTab.vue';
import TextTab from './tabs/TextTab.vue';
import UnreadablePanel from './UnreadablePanel.vue';
import VideoList from './VideoList.vue';

const { settings } = useSettings();
const { current, times, reading, progress, moduleLoading, move, reset } = useVideos();

const count = computed(() => settings.cols * settings.rows);
const size = computed(() =>
    settings.fixedSize
        ? t('preview.sizeFixed', { count: count.value, width: settings.fixedWidth, height: settings.fixedHeight })
        : t('preview.sizeWidth', { count: count.value, width: settings.width })
);
const state = computed(() => {
    const error = current.value?.error;
    if (error) return t(`error.${error}.title`);
    return reading.value ? t('preview.reading') : '';
});

/** The breakpoint `wide`: list, preview and settings side by side; otherwise the list comes last, also for Tab */
const wide = useMedia('(min-width: 69rem)');
/** Narrow: notices lie at the lower edge of the window instead of moving the controls below the preview */
const noticesBelow = useMedia('(width < 69rem) and (height >= 30rem)');
// What moves within the page loses the focus
watch([wide, noticesBelow], async () => {
    const focused = document.activeElement;
    await nextTick();
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
});

const { ref: notices, height: noticesHeight } = useElementSize();
const { ref: main, height: mainHeight } = useElementSize();
const page = document.documentElement.style;
/** What has the focus must not lie below the notices */
function uncover(focused: Element) {
    const { height, top } = document.getElementById('notices')!.getBoundingClientRect();
    const place = focused.getBoundingClientRect();
    if (height && place.top < innerHeight && place.bottom > top) focused.scrollIntoView({ block: 'nearest' });
}
// A preview that changes its size moves the settings below it, sometimes only after the notice
watch([noticesHeight, mainHeight], () => {
    page.scrollPaddingBottom = `${document.getElementById('notices')!.offsetHeight}px`;
    // Only in the settings, which bring up warnings; after a choice in the list the page is on its way to the preview
    if (document.activeElement?.closest('aside')) uncover(document.activeElement);
});
/** Firefox does not scroll for what is partly visible. A click must not move what is being clicked. */
function onFocus({ target }: FocusEvent) {
    if (target instanceof Element && target.matches(':focus-visible') && !target.closest('#notices')) uncover(target);
}
onUnmounted(() => page.removeProperty('scroll-padding-bottom'));

/** In the narrow layout the preview is far above the list */
async function showPreview() {
    if (wide.value) return;
    // On the way the browser would keep the list in place while the preview changes, and miss the target
    page.setProperty('overflow-anchor', 'none');
    const release = () => page.removeProperty('overflow-anchor');
    window.addEventListener('scrollend', release, { once: true });
    // It does not come if the preview is in its place already
    setTimeout(release, 1000);
    await nextTick();
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.querySelector('main')?.scrollIntoView({ behavior: still ? 'auto' : 'smooth' });
}

const problem = ref<'tooLarge' | 'tooTight' | null>(null);
/** Why the image cannot be saved */
const locked = computed(() => {
    if (current.value?.error) return t('save.lockedUnreadable');
    if (!current.value?.info) return t('save.lockedReading');
    return problem.value ? t(`preview.${problem.value}.title`) : '';
});
const frame = ref<number | null>(null);
watch([() => current.value?.id, count], () => (frame.value = null));
async function closeFrame() {
    const id = `frame-${frame.value}`;
    frame.value = null;
    await nextTick();
    document.getElementById(id)?.focus();
}

const noticeDismissed = ref(false);
const noticeShown = computed(() => {
    const slow = current.value?.info?.reader === 'ffmpeg' || moduleLoading.value;
    return slow && !noticeDismissed.value;
});
function dismissNotice() {
    noticeDismissed.value = true;
    void focusHeading();
}
</script>

<template>
    <div class="flex flex-1 flex-col wide:h-[calc(100dvh-3.5rem)] wide:flex-none wide:flex-row" @focusin="onFocus">
        <Teleport defer to="#list-below" :disabled="wide"><VideoList @choose="showPreview" /></Teleport>
        <main
            :ref="main"
            class="flex min-w-0 flex-col gap-4 bg-bg-2 p-4 sm:px-6 sm:py-5 wide:flex-1 wide:overflow-y-auto"
        >
            <p role="status" class="sr-only">{{ state }}</p>
            <UnreadablePanel v-if="current?.error" :video="current" :error="current.error" />
            <template v-else-if="current">
                <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <h1
                        tabindex="-1"
                        class="min-w-0 flex-[1_1_120px] text-lg font-semibold tracking-[-0.015em] outline-none"
                    >
                        {{ t('preview.title') }}
                    </h1>
                    <span class="text-[13px] text-muted">{{ size }}</span>
                </div>
                <Teleport defer to="#notices" :disabled="!noticesBelow">
                    <ModuleNotice v-if="noticeShown" :progress="reading ? progress : null" @dismiss="dismissNotice" />
                </Teleport>
                <SheetPreview
                    v-model="frame"
                    v-model:problem="problem"
                    :notices-below="noticesBelow"
                    :file="current.file"
                    :info="current.info"
                >
                    <FrameBar
                        v-if="frame !== null"
                        :index="frame"
                        :count="count"
                        :time="times[frame] ?? 0"
                        @move="(seconds) => move(frame!, seconds)"
                        @reset="reset(frame)"
                        @close="closeFrame"
                    />
                    <!-- One on top of the other, because one of them may need two lines -->
                    <p v-else class="grid text-center text-[13px] text-muted *:[grid-area:1/1]" :aria-hidden="reading">
                        <span :class="{ invisible: !reading }">{{ t('preview.reading') }}</span>
                        <span :class="{ invisible: reading }">{{ t('preview.hint') }}</span>
                    </p>
                </SheetPreview>
            </template>
        </main>
        <aside
            :aria-label="t('editor.settings')"
            class="flex shrink-0 flex-col border-line bg-card max-wide:border-t wide:w-[344px] wide:border-s"
        >
            <div class="flex flex-col gap-4 px-5 py-4 wide:min-h-0 wide:flex-1 wide:overflow-y-auto">
                <PresetDialog />
                <Tabs v-model="tab" :label="t('editor.settings')">
                    <TabsList class="justify-between gap-2!">
                        <TabsTrigger value="grid">{{ t('tab.grid') }}</TabsTrigger>
                        <TabsTrigger value="text">{{ t('tab.text') }}</TabsTrigger>
                        <TabsTrigger value="look">{{ t('tab.look') }}</TabsTrigger>
                        <TabsTrigger value="save">{{ t('tab.save') }}</TabsTrigger>
                    </TabsList>
                    <TabsContent value="grid"><GridTab /></TabsContent>
                    <TabsContent value="text"><TextTab /></TabsContent>
                    <TabsContent value="look"><LookTab /></TabsContent>
                    <TabsContent value="save"><SaveTab :locked="locked" /></TabsContent>
                </Tabs>
            </div>
            <SaveArea :locked="locked" />
        </aside>
        <div id="list-below" class="contents" />
        <div
            id="notices"
            :ref="notices"
            class="sticky bottom-0 z-10 flex max-h-[50dvh] flex-col gap-2 overflow-y-auto *:shrink-0 has-[*]:p-3 has-[*]:drop-shadow-lg wide:hidden"
        />
    </div>
</template>
