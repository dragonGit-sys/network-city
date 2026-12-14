/**
 * POV Teknisi: kamera orang pertama/ketiga di kota yang sama.
 *
 * Fase 1 sengaja tidak mengubah gameplay. Saat aktif, `CameraRig` berhenti
 * memperbarui kamera dan modul ini mengemudikan `perspCamera` langsung, jadi
 * langit, kabut, bayangan, dan post-processing tetap memakai jalur render kota.
 */
import * as THREE from 'three';
import { buildTechnician } from './technician.js';
import { createPovHud } from './hud.js';
import { createPovInput } from './input.js';
import { angleLerp, clampPitch, findSpawn, isBlocked, movePlayer } from './player.js';
import { cameraBlocked, cameraTargets, EYE_HEIGHT } from './camera.js';
import { readPovView, writePovView } from '../ui/storage.js';

const ENTER_SECONDS = 0.55;
const EXIT_SECONDS = 0.45;
const POV_FOV = 62;
const POV_NEAR = 0.15;
const RETURN_DIST = 220;
const RETURN_EL = 0.9;
/** Batas jelajah dari titik masuk supaya pemain tidak tersesat ke ujung peta. */
export const WORK_RADIUS = 140;

const smoothstep = (t) => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};

const vector = (p) => new THREE.Vector3(p.x, p.y, p.z);

