// Run: node --test dashboard/theme.test.mjs
// site/theme.js's cookie for the apps and the site's name per theme, and that every file naming the themes (or
// linking their stylesheets) names the same ones, each palette's scheme included.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const COOKIE = (id) => `bserver_theme=${id}; Domain=example.com; Path=/; Max-Age=34560000; SameSite=Lax; Secure`;

const ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Ctext%3Eb%3C/text%3E%3C/svg%3E";

// Runs theme.js against a stand-in page: the stored choice, the cookies it writes, the events it fires, and
// the site's name in the tab title, the favicon and the top bar's title (there once the page is parsed).
function page(stored, title = 'bserver') {
  const win = new EventTarget();
  const root = { dataset: {} };
  const picker = { value: '', addEventListener: (type, fn) => { picker.change = fn; } };
  const icon = { href: ICON, getAttribute: () => icon.href, setAttribute: (name, value) => { icon.href = value; } };
  const h1 = { dataset: { text: 'bserver' }, firstElementChild: { textContent: 'bserver' } };
  const docEvents = {};
  const out = { cookies: [], themeEvents: 0, saved: undefined, root, win, picker, icon, h1, docEvents };
  win.addEventListener('bserver-theme', () => { out.themeEvents += 1; });
  const document = {
    documentElement: root,
    title,
    set cookie(value) { out.cookies.push(value); },
    getElementById: (id) => (id === 'theme' && docEvents.ready ? picker : null),
    querySelector: (sel) => (sel === 'link[rel="icon"]' ? icon : sel === 'h1' && docEvents.ready ? h1 : null),
    addEventListener: (type, fn) => { docEvents[type] = fn; },
  };
  out.document = document;
  vm.runInNewContext(read('./site/theme.js'), {
    document,
    localStorage: { getItem: () => stored, setItem: (key, value) => { out.saved = value; } },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    addEventListener: win.addEventListener.bind(win),
    dispatchEvent: win.dispatchEvent.bind(win),
    Event,
  });
  out.ready = () => { docEvents.ready = true; docEvents.DOMContentLoaded(); };
  out.storage = (newValue) => win.dispatchEvent(Object.assign(new Event('storage'), { key: 'bserver:theme', newValue }));
  return out;
}

test('the cookie carries the theme to every example.com address, from the first paint', () => {
  const p = page(null);
  assert.equal(p.root.dataset.theme, 'cyberpunk');
  assert.deepEqual(p.cookies, [COOKIE('cyberpunk')]);
  assert.equal(page('steampunk').cookies.at(-1), COOKIE('steampunk'));
});

test('only a known theme reaches the cookie', () => {
  for (const junk of ['x; Domain=example.net', 'Steampunk', '', 'cyberpunk2']) {
    assert.equal(page(junk).cookies.at(-1), COOKIE('cyberpunk'));
  }
});

test('a change fires bserver-theme once; loading the page fires none', () => {
  const p = page('nordic');
  p.ready();
  assert.equal(p.themeEvents, 0);
  p.picker.change({ target: { value: 'steampunk' } });
  assert.equal(p.themeEvents, 1);
  assert.equal(p.saved, 'steampunk');
  assert.equal(p.cookies.at(-1), COOKIE('steampunk'));
  p.storage('steampunk'); // another tab, same theme
  assert.equal(p.themeEvents, 1);
  p.storage('starship');
  assert.equal(p.themeEvents, 2);
  assert.equal(p.cookies.at(-1), COOKIE('starship'));
  p.storage(null); // cleared in another tab: back to the default
  assert.equal(p.themeEvents, 3);
  assert.equal(p.cookies.at(-1), COOKIE('cyberpunk'));
});

const CREAMY = ['latte', 'periwinkle', 'matcha']; // themes/creamy.css with each one's colours in themes/<id>.css
const colour = (id, name) => read(`./site/themes/${id}.css`).match(new RegExp(`${name}: (#[0-9a-f]{6});`))[1];
// What the stand-in page shows for the site's name.
const named = (p) => ({ title: p.document.title, name: p.root.dataset.name, text: p.h1.dataset.text, link: p.h1.firstElementChild.textContent });
const fserver = (title) => ({ title, name: 'Fserver', text: 'Fserver', link: 'Fserver' });
const bserver = (title) => ({ title, name: 'bserver', text: 'bserver', link: 'bserver' });

