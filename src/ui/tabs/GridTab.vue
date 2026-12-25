<script setup lang="ts">
import { Button, Collapse, Field, IconButton, NumberInput, Select, Slider, Switch } from '@wirecore/wirelayer-vue';
import { computed, ref } from 'vue';
import { clock } from '../../core/format';
import { LIMITS, SIZES, type Settings } from '../../core/settings';
import { t } from '../../i18n';
import { useSettings } from '../../store/settings';
import { Down, Minus, Plus } from '../icons';

const { settings, change } = useSettings();

type Limited = 'cols' | 'rows' | 'gap' | 'padding' | 'skipStart' | 'skipEnd' | 'fixedWidth' | 'fixedHeight';
const clamp = (key: Limited, value: number) => Math.min(LIMITS[key][1], Math.max(LIMITS[key][0], Math.round(value)));

const counters = [
    { key: 'cols', label: 'grid.columns', less: 'grid.columnsLess', more: 'grid.columnsMore' },
    { key: 'rows', label: 'grid.rows', less: 'grid.rowsLess', more: 'grid.rowsMore' },
] as const;
function count(key: 'cols' | 'rows', by: 1 | -1) {
    const value = clamp(key, settings[key] + by);
    if (value !== settings[key]) change({ [key]: value });
}

const px = (value: number) => t('unit.px', { value });
const minutes = (value: number) => clock(value).slice(3);
const slider = (key: 'gap' | 'padding' | 'skipStart' | 'skipEnd') => ({
    modelValue: [settings[key]],
    min: LIMITS[key][0],
    max: LIMITS[key][1],
    classes: { label: 'text-sm', value: 'text-[13px]' },
    'onUpdate:modelValue': ([value]: number[]) => change({ [key]: value }),
});

const more = ref(false);

const sizes = computed<{ value: Settings['sizePreset']; label: string }[]>(() => [
    { value: 'hd', label: 'Full HD, 1920 × 1080' },
    { value: 'uhd', label: '4K, 3840 × 2160' },
    { value: 'a4l', label: t('size.a4Landscape') },
    { value: 'a4p', label: t('size.a4Portrait') },
    { value: 'square', label: t('size.square') },
    { value: 'own', label: t('size.own') },
]);
function setSize(sizePreset: Settings['sizePreset'] | null) {
    if (!sizePreset) return;
    if (sizePreset === 'own') return change({ sizePreset });
    const [fixedWidth, fixedHeight] = SIZES[sizePreset];
    change({ sizePreset, fixedWidth, fixedHeight });
}

// Kept from before typing, so that the numbers in between do not change it
let ratio = 1;
const keepRatio = () => (ratio = settings.fixedWidth / settings.fixedHeight);
function setSide(key: 'fixedWidth' | 'fixedHeight', value: number | null) {
    // Numbers that are still being typed; the field corrects them when it is left
    if (value === null || value !== clamp(key, value) || value === settings[key]) return;
    const patch: Partial<Settings> = { sizePreset: 'own', [key]: value };
    if (settings.lockRatio) {
        if (key === 'fixedWidth') patch.fixedHeight = clamp('fixedHeight', value / ratio);
        else patch.fixedWidth = clamp('fixedWidth', value * ratio);
    }
    change(patch);
}

const crops = computed<{ value: Settings['crop']; label: string }[]>(() => [
    { value: 'auto', label: t('crop.auto') },
    { value: '16:9', label: '16:9' },
    { value: '4:3', label: '4:3' },
    { value: '1:1', label: '1:1' },
    { value: '9:16', label: t('crop.portrait') },
]);
</script>