export function createPov({
  viewport,
  canvas,
  site,
  reducedMotion = false,
  initialView = null,
  onInspect,
  onExit,
  onActive,
  onToast,
  onRide,
  onSkipRide,
}) {
  const avatar = buildTechnician();
  avatar.group.visible = false;
  viewport.scene.add(avatar.group);

  const player = { x: 0, z: 0, yaw: 0, pitch: 0 };
  const focusVec = new THREE.Vector3();
  const startPos = new THREE.Vector3();
  const startLook = new THREE.Vector3();
  const endPos = new THREE.Vector3();
  const endLook = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpVec = new THREE.Vector3();
  const tmpLook = new THREE.Vector3();

  let active = false;
  let phase = 'idle'; // idle | enter | active | exit
  let mode = 'walk'; // walk | ride
  let ride = null; // { van, ticketId }
  let view = initialView === 'first' ? 'first' : readPovView();
  let transition = 0;
  let transitionDur = 0;
  let camInit = false;
  let time = 0;
  let charRot = 0;
  let blocked = false;
  let nearby = null;
  let bounds = null;
  let working = false;
  let savedCamera = null;
  // Tiket van yang sedang dinaiki saat keluar; dibaca finishExit() untuk onExit.
  let exitRideTicketId = null;
  // Tawaran ikut van yang sedang tampil di HUD ({ticketId, text}); E menerimanya.
  let offer = null;
  const instant = Boolean(
    reducedMotion ||
      (typeof navigator !== 'undefined' && navigator.webdriver) ||
      document.documentElement.dataset.reduceMotion === 'true',
  );

  const hud = createPovHud({
    onInspect: (id) => {
      if (!blocked) onInspect?.(id);
    },
    onToggleView: () => setView(view === 'third' ? 'first' : 'third'),
    onExit: () => exit(),
    onRide: (ticketId) => onRide?.(ticketId),
    onSkipRide: () => onSkipRide?.(),
  });

  const input = createPovInput({
    canvas,
    onLook: (dx, dy) => {
      player.yaw -= dx;
      player.pitch = clampPitch(player.pitch - dy);
    },
    onInteract: () => {
      if (blocked) return;
      if (nearby) onInspect?.(nearby.id);
      // Tidak ada node di dekat: E menerima tawaran ikut van bila ada.
      else if (offer?.ticketId) onRide?.(offer.ticketId);
    },
    onToggleView: () => setView(view === 'third' ? 'first' : 'third'),
    isBlocked: () => blocked,
  });
  input.setOnStick((v) => hud.setStick(v.x, v.y));

  const camera = viewport.perspCamera;

  function currentTargets() {
    return cameraTargets(player, view, (x, z) => cameraBlocked(site, x, z));
  }

  function applyTargets(targets, instantPose, dt = 0) {
    const k = instantPose ? 1 : 1 - Math.exp(-dt * 12);
    if (!camInit || instantPose) {
      camera.position.set(targets.pos.x, targets.pos.y, targets.pos.z);
      camLook.set(targets.look.x, targets.look.y, targets.look.z);
      camInit = true;
    } else {
      camera.position.lerp(vector(targets.pos), k);
      camLook.lerp(vector(targets.look), k);
    }
    camera.lookAt(camLook);
    avatar.group.position.set(player.x, 0, player.z);
    avatar.group.rotation.y = charRot;
    avatar.head.visible = view === 'third' && targets.headVisible;
    avatar.group.visible = view !== 'first';
    focusVec.set(player.x, 0, player.z);
  }

  function setView(next) {
    if (next !== 'first' && next !== 'third') return;
    if (view === next) return;
    view = next;
    writePovView(view);
    camInit = false;
    hud.setView(view);
    if (mode === 'ride') {
      hud.setRideMode(view === 'first' ? 'cabin' : 'chase');
      applyRideTargets(0, true);
      return;
    }
    if (phase === 'enter') {
      const end = currentTargets();
      endPos.set(end.pos.x, end.pos.y, end.pos.z);
      endLook.set(end.look.x, end.look.y, end.look.z);
    } else if (phase === 'active') {
      applyTargets(currentTargets(), true);
    }
  }

  function enter({ x, z, yaw = 0, pitch = 0 }) {
    if (active) return;
    if (phase === 'exit') finishExit();
    player.x = Number.isFinite(x) ? x : 0;
    player.z = Number.isFinite(z) ? z : 0;
    player.yaw = Number.isFinite(yaw) ? yaw : 0;
    player.pitch = clampPitch(pitch);
    charRot = player.yaw + Math.PI;
    bounds = { x: player.x, z: player.z, r: WORK_RADIUS };

    savedCamera = {
      fov: camera.fov,
      near: camera.near,
      mode: viewport.getCameraMode(),
    };
    // Ambil posisi kamera yang benar-benar terlihat SEBELUM berganti mode:
    // saat ortho, `perspCamera` menyimpan posisi lama yang bisa di bawah tanah.
    const visibleCamera = viewport.camera;
    startPos.copy(visibleCamera.position);
    visibleCamera.getWorldDirection(tmpDir);
    startLook.copy(visibleCamera.position).addScaledVector(tmpDir, 30);

    if (savedCamera.mode === 'ortho') viewport.setCameraMode('persp');
    camera.fov = POV_FOV;
    camera.near = POV_NEAR;
    camera.updateProjectionMatrix();

    camInit = false;
    avatar.group.position.set(player.x, 0, player.z);
    avatar.group.rotation.y = charRot;
    avatar.group.visible = view !== 'first';
    avatar.head.visible = view === 'third';
    focusVec.set(player.x, 0, player.z);

    active = true;
    phase = 'enter';
    transition = 0;
    transitionDur = instant ? 0 : ENTER_SECONDS;
    time = 0;
    hud.setView(view);
    hud.setRideMode(null);
    hud.show();
    hud.setBlocked(false);
    input.attach();
    onActive?.(true);
    if (!transitionDur) {
      phase = 'active';
      applyTargets(currentTargets(), true);
    } else {
      const end = currentTargets();
      endPos.set(end.pos.x, end.pos.y, end.pos.z);
      endLook.set(end.look.x, end.look.y, end.look.z);
    }
  }

  function exit({ instant: forceInstant = false } = {}) {
    if (!active || phase === 'exit' || phase === 'idle') return;
    exitRideTicketId = ride?.ticketId ?? null;
    if (phase === 'enter' && instant) {
      finishExit();
      return;
    }
    input.detach();
    hud.hide();
    avatar.group.visible = false;
    nearby = null;
    working = false;
    if (ride?.van?.group) ride.van.group.visible = true;
    ride = null;
    mode = 'walk';
    hud.setRideMode(null);
    hud.setRideOffer(null);

    startPos.copy(camera.position);
    startLook.copy(camLook);
    const ce = Math.cos(RETURN_EL);
    endPos.set(
      player.x + Math.sin(player.yaw) * ce * RETURN_DIST,
      Math.sin(RETURN_EL) * RETURN_DIST,
      player.z + Math.cos(player.yaw) * ce * RETURN_DIST,
    );
    endLook.set(player.x, 0, player.z);

    phase = 'exit';
    transition = 0;
    transitionDur = forceInstant || instant ? 0 : EXIT_SECONDS;
    if (!transitionDur) {
      camera.position.copy(endPos);
      camera.lookAt(endLook);
      finishExit();
    }
  }

  function finishExit() {
    const wasActive = active;
    active = false;
    phase = 'idle';
    camInit = false;
    avatar.group.visible = false;
    if (savedCamera) {
      camera.fov = savedCamera.fov;
      camera.near = savedCamera.near;
      camera.updateProjectionMatrix();
      if (savedCamera.mode === 'ortho') viewport.setCameraMode('ortho');
      savedCamera = null;
    }
    if (wasActive) {
      onActive?.(false);
      onExit?.({
        x: player.x,
        z: player.z,
        yaw: player.yaw,
        mode: viewport.getCameraMode(),
        rideTicketId: exitRideTicketId,
      });
      exitRideTicketId = null;
    }
  }

  function updateFrame(dt, { blocked: isBlocked = false } = {}) {
    if (!active) return;
    blocked = Boolean(isBlocked);
    hud.setBlocked(blocked);
    const step = Math.min(Math.max(dt, 0), 0.1);
    time += step;

    if (phase === 'enter') {
      transition += step;
      const k = smoothstep(transition / Math.max(0.0001, transitionDur));
      camera.position.lerpVectors(startPos, endPos, k);
      camLook.lerpVectors(startLook, endLook, k);
      camera.lookAt(camLook);
      avatar.group.position.set(player.x, 0, player.z);
      avatar.group.rotation.y = charRot;
      avatar.update(step, time, 0, false);
      if (transition >= transitionDur) {
        phase = 'active';
        applyTargets(currentTargets(), true);
      }
      return;
    }

    if (phase === 'exit') {
      transition += step;
      const k = smoothstep(transition / Math.max(0.0001, transitionDur));
      camera.position.lerpVectors(startPos, endPos, k);
      camLook.lerpVectors(startLook, endLook, k);
      camera.lookAt(camLook);
      if (transition >= transitionDur) finishExit();
      return;
    }

    if (mode === 'ride') {
      updateRide(step);
      return;
    }

    const move = input.getMove();
    const result =
      blocked || !move.forward && !move.strafe
        ? { moved: false, dx: 0, dz: 0, distance: 0 }
        : movePlayer(player, { ...move, dt: step, site, bounds });

    const amount = Math.min(1, Math.hypot(move.forward, move.strafe));
    const moving = result.moved ? amount : 0;
    if (result.moved) {
      charRot = angleLerp(charRot, Math.atan2(result.dx, result.dz), 1 - Math.exp(-step * 10));
    }
    avatar.group.position.set(player.x, 0, player.z);
    avatar.group.rotation.y = charRot;
    avatar.update(step, time, moving * (move.run ? 2 : 1), working);
    applyTargets(currentTargets(), false, step);
  }

  function applyRideTargets(dt, snap = false) {
    if (!ride) return;
    const van = ride.van;
    // Dari dalam kabin, badan van menutup kamera; sembunyikan model dan
    // gunakan lapisan dashboard di HUD sebagai pengganti.
    if (van.group) van.group.visible = view !== 'first';
    const h = Number.isFinite(van.heading) ? van.heading : 0;
    const fx = Math.cos(h);
    const fz = -Math.sin(h);
    let px;
    let py;
    let pz;
    let lx;
    let ly;
    let lz;
    if (view === 'first') {
      // Kabin: sedikit di belakang kaca depan, setinggi mata pengemudi.
      px = van.x + fx * 1.55;
      py = 2.05;
      pz = van.z + fz * 1.55;
      lx = van.x + fx * 24;
      ly = 1.65;
      lz = van.z + fz * 24;
    } else {
      px = van.x - fx * 7.2;
      py = 4.35;
      pz = van.z - fz * 7.2;
      lx = van.x + fx * 8;
      ly = 1.5;
      lz = van.z + fz * 8;
    }
    if (snap || !camInit) {
      camera.position.set(px, py, pz);
      camLook.set(lx, ly, lz);
      camera.lookAt(camLook);
      camInit = true;
      return;
    }
    const k = 1 - Math.exp(-dt * (view === 'first' ? 11 : 4.5));
    camera.position.lerp(tmpVec.set(px, py, pz), k);
    camLook.lerp(tmpLook.set(lx, ly, lz), k);
    camera.lookAt(camLook);
  }

  function updateRide(step) {
    if (!ride) {
      mode = 'walk';
      return;
    }
    const van = ride.van;
    player.x = van.x;
    player.z = van.z;
    player.yaw = van.heading;
    player.pitch = 0;
    charRot = van.heading + Math.PI;
    focusVec.set(player.x, 0, player.z);
    avatar.group.visible = false;
    applyRideTargets(step, false);
  }

  function rideVan(van, ticketId) {
    if (!van || !active) return false;
    ride = { van, ticketId: ticketId ?? null };
    mode = 'ride';
    phase = 'active';
    blocked = false;
    nearby = null;
    working = false;
    hud.setBlocked(false);
    hud.setNearby(null);
    hud.setRideOffer(null);
    hud.setRideMode(view === 'first' ? 'cabin' : 'chase');
    player.x = van.x;
    player.z = van.z;
    player.yaw = van.heading;
    player.pitch = 0;
    charRot = van.heading + Math.PI;
    avatar.group.visible = false;
    camInit = false;
    applyRideTargets(0, true);
    return true;
  }

  /** Turun dari van di dekat node tiket, kembali ke kontrol jalan kaki. */
  function arriveFromVan({ x, z, yaw = 0 } = {}) {
    const spot = spawnNear(x, z, yaw);
    if (spot) {
      player.x = spot.x;
      player.z = spot.z;
      player.yaw = spot.yaw;
      player.pitch = 0;
    }
    if (ride?.van?.group) ride.van.group.visible = true;
    ride = null;
    mode = 'walk';
    working = false;
    bounds = { x: player.x, z: player.z, r: WORK_RADIUS };
    charRot = player.yaw + Math.PI;
    camInit = false;
    hud.setRideMode(null);
    hud.setView(view);
    hud.setRideOffer(null);
    avatar.group.visible = view !== 'first';
    avatar.head.visible = view === 'third';
    avatar.group.position.set(player.x, 0, player.z);
    avatar.group.rotation.y = charRot;
    focusVec.set(player.x, 0, player.z);
    applyTargets(currentTargets(), true);
    return { x: player.x, z: player.z, yaw: player.yaw };
  }

  function setWorking(value) {
    working = Boolean(value);
  }

  function isRiding() {
    return Boolean(active && mode === 'ride' && ride);
  }

  function setRideOffer(info) {
    if (!active || mode === 'ride') {
      offer = null;
      hud.setRideOffer(null);
      return;
    }
    offer = info ?? null;
    hud.setRideOffer(info);
  }

  /** ETA dan tujuan selama menumpang; null menyembunyikannya. */
  function setRideStatus(text) {
    hud.setRideStatus(active && mode === 'ride' ? text : null);
  }

  function spawnNear(x, z, yaw = 0) {
    const radius = 0.34;
    // Untuk tiang/ODP, berdiri beberapa meter di sepanjang jalan menghindari
    // kamera orang pertama yang menempel di tiang.
    const hit = site?.nearestSeg?.(x, z, 40);
    if (hit?.seg) {
      const s = hit.seg;
      const len = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
      const dx = (s.bx - s.ax) / len;
      const dz = (s.bz - s.az) / len;
      for (const off of [4, -4, 6, -6, 2.5, -2.5]) {
        const px = x + dx * off;
        const pz = z + dz * off;
        const road = site.roadsideSpot?.(px, pz, { radius, margin: 1.1, maxSnap: 24 });
        if (!road || isBlocked(site, road.x, road.z, radius)) continue;
        if (Math.hypot(road.x - x, road.z - z) < Math.abs(off) * 0.7) continue;
        return { x: road.x, z: road.z, yaw, pitch: 0 };
      }
    }
    // Berdiri di bahu jalan terdekat lebih masuk akal daripada muncul di
    // tengah tiang/gedung. roadsideSpot juga menghindari tapak jaringan.
    const roadside = site?.roadsideSpot?.(x, z, { radius, margin: 1, maxSnap: 60 });
    if (roadside && !isBlocked(site, roadside.x, roadside.z, radius)) {
      return { x: roadside.x, z: roadside.z, yaw, pitch: 0 };
    }
    const spot = findSpawn(site, x, z);
    if (!spot) return null;
    return { x: spot.x, z: spot.z, yaw, pitch: 0 };
  }

  /** Jembatan skrip uji/demo: pindahkan pemain tanpa menunggu jalan kaki. */
  function setPose({ x, z, yaw, pitch } = {}) {
    if (Number.isFinite(x)) player.x = x;
    if (Number.isFinite(z)) player.z = z;
    if (Number.isFinite(yaw)) {
      player.yaw = yaw;
      charRot = yaw + Math.PI;
    }
    if (Number.isFinite(pitch)) player.pitch = clampPitch(pitch);
    camInit = false;
    avatar.group.position.set(player.x, 0, player.z);
    avatar.group.rotation.y = charRot;
    focusVec.set(player.x, 0, player.z);
    if (phase === 'active') applyTargets(currentTargets(), true);
  }

  function enterAt(x, z, yaw = 0) {
    const spot = spawnNear(x, z, yaw);
    if (!spot) {
      onToast?.('Tidak ada tempat berdiri', 'Titik itu tertutup bangunan. Coba di jalan terdekat.', 'warn');
      return false;
    }
    enter(spot);
    return true;
  }

  function toggleAt(x, z, yaw = 0) {
    if (active) {
      exit();
      return true;
    }
    return enterAt(x, z, yaw);
  }

  return {
    enter,
    enterAt,
    exit,
    toggleAt,
    updateFrame,
    setView,
    setNearby(info) {
      nearby = info ?? null;
      hud.setNearby(nearby);
    },
    setPose,
    spawnNear,
    rideVan,
    arriveFromVan,
    setWorking,
    setRideOffer,
    setRideStatus,
    isRiding,
    isActive: () => active,
    isFirstPerson: () => view === 'first',
    getView: () => view,
    getPhase: () => phase,
    getMode: () => mode,
    get position() {
      return { x: player.x, z: player.z, yaw: player.yaw, pitch: player.pitch };
    },
    get focus() {
      return focusVec;
    },
    get eyeHeight() {
      return EYE_HEIGHT;
    },
    avatar,
  };
}
