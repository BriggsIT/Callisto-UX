// The keyboard themes (Latte, Garden, Graphite; themes/creamy.css): CALLIST typed out on keycaps with the helmet on
// the O key, in each colourway, and favicons; and the decorations for themes/creamy.css, as SVGS['creamy/<name>'].
const KEYS = { latte: { base: '#f6eee2', cap: '#fffaf2', a: '#8a5a3b', a2: '#a9d3ee', ink: '#3e2a1c', pops: ['#c99a6b', '#d6ecfa', '#e6d6bf'], name: 'Latte' },
  garden: { base: '#f3f0e6', cap: '#fffdf7', a: '#4f7a4a', a2: '#e2533c', ink: '#22311f', pops: ['#9cc28c', '#f4a08a', '#e6dfc9'], name: 'Garden' },
  graphite: { base: '#e8e9ec', cap: '#f9fafb', a: '#5f6670', a2: '#f2c230', ink: '#1f2328', pops: ['#c4c9d0', '#ffe27f', '#9aa1ab'], name: 'Graphite' } };
// Creamy: the word typed out on keycaps, the O a keycap with the Callisto helmet on it, in the theme's creams,
// its two accents and three extra pastel keys, the way a custom keyboard mixes modifier colours
function keyLogo(C) {
  const W = 92, G = 10, H = 92, skirt = c => mix(c, C.ink, .3);
  const keys = [['C', C.a], ['A', C.cap], ['L', C.cap], ['L', C.pops[0]], ['I', C.cap], ['S', C.pops[1]], ['T', C.a2], ['O', C.pops[2]]];
  const helm = { id: 'kh', shell: ['#ffffff', C.cap, mix(C.cap, C.ink, .35)], rim: ['#ffffff', C.a, '#ffffff', C.a2], visor: [C.a, mix(C.a, C.a2, .5), C.a2],
    accent: C.pops[0], neck: [mix(C.a2, '#ffffff', .2), mix(C.a2, C.ink, .4), mix(C.a2, '#ffffff', .5)],
    visorIn: () => stars(11, 24) + `<circle cx="96" cy="70" r="7" fill="#fff" opacity=".3"/>` };
  let o = '';
  keys.forEach(([ch, c], i) => {
    const x = i * (W + G), pressed = i === 4, y = pressed ? 6 : 0, dark = c === C.a2 || c === C.ink, face = mix(c, '#ffffff', .18);
    o += `<rect x="${x}" y="${y + 8}" width="${W}" height="${H}" rx="18" fill="${skirt(c)}"/>`;   // the skirt
    o += `<rect x="${x}" y="${y}" width="${W}" height="${H - (pressed ? 2 : 0)}" rx="18" fill="${c}" stroke="${mix(c, C.ink, .18)}" stroke-width="1.5"/>`;
    o += `<rect x="${x + 9}" y="${y + 6}" width="${W - 18}" height="${H - 22}" rx="13" fill="${face}"/>`;   // the dished top face
    if (ch === 'O') o += `<svg x="${x + 6}" y="${y + 2}" width="${W - 12}" height="${H - 14}" viewBox="0 0 200 224">${art(helm)}</svg>`;
    else o += `<text x="${x + W / 2}" y="${y + 60}" text-anchor="middle" font-family="Fredoka" font-weight="600" font-size="52" fill="${dark ? C.cap : C.ink}">${ch}</text>`;
  });
  const w = keys.length * (W + G) - G;
  // a little legend under the row, as printed on a keyboard's case
  o += `<text x="0" y="${H + 40}" font-family="Nunito" font-weight="800" font-size="15" letter-spacing="4" fill="${mix(C.ink, C.base, .35)}">HOME SERVER · ${C.name.toUpperCase()} EDITION</text>`;
  o += [C.a, C.pops[0], C.pops[1], C.pops[2], C.a2].map((c, i) => `<circle cx="${w - 8 - i * 18}" cy="${H + 35}" r="6" fill="${c}" stroke="${mix(c, C.ink, .25)}"/>`).join('');
  return `<svg viewBox="-4 -4 ${w + 8} ${H + 52}" style="overflow:visible">${o}</svg>`;
}
for (const id of Object.keys(KEYS)) {
  TARGETS[`logo-${id}`] = [() => keyLogo(KEYS[id]), 900];
  TARGETS[`icon-${id}`] = [() => { const C = KEYS[id]; return icon({ id: 'kh', shell: ['#ffffff', C.cap, mix(C.cap, C.ink, .35)], rim: ['#ffffff', C.a, '#ffffff', C.a2],
    visor: [C.a, mix(C.a, C.a2, .5), C.a2], accent: C.pops[0], neck: [mix(C.a2, '#ffffff', .2), mix(C.a2, C.ink, .4), mix(C.a2, '#ffffff', .5)] }); }, 64];
}
// The arrow cluster tucked under the last Tailnet card's corner (themes/creamy.css): ▲ over ◀ ▼ ▶, small keys
// drawn like the mockup's, the triangles as paths (a CSS background picture can't load the page's fonts)
function arrowKeys(C) {
  const s = 20, g = 3, tri = 'M0 -3.4L3.8 2.4H-3.8Z';
  const key = (x, y, c, turn) => `<rect x="${x}" y="${y + 3}" width="${s}" height="${s}" rx="6" fill="${mix(c, C.ink, .3)}"/>` +
    `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="6" fill="${c}" stroke="${mix(c, C.ink, .2)}"/>` +
    `<rect x="${x + 3}" y="${y + 2}" width="${s - 6}" height="${s - 7}" rx="4" fill="${mix(c, '#ffffff', .2)}"/>` +
    `<path d="${tri}" transform="translate(${x + s / 2} ${y + s / 2 - 1}) rotate(${turn})" fill="${C.ink}"/>`;
  const w = 3 * s + 2 * g;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 ${w + 2} ${2 * s + g + 5}" width="${w + 2}" height="${2 * s + g + 5}">` +
    key(s + g, 0, C.pops[0], 0) + key(0, s + g, C.cap, -90) + key(s + g, s + g, C.cap, 180) + key(2 * (s + g), s + g, C.pops[1], 90) + '</svg>';
}
for (const id of Object.keys(KEYS)) SVGS[`creamy/arrows-${id}`] = () => arrowKeys(KEYS[id]);
