import './ui/styles.css';
import * as THREE from 'three';
import { createViewport, CameraRig, FOV } from './render/scene.js';
import { metersPerPixel, niceScale } from './render/view-math.js';
import { loadCityData, buildCity } from './world/city.js';
import { loadLanduse, buildLanduse } from './world/landuse.js';
import { buildVegetation } from './world/vegetation.js';
import { buildStreetLights } from './world/streetlights.js';
import { createDock } from './ui/dock.js';
import { createMinimap } from './ui/minimap.js';
import { initMapDock } from './ui/map-dock.js';
import { createStreetIndex } from './ui/street-index.js';
import { unproject, formatLatLon } from './ui/geo-format.js';
import { setMode as setWeatherMode, modifiers as weatherModifiers, weatherNotice } from './state/weather.js';
import { buildTopology, snapToRoad, reachAt, ODP_RADIUS } from './state/topology.js';
import { createNetworkView } from './world/networkView.js';
import { TechnicianVan } from './world/vehicle.js';
import { createTraffic } from './world/traffic.js';
import { loadRail, createRail, elevatedCorridorFilter } from './world/rail.js';
import { createFog, VIEW_RADIUS } from './world/fog.js';
import { createHud } from './ui/hud.js';
import { hydrateIcons } from './ui/icons.js';
import { createPanels } from './ui/panels.js';
import { createLoading } from './ui/loading.js';
import { createCitizenDialog } from './ui/citizen.js';
import { createCitizenFlow } from './ui/citizen-flow.js';
import { createDataCenter } from './ui/datacenter.js';
import { createDataCenterFlow } from './ui/datacenter-flow.js';
import { stageOf, contactFor, startSurvey, confirmSurvey, scheduleInstall } from './state/citizens.js';
import {
  createGame,
  startGame,
  spawnTicket,
  stepGame,
  activeTicket,
  installHouse,
  dispatchTo,
  resolveNoc,
  applyMitigation,
  placeNode,
  moveNode,
  cancelPlan,
  canDemolish,
  demolishNode,
  demolishPole,
  confirmNode,
  delegateTicket,
  cablePlan,
  startCable,
  upgradeFeeder,
  flipCableSide,
  moveCablePole,
  resetCableEdit,
  dropPreview,
  ticketForHouse,
  SOC_OPTIONS,
  setLabScenarios,
  buildProgress,
  finishBuilds,
  markConfigStarted,
  noteConfigHint,
  applyConfigResult,
} from './state/game.js';
import { NODE_COST, poleCost, routeToPoint, workFor, cableSources, shareExistingPoles } from './state/build.js';
import { chooseRegion, canChooseRegion } from './state/region-choice.js';
import { REGIONS, sanitizeRegion } from './state/regions.js';
import { PRESETS, setPreset, hireCrew, fireCrew } from './state/crew.js';
import { startPemicu, pemicuLevel, clusterById } from './state/marketing.js';
import { itemById, itemUnlocked, lockReason, shopCatalog } from './state/shop.js';
import { TOWER_RADIUS } from './state/power.js';
import { recordDcVisit } from './state/datacenter.js';
import { runCommand } from './sim/commands.js';
import { alarmNodeId, isLive, deadOdps } from './state/dependency.js';
import { findPath, pathToPoints } from './sim/pathfind.js';
import { startLoop } from './core/loop.js';
import { rupiah, rupiahShort, countdown } from './util/format.js';
import { sfx } from './audio/sfx.js';
import { createAmbient } from './audio/ambient.js';
import { getSoundMode, setSoundMode, SOUND_MODES } from './audio/engine.js';
import { LabClient } from './lab/client.js';
import { createLabShell } from './lab/shell.js';
import { installScenarioCommands } from './lab/scenario-commands.js';
import { guardLayout } from './ui/layout-guard.js';
import { pointAtRatio } from './world/construction-math.js';
import { serializeGame, restoreGame, saveSummary, saveProblem } from './state/save.js';
import {
  createProgress,
  sanitizeProgress,
  recordLevelResult,
  totalStars,
  startLevel,
  nextLevel,
  startFree,
  sanitizeFree,
  recordFreeRun,
} from './state/campaign.js';
import { levelRules, LEVEL_COUNT, freeTier } from './state/levels.js';
import { dateSeed, dailyChallenge, calendarDays, recordDaily, sanitizeDaily, startChallenge } from './state/challenges.js';
import {
  readSave,
  writeSave,
  clearSave,
  tutorialDone,
  setTutorialDone,
  readProgress,
  writeProgress,
  readFree,
  writeFree,
  readDaily,
  writeDaily,
  setAutoChallenge,
  takeAutoChallenge,
  setAutoContinue,
  takeAutoContinue,
  advisorsEnabled,
  setAdvisorsEnabled,
} from './ui/storage.js';
import { advisorLine, advisorFor, ADVISORS, portraitUrl } from './ui/advisor-lines.js';
import { createAdvisor, advisorHtml } from './ui/advisor.js';
import { createHouseBubbles } from './world/houseBubbles.js';
import { createBlueprint, blueprintWanted } from './world/blueprint.js';
import { bubbleKinds } from './state/bubbles.js';
import {
  beginTutorial,
  tutorialActive,
  tutorialNext,
  skipTutorial,
  noteHouseAttempt,
  currentStep,
  TUTORIAL_LENGTH,
  TUTORIAL_BONUS,
} from './state/tutorial.js';
import { createTutorialUi } from './ui/tutorial.js';
import { stepGuide, MODALS, STEP_MODALS, consequenceModal } from './ui/tutorial-content.js';

// Parameter URL untuk uji tampilan & tangkapan layar (mis. ?quality=high&hour=18&cam=ortho).
import { createPov } from './pov/index.js';
import { createSiteWork, rideableTicket, vanBusyWith, rideStatusText, REPAIR_SECONDS } from './pov/site-work.js';
import { yawToFace } from './pov/player.js';
import { isSoftwareGpu } from './render/quality.js';
const params = new URLSearchParams(window.location.search);
const forcedQuality = ['high', 'mid', 'low'].includes(params.get('quality')) ? params.get('quality') : null;
// Batas pandang visual (hanya tampilan): awan di luar radius, pan kamera, dan minimap.
// ?fog=0 mematikan semuanya (tangkapan layar/uji lama), ?fogRadius= mengubah radius.
const fogRadiusParam = Number(params.get('fogRadius'));
const viewRadius = Number.isFinite(fogRadiusParam) && fogRadiusParam > 0 ? fogRadiusParam : VIEW_RADIUS;
const fogEnabled = params.get('fog') !== '0';

const canvas = document.getElementById('viewport');
let viewport = null;
/** POV teknisi (Fase 1): kamera orang pertama/ketiga di kota yang sama. */
let pov = null;
const povOff = params.get('pov') === 'off';
const povViewParam = params.get('povView') === 'first' ? 'first' : null;
/** Awan penutup area luar Zona Inti (murni visual). */
let cloudSea = null;
let gameLoop = null;

let city = null;
let landuse = null;
let vegetation = null;
let streetLights = null;
let dock = null;
let minimap = null;
let streets = null;
let navTimer = 0;
let lastCursor = 0;
let topology = null;
let view = null;
let bubbles = null; // balon status rumah (sprite)
let bubbleTimer = 0;
let blueprint = null; // mode blueprint (kota putih + jaringan biru)
let blueprintLocked = false; // dikunci pemain lewat B atau dock; alat kabel menyalakannya sementara
/** Interior POP (ruang server + lab splice). Dimuat lazy saat pertama dimasuki. */
let interior = null;
let interiorBusy = false;
/** Pemain masuk dari POV: setelah keluar dari POP, POV dilanjutkan. */
let interiorReturnPov = false;
let van = null;
/** Tiket yang sedang dilayani van (hanya ada satu van). */
let vanTicketId = null;
/** Id tiket yang sedang diselesaikan di lokasi; van pulang dulu, bukan langsung hilang. */
let vanGoingHome = null;
/** Timer perbaikan 4 dtk dan jaring pengaman 10 dtk setelah turun dari van. */
const siteWork = createSiteWork();
/** Van tambahan untuk tiket NOC yang diserahkan ke kru (kosmetik; hasilnya ditentukan state). */
const crewVans = [];
let traffic = null;
let rail = null;
let game = null;
let rig = null;
let panels = null;
let hud = null;
let housePicker = null;

/** Alat: inspect | odc | odp | pole | fiber | cable | terminal */
let tool = 'inspect';
/** Mode tarik kabel backbone (alat fiber): udara (pakai tiang) atau galian. */
let cableMode = 'udara';
let lastDragPreview = 0;
let selectedNodeId = null;
let selectedPoleId = null;
let pendingDemolishId = null;
let preview = null;
let dragging = null; // { id, kind } saat menggeser rencana/tiang
let hudTimer = 0;
/** Status beku frame terakhir; dipakai POV di render (20 Hz vs 60 Hz). */
let simulationFrozen = false;
let overlayTimer = 0;
// Biaya frame terakhir saat modal terbuka. Di perangkat lemah (renderer
// perangkat lunak) jeda digandakan supaya thread utama tidak selalu sibuk.
let overlayFrameCost = 0;
let lastSoftwareRender = 0;
// Browser otomatis: gambar beberapa frame lalu diam, supaya compositor bisa
// menyelesaikan tangkapan layar di mesin tanpa GPU.
const automatedBrowser = navigator.webdriver === true;
if (automatedBrowser) document.documentElement.dataset.automated = 'true';
let automatedFrames = 0;
let lastHover = 0;

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
/** Suara latar: musik pelan saat cuaca normal, hujan/badai, kru kerja. */
const ambient = createAmbient();
const SOUND_LABEL = {
  all: ['Suara: semua', 'Efek, hujan, kru kerja, dan musik pelan.'],
  sfx: ['Suara: efek saja', 'Musik latar dimatikan, efek dan suara cuaca tetap.'],
  off: ['Suara: senyap', 'Semua suara dimatikan.'],
};

function changeSound(mode, { announce = true } = {}) {
  if (!setSoundMode(mode)) return;
  sfx.unlock();
  sfx.click();
  if (announce) hud.toast(SOUND_LABEL[mode][0], SOUND_LABEL[mode][1], '');
}

/** Kamera atas setelah keluar POV: jarak dan elevasi yang nyaman. */
const RETURN_POV_DIST = 220;
const RETURN_POV_EL = 0.9;

const NODE_TOOLS = ['odc', 'odp', 'pole', 'tower'];
const CABLE_DRAG_TOOLS = ['feeder', 'distribusi'];
/** Susunan bottom bar: Periksa (1), Shop (2), Terminal (3). Alat lain dipilih di Shop. */
const TOOL_KEYS = ['inspect', 'shop', ...NODE_TOOLS, ...CABLE_DRAG_TOOLS, 'drop', 'terminal'];
/** Nama alat untuk chip "Alat: …". Alat tanpa baris di sini tidak butuh klik peta. */
const TOOL_LABEL = {
  odc: 'ODC',
  odp: 'Tiang ODP',
  pole: 'Tiang penyangga',
  tower: 'Menara SUTET',
  feeder: 'Kabel feeder',
  distribusi: 'Kabel distribusi',
  drop: 'Kabel drop',
};
let shopTab = 'jaringan';
const TOOL_HINT = {
  feeder: () =>
    `Kabel feeder: drag data center → ODC, atau ODC → ODC (sadap) · mode ${cableMode === 'udara' ? 'udara' : 'galian'} (G)`,
  distribusi: () =>
    `Kabel distribusi: drag ODC → tiang ODP · mode ${cableMode === 'udara' ? 'udara' : 'galian'} (G)`,
  drop: 'Kabel drop: klik rumah bertanda teal untuk memasang · ODP → rumah',
  tower: `Klik di dekat jalan untuk menaruh menara SUTET (${rupiah(NODE_COST.tower)}) · memberi daya ODC dalam ${TOWER_RADIUS} m`,
  odc: 'Klik di dekat jalan untuk menaruh rencana ODC · drag untuk menggeser · lalu Pasang di panel',
  odp: 'Klik di dekat jalan untuk menaruh tiang ODP · lingkar kuning = jangkauan drop 90 m',
  pole: `Klik di bahu jalan untuk memasang tiang penyangga (${rupiah(NODE_COST.pole)}) · kabel udara memakainya ulang`,
};

const labClient = new LabClient();
const labShell = createLabShell({ client: labClient, setPrompt: (p) => panels?.terminal.setPrompt(p) });
installScenarioCommands(labShell, labClient, {
  onStart: (scenario) => {
    if (game && markConfigStarted(game, scenario.id)) renderPanel();
  },
  onSubmit: (res) => {
    if (game) applyConfigResult(game, res);
  },
  onHint: (res) => {
    if (game) noteConfigHint(game, res.scenarioId, res.hintsUsed);
  },
});

hydrateIcons();

hud = createHud({
  onStart: ({ tutorial } = {}) => beginShift({ tutorial }),
  onContinue: () => continueSaved(),
  onNewGame: () => {
    clearSave();
    pendingSave = null;
  },
  onMaterials: ({ fromStart } = {}) =>
    tutorialUi.openMaterials({
      onClose: () => {
        if (fromStart) hud.reopenStart();
      },
    }),
  isAdvisorOn: () => advisor.isEnabled(),
  onToggleAdvisor: () => advisor.setEnabled(!advisor.isEnabled()),
  onNextLevel: () => goNextLevel(),
  onRetryLevel: () => retryCurrentLevel(),
  onCampaignRestart: () => restartCampaign(),
  onCampaignFinish: () => showCampaignCard(),
  onFreeStart: () => startFreeMode(),
  onFreeAgain: () => playFreeAgain(),
  onChallengeOpen: () => openChallengeCard(),
  onChallengeStart: () => startDaily(),
  onChallengeRetry: () => retryChallenge(),
  onChallengeExit: () => exitChallenge(),
  onDemolishConfirm: () => confirmDemolish(),
  onRegionChoose: (id) => pickRegion(id),
  onTeamChoose: (key) => pickTeam(key),
  onPause: () => togglePause(),
  onSpeed: () => cycleSpeed(),
  onToggleQueue: () => hud.toggleQueue(),
  onSelectTicket: (id) => selectTicket(id),
  onTool: (next) => setTool(next),
  onHelp: () => hud.showGuide(),
  onRestart: () => {
    // Sesi selesai atau gagal dimuat: buang simpanan supaya muat ulang mulai bersih.
    clearSave();
    persist = false;
    window.location.reload();
  },
  onCloseOverlay: () => {
    if (rig) rig.enabled = true;
  },
});

const tutorialUi = createTutorialUi({
  onNext: () => {
    if (!game) return;
    sfx.click();
    tutorialNext(game);
    drainOutbox();
    updateTutorialGuide();
  },
  onSkip: () => {
    if (!game) return;
    skipTutorial(game);
    drainOutbox();
  },
  onInfo: () => showStepModals(currentStep(game)?.id, { force: true }),
});

// Penasihat: Pak Antok (teknik) dan Bu Rina (bisnis) memberi saran saat pemain memeriksa sesuatu.
const advisor = createAdvisor({ enabled: advisorsEnabled(), onEnabledChange: setAdvisorsEnabled });
guardLayout();

document.getElementById('tool-chip')?.addEventListener('click', () => setTool('inspect'));
updateToolChip(tool);

/** Saran penasihat. Selama tutorial, kartu langkah yang memandu, jadi dialog ini diam. */
function speak(subject, source = 'click') {
  if (!game || tutorialActive(game)) return;
  advisor.say(advisorLine(subject, game), { source });
}

// Dialog warga (permintaan, survei, paket, jadwal, tagihan). Membekukan simulasi seperti modal tutorial.
const citizenDialog = createCitizenDialog();
const citizens = createCitizenFlow({
  dialog: citizenDialog,
  getGame: () => game,
  onChange: () => {
    drainOutbox();
    renderPanel();
    hud.update(game, { weather: viewport.getWeather() });
  },
  toast: (title, body, tone) => hud.toast(title, body, tone),
  sfx,
});

// Data center: klik POP membuka dashboard (pelanggan, pemasukan, monitoring). Kasus unik dibuka dengan
// dialog penasihat dulu. Membekukan simulasi selama terbuka.
const dcUi = createDataCenter({
  getGame: () => game,
  onGo: (kind, id) => goFromDataCenter(kind, id),
  onAction: (kind, id) => crewAction(kind, id),
  onClose: () => {
    // Keluar dari data center: panel POP muncul lagi tanpa komentar penasihat. Bila pemain
    // membukanya dari PC di dalam POP, ia tetap di dalam ruangan.
    if (game?.status === 'playing' && !interior?.isActive()) {
      selectedNodeId = 'POP';
      view?.setSelected('POP');
      panels.render({ kind: 'node', node: topology.pop }, buildContext());
    }
  },
});
const dcFlow = createDataCenterFlow({
  dialog: citizenDialog,
  dashboard: dcUi,
  getGame: () => game,
  onChange: () => {
    drainOutbox();
    renderPanel();
    hud.update(game, { weather: viewport.getWeather() });
  },
  toast: (title, body, tone) => hud.toast(title, body, tone),
  goTo: (kind, id) => goFromDataCenter(kind, id),
  sfx,
});

/** Tutup semua modal yang membekukan simulasi (akhir level, mulai ulang). */
function closeModals() {
  citizenDialog.close();
  dcUi.close({ silent: true });
}

/** Tujuan dari dalam data center: node di peta atau tiket (dashboard sudah tertutup). */
function goFromDataCenter(kind, id) {
  if (!game || game.status !== 'playing') return;
  if (kind === 'ticket') selectTicket(id);
  else if (topology.nodes.has(id)) selectNode(id, true);
}

/** Masuk data center dari POP: dialog cerita (bila ada kasus) lalu dashboard. */
function openDataCenter(tab = 'dashboard') {
  if (!game || game.status !== 'playing') return;
  // Selama tutorial, POP tetap membuka panel biasa supaya langkahnya tidak terganggu.
  if (tutorialActive(game)) {
    selectNode('POP', true);
    return;
  }
  sfx.click();
  closePanel();
  dcFlow.enter({ tab, story: params.get('story') !== '0' });
}

// Autosave ke localStorage. ?autostart=1 (uji tampilan/demo) tidak menyentuh simpanan.
let persist = params.get('autostart') !== '1';
let pendingSave = null; // simpanan valid yang bisa dilanjutkan dari kartu awal
/** Progres kampanye (bintang terbaik per level); ?autostart=1 tidak memakainya. */
let progress = persist ? sanitizeProgress(readProgress()) : createProgress();
/** Mode bebas: rekor dan simpanan awal (jaringan akhir level 5) untuk "Mulai lagi mode bebas". */
const freeData = sanitizeFree(persist ? readFree() : null);
/** Bintang terbaik tantangan harian per tanggal. ?challenge=YYYYMMDD memakai tanggal lain (uji coba). */
let dailyData = sanitizeDaily(persist ? readDaily() : null);
const todaySeed = (() => {
  const n = Number(params.get('challenge'));
  return Number.isInteger(n) && n >= 20000101 && n <= 29991231 ? n : dateSeed();
})();
/** ?level=N memulai langsung dari level N (uji coba); default level 1. */
const startLevelNo = (() => {
  const n = Number(params.get('level'));
  return Number.isInteger(n) && n >= 1 && n <= LEVEL_COUNT ? n : 1;
})();
let saveDirty = false;
let lastSaveAt = 0;
let autosaveTimer = 0;
const reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
/** Modal "jarak ODP" sudah tampil (lewat percobaan) supaya tidak diulang. */
let shownOdpDistance = false;

