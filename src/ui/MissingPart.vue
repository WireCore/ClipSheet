<script setup lang="ts">
import { Alert, Button } from '@wirecore/wirelayer-vue';
import { t } from '../i18n';

defineEmits<{ retry: []; dismiss: [] }>();
</script>

<template>
    <Alert
        status="warn"
        :title="t('error.module.title')"
        dismissible
        :dismiss-label="t('module.dismiss')"
        class="mx-auto w-full max-w-[820px]"
        @dismiss="$emit('dismiss')"
    >
        <p class="text-pretty">{{ t('error.module.text') }}</p>
        <Button variant="outline" size="sm" class="mt-2" @click="$emit('retry')">{{ t('error.retry') }}</Button>
    </Alert>
</template>
