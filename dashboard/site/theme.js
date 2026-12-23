// Theme: sets data-theme on <html> from this device's choice before the page paints (a classic script in
// <head>, before the stylesheets), runs the picker in the top bar (#theme in index.html), follows a change
// made in another tab, and names the site for the theme. Themes: style.css (Cyberpunk, the default) and
// themes/<id>.css.
// The apps follow through the bserver_theme cookie (Caddy picks their palette from it, proxy/Caddyfile);
// a change fires "bserver-theme" on window, and app.js reloads the apps open in the dashboard.
(() => {
  // Also an <option> each in index.html, a palette each in themes/apps/, and the same names in the map in
  // proxy/Caddyfile and in terminal/session.sh (dashboard/theme.test.mjs checks). The first is the default.
  const THEMES = ['cyberpunk', 'starship', 'nordic', 'steampunk', 'latte', 'periwinkle', 'matcha'];
  const KEY = 'bserver:theme';
  const root = document.documentElement;
  // The Creamy themes (themes/creamy.css) call the site "Fserver", and its favicon is an F key in their
  // --creamy-accent and --creamy-ink (themes/<id>.css; theme.test.mjs checks). Every other theme: "bserver".
  const CREAMY = { latte: ['#cc975e', '#45301f'], periwinkle: ['#a3afdd', '#2c3354'], matcha: ['#a5b8aa', '#2d3a22'] };
  const keyIcon = ([face, ink]) => 'data:image/svg+xml,' + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'>"
    + `<rect width='32' height='32' rx='8' fill='${ink}'/><rect width='32' height='28' rx='8' fill='${face}'/>`
    + `<text x='16' y='21' font-size='20' font-weight='700' font-family='system-ui,sans-serif' text-anchor='middle' fill='${ink}'>F</text></svg>`);
  const icon = document.querySelector('link[rel="icon"]'); // index.html has one, offline.html none
  const ICON = icon?.getAttribute('href'); // the cyan "b"

  // The theme's name for the site: the tab title, the favicon, <html data-name> (app.js's tab titles) and the
  // title in the top bar once it's parsed (the Creamy themes hide it until then, so "bserver" never shows).
  function rename() {
    const keys = CREAMY[root.dataset.theme];
    const name = keys ? 'Fserver' : 'bserver';
    const before = root.dataset.name || 'bserver'; // the pages are written with "bserver"
    root.dataset.name = name;
    document.title = document.title.split(' · ').map((part) => (part === before ? name : part)).join(' · ');
    const href = keys ? keyIcon(keys) : ICON;
    if (icon && icon.getAttribute('href') !== href) icon.setAttribute('href', href);
    const h1 = document.querySelector('h1');
    if (h1 && h1.dataset.text !== name) {
      h1.dataset.text = name;
      h1.firstElementChild.textContent = name; // the link home
    }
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
    rename();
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

  // Parsed: name the title now, not at DOMContentLoaded, which waits for app.js (the Creamy themes hide it till then).
  document.addEventListener('readystatechange', rename, { once: true });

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
