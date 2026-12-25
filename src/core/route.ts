import { ref } from 'vue';

const PAGES = ['help', 'licenses', 'privacy'] as const;
type Route = 'app' | (typeof PAGES)[number];

const read = (): Route => PAGES.find((page) => location.hash === `#${page}`) ?? 'app';

/** Read only: it is changed by links such as #help */
export const route = ref<Route>(read());
window.addEventListener('hashchange', () => (route.value = read()));
