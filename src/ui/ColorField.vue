<script setup lang="ts">
import { ColorPicker, ToggleButton } from '@wirecore/wirelayer-vue';
import { t } from '../i18n';

/** With `auto`, the color that is used for null, there is a way back to it */
defineProps<{ label: string; auto?: string }>();
const color = defineModel<string | null>({ required: true });
</script>

<template>
    <div role="group" :aria-label="label" class="flex min-h-10 items-center gap-2">
        <span class="flex-1 font-medium" aria-hidden="true">{{ label }}</span>
        <ToggleButton
            v-if="auto"
            size="sm"
            :pressed="color === null"
            @update:pressed="(pressed) => (color = pressed ? null : auto!)"
        >
            {{ t('unit.auto') }}
        </ToggleButton>
        <ColorPicker
            :aria-label="label"
            class="w-32!"
            :classes="{ valueText: '[direction:ltr]', input: '[direction:ltr]' }"
            :model-value="color ?? auto"
            @update:model-value="(value) => (color = value)"
        />
    </div>
</template>
