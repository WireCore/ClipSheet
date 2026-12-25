<script setup lang="ts">
import { Alert } from '@wirecore/wirelayer-vue';
import { computed } from 'vue';
import { t } from '../i18n';
import { usePictures, type PictureKey } from '../store/pictures';
import { useSettings } from '../store/settings';

/** The button that had the focus is gone */
const emit = defineEmits<{ dismiss: [] }>();
const { settings } = useSettings();
const { lost } = usePictures();

const missing = computed(() => (['image', 'logo'] as const).filter((key) => settings[key] && lost[key]));
function dismiss(key: PictureKey) {
    lost[key] = false;
    emit('dismiss');
}
</script>

<template>
    <Alert
        v-for="key in missing"
        :key="key"
        status="danger"
        :title="t(`image.lost.${key}.title`)"
        dismissible
        :dismiss-label="t('save.dismiss')"
        @dismiss="dismiss(key)"
    >
        <p class="text-pretty">{{ t(`image.lost.${key}.text`) }}</p>
    </Alert>
</template>
