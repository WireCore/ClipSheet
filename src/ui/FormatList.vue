<script setup lang="ts">
import { Badge } from '@wirecore/wirelayer-vue';
import { EXTENSIONS } from '../files/intake';

const names = EXTENSIONS.map((ext) => (ext === 'webm' ? 'WebM' : ext.toUpperCase()));
</script>

<template>
    <ul class="flex flex-wrap justify-center gap-1.5">
        <li v-for="name in names" :key="name" class="flex">
            <Badge class="text-[11px]!">{{ name }}</Badge>
        </li>
    </ul>
</template>
