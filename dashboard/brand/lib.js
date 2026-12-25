// The drawing library for brand.html: seeded randomness, leaves and flowers, the Callisto helmet (helmet()),
// the wordmark (mark(): CALLIST in the theme's font, then a helmet as the O), and the small pieces the themes'
// logos and decorations are built from. Each theme's own file (callisto.js, cyberpunk.js, ...) registers its pictures.
const TARGETS = {}; // name -> [draw() returning an <svg>, width in CSS px, file]: logos and favicons, rendered to images
const SVGS = {};    // 'theme/name' -> draw() returning an <svg> document: decorations, written as SVG files
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const f1 = n => n.toFixed(1);

// Leaf with a light-to-dark gradient along it and a midrib. g: gradient id.
const leaf = (x, y, len, ang, w, g) =>
  `<g transform="translate(${f1(x)} ${f1(y)}) rotate(${ang.toFixed(0)})">` +
  `<path d="M0 0C${f1(len * .25)} ${f1(-w * 1.1)} ${f1(len * .7)} ${f1(-w)} ${f1(len)} 0C${f1(len * .7)} ${f1(w * .9)} ${f1(len * .3)} ${f1(w)} 0 0Z" fill="url(#${g})"/>` +
  `<path d="M1 0Q${f1(len * .5)} ${f1(-w * .12)} ${f1(len * .93)} 0" stroke="#e9f5dc" stroke-width=".6" fill="none" opacity=".45"/></g>`;

// Leaves around (cx, cy). Earlier ones are darker (deeper), later ones lighter (nearer).
function foliage(id, seed, cx, cy, r, n, ang, spread, size = 1) {
  const R = rng(seed); let out = '';
  for (let i = 0; i < n; i++) {
    const a = R() * Math.PI * 2, d = Math.sqrt(R()) * r, len = (12 + R() * 22) * size;
    out += leaf(cx + Math.cos(a) * d, cy + Math.sin(a) * d, len, ang + (R() - .5) * spread, len * (.2 + R() * .13), `${id}-lf${Math.min(3, Math.floor(i / n * 4))}`);
  }
  return out;
}

function flowers(id, seed, cx, cy, r, n, colours) {
  const R = rng(seed); let out = '';
  for (let i = 0; i < n; i++) {
    const a = R() * Math.PI * 2, d = Math.sqrt(R()) * r, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d, s = 5 + R() * 6, c = colours[i % colours.length];
    out += `<g transform="translate(${f1(x)} ${f1(y)}) rotate(${(R() * 72).toFixed(0)})">`;
    for (let p = 0; p < 5; p++) out += `<ellipse cy="${f1(-s * .7)}" rx="${f1(s * .45)}" ry="${f1(s * .75)}" fill="${c}" transform="rotate(${p * 72})"/>`;
    out += `<circle r="${f1(s * .62)}" fill="url(#${id}-petalshade)"/><circle r="${f1(s * .28)}" fill="#f2c54f"/><circle r="${f1(s * .12)}" cx="-.6" cy="-.6" fill="#fff3b5"/></g>`;
  }
  return out;
}

function stars(seed, n) {
  const R = rng(seed); let out = '';
  for (let i = 0; i < n; i++) out += `<circle cx="${f1(20 + R() * 110)}" cy="${f1(30 + R() * 140)}" r="${(.3 + R() * 1).toFixed(2)}" fill="#fff" opacity="${(.4 + R() * .6).toFixed(2)}"/>`;
  return out;
}

function craters(seed, cx, cy, r, n) {
  const R = rng(seed); let out = '';
  for (let i = 0; i < n; i++) {
    const a = R() * Math.PI * 2, d = Math.sqrt(R()) * r * .88, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d, s = .8 + R() * 4;
    out += `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(s)}" fill="#efe4d4" opacity=".55"/><circle cx="${f1(x + s * .3)}" cy="${f1(y + s * .3)}" r="${f1(s * .72)}" fill="#3b3129" opacity=".5"/>`;
  }
  return out;
}

const SHELL = 'M98 14C152 12 192 54 192 110C192 146 176 168 156 180C140 190 70 190 54 180C34 168 16 142 16 104C16 52 48 16 98 14Z';
const RIM = { cx: 68, cy: 100, rx: 52, ry: 70, r: -7 };
const GLASS = { cx: 66, cy: 100, rx: 44, ry: 62, r: -7 };
const ell = (e, extra = '') => `<ellipse cx="${e.cx}" cy="${e.cy}" rx="${e.rx}" ry="${e.ry}" transform="rotate(${e.r} ${e.cx} ${e.cy})" ${extra}/>`;

