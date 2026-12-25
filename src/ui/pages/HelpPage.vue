<script setup lang="ts">
import { t } from '../../i18n';
import FormatList from '../FormatList.vue';
import PageSection from './PageSection.vue';
import TextPage from './TextPage.vue';
</script>

<template>
    <TextPage :title="t('app.help')" :intro="t('help.intro')">
        <PageSection
            v-for="topic in ['formats', 'swap', 'settings', 'place', 'content']"
            :key="topic"
            :title="t(`help.${topic}.title`)"
        >
            <FormatList v-if="topic === 'formats'" class="justify-start! py-1" />
            <p>{{ t(`help.${topic}.text`) }}</p>
        </PageSection>
    </TextPage>
</template>
