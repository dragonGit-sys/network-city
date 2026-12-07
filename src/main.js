import './ui/styles.css';
import * as THREE from 'three';
import { createViewport, CameraRig } from './render/scene.js';
import { loadCityData, buildCity } from './world/city.js';
import { buildTopology } from './state/topology.js';
import { createNetworkView } from './world/networkView.js';
import { TechnicianVan } from './world/vehicle.js';
import { createTraffic } from './world/traffic.js';
import { loadRail, createRail } from './world/rail.js';
import { createHud } from './ui/hud.js';
import { createPanels } from './ui/panels.js';
import {
  createGame,
  startGame,
  stepGame,
  activeTicket,
  installHouse,
  dispatchTo,
  resolveNoc,
  applyMitigation,
  startBackbone,
  startExtension,
  pickCandidate,
  adjustNeed,
  workFor,
  SOC_OPTIONS,
} from './state/game.js';
import { runCommand } from './sim/commands.js';
import { findPath, pathToPoints } from './sim/pathfind.js';
import { startLoop } from './core/loop.js';
import { linkBudget, installCost } from './state/network.js';
import { rupiah, rupiahShort, countdown } from './util/format.js';
import { sfx } from './audio/sfx.js';

const canvas = document.getElementById('viewport');
const viewport = createViewport(canvas);

let city = null;
let topology = null;
let view = null;
let van = null;
let traffic = null;
let rail = null;
let game = null;
let rig = null;
let panels = null;
let hud = null;
let housePicker = null;

let tool = 'inspect';
let selectedNodeId = null;
let preview = null;
let hudTimer = 0;
let overlayTimer = 0;
let lastHover = 0;

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

hud = createHud({
  onStart: () => beginShift(),
  onPause: () => togglePause(),
  onSpeed: () => cycleSpeed(),
  onToggleQueue: () => hud.toggleQueue(),
  onSelectTicket: (id) => selectTicket(id),
  onTool: (next) => setTool(next),
  onHelp: () => hud.showGuide(),
  onRestart: () => window.location.reload(),
  onCloseOverlay: () => {
    rig.enabled = true;
  },
});

panels = createPanels(document.getElementById('panel'), {
  onAction: handleAction,
  onCommand: (raw) => {
    sfx.click();
    const result = runCommand(game, raw, {
      topology,
      dispatch: dispatchTechnician,
      buildBackbone: (odpId, mode) => {
        const outcome = startBackbone(game, odpId, mode);
        if (outcome.ok) {
          renderPanel();
          updateHint();
        }
        return outcome;
      },
      startExtension: (odpId) => {
        const outcome = startExtension(game, odpId);
        if (outcome.ok) renderPanel();
        return outcome;
      },
    });
    if (result.clear) panels.terminal.clear();
    return result.lines;
  },
});

hud.showOverlay(`
  <p class="eyebrow">Memuat</p>
  <h1>Menyiapkan kota</h1>
  <p class="lede">Membaca data OpenStreetMap Kebayoran Baru dan menyusun diorama. Sebentar.</p>
`);

boot();

async function boot() {
  try {
    const data = await loadCityData('data/city.json');
    city = buildCity(data);
    viewport.scene.add(city.group);

    topology = buildTopology(city);
    view = createNetworkView(viewport.scene, topology);
    van = new TechnicianVan(viewport.scene);
    traffic = createTraffic(viewport.scene, city);
    const railData = await loadRail().catch(() => null);
    rail = railData ? createRail(viewport.scene, railData, { bounds: city.bounds }) : null;
    game = createGame(topology);
    // Kabel feeder dari data center ke ODC dan ODP yang sudah tersambung: kelihatan sejak awal.
    for (const odc of topology.odcs) {
      if (odc.feeder) view.addBackbone({ from: 'POP', odpId: odc.id, points: odc.feeder.points, mode: 'udara' });
    }
    for (const odp of topology.odps) {
      if (odp.backbone) {
        view.addBackbone({
          from: odp.backbone.from,
          odpId: odp.id,
          points: odp.backbone.points,
          mode: odp.backbone.mode,
        });
      }
    }
    housePicker = createHousePicker(topology);

    rig = new CameraRig(viewport.camera, canvas, {
      onPick: handlePick,
      onHover: handleHover,
    });
    rig.enabled = false;

    startLoop({ onUpdate: update, onRender: render });
    hud.startCard();
  } catch (error) {
    hud.showOverlay(`
      <p class="eyebrow">Gagal</p>
      <h1>Kota tidak bisa dimuat</h1>
      <p class="lede">${String(error.message ?? error)}</p>
      <div class="overlay-actions">
        <button class="btn btn-primary" data-action="restart" type="button">Muat ulang</button>
      </div>
    `);
  }
}