// v: { id, shell:[highlight, base, edge], rim:[4 chrome stops], visor:[stops], leaves:[4 light colours], visorIn, behind, front, neck, accent, dark }
function helmet(v) {
  const id = v.id, P = s => `${id}-${s}`;
  const leaves = v.leaves || ['#2c5a3f', '#3f7d55', '#5c9e66', '#8cc47e'];
  let s = `<defs>
    <radialGradient id="${P('shell')}" cx=".3" cy=".22" r=".9"><stop offset="0" stop-color="${v.shell[0]}"/><stop offset=".45" stop-color="${v.shell[1]}"/><stop offset="1" stop-color="${v.shell[2]}"/></radialGradient>
    <linearGradient id="${P('term')}" x1="0" y1="0" x2="1" y2=".3"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="${v.dark ? .35 : .22}"/></linearGradient>
    <linearGradient id="${P('rim')}" x1="0" y1="0" x2="1" y2="1">${v.rim.map((c, i) => `<stop offset="${[0, .35, .6, 1][i]}" stop-color="${c}"/>`).join('')}</linearGradient>
    <linearGradient id="${P('visor')}" x1="0" y1="0" x2=".7" y2="1">${v.visor.map((c, i) => `<stop offset="${i / (v.visor.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient>
    <radialGradient id="${P('vig')}" cx=".42" cy=".42" r=".62"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></radialGradient>
    <linearGradient id="${P('neck')}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${v.neck?.[1] || '#232a30'}"/><stop offset=".3" stop-color="${v.neck?.[0] || '#6c7883'}"/><stop offset=".45" stop-color="${v.neck?.[2] || '#9aa5af'}"/><stop offset=".7" stop-color="${v.neck?.[0] || '#4b5660'}"/><stop offset="1" stop-color="${v.neck?.[1] || '#1b2126'}"/></linearGradient>
    <radialGradient id="${P('ear')}" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="${v.shell[0]}"/><stop offset="1" stop-color="${v.shell[2]}"/></radialGradient>
    <radialGradient id="${P('petalshade')}" r=".5"><stop offset=".3" stop-color="#7a3a50" stop-opacity=".35"/><stop offset="1" stop-color="#7a3a50" stop-opacity="0"/></radialGradient>
    ${leaves.map((c, i) => `<linearGradient id="${P('lf' + i)}" x1="0" y1="0" x2="1" y2=".4"><stop offset="0" stop-color="${c}"/><stop offset="1" stop-color="#14301f"/></linearGradient>`).join('')}
    <filter id="${P('b1')}" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.2"/></filter>
    <filter id="${P('b3')}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3.5"/></filter>
    <filter id="${P('b6')}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="6"/></filter>
    <filter id="${P('grain')}"><feTurbulence type="fractalNoise" baseFrequency="1.6" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .55 0"/></filter>
    <clipPath id="${P('sc')}"><path d="${SHELL}"/></clipPath>
    <clipPath id="${P('vc')}">${ell(GLASS)}</clipPath>
  </defs>`;
  // ground shadow
  s += `<ellipse cx="104" cy="214" rx="84" ry="7" fill="#1b2430" opacity=".28" filter="url(#${P('b3')})"/>`;
  s += v.behind ? `<g filter="url(#${P('b1')})">${v.behind}</g>` : '';
  // neck ring, a short cylinder
  s += `<ellipse cx="105" cy="178" rx="57" ry="9" fill="${v.dark ? '#0a0d10' : '#2a3138'}"/>
        <path d="M48 178A57 9 0 0 1 162 178" fill="none" stroke="#b7c0c8" stroke-width="1" opacity=".55"/>
        <path d="M48 178A57 9 0 0 0 162 178V201A57 9 0 0 1 48 201Z" fill="url(#${P('neck')})"/>
        <path d="M48 178A57 9 0 0 0 162 178" fill="none" stroke="#c9d1d8" stroke-width="1" opacity=".5"/>
        <path d="M48 189A57 9 0 0 0 162 189M48 196A57 9 0 0 0 162 196" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="1.4"/>
        <path d="M48 190.5A57 9 0 0 0 162 190.5M48 197.5A57 9 0 0 0 162 197.5" fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="1"/>
        <path d="M52 184C70 195 140 195 158 184" fill="none" stroke="#000" stroke-width="9" opacity=".5" filter="url(#${P('b3')})"/>`;
  // shell, lit
  s += `<path d="${SHELL}" fill="url(#${P('shell')})"/>
        <g clip-path="url(#${P('sc')})">
          <rect width="200" height="200" fill="url(#${P('term')})"/>
          ${v.accent ? `<path d="M150 30C176 52 190 84 192 116" fill="none" stroke="${v.accent}" stroke-width="9"/><path d="M147 32C172 54 185 84 187 114" fill="none" stroke="#fff" stroke-width="1" opacity=".45"/>` : ''}
          <path d="M120 18C160 34 184 70 188 114" fill="none" stroke="#000" stroke-width="1" opacity=".18"/>
          <path d="M121 20C160 36 183 71 187 114" fill="none" stroke="#fff" stroke-width="1" opacity=".6"/>
          <path d="M152 168C166 152 176 134 182 114" fill="none" stroke="#000" stroke-width="1" opacity=".16"/>
          <path d="M186 60C196 96 192 140 166 174" fill="none" stroke="#fff" stroke-width="5" opacity="${v.dark ? .18 : .45}" filter="url(#${P('b3')})"/>
          ${ell({ ...RIM, rx: RIM.rx + 4, ry: RIM.ry + 4 }, `fill="none" stroke="#000" stroke-width="10" opacity=".28" filter="url(#${P('b6')})"`)}
          <path d="M20 168C60 186 140 190 190 170V200H20Z" fill="#000" opacity=".22" filter="url(#${P('b6')})"/>
          <rect width="200" height="200" filter="url(#${P('grain')})" opacity=".09"/>
        </g>
        <rect x="124" y="27" width="24" height="7" rx="3.5" transform="rotate(30 136 30)" fill="#2a3239"/>
        <rect x="125" y="27.5" width="22" height="2" rx="1" transform="rotate(30 136 30)" fill="#fff" opacity=".25"/>
        <g clip-path="url(#${P('sc')})">
        <path d="M46 178C66 191 144 191 164 178" fill="none" stroke="${v.dark ? '#0d1013' : '#3a434b'}" stroke-width="4.5"/>
        <path d="M46 179.5C66 192.5 144 192.5 164 179.5" fill="none" stroke="#fff" stroke-width=".8" opacity=".25"/>
        </g>
        <path d="M57 177C73 185 137 185 153 177" fill="none" stroke="#fff" stroke-width="1.4" opacity="${v.dark ? .15 : .4}" filter="url(#${P('b1')})"/>`;
  // ear module and antenna
  s += `<path d="M162 86V60" stroke="#2a3239" stroke-width="2.2" stroke-linecap="round"/><path d="M161.2 84V62" stroke="#fff" stroke-width=".6" opacity=".5"/>
        <circle cx="162" cy="57" r="3.2" fill="${v.accent || '#f28ab2'}"/><circle cx="161" cy="56" r="1" fill="#fff" opacity=".8"/>
        <ellipse cx="165" cy="116" rx="17" ry="20" fill="#000" opacity=".25" filter="url(#${P('b3')})"/>
        <ellipse cx="162" cy="112" rx="15" ry="18" fill="url(#${P('rim')})"/>
        <ellipse cx="162" cy="112" rx="10" ry="12.5" fill="url(#${P('ear')})"/>
        <ellipse cx="162" cy="112" rx="4.5" ry="5.5" fill="${v.accent || '#f28ab2'}"/><ellipse cx="160.8" cy="110.4" rx="1.6" ry="2" fill="#fff" opacity=".7"/>`;
  // visor: chrome rim, glass, what's in it, then reflections
  s += ell(RIM, `fill="url(#${P('rim')})"`);
  s += ell({ ...RIM, rx: RIM.rx - 1.5, ry: RIM.ry - 1.5 }, `fill="none" stroke="#fff" stroke-width="1" opacity=".55"`);
  for (let a = 0; a < 360; a += 24) {
    const t = a * Math.PI / 180, r = RIM.r * Math.PI / 180, lx = Math.cos(t) * (RIM.rx - 4), ly = Math.sin(t) * (RIM.ry - 4);
    const x = RIM.cx + lx * Math.cos(r) - ly * Math.sin(r), y = RIM.cy + lx * Math.sin(r) + ly * Math.cos(r);
    s += `<circle cx="${f1(x)}" cy="${f1(y)}" r="1.4" fill="#2a3239" opacity=".55"/><circle cx="${f1(x - .4)}" cy="${f1(y - .4)}" r=".5" fill="#fff" opacity=".7"/>`;
  }
  s += ell(GLASS, `fill="url(#${P('visor')})"`);
  s += `<g clip-path="url(#${P('vc')})">${v.visorIn || ''}
          <rect width="200" height="200" fill="url(#${P('vig')})"/>
          <path d="M30 96C28 64 44 44 70 40C60 52 50 70 46 98Z" fill="#fff" opacity=".42" filter="url(#${P('b1')})"/>
          <path d="M34 112L44 112L42 128L33 126Z" fill="#fff" opacity=".3" filter="url(#${P('b1')})"/>
          <ellipse cx="54" cy="58" rx="5" ry="3" transform="rotate(-35 54 58)" fill="#fff" opacity=".9" filter="url(#${P('b1')})"/>
          <path d="M100 60C112 84 112 120 96 150" stroke="#fff" stroke-width="2.2" fill="none" opacity=".28" filter="url(#${P('b1')})"/>
          ${ell(GLASS, `fill="none" stroke="#fff" stroke-width="3" opacity=".22" filter="url(#${P('b1')})"`)}
        </g>`;
  s += ell(GLASS, `fill="none" stroke="#11161b" stroke-width="1.2" opacity=".55"`);
  s += v.front || '';
  return `<svg viewBox="0 0 200 224" xmlns="http://www.w3.org/2000/svg">${s}</svg>`;
}

const CREAM = ['#ffffff', '#f5f0e9', '#bcb2a6'];
const CHROME = ['#f6f8fb', '#8d97a4', '#e3e8ee', '#5e6874'];
const PINKS = ['#f28ab2', '#ffffff', '#f7b89a', '#e47aa6'];
const VINE = 'M12 150C20 108 40 70 80 40C112 18 146 18 170 40';
const VLEAVES = [[18, 132, -120], [26, 104, -60], [42, 78, -130], [62, 56, -50], [90, 36, -120], [118, 24, -40], [146, 24, -110], [166, 38, -20], [34, 90, 20], [76, 46, 30]];
const vine = (id, blossoms) => `<path d="${VINE}" fill="none" stroke="#244a33" stroke-width="2.4"/><path d="${VINE}" fill="none" stroke="#7fb586" stroke-width=".7" opacity=".6"/>` +
  VLEAVES.map(([x, y, a], i) => leaf(x, y, 18 + (i % 3) * 5, a, 6.5, `${id}-lf${1 + i % 3}`)).join('') +
  (blossoms ? [[20, 124], [48, 66], [104, 28], [158, 30]].map(([x, y], i) => flowers(id, 40 + i, x, y, 4, 2, PINKS)).join('') : '');
const BLUSH = { shell: ['#ffffff', '#f4e8e4', '#b59f9a'], rim: ['#fdeef2', '#d8a2b4', '#f6d5df', '#a8707f'], accent: '#f28ab2' };
const LAGOON = { id: 'lagoon', ...BLUSH, rim: ['#f6f8fb', '#8d97a4', '#e3e8ee', '#5e6874'], visor: ['#7fd1b9', '#5b8def', '#a47be4'],
  visorIn: () => foliage('lagoon', 21, 66, 122, 44, 46, -90, 160) + flowers('lagoon', 5, 68, 106, 40, 16, PINKS),
  front: () => vine('lagoon', true) };
const NIGHT = { id: 'night', dark: true, shell: ['#7d8994', '#3a444e', '#14191e'], rim: ['#9aa5b0', '#2e363e', '#6c7782', '#161b20'],
  visor: ['#5b8def', '#a47be4', '#f28ab2'], accent: '#7fd1b9', neck: ['#39424b', '#101418', '#5b6670'],
  visorIn: () => stars(17, 50) + `<circle cx="92" cy="72" r="9" fill="#fff" opacity=".18" filter="url(#night-b1)"/>` };

let n = 0;
// The helmet's inner SVG with its ids made unique, so it can appear many times on one page.
function art(v) {
  const svg = v.draw ? `<svg>${v.draw()}</svg>` : helmet({ ...v, visorIn: v.visorIn?.(), behind: v.behind?.(), front: v.front?.() });
  return svg.replace(/^<svg[^>]*>|<\/svg>$/g, '').replaceAll(v.id + '-', v.id + (n++) + '-');
}
const icon = (v, attrs = '') => `<svg viewBox="0 0 200 224" ${attrs}>${art(v)}</svg>`;

// The wordmark's font; a theme's logo can set its own before calling mark().
let F = { family: 'League Gothic', weight: 400, ls: 3 };
const SIZE = 160, cv = document.createElement('canvas').getContext('2d');
let u = 0;

function bloom(id, x, y, s, rot, c) {
  let o = `<g transform="translate(${f1(x)} ${f1(y)}) rotate(${rot})">`;
  for (let p = 0; p < 5; p++) o += `<ellipse cy="${f1(-s * .7)}" rx="${f1(s * .45)}" ry="${f1(s * .75)}" fill="${c}" transform="rotate(${p * 72})"/>`;
  return o + `<circle r="${f1(s * .62)}" fill="url(#${id}-petalshade)"/><circle r="${f1(s * .28)}" fill="#f2c54f"/><circle r="${f1(s * .12)}" cx="-.6" cy="-.6" fill="#fff3b5"/></g>`;
}
const petal = (x, y, s, rot, c) => `<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="${f1(s * .45)}" ry="${f1(s * .8)}" fill="${c}" transform="rotate(${rot} ${f1(x)} ${f1(y)})" opacity=".9"/>`;
const stem = d => `<path d="${d}" fill="none" stroke="#244a33" stroke-width="4" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#7fb586" stroke-width="1.2" opacity=".6"/>`;

// A vine coiling round a vertical band [cx - R, cx + R] from y0 to y1: the back half under the letters, the front half over them.
function coil(id, cx, y0, y1, R, turns, phase = 0) {
  let back = '', front = '', leaves = '';
  const N = 90;
  let prev = null;
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = phase + t * turns * Math.PI * 2, x = cx + R * Math.sin(a), y = y0 + (y1 - y0) * t;
    if (prev) {
      const seg = `M${f1(prev[0])} ${f1(prev[1])}L${f1(x)} ${f1(y)}`;
      if (Math.cos(a) > 0) front += seg; else back += seg;
    }
    if (i && i % 12 === 0 && Math.cos(a) > 0) leaves += leaf(x, y, 26 + (i % 3) * 4, i % 30 ? -20 : 200, 9, `${id}-lf${1 + (i / 12) % 3}`);
    prev = [x, y];
  }
  return {
    back: `<path d="${back}" fill="none" stroke="#1a3526" stroke-width="3.6" opacity=".55" stroke-linecap="round"/>`,
    front: `<path d="${front}" fill="none" stroke="#244a33" stroke-width="4" stroke-linecap="round"/><path d="${front}" fill="none" stroke="#7fb586" stroke-width="1.2" opacity=".6"/>` + leaves,
  };
}

