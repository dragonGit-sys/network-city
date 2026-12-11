// Membuat 8 potret penasihat (SVG) di public/img/advisor/: Pak Antok dan Bu Rina,
// masing-masing empat ekspresi. Jalankan: node scripts/make-advisors.mjs
// Semua file dibuat dari satu kerangka (badan, kepala, aksesori) supaya konsisten;
// hanya alis, mata, dan mulut yang berganti per ekspresi.
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('public/img/advisor');
fs.mkdirSync(OUT, { recursive: true });

const INK = '#2a1a14';

// ---------------------------------------------------------------- bagian wajah

/** Mata terbuka: sklera, iris, kilau. `look` menggeser iris ke bawah (sedih). */
function openEyes({ look = 0, lid = false, scale = 1 } = {}) {
  const eye = (cx) => `
    <ellipse cx="${cx}" cy="108" rx="${9 * scale}" ry="${10 * scale}" fill="#fff"/>
    <circle cx="${cx}" cy="${109 + look}" r="${5.6 * scale}" fill="#3a2418"/>
    <circle cx="${cx}" cy="${109 + look}" r="${2.6 * scale}" fill="#120a06"/>
    <circle cx="${cx - 2}" cy="${106 + look}" r="1.9" fill="#fff"/>
    ${lid ? `<path d="M${cx - 10} 102 Q${cx} 97 ${cx + 10} 102" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/>` : ''}`;
  return eye(102) + eye(138);
}

/** Mata tertutup tersenyum (^ ^). */
function happyEyes() {
  const arc = (cx) => `<path d="M${cx - 9} 111 Q${cx} 99 ${cx + 9} 111" stroke="${INK}" stroke-width="3.8" fill="none" stroke-linecap="round"/>`;
  return arc(102) + arc(138);
}

