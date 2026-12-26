<script setup lang="ts">
import { CONTACT } from '../../core/contact';
import { t } from '../../i18n';
import ExternalLink from './ExternalLink.vue';
import PageSection from './PageSection.vue';
import TextPage from './TextPage.vue';

const GITHUB = 'https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement';
</script>

<template>
    <TextPage :title="t('app.privacy')" :intro="t('privacy.intro')">
        <PageSection
            v-for="topic in ['stored', 'delete', 'host', 'none']"
            :key="topic"
            :title="t(`privacy.${topic}.title`)"
        >
            <p>{{ t(`privacy.${topic}.text`) }}</p>
            <template v-if="topic === 'stored'">
                <p>{{ t('privacy.stored.where') }}</p>
                <p>{{ t('privacy.stored.shared') }}</p>
            </template>
            <template v-if="topic === 'delete'">
                <p>{{ t('privacy.delete.copies') }}</p>
                <p>{{ t('privacy.delete.all') }}</p>
            </template>
            <ExternalLink v-if="topic === 'host'" :href="GITHUB">{{ t('privacy.host.link') }}</ExternalLink>
        </PageSection>
        <PageSection :title="t('privacy.contact.title')">
            <template v-if="CONTACT.name && CONTACT.contact">
                <p>{{ CONTACT.name }}</p>
                <p class="wrap-anywhere">{{ CONTACT.contact }}</p>
            </template>
            <p v-else class="self-start rounded-md border border-dashed border-warn px-2 text-warn">
                {{ t('privacy.contact.missing') }}
            </p>
        </PageSection>
    </TextPage>
</template>
