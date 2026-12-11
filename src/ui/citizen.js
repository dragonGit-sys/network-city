// Tokoh warga: potret SVG prosedural dan kartu dialog bergaya visual novel.
import { DAY_SECONDS } from '../state/game.js';
import { clockLabel } from '../util/format.js';

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a, b, t) {
  const x = rgb(a);
  const y = rgb(b);
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

const MOUTH = {
  happy: '<path d="M52.5 66.5 Q60 76 67.5 66.5 Z" fill="#6b2a26"/><path d="M54 67.2 Q60 69.4 66 67.2 L65.4 68.6 Q60 70.6 54.6 68.6Z" fill="#fff"/>',
  neutral: '<path d="M54 69 Q60 72.5 66 69" fill="none" stroke="#7a3a30" stroke-width="2" stroke-linecap="round"/>',
  worried: '<path d="M54 71.5 Q60 67 66 71.5" fill="none" stroke="#7a3a30" stroke-width="2" stroke-linecap="round"/>',
  annoyed: '<path d="M54 70.5 L66 69" fill="none" stroke="#7a3a30" stroke-width="2.2" stroke-linecap="round"/>',
};
const BROWS = {
  happy: ['M46 43 Q51 39.5 56 42', 'M64 42 Q69 39.5 74 43'],
  neutral: ['M46 44 Q51 41.5 56 43', 'M64 43 Q69 41.5 74 44'],
  worried: ['M46 44 Q51 43.5 56 40.5', 'M64 40.5 Q69 43.5 74 44'],
  annoyed: ['M46 41 Q51 42.5 56 45', 'M64 45 Q69 42.5 74 41'],
};

/**
 * Potret dada-ke-atas seorang warga.
 * @param {ReturnType<import('../state/citizens.js').citizenFor>} person
 * @param {{mood?: 'happy'|'neutral'|'worried'|'annoyed', size?: number, title?: boolean}} [opts]
 */
export function avatarSvg(person, { mood = 'neutral', size = 96, title = false } = {}) {
  const L = person.look;
  const pid = `cz-${person.id.replace(/[^a-z0-9]/gi, '')}`;
  const shade = mix(L.skin, '#4a2216', 0.28);
  const hairDark = mix(L.hair, '#000000', 0.25);
  const out = [];
  out.push(`<rect width="120" height="120" fill="${L.backdrop}"/>`);
  out.push(`<circle cx="60" cy="40" r="52" fill="${mix(L.backdrop, '#ffffff', 0.18)}"/>`);
  out.push(`<circle cx="60" cy="40" r="34" fill="${mix(L.backdrop, '#ffffff', 0.26)}"/>`);

  // Rambut/kerudung bagian belakang
  if (L.hijab) {
    out.push(`<path d="M33 54 C31 30 45 20 60 20 C75 20 89 30 87 54 C88 72 85 84 80 92 L40 92 C35 84 32 72 33 54Z" fill="${L.hijab}"/>`);
  } else if (L.hairStyle === 'long') {
    out.push(`<path d="M36 50 C34 28 46 21 60 21 C76 21 86 30 84 52 L89 100 Q60 106 31 100 Z" fill="${hairDark}"/>`);
  } else if (L.hairStyle === 'bob') {
    out.push(`<path d="M35 48 C33 27 46 20 60 20 C74 20 87 27 85 48 L87 75 Q60 82 33 75 Z" fill="${hairDark}"/>`);
  }

  // Badan & baju
  const torso = 'M12 120 C14 98 33 87 60 87 C87 87 106 98 108 120 Z';
  out.push(`<path d="${torso}" fill="${L.outfit}"/>`);
  if (L.batik) {
    out.push(
      `<defs><pattern id="${pid}-b" width="11" height="11" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
        `<circle cx="5.5" cy="5.5" r="2.4" fill="none" stroke="${mix(L.outfit, '#2a1408', 0.5)}" stroke-width="1.2"/>` +
        `<circle cx="0" cy="0" r="1.2" fill="${mix(L.outfit, '#fff3d0', 0.45)}"/>` +
        `</pattern></defs><path d="${torso}" fill="url(#${pid}-b)" opacity=".85"/>`,
    );
  }
  if (L.jacket) {
    out.push(`<path d="M60 92 L60 120" stroke="${mix(L.outfit, '#000', 0.4)}" stroke-width="2"/>`);
    out.push(`<path d="M22 108 L98 108" stroke="${mix(L.outfit, '#000', 0.3)}" stroke-width="3" opacity=".5"/>`);
    out.push(`<path d="M44 88 L60 100 L76 88 L74 84 L60 92 L46 84Z" fill="${mix(L.outfit, '#000', 0.3)}"/>`);
  }
  if (L.collar) {
    out.push(`<path d="M46 86 L60 100 L53 105 L43 90Z" fill="#ffffff"/><path d="M74 86 L60 100 L67 105 L77 90Z" fill="#ffffff"/>`);
  }
  if (L.apron) {
    out.push(`<path d="M42 98 L78 98 L82 120 L38 120Z" fill="#f3eee2"/><path d="M46 98 L52 88 M74 98 L68 88" stroke="#f3eee2" stroke-width="3"/>`);
  }

  // Leher
  out.push(`<path d="M51 64 L51 86 Q60 93 69 86 L69 64 Z" fill="${shade}"/>`);
  if (L.hijab) {
    out.push(`<path d="M31 66 Q28 98 46 106 L60 113 L74 106 Q92 98 89 66 Q84 92 60 94 Q36 92 31 66Z" fill="${L.hijab}"/>`);
    out.push(`<path d="M60 94 L60 113" stroke="${mix(L.hijab, '#000', 0.18)}" stroke-width="1.2" opacity=".6"/>`);
  } else {
    out.push(`<ellipse cx="39" cy="54" rx="4" ry="6" fill="${shade}"/><ellipse cx="81" cy="54" rx="4" ry="6" fill="${shade}"/>`);
  }

  // Wajah
  out.push(`<ellipse cx="60" cy="52" rx="${L.hijab ? 19.5 : 21}" ry="${L.hijab ? 23.5 : 25}" fill="${L.skin}"/>`);
  out.push(`<circle cx="46.5" cy="61" r="4" fill="#ff7f6e" opacity=".22"/><circle cx="73.5" cy="61" r="4" fill="#ff7f6e" opacity=".22"/>`);

  // Rambut depan / tutup kepala
  if (L.hijab) {
    out.push(`<path d="M39 52 C38 32 48 26 60 26 C72 26 82 32 81 52 C78 38 70 33 60 33 C50 33 42 38 39 52Z" fill="${mix(L.hijab, '#000', 0.16)}"/>`);
  } else {
    const front = {
      short: 'M38 50 C36 29 48 23 60 23 C73 23 85 30 82 50 C80 40 74 35 66 36 C60 37 52 36 46 38 C42 40 39 44 38 50Z',
      side: 'M38 52 C35 29 50 21 62 22 C76 23 86 33 82 52 C80 42 76 36 70 34 C62 41 48 40 40 45 Z',
      spiky: 'M38 49 L39 32 L46 35 L49 23 L56 31 L62 20 L67 30 L74 24 L76 34 L82 32 L82 49 C78 40 70 37 60 37 C50 37 42 41 38 49Z',
      thin: 'M38 54 C36 44 39 38 43 36 L45 50Z M82 54 C84 44 81 38 77 36 L75 50Z',
      long: 'M38 55 C36 29 48 22 60 22 C74 22 86 30 82 57 C80 42 72 33 58 35 C50 36 42 43 38 55Z',
      bun: 'M38 52 C37 30 48 24 60 24 C72 24 83 30 82 52 C79 40 72 34 60 34 C48 34 41 40 38 52Z',
      bob: 'M39 49 C40 31 50 26 60 26 C70 26 80 31 81 49 C74 40 64 37 52 39 C46 40 42 44 39 49Z',
    }[L.hairStyle] ?? '';
    if (L.hairStyle === 'bun') out.push(`<circle cx="60" cy="20" r="9" fill="${L.hair}"/>`);
    out.push(`<path d="${front}" fill="${L.hair}"/>`);
    if (L.hairStyle === 'thin') out.push(`<path d="M44 34 Q60 28 76 34" stroke="${L.hair}" stroke-width="2" fill="none" opacity=".6"/>`);
  }
  if (L.peci) {
    out.push(`<path d="M38.5 39 L40 23.5 Q60 17 80 23.5 L81.5 39 Q60 34 38.5 39Z" fill="#17181f"/>`);
    out.push(`<path d="M40.5 27 Q60 21.5 79.5 27" stroke="#3a3b48" stroke-width="1.3" fill="none"/>`);
  }

  // Alis, mata, hidung, mulut
  const [bl, br] = BROWS[mood] ?? BROWS.neutral;
  const browColor = L.hijab ? '#2a1d16' : hairDark;
  out.push(`<path d="${bl}" stroke="${browColor}" stroke-width="2.3" fill="none" stroke-linecap="round"/><path d="${br}" stroke="${browColor}" stroke-width="2.3" fill="none" stroke-linecap="round"/>`);
  if (mood === 'happy') {
    out.push('<path d="M48.5 52.5 Q52 48.5 55.5 52.5" stroke="#1d1410" stroke-width="2.3" fill="none" stroke-linecap="round"/>');
    out.push('<path d="M64.5 52.5 Q68 48.5 71.5 52.5" stroke="#1d1410" stroke-width="2.3" fill="none" stroke-linecap="round"/>');
  } else {
    const blink = '<animate attributeName="ry" values="3.1;3.1;0.3;3.1" keyTimes="0;0.93;0.965;1" dur="4.6s" repeatCount="indefinite"/>';
    out.push(`<ellipse cx="52" cy="51.5" rx="2.7" ry="3.1" fill="#1d1410">${blink}</ellipse>`);
    out.push(`<ellipse cx="68" cy="51.5" rx="2.7" ry="3.1" fill="#1d1410">${blink}</ellipse>`);
    out.push('<circle cx="53" cy="50.4" r=".9" fill="#fff"/><circle cx="69" cy="50.4" r=".9" fill="#fff"/>');
  }
  if (L.elder) {
    out.push(`<path d="M44.5 55.5 Q46.5 57.5 48.5 56.5 M75.5 55.5 Q73.5 57.5 71.5 56.5" stroke="${shade}" stroke-width="1.1" fill="none"/>`);
  }
  if (L.glasses) {
    out.push('<g fill="#ffffff" fill-opacity=".12" stroke="#1d1d24" stroke-width="1.8"><rect x="45" y="46" width="14" height="11" rx="4"/><rect x="61" y="46" width="14" height="11" rx="4"/></g><path d="M59 50.5 L61 50.5 M45 49.5 L40 48 M75 49.5 L80 48" stroke="#1d1d24" stroke-width="1.6"/>');
  }
  out.push(`<path d="M60 54 Q57.6 60.5 61 61.6" stroke="${shade}" stroke-width="1.7" fill="none" stroke-linecap="round"/>`);
  if (L.mustache) {
    out.push(`<path d="M52 65.6 Q56 62.6 60 64.6 Q64 62.6 68 65.6 Q64 67.6 60 66.6 Q56 67.6 52 65.6Z" fill="${L.hair}"/>`);
  }
  out.push(MOUTH[mood] ?? MOUTH.neutral);

  const label = title ? `<title>${person.display}</title>` : '';
  return `<svg class="cz-svg" viewBox="0 0 120 120" width="${size}" height="${size}" role="img" aria-label="${title ? person.display : ''}" ${title ? '' : 'aria-hidden="true"'}>${label}${out.join('')}</svg>`;
}

/** Waktu jam permainan untuk detik `at` (game.elapsed) mendatang, mis. "14:30" atau "besok 09:10". */
export function clockAt(game, at) {
  const target = game.dayTime + Math.max(0, at - game.elapsed);
  const dayOffset = Math.floor(target / DAY_SECONDS);
  const minutes = 6.5 * 60 + ((target % DAY_SECONDS) / DAY_SECONDS) * 900;
  return `${dayOffset >= 1 ? 'besok ' : ''}${clockLabel(minutes)}`;
}

/**
 * Kartu dialog warga. Satu dialog tampil sekaligus; pilihan bisa membuka dialog berikutnya.
 * content = { person, mood, portrait?, kicker, title, speech, extra, stages:{labels,current}, tone,
 *             choices:[{label, detail, run, disabled, tone, escape}] }
 */
export function createCitizenDialog({ root = document.getElementById('app') } = {}) {
  const modal = document.createElement('div');
  modal.className = 'cz-modal';
  modal.hidden = true;
  modal.innerHTML = `
    <div class="cz-card" role="dialog" aria-modal="true" aria-labelledby="cz-title" tabindex="-1">
      <aside class="cz-side">
        <div class="cz-portrait" data-portrait></div>
        <div class="cz-name"><b data-name></b><span data-role></span></div>
        <ol class="cz-stages" data-stages></ol>
      </aside>
      <div class="cz-main">
        <p class="eyebrow" data-kicker></p>
        <h2 id="cz-title" data-title></h2>
        <div class="cz-bubble" data-speech></div>
        <div class="cz-extra" data-extra></div>
        <div class="cz-choices" data-choices></div>
      </div>
    </div>`;
  root.appendChild(modal);
  const card = modal.querySelector('.cz-card');
  const el = (key) => modal.querySelector(`[data-${key}]`);
  let current = null;
  let returnFocus = null;

  function choose(index) {
    const choice = current?.choices[index];
    if (!choice || choice.disabled) return;
    close();
    choice.run?.();
  }

  modal.addEventListener('click', (event) => {
    const button = event.target.closest('[data-choice]');
    if (button) choose(Number(button.dataset.choice));
  });
  modal.addEventListener('keydown', (event) => {
    if (!current) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      const index = current.choices.findIndex((c) => c.escape);
      if (index >= 0) choose(index);
      return;
    }
    if (/^[1-9]$/.test(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      choose(Number(event.key) - 1);
    }
  });

  function open(content) {
    const wasOpen = Boolean(current);
    current = content;
    card.dataset.tone = content.tone ?? '';
    // Tokoh penasihat memakai gambar potret; warga memakai SVG prosedural.
    const alt = String(content.person.display).replace(/[&<>"']/g, '');
    el('portrait').innerHTML = content.portrait
      ? `<img src="${content.portrait}" alt="${alt}" width="168" height="168">`
      : avatarSvg(content.person, { mood: content.mood ?? 'neutral', size: 168, title: true });
    el('name').textContent = content.person.display;
    el('role').textContent = content.person.role;
    const stages = content.stages;
    el('stages').hidden = !stages;
    el('stages').innerHTML = stages
      ? stages.labels
          .map((label, i) => `<li data-state="${i < stages.current ? 'done' : i === stages.current ? 'now' : 'todo'}">${label}</li>`)
          .join('')
      : '';
    el('kicker').textContent = content.kicker ?? '';
    el('title').textContent = content.title ?? '';
    el('speech').innerHTML = content.speech ?? '';
    el('extra').innerHTML = content.extra ?? '';
    el('extra').hidden = !content.extra;
    el('choices').innerHTML = content.choices
      .map(
        (c, i) => `
        <button class="cz-choice" type="button" data-choice="${i}" ${c.disabled ? 'disabled' : ''} ${c.tone ? `data-tone="${c.tone}"` : ''}>
          <kbd>${i + 1}</kbd>
          <span><b>${c.label}</b>${c.detail ? `<small>${c.detail}</small>` : ''}</span>
        </button>`,
      )
      .join('');
    // Animasi masuk diulang untuk tiap dialog baru dalam satu rangkaian.
    card.classList.remove('cz-enter');
    void card.offsetWidth;
    card.classList.add('cz-enter');
    modal.hidden = false;
    if (!wasOpen) returnFocus = document.activeElement;
    requestAnimationFrame(() => (modal.querySelector('.cz-choice:not([disabled])') ?? card).focus());
  }

  function close() {
    current = null;
    modal.hidden = true;
    // Fokus dikembalikan sesudah pilihan dijalankan (pilihan bisa membuka dialog lagi).
    queueMicrotask(() => {
      if (current) return;
      const back = returnFocus;
      returnFocus = null;
      if (back?.isConnected && typeof back.focus === 'function') back.focus();
    });
  }

  return { open, close, isOpen: () => !modal.hidden };
}