const brow = (d, w = 4, color = INK) =>
  `<path d="${d}" stroke="${color}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;

const sparkle = (x, y, s = 1) =>
  `<path d="M${x} ${y - 10 * s} L${x + 2.6 * s} ${y - 2.6 * s} L${x + 10 * s} ${y} L${x + 2.6 * s} ${y + 2.6 * s} L${x} ${y + 10 * s} L${x - 2.6 * s} ${y + 2.6 * s} L${x - 10 * s} ${y} L${x - 2.6 * s} ${y - 2.6 * s} Z" fill="#ffe08a" stroke="#f2b31f" stroke-width="1"/>`;

const GRIN = `
  <path d="M100 140 Q120 170 140 140 Q120 147 100 140 Z" fill="#8a2a38" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
  <path d="M104 142 Q120 148 136 142 L134 148 Q120 153 106 148 Z" fill="#fff"/>
  <path d="M108 156 Q120 163 132 156 Q120 152 108 156 Z" fill="#d9626f"/>`;

const SMILE = `<path d="M103 143 Q120 158 137 143" stroke="${INK}" stroke-width="3.6" fill="none" stroke-linecap="round"/>`;

// Ekspresi per tokoh. Koordinat kepala: pusat (120,112), mata y≈108, mulut y≈145.
const FACES = {
  antok: {
    senang: () => `${brow('M88 92 Q100 85 113 91')}${brow('M127 91 Q140 85 152 92')}${openEyes()}${SMILE}
      <circle cx="90" cy="132" r="8" fill="#e8734a" opacity=".22"/><circle cx="150" cy="132" r="8" fill="#e8734a" opacity=".22"/>`,
    bangga: () => `${brow('M87 88 Q100 80 113 87', 4.4)}${brow('M127 87 Q140 80 153 88', 4.4)}${happyEyes()}${GRIN}
      <circle cx="90" cy="134" r="9" fill="#e8734a" opacity=".3"/><circle cx="150" cy="134" r="9" fill="#e8734a" opacity=".3"/>
      ${sparkle(184, 78, 1.1)}${sparkle(60, 64, 0.8)}${sparkle(196, 112, 0.6)}`,
    sedih: () => `${brow('M86 95 L113 84', 4.4)}${brow('M154 95 L127 84', 4.4)}${openEyes({ look: 2 })}
      <path d="M103 153 Q120 140 137 153" stroke="${INK}" stroke-width="3.8" fill="none" stroke-linecap="round"/>
      <path d="M96 124 q-6 11 0 15 q6 -4 0 -15 z" fill="#8fd0ff" stroke="#4f9fd8" stroke-width="1"/>
      <ellipse cx="102" cy="120" rx="7" ry="2.4" fill="#fff" opacity=".35"/>`,
    marah: () => `${brow('M84 84 L113 97', 5.6)}${brow('M156 84 L127 97', 5.6)}${openEyes({ scale: 0.88, lid: true })}
      <path d="M100 150 Q120 141 140 150 L138 160 Q120 153 102 160 Z" fill="#fff" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>
      <path d="M110 148 V158 M120 146 V156 M130 148 V158" stroke="${INK}" stroke-width="1.6"/>
      <circle cx="88" cy="132" r="11" fill="#e5433a" opacity=".38"/><circle cx="152" cy="132" r="11" fill="#e5433a" opacity=".38"/>
      <g stroke="#e5433a" stroke-width="3.2" fill="none" stroke-linecap="round" transform="translate(170 76)">
        <path d="M-9 -3 q7 0 7 -7 M9 -3 q-7 0 -7 -7 M-9 3 q7 0 7 7 M9 3 q-7 0 -7 7"/>
      </g>`,
  },
  rina: {
    senang: () => `${brow('M89 93 Q101 87 113 92', 3.4)}${brow('M127 92 Q139 87 151 93', 3.4)}${openEyes()}
      ${lashes()}
      <path d="M104 143 Q120 158 136 143" stroke="#b5343f" stroke-width="3.6" fill="none" stroke-linecap="round"/>
      <circle cx="90" cy="130" r="8" fill="#ee7f86" opacity=".3"/><circle cx="150" cy="130" r="8" fill="#ee7f86" opacity=".3"/>`,
    bangga: () => `${brow('M88 89 Q101 82 113 88', 3.4)}${brow('M127 88 Q139 82 152 89', 3.4)}${happyEyes()}
      <path d="M99 139 Q120 168 141 139 Q120 146 99 139 Z" fill="#b5343f" stroke="#7d1f2a" stroke-width="2" stroke-linejoin="round"/>
      <path d="M104 141 Q120 147 136 141 L134 147 Q120 152 106 147 Z" fill="#fff"/>
      <circle cx="90" cy="132" r="9" fill="#ee7f86" opacity=".4"/><circle cx="150" cy="132" r="9" fill="#ee7f86" opacity=".4"/>
      ${sparkle(188, 82, 1.1)}${sparkle(56, 70, 0.8)}${sparkle(200, 116, 0.6)}`,
    serius: () => `${brow('M89 91 L113 91', 3.8)}${brow('M127 87 Q139 80 152 88', 3.8)}${openEyes({ scale: 0.95 })}
      ${lashes()}
      <path d="M107 148 L133 148" stroke="#b5343f" stroke-width="3.6" fill="none" stroke-linecap="round"/>`,
    khawatir: () => `${brow('M88 96 L113 86', 3.8)}${brow('M152 96 L127 86', 3.8)}${openEyes({ scale: 1.05 })}
      ${lashes()}
      <path d="M105 152 Q112 145 120 151 Q128 157 135 150" stroke="#b5343f" stroke-width="3.4" fill="none" stroke-linecap="round"/>
      <path d="M165 98 q-8 14 0 19 q8 -5 0 -19 z" fill="#8fd0ff" stroke="#4f9fd8" stroke-width="1"/>
      <ellipse cx="163" cy="107" rx="2" ry="3.6" fill="#fff" opacity=".6"/>`,
  },
};

function lashes() {
  // Bulu mata hanya di sudut luar, supaya tidak terbaca sebagai garis liar di atas mata.
  return `<path d="M93 103 L89 100 M147 103 L151 100" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`;
}

// ---------------------------------------------------------------- tokoh

const defs = (skin, extra = '') => `
  <defs>
    <linearGradient id="card" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="__C1__"/><stop offset="1" stop-color="__C2__"/></linearGradient>
    <radialGradient id="skin" cx=".36" cy=".28" r=".95"><stop offset="0" stop-color="${skin[0]}"/><stop offset=".62" stop-color="${skin[1]}"/><stop offset="1" stop-color="${skin[2]}"/></radialGradient>
    <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".28"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>
    <clipPath id="frame"><rect width="240" height="280" rx="26"/></clipPath>
    ${extra}
  </defs>`;

function antokBody() {
  return `
  <!-- badan: kemeja biru, rompi oranye -->
  <path d="M26 290 Q30 214 84 196 L156 196 Q210 214 214 290 Z" fill="#26466e"/>
  <path d="M26 290 Q30 214 84 196 L100 196 L112 290 Z" fill="#ff7a1a"/>
  <path d="M214 290 Q210 214 156 196 L140 196 L128 290 Z" fill="#ff7a1a"/>
  <path d="M26 290 Q30 214 84 196 L100 196 L112 290 Z" fill="url(#shade)" opacity=".5"/>
  <path d="M40 252 L104 244 L106 256 L38 266 Z" fill="#e9eef0" opacity=".95"/>
  <path d="M200 252 L136 244 L134 256 L202 266 Z" fill="#e9eef0" opacity=".95"/>
  <path d="M34 232 L98 222 L100 230 L33 240 Z" fill="#e9eef0" opacity=".7"/>
  <path d="M206 232 L142 222 L140 230 L207 240 Z" fill="#e9eef0" opacity=".7"/>
  <path d="M96 196 L120 232 L144 196 Z" fill="#1c3558"/>
  <rect x="104" y="168" width="32" height="36" rx="8" fill="url(#skin)"/>
  <rect x="104" y="168" width="32" height="14" fill="#000" opacity=".16"/>
  <!-- tang crimping -->
  <g transform="translate(170 246) rotate(-28)">
    <rect x="-6" y="-6" width="12" height="52" rx="6" fill="#d8352b"/>
    <rect x="10" y="-6" width="12" height="52" rx="6" fill="#b52920"/>
    <path d="M-4 -6 Q8 -30 20 -6 Z" fill="#aeb7bd" stroke="#6c777e" stroke-width="2"/>
    <circle cx="8" cy="-8" r="3" fill="#6c777e"/>
  </g>`;
}

function antokHead() {
  return `
  <!-- telinga, kepala -->
  <ellipse cx="73" cy="116" rx="8" ry="12" fill="url(#skin)"/><ellipse cx="167" cy="116" rx="8" ry="12" fill="url(#skin)"/>
  <ellipse cx="120" cy="112" rx="47" ry="55" fill="url(#skin)"/>
  <path d="M74 100 Q70 86 76 80 L84 96 Z" fill="${INK}"/><path d="M166 100 Q170 86 164 80 L156 96 Z" fill="${INK}"/>
  <!-- hidung -->
  <path d="M116 112 Q111 128 118 130 Q124 131 126 128" stroke="#a8703f" stroke-width="2.6" fill="none" stroke-linecap="round"/>
  <!-- kumis -->
  <path d="M96 134 Q107 124 120 131 Q133 124 144 134 Q132 140 120 136 Q108 140 96 134 Z" fill="#241612"/>
  <!-- helm proyek -->
  <path d="M66 92 C64 46 176 46 174 92 Z" fill="#f2c230"/>
  <path d="M66 92 C64 46 176 46 174 92 Z" fill="url(#shade)" opacity=".35"/>
  <path d="M112 50 L128 50 L130 92 L110 92 Z" fill="#e2ac14"/>
  <path d="M84 62 Q120 38 156 62" stroke="#fff" stroke-width="3" fill="none" opacity=".45" stroke-linecap="round"/>
  <ellipse cx="120" cy="93" rx="62" ry="9" fill="#d9a10f"/>
  <ellipse cx="120" cy="91" rx="62" ry="8" fill="#f6d04e"/>
  <rect x="106" y="66" width="28" height="16" rx="3" fill="#fff"/>
  <path d="M112 74 L120 68 L128 74 M120 68 V79" stroke="#e8591a" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function rinaBody() {
  return `
  <!-- badan: blazer navy, rompi ISP teal, blus putih -->
  <path d="M22 290 Q26 212 82 196 L158 196 Q214 212 218 290 Z" fill="#23395d"/>
  <path d="M22 290 Q26 212 82 196 L98 196 L96 290 Z" fill="url(#shade)" opacity=".4"/>
  <path d="M92 196 L120 262 L148 196 Z" fill="#fff"/>
  <path d="M86 198 L120 290 L154 198 L140 196 L120 238 L100 196 Z" fill="#2fd4c4"/>
  <path d="M86 198 L120 290 L154 198 L140 196 L120 238 L100 196 Z" fill="url(#shade)" opacity=".25"/>
  <path d="M84 196 L100 196 L112 236 L96 252 L70 214 Z" fill="#1b2d4b"/>
  <path d="M156 196 L140 196 L128 236 L144 252 L170 214 Z" fill="#1b2d4b"/>
  <rect x="104" y="168" width="32" height="36" rx="8" fill="url(#skin)"/>
  <rect x="104" y="168" width="32" height="14" fill="#000" opacity=".14"/>
  <path d="M104 196 Q120 214 136 196 L132 190 Q120 202 108 190 Z" fill="#fff"/>
  <!-- tali dan tanda pengenal -->
  <path d="M104 196 L124 262 M136 196 L128 262" stroke="#e9eef0" stroke-width="3" opacity=".9"/>
  <rect x="112" y="246" width="26" height="32" rx="4" fill="#fff" stroke="#9aa9b3" stroke-width="1.6"/>
  <circle cx="125" cy="256" r="5" fill="#9fb3c0"/><rect x="117" y="264" width="16" height="3" rx="1.5" fill="#2fd4c4"/><rect x="117" y="270" width="10" height="3" rx="1.5" fill="#9aa9b3"/>
  <!-- logo ISP di rompi -->
  <circle cx="176" cy="238" r="10" fill="#0c6b63"/><path d="M171 238 H181 M176 233 V243" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>`;
}

