/** Ukuran peta mini: sisi kanvas (px CSS). `min` menyembunyikan kanvas, kartu merek tetap tampil. */
export const MAP_SIZES = { min: 0, small: 168, large: 300 };
export const MAP_SIZE_KEY = 'jaringan-warga:map-size';
const DEFAULT_SIZE = 'small';

/** Nilai tersimpan yang tidak dikenal jatuh ke ukuran bawaan. */
export function sanitizeMapSize(value) {
  return Object.hasOwn(MAP_SIZES, value) ? value : DEFAULT_SIZE;
}

/**
 * Hubungkan tombol ukuran peta. `root` menerima atribut data-map-size (dibaca CSS untuk
 * lebar dan tinggi pembungkus), `minimap.setSize` menggambar ulang kanvas.
 * @param {{root:HTMLElement, dock:HTMLElement, minimap:{setSize:(px:number)=>void}, storage?:Storage|null}} opts
 */
export function initMapDock({ root, dock, minimap, storage = null }) {
  const buttons = [...dock.querySelectorAll('[data-map-size]')];

  function apply(size, { save = true } = {}) {
    const next = sanitizeMapSize(size);
    root.dataset.mapSize = next;
    if (MAP_SIZES[next] > 0) minimap.setSize(MAP_SIZES[next]);
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.mapSize === next));
    if (save) {
      try {
        storage?.setItem(MAP_SIZE_KEY, next);
      } catch {
        // penyimpanan penuh atau diblokir: ukuran tetap berlaku untuk sesi ini
      }
    }
    return next;
  }

  for (const button of buttons) button.addEventListener('click', () => apply(button.dataset.mapSize));
  let saved = null;
  try {
    saved = storage?.getItem(MAP_SIZE_KEY) ?? null;
  } catch {
    saved = null;
  }
  apply(saved, { save: false });
  return { apply, size: () => root.dataset.mapSize };
}
