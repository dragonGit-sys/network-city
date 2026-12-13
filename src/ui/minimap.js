import { makeMapTransform } from './minimap-math.js';

const SIZE = 168;
const ROAD_STYLE = [
  [2.2, '#f2d27a'], [2.2, '#f2d27a'], [1.8, '#f2d27a'], [1.5, '#e9e4d6'], [1.3, '#e9e4d6'],
  [0.9, '#a9b2ad'], [0.8, '#a9b2ad'], [0.7, '#a9b2ad'], [0.6, '#8d9692'], [0.4, '#6f7a76'], [0.4, '#6f7a76'],
];
const AREA_FILL = {
  park: '#3f6b33', wood: '#365f2b', grass: '#46733a', pitch: '#4f7d3d', water: '#2f6f86',
  residential: null, commercial: null, parking: null,
};

/**
 * Minimap utara-di-atas: lapisan statis (taman, air, jalan) digambar sekali ke
 * kanvas offscreen; titik ODP, alarm dan bingkai kamera digambar ulang ~5 Hz.
 */
export function createMinimap(canvas, { roads, areas = [], bounds, onNavigate, radius = null }) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const ctx = canvas.getContext('2d');
  const view = [Math.max(bounds[0], -1500), Math.max(bounds[1], -1300), Math.min(bounds[2], 1500), Math.min(bounds[3], 1300)];
  const base = document.createElement('canvas');
  const sorted = roads.slice().sort((r1, r2) => r2.k - r1.k);
  let size = SIZE;
  let tf = makeMapTransform(view, size, 6);

  /** Lapisan statis (taman, air, jalan) untuk ukuran sekarang. Garis jalan ikut membesar di peta besar. */
  function renderBase() {
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    base.width = canvas.width;
    base.height = canvas.height;
    tf = makeMapTransform(view, size, 6);
    const lineScale = Math.max(1, size / SIZE);
    const b = base.getContext('2d');
    b.setTransform(dpr, 0, 0, dpr, 0, 0);
    b.fillStyle = '#16221f';
    b.fillRect(0, 0, size, size);
    for (const area of areas) {
      const fill = AREA_FILL[area.kind];
      if (!fill) continue;
      b.fillStyle = fill;
      b.beginPath();
      area.ring.forEach(([x, z], i) => {
        const [u, v] = tf.toMap(x, z);
        if (i) b.lineTo(u, v);
        else b.moveTo(u, v);
      });
      b.closePath();
      b.fill();
    }
    b.lineCap = 'round';
    b.lineJoin = 'round';
    for (const road of sorted) {
      const [width, color] = ROAD_STYLE[road.k] ?? ROAD_STYLE[6];
      b.strokeStyle = color;
      b.lineWidth = width * lineScale;
      b.beginPath();
      for (let i = 0; i + 1 < road.p.length; i += 2) {
        const [u, v] = tf.toMap(road.p[i], road.p[i + 1]);
        if (i) b.lineTo(u, v);
        else b.moveTo(u, v);
      }
      b.stroke();
    }
    if (radius) {
      // Awan menutup area di luar batas pandang, sama seperti di dunia 3D.
      const [cu, cv] = tf.toMap(0, 0);
      const cr = radius * tf.scale;
      b.beginPath();
      b.rect(0, 0, size, size);
      b.arc(cu, cv, cr, 0, Math.PI * 2, true);
      b.fillStyle = 'rgba(16, 26, 29, 0.94)';
      b.fill();
      b.beginPath();
      b.arc(cu, cv, cr, 0, Math.PI * 2);
      b.strokeStyle = 'rgba(198, 218, 214, 0.42)';
      b.lineWidth = 1;
      b.stroke();
    }
  }
  renderBase();

  let state = { frame: null, odps: [], alarms: new Set(), deadOdcs: [], active: null, pop: null };

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(base, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const blink = Math.floor(performance.now() / 420) % 2 === 0;

    for (const odp of state.odps) {
      const [u, v] = tf.toMap(odp.x, odp.z);
      const alarm = state.alarms.has(odp.id);
      if (alarm && !blink && odp.id !== state.active) continue;
      ctx.fillStyle = alarm ? '#f2675f' : odp.fed ? '#2fd4c4' : 'rgba(234, 243, 241, 0.55)';
      const r = alarm ? 3.2 : 1.8;
      ctx.beginPath();
      ctx.arc(u, v, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // ODC yang uplink-nya putus: cincin merah, tidak berdenyut.
    for (const odc of state.deadOdcs ?? []) {
      const [u, v] = tf.toMap(odc.x, odc.z);
      ctx.strokeStyle = '#f2675f';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(u, v, 4.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(u - 3, v - 3);
      ctx.lineTo(u + 3, v + 3);
      ctx.moveTo(u + 3, v - 3);
      ctx.lineTo(u - 3, v + 3);
      ctx.stroke();
    }
    if (state.active) {
      const odp = state.odps.find((o) => o.id === state.active);
      const odc = odp ? null : (state.deadOdcs ?? []).find((o) => o.id === state.active);
      const spot = odp ?? odc;
      if (spot) {
        const [u, v] = tf.toMap(spot.x, spot.z);
        ctx.strokeStyle = '#f2a63f';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(u, v, 6, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (state.pop) {
      const [u, v] = tf.toMap(state.pop.x, state.pop.z);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(u - 2.5, v - 2.5, 5, 5);
    }
    if (state.frame && state.frame.length >= 3) {
      ctx.strokeStyle = '#d7f03a';
      ctx.fillStyle = 'rgba(215, 240, 58, 0.12)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      state.frame.forEach(([x, z], i) => {
        const [u, v] = tf.toMap(x, z);
        if (i) ctx.lineTo(u, v);
        else ctx.moveTo(u, v);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  let dragging = false;
  const navigate = (e) => {
    const rect = canvas.getBoundingClientRect();
    const u = ((e.clientX - rect.left) / rect.width) * size;
    const v = ((e.clientY - rect.top) / rect.height) * size;
    const [x, z] = tf.toWorld(u, v);
    // Klik dekat ODP beralarm langsung menuju ODP itu.
    let target = null;
    for (const odp of state.odps) {
      if (!state.alarms.has(odp.id)) continue;
      const [ou, ov] = tf.toMap(odp.x, odp.z);
      if (Math.hypot(ou - u, ov - v) < 8) target = odp;
    }
    onNavigate(target ? target.x : x, target ? target.z : z, target?.id ?? null);
  };
  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    canvas.setPointerCapture?.(e.pointerId);
    navigate(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (dragging) navigate(e);
  });
  const stop = () => { dragging = false; };
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);

  draw();

  return {
    update(next) {
      state = { ...state, ...next };
      draw();
    },
    /** Ubah ukuran sisi peta (px CSS). Menggambar ulang lapisan dasar dan semua titik. */
    setSize(px) {
      const next = Math.max(60, Math.round(px));
      if (next === size) return;
      size = next;
      renderBase();
      draw();
    },
    get size() {
      return size;
    },
  };
}
