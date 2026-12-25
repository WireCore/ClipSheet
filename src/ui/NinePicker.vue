<script setup lang="ts">
import { useId } from 'vue';
import { POSITIONS, type Pos9 } from '../core/settings';
import { t } from '../i18n';

/** Nine positions as radio buttons, which bring the arrow keys with them */
defineProps<{ label: string }>();
const position = defineModel<Pos9>({ required: true });
const name = useId();

const across = { l: 'justify-start', c: 'justify-center', r: 'justify-end' };
const down = { t: 'items-start', m: 'items-center', b: 'items-end' };
const place = (pos: Pos9) => [across[pos[1] as 'l' | 'c' | 'r'], down[pos[0] as 't' | 'm' | 'b']];
</script>

<template>
    <div role="radiogroup" :aria-label="label" dir="ltr" class="grid grid-cols-3 gap-1">
        <label
            v-for="pos in POSITIONS"
            :key="pos"
            :title="t(`pos.${pos}`)"
            :class="place(pos)"
            class="flex h-8 cursor-pointer rounded-md border border-line-2 p-1.5 has-checked:border-primary has-checked:bg-line has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-fg"
        >
            <input
                v-model="position"
                type="radio"
                :name="name"
                :value="pos"
                :aria-label="t(`pos.${pos}`)"
                class="peer sr-only"
            />
            <span
                class="h-1.5 w-5 rounded-xs bg-line-strong peer-checked:bg-fg forced-colors:bg-[GrayText] forced-colors:peer-checked:bg-[Highlight]"
            />
        </label>
    </div>
</template>
