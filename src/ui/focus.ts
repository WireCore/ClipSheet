import { nextTick } from 'vue';

/** For when the focused element disappears: the visible heading of the page, the view or the preview takes over */
export async function focusHeading() {
    await nextTick();
    [...document.querySelectorAll('h1')].find((heading) => heading.checkVisibility())?.focus();
}
