import * as THREE from 'three';
import { buildInteriorWorld, createToolMesh, boardLines } from './world.js';
import { createInteriorHud, errorMessage } from './ui.js';
import { SPAWN, ROOM_LABELS, createRoomSite, nearestStation, stationById } from './layout.js';
import { paintScreen } from './screen.js';
import { buildTechnician } from '../pov/technician.js';
import { createPovInput } from '../pov/input.js';
import { movePlayer, angleLerp, clampPitch, yawToFace } from '../pov/player.js';
import { cameraBlocked, cameraTargets } from '../pov/camera.js';
import { createLabSession, recordLabResult } from '../state/lab-session.js';
import { FIELD_CASES, TOOL_NAMES } from '../state/fiberlab.js';
import { readPovView, writePovView } from '../ui/storage.js';

/**
 * Interior POP: ruang server + lab splice sebagai scene 3D terpisah yang digambar oleh
 * renderer kota yang sama (tanpa konteks WebGL kedua dan tanpa post-processing). Dimuat
 * lazy dari `main.js` saat pertama dimasuki.
 *
 * Selama interior aktif, kota tidak digambar dan simulasinya dibekukan (diatur main.js).
 */

const FOV = 62;
const FADE_MS = 280;

/**
 * @param {{
 *   viewport: {renderer: THREE.WebGLRenderer},
 *   canvas: HTMLCanvasElement,
 *   getGame: () => object,
 *   getScreenData?: () => ({wall?:object, pcNoc?:object, pcLab?:object}),
 *   onActive?: (active:boolean) => void,
 *   onExit?: (info:{reason:string}) => void,
 *   onPc?: (id:'pcNoc'|'pcLab') => void,
 *   onToast?: (title:string, body?:string, tone?:string) => void,
 *   reducedMotion?: boolean,
 *   lite?: boolean,
 * }} deps
 */
