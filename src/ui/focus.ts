import { nextTick } from 'vue';

/** For when the focused element disappears: the heading of the view or of the preview takes over */
export async function focusHeading() {
    await nextTick();
    document.querySelector<HTMLElement>('h1')?.focus();
}
