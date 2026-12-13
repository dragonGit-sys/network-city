/**
 * Ikon SVG garis 24px. Satu keluarga bentuk: stroke 1.75, ujung bulat,
 * warna ikut currentColor. Ikon fungsional tidak lagi memakai glyph unicode.
 */

const PATHS = {
  inspect: '<circle cx="12" cy="12" r="7"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/>',
  odc: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 8h7M8.5 12h7M8.5 16h7"/>',
  odp: '<path d="M12 21V9"/><rect x="7.5" y="3.5" width="9" height="6" rx="1.5"/><path d="M9.5 19h5"/>',
  pole: '<path d="M12 21V4"/><path d="M7 8h10M8.5 12h7"/>',
  tower: '<path d="M8.5 21 12 3l3.5 18"/><path d="M9.6 15h4.8M10.7 9h2.6M7 21h10"/>',
  shop: '<path d="M4 9.5 5.5 4h13L20 9.5"/><path d="M4 9.5h16V20H4Z"/><path d="M9.5 13.5h5"/>',
  fiber: '<path d="M4 17c3 0 4-10 8-10s5 5 8 5"/><circle cx="4" cy="17" r="1.6"/><circle cx="20" cy="12" r="1.6"/>',
  drop: '<path d="M12 4v11"/><path d="M8 11.5 12 16l4-4.5"/><path d="M5 20h14"/>',
  terminal: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="m7.5 10 2.5 2-2.5 2"/><path d="M13 14h4"/>',
  pause: '<rect x="7.5" y="5" width="3.5" height="14" rx="1"/><rect x="13" y="5" width="3.5" height="14" rx="1"/>',
  play: '<path d="M8 5.5 19 12 8 18.5Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M18.7 5.3l-1.8 1.8M7.1 16.9l-1.8 1.8"/>',
  rain: '<path d="M7 15a4 4 0 0 1 .4-8 5.5 5.5 0 0 1 10.4 1.6A3.5 3.5 0 0 1 17 15"/><path d="M9 18.5 8 21M13 18.5 12 21M17 18.5 16 21"/>',
  auto: '<path d="M4.5 12a7.5 7.5 0 0 1 12.8-5.3"/><path d="M19.5 12a7.5 7.5 0 0 1-12.8 5.3"/><path d="M17.5 3.5v3.5H14M6.5 20.5V17H10"/>',
  blueprint: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M3.5 12h17M12 3.5v17"/>',
  dashboard: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
  customer: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c0-3.3 3.1-6 7-6s7 2.7 7 6"/>',
  team: '<circle cx="9" cy="9" r="3"/><path d="M3.5 19c0-2.8 2.5-5 5.5-5s5.5 2.2 5.5 5"/><path d="M15.5 6.4a3 3 0 0 1 0 5.2M17 14.3c2.1.5 3.5 2.3 3.5 4.7"/>',
  wallet: '<rect x="3" y="6.5" width="18" height="12" rx="2"/><path d="M3 10.5h18"/><circle cx="16.5" cy="14.5" r="1.2"/>',
  revenue: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6.5 12H7M17 12h.5"/>',
  monitor: '<rect x="3.5" y="4" width="17" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><path d="M6.5 11l2.5-3 2.5 3.5 2-2.5 2 2"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  warning: '<path d="M12 4 2.8 20h18.4Z"/><path d="M12 10v4.5M12 17.2v.3"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 6.5"/>',
  chevron: '<path d="m9.5 6 6 6-6 6"/>',
  swap: '<path d="M4 9h13M14 5.5 17.5 9 14 12.5"/><path d="M20 15H7M10 11.5 6.5 15 10 18.5"/>',
  marketing: '<path d="M4 10v4h3l7 4V6l-7 4H4z"/><path d="M17 9.5a3.5 3.5 0 0 1 0 5"/><path d="M18.5 20.5 7 17.5"/>',
  'chevron-down': '<path d="m6 9.5 6 6 6-6"/>',
  speed: '<path d="M5 18a8 8 0 1 1 14 0"/><path d="m12 13 3.5-3.5"/><circle cx="12" cy="13" r="1.4"/>',
  sound: '<path d="M4.5 9.5h3L12 5.5v13L7.5 14.5h-3Z"/><path d="M15.5 9a4 4 0 0 1 0 6"/>',
  camera: '<path d="M4 8.5h3l1.5-2h7l1.5 2h3v10H4Z"/><circle cx="12" cy="13" r="3.2"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.8 9.5a2.3 2.3 0 1 1 3.4 2.1c-.8.5-1.2 1-1.2 1.9"/><path d="M12 16.6v.3"/>',
};

/** Markup SVG untuk satu ikon. Nama tak dikenal -> string kosong. */
export function icon(name, { size = 16, cls = '', stroke = 1.75 } = {}) {
  const path = PATHS[name];
  if (!path) return '';
  const classAttr = cls ? ` class="${cls}"` : '';
  return `<svg${classAttr} viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${path}</svg>`;
}

/** Bintang penilaian: satu-satunya ikon isi (fill) di UI, ukuran ikut font-size. */
export function starIcon(lit) {
  return `<svg viewBox="0 0 24 24" fill="${lit ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${lit ? 0 : 1.5}" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3.4l2.6 5.6 6.1.8-4.5 4.3 1.1 6.1L12 17.4l-5.3 2.8 1.1-6.1-4.5-4.3 6.1-.8z"/></svg>`;
}

/** Isi setiap elemen [data-icon] di dalam root dengan SVG-nya. */
export function hydrateIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    const markup = icon(el.dataset.icon, {
      size: Number(el.dataset.iconSize) || 16,
    });
    if (markup) el.innerHTML = markup;
  }
}
