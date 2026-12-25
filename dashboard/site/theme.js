// Theme: sets data-theme on <html> from this device's choice before the page paints (a classic script in
// <head>, before the stylesheets), runs the picker in the top bar (#theme in index.html), follows a change
// made in another tab, and sets the theme's favicon. Themes: style.css (Cyberpunk's variables, the base) and
// themes/<id>.css; the first in THEMES, Callisto, is the default.
// The apps follow through the bserver_theme cookie (Caddy picks their palette from it, proxy/Caddyfile);
// a change fires "bserver-theme" on window, and app.js reloads the apps open in the dashboard.
(() => {
  // Also an <option> each in index.html, a palette each in themes/apps/, and the same names in the map in
  // proxy/Caddyfile and in terminal/session.sh (dashboard/theme.test.mjs checks). The first is the default.
  const THEMES = ['callisto', 'callisto-dark', 'cyberpunk', 'starship', 'nordic', 'latte', 'garden', 'graphite'];
  const KEY = 'bserver:theme';
  const root = document.documentElement;
  // Each theme's favicon, its helmet (brand/icon-<id>.png, made by brand/make-brand.js; theme.test.mjs checks).
  const icon = document.querySelector('link[rel="icon"]'); // index.html has one, offline.html none

  function setIcon() {
    const href = `brand/icon-${root.dataset.theme}.png`;
    if (icon && icon.getAttribute('href') !== href) icon.setAttribute('href', href);
  }

  // The phone browser's toolbar takes the theme's --theme-color (empty until the stylesheets have loaded).
  function paintToolbar() {
    const color = getComputedStyle(root).getPropertyValue('--theme-color').trim();
    if (color) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
  }

  function apply(id) {
    const before = root.dataset.theme;
    root.dataset.theme = THEMES.includes(id) ? id : THEMES[0];
    // For every example.com address, renewed on each visit: Safari keeps a cookie a script sets for 7 days
    // only, and 400 days is the most Chrome keeps one. Not secret, so a script setting it is fine.
    document.cookie = `bserver_theme=${root.dataset.theme}; Domain=example.com; Path=/; Max-Age=34560000; SameSite=Lax; Secure`;
    const picker = document.getElementById('theme');
    if (picker) picker.value = root.dataset.theme;
    setIcon();
    paintToolbar();
    if (before && before !== root.dataset.theme) dispatchEvent(new Event('bserver-theme'));
  }

  let stored = null;
  try {
    stored = localStorage.getItem(KEY);
  } catch {
    // Storage turned off: the default theme.
  }
  apply(stored);

  // Another tab changed it (storage events only reach the other tabs).
  addEventListener('storage', (e) => {
    if (e.key === KEY) apply(e.newValue);
  });

  document.addEventListener('DOMContentLoaded', () => {
    apply(root.dataset.theme); // the picker exists now, and the stylesheets have loaded
    document.getElementById('theme')?.addEventListener('change', (e) => {
      apply(e.target.value);
      try {
        localStorage.setItem(KEY, root.dataset.theme);
      } catch {
        // Not remembered: this page only.
      }
    });
  });
})();
