<script setup lang="ts">
import { Alert, Progress } from '@wirecore/wirelayer-vue';
import { t } from '../i18n';

/** `progress`: percent of the frames, null when nothing is being read */
defineProps<{ progress: number | null }>();
defineEmits<{ dismiss: [] }>();
</script>

<template>
    <Alert
        :title="t('module.title')"
        dismissible
        :dismiss-label="t('module.dismiss')"
        class="mx-auto w-full max-w-[820px]"
        @dismiss="$emit('dismiss')"
    >
        <p class="text-pretty">{{ t('module.text') }}</p>
        <!-- frames can arrive faster than the bar's transition, which then restarts each time and never moves -->
        <Progress
            v-if="progress !== null"
            class="mt-2"
            :value="progress"
            :label="t('preview.reading')"
            hide-label
            :classes="{ range: 'transition-none' }"
        />
    </Alert>
</template>
