<script setup lang="ts">
import { route } from '../core/route';
import { t } from '../i18n';
</script>

<template>
    <div class="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
        <a
            v-for="[page, name] in [
                ['help', 'app.help'],
                ['licenses', 'app.licences'],
                ['privacy', 'app.privacy'],
            ]"
            :key="page"
            :href="`#${page}`"
            :aria-current="route === page ? 'page' : undefined"
            class="inline-flex min-h-7 items-center rounded-sm underline underline-offset-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg"
        >
            {{ t(name!) }}
        </a>
    </div>
</template>