test('the Creamy themes call the site Fserver, with an F key in their colours for a favicon; the rest keep bserver', () => {
  for (const id of ['cyberpunk', 'starship', 'nordic', 'steampunk', ...CREAMY]) {
    const p = page(id);
    const creamy = CREAMY.includes(id);
    assert.equal(p.document.title, creamy ? 'Fserver' : 'bserver', `${id}: the tab, before the page paints`);
    p.docEvents.ready = true; // parsed, before app.js and DOMContentLoaded: creamy.css shows the title from here
    p.docEvents.readystatechange();
    assert.equal(p.h1.dataset.text, creamy ? 'Fserver' : 'bserver', `${id}: the title, once parsed`);
    p.ready();
    assert.deepEqual(named(p), creamy ? fserver('Fserver') : bserver('bserver'), id);
    if (!creamy) {
      assert.equal(p.icon.href, ICON, id);
      continue;
    }
    const svg = decodeURIComponent(p.icon.href.replace(/^data:image\/svg\+xml,/, ''));
    assert.match(svg, /^<svg xmlns='http:\/\/www\.w3\.org\/2000\/svg'.*>F<\/text><\/svg>$/, id);
    for (const name of ['--creamy-accent', '--creamy-ink']) assert.ok(svg.includes(`fill='${colour(id, name)}'`), `${id}: ${name}`);
  }
  assert.equal(page('matcha', 'bserver · offline').document.title, 'Fserver · offline');
});

test('a switch renames the site both ways, an open page or app included', () => {
  const p = page('nordic');
  p.ready();
  p.document.title = `Keys · ${p.root.dataset.name}`; // as app.js sets it
  p.picker.change({ target: { value: 'latte' } });
  assert.deepEqual(named(p), fserver('Keys · Fserver'));
  assert.notEqual(p.icon.href, ICON);
  p.storage('periwinkle'); // Creamy to Creamy
  assert.deepEqual(named(p), fserver('Keys · Fserver'));
  assert.ok(p.icon.href.includes(encodeURIComponent(colour('periwinkle', '--creamy-accent'))));
  p.storage('steampunk');
  assert.deepEqual(named(p), bserver('Keys · bserver'));
  assert.equal(p.icon.href, ICON);
});

test('each Creamy theme sets all five of its colours, and the shared design none', () => {
  const declared = (css) => [...css.matchAll(/(--creamy-[\w-]+)\s*:/g)].map((m) => m[1]).sort(); // inline ones too
  const five = ['--creamy-accent', '--creamy-accent-2', '--creamy-base', '--creamy-cap', '--creamy-ink'];
  for (const id of CREAMY) assert.deepEqual(declared(read(`./site/themes/${id}.css`)), five, id);
  const shared = declared(read('./site/themes/creamy.css'));
  for (const name of five) assert.ok(!shared.includes(name), name);
  const scoped = [...read('./site/themes/creamy.css').match(/html:is\(([^)]*)\)/)[1].matchAll(/data-theme="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(scoped, CREAMY, "creamy.css's :is() names every Creamy theme");
});

test('every stylesheet in themes/ is linked from index.html and offline.html and precached by sw.js', () => {
  const files = names('./site/themes/', '.css');
  assert.ok(files.includes('creamy'));
  for (const file of files) {
    assert.match(read('./site/index.html'), new RegExp(`<link rel="stylesheet" href="themes/${file}\\.css">`), file);
    assert.match(read('./site/offline.html'), new RegExp(`<link rel="stylesheet" href="/themes/${file}\\.css">`), file);
    assert.match(read('./site/sw.js'), new RegExp(`'/themes/${file}\\.css'`), file);
  }
});

const THEMES = JSON.parse(read('./site/theme.js').match(/const THEMES = (\[[^\]]*\])/)[1].replaceAll("'", '"'));
const names = (dir, ext) => readdirSync(new URL(dir, import.meta.url)).filter((f) => f.endsWith(ext)).map((f) => f.slice(0, -ext.length)).sort();