function rinaBack() {
  return `
  <!-- rambut belakang dan sanggul -->
  <path d="M62 118 Q54 44 120 42 Q186 44 178 118 Q184 172 156 188 L84 188 Q56 172 62 118 Z" fill="#2a1a16"/>
  <circle cx="120" cy="42" r="21" fill="#2a1a16"/>
  <circle cx="113" cy="36" r="9" fill="#fff" opacity=".08"/>`;
}

function rinaHead() {
  return `
  <ellipse cx="120" cy="114" rx="46" ry="54" fill="url(#skin)"/>
  <path d="M116 112 Q112 126 118 128 Q123 129 125 126" stroke="#c4906a" stroke-width="2.4" fill="none" stroke-linecap="round"/>
  <!-- poni miring -->
  <path d="M70 108 Q66 62 120 58 Q176 62 172 108 Q168 80 136 72 Q112 84 88 90 Q76 98 70 108 Z" fill="#2a1a16"/>
  <path d="M90 78 Q120 62 150 76" stroke="#fff" stroke-width="3" fill="none" opacity=".16" stroke-linecap="round"/>
  <!-- anting dan headset -->
  <circle cx="75" cy="126" r="3.6" fill="#f2c230"/><circle cx="165" cy="126" r="3.6" fill="#f2c230"/>
  <circle cx="74" cy="116" r="12" fill="#1c2430"/><circle cx="74" cy="116" r="7" fill="#33405a"/>
  <path d="M66 108 Q60 90 80 76" stroke="#1c2430" stroke-width="4" fill="none" stroke-linecap="round"/>
  <path d="M70 126 Q76 150 100 158" stroke="#1c2430" stroke-width="3.4" fill="none" stroke-linecap="round"/>
  <circle cx="102" cy="158" r="4.6" fill="#1c2430"/><circle cx="100.6" cy="156.8" r="1.4" fill="#fff" opacity=".6"/>`;
}

