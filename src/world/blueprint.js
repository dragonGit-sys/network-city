/**
 * Mode blueprint: kota putih polos dengan jaringan biru di atasnya, supaya jalur kabel
 * terbaca jelas. Tidak membangun ulang geometri: material kota hanya ditukar sementara,
 * pohon/lalu lintas/lampu disembunyikan, dan node digambar sebagai cakram bercincin.
 *
 * Menyala otomatis saat alat Tarik kabel atau Drop aktif, atau dikunci dengan tombol B / dock.
 */
import * as THREE from 'three';

/** Alat yang menggambar jaringan di atas kota. Dua nama lama (`fiber`, `cable`) ikut dijaga. */
export const CABLE_TOOLS = new Set(['feeder', 'distribusi', 'drop', 'fiber', 'cable']);

/** Apakah blueprint harus tampil: dikunci pemain, atau alat kabel sedang dipakai. */
export function blueprintWanted(locked, tool) {
  return Boolean(locked) || CABLE_TOOLS.has(tool);
}

const COLORS = {
  building: 0xfbfcfe,
  road: 0xdde5ee,
  ground: 0xf1f4f8,
  land: 0xe7eef0,
  water: 0xcde2f4,
  ring: 0xffffff,
  odp: 0x2c7dff,
  odc: 0x1448c0,
  pop: 0x0e2f86,
};

const FADE_MS = 150;

/**
 * @param {object} deps
 * @param {object} deps.viewport  createViewport() (scene, ground, setBlueprint)
 * @param {HTMLCanvasElement} deps.canvas kanvas untuk transisi pudar
 * @param {object} deps.city      hasil buildCity (group, mesh)
 * @param {object} [deps.landuse] hasil buildLanduse
 * @param {Array<object|null>} [deps.hidden] objek ber-`.group` yang disembunyikan (pohon, lalu lintas, lampu, kereta)
 * @param {object} deps.view      createNetworkView (setBlueprint)
 * @param {object} deps.topology  topologi (nodes)
 */
export function createBlueprint({ viewport, canvas, city, landuse = null, hidden = [], view, topology }) {
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let on = false; // keadaan yang sedang tampil
  let target = false; // keadaan yang diminta
  let timer = 0;
  const swaps = [];
  const hides = [];
  let prepared = false;

  const lambert = (color) => new THREE.MeshLambertMaterial({ color });

  function prepare() {
    if (prepared) return;
    prepared = true;
    const swap = (mesh, color) => {
      if (mesh?.material) swaps.push({ mesh, original: mesh.material, blueprint: lambert(color) });
    };
    swap(city.mesh, COLORS.building);
    for (const child of city.group.children) {
      if (child.name === 'jalan') swap(child, COLORS.road);
      else if (child.name === 'atap') hides.push(child);
    }
    for (const child of landuse?.group?.children ?? []) {
      swap(child, child.name === 'air' ? COLORS.water : COLORS.land);
    }
    swap(viewport.ground, COLORS.ground);
    for (const item of hidden) if (item?.group) hides.push(item.group);
  }

  // ---- cakram node ----
  const marks = new THREE.Group();
  marks.name = 'blueprint-node';
  marks.visible = false;
  viewport.scene.add(marks);
  const markMap = new Map();
  const ringMat = new THREE.MeshBasicMaterial({ color: COLORS.ring, depthTest: false, depthWrite: false });
  const fillMats = {
    odp: new THREE.MeshBasicMaterial({ color: COLORS.odp, depthTest: false, depthWrite: false }),
    odc: new THREE.MeshBasicMaterial({ color: COLORS.odc, depthTest: false, depthWrite: false }),
    pop: new THREE.MeshBasicMaterial({ color: COLORS.pop, depthTest: false, depthWrite: false }),
    tower: new THREE.MeshBasicMaterial({ color: 0xf2a63f, depthTest: false, depthWrite: false }),
    plan: new THREE.MeshBasicMaterial({ color: COLORS.odp, transparent: true, opacity: 0.35, depthTest: false, depthWrite: false }),
  };

  function makeMark(node) {
    const g = new THREE.Group();
    const r = node.kind === 'pop' ? 11 : node.kind === 'odc' ? 7.5 : node.kind === 'tower' ? 9 : 5.5;
    const flat = (geometry, material, y, order) => {
      const m = new THREE.Mesh(geometry, material);
      m.rotation.x = -Math.PI / 2;
      m.position.y = y;
      m.renderOrder = order;
      g.add(m);
      return m;
    };
    flat(new THREE.CircleGeometry(r, 40), ringMat, 1.2, 9);
    const fill = flat(new THREE.CircleGeometry(r * 0.72, 40), fillMats[node.kind] ?? fillMats.odp, 1.3, 10);
    flat(new THREE.CircleGeometry(r * 0.2, 24), ringMat, 1.4, 11);
    if (node.kind === 'pop') {
      // Data center: ikon tabung (server) berpita putih.
      const body = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.5, r * 0.5, 9, 24), lambert(COLORS.pop));
      body.position.y = 4.5;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.52, r * 0.52, 1.3, 24), lambert(0xffffff));
      band.position.y = 5.2;
      g.add(body, band);
    }
    marks.add(g);
    return { group: g, fill, kind: node.kind };
  }

  /** Samakan cakram dengan node di topologi: tambah yang baru, hapus yang hilang, geser yang pindah. */
  function sync() {
    const seen = new Set();
    for (const node of topology.nodes.values()) {
      seen.add(node.id);
      let mark = markMap.get(node.id);
      if (!mark) {
        mark = makeMark(node);
        markMap.set(node.id, mark);
      }
      mark.group.position.set(node.x, 0, node.z);
      const plan = node.status === 'plan';
      const wanted = plan ? fillMats.plan : fillMats[node.kind] ?? fillMats.odp;
      if (mark.fill.material !== wanted) mark.fill.material = wanted;
    }
    for (const [id, mark] of markMap) {
      if (seen.has(id)) continue;
      marks.remove(mark.group);
      markMap.delete(id);
    }
  }

  function apply(next) {
    prepare();
    on = next;
    for (const s of swaps) s.mesh.material = next ? s.blueprint : s.original;
    for (const obj of hides) obj.visible = !next;
    viewport.setBlueprint(next);
    view.setBlueprint(next);
    marks.visible = next;
    // CSS menggelapkan skala/kompas yang tadinya putih di atas peta gelap.
    document.documentElement.dataset.blueprintOn = String(next);
    if (next) sync();
  }

  function settle() {
    timer = 0;
    if (target !== on) apply(target);
    canvas.style.opacity = '1';
  }

  /** Minta blueprint menyala/mati. Berganti dengan pudar singkat kecuali pemain memilih gerak dikurangi. */
  function request(next) {
    next = Boolean(next);
    if (next === target) return;
    target = next;
    window.clearTimeout(timer);
    if (reducedMotion?.matches) {
      settle();
      return;
    }
    canvas.style.transition = `opacity ${FADE_MS}ms ease`;
    canvas.style.opacity = '0.15';
    timer = window.setTimeout(settle, FADE_MS);
  }

  return {
    request,
    isOn: () => on,
    /** Dipanggil berkala: cakram mengikuti node yang baru dipasang atau digeser. */
    tick: () => {
      if (on) sync();
    },
  };
}