<template>
    <div class="flex flex-col gap-3.5 pt-1">
        <div v-for="{ key, label, less, more: plus } in counters" :key="key" class="flex min-h-10 items-center gap-3">
            <span class="flex-1 font-medium" aria-hidden="true">{{ t(label) }}</span>
            <div
                role="group"
                :aria-label="t(label)"
                class="flex items-center rounded-full border border-line-strong p-px"
            >
                <IconButton
                    :icon="Minus"
                    :label="t(less)"
                    variant="text"
                    class="size-9! aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
                    :aria-disabled="settings[key] === LIMITS[key][0]"
                    @click="count(key, -1)"
                />
                <output class="min-w-[26px] text-center font-mono">{{ settings[key] }}</output>
                <IconButton
                    :icon="Plus"
                    :label="t(plus)"
                    variant="text"
                    class="size-9! aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
                    :aria-disabled="settings[key] === LIMITS[key][1]"
                    @click="count(key, 1)"
                />
            </div>
        </div>
        <Slider v-bind="slider('gap')" :label="t('grid.gap')" :format-value="px" />
        <hr class="border-line" />
        <Slider v-bind="slider('skipStart')" :step="10" :label="t('grid.skipStart')" :format-value="minutes" />
        <Slider v-bind="slider('skipEnd')" :step="10" :label="t('grid.skipEnd')" :format-value="minutes" />
        <Switch
            :checked="settings.avoidBlank"
            :description="t('grid.avoidBlankHint')"
            :classes="{ description: 'text-[13px]' }"
            @update:checked="(avoidBlank) => change({ avoidBlank })"
        >
            {{ t('grid.avoidBlank') }}
        </Switch>
        <hr class="border-line" />
        <Button
            variant="text"
            shape="rounded"
            class="-mx-2.5 justify-between! px-2.5!"
            :aria-expanded="more"
            aria-controls="grid-more"
            @click="more = !more"
        >
            {{ t('editor.more') }}
            <Down class="transition-transform motion-reduce:transition-none" :class="{ 'rotate-180': more }" />
        </Button>
        <Collapse id="grid-more" :open="more">
            <section class="flex flex-col gap-3 border-t border-line pt-3.5">
                <h3 class="text-[13px] font-semibold text-muted">{{ t('size.title') }}</h3>
                <Switch
                    :checked="settings.fixedSize"
                    :description="t('size.fixedHint')"
                    :classes="{ description: 'text-[13px]' }"
                    @update:checked="(fixedSize) => change({ fixedSize })"
                >
                    {{ t('size.fixed') }}
                </Switch>
                <template v-if="settings.fixedSize">
                    <Field :label="t('size.preset')">
                        <Select :items="sizes" :model-value="settings.sizePreset" @update:model-value="setSize" />
                    </Field>
                    <div class="flex gap-2.5" @focusin="keepRatio">
                        <Field
                            v-for="[key, label] in [
                                ['fixedWidth', 'size.width'],
                                ['fixedHeight', 'size.height'],
                            ] as const"
                            :key="key"
                            :label="t(label)"
                            class="min-w-0 flex-1"
                        >
                            <NumberInput
                                :model-value="settings[key]"
                                :min="LIMITS[key][0]"
                                :max="LIMITS[key][1]"
                                :allow-decimal="false"
                                :format-options="{ useGrouping: false }"
                                :stepper="false"
                                empty-fallback="previous"
                                @update:model-value="(value) => setSide(key, value)"
                            />
                        </Field>
                    </div>
                    <Switch :checked="settings.lockRatio" @update:checked="(lockRatio) => change({ lockRatio })">
                        {{ t('size.lockRatio') }}
                    </Switch>
                </template>
            </section>
            <section class="mt-3.5 flex flex-col gap-3 border-t border-line pt-3.5 pb-1">
                <h3 class="text-[13px] font-semibold text-muted">{{ t('crop.title') }}</h3>
                <Slider v-bind="slider('padding')" :step="2" :label="t('crop.padding')" :format-value="px" />
                <Field :label="t('crop.frames')">
                    <Select
                        :items="crops"
                        :model-value="settings.crop"
                        @update:model-value="(crop) => crop && change({ crop })"
                    />
                </Field>
            </section>
        </Collapse>
    </div>
</template>
