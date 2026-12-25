<script setup lang="ts">
import { Button, IconButton, Menu, useColorScheme, type MenuEntry } from '@wirecore/wirelayer-vue';
import { computed, ref } from 'vue';
import { lang, LANGS, setLang, t, type Lang } from '../i18n';
import { localSet } from '../store/kv';
import { Down, Globe, Lock, Sun } from './icons';

const items = computed<MenuEntry[]>(() => [
    {
        type: 'radio',
        name: 'lang',
        value: lang.value,
        items: LANGS.map(({ code, name }) => ({ value: code, label: name, closeOnSelect: true })),
    },
]);

const language = computed(() => LANGS.find(({ code }) => code === lang.value)!.name);

function chooseLang(value: Lang) {
    localSet('lang', value);
    void setLang(value);
}

// Without a choice the page follows the system
const system = useColorScheme();
/** public/mode.js has set the one of the last visit */
const chosen = ref(document.documentElement.dataset.mode);
function toggleMode() {
    chosen.value = (chosen.value ?? system.value) === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.mode = chosen.value;
    localSet('mode', chosen.value);
}
</script>

<template>
    <header class="flex h-14 shrink-0 items-center gap-1 border-b border-line bg-card px-4 sm:gap-3">
        <span class="flex items-center gap-2.5" dir="ltr">
            <svg aria-hidden="true" width="32" height="32" viewBox="-6 0 112 112" class="shrink-0">
                <polygon
                    points="50,6 93.3,31 93.3,81 50,106 6.7,81 6.7,31"
                    fill="#0B0E14"
                    stroke="#1A1F2A"
                    stroke-width="8"
                    stroke-linejoin="round"
                />
                <g fill="none" stroke="#FFB020" stroke-width="6" stroke-linejoin="round">
                    <polygon points="50,15 85.5,35.5 85.5,76.5 50,97 14.5,76.5 14.5,35.5" />
                    <path d="M29 40H71V72H29Z" />
                    <path d="M50 40V72M29 56H71" />
                </g>
                <path d="M53 59H68V69H53Z" fill="#FFB020" />
            </svg>
            <span class="text-base font-bold tracking-tight">ClipSheet</span>
        </span>
        <span class="flex-1" />
        <span
            class="flex items-center gap-[7px] text-[11px] leading-tight text-muted max-sm:max-w-[104px] sm:text-[13px]"
        >
            <Lock class="size-3.5!" />
            <span>{{ t('app.lock') }}</span>
        </span>
        <Menu :items="items" placement="bottom-end" @value-change="(_, value) => chooseLang(value as Lang)">
            <Button
                variant="text"
                size="sm"
                class="h-9!"
                :aria-label="t('join.pair', { label: t('app.language'), value: language })"
            >
                <Globe />
                <span class="max-sm:hidden">{{ language }}</span>
                <Down class="size-3.5! text-muted" />
            </Button>
        </Menu>
        <IconButton :icon="Sun" :label="t('app.mode')" variant="text" class="size-9!" @click="toggleMode" />
    </header>
</template>
