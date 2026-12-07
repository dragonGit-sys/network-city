const numberFormat = new Intl.NumberFormat('id-ID');

export const rupiah = (value) => `Rp ${numberFormat.format(Math.round(value))}`;

/** Nominal ringkas untuk topbar: Rp 4,3 jt */
export function rupiahShort(value) {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `Rp ${(value / 1_000_000_000).toFixed(1).replace('.', ',')} M`;
  if (abs >= 1_000_000) return `Rp ${(value / 1_000_000).toFixed(1).replace('.', ',')} jt`;
  if (abs >= 10_000) return `Rp ${Math.round(value / 1000)} rb`;
  return rupiah(value);
}

/** 495 → "08:15" */
export function clockLabel(minutes) {
  const total = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  const h = String(Math.floor(total / 60)).padStart(2, '0');
  const m = String(total % 60).padStart(2, '0');
  return `${h}:${m}`;
}

/** 95 → "1:35" */
export function countdown(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const decibel = (value) => `${value.toFixed(1)} dBm`;

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const lerp = (a, b, t) => a + (b - a) * t;
