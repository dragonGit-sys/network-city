import * as THREE from 'three';
import { ROOM, BOXES, STATIONS, stationById, ROOM_LABELS } from './layout.js';
import { STATION_NAMES } from '../state/fiberlab.js';
import { makeScreen, paintScreen, labelSprite } from './screen.js';

/**
 * Dunia 3D ruang POP: ruang server/NOC di barat dan lab splice di timur. Semua posisi
 * berasal dari `layout.js` (sama dengan yang dipakai tabrakan), jadi tampilan dan perabot
 * yang menghalangi tidak bisa berbeda.
 *
 * Gaya mengikuti kota: bentuk sederhana berwarna, aksen teal. Ditulis ringkas; bukan port
 * baris demi baris dari `world.ts` di repo asal (77 KB).
 */

const TEAL = 0x2fd4c4;
const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.05, ...extra });
const glow = (color, intensity = 1.4) =>
  new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.5, toneMapped: false });

/** Alat yang dipegang teknisi di tangan kanan. */
export function createToolMesh(tool) {
  const g = new THREE.Group();
  switch (tool) {
    case 'kabel': {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.022, 8, 20), std(0xfacc15));
      coil.rotation.x = Math.PI / 2;
      g.add(coil);
      break;
    }
    case 'stripper': {
      const a = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.2), std(0xdc2626));
      a.rotation.y = 0.18;
      const b = a.clone();
      b.rotation.y = -0.18;
      g.add(a, b);
      break;
    }
    case 'wipe':
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.07), std(0xf8fafc)));
      break;
    case 'cleaver':
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.09), std(0x334155)));
      break;
    case 'sleeve': {
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 8), std(0xbae6fd, { transparent: true, opacity: 0.75 }));
      s.rotation.z = Math.PI / 2;
      g.add(s);
      break;
    }
    default:
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), std(0x94a3b8)));
  }
  return g;
}

function floorTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, 128, 128);
  x.strokeStyle = 'rgba(0,0,0,0.16)';
  x.lineWidth = 3;
  x.strokeRect(1.5, 1.5, 125, 125);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Papan kasus: judul + tiga kasus latihan. Digambar ulang bila kasus terpilih berubah. */
export function boardLines(cases, selectedId, phase) {
  const lines = cases.map((c, i) => ({
    text: `${i + 1}. ${c.title}`,
    tone: c.id === selectedId ? 'accent' : 'text',
  }));
  lines.push({ text: '', tone: 'dim' });
  lines.push({
    text: selectedId ? `Aktif: ${cases.find((c) => c.id === selectedId)?.client ?? ''}` : 'Belum ada kasus. Latihan bebas.',
    tone: selectedId ? 'ok' : 'dim',
  });
  if (selectedId) lines.push({ text: `Tahap: ${phase}`, tone: 'warn' });
  return lines;
}