panels = createPanels(document.getElementById('panel'), {
  onAction: handleAction,
  onCommand: (raw) => {
    sfx.click();
    if (labShell.wants(raw)) return labShell.handle(raw);
    const result = runCommand(game, raw, {
      topology,
      dispatch: dispatchTechnician,
      buildCable: (id, mode, opts = {}) => buildCable(id, mode, { quiet: true, ...opts }),
      upgradeFeeder: (id, opts) => upgradeFeeder(game, id, opts),
    });
    if (result.clear) panels.terminal.clear();
    return result.lines;
  },
});

const loading = createLoading();

/** Beri browser satu frame untuk menggambar progres sebelum kerja berat berikutnya. */
// setTimeout cadangan: rAF berhenti di tab latar, boot tidak boleh ikut macet.
const yieldFrame = () =>
  new Promise((r) => {
    requestAnimationFrame(() => r());
    setTimeout(r, 60);
  });

boot();

async function boot() {
  try {
    // Renderer baru dibuat setelah frame pertama: DOMContentLoaded dan layar
    // pemuatan tampil lebih dulu, kerja berat WebGL tidak menahan halaman.
    await yieldFrame();
    viewport = createViewport(canvas, { quality: forcedQuality });
    // GPU software (termasuk browser otomatis tanpa GPU): animasi CSS dimatikan dan
    // blur komposisi dilepas supaya satu tangkapan layar tidak menahan compositor.
    if (viewport.isSoftwareGpu() || navigator.webdriver === true) {
      document.documentElement.dataset.reduceMotion = 'true';
      document.documentElement.dataset.softGpu = 'true';
    }
    loading.set(4, 'Mengunduh data OpenStreetMap Kebayoran Baru…');
    let fetched = 0;
    const track = (promise) =>
      promise.then((value) => {
        fetched += 1;
        loading.set(4 + fetched * 12, 'Mengunduh data OpenStreetMap Kebayoran Baru…');
        return value;
      });
    const [data, landuseData, railData] = await Promise.all([
      track(loadCityData('data/city.json')),
      track(loadLanduse('data/landuse.json')),
      track(loadRail().catch(() => null)),
    ]);
    loading.set(42, 'Mendirikan rumah warga dan gedung…');
    await yieldFrame();
    // Footprint stasiun layang dari OSM dibuang: diganti model stasiun di atas viaduk.
    city = buildCity(data, { exclude: elevatedCorridorFilter(railData) });
    viewport.scene.add(city.group);
    loading.set(58, 'Menanam pohon dan menata taman…');
    await yieldFrame();
    landuse = buildLanduse(landuseData);
    viewport.scene.add(landuse.group);
    vegetation = buildVegetation(city, landuse, 'high');
    viewport.scene.add(vegetation.group);
    applyVegetationQuality(viewport.getQuality());
    viewport.onQualityChange(applyVegetationQuality);
    streets = createStreetIndex(city.roads);
    streetLights = buildStreetLights(city.roads, { buildings: city.buildings });
    viewport.scene.add(streetLights.group);
    loading.set(72, 'Memetakan tiang, gang, dan calon pelanggan…');
    await yieldFrame();

    topology = buildTopology(city, { lamps: streetLights.lamps });
    // Data center berdiri di lahan sendiri: lampu dan pohon di tapaknya disingkirkan.
    streetLights.hideNear(topology.pop.x, topology.pop.z, 13);
    vegetation.clearAround(topology.pop.x, topology.pop.z, 13);
    view = createNetworkView(viewport.scene, topology);
    view.setOverlay(0.35);
    bubbles = createHouseBubbles(viewport.scene);
    bubbles.setReducedMotion(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    // Debu, kru dan perancah dimatikan di kualitas rendah atau bila pemain minta gerak dikurangi.
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const applyConstructionDetail = () =>
      view.setConstructionLite(viewport.getQuality() === 'low' || Boolean(reducedMotion?.matches));
    applyConstructionDetail();
    viewport.onQualityChange(applyConstructionDetail);
    reducedMotion?.addEventListener?.('change', applyConstructionDetail);
    van = new TechnicianVan(viewport.scene);
    traffic = createTraffic(viewport.scene, city);
    rail = railData ? createRail(viewport.scene, railData, { bounds: city.bounds }) : null;
    loading.set(86, 'Menyalakan NOC dan memanaskan router…');
    game = createGame(topology, undefined, { level: 1 });
    housePicker = createHousePicker(topology);
    refreshLab();
    window.setInterval(() => {
      if (!document.hidden) refreshLab();
    }, 45_000);

    rig = new CameraRig(viewport.camera, canvas, {
      onPick: handlePick,
      onHover: handleHover,
      onDragStart: handleDragStart,
      onDrag: handleDrag,
      onDragEnd: handleDragEnd,
    });
    rig.enabled = false;

    cloudSea = createFog(viewport.scene, {
      radius: viewRadius,
      quality: viewport.getQuality(),
      reducedMotion: document.documentElement.dataset.reduceMotion === 'true',
    });
    cloudSea.setEnabled(fogEnabled);
    rig.setBoundsRadius(fogEnabled ? viewRadius : null);

    blueprint = createBlueprint({
      viewport,
      canvas,
      city,
      landuse,
      hidden: [vegetation, traffic, streetLights, rail],
      view,
      topology,
    });

    dock = createDock({
      onBlueprint: () => toggleBlueprintLock(),
      onPreview: (hour) => viewport.setPreviewHour(hour),
      onWeather: (mode) => changeWeather(mode),
      onCamera: (mode) => setCameraMode(mode),
      onStyle: (style) => setStyle(style),
      onSound: (mode) => changeSound(mode, { announce: false }),
    });
    minimap = createMinimap(document.getElementById('minimap-canvas'), {
      roads: city.roads,
      areas: landuse.areas,
      bounds: city.bounds,
      radius: fogEnabled ? viewRadius : null,
      onNavigate: (x, z, odpId) => {
        if (!rig.enabled) return;
        rig.flyTo(x, z, odpId ? 190 : null);
      },
    });
    initMapDock({
      root: document.documentElement,
      dock: document.getElementById('map-dock'),
      minimap,
      storage: persist ? window.localStorage : null,
    });
    document.getElementById('compass').addEventListener('click', () => rig?.faceNorth());

    if (!povOff) {
      pov = createPov({
        viewport,
        canvas,
        site: topology.site,
        reducedMotion: Boolean(reducedMotion?.matches),
        initialView: povViewParam,
        onInspect: (id) => {
          if (game?.status !== 'playing') return;
          // Di POV, E di POP masuk ke dalam gedungnya (selama tutorial tetap membuka panel biasa).
          if (id === 'POP' && enterPop()) return;
          selectNode(id, false);
        },
        onActive: (active) => {
          rig.enabled = !active;
          document.getElementById('app')?.classList.toggle('pov-on', active);
          document.getElementById('btn-pov')?.setAttribute('aria-pressed', String(active));
          if (bubbles) bubbles.group.visible = !active;
          if (active) {
            document.getElementById('pov-hud')?.removeAttribute('hidden');
            // Pemain kembali ke lapangan: van tidak perlu menyelesaikan sendiri.
            siteWork.disarmFallback();
            hud.unpinToast('site-fallback');
          }
        },
        onExit: ({ x, z, yaw, rideTicketId }) => {
          rig.enabled = true;
          rig.setCamera(viewport.camera);
          rig.cur.target.set(x, 0, z);
          rig.goal.target.set(x, 0, z);
          rig.cur.dist = RETURN_POV_DIST;
          rig.goal.dist = RETURN_POV_DIST;
          rig.cur.el = RETURN_POV_EL;
          rig.goal.el = RETURN_POV_EL;
          rig.cur.az = yaw;
          rig.goal.az = yaw;
          rig.update(0);
          if (rideTicketId && van?.state === 'driving') {
            // Keluar saat masih di jalan: van tetap jalan dan tiket selesai otomatis.
            const ticket = game?.tickets.find((t) => t.id === rideTicketId);
            if (ticket) van.hold = false;
          }
          if (game?.status === 'playing') armSiteFallback();
        },
        onToast: (title, body, tone) => hud.toast(title, body, tone),
        onRide: (ticketId) => joinVan(ticketId),
        onSkipRide: () => skipRide(),
      });
      document.getElementById('btn-pov')?.addEventListener('click', () => togglePov());
    } else {
      const btn = document.getElementById('btn-pov');
      if (btn) btn.hidden = true;
    }

    applyDebugParams();

    gameLoop = startLoop({ onUpdate: update, onRender: render });
    // ?tutorial=reset: tutorial dianggap belum pernah dimainkan (uji coba).
    if (params.get('tutorial') === 'reset') setTutorialDone(false);
    const saved = persist ? readSave() : null;
    const problem = saved ? saveProblem(saved) : null;
    const summary = saved && !problem ? saveSummary(saved) : null;
    pendingSave = summary ? saved : null;
    if (problem) clearSave(); // simpanan rusak atau dari format lama
    hud.startCard({
      summary,
      tutorialDone: tutorialDone(),
      progress,
      free: progress.finished ? freeData : null,
      challenge: challengeInfo(),
    });
    if (problem === 'versi-lama') {
      hud.toast('Simpanan lama tidak bisa dilanjutkan', 'Formatnya berubah karena ada level. Mulai shift baru dari Level 1.', 'warn');
    } else if (problem === 'rusak') {
      hud.toast('Simpanan rusak dihapus', 'Datanya tidak bisa dibaca. Mulai shift baru.', 'bad');
    }
    // Transisi yang memuat ulang halaman (ulangi level, dst.) langsung melanjutkan simpanannya.
    const auto = takeAutoContinue();
    if (auto && summary && persist) {
      hud.hideOverlay();
      continueSaved({ play: auto === 'play' });
    }
    // "Coba lagi" tantangan: halaman baru langsung memulai tantangan hari ini.
    if (takeAutoChallenge() && progress.finished && persist) {
      hud.hideOverlay();
      startDaily();
    }
    const autostart = params.get('autostart') === '1';
    if (autostart) {
      hud.hideOverlay();
      beginShift({ tutorial: params.get('tutorial') === '1' });
      if (params.get('demo') === '1') runDemo();
      // Uji tampilan: masuk POV sesudah demo membangun ODP (bila ada).
      if (params.get('pov') === '1') autoEnterPov();
      if (params.get('pov') === 'van') autoPovVan();
      // Uji tampilan: langsung ke dalam POP (ruang server + lab).
      if (params.get('pov') === 'interior') enterPop();
    }
    // Kait uji untuk skrip browser saat pengembangan saja (tidak ada di build produksi).
    if (import.meta.env?.DEV) {
      window.__jw = { get game() { return game; }, get van() { return van; }, get rig() { return rig; }, get pov() { return pov; }, get interior() { return interior; }, enterPop, dcUi, get siteWork() { return siteWork; }, update, dispatchTechnician, skipRide, joinVan, startSiteRepair, rideStatus, get bubbles() { return bubbles; }, get blueprint() { return blueprint; }, get view() { return view; }, get viewport() { return viewport; }, spawnTicket, topology, placeAt, handleAction, handleHouseClick, selectNode, selectTicket, setTool, buildCable, saveNow, drainOutbox, autoEnterPov };
    }
    window.addEventListener('pagehide', () => saveNow(true));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) saveNow(true);
    });
    // Uji tampilan langsung tanpa jeda; ?loading=hold menahan layar untuk diperiksa.
    if (params.get('loading') !== 'hold') loading.finish({ immediate: autostart });
  } catch (error) {
    console.error(error);
    loading.fail();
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

/**
 * Uji tampilan (?autostart=1&demo=1): bangun ODC + feeder udara + 2 tiang ODP
 * + distribusi lewat API yang sama dengan pemain, lalu percepat pekerjaannya.
 */
function runDemo() {
  window.addEventListener('error', (e) => { document.title = `ERR ${e.message}`; });
  const roadNear = (dx, dz) => {
    let best = null;
    for (const id of topology.component.ids) {
      const n = topology.graph.nodes[id];
      const d = Math.hypot(n.x - (topology.pop.x + dx), n.z - (topology.pop.z + dz));
      if (!best || d < best.d) best = { n, d };
    }
    return best.n;
  };
  const finish = () => {
    for (const w of game.works) w.doneAt = game.elapsed;
    stepGame(game, 0.05);
    drainOutbox();
  };
  const erect = (id) => {
    confirmNode(game, id);
    drainOutbox();
    finishBuilds(game);
    drainOutbox();
  };
  const a = roadNear(160, 120);
  const odc = placeNode(game, 'odc', a.x, a.z).node;
  erect(odc.id);
  buildCable(odc.id, 'udara', { quiet: true });
  finish();
  for (const [dx, dz] of [[240, 220], [90, 260]]) {
    const s = roadNear(dx, dz);
    const odp = placeNode(game, 'odp', s.x, s.z).node;
    erect(odp.id);
    buildCable(odp.id, dx > 100 ? 'udara' : 'galian', { quiet: true });
    finish();
  }
  // ?chain=1: ODC kedua disadap dari feeder ODC pertama, lalu satu ODP di bawahnya.
  if (params.get('chain') === '1') {
    const t2 = roadNear(330, 250);
    const odc2 = placeNode(game, 'odc', t2.x, t2.z).node;
    erect(odc2.id);
    const source = cableSources(game, odc2.id).find((o) => o.from === odc.id && !o.blocked);
    if (source) buildCable(odc2.id, 'udara', { quiet: true, from: odc.id, tap: source.tap });
    finish();
    const s2 = roadNear(360, 300);
    const odp3 = placeNode(game, 'odp', s2.x, s2.z).node;
    erect(odp3.id);
    buildCable(odp3.id, 'udara', { quiet: true });
    finish();
  }
  // ?build=0.5: satu tiang ODP dan satu kabel berhenti di tengah pengerjaan untuk uji tampilan.
  const midway = Number(params.get('build'));
  if (midway > 0 && midway < 1) {
    // Tiang tujuan kabel lebih dulu: erect() menyelesaikan semua bangunan yang sedang jalan.
    const t = roadNear(60, 330);
    const odp2 = placeNode(game, 'odp', t.x, t.z).node;
    erect(odp2.id);
    buildCable(odp2.id, params.get('mode') === 'galian' ? 'galian' : 'udara', { quiet: true });
    const work = game.works.at(-1);
    if (work) {
      work.startAt -= work.seconds * midway;
      work.doneAt -= work.seconds * midway;
    }
    const s = roadNear(320, 120);
    const odp = placeNode(game, 'odp', s.x, s.z).node;
    confirmNode(game, odp.id);
    odp.build.startAt -= odp.build.seconds * midway;
    odp.build.doneAt -= odp.build.seconds * midway;
    drainOutbox();
    // Kru tiang odp2 yang baru selesai langsung dibuang supaya tidak membeku saat jeda.
    view.construction.settle();
    game.paused = true;
    // ?look=work|node: kamera langsung ke kru kabel atau tiang yang sedang dibangun.
    const look = params.get('look');
    if (look === 'node') params.set('at', `${odp.x},${odp.z},55`);
    if (look === 'work' && work) {
      const p = pointAtRatio(work.points, midway);
      params.set('at', `${p.x},${p.z},60`);
    }
  }
  const last = topology.odps[topology.odps.length - 1];
  const building = topology.odps.find((o) => o.status === 'building');
  if (params.get('look') === 'panel' && building) selectNode(building.id, false);
  else if (!params.get('look')) selectNode(last.id, false);
  rig.flyTo(last.x, last.z, 330);
  if (params.get('pending') === '1') {
    // ODC kedua dipasang tanpa kabel, panel ditutup: rencana tiangnya harus tetap terlihat.
    const p = roadNear(-190, 230);
    const extra = placeNode(game, 'odc', p.x, p.z).node;
    erect(extra.id);
    closePanel();
    rig.flyTo((extra.x + topology.pop.x) / 2, (extra.z + topology.pop.z) / 2, 330);
  }
  if (params.get('tool')) setTool(params.get('tool'));
  // ?dc=dashboard|pelanggan|pemasukan|monitoring membuka data center untuk uji tampilan, dengan pelanggan
  // contoh. ?dccase=storm|noc|soc|cash menyiapkan kasus cerita; ?visited=1 melewati sapaan pertama;
  // ?story=0 langsung ke dashboard.
  const dcTab = params.get('dc');
  if (dcTab) {
    const plans = ['hemat', 'keluarga', 'ngebut'];
    let n = 0;
    for (const odp of topology.odps) {
      if (!odp.fed) continue;
      for (const h of odp.houses.filter((x) => !x.installed).slice(0, 6)) {
        h.installed = true;
        h.odpId = odp.id;
        game.billing.plans[h.id] = plans[n % 3];
        odp.used += 1;
        n += 1;
      }
    }
    game.subscribers = n;
    game.day = 3;
    game.history.push(
      { day: 1, income: 380_000, expense: 2_400_000, completed: 1, subscribers: 3, sla: 100 },
      { day: 2, income: 1_150_000, expense: 1_700_000, completed: 3, subscribers: n - 4, sla: 96 },
    );
    game.today.income = 1_450_000;
    game.today.expense = 620_000;
    if (params.get('visited') === '1') recordDcVisit(game);
    const dccase = params.get('dccase');
    if (dccase === 'storm') changeWeather('badai', { quiet: true });
    if (dccase === 'soc') spawnTicket(game, { type: 'soc', attack: 'ddos', nodeId: 'POP' });
    if (dccase === 'cash') game.money = 1_200_000;
    if (dccase === 'noc') {
      const odp = topology.odps.find((o) => o.fed && o.used > 0);
      if (odp) {
        game.tickets.push({
          id: 'T-4001', type: 'noc', state: 'open', title: `${odp.id} link down`, summary: '', targetId: odp.id,
          deadline: game.elapsed + 90, createdAt: game.elapsed, resolvedAt: null,
          payload: { odpId: odp.id, symptom: 'los', diagnosed: false, dispatched: false },
        });
      }
    }
    // Hook uji tampilan: tunggu shift benar-benar berjalan, baru buka tab data center.
    const dcTabId = ['dashboard', 'pelanggan', 'pemasukan', 'monitoring', 'pemasaran'].includes(dcTab) ? dcTab : 'dashboard';
    let dcTries = 0;
    const dcTimer = setInterval(() => {
      dcTries += 1;
      if (game?.status === 'playing') {
        clearInterval(dcTimer);
        closePanel();
        dcFlow.enter({ tab: dcTabId, story: params.get('story') !== '0' });
        return;
      }
      if (dcTries > 60) clearInterval(dcTimer);
    }, 250);
  }
  // ?citizen=request|survey|schedule|status|panel|bill: buka dialog warga untuk uji tampilan.
  const cz = params.get('citizen');
  if (cz) {
    const t = spawnTicket(game, { type: 'rtnet' });
    drainOutbox();
    if (t && cz !== 'bill') {
      if (cz !== 'request') {
        startSurvey(game, t.id);
        if (cz !== 'survey') confirmSurvey(game, t.id);
        if (cz === 'status' || cz === 'panel') scheduleInstall(game, t.id, 'hariini');
        drainOutbox();
      }
      selectTicket(t.id);
      if (cz !== 'request' && cz !== 'panel') citizens.openForTicket(t);
    }
    if (cz === 'bill') {
      const houses = topology.houses.slice(0, 30);
      houses.forEach((h, i) => { game.billing.plans[h.id] = ['hemat', 'keluarga', 'ngebut'][i % 3]; });
      const late = houses.slice(0, 3).map((h) => h.id);
      game.billing.pending = { day: game.day, houseIds: late, amount: 141_000, contactId: late[1] };
      citizens.openArrears({ total: 1_410_000, paid: 1_269_000, carried: 0, byPlan: { hemat: 10, keluarga: 10, ngebut: 10 } });
    }
  }
  if (params.get('focus') === 'pop') rig.flyTo(topology.pop.x, topology.pop.z, 160);
  const at = params.get('at')?.split(',').map(Number);
  if (at?.length >= 2) rig.flyTo(at[0], at[1], at[2] ?? 160);
  document.title = `DEMO ok · ${topology.poles.length} tiang · ${[...topology.nodes.values()].map((n) => `${n.id}@${Math.round(n.x)},${Math.round(n.z)}`).join(" ")}`;
}

/**
 * Cek backend lab dan CHR. Tiket konfigurasi hanya muncul bila keduanya siap.
 * Selama CHR direset (busy), status sebelumnya dipertahankan.
 */
async function refreshLab() {
  try {
    const status = await labClient.request('status');
    if (status.busy) return;
    if (!status.ok || !status.ready) throw new Error('CHR belum siap');
    const list = await labClient.request('scenario.list');
    if (!list.ok) throw new Error(list.message);
    setLabScenarios(game, list.scenarios);
    hud.setLab('on');
  } catch {
    setLabScenarios(game, []);
    hud.setLab('off');
  }
}

let labOpening = false;
/** Tombol "Buka lab": sambung, reset CHR, mulai skenario tiket. */
async function openLab(ticket) {
  if (labOpening) return;
  labOpening = true;
  const term = panels.terminal;
  try {
    term.print('Menyiapkan lab (reset CHR, bisa beberapa detik)…', 'dim');
    if (!labShell.active) term.printLines(await labShell.handle('lab connect'));
    if (labShell.active) term.printLines(await labShell.handle(`lab start ${ticket.payload.scenarioId}`));
  } finally {
    labOpening = false;
    term.focus();
  }
}

async function submitLab() {
  const term = panels.terminal;
  term.print('lab submit', 'cmd');
  term.printLines(await labShell.handle('lab submit'));
}

/** Pohon yang menumpuk objek jaringan disembunyikan. */
function clearTreesAt(node) {
  const r = node.kind === 'odc' ? 3 : node.kind === 'pop' ? 13 : 1.5;
  vegetation?.clearAround(node.x, node.z, r);
}

function applyVegetationQuality(level) {
  if (!vegetation) return;
  vegetation.setDensity(level === 'low' ? 0.35 : level === 'mid' ? 0.75 : 1);
  vegetation.setShadows(level !== 'low');
}

function applyDebugParams() {
  const hour = params.get('hour');
  if (hour != null && Number.isFinite(Number(hour))) viewport.setPreviewHour(Number(hour));
  if (params.get('cam') === 'ortho') setCameraMode('ortho');
  const weather = params.get('weather');
  if (weather) changeWeather(weather, { quiet: true });
}

function setCameraMode(mode) {
  if (pov?.isActive()) pov.exit({ instant: true });
  viewport.setCameraMode(mode);
  rig?.setCamera(viewport.camera);
  sfx.click();
}

/** Masuk/keluar POV dari tombol dock atau tombol V. */
function togglePov() {
  if (!pov || povOff || !game || game.status !== 'playing') return;
  if (pov.isActive()) {
    pov.exit();
    return;
  }
  if (hud.isOverlayOpen() || tutorialUi.isModalOpen() || citizenDialog.isOpen() || dcUi.isOpen()) return;
  if (panels.view) closePanel();
  const spot = pov.spawnNear(rig.cur.target.x, rig.cur.target.z, rig.cur.az);
  if (!spot) {
    hud.toast('Tidak ada tempat berdiri', 'Titik fokus tertutup bangunan. Geser peta ke jalan lalu coba lagi.', 'warn');
    return;
  }
  pov.enter(spot);
  hud.toast(
    'POV teknisi',
    'WASD jalan · Shift lari · F orang ke-1/3 · E periksa · V kembali ke kamera atas.',
    '',
  );
}

/** Titik demo untuk `?pov=1`: POP atau ODP pertama yang sudah dibangun. */
function autoPovTarget() {
  if (params.get('povAt') === 'odp') {
    const built = topology.odps.find((o) => o.status === 'built');
    if (built) return { x: built.x, z: built.z };
    // Belum ada ODP terpasang: pakai ODP terdekat dari POP supaya uji tampilan
    // tetap berada di jalan lingkungan, bukan di tengah blok.
    let nearest = null;
    let nearestD = Infinity;
    for (const o of topology.odps) {
      const d = Math.hypot(o.x - topology.pop.x, o.z - topology.pop.z);
      if (d < nearestD) {
        nearestD = d;
        nearest = o;
      }
    }
    if (nearest) return { x: nearest.x, z: nearest.z };
  }
  return { x: topology.pop.x, z: topology.pop.z };
}

/** Masuk POV otomatis untuk uji tampilan `?autostart=1&pov=1`. */
function autoEnterPov() {
  if (!pov || povOff || params.get('pov') !== '1') return false;
  if (panels.view) closePanel();
  const target = autoPovTarget();
  const spot = pov.spawnNear(target.x, target.z, 0);
  if (!spot) return false;
  const yaw = yawToFace(spot.x, spot.z, target.x, target.z);
  pov.enter({ ...spot, yaw });
  return true;
}

/**
 * Demo `?autostart=1&demo=1&pov=van`: tiket NOC di ODP pertama, van berangkat, dan
 * pemain langsung menumpang. `&ride=0` hanya mengirim van (pemain tidak ikut).
 */
function autoPovVan() {
  if (!pov || povOff || params.get('pov') !== 'van') return false;
  const odp = topology.odps.find((o) => o.status === 'built' && o.fed);
  if (!odp) return false;
  spawnTicket(game, { type: 'noc', odpId: odp.id, symptom: 'los' });
  drainOutbox();
  const ticket = game.tickets.find((t) => t.state === 'open' && t.type === 'noc' && t.payload.odpId === odp.id);
  if (!ticket) return false;
  if (!dispatchTechnician(odp.id).ok) return false;
  if (params.get('ride') !== '0') joinVan(ticket.id);
  return true;
}

/**
 * Masuk ke dalam POP (ruang server + lab splice). Dipanggil dari panel POP, E di POV, atau
 * `?pov=interior`. Mengembalikan true bila masuknya dimulai; false bila ditolak (tutorial,
 * modal terbuka, POV dimatikan) supaya pemanggil boleh memakai perilaku lama.
 */
function enterPop() {
  if (!game || game.status !== 'playing' || povOff || interiorBusy || interior?.isActive()) return false;
  if (hud.isOverlayOpen() || tutorialUi.isModalOpen() || citizenDialog.isOpen() || dcUi.isOpen()) return false;
  // Selama tutorial POP tetap membuka panel biasa supaya langkahnya tidak terganggu.
  if (tutorialActive(game)) return false;
  interiorBusy = true;
  (async () => {
    try {
      if (!interior) {
        const [{ createInterior }, { interiorScreenData }] = await Promise.all([
          import('./interior/index.js'),
          import('./interior/screens-data.js'),
        ]);
        interior = createInterior({
          viewport,
          canvas,
          getGame: () => game,
          isBlocked: () => dcUi.isOpen() || citizenDialog.isOpen(),
          onActive: (active) => {
            rig.enabled = !active;
            document.getElementById('app')?.classList.toggle('interior-on', active);
            if (bubbles) bubbles.group.visible = !active;
          },
          onExit: () => {
            if (interiorReturnPov) {
              interiorReturnPov = false;
              togglePov(); // lanjut berjalan di luar POP, di titik tempat pemain tadi berdiri
            } else if (game?.status === 'playing') {
              selectNode('POP', true);
            }
          },
          getScreenData: (g) => interiorScreenData(g),
          onPc: (id) => openPopPc(id),
          onToast: (title, body, tone) => hud.toast(title, body, tone),
          reducedMotion: Boolean(reducedMotionQuery?.matches),
          lite: viewport.getQuality() === 'low' || Boolean(reducedMotionQuery?.matches),
        });
      }
      interiorReturnPov = Boolean(pov?.isActive());
      if (interiorReturnPov) pov.exit({ instant: true });
      closePanel();
      sfx.click();
      await interior.enter();
    } catch (error) {
      console.error('Gagal masuk POP', error);
      interiorReturnPov = false;
      interior?.dispose();
      interior = null;
      rig.enabled = true;
      document.getElementById('app')?.classList.remove('interior-on');
      hud.toast('Tidak bisa masuk POP', 'Ruangannya gagal dimuat. Coba lagi.', 'bad');
    } finally {
      interiorBusy = false;
    }
  })();
  return true;
}

/** PC di ruang server: PC NOC membuka dashboard, PC Lab membuka terminal lab CHR. */
function openPopPc(id) {
  if (!interior?.isActive()) return;
  if (id === 'pcNoc') {
    openDataCenter();
    return;
  }
  const term = panels.terminal;
  interior.openTerminal('PC Lab CHR', term.el);
  term.print('PC Lab CHR. Ketik "lab connect" untuk menyambung ke router lab, atau "help".', 'dim');
  term.focus();
}

/** Node terdekat untuk prompt "E · Periksa …" (belum mengubah gameplay). */
function nearestPovNode(x, z) {
  if (!topology) return null;
  let best = null;
  for (const node of topology.nodes.values()) {
    if (node.status === 'plan') continue;
    const pad = node.kind === 'pop' ? 9 : node.kind === 'odc' ? 2.4 : 0.9;
    const distance = Math.max(0, Math.hypot(node.x - x, node.z - z) - pad);
    if (distance > 6) continue;
    if (!best || distance < best.distance) {
      best = {
        id: node.id,
        label: node.kind === 'pop' ? 'POP' : node.id,
        verb: node.kind === 'pop' && !povOff && !tutorialActive(game) ? 'Masuk' : 'Periksa',
        distance,
      };
    }
  }
  return best;
}

/** Blueprint menyala bila dikunci pemain atau alat kabel/drop sedang dipakai. */
function syncBlueprint() {
  blueprint?.request(blueprintWanted(blueprintLocked, tool));
}

function toggleBlueprintLock() {
  blueprintLocked = !blueprintLocked;
  syncBlueprint();
  sfx.click();
  hud.toast(
    blueprintLocked ? 'Blueprint dikunci' : 'Blueprint dilepas',
    blueprintLocked
      ? 'Kota putih, jaringan biru. Tekan B lagi untuk kembali ke tampilan biasa.'
      : 'Blueprint tetap menyala otomatis saat alat Tarik kabel atau Drop dipakai.',
    '',
  );
}

function setStyle(style) {
  if (style === 'low') viewport.setQuality('low');
  // Realism: mulai dari kualitas tinggi, tetap boleh turun sendiri kalau GPU berat.
  else viewport.setAutoQuality(viewport.isSoftwareGpu() ? 'mid' : 'high');
  sfx.click();
}

function changeWeather(mode, { quiet = false } = {}) {
  if (!game) return;
  const before = game.weather.kind;
  if (!setWeatherMode(game.weather, mode)) return;
  if (!quiet) sfx.click();
  if (!quiet && game.weather.kind !== before) announceWeather(game.weather.kind);
}

function announceWeather(kind) {
  const notice = weatherNotice(kind);
  if (notice) hud.toast(notice.title, notice.body, notice.tone);
}

// ------------------------------------------------------------------ raycast

/** Titik tanah (y = 0) di bawah piksel layar, atau null kalau melihat langit. */
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const groundHit = new THREE.Vector3();
function groundAt(clientX, clientY) {
  raycaster.setFromCamera(toNdc(clientX, clientY), viewport.camera);
  return raycaster.ray.intersectPlane(groundPlane, groundHit) ? groundHit.clone() : null;
}

function toNdc(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  return pointer;
}

/** Node jaringan (POP/ODC/ODP) atau tiang biasa di bawah kursor. */
function nodeAt(clientX, clientY) {
  raycaster.setFromCamera(toNdc(clientX, clientY), viewport.camera);
  const hits = raycaster.intersectObjects([...view.pickables, view.poleMesh], true);
  for (const hit of hits) {
    const pole = view.poleFromHit(hit);
    if (pole) return { pole };
    const id = hit.object.userData.nodeId;
    if (id) return { node: topology.nodes.get(id) };
  }
  return null;
}

/** Tiang rencana kabel udara (kuning) di bawah kursor: {targetId, index}. */
function plannedPoleAt(clientX, clientY) {
  const mesh = view.pendingPoleMesh;
  if (!mesh) return null;
  raycaster.setFromCamera(toNdc(clientX, clientY), viewport.camera);
  const hits = raycaster.intersectObject(mesh, false);
  return hits.length ? view.pendingPoleFromHit(hits[0]) : null;
}

function houseAt(clientX, clientY) {
  raycaster.setFromCamera(toNdc(clientX, clientY), viewport.camera);
  const hits = raycaster.intersectObject(housePicker, false);
  return hits.length ? topology.houses[hits[0].instanceId] : null;
}

// ------------------------------------------------------------------ HUD navigasi

function updateCursor(x, y) {
  const now = performance.now();
  if (now - lastCursor < 100 || !city) return;
  lastCursor = now;
  const point = groundAt(x, y);
  if (!point) return;
  const { lat, lon } = unproject(point.x, point.z, city.meta.center);
  document.getElementById('loc-cursor').textContent = formatLatLon(lat, lon);
  const street = streets?.nearest(point.x, point.z, 120);
  document.getElementById('loc-street').textContent = street ?? 'Gang tanpa nama';
}

/** Bingkai tampilan kamera di tanah untuk minimap (4 sudut layar). */
function cameraFrame() {
  const rect = canvas.getBoundingClientRect();
  const corners = [
    [rect.left, rect.top],
    [rect.right, rect.top],
    [rect.right, rect.bottom],
    [rect.left, rect.bottom],
  ];
  const out = [];
  for (const [cx, cy] of corners) {
    let point = groundAt(cx, cy);
    for (let k = 1; !point && k <= 6; k += 1) point = groundAt(cx, cy + (rect.height * k) / 12);
    if (!point) return null;
    const d = Math.hypot(point.x - rig.cur.target.x, point.z - rig.cur.target.z);
    if (d > 3000) point.multiplyScalar(3000 / Math.max(1, Math.hypot(point.x, point.z)));
    out.push([point.x, point.z]);
  }
  return out;
}

function updateNavigation() {
  if (!rig || !city) return;
  // Saat POV, dock/minimap/skala disembunyikan; jangan menghitung ulang dari
  // target kamera kota yang sedang tidak dipakai.
  if (pov?.isActive()) return;
  document.getElementById('compass-needle').style.transform = `rotate(${rig.cur.az}rad)`;
  const mpp = metersPerPixel(rig.cur.dist, FOV, canvas.clientHeight || 800);
  const scale = niceScale(mpp, 90);
  document.getElementById('scale-bar').style.width = `${Math.round(scale.px)}px`;
  document.getElementById('scale-value').textContent =
    scale.meters >= 1000 ? `${(scale.meters / 1000).toFixed(scale.meters % 1000 ? 1 : 0)} km` : `${scale.meters} m`;

  dock?.update({
    skyHour: viewport.getSkyHour(),
    preview: viewport.getPreviewHour(),
    weatherMode: game?.weather.mode ?? 'auto',
    weatherKind: game?.weather.kind ?? 'cerah',
    camera: viewport.getCameraMode(),
    quality: viewport.getQuality(),
    sound: getSoundMode(),
    blueprint: blueprintLocked,
  });

  const alarms = new Set(
    (game?.tickets ?? [])
      .filter((t) => t.state === 'open' && (t.type === 'noc' || t.type === 'feeder'))
      .flatMap((t) => (t.type === 'feeder' ? t.payload.odpIds : [t.payload.odpId]))
      .filter(Boolean),
  );
  const ticket = game ? activeTicket(game) : null;
  minimap?.update({
    frame: cameraFrame(),
    odps: topology.odps.filter((o) => o.status === 'built'),
    alarms,
    deadOdcs: game ? topology.odcs.filter((o) => o.fed && !isLive(game, o)) : [],
    active: ticket ? alarmNodeId(ticket) : selectedNodeId,
    pop: topology.pop,
  });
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
  mesh.computeBoundingSphere();
  viewport.scene.add(mesh);
  return mesh;
}

// ------------------------------------------------------------------ shift

/** `tutorial`: true/false memaksa; null = otomatis (hanya bila tutorial belum pernah selesai). */
function beginShift({ tutorial = null } = {}) {
  sfx.unlock();
  if (!game) return;
  if (game.status === 'ready') {
    // Shift baru menggantikan simpanan lama.
    if (pendingSave) {
      clearSave();
      pendingSave = null;
    }
    startGame(game);
    startLevel(game, startLevelNo);
    drainOutbox(); // level-start: toast target dan simpanan awal level
    rig.enabled = true;
    rig.intro();
    selectNode('POP', true);
    // Tutorial hanya menyertai Level 1, dan hanya kunjungan pertama kecuali diminta.
    const withTutorial = (tutorial ?? !tutorialDone()) && startLevelNo === 1;
    if (withTutorial) {
      beginTutorial(game);
      drainOutbox();
    } else {
      offerRegion();
    }
    updateHint();
    saveNow(true);
  }
}

// ------------------------------------------------------------------ wilayah data center

/** true selama kartu pilih wilayah terbuka: Esc tidak boleh menutupnya. */
let regionPending = false;

/**
 * Tawarkan pilihan wilayah (sekali per kampanye) setelah tutorial selesai atau dilewati.
 * ?region=utara|selatan|barat|pusat langsung memilih (uji); ?autostart=1 atau level > 1 tetap di Pusat.
 */
function offerRegion() {
  if (!game || !canChooseRegion(game)) return;
  const forced = params.get('region');
  if (forced) {
    pickRegion(sanitizeRegion(forced));
    return;
  }
  if (params.get('autostart') === '1' || startLevelNo > 1) {
    chooseRegion(game, 'pusat');
    drainOutbox();
    offerTeam();
    return;
  }
  regionPending = true;
  hud.regionCard({
    hasNetwork: topology.odcs.length > 0,
    level: { no: startLevelNo, name: levelRules(startLevelNo).name },
  });
}

function pickRegion(id) {
  regionPending = false;
  const result = chooseRegion(game, id);
  if (!result.ok) {
    hud.toast('Wilayah tidak diubah', result.reason, 'bad');
    return;
  }
  drainOutbox();
  offerTeam();
}

// ------------------------------------------------------------------ kru

/** Pilih tim awal sesudah wilayah (?team=pembangun|seimbang|responder langsung memilih; autostart atau level > 1 memakai bawaan). */
function offerTeam() {
  if (!game || game.crew.picked) return;
  const forced = params.get('team');
  if (forced && PRESETS[forced]) {
    pickTeam(forced);
    return;
  }
  if (params.get('autostart') === '1' || startLevelNo > 1) {
    game.crew.picked = true;
    return;
  }
  regionPending = true; // kartu tidak boleh ditutup dengan Esc
  hud.teamCard({ level: { no: startLevelNo, name: levelRules(startLevelNo).name } });
}

function pickTeam(key) {
  regionPending = false;
  const preset = setPreset(game, PRESETS[key] ? key : 'seimbang', { picked: true });
  drainOutbox();
  hud.toast(`${preset.label} siap`, 'Rekrut spesialis lain dari tab Tim di data center.', 'ok');
  sfx.success();
}

/** Pemicu dari tab Pemasaran: `id` berformat `<kluster>:<paket>`. */
function pemicuAction(id) {
  const [clusterId, levelId] = String(id).split(':');
  const level = pemicuLevel(levelId);
  const result = startPemicu(game, clusterId, levelId);
  if (!result.ok) {
    hud.toast('Pemicu belum bisa jalan', result.reason, 'bad');
    sfx.fail();
    return;
  }
  if (tutorialActive(game)) game.tutorial.flags.pemicu = true;
  hud.toast(
    `Pemicu ${level?.label ?? 'pemasaran'} berjalan`,
    `${result.active.total} detik · Humas ${result.active.crew ? result.active.crew.name : 'tidak ada, dikerjakan sendiri'}.`,
    'ok',
  );
  sfx.success();
  drainOutbox();
  hud.update(game, { weather: viewport.getWeather() });
}

/** Tombol "Lihat di peta" di tab Pemasaran: tutup data center, terbang ke kluster, sorot ODP-nya. */
function lihatKluster(clusterId) {
  const cluster = clusterById(game, clusterId);
  if (!cluster) return;
  dcUi.close({ silent: true });
  closePanel();
  rig.flyTo(cluster.cx, cluster.cz, 260);
  selectNode(cluster.odpId, false);
  hud.toast('Kluster tercover', `${cluster.label} · ${cluster.count} rumah siap dipicu.`, 'ok');
  sfx.click();
}

/** Aksi dari tab Tim dan tab Pemasaran di data center: rekrut, berhentikan, pemicu. */
function crewAction(kind, id) {
  if (kind === 'pemicu') {
    pemicuAction(id);
    return;
  }
  if (kind === 'peta') {
    lihatKluster(id);
    return;
  }
  if (tutorialActive(game)) {
    hud.toast('Belum bisa', 'Selesaikan tutorial dulu.', 'bad');
    return;
  }
  const result = kind === 'hire' ? hireCrew(game, id) : kind === 'fire' ? fireCrew(game, id) : null;
  if (!result) return;
  if (!result.ok) {
    hud.toast(kind === 'hire' ? 'Belum bisa merekrut' : 'Belum bisa memberhentikan', result.reason, 'bad');
    sfx.fail();
    return;
  }
  if (kind === 'hire') {
    hud.toast(`${result.member.name} bergabung`, result.warn ? 'Kas pas-pasan untuk gaji berikutnya.' : 'Gaji dibayar saat gajian.', result.warn ? 'warn' : 'ok');
    sfx.success();
  } else {
    hud.toast('Pegawai diberhentikan', result.paid ? `Gaji tertunggak dibayar ${rupiah(result.paid)}.` : '', '');
    sfx.click();
  }
  drainOutbox();
  hud.update(game, { weather: viewport.getWeather() });
}

/** Data center pindah (pilih wilayah atau memuat simpanan): model, label, lampu dan pohon di tapak baru. */
function placePopView() {
  const pop = topology.pop;
  view.moveNode(pop);
  streetLights.hideNear(pop.x, pop.z, 13);
  vegetation.clearAround(pop.x, pop.z, 13);
}

/** Level selesai → level berikutnya di jaringan yang sama (tanpa memuat ulang). */
function goNextLevel() {
  if (!game || !nextLevel(game)) return;
  drainOutbox(); // level-start
  rig.enabled = true;
  hud.update(game, { weather: viewport.getWeather() });
  updateHint();
}

/**
 * Ulangi level: tampilan 3D tidak punya "reset", jadi simpanan awal level
 * ditulis sebagai simpanan aktif lalu halaman dimuat ulang dan langsung lanjut.
 */
function retryCurrentLevel() {
  const snapshot = game?.levelSnapshot;
  if (!snapshot) {
    hud.toast('Tidak bisa mengulang', 'Simpanan awal level tidak ditemukan.', 'bad');
    return;
  }
  writeSave({ ...snapshot, levelSnapshot: snapshot, savedAt: Date.now() });
  setAutoContinue('play');
  persist = false; // jangan biarkan autosave menimpa simpanan yang baru ditulis
  window.location.reload();
}

// ------------------------------------------------------------------ tantangan harian

/** Ringkasan untuk tombol di kartu awal; null sampai kampanye tamat. */
function challengeInfo() {
  if (!progress.finished) return null;
  return { title: dailyChallenge(todaySeed).title, stars: dailyData.results[todaySeed]?.stars ?? null };
}

function openChallengeCard() {
  const challenge = dailyChallenge(todaySeed);
  const extra = advisor.isEnabled() ? advisorHtml(advisorLine({ kind: 'challenge', challenge }, game)) : '';
  hud.challengeCard(challenge, {
    best: dailyData.results[todaySeed]?.stars ?? null,
    calendar: calendarDays(dailyData.results, todaySeed),
    extra,
  });
}

/**
 * Mulai tantangan hari ini di salinan jaringan mode bebas: simpanan mode bebas pemain bila ada,
 * jika tidak simpanan awal mode bebas. Simpanan asli tidak disentuh (autosave mati selama tantangan).
 */
function startDaily() {
  if (!game || game.status !== 'ready') return;
  const base = pendingSave?.game?.mode === 'free' ? pendingSave : freeData.snapshot;
  if (!base) {
    hud.toast('Tantangan belum terbuka', 'Selesaikan kampanye dan mulai mode bebas dulu.', 'warn');
    hud.reopenStart();
    return;
  }
  pendingSave = base;
  continueSaved({ play: true, quiet: true });
  if (game.status !== 'playing' || game.mode !== 'free') return; // gagal dimuat: continueSaved sudah memberi tahu
  startChallenge(game, dailyChallenge(todaySeed));
  drainOutbox(); // challenge-start
  hud.update(game, { weather: viewport.getWeather() });
  updateHint();
}

/** "Coba lagi": halaman dimuat ulang dan langsung memulai tantangan yang sama. */
function retryChallenge() {
  setAutoChallenge();
  persist = false;
  window.location.reload();
}

/** Kembali ke mode bebas (atau kartu awal): muat ulang, simpanan asli masih utuh. */
function exitChallenge() {
  persist = false;
  window.location.reload();
}

/** Kartu tamat: rekap bintang dan ucapan Bu Rina dan Pak Antok, lalu pilih mode bebas atau ulang kampanye. */
function showCampaignCard() {
  const total = totalStars(progress);
  const extra = advisor.isEnabled()
    ? advisorHtml(advisorLine({ kind: 'campaign', who: 'rina', total }, game)) +
      advisorHtml(advisorLine({ kind: 'campaign', who: 'antok', total }, game))
    : '';
  hud.campaignCard(progress, { extra, records: freeData.records });
}

/** Level 5 tamat → mode bebas di jaringan yang sama (tanpa memuat ulang). */
function startFreeMode() {
  const snapshot = startFree(game);
  if (!snapshot) return;
  freeData.snapshot = snapshot;
  if (persist) writeFree(freeData);
  drainOutbox(); // free-start
  rig.enabled = true;
  hud.update(game, { weather: viewport.getWeather() });
  updateHint();
}

/**
 * Mulai lagi mode bebas dari simpanan awalnya (jaringan akhir level 5). Seperti "ulangi level":
 * simpanan ditulis lalu halaman dimuat ulang dan langsung berjalan.
 */
function playFreeAgain() {
  const snapshot = freeData.snapshot;
  if (!snapshot) {
    hud.toast('Mode bebas belum terbuka', 'Selesaikan Level 5 dulu.', 'warn');
    return;
  }
  writeSave({ ...snapshot, levelSnapshot: null, savedAt: Date.now() });
  setAutoContinue('play');
  persist = false;
  window.location.reload();
}

/** Kampanye selesai: mulai lagi dari Level 1 dengan jaringan kosong (bintang terbaik tetap). */
function restartCampaign() {
  clearSave();
  persist = false;
  window.location.reload();
}

// ------------------------------------------------------------------ simpan & lanjutkan

/** Tulis simpanan. `force` mengabaikan pembatas 1 detik. */
function saveNow(force = false) {
  // Tantangan harian dimainkan di salinan: simpanan mode bebas pemain tidak boleh tertimpa.
  if (!persist || !game || game.status !== 'playing' || game.mode === 'challenge') return;
  const now = performance.now();
  if (!force && now - lastSaveAt < 1000) return;
  lastSaveAt = now;
  saveDirty = false;
  autosaveTimer = 0;
  writeSave(serializeGame(game));
}

/** Kartu awal → Lanjutkan: susun ulang state lalu tampilan 3D-nya. */
function continueSaved({ play = false, quiet = false } = {}) {
  sfx.unlock();
  if (!game || game.status !== 'ready' || !pendingSave) {
    beginShift();
    return;
  }
  const restored = restoreGame(game, pendingSave);
  pendingSave = null;
  if (!restored) {
    clearSave();
    hud.toast('Simpanan tidak bisa dimuat', 'Data kota berubah atau simpanan rusak. Shift baru dimulai.', 'bad');
    beginShift();
    return;
  }
  placePopView(); // wilayah dari simpanan: data center sudah dipindah oleh restoreGame
  rebuildView();
  rig.enabled = true;
  const focus = topology.odcs[0] ?? topology.pop;
  rig.flyTo(focus.x, focus.z, 320);
  if (play) game.paused = false;
  hud.update(game, { weather: viewport.getWeather() });
  if (!quiet) {
    hud.toast(
      game.level ? `Level ${game.level} · Hari ${game.day}` : `Dilanjutkan · Hari ${game.day}`,
      play ? 'Level diulang dari awal. Semoga lebih mulus kali ini.' : 'Permainan dijeda. Tekan Space untuk melanjutkan.',
      'ok',
    );
  }
  if (tutorialActive(game)) {
    shownOdpDistance = Boolean(game.tutorial.flags.triedHouse);
    updateTutorialGuide({ fly: true });
  }
  updateHint();
}

/** Bangun ulang objek 3D dari state hasil muat (tanpa animasi tumbuh). */
function rebuildView() {
  for (const node of topology.nodes.values()) {
    if (node.kind === 'pop') continue;
    view.addNode(node);
    clearTreesAt(node);
    if (node.status === 'building') view.startBuild?.(node);
  }
  view.setPoles(topology.poles);
  for (const pole of topology.poles) clearTreesAt(pole);
  const cables = [
    ...topology.odcs.filter((o) => o.feeder).map((o) => ({ node: o, info: o.feeder, kind: 'feeder' })),
    ...topology.odps.filter((o) => o.backbone).map((o) => ({ node: o, info: o.backbone, kind: 'distribusi' })),
  ];
  for (const { node, info, kind } of cables) {
    view.addBackbone(
      {
        id: `restore-${node.id}`,
        kind,
        mode: info.mode,
        from: info.from,
        targetId: node.id,
        points: info.points,
        poleSpots: info.poleSpots ?? [],
      },
      { instant: true },
    );
  }
  for (const house of topology.houses) {
    if (!house.installed) continue;
    const odp = topology.nodes.get(house.odpId);
    if (odp) view.addCable(odp, house, { instant: true });
  }
  for (const work of game.works) view.startWork(work);
  for (const ticket of game.tickets) {
    if (ticket.state !== 'open' || (ticket.type !== 'noc' && ticket.type !== 'feeder')) continue;
    if (ticket.type === 'feeder') {
      view.setAlarm(ticket.payload.odcId, true);
      for (const odpId of ticket.payload.odpIds ?? []) view.setAlarm(odpId, true);
    } else {
      view.setAlarm(ticket.payload.odpId, true);
    }
    // Van yang sedang jalan tidak ikut tersimpan: kirim ulang dari data center.
    if (ticket.payload.delegate) startCrewVan(ticket);
    else if (ticket.payload.dispatched) sendVan(ticket);
  }
  refreshBubbles();
  refreshPending();
  refreshCandidates();
}

// ------------------------------------------------------------------ tutorial

/** Kartu langkah, sorotan, dan penanda peta mengikuti kondisi terbaru. */
function updateTutorialGuide({ fly = false } = {}) {
  if (!game || !tutorialActive(game)) {
    tutorialUi.hideCard();
    view?.setTutorialMarker(null);
    return;
  }
  const step = currentStep(game);
  if (!step) return;
  const guide = stepGuide(step.id, {
    game,
    tool,
    panelTicketId: panels.view?.kind === 'ticket' ? panels.view.ticket.id : null,
  });
  const who = advisorFor(step.id);
  guide.advisor = { name: ADVISORS[who.who].name, img: portraitUrl(who.who, who.mood) };
  tutorialUi.setStep(game.tutorial.step, TUTORIAL_LENGTH, guide);
  tutorialUi.setHighlights(tutorialUi.isModalOpen() ? [] : guide.highlight ?? []);
  view.setTutorialMarker(guide.marker ?? null, {
    radius: guide.marker?.radius ?? 10,
    calm: Boolean(reducedMotionQuery?.matches),
  });
  if (fly && guide.marker && rig) {
    const r = guide.marker.radius ?? 10;
    rig.flyTo(guide.marker.x, guide.marker.z, r > 60 ? 320 : 230);
  }
}

/** Modal penjelasan langkah. `force` = dibuka lagi lewat tombol Penjelasan. */
function showStepModals(id, { force = false } = {}) {
  if (!id) return;
  let keys = STEP_MODALS[id] ?? [];
  if (id === 'try-far' && force) keys = ['odpDistance'];
  if (id === 'odp' && (force || !shownOdpDistance)) {
    keys = ['odpDistance'];
    shownOdpDistance = true;
  }
  if (force && id === 'noc') keys = ['noc'];
  if (id === 'finish') {
    const t = game.tutorial;
    tutorialUi.openModal(
      {
        kicker: 'Tutorial selesai',
        title: 'Jaringan pertama sudah hidup',
        img: 'img/tutorial/ftth-rantai.svg',
        alt: 'Rantai FTTH yang sudah dibangun',
        body: `
          <ul>
            <li>${topology.odcs.filter((o) => o.fed).length} ODC aktif, ${topology.odps.filter((o) => o.fed).length} tiang ODP tersambung, <b>${game.subscribers} pelanggan</b>.</li>
            <li>Kesalahan selama latihan: ${t.mistakes}. Di shift sungguhan semuanya dipotong dari kas, SLA dan reputasi.</li>
            <li>Bonus selesai tutorial: <b>${rupiah(TUTORIAL_BONUS)}</b>.</li>
            <li>Setelah ini jam berjalan, hari berganti tiap 4 menit, dan tiket acak masuk. Materi bisa dibaca ulang dari tombol <b>?</b>.</li>
          </ul>`,
      },
      [
        {
          label: 'Mulai shift',
          primary: true,
          run: () => {
            tutorialNext(game);
            drainOutbox();
          },
        },
        { label: 'Lihat-lihat dulu', escape: true },
      ],
    );
    return;
  }
  for (const key of keys) if (MODALS[key]) tutorialUi.openModal(MODALS[key]);
}

function onTutorialStep(event) {
  if (!tutorialActive(game)) return;
  showStepModals(event.id);
  updateTutorialGuide({ fly: event.id !== 'drop' });
  // Tiket latihan baru langsung disorot di antrean.
  if (event.id === 'ticket' || event.id === 'soc') hud.update(game, { weather: viewport.getWeather() });
  // Percobaan klik rumah butuh alat Periksa; alat ODC dari langkah sebelumnya akan menaruh rencana.
  if (event.id === 'try-far' && tool !== 'inspect' && tool !== 'drop') setTool('inspect');
  if (event.id === 'noc') {
    const id = game.tutorial.tickets.noc;
    if (id) selectTicket(id);
  }
}

function onTutorialEnd(event) {
  setTutorialDone(true);
  for (const ticket of event.removed ?? []) {
    if (ticket.type === 'noc') view.setAlarm(ticket.payload.odpId, false);
    if (panels.view?.kind === 'ticket' && panels.view.ticket.id === ticket.id) closePanel();
  }
  tutorialUi.clearModals();
  updateTutorialGuide();
  refreshBubbles();
  refreshCandidates();
  // Tutorial berjalan di Pusat Kota; sekarang pemain memilih lokasi data center untuk kampanye.
  offerRegion();
  if (event.skipped) {
    hud.toast('Tutorial dilewati', 'Shift berjalan. Materi tutorial bisa dibaca dari tombol ?.', 'warn');
  } else {
    sfx.success();
    hud.toast('Shift dimulai', `Bonus tutorial +${rupiah(event.bonus)}. Jam berjalan, tiket mulai masuk.`, 'ok');
  }
  updateHint();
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

function updateToolChip(next) {
  const shopName = document.getElementById('shop-tool-name');
  if (shopName) shopName.textContent = next === 'shop' ? 'Tutup' : 'Bangun';
  const chip = document.getElementById('tool-chip');
  const text = document.getElementById('tool-chip-text');
  if (!chip || !text) return;
  const label = TOOL_LABEL[next];
  chip.hidden = !label;
  if (label) text.textContent = `Alat: ${label}`;
}

/** Barang shop yang punya alat: set alatnya. Modul/upgrade: buka ODC yang sedang terbuka. */
function pickShopItem(id) {
  const item = itemById(id);
  if (!item || !game) return;
  if (!itemUnlocked(game, item)) {
    hud.toast(item.name, lockReason(game, item), 'warn');
    return;
  }
  if (item.tool) {
    setTool(item.tool);
    return;
  }
  const node = selectedNodeId ? topology.nodes.get(selectedNodeId) : null;
  if (!node || node.kind !== 'odc') {
    hud.toast(item.name, 'Klik satu ODC di peta, lalu pilih barang ini lagi.', 'warn');
    return;
  }
  selectNode(node.id, false);
  panels.render({ kind: 'node', node }, buildContext());
}

function setTool(next) {
  if (!TOOL_KEYS.includes(next)) return;
  tool = next;
  hud.setTool(next);
  view?.setHover(null);
  view?.clearRoutePreview();
  // Lapisan "data map" jaringan menyala terang saat bekerja dengan kabel, seperti SimCity.
  view?.setOverlay(CABLE_DRAG_TOOLS.includes(next) || next === 'drop' ? 1 : 0.35);
  hideDragTip();
  sfx.click();
  syncBlueprint();
  updateToolChip(next);
  if (next === 'shop') {
    panels.render({ kind: 'shop', tab: shopTab }, buildContext());
  } else if (next === 'terminal') {
    openTerminal();
  } else if (next === 'drop') {
    const ticket = activeTicket(game);
    if (ticket?.type === 'rtnet') showTicketArea(ticket);
    else hud.toast('Kabel drop', 'Buka tiket pasang baru dulu, lalu klik rumah bertanda teal.', 'warn');
  }
  updateHint();
}

function openTerminal() {
  if (!game) return;
  const ticket = activeTicket(game);
  if ((ticket?.type === 'noc' || ticket?.type === 'config') && panels.view?.kind !== 'ticket') {
    panels.render({ kind: 'ticket', ticket }, buildContext());
    return;
  }
  if (panels.view?.kind === 'terminal') {
    panels.terminal.focus();
    return;
  }
  panels.render({ kind: 'terminal' }, buildContext());
}

// ------------------------------------------------------------------ seleksi

function selectNode(id, fly = true) {
  const node = topology.nodes.get(id);
  if (!node) return;
  selectedNodeId = id;
  view.setSelected(id);
  if (fly) rig.flyTo(node.x, node.z, node.kind === 'pop' ? 320 : 200);
  panels.render({ kind: 'node', node }, buildContext());
  showCablePreview(node);
  updateHint();
  speak({ kind: 'node', node });
}

/** Garis rute kabel yang akan ditarik ke node terpilih (kalau belum tersambung). */
function showCablePreview(node, mode = 'udara') {
  const plan = node && node.status === 'built' && !node.fed ? cablePlan(game, node.id) : null;
  if (plan && !plan.blocked) view.showRoutePreview(plan, mode);
  else view.clearRoutePreview();
}

function showTicketArea(ticket) {
  view.setArea({ cx: ticket.payload.cx, cz: ticket.payload.cz, radius: ticket.payload.radius });
  refreshCandidates();
}

/** Lingkar area tiket aktif; balon rumahnya ikut disegarkan. */
function refreshCandidates() {
  const ticket = activeTicket(game);
  if (!ticket || ticket.type !== 'rtnet') view.setArea(null);
  refreshBubbles();
}

/** Balon status rumah (minta pasang, siap drop, offline, pelanggan, tiket penting) dari state saat ini. */
function refreshBubbles() {
  if (!bubbles || !game) return;
  bubbles.set(bubbleKinds(game));
}

function selectTicket(id) {
  const ticket = game?.tickets.find((t) => t.id === id && t.state === 'open');
  if (!ticket) return;
  game.activeId = id;
  requestAnimationFrame(() => hud.closeQueue());
  sfx.click();
  view.clearRoutePreview();

  if (ticket.type === 'rtnet') {
    selectedNodeId = null;
    view.setSelected(null);
    showTicketArea(ticket);
    rig.flyTo(ticket.payload.cx, ticket.payload.cz, 300);
    panels.render({ kind: 'ticket', ticket }, buildContext());
    // Tiket pasang baru dibuka dengan dialog warga (tiket latihan tutorial tidak).
    if (!ticket.practice && !tutorialActive(game) && stageOf(ticket) === 'request') citizens.openForTicket(ticket);
  } else if (ticket.type === 'noc' || ticket.type === 'feeder') {
    tool = 'terminal';
    hud.setTool('terminal');
    const targetId = alarmNodeId(ticket);
    const node = topology.nodes.get(targetId);
    selectedNodeId = targetId;
    view.setSelected(targetId);
    view.setArea(null);
    if (node) rig.flyTo(node.x, node.z, 190);
    panels.render({ kind: 'ticket', ticket }, buildContext());
    panels.terminal.print(`Alarm ${targetId} aktif. Ketik "alarms" lalu "ping ${targetId}".`, 'warn');
  } else if (ticket.type === 'config') {
    tool = 'terminal';
    hud.setTool('terminal');
    selectedNodeId = null;
    view.setSelected(null);
    view.setArea(null);
    panels.render({ kind: 'ticket', ticket }, buildContext());
    panels.terminal.print(`Tiket konfigurasi ${ticket.id}. Tekan "Buka lab" untuk mereset CHR dan mulai.`, 'warn');
  } else {
    const node = topology.nodes.get(ticket.payload.nodeId);
    selectedNodeId = ticket.payload.nodeId;
    view.setSelected(ticket.payload.nodeId);
    view.setArea(null);
    rig.flyTo(node.x, node.z, 250);
    panels.render({ kind: 'ticket', ticket }, buildContext());
  }
  updateHint();
}

// ------------------------------------------------------------------ klik & drag

function handlePick(x, y) {
  if (!game || game.status !== 'playing') return;

  if (NODE_TOOLS.includes(tool)) {
    const hit = nodeAt(x, y);
    // Klik rencana yang sudah ada membukanya, bukan menaruh rencana baru.
    if (hit?.node) {
      selectNode(hit.node.id, false);
      return;
    }
    const point = groundAt(x, y);
    if (point) placeAt(tool, point.x, point.z);
    return;
  }

  const hit = nodeAt(x, y);
  if (hit?.node) {
    handleNodeClick(hit.node);
    return;
  }
  if (hit?.pole) {
    selectedPoleId = hit.pole.id;
    hud.toast(hit.pole.id, hit.pole.used ? 'Tiang menopang kabel udara.' : 'Tiang belum dipakai · drag untuk menggeser · Delete untuk membongkar.', '');
    speak({ kind: 'pole', pole: hit.pole });
    return;
  }

  // Balon di atas rumah: klik balon = klik rumahnya (atau membuka tiket untuk wajah tokoh).
  const bubble = bubbleAt(x, y);
  if (bubble?.houseId) {
    handleHouseClick(game.housesById.get(bubble.houseId));
    return;
  }
  if (bubble?.ticketId) {
    selectTicket(bubble.ticketId);
    return;
  }

  const house = houseAt(x, y);
  if (house) {
    handleHouseClick(house);
    return;
  }
  closePanel();
}

function bubbleAt(clientX, clientY) {
  if (!bubbles) return null;
  raycaster.setFromCamera(toNdc(clientX, clientY), viewport.camera);
  return bubbles.pick(raycaster);
}

function placeAt(kind, x, z) {
  const result = placeNode(game, kind, x, z);
  if (!result.ok) {
    hud.toast('Tidak bisa dipasang di sini', result.reason, 'bad');
    sfx.fail();
    return;
  }
  if (kind !== 'pole') sfx.click(); // tiang berbunyi lewat event 'pole'
  if (kind === 'pole') {
    hud.toast(`${result.node.id} berdiri`, `${rupiah(poleCost(game))} · kabel udara di dekatnya akan memakai tiang ini.`, 'ok');
    return;
  }
  selectNode(result.node.id, false);
}

function handleNodeClick(node) {
  if (node.kind === 'pop') {
    openDataCenter();
    return;
  }
  const ticket = activeTicket(game);
  if (ticket?.type === 'noc' && ticket.payload.odpId === node.id) {
    panels.render({ kind: 'ticket', ticket }, buildContext());
    sfx.click();
    return;
  }
  selectNode(node.id, node.status !== 'plan');
  sfx.click();
}

function handleHouseClick(house) {
  const ticket = ticketForHouse(game, house.id);
  if (ticket && (tool === 'drop' || tool === 'inspect')) {
    const result = installHouse(game, house.id);
    // Rumah yang belum mau: dialog bujuk dengan promo, bukan sekadar toast penolakan.
    if (result.declined) {
      sfx.click();
      citizens.persuade(ticket, house.id);
      return;
    }
    // Langkah "coba" tutorial: kegagalan jadi modal akibat, bukan toast.
    const lesson = noteHouseAttempt(game, result);
    if (!result.ok) {
      if (!lesson) hud.toast('Pemasangan ditolak', result.reason, 'bad');
      sfx.fail();
    }
    drainOutbox();
    speak({ kind: 'house', house }); // sesudah percobaan: komentarnya mengikuti hasilnya
    return;
  }
  speak({ kind: 'house', house });
  if (house.installed) {
    hud.toast(`${house.id} aktif`, `Terhubung ke ${house.odpId}.`, 'ok');
  } else {
    const odp = house.odpId ? `Dalam jangkauan ${house.odpId}.` : 'Belum ada tiang ODP yang menjangkau.';
    hud.toast(`${house.id} belum berlangganan`, odp, '');
  }
}

// ------------------------------------------------------------------ tarik kabel (drag ala SimCity)

const dragTip = document.getElementById('drag-tip');
function showDragTip(x, y, html, tone = '') {
  if (!dragTip) return;
  dragTip.innerHTML = html;
  dragTip.dataset.tone = tone;
  dragTip.hidden = false;
  const rect = canvas.getBoundingClientRect();
  dragTip.style.transform = `translate(${Math.round(x - rect.left + 18)}px, ${Math.round(y - rect.top + 14)}px)`;
}
function hideDragTip() {
  if (dragTip) dragTip.hidden = true;
}

/** Node jaringan terbangun di bawah kursor atau dalam 22 m dari titik tanah. */
function cableNodeAt(x, y) {
  const hit = nodeAt(x, y);
  if (hit?.node && hit.node.status === 'built') return hit.node;
  const point = groundAt(x, y);
  if (!point) return null;
  let best = null;
  let bestD = 22;
  for (const node of topology.nodes.values()) {
    if (node.status !== 'built') continue;
    const d = Math.hypot(node.x - point.x, node.z - point.z);
    if (d < bestD) {
      bestD = d;
      best = node;
    }
  }
  if (best) return best;
  // Tiang feeder: titik sadapan. Kabel baru menempel di tiang ini, bukan di induknya.
  let pole = null;
  let poleD = 14;
  for (const p of topology.poles) {
    const d = Math.hypot(p.x - point.x, p.z - point.z);
    if (d < poleD) {
      poleD = d;
      pole = p;
    }
  }
  const owner = pole ? feederOwnerOfPole(pole) : null;
  if (!owner) return null;
  return { id: `${owner.id}@${pole.id}`, kind: 'pole', poleId: pole.id, tapOf: owner.id, x: pole.x, z: pole.z, fed: true };
}

/** ODC ber-feeder yang tiangnya dipakai kabel ini (titik sadapan yang sah). */
function feederOwnerOfPole(pole) {
  for (const odc of topology.odcs) {
    if (odc.status !== 'built' || !odc.fed) continue;
    for (const spot of odc.feeder?.poleSpots ?? []) {
      if (Math.hypot(spot.x - pole.x, spot.z - pole.z) < 1.5) return odc;
    }
  }
  return null;
}

/**
 * Pasangan sumber → target dari dua node yang disambung pemain, apa pun arah
 * drag-nya. Mengembalikan {from, target, plan} atau {reason}.
 */
function rawCablePairing(a, b) {
  if (!a || !b || a.id === b.id) return null;
  // Salah satu ujung adalah tiang feeder: hasilnya sadapan, bukan feeder baru.
  if (a.kind === 'pole' || b.kind === 'pole') {
    const pole = a.kind === 'pole' ? a : b;
    const other = a.kind === 'pole' ? b : a;
    if (other.kind === 'pop' || other.fed) return { reason: `${other.id} sudah punya sumber.` };
    if (workFor(game, other.id)) return { reason: `Kabel ke ${other.id} sedang dikerjakan.` };
    const plan = cablePlan(game, other.id, { from: pole.tapOf, tap: { poleId: pole.poleId } });
    if (plan && !plan.blocked) return { from: pole, target: other, plan, tap: plan.tap };
    return { reason: plan?.blocked ?? 'Tiang ini tidak bisa disadap.' };
  }
  for (const [src, dst] of [[a, b], [b, a]]) {
    if (dst.kind === 'pop' || dst.fed) continue;
    const plan = cablePlan(game, dst.id, { from: src.id });
    if (plan && !plan.blocked) return { from: src, target: dst, plan };
  }
  const target = !a.fed && a.kind !== 'pop' ? a : !b.fed && b.kind !== 'pop' ? b : null;
  if (!target) return { reason: 'Keduanya sudah tersambung.' };
  if (workFor(game, target.id)) return { reason: `Kabel ke ${target.id} sedang dikerjakan.` };
  const other = target === a ? b : a;
  const plan = cablePlan(game, target.id, { from: other.id });
  return { reason: plan?.blocked ?? 'Sambungan ini tidak sah.' };
}

const WRONG_KIND = {
  feeder: 'Kabel feeder hanya dari data center (atau ODC) ke ODC. Untuk ke tiang ODP pakai Kabel distribusi.',
  distribusi: 'Kabel distribusi hanya dari ODC ke tiang ODP. Untuk menyambung ODC pakai Kabel feeder.',
};

/** Alat kabel yang dipakai menentukan jenis kabel yang boleh ditarik. */
function cablePairing(a, b, wanted = tool) {
  const pair = rawCablePairing(a, b);
  if (!pair?.plan || !WRONG_KIND[wanted]) return pair;
  if (pair.plan.kind !== wanted) return { reason: WRONG_KIND[wanted] };
  return pair;
}

function cableTipHtml(pair) {
  const option = pair.plan[cableMode];
  const poles = option.poles;
  const label = pair.plan.kind === 'feeder' ? 'Feeder 96 core' : 'Distribusi 12 core';
  return `<b>${pair.from.id} → ${pair.target.id}</b><span>${label} · ${cableMode} · ${pair.plan.meters} m</span><span>${rupiah(option.cost)}${poles ? ` · ${poles.fresh} tiang baru${poles.reused ? ` · ${poles.reused} dipakai ulang` : ''}` : ''} · lepas untuk membangun</span>`;
}

function updateCableDrag(x, y, final = false) {
  const start = dragging.start ?? topology.nodes.get(dragging.startId);
  const end = cableNodeAt(x, y);
  const pair = end && end.id !== start?.id ? cablePairing(start, end, dragging.wanted ?? tool) : null;
  dragging.pair = pair?.plan ? pair : null;
  if (final) return;
  const now = performance.now();
  if (now - lastDragPreview < 45) return;
  lastDragPreview = now;

  if (pair?.plan) {
    view.showRoutePreview(pair.plan, cableMode, { valid: true, poles: pair.plan.udara?.poles.spots ?? [] });
    showDragTip(x, y, cableTipHtml(pair), game.money < pair.plan[cableMode].cost ? 'bad' : 'ok');
    return;
  }
  if (start?.kind === 'pole') {
    showDragTip(x, y, `<b>${start.id}</b><span>Lepas di atas ODC untuk menyadap feeder ${start.tapOf}</span>`, pair?.reason ? 'bad' : '');
    return;
  }
  // Belum di atas target: garis tetap mengikuti jalan sampai ke kursor.
  const point = groundAt(x, y);
  const free = point && start ? routeToPoint(game, start.id, point.x, point.z) : null;
  if (free) view.showRoutePreview({ ...free, kind: start.kind === 'pop' ? 'feeder' : 'distribusi' }, 'galian', { valid: !pair });
  else view.clearRoutePreview();
  showDragTip(
    x,
    y,
    pair?.reason
      ? `<b>Tidak bisa</b><span>${pair.reason}</span>`
      : `<b>${start.id} → …</b><span>${free ? `${free.meters} m mengikuti jalan` : 'arahkan ke jalan'}</span><span>${start.kind === 'pop' ? 'lepas di atas ODC' : 'lepas di atas tiang ODP'}</span>`,
    pair?.reason ? 'bad' : '',
  );
}

function finishCableDrag(x, y) {
  updateCableDrag(x, y, true);
  const pair = dragging.pair;
  view.clearRoutePreview();
  hideDragTip();
  if (!pair) {
    const start = dragging.start ?? topology.nodes.get(dragging.startId);
    const end = cableNodeAt(x, y);
    const why = end && end.id !== start?.id ? cablePairing(start, end, dragging.wanted ?? tool)?.reason : null;
    if (why) hud.toast('Kabel tidak ditarik', why, 'bad');
    return;
  }
  buildCable(pair.target.id, cableMode, { from: pair.plan.from, tap: pair.plan.tap ?? null });
}

/** Drag: kabel (alat Tarik kabel), atau geser rencana ODC/ODP dan tiang biasa. */
function handleDragStart(x, y) {
  if (!game || game.status !== 'playing') return false;
  if (CABLE_DRAG_TOOLS.includes(tool)) {
    const node = cableNodeAt(x, y);
    if (!node) return false;
    dragging = { kind: 'cable', startId: node.id, start: node, pair: null, wanted: tool };
    view.setSelected(node.kind === 'pole' ? node.tapOf : node.id);
    return true;
  }
  const hit = nodeAt(x, y);
  if (hit?.node?.status === 'plan') {
    dragging = { id: hit.node.id, kind: hit.node.kind };
    return true;
  }
  if (hit?.pole && !hit.pole.used) {
    dragging = { id: hit.pole.id, kind: 'pole' };
    return true;
  }
  // Tiang rencana kabel udara: geser ke bahu lain sebelum kabel ditarik.
  const planned = plannedPoleAt(x, y);
  if (planned) {
    dragging = { kind: 'plan-pole', ...planned, moved: false };
    return true;
  }
  return false;
}

function dragPlannedPole(x, y) {
  const now = performance.now();
  if (now - lastDragPreview < 45) return;
  lastDragPreview = now;
  const point = groundAt(x, y);
  if (!point) return;
  const result = moveCablePole(game, dragging.targetId, dragging.index, point.x, point.z);
  view.setHover(result.ok ? result.spot : point, 0, result.ok);
  if (!result.ok) return;
  dragging.moved = true;
  drainOutbox();
  const node = panels.view?.kind === 'node' ? panels.view.node : null;
  if (node?.id === dragging.targetId) showCablePreview(node);
  const poles = result.plan?.udara?.poles;
  if (poles) {
    hud.setHint(`${dragging.targetId}: tiang ${dragging.index + 1}/${poles.total} digeser · ${result.plan.meters} m · kabel udara ${rupiah(result.plan.udara.cost)}`);
  }
}

function handleDrag(x, y) {
  if (!dragging) return;
  if (dragging.kind === 'cable') {
    updateCableDrag(x, y);
    return;
  }
  if (dragging.kind === 'plan-pole') {
    dragPlannedPole(x, y);
    return;
  }
  const point = groundAt(x, y);
  if (!point) return;
  const spot = snapToRoad(topology, point.x, point.z, dragging.kind, dragging.id);
  view.setHover(spot ?? point, dragging.kind === 'odp' ? ODP_RADIUS : 0, Boolean(spot), dragging.kind);
  if (!spot) return;
  const result = moveNode(game, dragging.id, point.x, point.z);
  if (!result.ok) return;
  if (dragging.kind === 'pole') {
    view.setPoles(topology.poles);
  } else {
    view.moveNode(result.node);
    clearTreesAt(result.node);
    if (selectedNodeId !== dragging.id) {
      selectedNodeId = dragging.id;
      view.setSelected(dragging.id);
    }
    if (dragging.kind === 'odp') {
      refreshCandidates();
      hud.setHint(`${dragging.id}: ${reachAt(topology, result.node.x, result.node.z)} rumah dalam jangkauan ${ODP_RADIUS} m`, { transient: true });
    }
    if (panels.view?.kind === 'node' && panels.view.node.id === dragging.id) panels.refresh(buildContext());
  }
}

function handleDragEnd(x, y, wasTap) {
  const drag = dragging;
  if (drag?.kind === 'cable') {
    if (wasTap) {
      dragging = null;
      selectNode(drag.startId, false);
      return;
    }
    finishCableDrag(x, y);
    dragging = null;
    return;
  }
  if (drag?.kind === 'plan-pole') {
    dragging = null;
    view.setHover(null);
    if (wasTap) {
      selectNode(drag.targetId, false);
      return;
    }
    renderPanel();
    updateHint();
    return;
  }
  dragging = null;
  view.setHover(null);
  if (!drag) return;
  if (wasTap && drag.kind !== 'pole') {
    selectNode(drag.id, false);
    return;
  }
  if (drag.kind !== 'pole') {
    const node = topology.nodes.get(drag.id);
    if (node) panels.render({ kind: 'node', node }, buildContext());
  }
  updateHint();
}

function handleHover(x, y) {
  updateCursor(x, y);
  if (!game || game.status !== 'playing') return;
  const now = performance.now();
  if (now - lastHover < 60) return;
  lastHover = now;

  if (tool === 'odc' || tool === 'odp' || tool === 'pole') {
    const point = groundAt(x, y);
    if (!point) {
      view.setHover(null);
      return;
    }
    const spot = snapToRoad(topology, point.x, point.z, tool);
    view.setHover(spot ?? point, tool === 'odp' ? ODP_RADIUS : 0, Boolean(spot), tool);
    if (tool === 'odp' && spot) hud.setHint(`Di sini: ${reachAt(topology, spot.x, spot.z)} rumah dalam jangkauan · klik untuk menaruh tiang ODP`, { transient: true });
    return;
  }

  const ticket = activeTicket(game);
  if (ticket?.type !== 'rtnet') return;
  const house = houseAt(x, y);
  const next = house && ticket.payload.houseIds.includes(house.id) && !house.installed ? dropPreview(game, house) : null;
  if (next?.houseId !== preview?.houseId) {
    preview = next;
    if (panels.view?.kind === 'ticket') panels.refresh(buildContext());
  }
}

// ------------------------------------------------------------------ aksi

function dispatchTechnician(nodeId) {
  if (!game) return { ok: false, reason: 'Simulasi belum berjalan.' };
  const node = topology.nodes.get(nodeId);
  if (!node) return { ok: false, reason: `${nodeId} tidak ada.` };
  const path = findPath(topology.graph, topology.pop.nodeId, node.nodeId);
  if (!path) return { ok: false, reason: `Rute jalan ke ${nodeId} tidak ditemukan.` };

  // Hanya ada satu van. Mengirimnya ke tiket kedua saat masih bertugas akan membatalkan
  // tiket pertama (penyelesaiannya hanya terjadi saat van tiba), jadi ditolak.
  const target = game.tickets.find(
    (t) =>
      t.state === 'open' &&
      ((t.type === 'noc' && t.payload.odpId === nodeId) || (t.type === 'feeder' && t.payload.odcId === nodeId)),
  );
  const busyWith = target ? vanBusyWith(van, vanTicketId, target.id, isTicketOpen) : null;
  if (busyWith) {
    return { ok: false, reason: `Van masih bertugas di ${busyWith}. Tunggu sampai selesai atau serahkan tiket ini ke kru.` };
  }

  const result = dispatchTo(game, nodeId);
  if (!result.ok) return result;

  const { ticket } = result;
  sendVan(ticket, path);
  sfx.dispatch();
  return { ok: true, eta: van.eta, hops: path.length };
}

const isTicketOpen = (id) => game?.tickets.some((t) => t.id === id && t.state === 'open') ?? false;

/** Matikan alarm di peta untuk tiket NOC, termasuk seluruh subtree feeder putus. */
function clearAlarm(ticket) {
  if (ticket.type === 'feeder') {
    view.setAlarm(ticket.payload.odcId, false);
    for (const odpId of ticket.payload.odpIds ?? []) view.setAlarm(odpId, false);
  } else {
    view.setAlarm(alarmNodeId(ticket), false);
  }
  refreshBubbles();
}

/** Van dari data center ke ODP tiket; tiba = tiket NOC selesai. */
function sendVan(ticket, path = null) {
  const targetId = alarmNodeId(ticket);
  const target = topology.nodes.get(targetId);
  const route = path ?? (target ? findPath(topology.graph, topology.pop.nodeId, target.nodeId) : null);
  if (!target || !route) return false;
  van.send(pathToPoints(topology.graph, route), {
    onArrive: () => {
      if (ticket.payload.ride) {
        arriveWithPov(ticket, target);
        return;
      }
      resolveNoc(game, ticket.id);
      view.pulseAt(target.x, target.z, 0x5fd393);
    },
  });
  vanTicketId = ticket.id;
  van.speedMul = weatherModifiers(game.weather).vanSpeedMul;
  return true;
}

/** Pemain ikut van. POV dinyalakan bila perlu, lalu kamera menempel pada van. */
function joinVan(ticketId) {
  if (!game || !van || !pov) {
    hud?.toast('POV Teknisi tidak aktif', 'Muat tanpa ?pov=off untuk ikut van.', 'warn');
    return false;
  }
  const ticket =
    game.tickets.find((t) => t.id === ticketId && t.state === 'open') ??
    (panels.view?.kind === 'ticket' ? panels.view.ticket : activeTicket(game));
  if (!ticket || (ticket.type !== 'noc' && ticket.type !== 'feeder')) return false;
  if (!ticket.payload.dispatched) {
    hud.toast('Teknisi belum berangkat', 'Kirim teknisi dulu dari panel tiket.', 'warn');
    return false;
  }
  if (!rideableTicket(ticket)) {
    hud.toast('Tidak bisa ikut van', 'Tiket ini ditangani kru atau latihan, jadi van-nya berjalan sendiri.', 'warn');
    return false;
  }
  // Van harus sedang menuju tiket INI, bukan pulang atau melayani tiket lain.
  if (van.state !== 'driving' || van.returning || vanTicketId !== ticket.id) {
    hud.toast('Van tidak bisa dinaiki', 'Van sudah tiba, sedang pulang, atau bertugas di tiket lain.', 'warn');
    return false;
  }
  if (!ticket.payload.ride) game.stats.povRides = (game.stats.povRides ?? 0) + 1;
  ticket.payload.ride = true;
  van.holdAtArrival();
  if (!pov.isActive()) {
    const ok = pov.enterAt(van.x, van.z, van.heading);
    if (!ok) {
      ticket.payload.ride = false;
      van.hold = false;
      return false;
    }
  }
  pov.rideVan(van, ticket.id);
  closePanel();
  hud.toast('Ikut van', `Menuju ${alarmNodeId(ticket)} · ${Math.max(1, Math.round(van.eta))} detik.`, 'ok');
  return true;
}

/** Van berhenti dan pemain turun; tiket tetap terbuka sampai diperbaiki. */
function arriveWithPov(ticket, target) {
  ticket.payload.ride = false;
  if (!pov?.isActive()) {
    // Pemain keluar dari POV saat di jalan: selesaikan seperti jalur lama.
    resolveNoc(game, ticket.id);
    drainOutbox();
    van.release();
    return;
  }
  const spot = pov.spawnNear(target.x, target.z, 0) ?? { x: van.x, z: van.z };
  const yaw = Math.atan2(-(target.x - spot.x), -(target.z - spot.z));
  const at = pov.arriveFromVan({ x: spot.x, z: spot.z, yaw });
  ticket.payload.onSite = true;
  van.holdAtArrival();
  view.pulseAt(target.x, target.z, 0x5fd393);
  hud.toast('Tiba di lokasi', `${target.id} · tekan Perbaiki sekarang di panel tiket.`, 'ok');
  if (panels.view?.kind === 'ticket' && panels.view.ticket.id === ticket.id) {
    panels.refresh(buildContext());
  } else {
    selectTicket(ticket.id);
  }
  refreshBubbles();
  return at;
}

/** Jaring pengaman: tiket yang sudah di lokasi diselesaikan van bila pemain pergi. */
function armSiteFallback() {
  if (!game) return;
  const onSite = game.tickets.find((t) => t.state === 'open' && t.payload?.onSite);
  if (onSite) siteWork.armFallback(onSite.id, game.elapsed);
}

function startSiteRepair() {
  const ticket = panels.view?.kind === 'ticket' ? panels.view.ticket : activeTicket(game);
  if (!ticket || (ticket.type !== 'noc' && ticket.type !== 'feeder')) return false;
  if (ticket.state !== 'open' || !ticket.payload.onSite) return false;
  if (!siteWork.startRepair(ticket.id, game.elapsed)) return false;
  pov?.setWorking(true);
  hud.toast('Perbaikan dimulai', `${alarmNodeId(ticket)} · teknisi bekerja ${REPAIR_SECONDS} detik.`, 'warn');
  if (panels.view?.kind === 'ticket') panels.refresh(buildContext());
  return true;
}

/** Van pulang ke data center lewat jalur yang sama, lalu menghilang. */
function sendVanHome(target) {
  vanTicketId = null;
  if (!van) return;
  const route = target ? findPath(topology.graph, target.nodeId, topology.pop.nodeId) : null;
  if (!route || route.length < 2) {
    van.release();
    return;
  }
  van.speedMul = weatherModifiers(game.weather).vanSpeedMul;
  van.sendHome(pathToPoints(topology.graph, route), { onArrive: () => van.release() });
}

/**
 * Tutup tiket yang sudah di lokasi (hasil sama dengan jalur otomatis), lalu van pulang.
 * `vanGoingHome` mencegah handler `resolved` menghilangkan van seketika.
 */
function finishAtSite(ticketId, title, body, tone) {
  const ticket = game.tickets.find((t) => t.id === ticketId && t.state === 'open');
  if (!ticket) return;
  const target = topology.nodes.get(alarmNodeId(ticket));
  vanGoingHome = ticketId;
  resolveNoc(game, ticketId);
  drainOutbox();
  vanGoingHome = null;
  hud.toast(title, `${alarmNodeId(ticket)} ${body}`, tone);
  sendVanHome(target);
}

/** Timer perbaikan 4 dtk dan jaring pengaman 10 dtk; dipanggil setelah stepGame. */
function updateSiteWork() {
  if (!game) return;
  for (const event of siteWork.tick(game.elapsed, isTicketOpen)) {
    if (event.type === 'repair-lost') {
      pov?.setWorking(false);
      if (vanTicketId === event.ticketId) {
        van?.release();
        vanTicketId = null;
      }
    } else if (event.type === 'repair-done') {
      pov?.setWorking(false);
      finishAtSite(event.ticketId, 'Perbaikan selesai', 'pulih · tiket ditutup.', 'ok');
    } else if (event.type === 'fallback-done') {
      hud.unpinToast('site-fallback');
      finishAtSite(event.ticketId, 'Van menyelesaikan perbaikan', 'pulih tanpa menunggu pemain.', '');
    }
  }
  // Kartu hitung mundur saat pemain pergi sebelum memperbaiki.
  const left = siteWork.fallbackLeft(game.elapsed);
  if (left == null) {
    hud.unpinToast('site-fallback');
  } else {
    const ticket = game.tickets.find((t) => t.id === siteWork.fallback?.ticketId);
    hud.pinToast(
      'site-fallback',
      `Selesaikan otomatis dalam ${Math.ceil(left)} dtk`,
      `${ticket ? alarmNodeId(ticket) : 'Lokasi'} · van memperbaiki sendiri karena kamu pergi.`,
      'warn',
    );
  }
  // Pemain masih menumpang tetapi van sudah dilepas (tiket habis/ditutup): turunkan.
  if (pov?.isRiding() && van && van.state === 'idle') {
    pov.arriveFromVan({ x: van.x, z: van.z, yaw: van.heading });
    hud.toast('Perjalanan dibatalkan', 'Tiketnya sudah tidak aktif, jadi van berhenti.', 'warn');
  }
}

/** Bersihkan timer perbaikan/fallback saat tiket ditutup jalur lain. */
function clearSiteWork(ticketId) {
  siteWork.cancel(ticketId);
  if (!siteWork.fallback) hud.unpinToast('site-fallback');
  pov?.setWorking(false);
  // Van pulang setelah perbaikan: jangan dihilangkan. Hanya lepas van milik tiket ini;
  // tiket lain yang ditutup tidak boleh menghentikan van yang sedang bertugas.
  if (vanGoingHome === ticketId) return;
  if (van && vanTicketId === ticketId && van.state !== 'idle') {
    van.release();
    vanTicketId = null;
  }
}

/** Tawaran ikut van untuk HUD POV selama van masih di jalan menuju tiket. */
function rideOffer() {
  if (!game || !van || !pov?.isActive() || pov.isRiding() || van.state !== 'driving' || van.returning) return null;
  const ticket = game.tickets.find(
    (t) => t.id === vanTicketId && rideableTicket(t) && !t.payload.onSite && !t.payload.ride,
  );
  if (!ticket) return null;
  return {
    ticketId: ticket.id,
    text: `Van menuju ${alarmNodeId(ticket)} · ${Math.max(1, Math.ceil(van.eta))} dtk`,
  };
}

/** ETA dan tujuan di HUD selama pemain menumpang. */
function rideStatus() {
  if (!pov?.isRiding() || !van || van.state !== 'driving') return null;
  const ticket = game?.tickets.find((t) => t.id === vanTicketId);
  return rideStatusText(ticket ? alarmNodeId(ticket) : 'lokasi', van.eta);
}

/**
 * Lewati sisa perjalanan: van langsung tiba. Hanya saat menumpang, dan jam game
 * tidak dimajukan (tiket tidak kedaluwarsa karena lompatan ini).
 */
function skipRide() {
  if (!pov?.isRiding() || !van || van.state !== 'driving') return false;
  return van.skipToEnd();
}

/**
 * Van kru menuju ODP tiket yang diserahkan. Kecepatan disetel supaya tiba tepat saat waktu jalan
 * di state habis (delegate.travelUntil); sisanya kru memperbaiki di lokasi.
 */
function startCrewVan(ticket) {
  const d = ticket.payload.delegate;
  const odp = topology.nodes.get(ticket.payload.odpId);
  if (!d || !odp || game.elapsed >= d.travelUntil) return;
  const route = findPath(topology.graph, topology.pop.nodeId, odp.nodeId);
  if (!route) return;
  const points = pathToPoints(topology.graph, route);
  let length = 0;
  for (let i = 1; i < points.length; i += 1) length += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  const cv = new TechnicianVan(viewport.scene);
  cv.send(points, { onArrive: () => view.pulseAt(odp.x, odp.z, 0x5fd393) });
  cv.speedMul = Math.max(0.2, length / (cv.speed * Math.max(1, d.travelUntil - game.elapsed)));
  crewVans.push(cv);
}

/** Serahkan tiket ke kru berskill dari panel tiket. */
function delegateFromUi(ticketId) {
  const result = delegateTicket(game, ticketId);
  if (!result.ok) {
    hud.toast('Belum bisa diserahkan', result.reason, 'bad');
    sfx.fail();
    return;
  }
  sfx.dispatch();
  drainOutbox();
  renderPanel();
}

function buildCable(targetId, mode, { quiet = false, from = null, tap = null } = {}) {
  const result = startCable(game, targetId, mode, { from, tap });
  if (!result.ok) {
    if (!quiet) hud.toast('Kabel gagal ditarik', result.reason, 'bad');
    return result;
  }
  // Bunyi mulai kerja (cangkul galian / winch udara) diputar dari event 'work'.
  const w = result.work;
  hud.toast(
    `${w.kind === 'feeder' ? 'Feeder' : 'Distribusi'} ${w.mode === 'galian' ? 'galian' : 'udara'} dimulai`,
    `${w.from} → ${w.targetId} · ${w.meters} m · ${rupiah(w.cost)} · ${Math.round(w.seconds)} detik`,
    'warn',
  );
  view.clearRoutePreview();
  renderPanel();
  updateHint();
  return result;
}

function handleAction(action) {
  if (!action) return;
  if (action === 'close') {
    closePanel();
    return;
  }
  if (action === 'focus') {
    const ticket = panels.view?.kind === 'ticket' ? panels.view.ticket : null;
    if (ticket?.type === 'rtnet') {
      rig.flyTo(ticket.payload.cx, ticket.payload.cz, 300);
      return;
    }
    const node = selectedNodeId ? topology.nodes.get(selectedNodeId) : null;
    if (node) rig.flyTo(node.x, node.z, 200);
    return;
  }
  if (action.startsWith('tool:')) {
    setTool(action.slice(5));
    return;
  }
  if (action.startsWith('shop:tab:')) {
    shopTab = action.slice('shop:tab:'.length);
    if (panels.view?.kind === 'shop') panels.render({ kind: 'shop', tab: shopTab }, buildContext());
    return;
  }
  if (action.startsWith('shop:pick:')) {
    pickShopItem(action.slice('shop:pick:'.length));
    return;
  }
  if (action.startsWith('preview:')) {
    const node = panels.view?.kind === 'node' ? panels.view.node : null;
    if (node) showCablePreview(node, action.slice(8));
    return;
  }
  if (action === 'confirm') {
    const node = panels.view?.node;
    if (!node) return;
    const result = confirmNode(game, node.id);
    if (!result.ok) {
      hud.toast('Belum bisa dipasang', result.reason, 'bad');
      sfx.fail();
    }
    return;
  }
  if (action.startsWith('delegate:')) {
    delegateFromUi(action.slice(9));
    return;
  }
  if (action === 'demolish') {
    const node = panels.view?.node;
    if (node) requestDemolish(node.id);
    return;
  }
  if (action === 'cancel-plan') {
    const node = panels.view?.node;
    if (node) cancelPlan(game, node.id);
    closePanel();
    return;
  }
  if (action.startsWith('cable:')) {
    const node = panels.view?.node;
    if (node) buildCable(node.id, action.slice(6));
    return;
  }
  if (action === 'cable-flip' || action === 'cable-reset') {
    const node = panels.view?.node;
    if (!node) return;
    const result = action === 'cable-flip' ? flipCableSide(game, node.id) : resetCableEdit(game, node.id);
    if (!result.ok) {
      hud.toast('Rute tidak diubah', result.reason, 'bad');
      return;
    }
    sfx.click();
    drainOutbox();
    renderPanel();
    showCablePreview(node);
    const plan = cablePlan(game, node.id);
    if (plan?.udara) {
      hud.toast(
        action === 'cable-flip' ? 'Rute pindah ke seberang jalan' : 'Rute kembali otomatis',
        `${plan.from} → ${node.id} · ${plan.meters} m · ${plan.udara.poles.total} tiang · udara ${rupiah(plan.udara.cost)}`,
        '',
      );
    }
    return;
  }
  if (action === 'cable-share-poles') {
    const node = panels.view?.node;
    if (!node) return;
    const result = shareExistingPoles(game, node.id);
    if (!result.ok) {
      hud.toast('Tidak bisa menumpang tiang', result.reason, 'bad');
      return;
    }
    sfx.click();
    drainOutbox();
    renderPanel();
    showCablePreview(node);
    const poles = result.plan.udara.poles;
    hud.toast(
      'Kabel menumpang tiang yang ada',
      `${result.shared} tiang bersama · ${poles.fresh} tiang baru · hemat ${rupiah(poles.saved)}`,
      'ok',
    );
    return;
  }
  if (action.startsWith('cable-cores:')) {
    const node = panels.view?.node;
    const cores = Number(action.slice(12));
    if (!node || !Number.isFinite(cores)) return;
    game.cableChoice ??= {};
    game.cableChoice[node.id] = { ...(game.cableChoice[node.id] ?? {}), cores };
    sfx.click();
    renderPanel();
    showCablePreview(node);
    const plan = cablePlan(game, node.id);
    if (plan?.blocked) hud.toast('Core tidak cukup', plan.blocked, 'bad');
    return;
  }
  if (action.startsWith('cable-source:')) {
    const node = panels.view?.node;
    if (!node) return;
    const [from, poleId] = action.slice(13).split('@');
    const pick = cableSources(game, node.id).find(
      (s) => s.from === from && (poleId ? s.tap?.poleId === poleId : !s.tap),
    );
    if (!pick) return;
    if (pick.blocked) {
      hud.toast('Sumber tidak bisa dipakai', pick.blocked, 'bad');
      return;
    }
    game.cableChoice ??= {};
    game.cableChoice[node.id] = { from: pick.from, tap: pick.tap ?? null, cores: game.cableChoice[node.id]?.cores ?? null };
    sfx.click();
    renderPanel();
    showCablePreview(node);
    hud.toast(
      pick.tap ? 'Sumber: sadapan feeder' : 'Sumber: data center',
      `${pick.label} · ${pick.meters} m · ${rupiah(pick.cost)}${pick.savings ? ` · hemat ${rupiah(pick.savings.cost)}` : ''}`,
      'ok',
    );
    return;
  }
  if (action.startsWith('cable-upgrade:')) {
    const node = panels.view?.node;
    if (!node) return;
    const [, cores, mode] = action.split(':');
    const result = upgradeFeeder(game, node.id, { cores: Number(cores), mode });
    if (!result.ok) {
      hud.toast('Upgrade ditolak', result.reason, 'bad');
      return;
    }
    sfx.click();
    drainOutbox();
    renderPanel();
    hud.toast('Upgrade feeder dimulai', `${node.id} → ${cores} core ${mode} · ${rupiah(result.cost)}`, 'warn');
    return;
  }
  if (action === 'dispatch') {
    const ticket = panels.view?.kind === 'ticket' ? panels.view.ticket : activeTicket(game);
    if (!ticket) return;
    const targetId = alarmNodeId(ticket);
    const result = dispatchTechnician(targetId);
    if (!result.ok) {
      panels.terminal.print(result.reason, 'bad');
      hud.toast('Gagal kirim teknisi', result.reason, 'bad');
    } else {
      panels.terminal.print(`dispatch ${targetId} — ETA ${Math.round(result.eta)} detik.`, 'ok');
      hud.toast('Teknisi berangkat', `Menuju ${targetId} · ${Math.round(result.eta)} detik. Ikut van lewat tombol di panel atau POV.`, 'warn');
      if (pov?.isActive()) pov.setRideOffer(rideOffer());
    }
    return;
  }
  if (action === 'join-van') {
    const ticket = panels.view?.kind === 'ticket' ? panels.view.ticket : activeTicket(game);
    joinVan(ticket?.id);
    return;
  }
  if (action === 'repair-noc') {
    startSiteRepair();
    return;
  }
  if (action.startsWith('soc:')) {
    mitigate(action.slice(4));
    return;
  }
  if (action === 'lab-open' || action === 'lab-submit') {
    const ticket = panels.view?.kind === 'ticket' ? panels.view.ticket : null;
    if (ticket?.type !== 'config') return;
    if (action === 'lab-open') openLab(ticket);
    else submitLab();
    return;
  }
  if (action === 'dc-open') {
    openDataCenter();
    return;
  }
  if (action === 'pop-enter') {
    if (!enterPop()) hud.toast('Belum bisa masuk POP', 'Selesaikan tutorial dulu, atau tutup jendela yang terbuka.', 'warn');
    return;
  }
  if (action === 'citizen') {
    const ticket = panels.view?.kind === 'ticket' ? panels.view.ticket : null;
    if (ticket?.type === 'rtnet') {
      sfx.click();
      citizens.openForTicket(ticket);
    }
    return;
  }
  if (action.startsWith('open-ticket:')) {
    selectTicket(action.split(':')[1]);
  }
}

function renderPanel() {
  if (!panels.view) return;
  // Node yang sudah dihapus (rencana dibatalkan) tidak dirender ulang.
  if (panels.view.kind === 'node' && !topology.nodes.has(panels.view.node.id)) {
    closePanel();
    return;
  }
  panels.render(panels.view, buildContext());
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

/** Bongkar tiang (langsung) atau ODC/ODP (lewat kartu konfirmasi). */
function requestDemolish(id) {
  if (!game || !id) return;
  if (tutorialActive(game)) {
    hud.toast('Belum bisa dibongkar', 'Selesaikan tutorial dulu.', 'bad');
    return;
  }
  const check = canDemolish(game, id);
  if (!check.ok) {
    hud.toast('Belum bisa dibongkar', check.reason, 'bad');
    sfx.fail();
    return;
  }
  if (check.kind === 'pole') {
    const result = demolishPole(game, id);
    if (result.ok) selectedPoleId = null;
    return;
  }
  pendingDemolishId = id;
  const loss = check.customers
    ? `<li><b>${check.customers} pelanggan putus</b> dan tidak bisa dipakai lagi sampai dipasang ulang.</li>
       <li>SLA turun ${check.sla.toFixed(1).replace('.0', '')} poin, reputasi turun ${check.reputation}.</li>`
    : '<li>Tidak ada pelanggan di sini, jadi tidak ada penalti.</li>';
  hud.showOverlay(`
    <p class="eyebrow">Bongkar ${check.kind === 'odc' ? 'ODC' : 'tiang ODP'}</p>
    <h1>Bongkar ${id}?</h1>
    <ul class="demolish-lines">
      <li>Dana kembali <b>${rupiah(check.refund)}</b> (40% dari biaya pasang). Kabel tidak dikembalikan.</li>
      ${loss}
      <li>Tiang kabel udara yang dipakainya tetap berdiri dan bisa dibongkar sendiri.</li>
    </ul>
    <div class="overlay-actions">
      <button class="btn btn-danger" data-action="demolish-confirm" type="button">Bongkar ${id}</button>
      <button class="btn btn-ghost" data-action="close" type="button">Batal</button>
    </div>
  `);
}

function confirmDemolish() {
  const id = pendingDemolishId;
  pendingDemolishId = null;
  if (!id || !game) return;
  const result = demolishNode(game, id);
  if (!result.ok) hud.toast('Belum bisa dibongkar', result.reason, 'bad');
}

function closePanel() {
  panels.hide();
  selectedNodeId = null;
  selectedPoleId = null;
  view?.setSelected(null);
  view?.clearRoutePreview();
  preview = null;
  updateHint();
}

function buildContext() {
  const ticket = activeTicket(game);
  let vanState = null;
  if (ticket?.type === 'noc' || ticket?.type === 'feeder') {
    if (van?.state === 'driving') {
      vanState = { text: `Menuju lokasi · ${countdown(van.eta)}`, tone: 'warn' };
    } else if (ticket.payload.dispatched) {
      vanState = { text: 'Tiba di lokasi', tone: 'ok' };
    } else {
      vanState = { text: 'Standby di data center', tone: '' };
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
    onSite: Boolean(ticket?.payload?.onSite),
    repairLeft: siteWork.repairLeft(ticket?.id, game.elapsed),
    povEnabled: Boolean(pov),
    povActive: Boolean(pov?.isActive()),
  };
}

function updateHint() {
  if (!game || game.status !== 'playing') return;
  if (TOOL_HINT[tool]) {
    const hint = TOOL_HINT[tool];
    hud.setHint(typeof hint === 'function' ? hint() : hint);
    return;
  }
  const ticket = activeTicket(game);
  if (!game.network.firstOdcReady) {
    const odc = topology.odcs[0];
    hud.setHint(
      !odc
        ? 'Langkah 1: tekan 2 (Shop), pilih ODC, lalu klik di dekat jalan dekat data center'
        : odc.status === 'plan'
          ? `Geser ${odc.id} dengan drag, lalu klik Pasang di panel`
          : odc.status === 'building'
            ? `${odc.id} sedang dibangun kru · ${Math.ceil(buildProgress(game, odc)?.remaining ?? 0)} dtk lagi`
            : `Tarik feeder: buka Shop (2) › Kabel feeder, lalu drag dari data center ke ${odc.id} (G ganti udara/galian), atau pakai tombol di panel ${odc.id}`,
    );
  } else if (!ticket) {
    hud.setHint('Klik tiket di antrean · 2 Shop · 3 Terminal · Esc batal · Space jeda');
  } else if (ticket.type === 'rtnet') {
    hud.setHint('Tutup rumah ber-tanda dengan tiang ODP (Shop › Tiang ODP), drag distribusi dari ODC ke tiang, lalu drop ke rumah dengan balon WiFi teal · B = blueprint');
  } else if (ticket.type === 'noc') {
    hud.setHint(`Terminal: alarms → ping ${ticket.payload.odpId} → dispatch ${ticket.payload.odpId}`);
  } else if (ticket.type === 'config') {
    hud.setHint('Konfigurasi: tekan Buka lab di panel, ketik perintah RouterOS, lalu lab submit · lab hint bila buntu');
  } else {
    hud.setHint('Pilih mitigasi lewat klik atau tombol 1–4 sebelum timer habis', { who: 'rina' });
  }
}

// ------------------------------------------------------------------ loop

function update(dt) {
  if (!game) return;
  // POV tidak boleh bertahan di balik kartu/modal atau saat shift berakhir.
  if (
    pov?.isActive() &&
    (game.status !== 'playing' || hud.isOverlayOpen() || tutorialUi.isModalOpen() || citizenDialog.isOpen() || dcUi.isOpen())
  ) {
    pov.exit({ instant: true });
  }
  if (!pov?.isActive()) rig.update(dt);
  if (van) van.speedMul = weatherModifiers(game.weather).vanSpeedMul;
  van?.update(dt * game.speed);
  for (let i = crewVans.length - 1; i >= 0; i -= 1) {
    const cv = crewVans[i];
    cv.update(dt * game.speed);
    if (cv.state === 'idle') {
      viewport.scene.remove(cv.group); // sudah tiba dan menghilang
      crewVans.splice(i, 1);
    }
  }
  // Overlay atau modal tutorial terbuka = simulasi berhenti (pemain sedang membaca).
  // Di dalam POP simulasi berhenti (pemain sedang berlatih), seperti saat dashboard terbuka.
  const frozen = hud.isOverlayOpen() || tutorialUi.isModalOpen() || citizenDialog.isOpen() || dcUi.isOpen() || Boolean(interior?.isActive());
  simulationFrozen = frozen;
  const alive = (frozen ? 1 : game.speed) * dt;
  traffic?.update(alive);
  rail?.update(alive);

  if (!frozen) {
    stepGame(game, dt);
    drainOutbox();
    updateSiteWork();
  }

  if (game.status === 'playing') {
    autosaveTimer += dt;
    if (autosaveTimer >= 10 || (saveDirty && autosaveTimer >= 1)) saveNow();
  }
  if (pov?.isActive()) {
    pov.setRideOffer(rideOffer());
    pov.setRideStatus(rideStatus());
  }
  const target = pov?.isActive() ? pov.focus : rig.cur.target;
  const listenerDist = pov?.isActive() ? 60 : rig.cur.dist;
  viewport.setClock(game.clock, alive === 0 ? 0 : alive, target, game.weather.kind);

  ambient.update(dt, {
    weather: game.weather.kind,
    hour: viewport.getSkyHour(),
    active: game.status === 'playing' && !game.paused && !frozen,
    works: game.works,
    builds: game.builds.map((id) => topology.nodes.get(id)).filter(Boolean),
    listener: { x: target.x, z: target.z, dist: listenerDist },
  });
}

function render(dt) {
  if (automatedBrowser) {
    if (automatedFrames >= 1) return;
    automatedFrames += 1;
    // Beri compositor satu kesempatan menampilkan frame ini, lalu hentikan loop:
    // di mesin tanpa GPU, simulasi 20 Hz + repaint terus-menerus membuat
    // tangkapan layar tidak pernah selesai.
    window.setTimeout(() => gameLoop?.stop(), 250);
  }
  // GPU software (SwiftShader dkk.) menggambar di main thread: beri napas
  // untuk compositor, maksimal ~2,5 fps, supaya halaman tetap responsif.
  if (viewport.isSoftwareGpu()) {
    const now = performance.now();
    // GPU software: render hanya kalau sudah lewat jeda, dan berhenti total
    // saat halaman tersembunyi (tab latar / headless sedang screenshot).
    if (document.hidden) return;
    if (now - lastSoftwareRender < 400) return;
    lastSoftwareRender = now;
  }
  if (!game) {
    viewport.render(null);
    return;
  }
  // Di dalam POP kota tidak digambar; interior memakai renderer yang sama.
  if (interior?.isActive()) {
    interior.updateFrame(dt);
    return;
  }
  if (hud?.isOverlayOpen()) {
    overlayTimer += dt;
    if (overlayTimer < (overlayFrameCost > 250 ? 1 : 0.25)) return;
    overlayTimer = 0;
  }
  const frameStart = performance.now();
  let povActive = Boolean(pov?.isActive());
  if (povActive) {
    pov.updateFrame(dt, { blocked: simulationFrozen || Boolean(panels.view) });
    pov.setNearby(pov.isRiding() ? null : nearestPovNode(pov.position.x, pov.position.z));
    povActive = Boolean(pov.isActive());
  }
  const viewDist = povActive ? 90 : rig.cur.dist;
  view.update(dt, viewport.camera, canvas.clientWidth, canvas.clientHeight, game.elapsed);
  // Balon dihitung ulang tiap 0,4 dtk (tenggat tiket berubah seiring waktu); digambar tiap frame.
  bubbleTimer += dt;
  if (bubbleTimer > 0.4) {
    bubbleTimer = 0;
    refreshBubbles();
    syncBlueprint(); // alat bisa berubah lewat tiket (terminal) tanpa melewati setTool
    blueprint?.tick();
  }
  bubbles.update(dt, viewport.camera, canvas.clientHeight, viewDist);
  city.setNight(viewport.getNight());
  streetLights?.setNight(viewport.getNight());
  if (cloudSea?.enabled) cloudSea.update(dt, viewport.scene.fog.color);
  viewport.render(povActive ? pov.focus : rig.cur.target, { dist: viewDist });

  hudTimer += dt;
  if (hudTimer > 0.08) {
    hudTimer = 0;
    hud.update(game, { weather: viewport.getWeather() });
    if (panels.view) panels.refresh(buildContext());
    if (tutorialActive(game)) updateTutorialGuide();
  }
  navTimer += dt;
  if (navTimer > 0.2) {
    navTimer = 0;
    updateNavigation();
  }
  overlayFrameCost = performance.now() - frameStart;
}

const PENDING_EVENTS = new Set(['node-building', 'node-built', 'node-removed', 'node-demolished', 'region', 'cable', 'pole', 'work', 'cable-edit']);

/** Rencana tiang untuk ODC/ODP yang belum dikabel tetap tampil, tidak hilang saat panel ditutup. */
function refreshPending() {
  if (!view || !game) return;
  const plans = [];
  for (const node of topology.nodes.values()) {
    if (node.kind === 'pop' || node.status !== 'built' || node.fed) continue;
    const plan = cablePlan(game, node.id);
    if (plan && !plan.blocked) plans.push(plan);
  }
  view.setPending(plans);
}

function drainOutbox() {
  let dirty = false;
  while (game.outbox.length) {
    const event = game.outbox.shift();
    if (PENDING_EVENTS.has(event.type)) dirty = true;
    if (event.type !== 'weather') saveDirty = true;
    handleEvent(event);
  }
  if (dirty) refreshPending();
}

function handleEvent(event) {
  switch (event.type) {
    case 'node-added': {
      view.addNode(event.node);
      clearTreesAt(event.node);
      break;
    }
    case 'node-removed': {
      view.removeNode(event.node);
      refreshCandidates();
      break;
    }
    case 'churn': {
      for (const house of event.houses) view.removeCable(house.id);
      hud.toast(
        `${event.houses.length} pelanggan berhenti`,
        `Gangguan ${event.odpId} dibiarkan terlalu lama. Reputasi turun, rumahnya jadi calon pelanggan lagi.`,
        'bad',
      );
      sfx.fail();
      refreshBubbles();
      refreshCandidates();
      speak({ kind: 'churn', event }, 'event');
      break;
    }
    case 'delegated': {
      const { ticket, member } = event;
      hud.toast(
        `${member.name} menangani ${ticket.targetId}`,
        ticket.type === 'noc' ? `Van berangkat, perbaikan ±${event.work} detik di lokasi.` : `Selesai ±${event.work} detik lagi.`,
        'ok',
      );
      if (ticket.type === 'noc') startCrewVan(ticket);
      else if (ticket.type === 'soc') view.pulseAt(topology.pop.x, topology.pop.z, 0x5fd393);
      break;
    }
    case 'delegation-failed': {
      const why = event.why === 'soc' ? 'Playbook yang dipilih kru salah. Kas dan SLA terpotong.' : 'Konfigurasi belum beres. Coba lagi atau kerjakan sendiri.';
      hud.toast(`${event.member?.name ?? 'Kru'} gagal`, why, 'bad');
      sfx.fail();
      renderPanel();
      break;
    }
    case 'payday': {
      if (event.total > 0) {
        hud.toast(`Gajian hari ${event.day}`, `${rupiah(event.total)} dibayar ke ${event.lines.length} pegawai. Laporannya ada di tab Keuangan.`, 'warn');
        sfx.success();
        speak({ kind: 'payday', event }, 'event');
      }
      break;
    }
    case 'region': {
      const { removed } = event;
      for (const node of removed.nodes) {
        view.removeNode(node);
        view.removeBackbone(node.id);
      }
      for (const house of removed.houses) view.removeCable(house.id);
      view.setPoles(topology.poles);
      if (event.reset) {
        placePopView();
        closePanel();
        refreshCandidates();
        refreshBubbles();
      }
      rig.flyTo(topology.pop.x, topology.pop.z, 320);
      selectNode('POP', false);
      const region = REGIONS[event.id];
      hud.toast(
        `Data center di ${region.name}`,
        event.bonus
          ? `Bonus ${rupiah(event.bonus)}. Jaringan tutorial dibongkar, bangun dari awal.`
          : topology.odcs.length
            ? 'Jaringan tutorial tetap dipakai.'
            : 'Mulai dari data center: bangun ODC dan tarik feeder.',
        'ok',
      );
      sfx.success();
      updateHint();
      speak({ kind: 'region', id: event.id }, 'event');
      break;
    }
    case 'node-demolished': {
      const { node, lostHouses } = event;
      view.removeNode(node);
      view.removeBackbone(node.id);
      for (const house of lostHouses) view.removeCable(house.id);
      view.setPoles(topology.poles);
      closePanel();
      refreshCandidates();
      refreshBubbles();
      sfx.fail();
      hud.toast(
        `${node.id} dibongkar`,
        `Dana kembali ${rupiah(event.refund)}${lostHouses.length ? ` · ${lostHouses.length} pelanggan putus` : ''}`,
        lostHouses.length ? 'bad' : 'ok',
      );
      break;
    }
    case 'pole-demolished': {
      view.setPoles(topology.poles);
      hud.toast(`${event.pole.id} dibongkar`, `Dana kembali ${rupiah(event.refund)}`, 'ok');
      break;
    }
    case 'node-building': {
      const { node } = event;
      view.refreshNode(node);
      view.startBuild?.(node);
      if (selectedNodeId === node.id) view.setSelected(node.id);
      if (node.kind === 'odc') sfx.buildOdc();
      else sfx.buildOdp();
      hud.toast(
        `${node.id} dibangun`,
        `${rupiah(event.cost)} · ${node.kind === 'odc' ? 'kabinet dicor dan dipasang' : 'tiang ditegakkan'} · ${event.seconds} dtk`,
        '',
      );
      renderPanel();
      updateHint();
      break;
    }
    case 'node-built': {
      const { node } = event;
      view.refreshNode(node);
      view.finishBuild?.(node);
      if (selectedNodeId === node.id) view.setSelected(node.id);
      sfx.installNode(node.kind);
      hud.toast(
        `${node.id} berdiri`,
        node.kind === 'odc'
          ? `Sekarang tarik feeder ${'96'} core dari data center`
          : 'Tarik kabel distribusi dari ODC terdekat',
        'ok',
      );
      renderPanel();
      if (panels.view?.node?.id === node.id) showCablePreview(node);
      refreshCandidates();
      updateHint();
      break;
    }
    case 'work': {
      view.startWork(event.work);
      sfx.workStart(event.work.mode);
      break;
    }
    case 'pole': {
      sfx.pole();
      view.growPole(event.pole);
      view.setPoles(topology.poles);
      clearTreesAt(event.pole);
      break;
    }
    case 'cable': {
      view.addBackbone(event.work);
      view.setPoles(topology.poles);
      for (const pole of event.poles) clearTreesAt(pole);
      sfx.success();
      hud.toast(
        event.work.kind === 'feeder' ? 'Feeder aktif' : 'Distribusi aktif',
        `${event.work.from} → ${event.work.targetId} · ${event.work.meters} m${event.poles.length ? ` · ${event.poles.length} tiang baru` : ''}`,
        'ok',
      );
      renderPanel();
      refreshCandidates();
      updateHint();
      break;
    }
    case 'cable-upgrade': {
      const { work, node } = event;
      // Kabel lama di rute yang sama diganti: hapus pita, bangun yang baru.
      if (node) {
        view.removeBackbone(node.id);
        view.addBackbone({ ...work, kind: 'feeder' });
        view.setPoles(topology.poles);
      }
      sfx.success();
      hud.toast(
        'Upgrade feeder selesai',
        `${work.targetId} · ${work.cores} core · ${work.mode === 'galian' ? 'galian tanah' : 'kabel udara'}`,
        'ok',
      );
      renderPanel();
      updateHint();
      break;
    }
    case 'first-odc': {
      hud.toast('ODC pertama aktif', 'Warga sekitar mulai minta pasang internet. Cek antrean tiket.', 'warn');
      break;
    }
    case 'tutorial-step': {
      advisor.hide(); // kartu langkah yang memandu selama tutorial
      onTutorialStep(event);
      break;
    }
    case 'tutorial-end': {
      onTutorialEnd(event);
      break;
    }
    case 'practice-consequence': {
      sfx.fail();
      if (event.kind === 'far') shownOdpDistance = true;
      tutorialUi.openModal(consequenceModal(event), [{ label: 'Coba lagi', primary: true }]);
      if (event.kind === 'noc-late') {
        // Alarm dibuka lagi: van yang belum sampai dianggap batal.
        refreshBubbles();
      }
      break;
    }
    case 'ticket': {
      const { ticket } = event;
      if (ticket.type === 'noc' || ticket.type === 'feeder') {
        view.setAlarm(alarmNodeId(ticket), true);
        if (ticket.type === 'feeder') for (const odpId of ticket.payload.odpIds ?? []) view.setAlarm(odpId, true);
        refreshBubbles();
        sfx.alarm();
      }
      const tone = ticket.type === 'soc' ? 'bad' : ticket.type === 'noc' || ticket.type === 'feeder' ? 'warn' : '';
      if (ticket.type === 'noc' || ticket.type === 'feeder' || ticket.type === 'soc') speak({ kind: 'ticket', ticket }, 'event');
      if (ticket.type === 'rtnet' && !ticket.practice) {
        const person = contactFor(ticket);
        hud.toast(`Tiket baru · ${ticket.id}`, `${person.display} (${person.role}) minta pasang. Buka tiketnya untuk bicara.`, tone);
      } else {
        hud.toast(`Tiket baru · ${ticket.id}`, ticket.title, tone);
      }
      break;
    }
    case 'install': {
      view.addCable(event.odp, event.house); // kabel tumbuh, pulse saat sampai di rumah
      sfx.install();
      hud.toast(
        `${event.house.id} tersambung`,
        `${Math.round(event.meters)} m · ${event.budget.ont.toFixed(1)} dBm · material ${rupiah(event.cost)}`,
        'ok',
      );
      refreshCandidates();
      break;
    }
    case 'resolved': {
      sfx.success();
      hud.toast(
        'Tiket selesai',
        `${event.ticket.title} · ${event.reward > 0 ? `+${rupiah(event.reward)}` : 'tanpa bonus'}`,
        'ok',
      );
      if (event.ticket.type === 'noc' || event.ticket.type === 'feeder') clearAlarm(event.ticket);
      if (event.ticket.type === 'noc' || event.ticket.type === 'feeder') clearSiteWork(event.ticket.id);
      if (event.ticket.type === 'rtnet' && !event.ticket.practice) {
        const said = citizens.thanks(event.ticket);
        hud.toast(said.title, said.body, event.ticket.payload.promise?.met === false ? 'warn' : 'ok');
      }
      // Panel konfigurasi tetap terbuka supaya hasil di terminal masih terbaca.
      if (event.ticket.type !== 'config' && panels.view?.kind === 'ticket' && panels.view.ticket.id === event.ticket.id) closePanel();
      refreshCandidates();
      updateHint();
      break;
    }
    case 'config': {
      if (!event.passed) {
        hud.toast('Konfigurasi belum lengkap', `${Math.round(event.fraction * 100)}% pemeriksaan lulus. Perbaiki lalu kumpulkan lagi.`, 'warn');
      }
      break;
    }
    case 'expired': {
      sfx.fail();
      hud.toast('Tiket gagal', event.reason ?? 'Melewati tenggat', 'bad');
      speak({ kind: 'expired', ticket: event.ticket }, 'event');
      if (event.ticket.type === 'noc' || event.ticket.type === 'feeder') clearAlarm(event.ticket);
      if (event.ticket.type === 'noc' || event.ticket.type === 'feeder') clearSiteWork(event.ticket.id);
      if (panels.view?.kind === 'ticket' && panels.view.ticket.id === event.ticket.id) closePanel();
      refreshCandidates();
      break;
    }
    case 'soc': {
      if (event.correct) {
        hud.toast('Serangan ditahan', 'Mitigasi tepat. SLA naik.', 'ok');
      } else if (event.practice) {
        // Latihan: penjelasan akibat datang lewat modal practice-consequence.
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
        `Tagihan masuk ${rupiahShort(event.passive)} · opex ${rupiahShort(event.opex)}`,
        event.passive - event.opex < 0 ? 'warn' : 'ok',
      );
      if (game.mode === 'free') {
        // Rekor dicatat tiap tutup buku supaya tidak hilang bila pemain berhenti di tengah jalan.
        const { broke } = recordFreeRun(freeData.records, { day: game.day, subscribers: game.subscribers, money: game.money });
        if (broke.length && persist) writeFree(freeData);
        if (freeTier(game.day) > freeTier(event.day)) {
          hud.toast(`Kesulitan naik · tingkat ${freeTier(game.day) + 1}`, 'Tiket lebih sering, tenggat lebih ketat, cuaca lebih galak.', 'warn');
        }
      }
      // Ada yang telat bayar: warga datang minta keringanan. Selain itu Bu Rina merangkum harinya.
      if (event.bill && game.billing?.pending && game.status === 'playing') citizens.openArrears(event.bill);
      else speak({ kind: 'day', event }, 'event');
      break;
    }
    case 'weather': {
      announceWeather(event.kind);
      break;
    }
    case 'level-start': {
      // Tiket lama dibuang di state; bersihkan alarm, area, dan panel di tampilan.
      for (const odp of topology.odps) view.setAlarm(odp.id, false);
      closePanel();
      view.setArea(null);
      refreshBubbles();
      const rules = levelRules(event.level);
      hud.toast(
        `Level ${event.level} · ${event.name}`,
        `Target ${rules.targetSubs} pelanggan dalam ${rules.days} hari.${event.level === 1 ? ' Bangun ODC pertama dan tarik feeder dari data center.' : ''}`,
        'warn',
      );
      saveNow(true);
      break;
    }
    case 'free-start': {
      // Tiket lama dibuang di state; bersihkan alarm, area, dan panel di tampilan.
      for (const odp of topology.odps) view.setAlarm(odp.id, false);
      closePanel();
      view.setArea(null);
      refreshBubbles();
      hud.toast(
        'Mode bebas dimulai',
        'Tanpa batas hari. Tiket makin sering dan tenggat makin ketat tiap dua hari. Pecahkan rekormu.',
        'warn',
      );
      saveNow(true);
      break;
    }
    case 'challenge-start': {
      for (const odp of topology.odps) view.setAlarm(odp.id, false);
      closePanel();
      view.setArea(null);
      refreshBubbles();
      hud.toast(`Tantangan · ${event.challenge.title}`, 'Satu hari game. Jaringan mode bebasmu tidak terpengaruh.', 'warn');
      speak({ kind: 'challenge', challenge: dailyChallenge(event.challenge.seed, event.challenge.id) });
      break;
    }
    case 'challenge-end': {
      let improved = false;
      if (event.seed != null) {
        const recorded = recordDaily(dailyData, event.seed, event.stars, event.id);
        dailyData = recorded.daily;
        improved = recorded.improved;
        if (persist) writeDaily(dailyData);
      }
      event.passed ? sfx.success() : sfx.fail();
      closeModals();
      advisor.hide();
      const who = dailyChallenge(event.seed ?? todaySeed, event.id).who;
      hud.challengeEndCard(event, {
        improved,
        best: dailyData.results[event.seed]?.stars ?? null,
        calendar: calendarDays(dailyData.results, todaySeed),
        extra: advisor.isEnabled() ? advisorHtml(advisorLine({ kind: 'challenge-result', outcome: event, who }, game)) : '',
      });
      rig.enabled = false;
      break;
    }
    case 'free-end': {
      const run = { day: event.day, subscribers: event.subscribers, money: event.money, reason: event.reason };
      const { broke } = recordFreeRun(freeData.records, run);
      if (persist) {
        writeFree(freeData);
        // Simpanan aktif diganti simpanan awal mode bebas: refresh tidak "melanjutkan" proses yang sudah tumbang.
        if (freeData.snapshot) writeSave({ ...freeData.snapshot, levelSnapshot: null, savedAt: Date.now() });
      }
      sfx.fail();
      closeModals();
      advisor.hide();
      hud.freeEndCard(run, freeData.records, broke, {
        extra: advisor.isEnabled() ? advisorHtml(advisorLine({ kind: 'free-end', day: event.day, broke, reason: event.reason }, game)) : '',
      });
      rig.enabled = false;
      break;
    }
    case 'level-end': {
      if (event.status === 'won') {
        recordLevelResult(progress, event.level, event.stars);
        if (persist) writeProgress(progress);
        sfx.success();
      } else {
        sfx.fail();
      }
      closeModals();
      advisor.hide();
      hud.levelCard(event, progress, {
        extra: advisor.isEnabled() ? advisorHtml(advisorLine({ kind: 'level', outcome: event }, game)) : '',
      });
      rig.enabled = false;
      break;
    }
    case 'end': {
      // Sesi selesai: tidak ada yang bisa dilanjutkan.
      clearSave();
      persist = false;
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
  if (tutorialUi.isModalOpen()) return; // modal tutorial menangani Esc/Enter sendiri
  if (citizenDialog.isOpen()) return; // dialog warga: 1–4 dan Esc ditangani di dalamnya
  if (dcUi.isOpen()) return; // dashboard data center menangani Esc dan tabnya sendiri

  // Di dalam POP: V/Esc keluar (Esc menutup modal papan/hasil/terminal dulu). Sisa pintasan
  // peta tidak berlaku; WASD/E/F ditangani input interior sendiri.
  if (interior?.isActive()) {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!interior.closeModal()) interior.leave('esc');
    } else if ((event.key === 'v' || event.key === 'V') && !interior.isModalOpen()) {
      event.preventDefault();
      interior.leave('v');
    }
    return;
  }

  if (pov?.isActive()) {
    if (event.key === 'v' || event.key === 'V') {
      event.preventDefault();
      togglePov();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      if (panels.view) closePanel();
      else togglePov();
      return;
    }
    if (event.code === 'Space') {
      event.preventDefault();
      togglePause();
      return;
    }
    if ((event.key === 'x' || event.key === 'X') && !event.repeat) {
      if (skipRide()) event.preventDefault();
      return;
    }
    // Sisa pintasan peta (R/B/C/G/M/1–3) tidak berlaku saat berjalan di POV.
    return;
  }
  if ((event.key === 'v' || event.key === 'V') && !povOff) {
    event.preventDefault();
    togglePov();
    return;
  }

  const ticket = activeTicket(game);
  const socOpen = panels.view?.kind === 'ticket' && panels.view.ticket.type === 'soc';

  if (event.code === 'Space') {
    event.preventDefault();
    togglePause();
    return;
  }
  if (event.key === 'Escape') {
    if (tool !== 'inspect') setTool('inspect');
    else if (panels.view) closePanel();
    // Kartu awal dan kartu hasil tidak boleh hilang lewat Esc: tombolnya satu-satunya jalan lanjut.
    else if (hud.isOverlayOpen() && game.status === 'playing' && !regionPending) hud.hideOverlay();
    return;
  }
  if (event.key === 'Delete') {
    const node = selectedNodeId ? topology.nodes.get(selectedNodeId) : null;
    if (node?.status === 'plan') {
      cancelPlan(game, node.id);
      closePanel();
    } else if (node) requestDemolish(node.id);
    else if (selectedPoleId) requestDemolish(selectedPoleId);
    return;
  }
  if (event.key === 'r' || event.key === 'R') {
    rig.reset();
    return;
  }
  if (event.key === 'b' || event.key === 'B') {
    toggleBlueprintLock();
    return;
  }
  if (event.key === 'c' || event.key === 'C') {
    setStyle(viewport.getQuality() === 'low' ? 'realism' : 'low');
    return;
  }
  if (socOpen && /^[1-4]$/.test(event.key)) {
    const option = SOC_OPTIONS[Number(event.key) - 1];
    if (option) mitigate(option.key);
    return;
  }
  if (event.key === 'g' || event.key === 'G') {
    cableMode = cableMode === 'udara' ? 'galian' : 'udara';
    hud.toast('Mode kabel', cableMode === 'udara' ? 'Kabel udara: murah, pakai tiang tiap ±40 m.' : 'Galian: lebih mahal & lambat, tanpa tiang, tahan cuaca.', '');
    updateHint();
    return;
  }
  if (event.key === 'm' || event.key === 'M') {
    const next = SOUND_MODES[(SOUND_MODES.indexOf(getSoundMode()) + 1) % SOUND_MODES.length];
    changeSound(next);
    return;
  }
  if (panels.view?.kind === 'shop' && /^[1-9]$/.test(event.key)) {
    const tabs = shopCatalog(game);
    const tab = tabs.find((t) => t.id === shopTab) ?? tabs[0];
    const item = tab?.items[Number(event.key) - 1];
    if (item) pickShopItem(item.id);
    return;
  }
  if (/^[1-3]$/.test(event.key)) {
    setTool(['inspect', 'shop', 'terminal'][Number(event.key) - 1]);
    return;
  }
  if (event.key === 't' || event.key === 'T') {
    if (ticket?.type === 'noc' || ticket?.type === 'config') selectTicket(ticket.id);
    else openTerminal();
  }
});

window.addEventListener('resize', () => {
  viewport.resize();
});
