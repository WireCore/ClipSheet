<script setup lang="ts">
import { Button, IconButton } from '@wirecore/wirelayer-vue';
import type { Component } from 'vue';
import { clock } from '../core/format';
import { t } from '../i18n';
import { Back, Close, FastBack, FastForward, Forward, Undo } from './icons';

defineProps<{ index: number; count: number; time: number }>();
defineEmits<{ move: [seconds: number]; reset: []; close: [] }>();

/** Begins with what can be seen on the button, for those who say it to press the button */
const name = (seconds: number) => {
    const count = Math.abs(seconds);
    const value = t(seconds < 0 ? 'frame.back' : 'frame.forward', { count });
    return t('join.pair', { label: t('frame.seconds', { seconds: count }), value });
};

const steps: { seconds: number; before?: Component; after?: Component }[] = [
    { seconds: -10, before: FastBack },
    { seconds: -1, before: Back },
    { seconds: 1, after: Forward },
    { seconds: 10, after: FastForward },
];
</script>

<template>
    <section
        :aria-label="t('frame.swap')"
        class="mx-auto flex w-full max-w-[820px] flex-wrap items-center gap-x-4 gap-y-2.5 rounded-xl border border-line-2 bg-card px-3.5 py-3"
        @keydown.esc="$emit('close')"
    >
        <div class="flex flex-[1_1_130px] flex-col gap-px" role="status">
            <span class="font-semibold">{{ t('frame.position', { index: index + 1, count }) }}</span>
            <span class="font-mono text-[13px] text-muted">{{ clock(time) }}</span>
        </div>
        <div class="flex items-center gap-1.5" dir="ltr">
            <Button
                v-for="{ seconds, before, after } in steps"
                :key="seconds"
                variant="outline"
                size="sm"
                class="h-9!"
                :leading-icon="before"
                :trailing-icon="after"
                :aria-label="name(seconds)"
                @click="$emit('move', seconds)"
            >
                {{ t('frame.seconds', { seconds: Math.abs(seconds) }) }}
            </Button>
        </div>
        <div class="flex items-center gap-0.5">
            <IconButton :icon="Undo" :label="t('frame.reset')" variant="text" class="size-9!" @click="$emit('reset')" />
            <IconButton
                :icon="Close"
                :label="t('frame.close')"
                variant="text"
                class="size-9!"
                @click="$emit('close')"
            />
        </div>
    </section>
</template>
