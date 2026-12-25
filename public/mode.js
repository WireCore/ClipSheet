// A classic script in the head, so that the chosen mode is there before the first paint; see AppHeader.vue
try {
    const mode = localStorage.getItem('clipsheet.mode');
    if (mode === 'light' || mode === 'dark') document.documentElement.dataset.mode = mode;
} catch {
    // Without storage the page follows the system
}
