/**
 * Format lokasi dan waktu untuk HUD. Fungsi murni; proyeksinya kebalikan dari
 * scripts/lib/geo.mjs (x timur, z selatan, meter dari pusat BBOX).
 */

const M_LAT = 110574;

export function unproject(x, z, center) {
  const mLon = 111320 * Math.cos((center.lat * Math.PI) / 180);
  return { lat: center.lat - z / M_LAT, lon: center.lon + x / mLon };
}

export function formatLatLon(lat, lon, digits = 5) {
  const f = (v) => `${v < 0 ? '-' : ''}${Math.abs(v).toFixed(digits)}°`;
  return `${f(lat)}, ${f(lon)}`;
}

/** Label fase hari untuk dock: PAGI 05–11, SIANG 11–15, SORE 15–18:30, MALAM sisanya. */
export function phaseLabel(hour) {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 5 && h < 11) return 'Pagi';
  if (h >= 11 && h < 15) return 'Siang';
  if (h >= 15 && h < 18.5) return 'Sore';
  return 'Malam';
}

/** Jam desimal → "18:30". */
export function hourLabel(hour) {
  const total = Math.round((((hour % 24) + 24) % 24) * 60) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
