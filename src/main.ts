import { createApp } from 'vue';
import App from './App.vue';
import { detectLang, setLang } from './i18n';
import './style.css';

void setLang(detectLang(navigator.languages)).then(() => createApp(App).mount('#app'));
