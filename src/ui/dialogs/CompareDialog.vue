<script setup lang="ts">
import {
    Alert,
    Button,
    Compare,
    Dialog,
    DialogContent,
    DialogTrigger,
    LocaleProvider,
    Progress,
    Slider,
    useLocale,
} from '@wirecore/wirelayer-vue';
import { computed, onUnmounted, ref, watch } from 'vue';
import { bytes } from '../../core/format';
import { route } from '../../core/route';
import { LIMITS } from '../../core/settings';
import { lang, t } from '../../i18n';
import { useCompare } from '../../store/compare';
import { useSave } from '../../store/save';
import { useSettings } from '../../store/settings';
import { percent } from '../controls';
import { Split } from '../icons';

/** `locked`: why the image cannot be saved, or '' */
const props = defineProps<{ locked: string }>();
const { settings, change } = useSettings();
const { state: saving } = useSave();
const { state, quality, size, tooLarge, open: start, close, choose } = useCompare();

/** What the area with the save button does not say already */
const reason = computed(() => {
    if (saving.value?.kind === 'running') return t('save.running', { name: saving.value.video });
    return tooLarge.value && !props.locked ? t('compare.tooLarge') : '';
});
const fileSize = (n: number | null) => (n === null ? t('compare.measuring') : bytes(n, lang.value));
const sizeText = computed(() => {
    if (!size.value || props.locked) return '';
    const text = bytes(size.value.bytes, lang.value);
    return size.value.measured ? text : t('save.estimate', { size: text });
});

const open = ref(false);
// It would stay on top of a page that the back button of the browser opens
watch(route, () => (open.value = false));
watch(open, (now) => (now ? void start() : close()));
onUnmounted(close);

function apply() {
    if (quality.value !== settings.quality) change({ quality: quality.value });
    open.value = false;
}

const sides = computed(() => {
    if (state.value?.kind !== 'shown') return null;
    const { original, jpg } = state.value;
    return {
        original: { src: original.url, alt: t('compare.original'), size: original.size },
        jpg: { src: jpg.url, alt: t('compare.jpg', { quality: jpg.quality }), size: jpg.size },
    };
});
/** The sizes only when both are known, and not while the slider moves */
const announced = computed(() => {
    if (state.value?.kind === 'drawing') return t('preview.reading');
    if (!sides.value) return '';
    const { original, jpg } = sides.value;
    if (original.size === null || jpg.size === null) return '';
    const [first, second] = [original, jpg].map(({ alt, size }) =>
        t('join.pair', { label: alt, value: fileSize(size) })
    );
    return t('join.sentences', { first: first!, second: second! });
});
const locale = useLocale();
const translations = computed(() => {
    const texts = locale.value.translations;
    const valueText = (share: number) =>
        [
            t('join.pair', { label: t('compare.original'), value: percent(share) }),
            t('join.pair', { label: 'JPG', value: percent(100 - share) }),
        ].join(t('template.has.separator'));
    return { ...texts, compare: { ...texts.compare, valueText } };
});
const progress = computed(() => {
    if (state.value?.kind !== 'drawing') return '';
    return t('batch.reading', { done: state.value.done, count: state.value.count });
});
</script>

<template>
    <div class="flex flex-col gap-2">
        <Dialog v-model:open="open">
            <div class="flex items-center justify-between gap-2">
                <span class="text-[13px] text-muted">{{ sizeText }}</span>
                <DialogTrigger>
                    <Button
                        variant="outline"
                        size="sm"
                        :leading-icon="Split"
                        :disabled="!!(reason || locked)"
                        :aria-describedby="reason ? 'compare-locked' : locked ? 'save-locked' : undefined"
                    >
                        {{ t('save.compare') }}
                    </Button>
                </DialogTrigger>
            </div>
            <DialogContent
                :title="t('compare.title')"
                title-position="header"
                :classes="{ header: 'border-b-0 pt-4 pb-0 ps-6 pe-4', title: 'text-lg', body: 'px-6 pt-3 pb-6' }"
                :close-label="t('app.close')"
                style="--wc-dialog-w: 57.5rem"
            >
                <div class="flex flex-col gap-[18px] text-sm">
                    <p role="status" class="sr-only">{{ announced }}</p>
                    <Alert v-if="state?.kind === 'failed'" status="danger" :title="t(`${state.error}.title`)">
                        <p class="text-pretty wrap-anywhere">{{ t(`${state.error}.text`, { name: state.video }) }}</p>
                    </Alert>
                    <!-- From left to right in every language, like the captions -->
                    <div v-else dir="ltr" data-compare class="flex flex-col gap-2">
                        <LocaleProvider v-if="sides" locale="en" :translations="translations">
                            <Compare
                                :before="sides.original"
                                :after="sides.jpg"
                                :label="t('compare.divider')"
                                aspect-ratio=""
                                class="h-60 rounded-lg sm:h-122"
                                :classes="{
                                    image: 'object-none',
                                    label: 'hidden',
                                    divider: 'rtl:-translate-x-1/2',
                                }"
                            />
                        </LocaleProvider>
                        <div v-else class="flex h-60 items-center justify-center rounded-lg bg-bg-2 px-6 sm:h-122">
                            <div v-if="state?.kind === 'drawing'" class="w-full max-w-80">
                                <p class="mb-1.5 text-[13px] text-muted" dir="auto">{{ t('preview.reading') }}</p>
                                <Progress
                                    :value="state.done"
                                    :max="state.count"
                                    :label="t('preview.reading')"
                                    hide-label
                                    :value-text="() => progress"
                                    :classes="{ range: 'transition-none' }"
                                />
                            </div>
                        </div>
                        <dl class="flex min-h-10 justify-between gap-4 sm:min-h-5">
                            <div
                                v-for="(side, key) in sides"
                                :key="key"
                                class="flex flex-col gap-x-2.5 last:text-end sm:flex-row sm:items-baseline"
                            >
                                <dt class="font-semibold" dir="auto">{{ side.alt }}</dt>
                                <dd :data-size="key" class="font-mono text-[13px] text-muted">
                                    <bdi>{{ fileSize(side.size) }}</bdi>
                                </dd>
                            </div>
                        </dl>
                    </div>
                    <Slider
                        :model-value="[quality]"
                        :min="LIMITS.quality[0]"
                        :max="LIMITS.quality[1]"
                        :label="t('save.quality')"
                        :format-value="percent"
                        :classes="{ label: 'text-sm', value: 'text-[13px]' }"
                        @update:model-value="([value]) => choose(value!)"
                    />
                    <div class="flex flex-wrap items-center justify-between gap-3">
                        <p class="text-[13px] leading-normal text-pretty text-muted">
                            {{ state?.kind === 'failed' ? '' : t('compare.crop') }}
                        </p>
                        <Button @click="apply">{{ t('compare.apply') }}</Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
        <p v-if="reason" id="compare-locked" class="text-[13px] leading-normal wrap-anywhere text-pretty text-muted">
            {{ reason }}
        </p>
    </div>
</template>
