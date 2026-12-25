<script setup lang="ts">
import {
    Button,
    Chip,
    ChipGroup,
    Collapse,
    Field,
    Input,
    SegmentedControl,
    SegmentedControlItem,
    Slider,
    Switch,
} from '@wirecore/wirelayer-vue';
import { computed, ref } from 'vue';
import type { Settings } from '../../core/settings';
import { t } from '../../i18n';
import { useSettings } from '../../store/settings';
import ColorField from '../ColorField.vue';
import { percent, px, slider } from '../controls';
import FontEditor from '../FontEditor.vue';
import { Down } from '../icons';
import NinePicker from '../NinePicker.vue';
import PatternField from '../PatternField.vue';

const { settings, change } = useSettings();

const parts = ['name', 'duration', 'resolution', 'codec', 'size', 'fps', 'audio'] as const;
const meta = computed({
    get: () => parts.filter((part) => settings.meta[part]),
    set: (chosen: string[]) =>
        change({ meta: Object.fromEntries(parts.map((part) => [part, chosen.includes(part)])) as Settings['meta'] }),
});

/** Without a header a text in it would not be seen anywhere */
function setHeader(header: boolean) {
    const lost = !header && settings.text && settings.textPlace === 'header';
    change(lost ? { header, textPlace: 'free' } : { header });
}

const more = ref(false);
</script>

<template>
    <div class="flex flex-col gap-3.5 pt-1">
        <Switch :checked="settings.header" @update:checked="setHeader">
            {{ t('header.title') }}
        </Switch>
        <Field v-if="settings.header" :label="t('header.info')">
            <ChipGroup v-model="meta">
                <Chip v-for="part in parts" :key="part" :value="part">{{ t(`meta.${part}`) }}</Chip>
            </ChipGroup>
        </Field>
        <hr class="border-line" />
        <Switch
            :checked="settings.stamp"
            :description="t('stamp.hint')"
            :classes="{ description: 'text-[13px]' }"
            @update:checked="(stamp) => change({ stamp })"
        >
            {{ t('stamp.title') }}
        </Switch>
        <hr class="border-line" />
        <Button
            variant="text"
            shape="rounded"
            class="-mx-2.5 justify-between! px-2.5!"
            :aria-expanded="more"
            aria-controls="text-more"
            @click="more = !more"
        >
            {{ t('editor.more') }}
            <Down class="transition-transform motion-reduce:transition-none" :class="{ 'rotate-180': more }" />
        </Button>
        <Collapse id="text-more" :open="more" class="-mx-1">
            <div class="mx-1 flex flex-col gap-3.5 pb-1">
                <section v-if="settings.stamp" class="flex flex-col gap-3 border-t border-line pt-3.5">
                    <h3 class="text-[13px] font-semibold text-muted">{{ t('stamp.title') }}</h3>
                    <div class="flex flex-col gap-1.5">
                        <span class="text-[13px] font-medium" aria-hidden="true">{{ t('stamp.position') }}</span>
                        <NinePicker
                            :label="t('stamp.position')"
                            :model-value="settings.stampPos"
                            @update:model-value="(stampPos) => change({ stampPos })"
                        />
                    </div>
                    <Slider v-bind="slider('stampOffset')" :label="t('stamp.offset')" :format-value="px" />
                </section>
                <section class="flex flex-col gap-3 border-t border-line pt-3.5">
                    <h3 class="text-[13px] font-semibold text-muted">{{ t('text.title') }}</h3>
                    <!-- Without a header the text would not be seen anywhere -->
                    <Switch
                        :checked="settings.text"
                        @update:checked="
                            (text) => change(text && !settings.header ? { text, textPlace: 'free' } : { text })
                        "
                    >
                        {{ t('text.enable') }}
                    </Switch>
                    <template v-if="settings.text">
                        <Field :label="t('text.name')">
                            <Input
                                :model-value="settings.textLabel ?? t('text.defaultName')"
                                autocomplete="off"
                                @update:model-value="(textLabel) => change({ textLabel })"
                            />
                        </Field>
                        <PatternField
                            :label="t('text.value')"
                            :insert="['name', 'date', 'duration']"
                            separator=" "
                            :model-value="settings.textValue"
                            @update:model-value="(textValue) => change({ textValue })"
                        />
                        <SegmentedControl
                            :label="t('text.place')"
                            :model-value="settings.textPlace"
                            required
                            @update:model-value="(place) => change({ textPlace: place as Settings['textPlace'] })"
                        >
                            <SegmentedControlItem value="header" :disabled="!settings.header">
                                {{ t('text.inHeader') }}
                            </SegmentedControlItem>
                            <SegmentedControlItem value="free">{{ t('text.free') }}</SegmentedControlItem>
                        </SegmentedControl>
                        <div v-if="settings.textPlace === 'free'" class="flex flex-col gap-1.5">
                            <span class="text-[13px] font-medium" aria-hidden="true">{{ t('text.position') }}</span>
                            <NinePicker
                                :label="t('text.position')"
                                :model-value="settings.textPos"
                                @update:model-value="(textPos) => change({ textPos })"
                            />
                        </div>
                    </template>
                </section>
                <section class="flex flex-col gap-3 border-t border-line pt-3.5">
                    <h3 class="text-[13px] font-semibold text-muted">{{ t('font.title') }}</h3>
                    <FontEditor />
                </section>
                <section v-if="settings.header" class="flex flex-col gap-3 border-t border-line pt-3.5">
                    <h3 class="text-[13px] font-semibold text-muted">{{ t('header.look') }}</h3>
                    <Slider
                        v-bind="slider('headerMinHeight')"
                        :step="4"
                        :label="t('header.minHeight')"
                        :format-value="(value: number) => (value ? px(value) : t('unit.auto'))"
                    />
                    <Slider v-bind="slider('headerPadding')" :label="t('header.padding')" :format-value="px" />
                    <!-- A new color can be seen at once, although the header is transparent at first -->
                    <ColorField
                        :label="t('header.background')"
                        :model-value="settings.headerColor"
                        @update:model-value="
                            (color) => change({ headerColor: color!, headerOpacity: settings.headerOpacity || 100 })
                        "
                    />
                    <Slider
                        v-bind="slider('headerOpacity')"
                        :step="5"
                        :label="t('header.opacity')"
                        :format-value="percent"
                    />
                    <Switch
                        :checked="settings.headerBorder"
                        @update:checked="(headerBorder) => change({ headerBorder })"
                    >
                        <span aria-hidden="true">{{ t('header.border') }}</span>
                        <span class="sr-only">{{ t('header.borderLabel') }}</span>
                    </Switch>
                    <Switch
                        :checked="settings.headerShadow"
                        @update:checked="(headerShadow) => change({ headerShadow })"
                    >
                        <span aria-hidden="true">{{ t('header.shadow') }}</span>
                        <span class="sr-only">{{ t('header.shadowLabel') }}</span>
                    </Switch>
                </section>
            </div>
        </Collapse>
    </div>
</template>
