<script setup lang="ts">
import { Alert, Skeleton, useElementSize } from '@wirecore/wirelayer-vue';
import { computed, onMounted, onUnmounted, ref, shallowRef, watch, watchEffect } from 'vue';
import { clock } from '../core/format';
import { layout, type Rect } from '../core/layout';
import type { Settings } from '../core/settings';
import { sheetContent } from '../draw/content';
import { arrived, loadFonts } from '../draw/fonts';
import { drawBase, drawFrame, drawTop, measureHeader } from '../draw/sheet';
import type { VideoInfo } from '../engine/types';
import { t } from '../i18n';
import { usePictures } from '../store/pictures';
import { useSettings } from '../store/settings';
import { useVideos } from '../store/videos';
import { focusHeading } from './focus';
import MissingPart from './MissingPart.vue';

/** `info`: null while the video is not known; `noticesBelow`: they go into #notices */
const props = defineProps<{ file: File; info: VideoInfo | null; noticesBelow: boolean }>();
/** Position of the frame that is being swapped */
const selected = defineModel<number | null>({ required: true });

/** Why this cannot be saved; `tooTight` leaves only the empty place of the preview */
const problem = defineModel<'tooLarge' | 'tooTight' | null>('problem', { required: true });

const { settings } = useSettings();
const { frames, times, reading } = useVideos();
const { pictures } = usePictures();

/** Stands in for the first video, so that the sheet will most likely take exactly the place that is kept for it */
const LIKELY: VideoInfo = {
    duration: 60,
    width: 1920,
    height: 1080,
    codec: 'H.264',
    fps: 25,
    audio: 'AAC',
    size: 1e8,
    reader: 'mediabunny',
};
/** Videos that are opened together often have the same shape */
const info = computed<VideoInfo>((last) => props.info ?? last ?? LIKELY);

/** CSS pixels: the sheet should be visible as a whole, but not get too narrow to be read */
const MAX_WIDTH = 820;
const MIN_WIDTH = 300;
const MAX_HEIGHT = 690;
/** Canvas pixels */
const MAX_DENSITY = 2;
const MAX_SIDE = 8192;

const { ref: room, width: roomWidth } = useElementSize();
const canvas = ref<HTMLCanvasElement>();
const density = ref(devicePixelRatio);
const readDensity = () => (density.value = devicePixelRatio);
onMounted(() => window.addEventListener('resize', readDensity));
onUnmounted(() => window.removeEventListener('resize', readDensity));

const wanted = computed(() => ({
    content: sheetContent({ file: props.file, info: info.value }, settings),
    fonts: settings.fonts,
}));
/** Texts and fonts as they are drawn: new ones wait for their font files, but not forever; other settings do not */
const written = shallowRef(wanted.value);
/** A font could not be loaded, so another one stands in for it */
const fontMissing = ref(false);
const notice = ref<InstanceType<typeof MissingPart>>();
/** The families for which the notice was closed */
const dismissed = ref('');
const families = computed(() =>
    Object.values(settings.fonts)
        .map(({ family }) => family)
        .join()
);
async function write() {
    const now = wanted.value;
    const show = (complete: boolean | null) => {
        if (now !== wanted.value) return;
        // Still open: the notice stays as it is
        if (complete !== null) {
            if (complete && notice.value?.$el.contains(document.activeElement)) void focusHeading();
            fontMissing.value = !complete;
        }
        // A copy, so that it is drawn again even if it was shown before
        written.value = { ...now };
    };
    show(await loadFonts(settings, JSON.stringify(now.content), show));
}
function dismiss() {
    dismissed.value = families.value;
    void focusHeading();
}
watch(
    [wanted, () => props.file, info],
    ([now, ...video], [, ...before]) => {
        // The texts of the last video must not stay for that long
        if (video.some((part, i) => part !== before[i])) written.value = now;
        void write();
    },
    { immediate: true }
);
watch(arrived, () => void write());
const drawn = computed<Settings>(() => ({ ...settings, fonts: written.value.fonts }));

const measure = document.createElement('canvas').getContext('2d')!;
const headerHeight = computed(() => measureHeader(measure, drawn.value, written.value.content));
const aspect = computed(() => info.value.width / info.value.height);

