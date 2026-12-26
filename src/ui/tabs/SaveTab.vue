<script setup lang="ts">
import {
    Button,
    Collapse,
    Field,
    Input,
    SegmentedControl,
    SegmentedControlItem,
    Select,
    Slider,
    Switch,
} from '@wirecore/wirelayer-vue';
import { computed, ref } from 'vue';
import type { Settings } from '../../core/settings';
import { t } from '../../i18n';
import { imageName, useSave } from '../../store/save';
import { useSettings } from '../../store/settings';
import { useVideos } from '../../store/videos';
import { percent, slider } from '../controls';
import { Down, Folder } from '../icons';
import CompareDialog from '../dialogs/CompareDialog.vue';
import PatternField from '../PatternField.vue';

/** Why the image cannot be saved, or '' */
defineProps<{ locked: string }>();
const { settings, change } = useSettings();
const { current } = useVideos();
const { state, folder, place, besideOffered, changeFolder } = useSave();

const foldersOffered = !!window.showDirectoryPicker;
const example = computed(() => current.value && imageName(current.value, settings));

const more = ref(false);
const extensions = computed<{ value: Settings['extMode']; label: string }[]>(() => [
    { value: 'none', label: t('save.extensionNone') },
    { value: 'video', label: t('save.extensionVideo') },
    { value: 'own', label: t('save.extensionOwn') },
]);
const targets = computed<{ value: Settings['target']; label: string }[]>(() => [
    { value: 'download', label: t('batch.downloads') },
    { value: 'beside', label: t('save.beside') },
    { value: 'folder', label: t('save.folder') },
]);
const existing = computed<{ value: Settings['existing']; label: string }[]>(() => [
    { value: 'number', label: t('save.number') },
    { value: 'overwrite', label: t('save.overwrite') },
]);
</script>

<template>
    <div class="flex flex-col gap-3.5 pt-1">
        <div class="flex min-h-10 items-center gap-3">
            <span class="flex-1 font-medium" aria-hidden="true">{{ t('save.format') }}</span>
            <SegmentedControl
                :label="t('save.format')"
                :model-value="settings.format"
                required
                @update:model-value="(format) => change({ format })"
            >
                <SegmentedControlItem value="jpg">JPG</SegmentedControlItem>
                <SegmentedControlItem value="png">PNG</SegmentedControlItem>
            </SegmentedControl>
        </div>
        <template v-if="settings.format === 'jpg'">
            <Slider v-bind="slider('quality')" :label="t('save.quality')" :format-value="percent" />
            <CompareDialog :locked="locked" />
        </template>
        <p v-if="settings.fixedSize" class="text-[13px] leading-normal text-pretty text-muted">
            {{ t('save.widthFixed') }}
        </p>
        <Field v-else :label="t('save.width')">
            <SegmentedControl
                :model-value="String(settings.width)"
                required
                @update:model-value="(width) => change({ width: Number(width) as Settings['width'] })"
            >
                <SegmentedControlItem v-for="width in ['1280', '1920', '3840']" :key="width" :value="width">
                    {{ width }}
                </SegmentedControlItem>
            </SegmentedControl>
        </Field>
        <hr class="border-line" />
        <PatternField
            :label="t('save.fileName')"
            :insert="['name', 'grid', 'date']"
            separator="_"
            :model-value="settings.pattern"
            @update:model-value="(pattern) => change({ pattern })"
        />
        <p dir="ltr" class="font-mono text-xs leading-normal wrap-anywhere text-muted">{{ example }}</p>
        <hr class="border-line" />
        <p v-if="!foldersOffered" class="text-[13px] leading-normal text-pretty text-muted">
            {{ t('batch.folderHint') }}
        </p>
        <template v-else>
            <Field :label="t('save.target')">
                <Select
                    :items="targets"
                    :model-value="place"
                    :item-disabled="({ value }) => value === 'beside' && !besideOffered"
                    @update:model-value="(target) => target && change({ target })"
                />
            </Field>
            <div
                v-if="place === 'folder'"
                class="flex min-h-11 items-center gap-2.5 rounded-lg border border-line-2 py-1.5 ps-3 pe-1.5"
            >
                <Folder class="text-muted" />
                <span class="min-w-0 flex-1 text-[13px] wrap-anywhere">{{ folder?.name ?? t('save.noFolder') }}</span>
                <Button variant="text" size="sm" :disabled="state?.kind === 'running'" @click="changeFolder">
                    {{ folder ? t('save.change') : t('save.choose') }}
                </Button>
            </div>
            <p v-if="!besideOffered" class="text-[13px] leading-normal text-pretty text-muted">
                {{ t('save.targetHint') }}
            </p>
        </template>
        <hr class="border-line" />
        <Button
            variant="text"
            shape="rounded"
            class="-mx-2.5 justify-between! px-2.5!"
            :aria-expanded="more"
            aria-controls="save-more"
            @click="more = !more"
        >
            {{ t('editor.more') }}
            <Down class="transition-transform motion-reduce:transition-none" :class="{ 'rotate-180': more }" />
        </Button>
        <Collapse id="save-more" :open="more" class="-mx-1">
            <section class="mx-1 flex flex-col gap-3 border-t border-line pt-3.5 pb-1">
                <h3 class="text-[13px] font-semibold text-muted">{{ t('save.files') }}</h3>
                <Field :label="t('save.extension')">
                    <Select
                        :items="extensions"
                        :model-value="settings.extMode"
                        @update:model-value="(extMode) => extMode && change({ extMode })"
                    />
                </Field>
                <Field v-if="settings.extMode === 'own'" :label="t('save.ownExtension')">
                    <Input
                        :model-value="settings.extOwn"
                        autocomplete="off"
                        spellcheck="false"
                        @update:model-value="(extOwn) => change({ extOwn })"
                    />
                </Field>
                <!-- The browser numbers downloads by itself and knows no subfolders -->
                <Field v-if="place !== 'download'" :label="t('save.existing')">
                    <Select
                        :items="existing"
                        :model-value="settings.existing"
                        @update:model-value="(value) => value && change({ existing: value })"
                    />
                </Field>
                <Switch
                    v-if="place === 'folder'"
                    :checked="settings.keepTree"
                    :description="t('save.keepTreeHint')"
                    :classes="{ description: 'text-[13px]' }"
                    @update:checked="(keepTree) => change({ keepTree })"
                >
                    {{ t('save.keepTree') }}
                </Switch>
                <Switch
                    :checked="settings.singles"
                    :description="t('save.singlesHint')"
                    :classes="{ description: 'text-[13px]' }"
                    @update:checked="(singles) => change({ singles })"
                >
                    {{ t('save.singles') }}
                </Switch>
            </section>
        </Collapse>
    </div>
</template>
