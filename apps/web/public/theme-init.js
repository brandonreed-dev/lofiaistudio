/*
 * First-paint theme.
 *
 * The shell's `useThemeSync` owns the durable value; this only reads the cache the shell writes
 * (`localStorage['localai-theme']`) so the page does not flash dark before a light choice is
 * applied. Dark is the default when there is no cache.
 */
(function () {
  try {
    var cached = JSON.parse(localStorage.getItem('localai-theme') || 'null');
    var theme = cached === 'light' || cached === 'dark' || cached === 'system' ? cached : 'dark';
    if (theme === 'system') {
      theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    document.documentElement.classList.toggle('dark', theme === 'dark');
  } catch (error) {
    // A storage or JSON failure must not stop the app from loading.
  }
})();
