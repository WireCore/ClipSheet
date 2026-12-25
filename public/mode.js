// A classic script in the head, so that the chosen mode is there before the first paint; see AppHeader.vue
try {
    const mode = localStorage.getItem('clipsheet.mode');
    if (mode === 'light' || mode === 'dark') document.documentElement.dataset.mode = mode;
} catch {
    // Without storage the page follows the system
}
// An older browser stops while it loads the app. After that the app has replaced the hint.
window.addEventListener('error', () => {
    const hint = document.getElementById('too-old');
    if (hint) hint.hidden = false;
});
