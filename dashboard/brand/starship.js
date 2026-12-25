// Starship: the logo (Michroma holo letters, a ruled scale, a small ship, an amber readout) and favicon.
// Decorations for themes/starship.css go below as SVGS['starship/<name>'].
// Starship: a silver-white EVA helmet with an amber stripe; a deep blue visor reflecting a planet's limb and a holo readout
const STARHELM = { id: 'star', shell: ['#ffffff', '#dfe6ee', '#7d8a99'], rim: ['#f6f8fb', '#8d97a4', '#e3e8ee', '#5e6874'],
  visor: ['#0b2545', '#13466e', '#2f8fd8'], accent: '#ffad42',
  visorIn: () => {
    let o = stars(23, 40);
    o += `<circle cx="140" cy="210" r="110" fill="#123a63"/><circle cx="140" cy="210" r="110" fill="none" stroke="#7fe6f0" stroke-width="4" opacity=".55"/>
      <circle cx="140" cy="210" r="104" fill="none" stroke="#58c4ff" stroke-width="2" opacity=".35"/>
      <path d="M34 72H62M34 78H52" stroke="#7fe6f0" stroke-width="1.6" opacity=".8"/>
      <path d="M96 52l6-4 6 4" fill="none" stroke="#ffad42" stroke-width="1.6"/>`;
    return o;
  } };
// The word: holo letters (white to holo blue) with a light sweep, a fine ruled scale under them with an amber
// marker, a small ship crossing above the L's, and an amber readout
function starText() {
  return {
    under: L => `<defs><filter id="${L.id}-holo" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="10"/></filter>
        <linearGradient id="${L.id}-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#cfeeff"/><stop offset="1" stop-color="#58c4ff"/></linearGradient>
        <linearGradient id="${L.id}-sweep" x1="0" y1="0" x2="1" y2="0"><stop offset=".38" stop-color="#fff" stop-opacity="0"/><stop offset=".46" stop-color="#fff" stop-opacity=".9"/><stop offset=".54" stop-color="#fff" stop-opacity="0"/></linearGradient>
        <clipPath id="${L.id}-txt">${L.G.map(g => `<text x="${f1(g.x)}" y="${f1(L.base)}" font-family="${F.family}" font-size="160">${g.ch}</text>`).join('')}</clipPath>
        <linearGradient id="${L.id}-trail" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#7fe6f0" stop-opacity="0"/><stop offset="1" stop-color="#7fe6f0" stop-opacity=".9"/></linearGradient></defs>` +
      L.G.map(g => `<text x="${f1(g.x)}" y="${f1(L.base)}" font-family="${F.family}" font-size="160" fill="#58c4ff" opacity=".45" filter="url(#${L.id}-holo)">${g.ch}</text>`).join(''),
    over: L => {
      const w = L.hx + 196 * L.k, y = L.base + 18, g2 = L.G[2], g3 = L.G[3];
      let o = `<g clip-path="url(#${L.id}-txt)"><rect x="-20" y="${f1(L.top - 20)}" width="${f1(L.width + 40)}" height="${f1(L.cap + 40)}" fill="url(#${L.id}-fill)"/>` +
        `<rect x="-20" y="${f1(L.top - 20)}" width="${f1(L.width + 40)}" height="${f1(L.cap + 40)}" fill="url(#${L.id}-sweep)" transform="skewX(-20)"/></g>`;
      // ruled scale
      o += `<path d="M0 ${y}H${f1(w)}" stroke="#58c4ff" stroke-width="1.4" opacity=".7"/>`;
      for (let x = 0, i = 0; x <= w; x += 14, i++) o += `<path d="M${f1(x)} ${y}V${f1(y + (i % 5 ? 6 : 12))}" stroke="${i % 5 ? '#58c4ff' : '#7fe6f0'}" stroke-width="1.2" opacity="${i % 5 ? .55 : .9}"/>`;
      const mx = L.G[5].x + 30;
      o += `<path d="M${f1(mx)} ${y - 2}l-8 -11h16z" fill="#ffad42"/>`;
      // a small ship heading left over the L's, its trail behind it
      const sx = (g2.l + g3.r) / 2 - 30, sy = L.top - 34;
      o += `<rect x="${f1(sx + 8)}" y="${sy - 1.2}" width="200" height="2.4" fill="url(#${L.id}-trail)"/>` +
        `<g transform="translate(${f1(sx)} ${sy})"><path d="M0 0L26 -5L40 -2L40 2L26 5Z" fill="#e3f2ff"/><path d="M14 -3L26 -15L32 -15L28 -3ZM14 3L26 15L32 15L28 3Z" fill="#9fb4c9"/>` +
        `<path d="M6 -1.5L16 -2.5V2.5L6 1.5Z" fill="#58c4ff"/><circle cx="41" cy="0" r="4" fill="#7fe6f0" opacity=".8" filter="url(#${L.id}-holo)"/><circle cx="41" cy="0" r="1.8" fill="#fff"/></g>`;
      o += `<text x="0" y="${f1(L.top - 30)}" font-family="Titillium Web" font-weight="600" font-size="20" fill="#ffad42" letter-spacing="4">CMD · DECK 01</text>`;
      return o;
    },
  };
}
TARGETS['logo-starship'] = [() => { F = { family: 'Michroma', weight: 400, ls: 2 }; return mark(STARHELM, '#e3f2ff', starText()); }, 900];
TARGETS['icon-starship'] = [() => icon(STARHELM), 64];