/** As it will be saved */
const real = computed(() => layout(settings, aspect.value, headerHeight.value));
watchEffect(() => {
    problem.value = !props.info ? null : real.value.tooTight ? 'tooTight' : real.value.tooLarge ? 'tooLarge' : null;
});
const cssWidth = computed(() => {
    const fitting = (MAX_HEIGHT * real.value.width) / real.value.height;
    return Math.round(Math.min(roomWidth.value, MAX_WIDTH, Math.max(MIN_WIDTH, fitting)));
});
/** The same at the size of the screen */
const shown = computed(() => {
    const ratio = real.value.height / real.value.width;
    const width = Math.round(
        Math.min(cssWidth.value * Math.min(density.value, MAX_DENSITY), MAX_SIDE, MAX_SIDE / ratio)
    );
    if (!width) return null;
    const size: Partial<Settings> = settings.fixedSize
        ? { fixedWidth: width, fixedHeight: Math.round(width * ratio) }
        : { width: width as Settings['width'] };
    return layout({ ...settings, ...size }, aspect.value, headerHeight.value);
});

const box = computed(
    () =>
        shown.value && {
            width: `${cssWidth.value}px`,
            aspectRatio: `${shown.value.width} / ${shown.value.height}`,
        }
);

watchEffect(
    () => {
        const ctx = canvas.value?.getContext('2d');
        const l = shown.value;
        if (!ctx || !l || real.value.tooTight) return;
        const s = drawn.value;
        const { content } = written.value;
        const assets = { image: pictures.image?.bitmap ?? null, logo: pictures.logo?.bitmap ?? null };
        ctx.canvas.width = l.width;
        ctx.canvas.height = l.height;
        drawBase(ctx, l, s, content, assets);
        l.cells.forEach(({ x, y, w, h }, i) => {
            const frame = frames.value[i];
            if (frame) return drawFrame(ctx, l, s, i, frame.bitmap, frame.time);
            ctx.fillStyle = 'rgba(128,128,128,.28)';
            ctx.fillRect(x, y, w, h);
        });
        drawTop(ctx, l, s, content, assets);
    },
    { flush: 'post' }
);

/** The frame that Tab goes to; the arrow keys reach the others */
const active = ref(0);
const tabStop = computed(() => Math.min(active.value, settings.cols * settings.rows - 1));

/** The frames run from left to right in every language, so the arrows do, too */
function moveFocus(event: KeyboardEvent) {
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const { cols, rows } = settings;
    const end = cols * rows - 1;
    const from = tabStop.value;
    const to = {
        ArrowLeft: from - 1,
        ArrowRight: from + 1,
        ArrowUp: from - cols,
        ArrowDown: from + cols,
        Home: 0,
        End: end,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    if (to >= 0 && to <= end) document.getElementById(`frame-${to}`)?.focus();
}

const place = ({ x, y, w, h }: Rect) => {
    const { width, height } = shown.value!;
    const percent = (part: number, whole: number) => `${(100 * part) / whole}%`;
    return { left: percent(x, width), top: percent(y, height), width: percent(w, width), height: percent(h, height) };
};
</script>

<template>
    <div :ref="room" class="flex flex-col gap-4 wide:my-auto">
        <Teleport defer to="#notices" :disabled="!noticesBelow">
            <MissingPart v-if="fontMissing && dismissed !== families" ref="notice" @retry="write" @dismiss="dismiss" />
            <Alert v-if="problem" status="warn" :title="t(`preview.${problem}.title`)">
                {{ t(`preview.${problem}.text`) }}
            </Alert>
        </Teleport>
        <Skeleton v-if="!props.info && shown" class="mx-auto h-auto! max-w-full" :style="box" />
        <div
            v-else-if="shown && real.tooTight"
            class="mx-auto max-w-full shadow-[0_0_0_1px_var(--wc-line-2)]"
            :style="box"
        />
        <div
            v-else-if="shown"
            class="relative mx-auto max-w-full shadow-[0_0_0_1px_var(--wc-line-2)]"
            :style="box"
            role="toolbar"
            :aria-label="t('preview.frames')"
            :aria-busy="reading"
            @keydown="moveFocus"
        >
            <canvas ref="canvas" class="block size-full" aria-hidden="true" />
            <button
                v-for="(cell, i) in shown.cells"
                :id="`frame-${i}`"
                :key="i"
                type="button"
                :tabindex="i === tabStop ? 0 : -1"
                :aria-label="
                    t('preview.frame', { index: i + 1, count: shown.cells.length, time: clock(times[i] ?? 0) })
                "
                :aria-pressed="selected === i"
                class="absolute cursor-pointer aria-pressed:shadow-[0_0_0_3px_#FFB020] forced-color-adjust-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white focus-visible:inset-ring-4 focus-visible:inset-ring-black"
                :style="place(cell)"
                @focus="active = i"
                @click="
                    active = i;
                    selected = selected === i ? null : i;
                "
            />
        </div>
        <!-- As high as the bar for a frame, which must not move the centered preview -->
        <div class="wide:min-h-[65px]" :class="{ invisible: problem === 'tooTight' }"><slot /></div>
    </div>
</template>
