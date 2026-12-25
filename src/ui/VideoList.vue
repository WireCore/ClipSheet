<script setup lang="ts">
import { Button, Checkbox, IconButton, Menu, SearchField } from '@wirecore/wirelayer-vue';
import { computed, nextTick, ref } from 'vue';
import { bytes, clock } from '../core/format';
import { pickFiles, pickFolder } from '../files/intake';
import { lang, t } from '../i18n';
import { useBatch } from '../store/batch';
import { useSave } from '../store/save';
import { useVideos, type Video } from '../store/videos';
import { Download, Film, Folder, Plus, Trash, Warning } from './icons';
import PageLinks from './PageLinks.vue';

const emit = defineEmits<{ choose: [] }>();
const { list, current, selected, query, remove, take, taking, nothingFound } = useVideos();
const { start } = useBatch();
const { state: saving } = useSave();

const shown = computed(() => {
    const text = query.value.trim().toLowerCase();
    return list.value.filter(({ file }) => file.name.toLowerCase().includes(text));
});
const picked = computed(() => shown.value.filter(({ id }) => selected.value.has(id)).length);
const all = computed(() => (picked.value ? picked.value === shown.value.length || 'indeterminate' : false));

const chosen = computed(() => list.value.filter(({ id }) => selected.value.has(id)));

const additions = computed(() => [
    { value: 'files', label: t('start.chooseVideos'), icon: Film },
    { value: 'folder', label: t('start.openFolder'), icon: Folder },
]);

const details = ({ info, file, error }: Video) => {
    if (error) return t(`error.${error}.short`);
    const size = bytes(file.size, lang.value);
    return info?.duration ? `${clock(info.duration)} · ${size}` : size;
};

function choose(video: Video) {
    current.value = video;
    emit('choose');
}

function select(videos: Video[], on: boolean) {
    const next = new Set(selected.value);
    for (const { id } of videos) {
        if (on) next.add(id);
        else next.delete(id);
    }
    selected.value = next;
}

const root = ref<HTMLElement>();
async function removeSelected() {
    remove([...selected.value]);
    await nextTick();
    // The button is gone, and without videos to show the checkbox is disabled
    root.value?.querySelector<HTMLElement>(`input[type=${shown.value.length ? 'checkbox' : 'search'}]`)?.focus();
}
</script>

<template>
    <!-- No scroll anchor in the narrow layout: the preview above grows while it is read and would be pushed away -->
    <nav
        ref="root"
        :aria-label="t('list.title')"
        class="flex shrink-0 flex-col gap-2 border-line bg-card p-3 max-wide:order-3 max-wide:border-t max-wide:[overflow-anchor:none] wide:w-[272px] wide:overflow-y-auto wide:border-e"
    >
        <div class="flex h-9 shrink-0 items-center justify-between ps-1.5">
            <h2 class="text-[13px] font-semibold text-muted">{{ t('list.title') }}</h2>
            <Menu
                :items="additions"
                placement="bottom-end"
                @select="(value) => take(value === 'files' ? pickFiles() : pickFolder())"
            >
                <IconButton :icon="Plus" :label="t('list.add')" :loading="taking" variant="text" class="size-9!" />
            </Menu>
        </div>
        <SearchField v-model="query" as="div" :label="t('list.search')" :placeholder="t('list.search')" />
        <div class="flex min-h-8 shrink-0 items-center gap-1.5 ps-1">
            <Checkbox
                :checked="all"
                :disabled="!shown.length"
                :aria-label="t('list.selectAll')"
                @update:checked="(on) => select(shown, on === true)"
            />
            <span role="status" class="ps-1.5 text-[13px] text-muted">
                {{
                    selected.size
                        ? t('list.selected', { count: selected.size, total: list.length })
                        : t('list.selectAll')
                }}
            </span>
        </div>
        <ul class="flex flex-col gap-0.5">
            <li
                v-for="video in shown"
                :key="video.id"
                class="flex items-center rounded-lg ps-1 hover:bg-line"
                :class="{ 'bg-line': video.id === current?.id }"
            >
                <Checkbox
                    :checked="selected.has(video.id)"
                    :aria-label="t('list.select', { name: video.file.name })"
                    class="py-3"
                    @update:checked="(on) => select([video], on === true)"
                />
                <button
                    type="button"
                    :aria-current="video.id === current?.id"
                    class="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg p-1.5 ps-2.5 text-start focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-fg"
                    @click="choose(video)"
                >
                    <span
                        class="flex h-8 w-14 shrink-0 items-center justify-center overflow-hidden rounded bg-line"
                        :class="video.error ? 'text-warn' : 'text-muted'"
                    >
                        <Warning v-if="video.error" />
                        <img v-else-if="video.thumb" :src="video.thumb" alt="" class="size-full object-cover" />
                        <Film v-else />
                    </span>
                    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span
                            dir="ltr"
                            class="truncate text-start text-[13px] font-medium rtl:text-end"
                            :title="video.file.name"
                        >
                            {{ video.file.name }}
                        </span>
                        <span class="text-xs" :class="video.error ? 'text-warn' : 'text-muted'">
                            <bdi>{{ details(video) }}</bdi>
                        </span>
                    </span>
                </button>
            </li>
        </ul>
        <p role="status" class="ps-1.5 text-[13px] leading-normal text-muted empty:hidden">
            {{ shown.length ? '' : t('list.noMatch') }}
        </p>
        <p role="status" class="ps-1.5 text-[13px] leading-normal text-warn empty:hidden">
            {{ nothingFound ? t('start.noVideos') : '' }}
        </p>
        <div v-if="selected.size" class="flex flex-col gap-2 rounded-xl border border-line-2 p-3">
            <Button
                block
                :leading-icon="Download"
                :disabled="chosen.every(({ error }) => error) || saving?.kind === 'running'"
                @click="start(chosen)"
            >
                {{ t('list.saveSelection') }}
            </Button>
            <Button variant="outline" block :leading-icon="Trash" @click="removeSelected">
                {{ t('list.remove') }}
            </Button>
        </div>
        <PageLinks class="mt-auto px-1.5 pt-2" />
    </nav>
</template>