// Decorations for themes/starship.css, written out as SVG files (no text in them, so no fonts needed).
const SX = (w, h, body, vb = `0 0 ${w} ${h}`) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${w}" height="${h}">${body}</svg>`;
// A tile of faint stars, white with a few cyan and warm ones (the page's backdrop, at two scales)
function starfield() {
  const R = rng(91); let o = '';
  for (let i = 0; i < 60; i++) o += `<circle cx="${(R() * 720).toFixed(0)}" cy="${(R() * 720).toFixed(0)}" r="${(.4 + R() * 1.1).toFixed(1)}" fill="${['#d6ebff', '#d6ebff', '#7fe6f0', '#ffd6a0'][i % 4]}" opacity="${(.3 + R() * .5).toFixed(2)}"/>`;
  return SX(720, 720, o);
}
// The small ship from the logo, heading left, with its engine glow (it flies along the search box's top edge)
const ship = () => SX(48, 32, `<defs><filter id="g" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="2"/></filter></defs>
  <path d="M0 0L26 -5L40 -2L40 2L26 5Z" fill="#e3f2ff"/><path d="M14 -3L26 -15L32 -15L28 -3ZM14 3L26 15L32 15L28 3Z" fill="#9fb4c9"/>
  <path d="M6 -1.5L16 -2.5V2.5L6 1.5Z" fill="#58c4ff"/><circle cx="41" cy="0" r="3.4" fill="#7fe6f0" opacity=".8" filter="url(#g)"/><circle cx="41" cy="0" r="1.8" fill="#fff"/>`, '-2 -16 48 32');
// The sector map's chart, under the systems deck.js draws (same 360 x 200 box, this server at 180, 92): a violet
// nebula, dashed orbits, a crosshair, and a few very dim uncharted stars (no lanes or halos: only deck.js's systems
// should read as devices)
function sector() {
  let o = `<defs><radialGradient id="n" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#6b4bd8" stop-opacity=".35"/><stop offset="1" stop-color="#6b4bd8" stop-opacity="0"/></radialGradient></defs>
    <ellipse cx="220" cy="110" rx="150" ry="90" fill="url(#n)"/>`;
  o += [40, 80, 120].map(r => `<ellipse cx="180" cy="92" rx="${r * 1.5}" ry="${r * .62}" fill="none" stroke="#58c4ff" stroke-opacity=".16" stroke-dasharray="2 5"/>`).join('');
  o += '<path d="M180 0V200M0 92H360" stroke="#58c4ff" stroke-opacity=".1"/>';
  const deco = [[124, 112, '#ff7a9c'], [252, 56, '#b49bff'], [196, 160, '#7fe6f0'], [338, 74, '#58c4ff'], [24, 70, '#b49bff']];
  o += deco.map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="1.4" fill="${c}" opacity=".35"/>`).join('');
  return SX(360, 200, o);
}
// The resource strip's glyphs, used as masks (deck.js's readouts colour them)
const glyph = (d) => () => SX(16, 16, d);
Object.assign(SVGS, {
  'starship/stars': starfield,
  'starship/hex': () => SX(28, 48, '<path d="M14 0 28 8v16L14 32 0 24V8zm0 32v16" fill="none" stroke="#58c4ff"/>'),
  'starship/ship': ship,
  'starship/sector': sector,
  'starship/g-cpu': glyph('<path d="M3 3h10v10H3zM6 1v2M10 1v2M6 13v2M10 13v2M1 6h2M1 10h2M13 6h2M13 10h2" fill="none" stroke="#000" stroke-width="1.4"/>'),
  'starship/g-mem': glyph('<path d="M2 5h12v6H2zM4 11v2M7 11v2M10 11v2M13 11v2" fill="none" stroke="#000" stroke-width="1.4"/>'),
  'starship/g-pwr': glyph('<path d="M9 1 3 9h4l-1 6 6-8H8z"/>'),
  'starship/g-net': glyph('<circle cx="8" cy="8" r="2"/><circle cx="2.5" cy="3" r="1.6"/><circle cx="13.5" cy="4" r="1.6"/><circle cx="12" cy="13.5" r="1.6"/><path d="M8 8 2.5 3M8 8l5.5-4M8 8l4 5.5" stroke="#000"/>'),
  'starship/g-up': glyph('<circle cx="8" cy="8" r="6" fill="none" stroke="#000" stroke-width="1.4"/><path d="M8 4v4l3 2" fill="none" stroke="#000" stroke-width="1.4"/>'),
  'starship/g-bak': glyph('<path d="M2 4h12v9H2zM2 7h12" fill="none" stroke="#000" stroke-width="1.4"/>'),
});
