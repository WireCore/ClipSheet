<script setup lang="ts">
import { Button, Field, Input } from '@wirecore/wirelayer-vue';
import { computed } from 'vue';
import { readVars, showVars, type NameParts } from '../core/filename';
import { t } from '../i18n';

/** A text with placeholders: kept as {name} and so on, shown in the language of the user. */
const props = defineProps<{ label: string; insert: (keyof NameParts)[]; separator: string }>();
const pattern = defineModel<string>({ required: true });

const labels = computed(() => ({
    name: t('var.name'),
    grid: t('var.grid'),
    date: t('var.date'),
    duration: t('var.duration'),
}));
const text = computed({
    get: () => showVars(pattern.value, labels.value),
    set: (value) => (pattern.value = readVars(value, labels.value)),
});
const add = (key: string) => (pattern.value += `${pattern.value && props.separator}{${key}}`);
</script>

<template>
    <Field :label="label">
        <Input v-model="text" autocomplete="off" spellcheck="false" />
    </Field>
    <div role="group" :aria-label="t('text.insert')" class="flex flex-wrap gap-1.5">
        <Button v-for="key in insert" :key="key" variant="outline" size="sm" @click="add(key)">
            {{ labels[key] }}
        </Button>
    </div>
</template>