test('every file that lists the themes lists the same ones', () => {
  const sorted = [...THEMES].sort();
  assert.equal(THEMES[0], 'cyberpunk');
  const index = read('./site/index.html');
  const options = [...index.match(/<select id="theme"[^]*?<\/select>/)[0].matchAll(/<option value="(\w+)">([^<]+)</g)]; // the picker's, not the clock's (Settings)
  assert.deepEqual(options.map((m) => m[1]), THEMES);
  for (const id of THEMES.slice(1)) {
    assert.match(index, new RegExp(`href="themes/${id}\\.css"`));
    assert.match(read('./site/offline.html'), new RegExp(`href="/themes/${id}\\.css"`));
    assert.match(read('./site/sw.js'), new RegExp(`'/themes/${id}\\.css'`));
  }
  assert.deepEqual(names('./site/themes/apps/', '.css'), sorted);
  assert.deepEqual(names('../terminal/themes/', '.tmux'), sorted);
  const map = read('../proxy/Caddyfile').match(/map \{cookie\.bserver_theme\} \{bserver_theme\} \{([^}]*)\}/)[1];
  const mapped = [...map.matchAll(/^\s*(\w+) (\w+)$/gm)].map(([, from, to]) => (from === 'default' ? to : (assert.equal(from, to), to)));
  assert.deepEqual(mapped.sort(), sorted);
  const session = [...read('../terminal/session.sh').matchAll(/^(\w+)\) colours /gm)].map((m) => m[1]);
  assert.deepEqual(['cyberpunk', ...session].sort(), sorted);
});

test("every app palette sets Cyberpunk's names and fonts that exist", () => {
  const declared = (css) => [...css.matchAll(/^\s*(--bserver-[\w-]+):/gm)].map((m) => m[1]).sort();
  const want = declared(read('./site/themes/apps/cyberpunk.css'));
  const fonts = readdirSync(new URL('./site/fonts/', import.meta.url));
  for (const id of THEMES) {
    const css = read(`./site/themes/apps/${id}.css`);
    assert.deepEqual(declared(css), want, id);
    assert.equal(css.match(/--bserver-scheme: (\w+);/)[1], CREAMY.includes(id) ? 'light' : 'dark', id);
    for (const [, file] of css.matchAll(/url\("\/bserver-fonts\/([^"]+)"\)/g)) assert.ok(fonts.includes(file), `${id}: ${file}`);
  }
});

test("the Vault enlarges every theme's text face, with the palette's own files and weights", () => {
  const faces = (css) => [...css.matchAll(/@font-face \{([^}]*)\}/g)].map((m) => m[1].replace(/\/\*.*?\*\//g, '').replace(/\s+/g, ' ').trim());
  const vault = faces(read('../vaultwarden/templates/scss/user.vaultwarden.scss.hbs'));
  for (const id of THEMES) {
    const css = read(`./site/themes/apps/${id}.css`);
    const body = css.match(/--bserver-body: ("[^"]+")/)[1];
    const own = faces(css).filter((f) => f.startsWith(`font-family: ${body};`));
    assert.ok(own.length, id);
    for (const face of own) assert.ok(vault.some((v) => v.startsWith(face) && /size-adjust: [\d.]+%;$/.test(v)), `${id}: ${face}`);
  }
});

test("every terminal theme sets Cyberpunk's tmux options", () => {
  const options = (id) => [...read(`../terminal/themes/${id}.tmux`).matchAll(/^set -g ([\w-]+)/gm)].map((m) => m[1]).sort();
  for (const id of THEMES) assert.deepEqual(options(id), options('cyberpunk'), id);
});

test("the apps' stylesheets import the palette and use only names it sets", () => {
  const declared = new Set([...read('./site/themes/apps/cyberpunk.css').matchAll(/^\s*(--bserver-[\w-]+):/gm)].map((m) => m[1]));
  const sheets = ['../authelia/theme/authelia.css', '../vaultwarden/templates/scss/user.vaultwarden.scss.hbs',
    '../files/theme/files.css', '../stremio/theme/stremio.css', '../jellyfin/theme/jellyfin.css'];
  for (const file of sheets) {
    const css = read(file);
    assert.match(css, /@import url\("\/bserver-palette\.css"\);/, file);
    for (const [name] of css.matchAll(/--bserver-[\w-]+/g)) assert.ok(declared.has(name), `${file}: ${name}`);
  }
});

test("index.html preloads every module app.js imports, directly or not, so settings.js runs early", () => {
  const imports = (file) => [...read(`./site/${file}`).matchAll(/from '\.\/([\w-]+\.js)'/g)].map((m) => m[1]);
  const all = new Set();
  for (const queue = ['app.js']; queue.length;) for (const f of imports(queue.shift())) if (!all.has(f)) all.add(f) && queue.push(f);
  const preloaded = [...read('./site/index.html').matchAll(/<link rel="modulepreload" href="([\w-]+\.js)">/g)].map((m) => m[1]);
  assert.deepEqual(preloaded.sort(), [...all].sort());
});
