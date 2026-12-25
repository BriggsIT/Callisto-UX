// Nordic: the logo (Cinzel gold leaf cut into stone, rune columns inlaid in the stems, finials and a knot on the
// rules, CALLISTO in runes above) with the crested steel war helm for the O, and its favicon.
// Decorations for themes/nordic.css go below as SVGS['nordic/<name>'].
// A crested war helm in the classical style the owner chose: a rounded dome under a tall horsehair crest, an engraved
// brow band, almond eye holes either side of an ornamented nose guard, long cheek pieces ending in points with a gap
// between them, and a flared neck guard. Three-quarter view facing left, in the 200 x 224 box. metal: steel or bronze.
function corinthian(metal) {
  const P = 'nord-', ink = '#1b1f24';
  const M = metal === 'bronze' ? ['#f6e3b4', '#c49a5a', '#5a3d1f', '#3a2814'] : ['#eef1f4', '#9aa2ab', '#4a5159', '#2a2f35'];
  const T = metal === 'bronze' ? ['#fff1cf', '#e2c48c'] : ['#f6e3b4', '#cfb07a'];   // trim: gold on steel, pale gold on bronze
  const BODY = 'M29.3 83.3C36 60 64 47 107.6 47C142 47 164 70 167.8 100.6C170 118 176 134 180.7 145C172 146 164 142 159 137.6C150 165 110 190 64.6 206C62 186 61 166 62.4 147L48.2 147C46 170 45 188 43 204C36 180 30 140 31 98.8Z';
  const EYE_R = 'M60.3 113C72 102 100 100 124.8 113.6C112 126 90 136 63.6 128.4C62 122 61 117 60.3 113Z';
  const EYE_L = 'M33.6 108C40 104 46 104 51.4 108L50 128.4C44 130 38 128 34 124Z';
  const CREST = 'M44 62C42 24 60 0 86 -4C126 -10 166 22 172 84L152 80C144 54 124 42 100 44C78 46 64 50 60 60Z';
  let o = `<defs>
    <linearGradient id="${P}m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${M[0]}"/><stop offset=".45" stop-color="${M[1]}"/><stop offset="1" stop-color="${M[2]}"/></linearGradient>
    <radialGradient id="${P}hi" cx=".42" cy=".18" r=".55"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <linearGradient id="${P}shade" x1="0" y1="0" x2="1" y2="0"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></linearGradient>
    <linearGradient id="${P}trim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${T[0]}"/><stop offset="1" stop-color="${T[1]}"/></linearGradient>
    <linearGradient id="${P}crest" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4a525b"/><stop offset="1" stop-color="#15181c"/></linearGradient>
    <radialGradient id="${P}glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#8ff0c4" stop-opacity=".75"/><stop offset="1" stop-color="#3fbf8f" stop-opacity="0"/></radialGradient>
    <filter id="${P}grain"><feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="3" seed="8"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .9 0"/></filter>
    <filter id="${P}soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3"/></filter>
    <linearGradient id="${P}fea" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8fa3b0"/><stop offset=".55" stop-color="#e6eef2"/><stop offset="1" stop-color="#ffffff"/></linearGradient>
    <clipPath id="${P}body"><path d="${BODY}"/></clipPath><clipPath id="${P}crestc"><path d="${CREST}"/></clipPath></defs>`;
  // two tall feathers rising behind the crest from the temple, tipped in frost
  o += feather(150, 72, 118, -64, 15, `${P}fea`) + feather(156, 80, 104, -48, 13, `${P}fea`) + feather(160, 90, 86, -32, 11, `${P}fea`);
  // the horsehair tail: from the back of the crest, falling behind the neck guard
  const TAIL = 'M150 70C176 86 196 120 202 170C204 190 198 206 190 212C186 178 176 140 156 104Z';
  o += `<path d="${TAIL}" fill="url(#${P}crest)" stroke="${ink}" stroke-width="2" stroke-linejoin="round"/>` +
    [0, 1, 2, 3, 4, 5, 6].map(i => `<path d="M${154 + i * 2} ${76 + i * 5}C${176 + i} ${100 + i * 4} ${190 - i} ${140 + i * 4} ${192 - i * 1.5} ${200 - i * 2}" fill="none" stroke="${i % 2 ? '#5d6670' : '#9ec4d8'}" stroke-width="1" opacity="${i % 2 ? .7 : .3}"/>`).join('');
  // the crest: dark horsehair combed in strands, a frost sheen along its top
  o += `<path d="${CREST}" fill="url(#${P}crest)" stroke="${ink}" stroke-width="2.2" stroke-linejoin="round"/><g clip-path="url(#${P}crestc)">`;
  for (let i = 0; i < 44; i++) { const t = i / 43, a = Math.PI * (1.08 - t * .7);
    o += `<path d="M${f1(106 + Math.cos(a) * 24)} ${f1(80 - Math.sin(a) * 24)}L${f1(106 + Math.cos(a) * 86)} ${f1(80 - Math.sin(a) * 86)}" stroke="${i % 3 ? '#5d6670' : '#1b1f24'}" stroke-width="1.1" opacity=".8"/>`; }
  o += `<path d="M48 50C50 18 70 2 92 0C124 -2 158 26 166 70" fill="none" stroke="#9ec4d8" stroke-width="2.4" opacity=".35"/></g>`;
  // the helm: metal, a highlight on the dome, shade towards the back, hammered grain
  o += `<ellipse cx="114" cy="212" rx="66" ry="6" fill="#000" opacity=".4" filter="url(#${P}soft)"/>`;
  o += `<path d="${BODY}" fill="url(#${P}m)" stroke="${ink}" stroke-width="2.6" stroke-linejoin="round"/>`;
  o += `<g clip-path="url(#${P}body)"><rect width="200" height="224" fill="url(#${P}shade)"/><ellipse cx="96" cy="66" rx="60" ry="30" fill="url(#${P}hi)"/>
    <rect width="200" height="224" filter="url(#${P}grain)" opacity=".24"/>
    <path d="M70 160C90 150 112 132 124 116" fill="none" stroke="#fff" stroke-width="3" opacity=".25"/>
    <path d="M36 140C34 120 34 104 38 96" fill="none" stroke="#fff" stroke-width="2.4" opacity=".3"/></g>`;
  // the brow band: a raised strip from brow to nape, engraved with a running key pattern between two gold lines
  const band = 'M29.3 83.3C60 66 130 72 167.8 100.6L166.4 110.5C128 84 62 78 31.4 93.5Z';
  o += `<path d="${band}" fill="${M[2]}" stroke="${ink}" stroke-width="1.6"/>`;
  o += `<path d="M30 85.5C60 68.5 130 74.5 167.2 103" fill="none" stroke="url(#${P}trim)" stroke-width="1.6"/><path d="M31 91.2C62 76 128 82 166.6 108.2" fill="none" stroke="url(#${P}trim)" stroke-width="1.6"/>`;
  o += `<path d="M32 88.6C62 72.4 129 78.4 166.8 105.6" fill="none" stroke="url(#${P}trim)" stroke-width="2.6" stroke-dasharray="3 2.4" opacity=".85"/>`;
  // the eye holes, dark, with a faint green glow inside; a gold rim round each
  o += `<path d="${EYE_R}" fill="#07090b"/><path d="${EYE_L}" fill="#07090b"/>`;
  o += `<ellipse cx="86" cy="118" rx="18" ry="7" fill="url(#${P}glow)"/><ellipse cx="42" cy="116" rx="7" ry="5" fill="url(#${P}glow)"/>`;
  o += `<path d="${EYE_R}" fill="none" stroke="url(#${P}trim)" stroke-width="2.4"/><path d="${EYE_L}" fill="none" stroke="url(#${P}trim)" stroke-width="2"/>`;
  // engraved borders running down each cheek piece to its point, and along the neck guard
  o += `<path d="M124 120C128 142 108 172 70 196M66 150L68 194" fill="none" stroke="url(#${P}trim)" stroke-width="1.6"/>`;
  o += `<path d="M120 124C122 142 104 168 72 188" fill="none" stroke="${ink}" stroke-width="1" opacity=".45"/>`;
  o += `<path d="M34 128C36 150 40 178 43 196M48 132L46 194" fill="none" stroke="url(#${P}trim)" stroke-width="1.3"/>`;
  o += `<path d="M162 112C166 124 170 134 176 142" fill="none" stroke="url(#${P}trim)" stroke-width="1.6"/>`;
  // the crest holder: a gold saddle along the top of the dome, riveted
  o += `<path d="M58 60C82 44 128 46 156 80" fill="none" stroke="${ink}" stroke-width="9" stroke-linecap="round"/><path d="M58 60C82 44 128 46 156 80" fill="none" stroke="url(#${P}trim)" stroke-width="5.5" stroke-linecap="round"/>`;
  [[70, 52.4], [90, 47.6], [110, 48.5], [130, 55], [146, 67]].forEach(([x, y]) => { o += `<circle cx="${x}" cy="${y}" r="1.6" fill="#7a5530"/>`; });
  // rivets along the brow band
  [[44, 83], [70, 76], [100, 76], [128, 83], [152, 95]].forEach(([x, y]) => { o += `<circle cx="${x}" cy="${y + 4}" r="1.5" fill="${T[0]}" stroke="${ink}" stroke-width=".6"/>`; });
  // gold filigree scrolls on the dome, behind the band, and on the cheek piece
  const scroll = d => `<path d="${d}" fill="none" stroke="${ink}" stroke-width="3.6" stroke-linecap="round" opacity=".55"/><path d="${d}" fill="none" stroke="url(#${P}trim)" stroke-width="2" stroke-linecap="round"/>`;
  o += scroll('M118 64C126 56 138 58 140 66S132 76 128 70C126 66 130 63 133 65');
  o += scroll('M96 70C104 62 116 62 120 68');
  o += scroll('M136 150C126 156 114 156 110 148S114 136 120 140C124 143 122 148 118 147');
  o += scroll('M100 178C92 172 90 162 96 156');
  // a gold rosette with a frost gem on the cheek piece
  o += `<circle cx="104" cy="150" r="8" fill="url(#${P}trim)" stroke="${ink}" stroke-width="1.6"/>` +
    [0, 1, 2, 3, 4, 5].map(i => { const a = i * Math.PI / 3; return `<circle cx="${f1(104 + Math.cos(a) * 5.6)}" cy="${f1(150 + Math.sin(a) * 5.6)}" r="1.1" fill="#7a5530"/>`; }).join('') +
    `<circle cx="104" cy="150" r="3.4" fill="#9ec4d8" stroke="${ink}" stroke-width="1"/><circle cx="103" cy="149" r="1" fill="#fff"/>`;
  // the nose guard: a leaf ornament in gold running down from the band, with a frost gem at its top
  o += `<path d="M53 90C59 96 61 106 57 116C60 126 58 140 56 150C54 140 51 126 53 116C48 106 48 96 53 90Z" fill="url(#${P}trim)" stroke="${ink}" stroke-width="1.2"/>`;
  o += `<path d="M55 98V146M52 110L55 114L58 110M52 124L55 128L58 124" fill="none" stroke="#7a5530" stroke-width="1"/>`;
  o += loz(55, 88, 4.4, '#9ec4d8');
  return o;
}
// The word: gold leaf cut into stone, between double rules with lozenges, the runes for CALLISTO beneath, an aurora behind
function nordText() {
  return {
    under: L => `<defs><filter id="${L.id}-aur" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="26"/></filter>
        <linearGradient id="${L.id}-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbeac4"/><stop offset=".5" stop-color="#d9b77c"/><stop offset="1" stop-color="#8a6a3a"/></linearGradient></defs>
      <ellipse cx="${f1(L.width * .3)}" cy="${f1(L.top + L.cap * .2)}" rx="${f1(L.width * .32)}" ry="${f1(L.cap * .5)}" fill="#3fbf8f" opacity=".32" filter="url(#${L.id}-aur)"/>
      <ellipse cx="${f1(L.width * .72)}" cy="${f1(L.top + L.cap * .1)}" rx="${f1(L.width * .3)}" ry="${f1(L.cap * .45)}" fill="#7a5fd0" opacity=".3" filter="url(#${L.id}-aur)"/>` +
      L.G.map(g => `<text x="${f1(g.x)}" y="${f1(L.base + 3)}" font-family="Cinzel" font-weight="700" font-size="160" letter-spacing="0" fill="#000" opacity=".7">${g.ch}</text>`).join('') +
      L.G.map(g => `<text x="${f1(g.x)}" y="${f1(L.base - 1.5)}" font-family="Cinzel" font-weight="700" font-size="160" fill="#fff4dc" opacity=".35">${g.ch}</text>`).join(''),
    over: L => {
      const w = L.hx + 196 * L.k, top = L.top - 22, bot = L.base + 18;
      const word = attrs => L.G.map(g => `<text x="${f1(g.x)}" y="${f1(L.base)}" font-family="Cinzel" font-weight="700" font-size="160" ${attrs}>${g.ch}</text>`).join('');
      let o = `<defs><clipPath id="${L.id}-gclip">${word('')}</clipPath>
        <filter id="${L.id}-hammer"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="3"/><feColorMatrix values="0 0 0 0 .35  0 0 0 0 .22  0 0 0 0 .08  0 0 0 .9 0"/></filter>
        <linearGradient id="${L.id}-gline" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#f6e3b4"/><stop offset=".5" stop-color="#cfb07a"/><stop offset="1" stop-color="#9c7a45"/></linearGradient></defs>`;
      o += word(`fill="url(#${L.id}-gold)"`);
      // hammered grain and a light top edge inside the letters, a dark engraved edge round them
      o += `<g clip-path="url(#${L.id}-gclip)"><rect x="-20" y="${f1(L.top - 20)}" width="${f1(L.width + 40)}" height="${f1(L.cap + 40)}" filter="url(#${L.id}-hammer)" opacity=".28"/>
        ${word('fill="#fff4dc" opacity=".8"')}<g transform="translate(0 2.4)">${word(`fill="url(#${L.id}-gold)"`)}</g>
        <rect x="-20" y="${f1(L.top - 20)}" width="${f1(L.width + 40)}" height="${f1(L.cap + 40)}" filter="url(#${L.id}-hammer)" opacity=".22"/></g>`;
      // an inline: a thin dark line engraved down the middle of each stroke
      // runes inlaid in coloured enamel down the stems of the L's, the I and the T: a dark groove, then the colour
      cv.font = `700 160px "Cinzel"`;
      const iw = cv.measureText('I'), stem = iw.actualBoundingBoxLeft + iw.actualBoundingBoxRight;
      // a column of small runes down a stem, centred on it
      const column = (cx, word, c) => [...word].map((r, i) => inlay(cx, r, c, L.top + L.cap * (.2 + i * .17))).join('');
      const inlay = (cx, rune, c, yc = L.top + L.cap * .5) => { const h = L.cap * .12, k = h / 14, x = cx - 4 * k, y = yc - h / 2,
        d = `transform="translate(${f1(x)} ${f1(y)}) scale(${f1(k)})" fill="none" stroke-linecap="round" stroke-linejoin="round"`;
        return `<path d="${RUNES[rune]}" ${d} stroke="#3e2c1b" stroke-width="${f1(4.6 / k)}"/><path d="${RUNES[rune]}" ${d} stroke="${c}" stroke-width="${f1(2.6 / k)}"/>` +
          `<path d="${RUNES[rune]}" ${d} stroke="#fff" stroke-width="${f1(.8 / k)}" opacity=".45" transform="translate(${f1(x - .6)} ${f1(y - .6)}) scale(${f1(k)})"/>`; };
      const G = L.G;
      o += column(G[2].l + stem / 2 + 1, 'otal', '#a58fe6') + column(G[3].l + stem / 2 + 1, 'skil', '#6fd3a5') + column((G[4].l + G[4].r) / 2, 'tako', '#9ec4d8') + column((G[6].l + G[6].r) / 2, 'alst', '#e0876a');
      // a finial: a lozenge with a ring and a small scroll, pointing outward
      const fin = (x, y, dir) => `<circle cx="${f1(x + dir * 14)}" cy="${f1(y)}" r="4" fill="none" stroke="#cfb07a" stroke-width="1.6"/>` + loz(x, y, 7, '#cfb07a') + loz(x, y, 3, '#9ec4d8') +
        loz(x + dir * 24, y, 3.4, '#cfb07a') + `<path d="M${f1(x + dir * 8)} ${f1(y - 3)}C${f1(x + dir * 12)} ${f1(y - 12)} ${f1(x + dir * 20)} ${f1(y - 10)} ${f1(x + dir * 18)} ${f1(y - 5)}" fill="none" stroke="#cfb07a" stroke-width="1.4"/>`;
      // a knot: three interlaced rings on a lozenge
      const knot = (x, y) => loz(x, y, 12, '#1d2125') + [0, 1, 2].map(i => { const a = -Math.PI / 2 + i * 2 * Math.PI / 3; return `<circle cx="${f1(x + Math.cos(a) * 4.5)}" cy="${f1(y + Math.sin(a) * 4.5)}" r="5.2" fill="none" stroke="#cfb07a" stroke-width="1.6"/>`; }).join('') + `<circle cx="${x}" cy="${y}" r="1.8" fill="#9ec4d8"/>`;
      const rule = (y, mid) => `<path d="M0 ${y}H${f1(w)}M0 ${y + 5}H${f1(w)}" stroke="#9c7a45" stroke-width="1.4"/>` + `<path d="M14 ${y + 2.5}H${f1(w - 14)}" stroke="#cfb07a" stroke-width=".8" stroke-dasharray="1 5" opacity=".8"/>` +
        fin(0, y + 2.5, -1) + fin(w, y + 2.5, 1) + mid(w / 2, y + 2.5);
      o += rule(top, (x, y) => loz(x, y, 7, '#9ec4d8')) + rule(bot, knot);
      const rw = 8 * (8 + 6) * (16 / 14);
      o += runeRow(w / 2 - rw / 2, top - 34, 'kallisto', 16, '#9ec4d8');   // CALLISTO in runes, above the top rule
      return o;
    },
  };
}
const NORDHELM = { id: 'nord', draw: () => corinthian('steel') };
TARGETS['logo-nordic'] = [() => { F = { family: 'Cinzel', weight: 700, ls: 6 }; return mark(NORDHELM, '#cfb07a', nordText()); }, 900];
TARGETS['icon-nordic'] = [() => icon(NORDHELM), 64];