function star(x, y, r, c = '#fff') {
  return `<path d="M${x} ${y - r}L${x + r * .28} ${y - r * .28}L${x + r} ${y}L${x + r * .28} ${y + r * .28}L${x} ${y + r}L${x - r * .28} ${y + r * .28}L${x - r} ${y}L${x - r * .28} ${y - r * .28}Z" fill="${c}"/>`;
}

// One wordmark: CALLIST glyph by glyph, then the helmet. opts.under / opts.over get the layout and add art below or above the letters.
function mark(v, ink, opts = {}) {
  const id = 'v' + (u++);
  cv.font = `${F.weight} ${SIZE}px "${F.family}"`;
  const cap = cv.measureText('CALLIST').actualBoundingBoxAscent, base = cap + 60, top = base - cap;
  let pen = 0;
  const G = [...'CALLIST'].map(ch => { const m = cv.measureText(ch), g = { ch, x: pen, l: pen - m.actualBoundingBoxLeft, r: pen + m.actualBoundingBoxRight }; pen += m.width + F.ls; return g; });
  const width = pen - F.ls, k = cap / 196, hx = width + cap * .07 - 12 * k, hy = base - cap - 14 * k;
  const L = { id, cap, base, top, G, width, k, hx, hy, ink };
  const defs = `${[1, 2, 3].map(i => `<linearGradient id="${id}-lf${i}" x1="0" y1="0" x2="1" y2=".4"><stop offset="0" stop-color="${['', '#3f7d55', '#5c9e66', '#8cc47e'][i]}"/><stop offset="1" stop-color="#14301f"/></linearGradient>`).join('')}
    <radialGradient id="${id}-petalshade" r=".5"><stop offset=".3" stop-color="#7a3a50" stop-opacity=".35"/><stop offset="1" stop-color="#7a3a50" stop-opacity="0"/></radialGradient>
    <linearGradient id="${id}-trail" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fd1b9" stop-opacity="0"/><stop offset="1" stop-color="#e8f7ff" stop-opacity=".95"/></linearGradient>
    <filter id="${id}-glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="4"/></filter>
    <clipPath id="${id}-short"><rect x="-10" y="${top + cap * (opts.shortI || 0)}" width="${width + 20}" height="${cap + 20}"/></clipPath>`;
  let letters = '';
  G.forEach((g, i) => {
    const clip = opts.shortI && i === 4 ? ` clip-path="url(#${id}-short)"` : '';
    letters += `<text x="${f1(g.x)}" y="${f1(base)}" font-family="${F.family}" font-size="${SIZE}" fill="${ink}"${clip}>${g.ch}</text>`;
  });
  const body = (opts.under?.(L) || '') + letters + (opts.over?.(L) || '') +
    `<svg x="${f1(hx)}" y="${f1(hy)}" width="${f1(200 * k)}" height="${f1(224 * k)}" viewBox="0 0 200 224">${art(v)}</svg>` + (opts.after?.(L) || '');
  return `<svg viewBox="-30 ${top - 70} ${f1(hx + 194 * k + 60)} ${f1(cap + 96)}"><defs>${defs}</defs>${body}</svg>`;
}

