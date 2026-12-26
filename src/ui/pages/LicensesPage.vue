<script setup lang="ts">
import { Alert, Button } from '@wirecore/wirelayer-vue';
import { onUnmounted, ref } from 'vue';
import noticesUrl from '../../../THIRD_PARTY_NOTICES.md?url';
import { keep } from '../../core/kept';
import { parseNotices, type Notice } from '../../core/notices';
import { t } from '../../i18n';
import ExternalLink from './ExternalLink.vue';
import PageSection from './PageSection.vue';
import TextPage from './TextPage.vue';

const FFMPEG = '9.1';
const MEDIABUNNY = '1.66.8';
const REPOSITORY = 'https://github.com/WireCore/ClipSheet';

/** `name`: null if it is translated */
const parts = [
    { key: 'clipsheet', name: 'ClipSheet', license: 'MIT' },
    { key: 'wirelayer', name: 'WireLayer', license: 'MIT' },
    { key: 'vue', name: 'Vue, Ark UI, Zag.js', license: 'MIT' },
    { key: 'lucide', name: 'Lucide', license: 'ISC, MIT' },
    { key: 'fonts', name: null, license: 'OFL-1.1' },
    { key: 'mediabunny', name: 'Mediabunny', license: 'MPL-2.0' },
    { key: 'ffmpeg', name: 'FFmpeg', license: 'LGPL-2.1+' },
];

/** null until they are loaded */
const texts = ref<Notice[] | null>(null);
const failed = ref(false);
/** The same file, which is on the server only until the next version */
const file = ref(noticesUrl);
let left = false;
onUnmounted(() => {
    left = true;
    URL.revokeObjectURL(file.value);
});

async function load() {
    failed.value = false;
    try {
        const notices = await keep(noticesUrl);
        const all = parseNotices(await notices.text());
        if (left) return;
        texts.value = all;
        file.value = URL.createObjectURL(notices);
    } catch {
        failed.value = true;
    }
}
void load();
</script>

<template>
    <TextPage :title="t('app.licences')" :intro="t('licenses.intro')">
        <PageSection :title="t('licenses.parts')">
            <!-- Focusable, because on a narrow screen it can be scrolled sideways -->
            <div
                role="region"
                :aria-label="t('licenses.parts')"
                tabindex="0"
                class="mt-1 overflow-x-auto rounded-[20px] border border-line bg-card text-sm leading-normal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg"
            >
                <table class="w-full min-w-[560px] table-fixed border-separate border-spacing-0 text-start">
                    <thead>
                        <tr class="text-xs *:border-b *:border-line *:px-4 *:py-2.5 *:text-start *:font-semibold">
                            <th scope="col" class="w-[26%]">{{ t('licenses.part') }}</th>
                            <th scope="col" class="w-[22%]">{{ t('licenses.license') }}</th>
                            <th scope="col">{{ t('licenses.purpose') }}</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr
                            v-for="{ key, name, license } in parts"
                            :key="key"
                            class="*:border-b *:border-line *:px-4 *:py-[11px] *:text-start last:*:border-b-0"
                        >
                            <th scope="row" class="font-medium text-fg">
                                <bdi>{{ name ?? t(`licenses.${key}.name`) }}</bdi>
                            </th>
                            <td class="font-mono text-[13px] text-fg">
                                <bdi>{{ license }}</bdi>
                            </td>
                            <td>{{ t(`licenses.${key}.purpose`) }}</td>
                        </tr>
                    </tbody>
                </table>
            </div>
        </PageSection>
        <PageSection :title="t('licenses.build.title')">
            <p>{{ t('licenses.build.text', { version: FFMPEG }) }}</p>
        </PageSection>
        <PageSection :title="t('licenses.source')">
            <ExternalLink :href="REPOSITORY">ClipSheet</ExternalLink>
            <ExternalLink :href="`${REPOSITORY}/tree/v1.0.0/tools/ffmpeg`">{{ t('licenses.recipe') }}</ExternalLink>
            <ExternalLink :href="`https://ffmpeg.org/releases/ffmpeg-${FFMPEG}.tar.xz`">
                {{ `FFmpeg ${FFMPEG}` }}
            </ExternalLink>
            <ExternalLink :href="`https://github.com/Vanilagy/mediabunny/tree/v${MEDIABUNNY}`">
                {{ `Mediabunny ${MEDIABUNNY}` }}
            </ExternalLink>
        </PageSection>
        <PageSection :title="t('licenses.texts')">
            <p>{{ t('licenses.original') }}</p>
            <Alert v-if="failed" status="danger" :title="t('licenses.failed')">
                <Button variant="outline" size="sm" class="mt-2" @click="load">{{ t('error.retry') }}</Button>
            </Alert>
            <div v-if="texts" lang="en" dir="ltr" class="mt-1 border-t border-line text-sm">
                <details v-for="{ title, note, text } in texts" :key="title" class="border-b border-line">
                    <summary
                        class="cursor-pointer rounded-sm py-2.5 font-medium text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg"
                    >
                        {{ title }}
                    </summary>
                    <p class="pb-3 wrap-anywhere whitespace-pre-line">{{ note }}</p>
                    <pre v-if="text" class="pb-4 font-mono text-xs leading-normal wrap-anywhere whitespace-pre-wrap">{{
                        text
                    }}</pre>
                </details>
            </div>
            <a
                :href="file"
                download="THIRD_PARTY_NOTICES.md"
                class="mt-1 self-start rounded-sm text-fg underline underline-offset-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg"
            >
                {{ t('licenses.download') }}
            </a>
        </PageSection>
    </TextPage>
</template>
