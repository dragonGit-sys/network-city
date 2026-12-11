/**
 * Balon status di atas rumah: sprite berbentuk pin dengan ikon (WiFi, silang,
 * centang, wajah tokoh). Ukurannya tetap di layar berapa pun zoom kamera, selalu
 * tampil di depan gedung, dan bisa diklik. Apa yang tampil ditentukan
 * state/bubbles.js; modul ini hanya menggambar.
 */
import * as THREE from 'three';
import { BUBBLE, CUSTOMER_NEAR } from '../state/bubbles.js';
import { portraitUrl } from '../ui/advisor-lines.js';

const COLORS = {
  [BUBBLE.WAIT]: '#f2a63f',
  [BUBBLE.READY]: '#2fd4c4',
  [BUBBLE.OFFLINE]: '#f2675f',
  [BUBBLE.CUSTOMER]: '#5fd393',
  [BUBBLE.DECLINE]: '#6c7c7a',
  [BUBBLE.UPSET]: '#e8832f',
  [BUBBLE.ANGRY]: '#d83a31',
};
const RING = { antok: '#ff9a3c', rina: '#2fd4c4' };

/** Tinggi pin di layar (piksel CSS). */
const PIN_PX = 50;
const CUSTOMER_PX = 26;
const W = 192;
const H = 240;
const ASPECT = W / H;
/** Letak ujung pin di tekstur (dari bawah), supaya ujungnya tepat di atap rumah. */
const TIP_V = (H - 228) / H;

function canvas() {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  return c;
}

/** Pin: lingkaran dengan ujung runcing ke bawah. */
function pinPath(ctx) {
  const cx = 96;
  const cy = 92;
  const r = 68;
  const a1 = (150 * Math.PI) / 180;
  const a2 = (30 * Math.PI) / 180;
  ctx.beginPath();
  ctx.moveTo(96, 228);
  ctx.lineTo(cx + r * Math.cos(a1), cy + r * Math.sin(a1));
  ctx.arc(cx, cy, r, a1, a2, false);
  ctx.closePath();
}

function drawPin(ctx, fill) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 5;
  pinPath(ctx);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
  pinPath(ctx);
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#ffffff';
  ctx.lineJoin = 'round';
  ctx.stroke();
}

function drawWifi(ctx, color = '#ffffff') {
  const cx = 96;
  const cy = 112;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineWidth = 11;
  for (const r of [26, 46, 66]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 1.25 * Math.PI, 1.75 * Math.PI);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, 8, 0, Math.PI * 2);
  ctx.fill();
}

function drawCross(ctx) {
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(52, 48);
  ctx.lineTo(140, 136);
  ctx.strokeStyle = '#7a1d17';
  ctx.lineWidth = 22;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(52, 48);
  ctx.lineTo(140, 136);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 12;
  ctx.stroke();
}

/** Garis miring abu gelap di atas WiFi: "belum mau". */
function drawDash(ctx) {
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(54, 140);
  ctx.lineTo(138, 52);
  ctx.strokeStyle = '#2b3635';
  ctx.lineWidth = 20;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(54, 140);
  ctx.lineTo(138, 52);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 10;
  ctx.stroke();
}

/** Wajah pelanggan: kesal = mulut datar dan alis miring ringan; marah = alis tajam, mulut melengkung turun. */
function drawFace(ctx, angry) {
  const cx = 96;
  const cy = 92;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, cy, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#2b1a18';
  for (const dx of [-17, 17]) {
    ctx.beginPath();
    ctx.arc(cx + dx, cy - 4, 6.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#2b1a18';
  ctx.lineWidth = 8;
  // alis: marah = miring tajam ke tengah, kesal = hampir lurus
  const tilt = angry ? 14 : 5;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + side * 28, cy - 22 - tilt);
    ctx.lineTo(cx + side * 8, cy - 22 + (angry ? 2 : 0));
    ctx.stroke();
  }
  ctx.beginPath();
  if (angry) {
    ctx.arc(cx, cy + 30, 16, 1.2 * Math.PI, 1.8 * Math.PI);
  } else {
    ctx.moveTo(cx - 14, cy + 20);
    ctx.lineTo(cx + 14, cy + 20);
  }
  ctx.stroke();
}

function drawCheck(ctx) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(60, 98);
  ctx.lineTo(86, 124);
  ctx.lineTo(134, 66);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 18;
  ctx.stroke();
}

function makeTexture(draw) {
  const c = canvas();
  const ctx = c.getContext('2d');
  draw(ctx);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, ctx, c };
}

