<script setup lang="ts">
import { Button, Collapse, Field, Select, Slider, Switch } from '@wirecore/wirelayer-vue';
import { computed, ref } from 'vue';
import type { Settings } from '../../core/settings';
import { t } from '../../i18n';
import { usePictures } from '../../store/pictures';
import { useSettings } from '../../store/settings';
import ColorField from '../ColorField.vue';
import { percent, px, slider } from '../controls';
import { Check, Down } from '../icons';
import ImageField from '../ImageField.vue';
import NinePicker from '../NinePicker.vue';

const { settings, change } = useSettings();
const { pictures } = usePictures();

/** `mark`: the color of the check on it */
const colors = [
    { name: 'black', value: '#0B0B0B', mark: '#FFFFFF' },
    { name: 'darkGray', value: '#2B2B2D', mark: '#FFFFFF' },
    { name: 'lightGray', value: '#E9E9E7', mark: '#0B0B0B' },
    { name: 'white', value: '#FFFFFF', mark: '#0B0B0B' },
];
const fits = computed<{ value: Settings['imageFit']; label: string }[]>(() => [
    { value: 'cover', label: t('image.cover') },
    { value: 'contain', label: t('image.contain') },
    { value: 'repeat', label: t('image.repeat') },
]);

const more = ref(false);
</script>