// The pieces
const wrapC = L => { const g = L.G[0]; return coil(L.id, g.l + (g.r - g.l) * .3, L.top + 6, L.base - 6, (g.r - g.l) * .5, 2, .6); };
const wrapL = L => { const g = L.G[2], w = L.G[4].r - L.G[4].l; return coil(L.id, g.l + w / 2, L.base - 4, L.top + 6, w * .75, 2, 0); };
function fallingI(L, z = 1, flower = true) {
  const g = L.G[4], cx = (g.l + g.r) / 2, y = L.top + L.cap * .13;
  return (flower ? bloom(L.id, cx, y, 20 * z, 24, '#f28ab2') : '') + petal(cx - 26 * z, y - 26 * z, 10 * z, -40, '#f7b89a') + petal(cx + 22 * z, y - 46 * z, 8 * z, 30, '#f28ab2') + petal(cx - 8 * z, y - 62 * z, 6.5 * z, 70, '#fff');
}
function hangT(L) {
  const g = L.G[6], bar = L.top + L.cap * .07, x0 = L.hx + 22 * L.k, xr = g.r - 6, xe = g.l + 10;
  const d = `M${f1(x0)} ${f1(L.top + 10)}C${f1(x0 - 20)} ${f1(L.top - 18)} ${f1(xr)} ${f1(bar - 22)} ${f1((xr + xe) / 2)} ${f1(bar - 8)}S${f1(xe - 6)} ${f1(bar - 2)} ${f1(xe - 4)} ${f1(bar + 26)}Q${f1(xe - 14)} ${f1(bar + 52)} ${f1(xe - 6)} ${f1(bar + 70)}`;
  return stem(d) + leaf((xr + xe) / 2 + 12, bar - 12, 26, -150, 9, `${L.id}-lf2`) + leaf(xe - 2, bar + 14, 24, -30, 8.5, `${L.id}-lf1`) + leaf(xe - 10, bar + 46, 22, 200, 8, `${L.id}-lf3`) +
    bloom(L.id, xe - 6, bar + 80, 15, 10, '#fff') + bloom(L.id, (xr + xe) / 2 - 6, bar - 14, 12, 40, '#f28ab2');
}
function sproutA(L) {
  const g = L.G[1], cx = (g.l + g.r) / 2 + 1, y = L.top - 1;
  return stem(`M${f1(cx)} ${f1(y + 4)}Q${f1(cx - 10)} ${f1(y - 22)} ${f1(cx + 3)} ${f1(y - 42)}`) + leaf(cx - 2, y - 14, 24, -150, 8.5, `${L.id}-lf2`) + leaf(cx, y - 24, 22, -30, 8, `${L.id}-lf3`) +
    bloom(L.id, cx + 3, y - 50, 16, 12, '#f7b89a');
}
function drift(L) {
  const R = rng(9); let o = '';
  for (let i = 0; i < 14; i++) { const t = i / 13, x = L.hx - 10 - t * (L.hx + 10), y = L.top - 26 + Math.sin(t * 7) * 14 + R() * 18 - 6; o += petal(x, y, 11 - t * 6, R() * 180, PINKS[i % 4] === '#ffffff' ? '#fff' : PINKS[i % 4]); }
  return o;
}
function sprinkle(L) {
  const R = rng(21); let o = '';
  for (let i = 0; i < 16; i++) o += star(Math.round(-20 + R() * (L.hx + 40)), Math.round(L.top - 60 + R() * (L.cap + 80)), 2.5 + R() * 3.5, ['#fff', '#a47be4', '#f28ab2', '#7fd1b9'][i % 4]);
  return `<g opacity=".8">${o}</g>`;
}
function twinkleI(L) {
  const g = L.G[4], cx = (g.l + g.r) / 2;
  return `<circle cx="${f1(cx)}" cy="${f1(L.top - 22)}" r="10" fill="#7fd1b9" opacity=".55" filter="url(#${L.id}-glow)"/>` + star(cx, L.top - 22, 11, '#fff');
}
function shootingI(L) {
  const g = L.G[4], cx = (g.l + g.r) / 2, y = L.top + L.cap * .13;
  return `<path d="M${f1(cx + 70)} ${f1(L.top - 60)}L${f1(cx + 2)} ${f1(y - 4)}" stroke="url(#${L.id}-trail)" stroke-width="6" stroke-linecap="round"/>` +
    `<circle cx="${f1(cx)}" cy="${f1(y)}" r="14" fill="#7fd1b9" opacity=".7" filter="url(#${L.id}-glow)"/>` + star(cx, y, 16, '#fff') +
    star(L.G[0].l - 16, L.top + 14, 5, '#a47be4') + star(L.G[3].r + 8, L.top - 26, 4, '#fff') + star(L.G[6].l + 4, L.top - 34, 5, '#f28ab2');
}
function orbitC(L) {
  const g = L.G[0], cx = (g.l + g.r) / 2, cy = L.top + L.cap / 2, rx = (g.r - g.l) * .95, ry = L.cap * .14;
  const ring = (a0, a1) => `<path d="M${f1(cx + rx * Math.cos(a0))} ${f1(cy + ry * Math.sin(a0))}A${f1(rx)} ${f1(ry)} 0 0 1 ${f1(cx + rx * Math.cos(a1))} ${f1(cy + ry * Math.sin(a1))}" fill="none" stroke="#7fd1b9" stroke-width="3.4" opacity=".9" transform="rotate(-18 ${f1(cx)} ${f1(cy)})"/>`;
  const mx = cx + rx * Math.cos(.5), my = cy + ry * Math.sin(.5);
  return { back: ring(Math.PI, Math.PI * 2), front: ring(0, Math.PI) + `<g transform="rotate(-18 ${f1(cx)} ${f1(cy)})"><circle cx="${f1(mx)}" cy="${f1(my)}" r="10" fill="#b6a28c"/><circle cx="${f1(mx - 2.5)}" cy="${f1(my - 2.5)}" r="2.5" fill="#efe4d4" opacity=".6"/><circle cx="${f1(mx + 2)}" cy="${f1(my + 1.4)}" r="2.2" fill="#3b3129" opacity=".5"/></g>` };
}
const both = (...fs) => ({ under: L => fs.map(f => f(L)).map(r => r.back || '').join(''), over: L => fs.map(f => f(L)).map(r => typeof r === 'string' ? r : r.front).join('') });

