import { onMounted, onUnmounted, ref } from 'vue';

/** Whether a media query applies, now and after every change */
export function useMedia(query: string) {
    const list = matchMedia(query);
    const matches = ref(list.matches);
    const read = () => (matches.value = list.matches);
    onMounted(() => list.addEventListener('change', read));
    onUnmounted(() => list.removeEventListener('change', read));
    return matches;
}