function drawFor(kind) {
  return (ctx) => {
    drawPin(ctx, COLORS[kind]);
    if (kind === BUBBLE.CUSTOMER) drawCheck(ctx);
    else if (kind === BUBBLE.UPSET || kind === BUBBLE.ANGRY) drawFace(ctx, kind === BUBBLE.ANGRY);
    else {
      drawWifi(ctx, kind === BUBBLE.DECLINE ? '#d3dcda' : '#ffffff');
      if (kind === BUBBLE.OFFLINE) drawCross(ctx);
      if (kind === BUBBLE.DECLINE) drawDash(ctx);
    }
  };
}

/** Pin putih berisi potret tokoh; potret dimuat dari SVG dan digambar setelah siap. */
function advisorTexture(who, mood) {
  const paint = (ctx, image) => {
    ctx.clearRect(0, 0, W, H);
    drawPin(ctx, '#ffffff');
    ctx.save();
    ctx.beginPath();
    ctx.arc(96, 92, 56, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#17272b';
    ctx.fillRect(0, 0, W, H);
    if (image) ctx.drawImage(image, 96 - 56, 92 - 62, 112, 130.7);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(96, 92, 58, 0, Math.PI * 2);
    ctx.lineWidth = 8;
    ctx.strokeStyle = RING[who];
    ctx.stroke();
  };
  const made = makeTexture((ctx) => paint(ctx, null));
  const image = new Image();
  image.onload = () => {
    paint(made.ctx, image);
    made.tex.needsUpdate = true;
  };
  image.src = portraitUrl(who, mood);
  return made.tex;
}

export function createHouseBubbles(scene) {
  const group = new THREE.Group();
  group.name = 'balon-rumah';
  scene.add(group);

  const materials = new Map();
  const entries = new Map(); // key → { sprite, data, phase }
  let reduced = false;
  let clock = 0;

  function materialFor(data) {
    const id = data.kind === BUBBLE.ADVISOR ? `advisor:${data.who}:${data.mood}` : data.kind;
    let m = materials.get(id);
    if (!m) {
      const map = data.kind === BUBBLE.ADVISOR ? advisorTexture(data.who, data.mood) : makeTexture(drawFor(data.kind)).tex;
      m = new THREE.SpriteMaterial({
        map,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        sizeAttenuation: false,
      });
      materials.set(id, m);
    }
    return m;
  }

  /** Ganti seluruh daftar balon; yang tidak ada lagi dibuang, yang berubah diperbarui. */
  function set(list) {
    const keep = new Set();
    for (const data of list) {
      keep.add(data.key);
      let entry = entries.get(data.key);
      if (!entry) {
        const sprite = new THREE.Sprite(materialFor(data));
        sprite.center.set(0.5, TIP_V);
        sprite.renderOrder = 20;
        group.add(sprite);
        entry = { sprite, data, phase: (entries.size * 1.7) % (Math.PI * 2) };
        entries.set(data.key, entry);
      } else if (entry.data.kind !== data.kind || entry.data.mood !== data.mood || entry.data.who !== data.who) {
        entry.sprite.material = materialFor(data);
      }
      entry.data = data;
      entry.sprite.position.set(data.x, data.y, data.z);
      entry.sprite.userData.bubble = data;
    }
    for (const [key, entry] of entries) {
      if (keep.has(key)) continue;
      group.remove(entry.sprite);
      entries.delete(key);
    }
  }

  /**
   * Tiap frame: ukuran tetap di layar, pelanggan (centang) hanya saat kamera dekat,
   * dan gerak naik-turun kecil kecuali pemain memilih gerak dikurangi.
   * @param {number} viewHeight tinggi kanvas dalam piksel CSS
   * @param {number} dist jarak kamera ke titik fokus
   */
  function update(dt, camera, viewHeight, dist) {
    clock += dt;
    if (!entries.size) return;
    const unit = camera.isOrthographicCamera
      ? (camera.top - camera.bottom) / camera.zoom
      : 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const near = dist < CUSTOMER_NEAR;
    for (const { sprite, data, phase } of entries.values()) {
      const customer = data.kind === BUBBLE.CUSTOMER;
      sprite.visible = !customer || near;
      if (!sprite.visible) continue;
      const h = ((customer ? CUSTOMER_PX : PIN_PX) / Math.max(1, viewHeight)) * unit;
      sprite.scale.set(h * ASPECT, h, 1);
      const bob = reduced || customer ? 0 : Math.sin(clock * 2.4 + phase) * 0.7;
      sprite.position.y = data.y + bob;
    }
  }

  /** Balon di bawah kursor (yang terlihat), atau null. `raycaster` sudah diarahkan ke kursor. */
  function pick(raycaster) {
    const visible = [];
    for (const { sprite } of entries.values()) if (sprite.visible) visible.push(sprite);
    if (!visible.length) return null;
    const hit = raycaster.intersectObjects(visible, false)[0];
    return hit?.object.userData.bubble ?? null;
  }

  return {
    group,
    set,
    update,
    pick,
    setReducedMotion: (value) => {
      reduced = Boolean(value);
    },
    count: () => entries.size,
  };
}