<template>
    <div class="flex flex-col gap-3.5 pt-1">
        <div role="group" aria-labelledby="look-background" class="flex flex-col gap-2">
            <span id="look-background" class="text-[13px] font-medium">{{ t('look.background') }}</span>
            <div class="flex gap-2.5">
                <button
                    v-for="{ name, value, mark } in colors"
                    :key="name"
                    type="button"
                    :aria-label="t(`look.${name}`)"
                    :title="t(`look.${name}`)"
                    :aria-pressed="settings.background.toUpperCase() === value"
                    :style="{ background: value, color: mark }"
                    class="flex size-11 cursor-pointer items-center justify-center rounded-lg border border-line-strong forced-color-adjust-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg"
                    @click="change({ background: value })"
                >
                    <Check v-if="settings.background.toUpperCase() === value" class="size-5!" />
                </button>
            </div>
        </div>
        <ColorField
            :label="t('look.ownColor')"
            :model-value="settings.background"
            @update:model-value="(color) => change({ background: color! })"
        />
        <Slider v-bind="slider('radius')" :label="t('look.radius')" :format-value="px" />
        <hr class="border-line" />
        <Button
            variant="text"
            shape="rounded"
            class="-mx-2.5 justify-between! px-2.5!"
            :aria-expanded="more"
            aria-controls="look-more"
            @click="more = !more"
        >
            {{ t('editor.more') }}
            <Down class="transition-transform motion-reduce:transition-none" :class="{ 'rotate-180': more }" />
        </Button>
        <Collapse id="look-more" :open="more" class="-mx-1">
            <!-- Groups, because the same names appear in several of them -->
            <div class="mx-1 flex flex-col gap-3.5 pb-1">
                <section
                    role="group"
                    aria-labelledby="look-image"
                    class="flex flex-col gap-3 border-t border-line pt-3.5"
                >
                    <h3 id="look-image" class="text-[13px] font-semibold text-muted">{{ t('image.title') }}</h3>
                    <Switch :checked="settings.image" @update:checked="(image) => change({ image })">
                        {{ t('image.enable') }}
                    </Switch>
                    <template v-if="settings.image">
                        <ImageField picture="image" />
                        <template v-if="pictures.image">
                            <Field :label="t('image.fit')">
                                <Select
                                    :items="fits"
                                    :model-value="settings.imageFit"
                                    @update:model-value="(imageFit) => imageFit && change({ imageFit })"
                                />
                            </Field>
                            <div class="flex flex-col gap-1.5">
                                <span class="text-[13px] font-medium" aria-hidden="true">{{ t('image.align') }}</span>
                                <NinePicker
                                    :label="t('image.align')"
                                    :model-value="settings.imagePos"
                                    @update:model-value="(imagePos) => change({ imagePos })"
                                />
                            </div>
                            <Slider
                                v-bind="slider('imageOpacity')"
                                :step="5"
                                :label="t('image.opacity')"
                                :format-value="percent"
                            />
                        </template>
                    </template>
                </section>
                <section
                    role="group"
                    aria-labelledby="look-logo"
                    class="flex flex-col gap-3 border-t border-line pt-3.5"
                >
                    <h3 id="look-logo" class="text-[13px] font-semibold text-muted">{{ t('logo.title') }}</h3>
                    <Switch :checked="settings.logo" @update:checked="(logo) => change({ logo })">
                        {{ t('logo.enable') }}
                    </Switch>
                    <template v-if="settings.logo">
                        <ImageField picture="logo" />
                        <template v-if="pictures.logo">
                            <div class="flex flex-col gap-1.5">
                                <span class="text-[13px] font-medium" aria-hidden="true">{{ t('logo.position') }}</span>
                                <NinePicker
                                    :label="t('logo.position')"
                                    :model-value="settings.logoPos"
                                    @update:model-value="(logoPos) => change({ logoPos })"
                                />
                            </div>
                            <Slider v-bind="slider('logoSize')" :label="t('logo.size')" :format-value="percent" />
                            <Slider
                                v-bind="slider('logoOpacity')"
                                :step="5"
                                :label="t('logo.opacity')"
                                :format-value="percent"
                            />
                        </template>
                    </template>
                </section>
                <section
                    role="group"
                    aria-labelledby="look-border"
                    class="flex flex-col gap-3 border-t border-line pt-3.5"
                >
                    <h3 id="look-border" class="text-[13px] font-semibold text-muted">{{ t('border.title') }}</h3>
                    <Switch :checked="settings.border" @update:checked="(border) => change({ border })">
                        {{ t('border.enable') }}
                    </Switch>
                    <template v-if="settings.border">
                        <Slider v-bind="slider('borderWidth')" :label="t('border.width')" :format-value="px" />
                        <ColorField
                            :label="t('border.color')"
                            :model-value="settings.borderColor"
                            @update:model-value="(color) => change({ borderColor: color! })"
                        />
                    </template>
                </section>
                <section
                    role="group"
                    aria-labelledby="look-frames"
                    class="flex flex-col gap-3 border-t border-line pt-3.5"
                >
                    <h3 id="look-frames" class="text-[13px] font-semibold text-muted">{{ t('thumb.title') }}</h3>
                    <Switch :checked="settings.frameBorder" @update:checked="(frameBorder) => change({ frameBorder })">
                        {{ t('thumb.border') }}
                    </Switch>
                    <template v-if="settings.frameBorder">
                        <Slider
                            v-bind="slider('frameBorderWidth')"
                            :label="t('thumb.borderWidth')"
                            :format-value="px"
                        />
                        <ColorField
                            :label="t('thumb.borderColor')"
                            :model-value="settings.frameBorderColor"
                            @update:model-value="(color) => change({ frameBorderColor: color! })"
                        />
                    </template>
                    <Switch :checked="settings.frameShadow" @update:checked="(frameShadow) => change({ frameShadow })">
                        {{ t('thumb.shadow') }}
                    </Switch>
                    <template v-if="settings.frameShadow">
                        <Slider
                            v-bind="slider('frameShadowOffset')"
                            :label="t('thumb.shadowOffset')"
                            :format-value="px"
                        />
                        <Slider
                            v-bind="slider('frameShadowOpacity')"
                            :step="5"
                            :label="t('thumb.shadowOpacity')"
                            :format-value="percent"
                        />
                    </template>
                    <Slider
                        v-bind="slider('frameOpacity')"
                        :step="5"
                        :label="t('thumb.opacity')"
                        :format-value="percent"
                    />
                </section>
            </div>
        </Collapse>
    </div>
</template>