function createHousePicker(topologyRef) {
  const geometry = new THREE.CylinderGeometry(5.4, 5.4, 9, 6);
  const material = new THREE.MeshBasicMaterial({ visible: false });
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, topologyRef.houses.length));
  const dummy = new THREE.Object3D();
  topologyRef.houses.forEach((house, index) => {
    dummy.position.set(house.x, 4.2, house.z);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  viewport.scene.add(mesh);
  return mesh;
}

function beginShift() {
  sfx.unlock();
  if (!game) return;
  if (game.status === 'ready') {
    startGame(game);
    rig.enabled = true;
    rig.intro();
    hud.setHint('Klik tiket di antrean untuk mulai · klik ODP lalu rumah untuk memasang kabel');
  }
}

function togglePause() {
  if (!game || game.status !== 'playing') return;
  game.paused = !game.paused;
  sfx.click();
  hud.update(game);
}

function cycleSpeed() {
  if (!game) return;
  game.speed = game.speed === 1 ? 2 : game.speed === 2 ? 3 : 1;
  sfx.click();
  hud.update(game);
}

function setTool(next) {
  tool = next;
  hud.setTool(next);
  sfx.click();
  if (next === 'terminal') {
    openTerminal();
  } else if (next === 'cable') {
    const ticket = activeTicket(game);
    if (ticket?.type === 'rtnet') {
      selectOdp(ticket.payload.odpId, true);
      panels.render({ kind: 'ticket', ticket }, buildContext());
    } else {
      hud.toast('Alat kabel', 'Butuh tiket pemasangan RT/RW net yang aktif.', 'warn');
    }
  }
  updateHint();
}

function openTerminal() {
  if (!game) return;
  const ticket = activeTicket(game);
  if (ticket?.type === 'noc' && panels.view?.kind !== 'ticket') {
    panels.render({ kind: 'ticket', ticket }, buildContext());
    return;
  }
  if (panels.view?.kind === 'terminal') {
    panels.terminal.focus();
    return;
  }
  panels.render({ kind: 'terminal' }, buildContext());
}

function selectOdp(id, fly = true) {
  const odp = topology.nodes.get(id);
  if (!odp) return;
  selectedNodeId = id;
  view.setSelected(id);
  const ticket = activeTicket(game);
  const candidates =
    ticket?.type === 'rtnet' && ticket.payload.odpId === id
      ? odp.houses.filter((house) => !house.installed)
      : [];
  view.setCandidates(candidates);
  if (fly) rig.flyTo(odp.x, odp.z, 175);
  preview = null;
  updateHint();
}

function refreshCandidates() {
  const ticket = activeTicket(game);
  const odp = selectedNodeId ? topology.nodes.get(selectedNodeId) : null;
  if (!ticket || ticket.type !== 'rtnet' || !odp) {
    view.clearCandidates();
    return;
  }
  view.setCandidates(odp.houses.filter((house) => !house.installed));
}

function selectTicket(id) {
  const ticket = game?.tickets.find((t) => t.id === id && t.state === 'open');
  if (!ticket) return;
  game.activeId = id;
  // Tutup antrean setelah klik selesai diproses, supaya kartu yang diketuk
  // tidak hilang di tengah gesture (dan tidak ada kedipan di mobile).
  requestAnimationFrame(() => hud.closeQueue());
  sfx.click();

  if (ticket.type === 'rtnet') {
    selectOdp(ticket.payload.odpId, true);
    tool = 'cable';
    hud.setTool('cable');
    panels.render({ kind: 'ticket', ticket }, buildContext());
  } else if (ticket.type === 'noc') {
    tool = 'terminal';
    hud.setTool('terminal');
    const node = topology.nodes.get(ticket.payload.odpId);
    selectedNodeId = ticket.payload.odpId;
    view.setSelected(ticket.payload.odpId);
    view.clearCandidates();
    rig.flyTo(node.x, node.z, 190);
    panels.render({ kind: 'ticket', ticket }, buildContext());
    panels.terminal.print(`Alarm ${ticket.payload.odpId} aktif. Ketik "alarms" lalu "ping ${ticket.payload.odpId}".`, 'warn');
  } else {
    const node = topology.nodes.get(ticket.payload.nodeId);
    selectedNodeId = ticket.payload.nodeId;
    view.setSelected(ticket.payload.nodeId);
    view.clearCandidates();
    rig.flyTo(node.x, node.z, 250);
    panels.render({ kind: 'ticket', ticket }, buildContext());
  }
  updateHint();
}

function handlePick(x, y) {
  if (!game || game.status !== 'playing') return;
  pointer.set(0, 0);
  raycaster.setFromCamera(toNdc(x, y), viewport.camera);

  const nodeHits = raycaster.intersectObjects(view.pickables, true);
  if (nodeHits.length) {
    const id = nodeHits[0].object.userData.nodeId;
    if (id) {
      handleNodeClick(id);
      return;
    }
  }

  const houseHits = raycaster.intersectObject(housePicker, false);
  if (houseHits.length) {
    const house = topology.houses[houseHits[0].instanceId];
    if (house) {
      handleHouseClick(house);
      return;
    }
  }

  closePanel();
}

function toNdc(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  return pointer;
}

function handleNodeClick(id) {
  const node = topology.nodes.get(id);
  if (!node) return;
  const ticket = activeTicket(game);

  if (ticket?.type === 'rtnet' && ticket.payload.odpId === id) {
    selectOdp(id);
    panels.render({ kind: 'ticket', ticket }, buildContext());
    sfx.click();
    return;
  }

  if (tool === 'cable' && node.kind === 'odp') {
    selectOdp(id);
    const target = activeTicket(game);
    if (target?.type === 'rtnet' && target.payload.odpId !== id) {
      hud.toast('ODP salah', `Tiket menargetkan ${target.payload.odpId}.`, 'warn');
    }
    sfx.click();
    return;
  }

  selectedNodeId = id;
  view.setSelected(id);
  view.clearCandidates();
  rig.flyTo(node.x, node.z, node.kind === 'pop' ? 280 : 185);
  panels.render({ kind: 'node', node }, buildContext());
  sfx.click();
}

function handleHouseClick(house) {
  const ticket = activeTicket(game);
  if (ticket?.type === 'rtnet') {
    if (!selectedNodeId) {
      hud.toast('Pilih ODP dulu', `Klik ${ticket.payload.odpId}, lalu klik rumah.`, 'warn');
      return;
    }
    if (ticket.payload.odpId !== selectedNodeId) {
      hud.toast('ODP tidak cocok', `Tiket ini untuk ${ticket.payload.odpId}.`, 'warn');
      return;
    }
    const result = installHouse(game, selectedNodeId, house.id);
    if (!result.ok) hud.toast('Pemasangan ditolak', result.reason, 'bad');
    return;
  }

  if (house.installed) {
    hud.toast(`${house.id} aktif`, `Terhubung ke ${house.odpId}.`, 'ok');
  } else {
    hud.toast(`${house.id} belum berlangganan`, 'Ambil tiket pemasangan RT/RW net dulu.', '');
  }
}

function handleHover(x, y) {
  if (!game || game.status !== 'playing' || tool !== 'cable' || !selectedNodeId) return;
  const now = performance.now();
  if (now - lastHover < 160) return;
  lastHover = now;
  raycaster.setFromCamera(toNdc(x, y), viewport.camera);
  const hits = raycaster.intersectObject(housePicker, false);
  const house = hits.length ? topology.houses[hits[0].instanceId] : null;
  if (!house || house.installed || house.odpId !== selectedNodeId) {
    preview = null;
    return;
  }
  const odp = topology.nodes.get(selectedNodeId);
  const meters = Math.hypot(house.x - odp.x, house.z - odp.z);
  preview = { meters, budget: linkBudget(meters), cost: installCost(meters), houseId: house.id };
}

function dispatchTechnician(odpId) {
  if (!game) return { ok: false, reason: 'Simulasi belum berjalan.' };
  const result = dispatchTo(game, odpId);
  if (!result.ok) return result;

  const odp = topology.nodes.get(odpId);
  const path = findPath(topology.graph, topology.pop.nodeId, odp.nodeId);
  if (!path) {
    return { ok: false, reason: `Rute jalan ke ${odpId} tidak ditemukan.` };
  }
  const points = pathToPoints(topology.graph, path);
  const { ticket } = result;
  van.send(points, {
    onArrive: () => {
      resolveNoc(game, ticket.id);
      view.pulseAt(odp.x, odp.z, 0x5fd393);
    },
  });
  sfx.dispatch();
  return { ok: true, eta: van.total / van.speed, hops: path.length };
}

function handleAction(action) {
  if (!action) return;
  if (action === 'close') {
    closePanel();
    return;
  }
  if (action === 'focus') {
    const node = selectedNodeId ? topology.nodes.get(selectedNodeId) : null;
    if (node) rig.flyTo(node.x, node.z, 175);
    return;
  }
  if (action.startsWith('tool:')) {
    setTool(action.slice(5));
    return;
  }
  if (action === 'dispatch') {
    const ticket = panels.view?.kind === 'ticket' ? panels.view.ticket : activeTicket(game);
    if (!ticket) return;
    const odpId = ticket.payload.odpId;
    const result = dispatchTechnician(odpId);
    if (!result.ok) {
      panels.terminal.print(result.reason, 'bad');
      hud.toast('Gagal kirim teknisi', result.reason, 'bad');
    } else {
      panels.terminal.print(`dispatch ${odpId} — ETA ${Math.round(result.eta)} detik.`, 'ok');
      hud.toast('Teknisi berangkat', `Menuju ${odpId} · ${Math.round(result.eta)} detik`, 'warn');
    }
    return;
  }
  if (action.startsWith('soc:')) {
    mitigate(action.slice(4));
    return;
  }
  if (action.startsWith('backbone:')) {
    buildBackbone(action.slice(9));
    return;
  }
  if (action === 'extend-server') {
    startServerCabang();
    return;
  }
  if (action.startsWith('open-ticket:')) {
    selectTicket(action.split(':')[1]);
    return;
  }
  if (action.startsWith('pick-odp:')) {
    const ticket = panels.view?.kind === 'ticket' ? panels.view.ticket : activeTicket(game);
    if (!ticket) return;
    const odpId = action.slice(9);
    const result = pickCandidate(game, ticket.id, odpId);
    if (!result.ok) {
      hud.toast('Area tidak bisa dipilih', result.reason, 'bad');
      return;
    }
    selectedNodeId = odpId;
    view?.setSelected(odpId);
    panels.refresh(buildContext());
    updateHint();
    return;
  }
  if (action.startsWith('need:')) {
    const ticket = panels.view?.kind === 'ticket' ? panels.view.ticket : activeTicket(game);
    if (!ticket) return;
    const delta = action.endsWith('+1') ? 1 : -1;
    const result = adjustNeed(game, ticket.id, delta);
    if (result.ok) {
      panels.refresh(buildContext());
      updateHint();
    }
    return;
  }
}

function renderPanel() {
  if (panels.view) panels.render(panels.view, buildContext());
}

function buildBackbone(mode) {
  const ticket = panels.view?.kind === 'ticket' ? panels.view.ticket : activeTicket(game);
  const odpId = ticket?.payload?.odpId ?? selectedNodeId;
  if (!odpId) return;
  const result = startBackbone(game, odpId, mode);
  if (!result.ok) {
    hud.toast('Jalur gagal dibangun', result.reason, 'bad');
    return;
  }
  sfx.install();
  hud.toast(
    `Jalur ${mode === 'galian' ? 'galian' : 'kabel udara'} dimulai`,
    `${result.work.odpId} · ${result.work.meters} m · ${rupiah(result.work.cost)} · ${Math.round(result.work.seconds)} detik`,
    'warn',
  );
  renderPanel();
  updateHint();
}

function startServerCabang() {
  const node = panels.view?.kind === 'node' ? panels.view.node : selectedNodeId ? topology.nodes.get(selectedNodeId) : null;
  if (!node) return;
  const result = startExtension(game, node.id);
  if (!result.ok) {
    hud.toast('Server cabang gagal', result.reason, 'bad');
    return;
  }
  sfx.install();
  hud.toast(
    'Server cabang dipasang',
    `${node.id} · ${rupiah(result.work.cost)} · selesai ${Math.round(result.work.seconds)} detik`,
    'warn',
  );
  renderPanel();
}

function mitigate(key) {
  const ticket = panels.view?.kind === 'ticket' ? panels.view.ticket : activeTicket(game);
  if (!ticket || ticket.type !== 'soc') return;
  const button = document.querySelector(`[data-action="soc:${key}"]`);
  const result = applyMitigation(game, ticket.id, key);
  if (!result.ok && result.correct === false) {
    if (button) {
      button.dataset.result = 'bad';
      window.setTimeout(() => { if (button.isConnected) delete button.dataset.result; }, 1400);
    }
  } else if (result.ok) {
    if (button) button.dataset.result = 'ok';
  }
}

function closePanel() {
  panels.hide();
  selectedNodeId = null;
  view?.setSelected(null);
  view?.clearCandidates();
  preview = null;
  updateHint();
}

function buildContext() {
  const ticket = activeTicket(game);
  let vanState = null;
  if (ticket?.type === 'noc') {
    if (van?.state === 'driving') {
      vanState = { text: `Menuju lokasi · ${countdown(van.eta)}`, tone: 'warn' };
    } else if (ticket.payload.dispatched) {
      vanState = { text: 'Tiba di lokasi', tone: 'ok' };
    } else {
      vanState = { text: 'Standby di POP', tone: '' };
    }
  }
  return {
    game,
    topology,
    ticket,
    selectedOdpId: selectedNodeId,
    preview,
    vanState,
    diagnosed: Boolean(ticket?.payload?.diagnosed),
  };
}

function updateHint() {
  const ticket = activeTicket(game);
  if (!game || game.status !== 'playing') return;
  if (!ticket) {
    hud.setHint('Klik tiket di antrean · WASD geser · Q/E putar · Space jeda');
  } else if (ticket.type === 'rtnet') {
    const target = topology.nodes.get(ticket.payload.odpId);
    const work = workFor(game, ticket.payload.odpId);
    if (target && !target.fed) {
      hud.setHint(
        work
          ? `Jalur ${work.mode} ${work.meters} m sedang dibangun · ${Math.max(0, Math.round(work.doneAt - game.elapsed))} detik lagi`
          : `${target.id} belum punya backbone · pilih kabel udara atau galian di panel tiket`,
      );
    } else {
      hud.setHint(
        selectedNodeId
          ? 'Klik rumah di dalam lingkaran untuk menarik kabel · biaya dipotong dari kas'
          : `Klik ${ticket.payload.odpId} untuk mulai menarik kabel`,
      );
    }
  } else if (ticket.type === 'noc') {
    hud.setHint(`Terminal: alarms → ping ${ticket.payload.odpId} → dispatch ${ticket.payload.odpId}`);
  } else {
    hud.setHint('Pilih mitigasi lewat klik atau tombol 1–4 sebelum timer habis');
  }
}

function update(dt) {
  if (!game) return;
  rig.update(dt);
  van?.update(dt * game.speed);
  const alive = (hud.isOverlayOpen() ? 1 : game.speed) * dt;
  traffic?.update(alive);
  rail?.update(alive);

  if (!hud.isOverlayOpen()) {
    stepGame(game, dt);
    drainOutbox();
  }
  viewport.setClock(game.clock, alive === 0 ? 0 : alive, rig.cur.target);
}

function render(dt) {
  if (!game) {
    viewport.render(null);
    return;
  }
  // Di balik kartu pembuka kota hanya terlihat samar karena blur: 4 fps cukup,
  // dan thread utama tetap longgar untuk input.
  if (hud?.isOverlayOpen()) {
    overlayTimer += dt;
    if (overlayTimer < 0.25) return;
    overlayTimer = 0;
  }
  view.update(dt, viewport.camera, canvas.clientWidth, canvas.clientHeight);
  viewport.render(rig.cur.target);

  hudTimer += dt;
  if (hudTimer > 0.08) {
    hudTimer = 0;
    hud.update(game, { weather: viewport.getWeather() });
    if (panels.view) panels.refresh(buildContext());
  }
}

function drainOutbox() {
  while (game.outbox.length) {
    handleEvent(game.outbox.shift());
  }
}

function handleEvent(event) {
  switch (event.type) {
    case 'ticket': {
      const { ticket } = event;
      if (ticket.type === 'noc') {
        view.setAlarm(ticket.payload.odpId, true);
        sfx.alarm();
      }
      const tone = ticket.type === 'soc' ? 'bad' : ticket.type === 'noc' ? 'warn' : '';
      hud.toast(`Tiket baru · ${ticket.id}`, ticket.title, tone);
      break;
    }
    case 'install': {
      view.addCable(event.odp, event.house);
      view.pulseAt(event.house.x, event.house.z);
      sfx.install();
      hud.toast(
        `${event.house.id} tersambung`,
        `${Math.round(event.meters)} m · material ${rupiah(event.cost)} · biaya pasang ${rupiah(event.fee)}`,
        'ok',
      );
      refreshCandidates();
      break;
    }
    case 'backbone': {
      view.addBackbone(event.work);
      sfx.install();
      hud.toast(
        'Backbone siap',
        `${event.work.odpId} tersambung dari ${event.work.from} · ${event.work.meters} m`,
        'ok',
      );
      renderPanel();
      refreshCandidates();
      updateHint();
      break;
    }
    case 'extension': {
      view.addBackbone(event.work);
      sfx.success();
      hud.toast('Server cabang aktif', `${event.work.odpId} melayani ODP sekitar · +8 port`, 'ok');
      renderPanel();
      break;
    }
    case 'resolved': {
      sfx.success();
      hud.toast(
        'Tiket selesai',
        `${event.ticket.title} · ${event.reward > 0 ? `+${rupiah(event.reward)}` : 'tanpa bonus'}`,
        'ok',
      );
      if (event.ticket.type === 'noc') view.setAlarm(event.ticket.payload.odpId, false);
      if (panels.view?.kind === 'ticket' && panels.view.ticket.id === event.ticket.id) closePanel();
      updateHint();
      break;
    }
    case 'expired': {
      sfx.fail();
      hud.toast('Tiket gagal', event.reason ?? 'Melewati tenggat', 'bad');
      if (event.ticket.type === 'noc') view.setAlarm(event.ticket.payload.odpId, false);
      if (panels.view?.kind === 'ticket' && panels.view.ticket.id === event.ticket.id) closePanel();
      break;
    }
    case 'soc': {
      if (event.correct) {
        hud.toast('Serangan ditahan', 'Mitigasi tepat. SLA naik.', 'ok');
      } else {
        sfx.fail();
        hud.toast('Mitigasi salah', 'Kerugian Rp 250.000 · SLA turun 6%. Coba lagi.', 'bad');
      }
      break;
    }
    case 'day': {
      sfx.day();
      hud.toast(
        `Hari ${event.day} tutup buku`,
        `Pendapatan pasif ${rupiahShort(event.passive)} · opex ${rupiahShort(event.opex)}`,
        event.passive - event.opex < 0 ? 'warn' : 'ok',
      );
      break;
    }
    case 'end': {
      hud.endCard(game, event.reason);
      rig.enabled = false;
      break;
    }
    default:
      break;
  }
}

window.addEventListener('keydown', (event) => {
  const el = document.activeElement;
  const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  if (typing) return;
  if (!game) return;

  const ticket = activeTicket(game);
  const socOpen = panels.view?.kind === 'ticket' && panels.view.ticket.type === 'soc';

  if (event.code === 'Space') {
    event.preventDefault();
    togglePause();
    return;
  }
  if (event.key === 'Escape') {
    if (panels.view) closePanel();
    else if (hud.isOverlayOpen()) hud.hideOverlay();
    return;
  }
  if (event.key === 'r' || event.key === 'R') {
    rig.reset();
    return;
  }
  if (socOpen && /^[1-4]$/.test(event.key)) {
    const option = SOC_OPTIONS[Number(event.key) - 1];
    if (option) mitigate(option.key);
    return;
  }
  if (/^[1-4]$/.test(event.key)) {
    const next = ['inspect', 'cable', 'terminal'][Number(event.key) - 1];
    if (next) setTool(next);
    return;
  }
  if (event.key === 't' || event.key === 'T') {
    if (ticket?.type === 'noc') selectTicket(ticket.id);
    else openTerminal();
  }
});

window.addEventListener('resize', () => {
  viewport.resize();
});
