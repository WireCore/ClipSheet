import { createApp } from 'vue';
import App from './App.vue';
import { ownFonts } from './draw/fonts';
import { detectLang, LANGS, setLang } from './i18n';
import { startPreload } from './preload';
import { localGet } from './store/kv';
import { usePictures } from './store/pictures';
import { keepSettings } from './store/settings';
import { useTemplates } from './store/templates';
import './style.css';

// Before anything is shown that needs one
ownFonts();
keepSettings();
usePictures().restore();
void useTemplates().load();

const chosen = LANGS.find(({ code }) => code === localGet('lang'))?.code;
void setLang(chosen ?? detectLang(navigator.languages)).then(() => {
    createApp(App).mount('#app');
    // The worker of the dev server is not a single file
    if (import.meta.env.PROD) startPreload();
});
