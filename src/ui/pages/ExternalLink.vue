<script setup lang="ts">
defineProps<{ href: string }>();
</script>

<template>
    <!-- A new tab, because leaving the page would lose the list of videos -->
    <a
        :href="href"
        target="_blank"
        rel="noopener noreferrer"
        class="self-start rounded-sm text-fg underline underline-offset-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg"
    >
        <slot />
    </a>
</template>