// ---------------------------------------------------------------- rakitan

const CHAR = {
  antok: {
    name: 'Pak Antok',
    skin: ['#e6b183', '#cf9663', '#a8703f'],
    colors: ['#3a2a14', '#6b4210'],
    render: (mood) => `${antokBody()}${antokHead()}${FACES.antok[mood]()}`,
    // Wajah digambar setelah helm supaya alis tidak tertutup; helm ada di antokHead(), jadi urutan: kepala → wajah → helm.
  },
  rina: {
    name: 'Bu Rina',
    skin: ['#f6d6b6', '#e4b690', '#c4906a'],
    colors: ['#123a44', '#1f6a6a'],
    render: (mood) => `${rinaBack()}${rinaBody()}${rinaHead()}${FACES.rina[mood]()}`,
  },
};

// Pak Antok: helm harus di atas alis, jadi dipisah dari kepala.
function antokRender(mood) {
  const head = antokHead();
  const split = head.indexOf('<!-- helm proyek -->');
  return `${antokBody()}${head.slice(0, split)}${FACES.antok[mood]()}${head.slice(split)}`;
}
CHAR.antok.render = antokRender;

function svg(who, mood) {
  const c = CHAR[who];
  const body = c.render(mood);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 280" width="240" height="280" role="img" aria-label="${c.name}, ${mood}">
  <title>${c.name}, ${mood}</title>
  ${defs(c.skin).replace('__C1__', c.colors[0]).replace('__C2__', c.colors[1])}
  <g clip-path="url(#frame)">
    <rect width="240" height="280" fill="url(#card)"/>
    <circle cx="120" cy="150" r="104" fill="#fff" opacity=".07"/>
    ${body}
  </g>
</svg>
`;
}

const MOODS = { antok: ['senang', 'bangga', 'sedih', 'marah'], rina: ['senang', 'bangga', 'serius', 'khawatir'] };
for (const [who, moods] of Object.entries(MOODS)) {
  for (const mood of moods) {
    const file = path.join(OUT, `${who}-${mood}.svg`);
    fs.writeFileSync(file, svg(who, mood));
    console.log('tulis', path.relative(process.cwd(), file));
  }
}