// Decorations for themes/nordic.css, written out as SVG files (no text in them, so no fonts needed).
const nordSvg = (vb, w, h, body, par = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${w}" height="${h}"${par}>${body}</svg>`;
// The enamels: green, frost, gold, violet, ember (the rune inlays' colours)
const NORD_ENAMEL = { green: '#6fd3a5', frost: '#9ec4d8', gold: '#cfb07a', violet: '#a58fe6', ember: '#e0876a' };
// A bronze lozenge set into the middle of a card's top edge, enamelled, a gold line either side (80 x 16, centred on the edge)
Object.entries(NORD_ENAMEL).forEach(([n, c]) => { SVGS[`nordic/stud-${n}`] = () => nordSvg('0 0 80 16', 80, 16,
  loz(40, 8, 8, '#9c7a45') + loz(40, 8, 4.5, c) + '<path d="M0 8H28M52 8H80" stroke="#cfb07a" stroke-width="2"/>'); });
// A rune ending each heading's rule: tiwaz, ansuz, othala, sowilo
[...'taos'].forEach((r) => { SVGS[`nordic/rune-${r}`] = () => nordSvg('0 0 10 16', 10, 16, runeRow(1, 1, r, 14, '#9c7a45')); });
// A band of runes carved under Health and Tailnet: CALLISTO three times, faint gold
SVGS['nordic/runes'] = () => nordSvg('-1 -1 280 13', 280, 13, `<g opacity=".55">${runeRow(0, 0, 'kallisto'.repeat(3), 11, '#cfb07a', 7)}</g>`);
// The sky: aurora curtains across the top of the page, blurred
SVGS['nordic/aurora'] = () => nordSvg('0 0 1440 420', 1440, 420, `<defs><filter id="a" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="30"/></filter>
  <linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3fbf8f" stop-opacity="0"/><stop offset=".5" stop-color="#3fbf8f" stop-opacity=".55"/><stop offset="1" stop-color="#7a5fd0" stop-opacity="0"/></linearGradient></defs>
  <g filter="url(#a)"><path d="M0 120C200 40 380 220 600 110S1000 40 1200 150 1440 90 1440 90V330C1200 360 1000 250 800 330S400 300 200 360 0 300 0 300Z" fill="url(#g)"/>
  <path d="M300 60C500 0 700 160 900 70S1300 20 1440 40V180C1300 200 1100 140 900 210S500 180 300 200Z" fill="#7a5fd0" opacity=".28"/>
  <path d="M800 200C900 140 1100 260 1300 180L1440 160V300C1300 320 1000 300 800 320Z" fill="#4fb3c8" opacity=".2"/></g>`);
// Falling snow, a tile that repeats down the page: small and faint, so a flake in a line of text isn't read as a dot
SVGS['nordic/snow'] = () => { const R = rng(57); let o = '';
  for (let i = 0; i < 45; i++) o += `<circle cx="${(R() * 1440).toFixed(0)}" cy="${(R() * 1100).toFixed(0)}" r="${(.5 + R() * .9).toFixed(1)}" fill="#e9f1f6" opacity="${(.1 + R() * .2).toFixed(2)}"/>`;
  return nordSvg('0 0 1440 1100', 1440, 1100, o); };
// Two dark ridges at the foot of the page; the stylesheet stretches them across it
SVGS['nordic/ridge'] = () => nordSvg('0 0 1200 200', 1200, 200, '<path d="M0 200V118l70-20 55 14 95-58 70 40 60-16 90-62 75 64 75-24 85 38 80-54 80 42 70-22 95-58 70 62 60-18 65 26v134z" fill="#1a1e22"/>' +
  '<path d="M0 200v-38l120-30 95 22 110-36 105 40 120-24 100 26 125-36 115 28 105-32 110 36 95-16v60z" fill="#0e1012"/>', ' preserveAspectRatio="none"');
