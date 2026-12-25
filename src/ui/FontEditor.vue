<script setup lang="ts">
import { Field, SegmentedControl, SegmentedControlItem, Select, Slider, Switch } from '@wirecore/wirelayer-vue';
import { computed, ref, toRaw } from 'vue';
import { LIMITS, type FontKey, type FontStyle, type Settings } from '../core/settings';
import { autoColors, onLight, PLATE_COLORS } from '../draw/sheet';
import { t } from '../i18n';
import { usePictures } from '../store/pictures';
import { useSettings } from '../store/settings';
import ColorField from './ColorField.vue';
import { px } from './controls';

const { settings, change } = useSettings();
const { pictures } = usePictures();

const part = ref<keyof Settings['fonts']>('label');
const font = computed(() => settings.fonts[part.value]);
// Raw, because a reactive object inside of the settings could not be copied for saving
const set = (patch: Partial<FontStyle>) =>
    change({ fonts: { ...toRaw(settings.fonts), [part.value]: { ...font.value, ...patch } } });
// As the text is drawn: the free text lies on a dark plate, but one color cannot fit both, and the header holds more
const auto = computed(() => ({
    ...autoColors(onLight(settings, settings.image && !!pictures.image)),
    ...(!settings.header && settings.text && settings.textPlace === 'free' && PLATE_COLORS),
}));

const families: { value: FontKey; label: string }[] = [
    { value: 'mono', label: 'JetBrains Mono' },
    { value: 'grotesk', label: 'Schibsted Grotesk' },
    { value: 'noto', label: 'Noto Sans' },
    { value: 'oswald', label: 'Oswald' },
    { value: 'serif', label: 'Source Serif' },
];
const weights = computed(() => [
    { value: '400', label: t('font.regular') },
    { value: '600', label: t('font.semibold') },
    { value: '700', label: t('font.bold') },
]);
</script>

<template>
    <SegmentedControl v-model="part" :label="t('font.for')" required>
        <SegmentedControlItem value="label">{{ t('font.label') }}</SegmentedControlItem>
        <SegmentedControlItem value="value">{{ t('font.value') }}</SegmentedControlItem>
        <SegmentedControlItem value="stamp">{{ t('font.stamp') }}</SegmentedControlItem>
    </SegmentedControl>
    <Field :label="t('font.family')">
        <Select
            :items="families"
            :model-value="font.family"
            @update:model-value="(family) => family && set({ family })"
        />
    </Field>
    <Field :label="t('font.weight')">
        <Select
            :items="weights"
            :model-value="String(font.weight)"
            @update:model-value="(weight) => weight && set({ weight: Number(weight) as FontStyle['weight'] })"
        />
    </Field>
    <Slider
        :label="t('font.size')"
        :model-value="[font.size]"
        :min="LIMITS.fontSize[0]"
        :max="LIMITS.fontSize[1]"
        :format-value="px"
        :classes="{ label: 'text-sm', value: 'text-[13px]' }"
        @update:model-value="([size]) => set({ size })"
    />
    <!-- A picker of its own for every part, so that an open one never changes another color -->
    <ColorField
        :key="part"
        :label="t('font.color')"
        :auto="auto[part]"
        :model-value="font.color"
        @update:model-value="(color) => set({ color })"
    />
    <Switch :checked="font.shadow" @update:checked="(shadow) => set({ shadow })">{{ t('font.shadow') }}</Switch>
</template>
