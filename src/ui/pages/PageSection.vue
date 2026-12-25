<script setup lang="ts">
defineProps<{ title: string }>();
</script>

<template>
    <section class="flex flex-col gap-1.5 text-[15px] leading-relaxed text-pretty text-muted">
        <h2 class="text-lg leading-snug font-semibold tracking-[-0.015em] text-fg">{{ title }}</h2>
        <slot />
    </section>
</template>
