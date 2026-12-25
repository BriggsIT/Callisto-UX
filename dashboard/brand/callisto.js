// Callisto and Callisto Dark: the logos, favicons and decorations (themes/callisto.css).
TARGETS['logo-callisto'] = [() => mark(LAGOON, '#36414a', garden(.55, true, .12)), 900];
TARGETS['logo-callisto-dark'] = [() => mark(NIGHT, '#e8ebf2', dark()), 900];
TARGETS['icon-callisto'] = [() => icon(LAGOON), 64];
TARGETS['icon-callisto-dark'] = [() => icon(NIGHT), 64];

// Decorations for themes/callisto.css, written out as SVG files (no text in them, so no fonts needed).
// A vine that grows along a card's own border, round its top-left corner (the stylesheet flips the picture for the
// other corners): from TOP px along the top edge, round the corner of radius R, then SIDE px on down the left side.
// For a pill (H = 2R) the side is nil, so the vine wraps round the end and back along the bottom edge.
// Leaves alternate out and in (the inner ones short, so they stay in the card's padding), multicoloured flowers sit
// on the outside of the stem, a bud at each end. The border's corner is at (PAD, PAD) in the picture.
const PAD = 20;
const FLOWERS = ['#f28ab2', '#ffffff', '#f7b89a', '#b896ee', '#8fb3f7', '#ffd88a', '#7fd1b9'];
function edgeVine({ top, side, r = 20, h = Infinity, seed, scale = 1 }) {
  const R = rng(seed), id = 'v', q = Math.PI * r / 2, L = h - 2 * r, P = top + q + side, pts = [];
  const at = (s) => {   // a point on the border, s px from the vine's start, and the outward normal
    if (s < top) return { x: r + top - s, y: 0, nx: 0, ny: -1 };
    s -= top;
    if (s < q) { const a = -Math.PI / 2 - s / r; return { x: r + r * Math.cos(a), y: r + r * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a) }; }
    s -= q;
    if (s < L) return { x: 0, y: r + s, nx: -1, ny: 0 };
    s -= L;
    if (s < q) { const a = Math.PI - s / r; return { x: r + r * Math.cos(a), y: h - r + r * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a) }; }
    return { x: r + s - q, y: h, nx: 0, ny: 1 };
  };
  for (let s = 0; s <= P; s += 3) { const p = at(s), wob = 2.5 * Math.sin(s / 15); pts.push([PAD + p.x + p.nx * (wob + 1.5), PAD + p.y + p.ny * (wob + 1.5), p]); }
  const d = 'M' + pts.map(([x, y]) => f1(x) + ' ' + f1(y)).join('L');
  let o = `<defs>${[1, 2, 3].map(i => `<linearGradient id="${id}-lf${i}" x1="0" y1="0" x2="1" y2=".4"><stop offset="0" stop-color="${['', '#3f7d55', '#5c9e66', '#8cc47e'][i]}"/><stop offset="1" stop-color="#14301f"/></linearGradient>`).join('')}
    <radialGradient id="${id}-petalshade" r=".5"><stop offset=".3" stop-color="#7a3a50" stop-opacity=".35"/><stop offset="1" stop-color="#7a3a50" stop-opacity="0"/></radialGradient></defs>`;
  o += `<path d="${d}" fill="none" stroke="#244a33" stroke-width="${f1(2 * scale)}" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#7fb586" stroke-width="${f1(.7 * scale)}" opacity=".6"/>`;
  let k = 0;
  pts.forEach(([x, y, p], i) => { if (i % 7 || !i || i === pts.length - 1) return;
    const out = k++ % 2 === 0, ang = Math.atan2(p.ny, p.nx) * 180 / Math.PI + (out ? -25 : 25) + (R() - .5) * 30;
    o += out ? leaf(x, y, (11 + R() * 5) * scale, ang, (4 + R() * 1.5) * scale, `${id}-lf${1 + (k % 3)}`)
      : leaf(x, y, (7 + R() * 2) * scale, ang + 150, (3 + R()) * scale, `${id}-lf${1 + (k % 3)}`); });
  let c = seed;
  pts.forEach(([x, y, p], i) => { if (i % 11 !== 5 || i > pts.length - 4) return;
    const s = (6 + R() * 3) * scale;
    o += bloom(id, x + p.nx * s * .35, y + p.ny * s * .35, s, R() * 72, FLOWERS[c++ % FLOWERS.length]); });
  [pts[0], pts[pts.length - 1]].forEach(([x, y], e) => { o += bloom(id, x, y, 3.6 * scale, 20, FLOWERS[(seed + e + 3) % FLOWERS.length]); });
  const W = Math.ceil(2 * PAD + r + Math.max(top, isFinite(h) ? side - L - q : 0)), H = Math.ceil(2 * PAD + (isFinite(h) && side > L ? h : r + side));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${o}</svg>`;
}
// Callisto Dark: a four-point sparkle; a small orbit with the cratered moon, for a card's corner; a faint meteor
function sparkleSvg(c) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-12 -12 24 24" width="24" height="24"><defs><filter id="s-glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="2.4"/></filter></defs>${sparkle(0, 0, 7, c, 's')}</svg>`;
}
function orbitSvg() {
  const id = 'o';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -16 150 84" width="150" height="84"><defs><filter id="${id}-glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="3"/></filter>
    <linearGradient id="${id}-orb" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7fd1b9"/><stop offset=".55" stop-color="#8fa8f5"/><stop offset="1" stop-color="#c79af0"/></linearGradient></defs>
    <g transform="rotate(-14 65 35)"><ellipse cx="65" cy="35" rx="56" ry="13" fill="none" stroke="url(#${id}-orb)" stroke-width="6" opacity=".25" filter="url(#${id}-glow)"/><ellipse cx="65" cy="35" rx="56" ry="13" fill="none" stroke="url(#${id}-orb)" stroke-width="1.8"/>
    <ellipse cx="65" cy="35" rx="63" ry="16" fill="none" stroke="url(#${id}-orb)" stroke-width=".8" stroke-dasharray="2 4" opacity=".5"/></g>${moonD(id, 104, 42, 9)}</svg>`;
}
function sparklesSvg() {   // three sparkles for a card's bottom-left corner
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 50" width="80" height="50"><defs><filter id="s-glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="2.4"/></filter></defs>${sparkle(14, 34, 7, '#c79af0', 's')}${sparkle(40, 16, 4.5, '#fff', 's')}${sparkle(62, 38, 3.5, '#7fd1b9')}</svg>`;
}
function meteorSvg() {
  const id = 'c';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 190" width="280" height="190"><defs><filter id="${id}-glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="3"/></filter>
    <linearGradient id="${id}-tail" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#e8fff8"/><stop offset=".3" stop-color="#7fd1b9" stop-opacity=".8"/><stop offset="1" stop-color="#a47be4" stop-opacity="0"/></linearGradient></defs>
    <path d="M40 160L252 18L256 24Z" fill="url(#${id}-tail)" opacity=".7"/><path d="M40 160L254 21" stroke="#fff" stroke-width=".8" opacity=".5"/>${sparkle(40, 160, 9, '#fff', id)}${sparkle(200, 120, 3.5, '#f28ab2')}${sparkle(150, 30, 3, '#7fd1b9')}</svg>`;
}
// As sparse as the mockup's: about 35 stars in 1200 px square, tiled. None 150-250 px down: the field stays put
// while the page scrolls, and that's where each page's first line of text sits, so a star would read as a full stop.
function starsSvg() {
  const R = rng(77); let st = '';
  for (let i = 0; i < 36; i++) {
    const cx = (R() * 1200).toFixed(0), cy = (R() * 1200).toFixed(0), r = (.5 + R() * 1.2).toFixed(1), o = (.25 + R() * .45).toFixed(2);
    if (cy < 150 || cy > 250) st += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${['#fff', '#c79af0', '#7fd1b9', '#f28ab2'][i % 4]}" opacity="${o}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 1200" width="1200" height="1200">${st}</svg>`;
}
// The search pill is 57 px high; the stylesheet places each picture at its card's corner (themes/callisto.css).
const PILL = { r: 28.5, h: 57 };
Object.assign(SVGS, {
  'callisto/vine-search-l': () => edgeVine({ ...PILL, top: 128, side: Math.PI * 28.5 / 2 + 88, seed: 1 }),
  'callisto/vine-search-r': () => edgeVine({ ...PILL, top: 26, side: Math.PI * 28.5 / 2 + 70, seed: 4, scale: .9 }),
  'callisto/vine-stat-tl': () => edgeVine({ top: 56, side: 54, seed: 2, scale: .9 }),
  'callisto/vine-stat-tr': () => edgeVine({ top: 66, side: 62, seed: 5, scale: .9 }),
  'callisto/vine-tile-tr': () => edgeVine({ top: 82, side: 40, seed: 3, scale: .9 }),
  'callisto/vine-tile-bl': () => edgeVine({ top: 82, side: 40, seed: 6, scale: .9 }),
  'callisto/vine-check-bl': () => edgeVine({ top: 170, side: 100, seed: 7 }),
  'callisto/vine-device': () => edgeVine({ top: 120, side: 26, seed: 8, scale: .9 }),
  'callisto/sparkle-mint': () => sparkleSvg('#7fd1b9'), 'callisto/sparkle-violet': () => sparkleSvg('#c79af0'), 'callisto/sparkle-pink': () => sparkleSvg('#f28ab2'),
  'callisto/sparkle-white': () => sparkleSvg('#fff'), 'callisto/orbit': orbitSvg, 'callisto/sparkles': sparklesSvg, 'callisto/meteor': meteorSvg, 'callisto/stars': starsSvg });

