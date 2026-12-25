// Cyberpunk: the logo (Orbitron, a chromatic split, glitch slices, HUD brackets and readouts) and favicon.
// Decorations for style.css (its Cyberpunk rules) are at the end, as SVGS['cyberpunk/<name>'].
// Cyberpunk: a dark shell outlined in neon cyan, a magenta-to-cyan visor with a HUD in it
const CYBERHELM = { id: 'cyber', dark: true, shell: ['#3a4560', '#141b2b', '#05070d'], rim: ['#a5f3fc', '#22d3ee', '#67e8f9', '#0e7490'],
  visor: ['#ff2bd6', '#7c3aed', '#22d3ee'], accent: '#ff2bd6', neck: ['#1f2937', '#05070d', '#22d3ee'],
  visorIn: () => {
    let o = '';
    for (let y = 30; y < 175; y += 4) o += `<rect x="0" y="${y}" width="200" height="1.2" fill="#000" opacity=".18"/>`;
    o += `<circle cx="70" cy="98" r="20" fill="none" stroke="#a5f3fc" stroke-width="1.4" opacity=".85"/><circle cx="70" cy="98" r="3" fill="#a5f3fc"/>
      <path d="M70 70V84M70 112V126M42 98H56M84 98H98" stroke="#a5f3fc" stroke-width="1.4" opacity=".85"/>
      <path d="M30 140H58M30 146H48M30 152H54" stroke="#fde047" stroke-width="2" opacity=".8"/>
      <path d="M92 58H112M100 64H112" stroke="#ff2bd6" stroke-width="2" opacity=".9"/>`;
    return o;
  },
  front: () => `<path d="${SHELL}" fill="none" stroke="#22d3ee" stroke-width="5" opacity=".45" filter="url(#cyber-b3)"/><path d="${SHELL}" fill="none" stroke="#67e8f9" stroke-width="1.6"/>` +
    ell(RIM, `fill="none" stroke="#ff2bd6" stroke-width="1.2" opacity=".8"`) };
// The word: a chromatic split (magenta left, cyan right), the C in cyan, glitch slices, HUD brackets and a readout
function cyberText() {
  const word = (L, dx, dy, fill, extra = '') => L.G.map(g => `<text x="${f1(g.x + dx)}" y="${f1(L.base + dy)}" font-family="${F.family}" font-weight="700" font-size="160" fill="${fill}" ${extra}>${g.ch}</text>`).join('');
  return {
    under: L => `<defs><filter id="${L.id}-neon" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="9"/></filter><clipPath id="${L.id}-s1"><rect x="-20" y="${f1(L.top + L.cap * .3)}" width="2000" height="${f1(L.cap * .09)}"/></clipPath><clipPath id="${L.id}-s2"><rect x="-20" y="${f1(L.top + L.cap * .66)}" width="2000" height="${f1(L.cap * .05)}"/></clipPath></defs>` +
      word(L, 0, 0, '#22d3ee', `filter="url(#${L.id}-neon)" opacity=".55"`) + word(L, -4, 0, '#ff2bd6', 'opacity=".85"') + word(L, 4, 0, '#22d3ee', 'opacity=".75"'),
    over: L => {
      const g = L.G[0], w = L.hx + 196 * L.k, t = L.top - 26, b = L.base + 16;
      return `<text x="${f1(g.x)}" y="${f1(L.base)}" font-family="${F.family}" font-weight="700" font-size="160" fill="#22d3ee">C</text>` +
        `<g clip-path="url(#${L.id}-s1)"><rect x="-20" y="0" width="${f1(w + 40)}" height="2000" fill="#05070d"/>${word(L, 14, 0, '#e4f6ff')}${word(L, 10, 0, '#ff2bd6', 'opacity=".6"')}</g>` +
        `<g clip-path="url(#${L.id}-s2)"><rect x="-20" y="0" width="${f1(w + 40)}" height="2000" fill="#05070d"/>${word(L, -10, 0, '#22d3ee')}</g>` +
        `<path d="M-14 ${t + 24}V${t}H10M${w + 4} ${t}H${w + 28}V${t + 24}M-14 ${b - 24}V${b}H10M${w + 4} ${b}H${w + 28}V${b - 24}" fill="none" stroke="#22d3ee" stroke-width="3"/>` +
        `<text x="16" y="${t + 6}" font-family="Share Tech Mono" font-size="20" fill="#ff2bd6" letter-spacing="3">// SYS.ONLINE</text>` +
        `<text x="${f1(w - 4)}" y="${t + 6}" text-anchor="end" font-family="Share Tech Mono" font-size="20" fill="#fde047" letter-spacing="3">NODE 01 · 26.04</text>`;
    },
  };
}
TARGETS['logo-cyberpunk'] = [() => { F = { family: 'Orbitron', weight: 700, ls: 4 }; return mark(CYBERHELM, '#e4f6ff', cyberText()); }, 900];
TARGETS['icon-cyberpunk'] = [() => icon(CYBERHELM), 64];

// Decorations for style.css's Cyberpunk rules: circuit-trace parts. The straight runs between them are CSS lines
// (any length), so the parts only hold what can't stretch: nodes, chips and the kink. Nodes and chips are filled, so
// a CSS line running under them stops at their edge.
const cyberNode = (x, y, c) => `<circle cx="${x}" cy="${y}" r="3.5" fill="#05070d" stroke="${c}" stroke-width="1.6"/>`;
const cyberPins = (c, d) => `<path d="${d}" stroke="${c}" stroke-width="1.2"/>`;
// The start of Health's trace, after the heading (64 x 24, the line at y 14): a node, then a chip with pins
const cyberTraceStart = (c) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 24" width="64" height="24">${cyberNode(6, 14, c)}` +
  `<rect x="26" y="7.5" width="28" height="13" fill="#0b1120" stroke="${c}" stroke-width="1.4"/>${cyberPins(c, 'M32 7.5V4M40 7.5V4M48 7.5V4M32 20.5V24M40 20.5V24M48 20.5V24')}</svg>`;
// Its end (114 x 24): the line kinks up 8 px and ends in a node
const cyberTraceEnd = (c) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 114 24" width="114" height="24">` +
  `<path d="M0 14H20L28 6H104" fill="none" stroke="${c}" stroke-width="1.6"/>${cyberNode(108, 6, c)}</svg>`;
const cyberNodeSvg = (c) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12" width="12" height="12">${cyberNode(6, 6, c)}</svg>`;
// A chip standing on a vertical line (24 x 32, the line at x 12)
const cyberChipV = (c) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 32" width="24" height="32">` +
  `<rect x="5.5" y="2" width="13" height="28" fill="#0b1120" stroke="${c}" stroke-width="1.4"/>${cyberPins(c, 'M5.5 8H2M5.5 16H2M5.5 24H2M18.5 8H22M18.5 16H22M18.5 24H22')}</svg>`;
Object.assign(SVGS, { 'cyberpunk/trace-start': () => cyberTraceStart('#22d3ee'), 'cyberpunk/trace-end': () => cyberTraceEnd('#22d3ee'),
  'cyberpunk/node-magenta': () => cyberNodeSvg('#ff2bd6'), 'cyberpunk/chip-magenta': () => cyberChipV('#ff2bd6') });
