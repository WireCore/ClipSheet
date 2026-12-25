<script setup lang="ts">
import { Field, Select, Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from '@wirecore/wirelayer-vue';
import { computed, nextTick, ref, watch } from 'vue';
import { PRESETS } from '../core/presets';
import { t } from '../i18n';
import { useSettings } from '../store/settings';
import { useVideos } from '../store/videos';
import { focusHeading } from './focus';
import FrameBar from './FrameBar.vue';
import ModuleNotice from './ModuleNotice.vue';
import SaveArea from './SaveArea.vue';
import SheetPreview from './SheetPreview.vue';
import GridTab from './tabs/GridTab.vue';
import LookTab from './tabs/LookTab.vue';
import SaveTab from './tabs/SaveTab.vue';
import TextTab from './tabs/TextTab.vue';
import UnreadablePanel from './UnreadablePanel.vue';
import VideoList from './VideoList.vue';

const { settings, presetId, apply } = useSettings();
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

const main = ref<HTMLElement>();
/** In the narrow layout the preview is far above the list */
async function showPreview() {
    // The breakpoint `wide`
    if (matchMedia('(min-width: 69rem)').matches) return;
    await nextTick();
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    main.value?.scrollIntoView({ behavior: still ? 'auto' : 'smooth' });
}

const problem = ref<'tooLarge' | 'tooTight' | null>(null);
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

const presets = computed(() => PRESETS.map(({ id }) => ({ value: id, label: t(`template.${id}`) })));
</script>

<template>
    <div class="flex flex-1 flex-col wide:h-[calc(100dvh-3.5rem)] wide:flex-none wide:flex-row">
        <VideoList @choose="showPreview" />
        <main
            ref="main"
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
                <ModuleNotice v-if="noticeShown" :progress="reading ? progress : null" @dismiss="dismissNotice" />
                <SheetPreview
                    v-if="current.info"
                    v-model="frame"
                    v-model:problem="problem"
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
                    <p v-else class="text-center text-[13px] text-muted" :aria-hidden="reading">
                        {{ reading ? t('preview.reading') : t('preview.hint') }}
                    </p>
                </SheetPreview>
                <Skeleton v-else class="mx-auto aspect-video h-auto! w-full max-w-[820px]" />
            </template>
        </main>
        <aside
            :aria-label="t('editor.settings')"
            class="flex shrink-0 flex-col border-line bg-card max-wide:border-t wide:w-[344px] wide:border-s"
        >
            <div class="flex flex-col gap-4 px-5 py-4 wide:min-h-0 wide:flex-1 wide:overflow-y-auto">
                <Field :label="t('editor.template')">
                    <Select
                        :items="presets"
                        :model-value="presetId"
                        :placeholder="t('editor.custom')"
                        :classes="{ trigger: 'h-11' }"
                        @update:model-value="(id) => id && apply(id)"
                    />
                </Field>
                <Tabs default-value="grid" :label="t('editor.settings')">
                    <TabsList class="justify-between gap-2!">
                        <TabsTrigger value="grid">{{ t('tab.grid') }}</TabsTrigger>
                        <TabsTrigger value="text">{{ t('tab.text') }}</TabsTrigger>
                        <TabsTrigger value="look">{{ t('tab.look') }}</TabsTrigger>
                        <TabsTrigger value="save">{{ t('tab.save') }}</TabsTrigger>
                    </TabsList>
                    <TabsContent value="grid"><GridTab /></TabsContent>
                    <TabsContent value="text"><TextTab /></TabsContent>
                    <TabsContent value="look"><LookTab /></TabsContent>
                    <TabsContent value="save"><SaveTab /></TabsContent>
                </Tabs>
            </div>
            <SaveArea :problem="problem" />
        </aside>
    </div>
</template>