export function createInterior({
  viewport,
  canvas,
  getGame,
  getScreenData,
  isBlocked: externalBlocked,
  onActive,
  onExit,
  onPc,
  onToast,
  reducedMotion = false,
  lite = false,
}) {
  const renderer = viewport.renderer;
  const site = createRoomSite();
  const session = createLabSession();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 90);
  const instant = Boolean(reducedMotion || (typeof navigator !== 'undefined' && navigator.webdriver));
  const fade = document.getElementById('int-fade');

  let world = null;
  let avatar = null;
  let heldMesh = null;
  let heldTool = null;
  let active = false;
  let leaving = false;
  let view = readPovView();
  let blocked = false;
  let time = 0;
  let charRot = 0;
  let camInit = false;
  let nearId = null;
  let flashLeft = 0;
  let boardKey = '';
  let screenClock = 0;
  const player = { x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw, pitch: 0 };
  const camLook = new THREE.Vector3();
  const tmp = new THREE.Vector3();

  const hud = createInteriorHud({
    onCase: (id) => chooseCase(id),
    onAgain: () => {
      hud.closeResult();
      session.reset();
      syncHud(true);
    },
    onBoardClose: () => hud.closeBoard(),
    onResultClose: () => hud.closeResult(),
    onTerminalClose: () => hud.closeTerminal(),
    onE: () => interact(),
    onF: () => setView(view === 'third' ? 'first' : 'third'),
    onV: () => leave('tombol'),
  });

  const input = createPovInput({
    canvas,
    onLook: (dx, dy) => {
      player.yaw -= dx;
      player.pitch = clampPitch(player.pitch - dy);
    },
    onInteract: () => interact(),
    onToggleView: () => setView(view === 'third' ? 'first' : 'third'),
    isBlocked: () => blocked || hud.isModalOpen() || Boolean(externalBlocked?.()),
  });
  input.setOnStick((v) => hud.setStick(v.x, v.y));

  // ------------------------------------------------------------------ pembangunan lazy

  function ensureBuilt() {
    if (world) return;
    world = buildInteriorWorld({ lite });
    avatar = buildTechnician();
    world.scene.add(avatar.group);
    // Teknisi menerima cahaya ruangan; blob bayangan kota tidak perlu di sini.
    avatar.blob.visible = false;
  }

  // ------------------------------------------------------------------ layar

  function paintScreens() {
    if (!world) return;
    const g = getGame?.();
    const data = getScreenData?.(g) ?? {};
    const st = session.state;
    paintScreen(world.screens.wall, data.wall ?? { title: 'NOC · Data center', lines: ['Memuat data…'] });
    paintScreen(world.screens.pcNoc, data.pcNoc ?? { title: 'PC NOC', lines: ['Tekan E untuk membuka dashboard'] });
    paintScreen(world.screens.pcLab, data.pcLab ?? { title: 'PC Lab CHR', lines: ['Tekan E untuk membuka terminal lab'] });
    const key = `${st.caseId}|${st.phase}`;
    if (key !== boardKey) {
      boardKey = key;
      paintScreen(world.screens.board, {
        title: 'KASUS LATIHAN',
        lines: boardLines(FIELD_CASES, st.caseId, st.phase),
        footer: 'E di papan: pilih kasus',
        tone: st.caseId ? 'ok' : 'accent',
      });
    }
    paintScreen(world.screens.opm, {
      title: 'OPM',
      lines: [{ text: st.reading ?? '—', tone: st.reading?.includes('✗') ? 'bad' : st.reading ? 'ok' : 'dim' }],
      tone: 'ok',
    });
  }

  // ------------------------------------------------------------------ sesi

  function setHeld(tool) {
    if (tool === heldTool) return;
    heldTool = tool;
    if (heldMesh) {
      heldMesh.parent?.remove(heldMesh);
      heldMesh = null;
    }
    if (tool && avatar) {
      heldMesh = createToolMesh(tool);
      heldMesh.position.set(0, -0.02, 0.06);
      avatar.handR.add(heldMesh);
    }
  }

  function syncHud(force = false) {
    const st = session.state;
    hud.setSession(st);
    // Yang tampak di tangan: kabel bila sudah diambil, kalau tidak alat terakhir.
    setHeld(st.held ?? (st.hasCable ? 'kabel' : null));
    world?.setTarget(st.target);
    if (force) boardKey = '';
  }

  function chooseCase(id) {
    hud.closeBoard();
    if (id) {
      const c = session.selectCase(id);
      if (c) hud.flash(`Kasus dipilih: ${c.title}. ${c.diagnoseHint}`, 'ok', 6000);
    } else {
      session.clearCase();
      hud.flash('Latihan bebas: kerjakan delapan tahap splicing.', '', 4000);
    }
    syncHud(true);
  }

  function handleEvents(events) {
    for (const ev of events) {
      if (ev.type === 'step') hud.flash(`Tahap ${ev.no} selesai: ${ev.title}`, 'ok', 2400);
      if (ev.type === 'complete') {
        const st = session.state;
        const g = getGame?.();
        if (g?.stats) recordLabResult(g.stats, ev.result);
        // Dengan kasus, hasil muncul setelah verifikasi; tanpa kasus, langsung.
        if (!st.caseId) hud.openResult(ev.result, null);
        else hud.flash('Sambungan selesai. Ukur lagi di meja OPM untuk verifikasi.', 'ok', 5200);
      }
    }
    if (events.length) syncHud();
  }

  function interact() {
    if (!active || leaving || hud.isModalOpen() || externalBlocked?.()) return;
    const station = nearId ? stationById(nearId) : null;
    if (!station) return;

    if (station.id === 'door') return leave('pintu');
    if (station.kind === 'pc') {
      onPc?.(station.id);
      return;
    }
    if (station.kind === 'rack') {
      hud.flash(`${ROOM_LABELS[station.id]}: perangkat ini dipantau dari dashboard NOC.`, '', 3200);
      return;
    }

    const res = session.interact(station.id);
    if (res.reason === 'busy') return;
    if (!res.ok) {
      const msg = errorMessage(res.reason, res);
      if (msg) hud.flash(msg, res.reason === 'wrong-station' ? 'bad' : 'warn', 3200);
      return;
    }
    if (res.type === 'board') {
      hud.openBoard(session.state.caseId);
      return;
    }
    if (res.type === 'measure') {
      hud.flash(`OPM: ${res.reading}`, 'bad', 7000);
      onToast?.('Hasil ukur', res.hint ?? '', 'warn');
    } else if (res.type === 'verify') {
      hud.flash(`OPM: ${res.reading}`, 'ok', 5000);
      hud.openResult(res.result ?? session.state.result, session.state.case);
    } else if (res.type === 'take' || res.type === 'take-finish') {
      hud.flash(`Mengambil ${TOOL_NAMES[res.tool].toLowerCase()}.`, '', 1800);
    } else if (res.type === 'work') {
      world?.setWorking(station.id);
    }
    syncHud();
  }

  // ------------------------------------------------------------------ kamera dan gerak

  function setView(next) {
    if (next !== 'first' && next !== 'third') return;
    if (view === next) return;
    view = next;
    writePovView(view);
    camInit = false;
    hud.setView(view);
  }

  function frameTargets() {
    return cameraTargets(player, view, (x, z) => cameraBlocked(site, x, z));
  }

  function aimAt(station) {
    if (!station) return;
    player.yaw = yawToFace(player.x, player.z, station.at.x, station.at.z);
  }

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }

  /** Dipanggil main.js tiap frame saat interior aktif. Menggambar scene interior. */
  function updateFrame(dt) {
    if (!active || !world) return;
    const step = Math.min(Math.max(dt, 0), 0.1);
    time += step;
    resize();

    const working = Boolean(session.state.working);
    blocked = leaving;
    const modal = hud.isModalOpen() || Boolean(externalBlocked?.());

    if (!working && !modal) {
      const move = input.getMove();
      const res =
        !move.forward && !move.strafe
          ? { moved: false, dx: 0, dz: 0 }
          : movePlayer(player, { ...move, dt: step, site });
      const amount = Math.min(1, Math.hypot(move.forward, move.strafe));
      if (res.moved) charRot = angleLerp(charRot, Math.atan2(res.dx, res.dz), 1 - Math.exp(-step * 10));
      avatar.update(step, time, res.moved ? amount : 0, false);
    } else if (working) {
      // Menghadap benda yang dikerjakan.
      const target = stationById(session.state.step?.station);
      if (target) charRot = angleLerp(charRot, Math.atan2(target.at.x - player.x, target.at.z - player.z), 1 - Math.exp(-step * 8));
      avatar.update(step, time, 0, true);
    } else {
      avatar.update(step, time, 0, false);
    }

    handleEvents(session.tick(step));

    // Stasiun terdekat dan petunjuk E.
    const near = nearestStation(player.x, player.z);
    nearId = near?.id ?? null;
    if (near) {
      let prompt = null;
      if (near.id === 'door') prompt = { label: 'Keluar dari POP', enabled: true };
      else if (near.kind === 'pc') prompt = { label: near.id === 'pcNoc' ? 'Buka dashboard NOC' : 'Buka terminal lab CHR', enabled: true };
      else if (near.kind === 'rack') prompt = { label: `${ROOM_LABELS[near.id]}: periksa`, enabled: true };
      else prompt = session.prompt(near.id);
      hud.setPrompt(prompt);
    } else {
      hud.setPrompt(null);
    }

    const st = session.state;
    hud.setWork(
      st.working
        ? { text: `${st.step.action}…`, progress: st.progress }
        : null,
    );
    if (!st.working) world.setWorking(null);

    avatar.group.position.set(player.x, 0, player.z);
    avatar.group.rotation.y = charRot;
    avatar.group.visible = view !== 'first';
    avatar.head.visible = view === 'third';

    const t = frameTargets();
    if (!camInit) {
      camera.position.set(t.pos.x, t.pos.y, t.pos.z);
      camLook.set(t.look.x, t.look.y, t.look.z);
      camInit = true;
    } else {
      const k = 1 - Math.exp(-step * (working ? 4.5 : 12));
      camera.position.lerp(tmp.set(t.pos.x, t.pos.y, t.pos.z), k);
      camLook.lerp(tmp.set(t.look.x, t.look.y, t.look.z), k);
    }
    camera.lookAt(camLook);

    screenClock += step;
    if (screenClock > 0.5) {
      screenClock = 0;
      paintScreens();
    }
    world.update(time, step);
    renderScene();
  }

  /**
   * Gambar interior dengan renderer kota. Keadaan renderer yang dipakai kota (paparan menurut
   * jam game, autoClear dari post-processing, render target) disimpan lalu dipulihkan, supaya
   * interior tidak ikut gelap di malam hari dan kota tidak terganggu sesudah keluar.
   */
  function renderScene() {
    const exposure = renderer.toneMappingExposure;
    const autoClear = renderer.autoClear;
    renderer.setRenderTarget(null);
    renderer.autoClear = true;
    renderer.toneMappingExposure = 1;
    renderer.render(world.scene, camera);
    renderer.toneMappingExposure = exposure;
    renderer.autoClear = autoClear;
  }

  // ------------------------------------------------------------------ masuk dan keluar

  function fadeTo(on) {
    if (!fade || instant) return Promise.resolve();
    fade.dataset.on = String(on);
    return new Promise((resolve) => window.setTimeout(resolve, FADE_MS));
  }

  /** Masuk ke ruang POP. Mengembalikan false bila sudah aktif. */
  async function enter() {
    if (active || leaving) return false;
    leaving = true; // cegah masuk dua kali selama fade
    await fadeTo(true);
    ensureBuilt();
    player.x = SPAWN.x;
    player.z = SPAWN.z;
    player.yaw = SPAWN.yaw;
    player.pitch = 0;
    charRot = player.yaw + Math.PI;
    camInit = false;
    time = 0;
    active = true;
    leaving = false;
    session.reset();
    hud.show();
    hud.setView(view);
    hud.setSession(session.state);
    syncHud(true);
    paintScreens();
    input.attach();
    onActive?.(true);
    resize();
    await fadeTo(false);
    return true;
  }

  async function leave(reason = 'keluar') {
    if (!active || leaving) return false;
    if (session.state.working) {
      hud.flash('Selesaikan pekerjaan yang sedang berjalan dulu.', 'warn', 2000);
      return false;
    }
    leaving = true;
    await fadeTo(true);
    input.detach();
    hud.hide();
    hud.closeTerminal();
    setHeld(null);
    active = false;
    leaving = false;
    onActive?.(false);
    onExit?.({ reason });
    await fadeTo(false);
    return true;
  }

  function dispose() {
    if (active) {
      input.detach();
      hud.hide();
      active = false;
    }
    setHeld(null);
    if (avatar) {
      avatar.group.traverse((o) => {
        o.geometry?.dispose?.();
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of mats) m.dispose();
      });
    }
    world?.dispose();
    world = null;
    avatar = null;
  }

  return {
    enter,
    leave,
    updateFrame,
    dispose,
    isActive: () => active,
    /** Modal HUD (papan, hasil, terminal) sedang terbuka: Esc menutup modal dulu. */
    isModalOpen: () => hud.isModalOpen(),
    closeModal() {
      if (!hud.isModalOpen()) return false;
      hud.closeBoard();
      hud.closeResult();
      hud.closeTerminal();
      return true;
    },
    openTerminal: (title, el) => hud.openTerminal(title, el),
    closeTerminal: () => hud.closeTerminal(),
    flash: (text, tone, ms) => hud.flash(text, tone, ms),
    get session() {
      return session;
    },
    /** Jembatan uji/demo. */
    debug: {
      get player() { return player; },
      teleport(id) {
        const s = stationById(id);
        if (!s) return false;
        player.x = s.x;
        player.z = s.z;
        aimAt(s);
        charRot = player.yaw + Math.PI;
        camInit = false;
        return true;
      },
      interact,
      tick: (dt) => handleEvents(session.tick(dt)),
      get world() { return world; },
    },
  };
}