// Detailed space pieces for the dark logo
function moonD(id, x, y, r) {
  return `<defs><radialGradient id="${id}-moon" cx=".34" cy=".3" r=".8"><stop offset="0" stop-color="#e2d3bf"/><stop offset=".55" stop-color="#9a8571"/><stop offset="1" stop-color="#3a2f27"/></radialGradient>
      <radialGradient id="${id}-term" cx=".2" cy=".2" r="1.1"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".65"/></radialGradient>
      <clipPath id="${id}-mc"><circle cx="${f1(x)}" cy="${f1(y)}" r="${r}"/></clipPath></defs>
    <circle cx="${f1(x)}" cy="${f1(y)}" r="${r * 1.8}" fill="#7fd1b9" opacity=".22" filter="url(#${id}-glow)"/>
    <circle cx="${f1(x)}" cy="${f1(y)}" r="${r}" fill="url(#${id}-moon)"/>
    <g clip-path="url(#${id}-mc)">${craters(7, x, y, r, 12)}<circle cx="${f1(x)}" cy="${f1(y)}" r="${r}" fill="url(#${id}-term)"/></g>
    <path d="M${f1(x - r * .85)} ${f1(y - r * .5)}A${r} ${r} 0 0 1 ${f1(x + r * .2)} ${f1(y - r * .98)}" fill="none" stroke="#fff" stroke-width="1.2" opacity=".55"/>`;
}
function orbitD(L) {
  const id = L.id, g = L.G[0], cx = (g.l + g.r) / 2, cy = L.top + L.cap / 2, rx = (g.r - g.l) * 1.05, ry = L.cap * .15, rot = `rotate(-18 ${f1(cx)} ${f1(cy)})`;
  const arc = (a0, a1, rr = 0) => `M${f1(cx + (rx + rr) * Math.cos(a0))} ${f1(cy + (ry + rr * .3) * Math.sin(a0))}A${f1(rx + rr)} ${f1(ry + rr * .3)} 0 0 1 ${f1(cx + (rx + rr) * Math.cos(a1))} ${f1(cy + (ry + rr * .3) * Math.sin(a1))}`;
  const defs = `<defs><linearGradient id="${id}-orb" gradientUnits="userSpaceOnUse" x1="${f1(cx - rx)}" y1="0" x2="${f1(cx + rx)}" y2="0"><stop offset="0" stop-color="#7fd1b9"/><stop offset=".55" stop-color="#8fa8f5"/><stop offset="1" stop-color="#c79af0"/></linearGradient></defs>`;
  const ring = (a0, a1, op) => `<path d="${arc(a0, a1)}" fill="none" stroke="url(#${id}-orb)" stroke-width="7" opacity="${op * .35}" filter="url(#${id}-glow)"/>` +
    `<path d="${arc(a0, a1)}" fill="none" stroke="url(#${id}-orb)" stroke-width="2.8" opacity="${op}"/>` +
    `<path d="${arc(a0, a1, 9)}" fill="none" stroke="url(#${id}-orb)" stroke-width="1" opacity="${op * .45}" stroke-dasharray="2 5"/>`;
  const ticks = [0.35, 1.2, 1.9, 2.6].map(a => `<circle cx="${f1(cx + rx * Math.cos(a))}" cy="${f1(cy + ry * Math.sin(a))}" r="1.8" fill="#e8f7ff"/>`).join('');
  const mx = cx + rx * Math.cos(.62), my = cy + ry * Math.sin(.62);
  return { back: defs + `<g transform="${rot}">${ring(Math.PI, Math.PI * 2, .55)}</g>`,
    front: `<g transform="${rot}">${ring(0, Math.PI, 1)}${ticks}</g>` + (() => { const r = (-18 * Math.PI) / 180, x = cx + (mx - cx) * Math.cos(r) - (my - cy) * Math.sin(r), y = cy + (mx - cx) * Math.sin(r) + (my - cy) * Math.cos(r); return moonD(id, x, y, 13); })() };
}
function sparkle(x, y, r, c, glow) {
  return (glow ? `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r * 1.3)}" fill="${c}" opacity=".35" filter="url(#${glow}-glow)"/>` : '') + star(x, y, r, c) +
    `<g transform="rotate(45 ${f1(x)} ${f1(y)})" opacity=".6">${star(x, y, r * .5, c)}</g>`;
}
function shootD(L) {
  const id = L.id, g = L.G[4], hx = (g.l + g.r) / 2, hy = L.top + L.cap * .13, tx = hx + 110, ty = L.top - 92;
  const len = Math.hypot(tx - hx, ty - hy), nx = -(ty - hy) / len, ny = (tx - hx) / len, w = 6;
  const defs = `<defs><linearGradient id="${id}-tail" gradientUnits="userSpaceOnUse" x1="${f1(hx)}" y1="${f1(hy)}" x2="${f1(tx)}" y2="${f1(ty)}"><stop offset="0" stop-color="#e8fff8"/><stop offset=".25" stop-color="#7fd1b9" stop-opacity=".85"/><stop offset=".6" stop-color="#a47be4" stop-opacity=".45"/><stop offset="1" stop-color="#a47be4" stop-opacity="0"/></linearGradient></defs>`;
  const tail = `<path d="M${f1(hx + nx * w)} ${f1(hy + ny * w)}L${f1(tx)} ${f1(ty)}L${f1(hx - nx * w)} ${f1(hy - ny * w)}Z" fill="url(#${id}-tail)"/>` +
    `<path d="M${f1(hx + nx * 16)} ${f1(hy + ny * 16)}L${f1(tx + nx * 10)} ${f1(ty + ny * 10)}" stroke="url(#${id}-tail)" stroke-width="1.4" opacity=".5"/>` +
    `<path d="M${f1(hx - nx * 14)} ${f1(hy - ny * 14)}L${f1(hx + (tx - hx) * .7 - nx * 8)} ${f1(hy + (ty - hy) * .7 - ny * 8)}" stroke="url(#${id}-tail)" stroke-width="1" opacity=".45"/>` +
    `<path d="M${f1(hx)} ${f1(hy)}L${f1(tx)} ${f1(ty)}" stroke="#fff" stroke-width="1.2" opacity=".7"/>`;
  const R = rng(3); let sparks = '';
  for (let i = 0; i < 9; i++) { const t = .12 + R() * .7, o = (R() - .5) * 26; sparks += `<circle cx="${f1(hx + (tx - hx) * t + nx * o)}" cy="${f1(hy + (ty - hy) * t + ny * o)}" r="${(.8 + R() * 1.6).toFixed(1)}" fill="${R() > .5 ? '#e8fff8' : '#c9b4f5'}" opacity="${(.5 + R() * .5).toFixed(2)}"/>`; }
  const head = `<circle cx="${f1(hx)}" cy="${f1(hy)}" r="26" fill="#7fd1b9" opacity=".35" filter="url(#${id}-glow)"/><circle cx="${f1(hx)}" cy="${f1(hy)}" r="10" fill="#fff" opacity=".8" filter="url(#${id}-glow)"/>` +
    `<path d="M${hx - 34} ${hy}H${hx + 34}M${hx} ${hy - 34}V${hy + 34}" stroke="#e8fff8" stroke-width="1" opacity=".55"/>` + sparkle(hx, hy, 19, '#fff');
  return defs + tail + sparks + head;
}
function extras(L) {
  return sparkle(L.G[0].l - 18, L.top + 6, 6, '#c79af0', L.id) + sparkle(L.G[3].r + 10, L.top - 30, 5, '#fff', L.id) + sparkle(L.G[6].l + 6, L.top - 40, 6, '#f28ab2', L.id) + sparkle(L.G[2].l + 6, L.top - 52, 3.5, '#7fd1b9');
}
function constellation(L) {
  const P = [[L.G[0].l - 8, L.top - 40], [L.G[1].l + 10, L.top - 62], [L.G[2].r + 4, L.top - 44], [L.G[3].r + 20, L.top - 70], [L.G[5].l - 4, L.top - 58]];
  const lines = `<path d="M${P.map(p => p.map(f1).join(' ')).join('L')}" fill="none" stroke="#a9b8d6" stroke-width="1" opacity=".45" stroke-dasharray="3 3"/>`;
  return lines + P.map(([x, y], i) => sparkle(x, y, i % 2 ? 4 : 5.5, ['#fff', '#7fd1b9', '#c79af0', '#f28ab2', '#fff'][i], L.id)).join('');
}
function nebula(L) {
  return `<defs><filter id="${L.id}-neb" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="22"/></filter></defs><g filter="url(#${L.id}-neb)">
    <ellipse cx="${f1(L.G[1].l)}" cy="${f1(L.top + L.cap * .35)}" rx="90" ry="46" fill="#5b8def" opacity=".35"/>
    <ellipse cx="${f1(L.G[4].r)}" cy="${f1(L.top + L.cap * .1)}" rx="110" ry="50" fill="#a47be4" opacity=".35"/>
    <ellipse cx="${f1(L.G[6].l)}" cy="${f1(L.top + L.cap * .75)}" rx="80" ry="40" fill="#f28ab2" opacity=".25"/>
    <ellipse cx="${f1(L.G[0].l)}" cy="${f1(L.top + L.cap * .8)}" rx="60" ry="30" fill="#7fd1b9" opacity=".25"/></g>` + sprinkle(L);
}
const garden = (z, flower, shortI) => ({ shortI, ...both(wrapC, L => ({ back: '', front: (shortI ? fallingI(L, z, flower) : '') + hangT(L) })) });
const dark = (...under) => ({ shortI: .24, ...both(L => ({ back: under.map(f => f(L)).join(''), front: '' }), orbitD, L => ({ back: '', front: shootD(L) + extras(L) })) });