export function buildInteriorWorld({ lite = false } = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1214);
  scene.fog = new THREE.Fog(0x0b1214, 28, 60);
  const root = new THREE.Group();
  root.name = 'interior-pop';
  scene.add(root);

  const leds = []; // { mesh, phase, on, off }
  const screens = {};
  const fx = { ring: null, beam: null, light: null, workingId: null, targetId: null };
  const stationItems = new Map(); // id -> Group (untuk sorotan saat bekerja)

  const add = (parent, mesh, x, y, z) => {
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const box = (parent, w, h, d, material, x, y, z) => add(parent, new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material), x, y, z);

  // ---------------------------------------------------------------- cahaya
  scene.add(new THREE.HemisphereLight(0xdfeefc, 0x1b2428, 1.1));
  scene.add(new THREE.AmbientLight(0xffffff, 0.55));
  const lampPositions = lite
    ? [[-7, 3.7, 0], [7, 3.7, 0]]
    : [[-9, 3.7, -3], [-9, 3.7, 4], [5, 3.7, -3], [5, 3.7, 4], [11, 3.7, -3]];
  for (const [x, y, z] of lampPositions) {
    const p = new THREE.PointLight(0xfff4e0, 26, 15, 2);
    p.position.set(x, y, z);
    scene.add(p);
  }

  // ---------------------------------------------------------------- cangkang ruangan
  const { halfW, halfD, height } = ROOM;
  const tex = floorTexture();
  tex.repeat.set(halfW, halfD * 2);
  const floorServer = new THREE.Mesh(
    new THREE.PlaneGeometry(halfW, halfD * 2),
    std(0x56636e, { map: tex.clone(), roughness: 0.5 }),
  );
  floorServer.material.map.repeat.set(halfW, halfD * 2);
  floorServer.material.map.needsUpdate = true;
  floorServer.rotation.x = -Math.PI / 2;
  floorServer.position.set(-halfW / 2, 0, 0);
  const floorLab = new THREE.Mesh(
    new THREE.PlaneGeometry(halfW, halfD * 2),
    std(0xc2c9cd, { map: tex, roughness: 0.55 }),
  );
  floorLab.rotation.x = -Math.PI / 2;
  floorLab.position.set(halfW / 2, 0, 0);
  root.add(floorServer, floorLab);
  // Garis pemisah zona.
  box(root, 0.12, 0.01, halfD * 2, glow(TEAL, 1.1), 0, 0.012, 0);

  const wallMat = std(0xcfd6da);
  const trimMat = glow(TEAL, 0.9);
  box(root, halfW * 2 + 0.6, height, 0.3, wallMat, 0, height / 2, -halfD - 0.15); // utara
  box(root, 0.3, height, halfD * 2, wallMat, -halfW - 0.15, height / 2, 0); // barat
  box(root, 0.3, height, halfD * 2, wallMat, halfW + 0.15, height / 2, 0); // timur
  // Selatan: dua segmen dengan celah pintu selebar 2,8 m di tengah.
  const door = 1.4;
  const seg = halfW - door;
  box(root, seg, height, 0.3, wallMat, -(door + seg / 2), height / 2, halfD + 0.15);
  box(root, seg, height, 0.3, wallMat, door + seg / 2, height / 2, halfD + 0.15);
  box(root, door * 2, height - 2.5, 0.3, wallMat, 0, 2.5 + (height - 2.5) / 2, halfD + 0.15);
  // Daun pintu kaca + bingkai.
  box(root, door * 2 - 0.2, 2.5, 0.06, std(0x9ad7e6, { transparent: true, opacity: 0.35, roughness: 0.1 }), 0, 1.25, halfD + 0.05);
  box(root, 0.12, 2.55, 0.14, std(0x334155), -door + 0.05, 1.27, halfD + 0.05);
  box(root, 0.12, 2.55, 0.14, std(0x334155), door - 0.05, 1.27, halfD + 0.05);
  // Lis aksen setinggi 1 m di dinding utara/barat/timur.
  box(root, halfW * 2, 0.05, 0.02, trimMat, 0, 1.0, -halfD + 0.011);
  box(root, 0.02, 0.05, halfD * 2, trimMat, -halfW + 0.011, 1.0, 0);
  box(root, 0.02, 0.05, halfD * 2, trimMat, halfW - 0.011, 1.0, 0);
  // Langit-langit + panel lampu.
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(halfW * 2, halfD * 2), std(0xe6eaed));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = height;
  root.add(ceiling);
  for (const x of [-10, -5, 0, 5, 10]) {
    for (const z of [-4, 3]) box(root, 2.2, 0.05, 0.5, glow(0xfff6e5, 1.3), x, height - 0.03, z);
  }

  // ---------------------------------------------------------------- tanda zona + label
  const zoneServer = labelSprite('RUANG SERVER / NOC', { width: 4.4, accent: '#5aa9ff' });
  zoneServer.position.set(-7, 3.5, -halfD + 0.4);
  const zoneLab = labelSprite('LAB SPLICE', { width: 3.2 });
  zoneLab.position.set(7, 3.5, -halfD + 0.4);
  root.add(zoneServer, zoneLab);
  const exitSign = labelSprite('KELUAR · E', { width: 2.4, accent: '#5fd393' });
  exitSign.position.set(0, 2.95, halfD - 0.3);
  root.add(exitSign);

  // ---------------------------------------------------------------- ruang server
  const rackDefs = {
    rackOlt: { accent: 0x2fd4c4, label: 'OLT', units: 8 },
    rackMt: { accent: 0x5aa9ff, label: 'MikroTik', units: 6 },
    rackOdf: { accent: 0xf2a63f, label: 'ODF', units: 9 },
  };
  for (const [id, def] of Object.entries(rackDefs)) {
    const b = BOXES.find((x) => x.id === id);
    const g = new THREE.Group();
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    box(g, b.maxX - b.minX, b.h, b.maxZ - b.minZ, std(0x1a2128, { roughness: 0.6 }), cx, b.h / 2, cz);
    box(g, b.maxX - b.minX - 0.04, 0.05, 0.02, glow(def.accent, 1.2), cx, b.h - 0.12, b.maxZ + 0.011);
    for (let i = 0; i < def.units; i += 1) {
      const y = 0.32 + i * ((b.h - 0.7) / def.units);
      box(g, 0.86, 0.14, 0.03, std(i % 2 ? 0x2a343c : 0x323e47, { roughness: 0.5, metalness: 0.3 }), cx, y, b.maxZ + 0.016);
      for (let k = 0; k < 4; k += 1) {
        const color = [0x34d399, 0x34d399, 0xf59e0b, def.accent][(i + k) % 4];
        const led = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.02), glow(color, 1.5));
        add(g, led, cx - 0.32 + k * 0.07, y, b.maxZ + 0.04);
        leds.push({ mesh: led, phase: (i * 7 + k * 3 + (id.length % 5)) * 0.9, blink: (i + k) % 3 === 0 });
      }
    }
    root.add(g);
    stationItems.set(id, g);
  }

  // Monitor dinding NOC (barat).
  screens.wall = makeScreen(1024, 432);
  const wallScreen = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 2.36), new THREE.MeshBasicMaterial({ map: screens.wall.texture, toneMapped: false }));
  wallScreen.rotation.y = Math.PI / 2;
  wallScreen.position.set(-halfW + 0.09, 2.2, -1.2);
  root.add(wallScreen);
  box(root, 0.08, 2.5, 5.74, std(0x10181b), -halfW + 0.02, 2.2, -1.2);

  // Meja PC (NOC dan Lab CHR) menghadap selatan.
  const deskDefs = [
    { id: 'deskNoc', screen: 'pcNoc', label: 'PC NOC' },
    { id: 'deskLab', screen: 'pcLab', label: 'PC Lab CHR' },
  ];
  for (const def of deskDefs) {
    const b = BOXES.find((x) => x.id === def.id);
    const g = new THREE.Group();
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    const w = b.maxX - b.minX;
    const d = b.maxZ - b.minZ;
    box(g, w, 0.05, d, std(0x8b6f4e, { roughness: 0.6 }), cx, b.h, cz);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.05, b.h, 0.05, std(0x2a2f33), cx + sx * (w / 2 - 0.08), b.h / 2, cz + sz * (d / 2 - 0.08));
    screens[def.screen] = makeScreen(640, 360);
    const mon = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.5625), new THREE.MeshBasicMaterial({ map: screens[def.screen].texture, toneMapped: false }));
    add(g, mon, cx, b.h + 0.5, cz - 0.15);
    box(g, 1.06, 0.62, 0.04, std(0x10181b), cx, b.h + 0.5, cz - 0.18);
    box(g, 0.08, 0.2, 0.08, std(0x10181b), cx, b.h + 0.12, cz - 0.18);
    box(g, 0.5, 0.02, 0.18, std(0x1f2937), cx, b.h + 0.035, cz + 0.28);
    box(g, 0.18, 0.4, 0.34, std(0x1f2937), cx + 0.7, b.h + 0.22, cz - 0.05);
    const tag = labelSprite(def.label, { width: 1.5 });
    tag.position.set(cx, b.h + 1.35, cz);
    g.add(tag);
    root.add(g);
    stationItems.set(def.screen, g);
  }
  // UPS dan AC (hiasan).
  box(root, 0.9, 1.2, 0.7, std(0x22303a), -13.3, 0.6, 6.3);
  box(root, 0.9, 0.35, 0.5, std(0xe6eaed), -13.5, 3.3, 4.0);

  // ---------------------------------------------------------------- lab splice
  const bench = BOXES.find((b) => b.id === 'bench');
  const benchTop = bench.h;
  box(root, bench.maxX - bench.minX, 0.05, bench.maxZ - bench.minZ, std(0xe2e8ec, { roughness: 0.4 }), (bench.minX + bench.maxX) / 2, benchTop, (bench.minZ + bench.maxZ) / 2);
  box(root, bench.maxX - bench.minX, benchTop - 0.05, bench.maxZ - bench.minZ - 0.1, std(0x475569), (bench.minX + bench.maxX) / 2, (benchTop - 0.05) / 2, (bench.minZ + bench.maxZ) / 2);

  const itemZ = -7.45;
  const benchItem = (id, build) => {
    const s = stationById(id);
    const g = new THREE.Group();
    g.position.set(s.at.x, benchTop + 0.025, itemZ);
    build(g);
    root.add(g);
    stationItems.set(id, g);
    const tag = labelSprite(STATION_NAMES[id], { width: 1.7 });
    tag.position.set(s.at.x, benchTop + 1.1, itemZ + 0.3);
    root.add(tag);
  };
  benchItem('strip', (g) => {
    box(g, 0.3, 0.02, 0.18, std(0x334155), 0, 0.01, 0);
    const a = box(g, 0.03, 0.03, 0.22, std(0xdc2626), -0.04, 0.05, 0);
    a.rotation.y = 0.18;
    const b = box(g, 0.03, 0.03, 0.22, std(0xdc2626), 0.04, 0.05, 0);
    b.rotation.y = -0.18;
  });
  benchItem('clean', (g) => {
    const bottle = add(g, new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.16, 12), std(0xf8fafc)), -0.1, 0.08, 0);
    add(bottle, new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.04, 10), std(0x3b82f6)), 0, 0.1, 0);
    box(g, 0.14, 0.04, 0.1, std(0xf1f5f9), 0.1, 0.02, 0);
  });
  benchItem('cleave', (g) => {
    box(g, 0.3, 0.09, 0.15, std(0x334155, { metalness: 0.4 }), 0, 0.045, 0);
    box(g, 0.28, 0.025, 0.13, std(0x94a3b8, { metalness: 0.4 }), 0, 0.1, 0);
    box(g, 0.04, 0.03, 0.04, glow(0x3b82f6, 1), 0.1, 0.12, 0.04);
  });
  benchItem('sleeve', (g) => {
    box(g, 0.24, 0.03, 0.14, std(0x64748b), 0, 0.015, 0);
    for (let i = 0; i < 5; i += 1) {
      const s = add(g, new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 8), std(0xbae6fd, { transparent: true, opacity: 0.8 })), -0.08 + i * 0.04, 0.045, 0);
      s.rotation.z = Math.PI / 2;
    }
  });
  benchItem('splicer', (g) => {
    box(g, 0.48, 0.14, 0.32, std(0x475569, { metalness: 0.3 }), 0, 0.07, 0);
    const lid = box(g, 0.36, 0.04, 0.2, std(0x1f2937), -0.04, 0.16, -0.02);
    lid.rotation.x = -0.1;
    const screenMat = glow(0x2fd4c4, 0.9);
    const scr = box(g, 0.2, 0.12, 0.01, screenMat, 0.1, 0.2, 0.12);
    scr.rotation.x = -0.5;
    fx.splicerScreen = screenMat;
  });
  benchItem('heater', (g) => {
    box(g, 0.24, 0.1, 0.16, std(0x3f4a54), 0, 0.05, 0);
    box(g, 0.16, 0.02, 0.05, glow(0xf97316, 1.6), 0, 0.105, 0);
    fx.heaterSlot = g.children.at(-1).material;
  });

  // Rak kabel (barat lab): rak berisi gulungan single-mode kuning dan multi-mode aqua.
  {
    const b = BOXES.find((x) => x.id === 'cableRack');
    const g = new THREE.Group();
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    for (const sz of [-1, 1]) box(g, 0.06, b.h, 0.06, std(0x334155), cx, b.h / 2, cz + sz * (b.maxZ - b.minZ) / 2);
    for (let i = 0; i < 4; i += 1) {
      const y = 0.25 + i * 0.5;
      box(g, 0.9, 0.04, b.maxZ - b.minZ, std(0x64748b), cx, y, cz);
      for (let k = 0; k < 3; k += 1) {
        const coil = add(g, new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.04, 8, 22), std(i === 0 ? 0xfacc15 : (k + i) % 2 ? 0x22d3ee : 0xfacc15)), cx + 0.1, y + 0.2, cz - 0.55 + k * 0.55);
        coil.rotation.y = Math.PI / 2;
      }
    }
    root.add(g);
    stationItems.set('rak', g);
    const s = stationById('rak');
    const tag = labelSprite(STATION_NAMES.rak, { width: 1.7 });
    tag.position.set(cx + 0.4, 2.3, cz);
    root.add(tag);
    void s;
  }

  // Kabinet ODP (timur lab).
  {
    const b = BOXES.find((x) => x.id === 'odpCabinet');
    const g = new THREE.Group();
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    box(g, b.maxX - b.minX, b.h, b.maxZ - b.minZ, std(0x8a949c, { metalness: 0.3 }), cx, b.h / 2, cz);
    // Pintu terbuka mengarah ke pemain (-x) dan sebuah tray berisi lingkaran serat.
    const doorM = box(g, 0.04, 1.5, 1.0, std(0x6b747b, { metalness: 0.3 }), b.minX - 0.28, 0.95, cz - 0.55);
    doorM.rotation.y = 0.9;
    box(g, 0.05, 1.0, 0.9, std(0x1f2937), b.minX + 0.02, 1.0, cz);
    const loop = add(g, new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.012, 6, 26), std(0xfacc15)), b.minX + 0.06, 1.0, cz);
    loop.rotation.y = Math.PI / 2;
    const okLed = glow(0x34d399, 1.6);
    box(g, 0.05, 0.05, 0.05, okLed, b.minX + 0.05, 1.55, cz + 0.3);
    fx.trayLed = okLed;
    root.add(g);
    stationItems.set('tray', g);
    const tag = labelSprite(STATION_NAMES.tray, { width: 1.9 });
    tag.position.set(cx, 2.3, cz);
    root.add(tag);
  }

  // Meja ukur OPM.
  {
    const b = BOXES.find((x) => x.id === 'opmDesk');
    const g = new THREE.Group();
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    const w = b.maxX - b.minX;
    const d = b.maxZ - b.minZ;
    box(g, w, 0.05, d, std(0xe2e8ec, { roughness: 0.4 }), cx, b.h, cz);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.05, b.h, 0.05, std(0x2a2f33), cx + sx * (w / 2 - 0.08), b.h / 2, cz + sz * (d / 2 - 0.08));
    box(g, 0.34, 0.06, 0.2, std(0x1f2937), cx - 0.3, b.h + 0.055, cz);
    screens.opm = makeScreen(320, 160);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.13), new THREE.MeshBasicMaterial({ map: screens.opm.texture, toneMapped: false }));
    scr.rotation.x = -Math.PI / 2 + 0.35;
    add(g, scr, cx - 0.3, b.h + 0.092, cz);
    box(g, 0.2, 0.025, 0.025, glow(0xef4444, 1.4), cx + 0.35, b.h + 0.04, cz);
    root.add(g);
    stationItems.set('opm', g);
    const tag = labelSprite(STATION_NAMES.opm, { width: 1.9 });
    tag.position.set(cx, b.h + 1.0, cz);
    root.add(tag);
  }

  // Papan kasus (dinding selatan, dilihat dari dalam ruangan).
  {
    const s = stationById('board');
    screens.board = makeScreen(768, 432);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.9), new THREE.MeshBasicMaterial({ map: screens.board.texture, toneMapped: false }));
    plane.rotation.y = Math.PI;
    plane.position.set(s.x, 1.9, halfD - 0.06);
    root.add(plane);
    box(root, 3.5, 2.0, 0.05, std(0x10181b), s.x, 1.9, halfD - 0.01);
    const tag = labelSprite('Papan kasus latihan', { width: 2.1 });
    tag.position.set(s.x, 3.1, halfD - 0.3);
    root.add(tag);
  }

  // Label rak server.
  for (const [id, def] of Object.entries(rackDefs)) {
    const b = BOXES.find((x) => x.id === id);
    const tag = labelSprite(def.label, { width: 1.4, accent: '#' + def.accent.toString(16).padStart(6, '0') });
    tag.position.set((b.minX + b.maxX) / 2, b.h + 0.45, b.maxZ + 0.1);
    root.add(tag);
  }

  // ---------------------------------------------------------------- penanda target + efek kerja
  const ringGeo = new THREE.RingGeometry(0.55, 0.72, 40);
  fx.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: TEAL, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
  fx.ring.rotation.x = -Math.PI / 2;
  fx.ring.position.y = 0.03;
  fx.ring.visible = false;
  fx.beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.42, 2.6, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: TEAL, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
  );
  fx.beam.position.y = 1.3;
  fx.beam.visible = false;
  root.add(fx.ring, fx.beam);
  if (!lite) {
    fx.light = new THREE.PointLight(0xaee8ff, 0, 4.5, 2);
    fx.light.visible = false;
    root.add(fx.light);
  }

  function setTarget(id) {
    fx.targetId = id;
    const s = id ? stationById(id) : null;
    fx.ring.visible = Boolean(s);
    fx.beam.visible = Boolean(s);
    if (s) {
      fx.ring.position.x = s.x;
      fx.ring.position.z = s.z;
      fx.beam.position.x = s.x;
      fx.beam.position.z = s.z;
    }
  }

  function setWorking(id) {
    fx.workingId = id ?? null;
    if (!fx.light) return;
    const s = id ? stationById(id) : null;
    fx.light.visible = Boolean(s);
    if (s) fx.light.position.set(s.at.x, 1.3, s.at.z + 0.7);
  }

  function update(t) {
    if (!lite) {
      for (const led of leds) {
        if (led.blink) led.mesh.material.emissiveIntensity = Math.sin(t * 4 + led.phase) > 0.2 ? 1.7 : 0.15;
      }
    }
    if (fx.ring.visible) {
      const k = 1 + Math.sin(t * 3.2) * 0.07;
      fx.ring.scale.set(k, k, 1);
      fx.ring.material.opacity = 0.7 + Math.sin(t * 3.2) * 0.25;
      fx.beam.material.opacity = 0.11 + Math.sin(t * 3.2) * 0.05;
    }
    const w = fx.workingId;
    if (fx.light) fx.light.intensity = w ? 5 + Math.sin(t * 30) * 3 + (w === 'splicer' ? 6 : 0) : 0;
    if (fx.splicerScreen) fx.splicerScreen.emissiveIntensity = w === 'splicer' ? 1.6 + Math.sin(t * 24) * 0.8 : 0.9;
    if (fx.heaterSlot) fx.heaterSlot.emissiveIntensity = w === 'heater' ? 3 : 1.6;
  }

  function dispose() {
    const seen = new Set();
    scene.traverse((o) => {
      o.geometry?.dispose?.();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        if (seen.has(m)) continue;
        seen.add(m);
        m.map?.dispose?.();
        m.dispose();
      }
    });
    for (const s of Object.values(screens)) s.texture.dispose();
    tex.dispose();
    scene.clear();
  }

  return { scene, root, screens, update, setTarget, setWorking, dispose, stationItems, paintScreen, ROOM_LABELS, STATIONS };
}
