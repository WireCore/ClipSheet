<script setup lang="ts">
import { Alert, Button, LocaleProvider } from '@wirecore/wirelayer-vue';
import { nextTick, onMounted, onUnmounted, watch, watchEffect } from 'vue';
import { route } from './core/route';
import { fromDrop } from './files/intake';
import { lang, missing, setLang, t } from './i18n';
import { useBatch } from './store/batch';
import { useVideos } from './store/videos';
import AppHeader from './ui/AppHeader.vue';
import BatchView from './ui/BatchView.vue';
import EditorView from './ui/EditorView.vue';
import { focusHeading } from './ui/focus';
import HelpPage from './ui/pages/HelpPage.vue';
import LicensesPage from './ui/pages/LicensesPage.vue';
import PrivacyPage from './ui/pages/PrivacyPage.vue';
import StartView from './ui/StartView.vue';

const { list, take } = useVideos();
const { status } = useBatch();

watch([() => list.value.length > 0, () => status.value === 'idle'], focusHeading);

async function loadLanguage() {
    await setLang(missing.value!);
    if (!missing.value) void focusHeading();
}
function dismiss() {
    missing.value = null;
    void focusHeading();
}

const TITLES = { help: 'app.help', licenses: 'app.licences', privacy: 'app.privacy' };
watchEffect(() => {
    document.title = route.value === 'app' ? 'ClipSheet' : `${t(TITLES[route.value])} | ClipSheet`;
});

/** The link in the app that was followed */
let opener: Element | null = null;
watch(route, async (now, before) => {
    if (before === 'app') opener = document.activeElement;
    await nextTick();
    if (now !== 'app') window.scrollTo(0, 0);
    else if (opener instanceof HTMLElement) {
        opener.focus();
        if (opener !== document.body && document.activeElement === opener) return;
    }
    void focusHeading();
});

// On the whole window: the browser would leave the page and open a dropped video or link, and the list would be lost
const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files');
/** Text and links, which can only be dropped into text fields */
const intoField = ({ target }: DragEvent) => target instanceof Element && target.matches(':read-write');
const allow = (event: DragEvent) => {
    if (!hasFiles(event)) {
        if (intoField(event)) return;
        event.dataTransfer!.dropEffect = 'none';
    }
    event.preventDefault();
};
const drop = (event: DragEvent) => {
    if (!hasFiles(event) && intoField(event)) return;
    event.preventDefault();
    if (!hasFiles(event)) return;
    void take(fromDrop(event));
    // The pages do not show what became of them
    location.hash = '';
};
onMounted(() => {
    window.addEventListener('dragover', allow);
    window.addEventListener('drop', drop);
});
onUnmounted(() => {
    window.removeEventListener('dragover', allow);
    window.removeEventListener('drop', drop);
});
</script>

<template>
    <LocaleProvider :locale="lang">
        <div class="flex min-h-dvh flex-col bg-bg font-sans text-sm leading-[1.4] text-fg">
            <AppHeader />
            <Alert
                v-if="missing"
                status="warn"
                :title="t('error.module.title')"
                dismissible
                :dismiss-label="t('module.dismiss')"
                class="mx-auto my-4 w-full max-w-[820px]"
                @dismiss="dismiss"
            >
                <p class="text-pretty">{{ t('error.module.text') }}</p>
                <Button variant="outline" size="sm" class="mt-2" @click="loadLanguage">{{ t('error.retry') }}</Button>
            </Alert>
            <!-- Only hidden while a page is open: a run goes on, and everything is as it was afterwards -->
            <div v-show="route === 'app'" class="contents">
                <BatchView v-if="status !== 'idle'" />
                <EditorView v-else-if="list.length" />
                <StartView v-else />
            </div>
            <HelpPage v-if="route === 'help'" />
            <LicensesPage v-else-if="route === 'licenses'" />
            <PrivacyPage v-else-if="route === 'privacy'" />
        </div>
    </LocaleProvider>
</template>