// Shared by the themes below
// mix two hex colours, t of the way from a to b
const mix = (a, b, t) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
// Nordic: Elder Futhark runes drawn as strokes (each 8 wide, 14 high), for CALLISTO: kaun, ansuz, laguz, laguz, isa, sowilo, tiwaz, othala
const RUNES = { k: 'M7 0L0 7L7 14', a: 'M1 0V14M1 0L7 4M1 4L7 8', l: 'M1 0V14M1 0L7 4', i: 'M4 0V14', s: 'M7 0L1 6L7 8L1 14', t: 'M4 0V14M0 4L4 0L8 4', o: 'M4 0L8 4L4 8L0 4ZM0 14L4 8M8 14L4 8' };
const runeRow = (x, y, word, h, c, gap = 6) => { const k = h / 14; let o = '';
  [...word].forEach((r, i) => { o += `<path d="${RUNES[r]}" transform="translate(${f1(x + i * (8 + gap) * k)} ${f1(y)}) scale(${k})" fill="none" stroke="${c}" stroke-width="${f1(1.6 / k)}" stroke-linecap="square"/>`; });
  return o; };
const loz = (x, y, r, c) => `<path d="M${f1(x)} ${f1(y - r)}L${f1(x + r)} ${f1(y)}L${f1(x)} ${f1(y + r)}L${f1(x - r)} ${f1(y)}Z" fill="${c}"/>`;
// A feather: a long vane with a shaft, light on top and shading to the root
const feather = (x, y, len, ang, w, g) => `<g transform="translate(${f1(x)} ${f1(y)}) rotate(${f1(ang)})">` +
  `<path d="M0 0C${f1(len * .2)} ${f1(-w)} ${f1(len * .75)} ${f1(-w * 1.05)} ${f1(len)} 0C${f1(len * .8)} ${f1(w * .55)} ${f1(len * .3)} ${f1(w * .7)} 0 0Z" fill="url(#${g})"/>` +
  `<path d="M0 0L${f1(len * .97)} 0" stroke="#6b6155" stroke-width="1" opacity=".6"/>` +
  [.35, .55, .75].map(t => `<path d="M${f1(len * t)} ${f1(-w * .9)}l3 ${f1(w * .5)}" stroke="#6b6155" stroke-width=".7" opacity=".45"/>`).join('') + '</g>';
