<script setup lang="ts">
import { t } from '../../i18n';
import { Back } from '../icons';
import PageLinks from '../PageLinks.vue';

defineProps<{ title: string; intro: string }>();
</script>

<template>
    <main class="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-7 p-4 sm:px-6 sm:pt-8">
        <a
            href="#"
            class="inline-flex min-h-7 items-center gap-1.5 self-start rounded-sm text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg"
        >
            <Back class="rtl:-scale-x-100" />
            {{ t('batch.back') }}
        </a>
        <div class="flex flex-col gap-2.5">
            <h1 tabindex="-1" class="text-[26px] leading-tight font-semibold tracking-[-0.03em] outline-none">
                {{ title }}
            </h1>
            <p class="text-[15px] leading-relaxed text-pretty text-muted">{{ intro }}</p>
        </div>
        <slot />
    </main>
    <footer class="mx-auto w-full max-w-3xl p-4 sm:px-6 sm:pb-8"><PageLinks /></footer>
</template>
