import * as THREE from 'three';

/**
 * Layar monitor di dalam ruangan: kanvas 2D yang dipakai sebagai tekstur. Isinya digambar
 * ulang saat datanya berubah (bukan tiap frame), supaya murah.
 */
export function makeScreen(width = 640, height = 360) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { canvas, ctx, texture, width, height, last: '' };
}

const TONES = {
  ok: '#5fd393',
  warn: '#f2a63f',
  bad: '#f2675f',
  accent: '#2fd4c4',
  dim: '#8aa09c',
  text: '#e8f1ef',
};

/**
 * Gambar layar: judul, baris teks (`{text, tone}` atau string), dan baris kaki.
 * Mengembalikan false bila isinya sama dengan yang terakhir digambar (tidak perlu unggah
 * ulang tekstur ke GPU).
 */
export function paintScreen(screen, { title = '', lines = [], footer = '', tone = 'accent' } = {}) {
  const key = JSON.stringify([title, lines, footer, tone]);
  if (key === screen.last) return false;
  screen.last = key;

  const { ctx, width, height } = screen;
  const scale = height / 360;
  ctx.fillStyle = '#071012';
  ctx.fillRect(0, 0, width, height);
  // Bilah judul.
  ctx.fillStyle = '#0d1b1d';
  ctx.fillRect(0, 0, width, 46 * scale);
  ctx.fillStyle = TONES[tone] ?? TONES.accent;
  ctx.fillRect(0, 46 * scale - 3 * scale, width, 3 * scale);
  ctx.font = `600 ${22 * scale}px ui-monospace, Menlo, Consolas, monospace`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = TONES.text;
  ctx.fillText(title, 16 * scale, 23 * scale);

  // Isi: dipangkas supaya tidak keluar layar.
  const lineH = 26 * scale;
  const top = 62 * scale;
  const maxLines = Math.max(1, Math.floor((height - top - (footer ? 34 * scale : 8 * scale)) / lineH));
  ctx.font = `${19 * scale}px ui-monospace, Menlo, Consolas, monospace`;
  ctx.textBaseline = 'top';
  lines.slice(0, maxLines).forEach((line, i) => {
    const item = typeof line === 'string' ? { text: line } : line;
    ctx.fillStyle = TONES[item.tone] ?? TONES.text;
    let text = String(item.text ?? '');
    const limit = Math.floor((width - 32 * scale) / (10.6 * scale));
    if (text.length > limit) text = `${text.slice(0, Math.max(1, limit - 1))}…`;
    ctx.fillText(text, 16 * scale, top + i * lineH);
  });
  if (footer) {
    ctx.fillStyle = TONES.dim;
    ctx.font = `${16 * scale}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(footer, 16 * scale, height - 12 * scale);
  }
  screen.texture.needsUpdate = true;
  return true;
}

/** Label teks kecil sebagai sprite (di atas stasiun). */
export function labelSprite(text, { width = 2.2, color = '#e8f1ef', bg = 'rgba(8,16,18,0.82)', accent = '#2fd4c4' } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 112;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  const r = 28;
  ctx.beginPath();
  ctx.moveTo(r, 4);
  ctx.arcTo(508, 4, 508, 108, r);
  ctx.arcTo(508, 108, 4, 108, r);
  ctx.arcTo(4, 108, 4, 4, r);
  ctx.arcTo(4, 4, 508, 4, r);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = '600 44px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 58, 470);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }),
  );
  sprite.scale.set(width, width * (112 / 512), 1);
  sprite.renderOrder = 5;
  return sprite;
}
