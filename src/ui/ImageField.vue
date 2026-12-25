<script setup lang="ts">
import { Alert, Button, IconButton } from '@wirecore/wirelayer-vue';
import { computed, nextTick, ref } from 'vue';
import { t } from '../i18n';
import { usePictures, type PictureKey } from '../store/pictures';
import { Picture, Trash } from './icons';

const props = defineProps<{ picture: PictureKey }>();
const { pictures, reading, errors, choose, remove } = usePictures();

const current = computed(() => pictures[props.picture]);
const error = computed(() => errors[props.picture]);

const root = ref<HTMLElement>();
/** The button that was clicked disappears */
async function focusChoose() {
    await nextTick();
    root.value?.querySelector<HTMLElement>('[data-choose]')?.focus();
}
function clear() {
    remove(props.picture);
    void focusChoose();
}
function dismiss() {
    errors[props.picture] = null;
    void focusChoose();
}
</script>

<template>
    <div ref="root" class="flex flex-col gap-2">
        <div class="flex min-h-11 items-center gap-2.5 rounded-lg border border-line-2 py-1.5 ps-3 pe-1.5">
            <Picture class="text-muted" />
            <span role="status" class="flex min-w-0 flex-1 text-[13px]">
                <template v-if="reading[picture]">{{ t('image.reading') }}</template>
                <span v-else-if="current?.name" dir="ltr" class="truncate" :title="current.name">{{
                    current.name
                }}</span>
                <template v-else>{{ t(current ? 'image.stored' : 'image.none') }}</template>
            </span>
            <div class="flex shrink-0 items-center">
                <Button data-choose variant="text" size="sm" @click="choose(picture)">
                    {{ current ? t('image.replace') : t('image.choose') }}
                </Button>
                <IconButton
                    v-if="current"
                    :icon="Trash"
                    :label="t('image.remove')"
                    variant="text"
                    size="sm"
                    @click="clear"
                />
            </div>
        </div>
        <Alert
            v-if="error"
            status="danger"
            :title="t(`image.error.${error}.title`)"
            dismissible
            :dismiss-label="t('save.dismiss')"
            @dismiss="dismiss"
        >
            <p class="text-pretty">{{ t(`image.error.${error}.text`) }}</p>
        </Alert>
    </div>
</template>
