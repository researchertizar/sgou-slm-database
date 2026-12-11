// Runs before the app bundle to apply the saved/system theme without a visible first-paint flash.
(function () {
  try {
    var q = new URLSearchParams(location.search);
    if (q.get('og') === '1') {
      document.documentElement.classList.add('og-mode');
    }
    var urlTheme = q.get('theme');
    if (urlTheme === 'light' || urlTheme === 'dark') {
      document.documentElement.setAttribute('data-theme', urlTheme);
      return;
    }
    var raw = localStorage.getItem('sgou-st-theme');
    var theme = raw ? JSON.parse(raw) : (localStorage.getItem('sgou-theme-v2') || 'system');
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.setAttribute('data-theme', theme);
    }
  } catch (_) {}
})();
