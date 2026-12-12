import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { clamp } from '../util/format.js';
import { samplePalette, sunDirection } from './palette.js';
import { QUALITY_SETTINGS, nextQuality, isSoftwareGpu } from './quality.js';
import { orthoHalfHeight, effectiveHour, clampToCircle } from './view-math.js';
import { createPost } from './post.js';
import { WEATHER_NAME, wetness } from '../state/weather.js';

const UP = new THREE.Vector3(0, 1, 0);
const MIN_DIST = 55;
const MAX_DIST = 1500;
export const FOV = 42;
/** Kamera ortho ditaruh jauh supaya gedung tinggi di dekat fokus tidak terpotong near plane. */
const ORTHO_BACKOFF = 1800;
const TAU = Math.PI * 2;

/** Kontrol kamera ala city-builder: drag kiri geser, drag kanan putar, scroll zoom. */
export class CameraRig {
  constructor(camera, canvas, { onPick, onHover, onDragStart, onDrag, onDragEnd, boundsRadius = null } = {}) {
    this.camera = camera;
    this.canvas = canvas;
    // Batas pan berbentuk lingkaran (meter). null = kotak lama ±2.400.
    this.boundsRadius = boundsRadius;
    this.onPick = onPick;
    this.onHover = onHover;
    // Drag objek (rencana ODC/tiang): onDragStart mengembalikan true untuk mengambil alih.
    this.onDragStart = onDragStart;
    this.onDrag = onDrag;
    this.onDragEnd = onDragEnd;

    this.goal = { target: new THREE.Vector3(0, 0, 0), dist: 900, az: -2.35, el: 0.9 };
    this.cur = {
      target: this.goal.target.clone().setZ(120),
      dist: 1400,
      az: this.goal.az - 0.32,
      el: 0.45,
    };

    this.keys = new Set();
    this.pointers = new Map();
    this.dragMode = null;
    this.moved = 0;
    this.downAt = 0;
    this.pinchStart = 0;
    this.pinchDist = 0;
    this.enabled = true;

    this._bind();
    this.update(0.016);
  }

  /** Ganti kamera yang dikendalikan (perspektif ↔ ortho) tanpa memindah sudut pandang. */
  setCamera(camera) {
    this.camera = camera;
    this.update(0);
  }

  _bind() {
    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());

    c.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      c.setPointerCapture?.(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) {
        this.dragMode = e.button === 0 ? 'pan' : 'orbit';
        if (e.button === 0 && this.onDragStart?.(e.clientX, e.clientY)) this.dragMode = 'node';
        this.moved = 0;
        this.downAt = performance.now();
        this.downPoint = { x: e.clientX, y: e.clientY };
      } else if (this.pointers.size === 2) {
        this.dragMode = 'pinch';
        this.pinchStart = this._pointerSpread();
        this.pinchDist = this.goal.dist;
        this.moved = 99;
      }
      c.classList.add('is-panning');
    });

    c.addEventListener('pointermove', (e) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) {
        this.onHover?.(e.clientX, e.clientY);
        return;
      }
      if (!this.enabled) return;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.moved += Math.abs(dx) + Math.abs(dy);

      if (this.dragMode === 'node') {
        if (this.moved >= 4) this.onDrag?.(e.clientX, e.clientY);
        return;
      }

      if (this.dragMode === 'pinch' && this.pointers.size === 2) {
        const spread = this._pointerSpread();
        if (this.pinchStart > 0) {
          this.goal.dist = clamp(this.pinchDist * (this.pinchStart / spread), MIN_DIST, MAX_DIST);
        }
        this.orbit(dx * 0.35, dy * 0.35);
        return;
      }

      if (this.dragMode === 'orbit') {
        this.orbit(dx, dy);
      } else if (this.dragMode === 'pan') {
        this.panPixels(dx, dy);
      }
    });

    const release = (e) => {
      const wasTap =
        this.pointers.size === 1 &&
        this.moved < 7 &&
        performance.now() - this.downAt < 600 &&
        e.button === 0;
      if (this.dragMode === 'node' && this.pointers.size === 1) this.onDragEnd?.(e.clientX, e.clientY, wasTap);
      this.pointers.delete(e.pointerId);
      if (this.pointers.size === 0) {
        this.dragMode = null;
        c.classList.remove('is-panning');
      }
      if (wasTap) this.onPick?.(e.clientX, e.clientY);
    };

    c.addEventListener('pointerup', release);
    c.addEventListener('pointercancel', (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size === 0) {
        this.dragMode = null;
        c.classList.remove('is-panning');
      }
    });

    c.addEventListener(
      'wheel',
      (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        this.zoom(Math.exp(e.deltaY * 0.0012), clamp(e.clientY / window.innerHeight, 0, 1));
      },
      { passive: false },
    );

    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      if (this._typing()) return;
      const key = e.key.toLowerCase();
      if ('wasdqe'.includes(key) || key.startsWith('arrow')) {
        this.keys.add(key);
        if (key.startsWith('arrow')) e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());
  }

  _typing() {
    const el = document.activeElement;
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  }

  _pointerSpread() {
    const list = [...this.pointers.values()];
    if (list.length < 2) return 0;
    return Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y) || 1;
  }

  orbit(dx, dy) {
    this.goal.az -= dx * 0.005;
    this.goal.el = clamp(this.goal.el + dy * 0.004, 0.34, 1.42);
  }

  /** Arah hadap kamera dalam radian searah jarum jam dari utara. */
  get heading() {
    return -this.cur.az;
  }

  panPixels(dx, dy) {
    const h = this.canvas.clientHeight || 800;
    const scale = (orthoHalfHeight(this.cur.dist, FOV) * 2) / h;
    const forward = this._forward();
    const right = new THREE.Vector3().crossVectors(forward, UP).normalize();
    this.goal.target.addScaledVector(right, -dx * scale);
    this.goal.target.addScaledVector(forward, dy * scale);
    this._clampTarget();
  }

  _forward() {
    // Dari sudut azimuth, bukan posisi kamera: kamera ortho berada jauh di belakang.
    const f = new THREE.Vector3(-Math.sin(this.cur.az), 0, -Math.cos(this.cur.az));
    return f.normalize();
  }

  zoom(factor, verticalBias = 0.5) {
    const before = this.goal.dist;
    this.goal.dist = clamp(this.goal.dist * factor, MIN_DIST, MAX_DIST);
    // Zoom menuju kursor, bukan selalu ke titik tengah layar.
    const shift = (before - this.goal.dist) * (0.65 - verticalBias) * 0.9;
    this.goal.target.addScaledVector(this._forward(), shift);
    this._clampTarget();
  }

  /** Batas pan: lingkaran radius tampil (fog) atau kotak lama bila null. */
  setBoundsRadius(r) {
    this.boundsRadius = Number.isFinite(r) && r > 0 ? r : null;
    this._clampTarget();
  }

  _clampTarget() {
    const t = this.goal.target;
    const r = this.boundsRadius;
    if (r) {
      const [x, z] = clampToCircle(t.x, t.z, r);
      t.x = x;
      t.z = z;
    } else {
      t.x = clamp(t.x, -2400, 2400);
      t.z = clamp(t.z, -2400, 2400);
    }
    t.y = 0;
  }

  reset() {
    this.goal.target.set(0, 0, 0);
    this.goal.dist = 900;
    this.goal.az = -2.35;
    this.goal.el = 0.9;
  }

  /** Putar balik ke arah utara lewat jalur terpendek. */
  faceNorth() {
    this.goal.az = Math.round(this.cur.az / TAU) * TAU;
  }

  intro() {
    this.cur.target.set(this.goal.target.x + 120, 0, this.goal.target.z + 220);
    this.cur.dist = 1500;
    this.cur.el = 0.4;
    this.cur.az = this.goal.az - 0.5;
  }

  flyTo(x, z, dist = 220) {
    this.goal.target.set(x, 0, z);
    if (dist != null) this.goal.dist = clamp(dist, MIN_DIST, MAX_DIST);
    this._clampTarget();
  }

  update(dt) {
    const keys = this.keys;
    if (keys.size) {
      const step = this.cur.dist * 0.72 * dt;
      const forward = this._forward();
      const right = new THREE.Vector3().crossVectors(forward, UP).normalize();
      const move = new THREE.Vector3();
      if (keys.has('w') || keys.has('arrowup')) move.add(forward);
      if (keys.has('s') || keys.has('arrowdown')) move.sub(forward);
      if (keys.has('d') || keys.has('arrowright')) move.add(right);
      if (keys.has('a') || keys.has('arrowleft')) move.sub(right);
      if (move.lengthSq() > 0) {
        move.normalize().multiplyScalar(step);
        this.goal.target.add(move);
        this._clampTarget();
      }
      if (keys.has('q')) this.goal.az += 1.1 * dt;
      if (keys.has('e')) this.goal.az -= 1.1 * dt;
    }

    const k = 1 - Math.exp(-dt * 7.5);
    this.cur.target.lerp(this.goal.target, k);
    this.cur.dist += (this.goal.dist - this.cur.dist) * k;
    this.cur.az += (this.goal.az - this.cur.az) * k;
    this.cur.el += (this.goal.el - this.cur.el) * k;

    const cam = this.camera;
    const ortho = Boolean(cam.isOrthographicCamera);
    const reach = ortho ? Math.max(this.cur.dist, ORTHO_BACKOFF) : this.cur.dist;
    const ce = Math.cos(this.cur.el);
    cam.position.set(
      this.cur.target.x + Math.sin(this.cur.az) * ce * reach,
      this.cur.target.y + Math.sin(this.cur.el) * reach,
      this.cur.target.z + Math.cos(this.cur.az) * ce * reach,
    );
    cam.lookAt(this.cur.target);
    if (ortho) {
      const half = orthoHalfHeight(this.cur.dist, FOV);
      const aspect = (this.canvas.clientWidth || 1) / Math.max(1, this.canvas.clientHeight || 1);
      cam.top = half;
      cam.bottom = -half;
      cam.right = half * aspect;
      cam.left = -half * aspect;
      cam.updateProjectionMatrix();
    }
  }
}

/** Rumput prosedural: dua tona hijau, bercak tanah, dan helai halus. */
function makeGroundTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#6e9446';
  ctx.fillRect(0, 0, size, size);
  let seed = 7;
  const rng = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const blot = (count, rMin, rMax, colors, alpha) => {
    for (let i = 0; i < count; i += 1) {
      ctx.fillStyle = colors[Math.floor(rng() * colors.length)];
      ctx.globalAlpha = alpha * (0.5 + rng() * 0.5);
      const r = rMin + rng() * (rMax - rMin);
      const x = rng() * size;
      const y = rng() * size;
      // Gambar juga salinan di tepi supaya tekstur bisa diulang tanpa sambungan.
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          ctx.beginPath();
          ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  };
  blot(70, 30, 90, ['#7da24f', '#5f8a3c', '#749a48'], 0.35);
  blot(40, 8, 26, ['#8c8a5c', '#7d7a50'], 0.22);
  blot(3800, 0.6, 2.2, ['#89b25a', '#5a8236', '#97b864', '#4f7530'], 0.4);
  ctx.globalAlpha = 1;
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(120, 120);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Sky addon dengan dua uniform tambahan: gain (kecerahan) dan grey (mendung). */
function makeSky() {
  const sky = new Sky();
  const mat = sky.material;
  mat.uniforms.skyGain = { value: 0.55 };
  mat.uniforms.skyGrey = { value: 0 };
  mat.fragmentShader = mat.fragmentShader
    .replace('uniform float time;', 'uniform float time;\nuniform float skyGain;\nuniform float skyGrey;')
    .replace(
      'gl_FragColor = vec4( texColor, 1.0 );',
      'texColor = mix( texColor, vec3( dot( texColor, vec3( 0.3, 0.55, 0.15 ) ) ) * vec3( 0.92, 0.96, 1.0 ), skyGrey );\n\t\t\tgl_FragColor = vec4( texColor * skyGain, 1.0 );',
    );
  mat.uniforms.turbidity.value = 4.5;
  mat.uniforms.rayleigh.value = 1.6;
  mat.uniforms.mieCoefficient.value = 0.004;
  mat.uniforms.mieDirectionalG.value = 0.82;
  mat.uniforms.cloudCoverage.value = 0.3;
  mat.uniforms.cloudDensity.value = 0.45;
  mat.uniforms.cloudScale.value = 0.00025;
  mat.uniforms.cloudElevation.value = 0.55;
  return sky;
}

export function createViewport(canvas, { quality: forcedQuality = null } = {}) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  // Bidang potong per material: badan ODC/ODP yang sedang dibangun "naik" dari tanah.
  renderer.localClippingEnabled = true;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Bayangan hanya digambar ulang saat kamera bergeser jauh atau tiap 8 frame:
  // peta bayangan untuk 6.000 gedung + belasan ribu pohon terlalu mahal per frame.
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xc9dbe6, 0.00022);
  scene.background = new THREE.Color(0xc9dbe6);

  const perspCamera = new THREE.PerspectiveCamera(FOV, 1, 1, 7000);
  const orthoCamera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 7000);
  let camera = perspCamera;
  let cameraMode = 'persp';

  const hemi = new THREE.HemisphereLight(0xd2e6f6, 0x56603e, 1.0);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff6e8, 3.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 2200;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.9;
  sun.shadow.radius = 3;
  scene.add(sun);
  scene.add(sun.target);
  let shadowExtent = 620;
  const setShadowExtent = (extent) => {
    shadowExtent = extent;
    const cam = sun.shadow.camera;
    cam.left = -extent;
    cam.right = extent;
    cam.top = extent;
    cam.bottom = -extent;
    cam.updateProjectionMatrix();
  };
  setShadowExtent(620);

  const groundMaterial = new THREE.MeshStandardMaterial({ map: makeGroundTexture(), roughness: 1, metalness: 0 });
  // Variasi makro (ratusan meter) supaya pengulangan tekstur rumput tidak kelihatan.
  groundMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGroundXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec2 vGroundXZ;
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), u.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), u.x), u.y);
}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{
  float macro = gNoise(vGroundXZ / 240.0) * 0.6 + gNoise(vGroundXZ / 70.0) * 0.4;
  diffuseColor.rgb *= mix(0.82, 1.12, macro);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 1.0, 0.82), smoothstep(0.62, 0.9, gNoise(vGroundXZ / 160.0 + 17.0)));
}`,
      );
  };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.4;
  ground.receiveShadow = true;
  scene.add(ground);

  // ---- Langit, environment, bulan, bintang, hujan dan kilat ----
  const sky = makeSky();
  sky.scale.setScalar(6000);
  scene.add(sky);

  // Langit kedua (tanpa cakram matahari) khusus untuk peta pantulan PMREM.
  const envScene = new THREE.Scene();
  const envSky = makeSky();
  envSky.scale.setScalar(60);
  envSky.material.uniforms.showSunDisc.value = 0;
  envScene.add(envSky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envTarget = null;
  let envBakedHour = -99;
  let envBakedWeather = '';
  let envBakeAt = 0;

  const env = { hour: 8, weather: 'cerah', preview: null, gameMinutes: 8 * 60 };
  let rngSeed = 424242;
  const rand = () => {
    rngSeed = (Math.imul(rngSeed, 1664525) + 1013904223) >>> 0;
    return rngSeed / 4294967296;
  };

  const RAIN_COUNT = 2400;
  const rainPositions = new Float32Array(RAIN_COUNT * 6);
  for (let i = 0; i < RAIN_COUNT; i += 1) {
    const x = (rand() - 0.5) * 1100;
    const y = rand() * 320;
    const z = (rand() - 0.5) * 1100;
    rainPositions.set([x, y, z, x + 0.6, y - 5, z + 0.3], i * 6);
  }
  const rainGeometry = new THREE.BufferGeometry();
  rainGeometry.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  // Garis pendek miring lebih terbaca sebagai hujan dibanding titik.
  const rain = new THREE.LineSegments(
    rainGeometry,
    new THREE.LineBasicMaterial({ color: 0xc9dbe6, transparent: true, opacity: 0.45, depthWrite: false }),
  );
  rain.visible = false;
  rain.frustumCulled = false;
  scene.add(rain);

  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(36, 20, 14),
    new THREE.MeshBasicMaterial({ color: 0xf4f6ff, fog: false, transparent: true, opacity: 0 }),
  );
  moon.position.set(-900, 1250, -1300);
  scene.add(moon);
  const starPositions = new Float32Array(600 * 3);
  for (let i = 0; i < 600; i += 1) {
    const theta = rand() * Math.PI * 2;
    const phi = rand() * Math.PI * 0.42;
    const r = 2800;
    starPositions[i * 3] = Math.cos(theta) * Math.cos(phi) * r;
    starPositions[i * 3 + 1] = 380 + Math.sin(phi) * r;
    starPositions[i * 3 + 2] = Math.sin(theta) * Math.cos(phi) * r;
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const stars = new THREE.Points(
    starGeometry,
    new THREE.PointsMaterial({ color: 0xdfe9ff, size: 2.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }),
  );
  stars.frustumCulled = false;
  scene.add(stars);

  const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const lightning = { timer: 6, flash: 0 };

  const sunOffset = new THREE.Vector3(-360, 620, -300);
  const sunDir = new THREE.Vector3();
  let current = samplePalette(8);
  let night = 0;
  // Mode blueprint: langit, kabut, dan pencahayaan jadi datar dan terang (lihat blueprint.js).
  let blueprint = false;
  const BLUEPRINT_BG = new THREE.Color(0xe9eff6);
  let baseHemi = 1;
  let baseFog = 0.00022;

  const CLOUD_COVER = { cerah: 0.28, berawan: 0.55, hujan: 0.82, badai: 0.95 };

  function applyEnvironment() {
    const p = samplePalette(env.hour);
    current = p;
    const wet = wetness(env.weather);
    const s = sunDirection(env.hour);
    night = p.night;

    scene.fog.color.copy(p.fog).lerp(new THREE.Color(0x7f8a92), wet * 0.55 * (1 - night * 0.7));
    baseFog = p.fogD * (1 + wet * 2.2);
    scene.background.copy(scene.fog.color);

    sun.color.copy(p.sun);
    sun.intensity = p.sunI * (1 - wet * 0.72);
    hemi.color.copy(p.sky);
    hemi.groundColor.copy(p.ground);
    baseHemi = p.hemiI * (1 + wet * 0.15);
    hemi.intensity = baseHemi;
    renderer.toneMappingExposure = p.exp * (1 - wet * 0.12);
    scene.environmentIntensity = p.envI * (1 - wet * 0.35);

    // Lampu utama: matahari saat siang, cahaya bulan (dari atas) saat malam.
    if (s.elev > -0.05) sunOffset.set(s.x, Math.max(80, s.y), s.z);
    else sunOffset.set(-520, 900, -760);

    sunDir.set(s.x, s.y, s.z).normalize();
    for (const target of [sky, envSky]) {
      const u = target.material.uniforms;
      u.sunPosition.value.copy(sunDir);
      u.cloudCoverage.value = CLOUD_COVER[env.weather] ?? 0.3;
      u.cloudDensity.value = 0.4 + wet * 0.5;
      u.skyGrey.value = wet * 0.85;
      u.skyGain.value = 0.55 * (1 - wet * 0.45);
      u.turbidity.value = 4.5 + wet * 6;
    }

    moon.material.opacity = night * 0.92 * (1 - wet);
    stars.material.opacity = night * 0.9 * (1 - wet);
    rain.visible = wet >= 0.7;
    rainGeometry.setDrawRange(0, (env.weather === 'badai' ? RAIN_COUNT : Math.floor(RAIN_COUNT * 0.55)) * 2);
    rain.material.opacity = env.weather === 'badai' ? 0.55 : 0.4;
    if (blueprint) applyBlueprintLook();
  }

  /** Menimpa hasil palet: siang datar, tanpa kabut, langit polos, tanpa bulan, bintang, dan hujan. */
  function applyBlueprintLook() {
    night = 0;
    scene.fog.color.copy(BLUEPRINT_BG);
    scene.background.copy(BLUEPRINT_BG);
    baseFog = 0;
    sun.color.set(0xffffff);
    sun.intensity = 1.25;
    hemi.color.set(0xffffff);
    hemi.groundColor.set(0xdde5ee);
    baseHemi = 2.1;
    hemi.intensity = baseHemi;
    renderer.toneMappingExposure = 1;
    scene.environmentIntensity = 0.25;
    moon.material.opacity = 0;
    stars.material.opacity = 0;
    rain.visible = false;
  }

  function bakeEnvironment(force = false) {
    const now = performance.now();
    const due = Math.abs(env.hour - envBakedHour) > 0.25 || envBakedWeather !== env.weather;
    if (!force && (!due || now - envBakeAt < 150)) return;
    envBakeAt = now;
    envBakedHour = env.hour;
    envBakedWeather = env.weather;
    const next = pmrem.fromScene(envScene, 0, 0.1, 200);
    scene.environment = next.texture;
    envTarget?.dispose();
    envTarget = next;
  }

  function updateRain(dt, focus) {
    if (!rain.visible) return;
    const arr = rainGeometry.attributes.position.array;
    const count = rainGeometry.drawRange.count / 2;
    const fall = dt * (env.weather === 'badai' ? 260 : 210);
    for (let i = 0; i < Math.min(count, RAIN_COUNT); i += 1) {
      const o = i * 6;
      arr[o + 1] -= fall;
      arr[o + 4] -= fall;
      if (arr[o + 1] < 0) {
        const x = (rand() - 0.5) * 1100;
        const z = (rand() - 0.5) * 1100;
        arr.set([x, 320, z, x + 0.6, 315, z + 0.3], o);
      }
    }
    rainGeometry.attributes.position.needsUpdate = true;
    if (focus) rain.position.set(focus.x, 0, focus.z);
  }

  function updateLightning(dt) {
    if (env.weather !== 'badai' || reducedMotion) {
      if (lightning.flash) {
        lightning.flash = 0;
        hemi.intensity = baseHemi;
      }
      return;
    }
    lightning.timer -= dt;
    if (lightning.timer <= 0) {
      lightning.timer = 4 + rand() * 9;
      lightning.flash = 0.22;
    }
    if (lightning.flash > 0) {
      lightning.flash = Math.max(0, lightning.flash - dt);
      const pulse = lightning.flash > 0.12 || (lightning.flash > 0.03 && lightning.flash < 0.07) ? 1 : 0;
      hemi.intensity = baseHemi + pulse * 3.2;
    } else {
      hemi.intensity = baseHemi;
    }
  }

  let envDirty = true;
  /**
   * @param {number} minutes jam shift game dalam menit
   * @param {number} dt detik (sudah dikali kecepatan)
   * @param {THREE.Vector3} focus titik fokus kamera
   * @param {string} [weatherKind] cuaca dari state game
   */
  function setClock(minutes, dt = 0, focus = null, weatherKind = null) {
    if (Number.isFinite(minutes)) env.gameMinutes = minutes;
    const hour = effectiveHour(env.gameMinutes, env.preview);
    if (Math.abs(hour - env.hour) > 0.01) {
      env.hour = hour;
      envDirty = true;
    }
    if (weatherKind && weatherKind !== env.weather) {
      env.weather = weatherKind;
      envDirty = true;
    }
    if (envDirty) {
      applyEnvironment();
      envDirty = false;
    }
    bakeEnvironment();
    updateRain(dt, focus);
    updateLightning(dt);
  }

  function setPreviewHour(hour) {
    env.preview = hour == null ? null : Number(hour);
    setClock(env.gameMinutes, 0);
  }

  function setBlueprint(on) {
    blueprint = Boolean(on);
    sky.visible = !blueprint;
    envDirty = true; // pencahayaan dihitung ulang pada setClock berikutnya
  }

  applyEnvironment();

  // ---- Kualitas ----
  let quality = 'high';
  let post = null;
  let size = { w: 1, h: 1 };
  const listeners = new Set();
  let perfLast = 0;
  let perfAcc = 0;
  let perfFrames = 0;
  let perfGrace = 90;

  function pixelRatio() {
    // Browser otomatis: satu piksel per CSS px supaya raster tangkapan layar murah.
    if (navigator.webdriver) return 1;
    return Math.min(window.devicePixelRatio || 1, QUALITY_SETTINGS[quality].pixelRatio);
  }

  function rebuildPost() {
    post?.dispose();
    post = null;
    const cfg = QUALITY_SETTINGS[quality];
    if (cfg.post) {
      post = createPost(renderer, scene, camera, { ao: cfg.ao, bloom: cfg.bloom });
      post.setSize(size.w, size.h, pixelRatio());
    }
  }

  function setQuality(next) {
    if (!QUALITY_SETTINGS[next]) return;
    quality = next;
    const cfg = QUALITY_SETTINGS[next];
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(size.w, size.h, false);
    renderer.shadowMap.enabled = cfg.shadows;
    sun.castShadow = cfg.shadows;
    renderer.shadowMap.needsUpdate = true;
    scene.traverse((obj) => {
      if (obj.isMesh && obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => { m.needsUpdate = true; });
      }
    });
    rebuildPost();
    perfAcc = 0;
    perfFrames = 0;
    perfLast = 0;
    perfGrace = 90;
    listeners.forEach((fn) => fn(quality));
  }

  function setCameraMode(mode) {
    const next = mode === 'ortho' ? orthoCamera : perspCamera;
    if (next === camera) return;
    camera = next;
    cameraMode = mode === 'ortho' ? 'ortho' : 'persp';
    resize();
    rebuildPost();
  }

  function resize() {
    const width = canvas.clientWidth || window.innerWidth;
    const height = canvas.clientHeight || window.innerHeight;
    size = { w: width, h: height };
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(width, height, false);
    perspCamera.aspect = width / Math.max(1, height);
    perspCamera.updateProjectionMatrix();
    post?.setSize(width, height, pixelRatio());
  }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  let softwareGpu = false;
  try {
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    softwareGpu = isSoftwareGpu(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '');
  } catch {
    /* WebGL tanpa ekstensi debug: biarkan deteksi fps yang memutuskan. */
  }
  let autoQuality = !forcedQuality;
  setQuality(forcedQuality ?? (softwareGpu ? 'low' : 'high'));
  bakeEnvironment(true);

  const shadowFocus = new THREE.Vector3(Infinity, 0, Infinity);
  let shadowTick = 0;

  // Turunkan kualitas sendiri kalau frame lambat (laptop tanpa GPU, layar besar).
  function adaptQuality() {
    const now = performance.now();
    if (!perfLast) {
      perfLast = now;
      return;
    }
    const frameMs = now - perfLast;
    perfLast = now;
    // Abaikan frame awal setelah ganti kualitas (kompilasi shader).
    if (perfGrace > 0) {
      perfGrace -= 1;
      return;
    }
    perfAcc += Math.min(frameMs, 120);
    perfFrames += 1;
    if (perfFrames < 90) return;
    const average = perfAcc / perfFrames;
    perfAcc = 0;
    perfFrames = 0;
    const next = nextQuality(average, quality);
    if (next !== quality) setQuality(next);
  }

  function render(focus, { dist = 600 } = {}) {
    // GPU software menggambar di CPU: tab tersembunyi (headless screenshot,
    // tab latar) tidak menggambar sama sekali agar compositor lega.
    if (softwareGpu && document.visibilityState !== 'visible') return;
    if (focus && autoQuality && document.visibilityState === 'visible') adaptQuality();
    sky.position.copy(camera.position);
    // Kamera ortho berdiri jauh di belakang fokus: kabutnya dikurangi supaya kota tidak pudar.
    scene.fog.density = baseFog * (cameraMode === 'ortho' ? 0.4 : 1);

    shadowTick = (shadowTick + 1) % 8;
    const wantExtent = clamp(Math.round(dist * 0.95 / 40) * 40, 200, 700);
    const focusMoved = focus
      ? !Number.isFinite(shadowFocus.x) || focus.distanceToSquared(shadowFocus) > (shadowExtent * 0.05) ** 2
      : !Number.isFinite(shadowFocus.x);

    // Matahari hanya digeser ketika peta bayangannya ikut digambar ulang;
    // menggeser lampu tanpa memperbarui peta membuat bayangan bergeser.
    if (focusMoved || shadowTick === 0 || wantExtent !== shadowExtent) {
      if (wantExtent !== shadowExtent) setShadowExtent(wantExtent);
      if (focus) {
        shadowFocus.copy(focus);
        sun.target.position.set(focus.x, 0, focus.z);
        sun.position.set(focus.x + sunOffset.x, sunOffset.y, focus.z + sunOffset.z);
      }
      if (!Number.isFinite(shadowFocus.x)) shadowFocus.set(0, 0, 0);
      renderer.shadowMap.needsUpdate = true;
    }
    if (post) {
      post.setBloom(0.22 + night * 0.38);
      post.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  return {
    renderer,
    scene,
    get camera() {
      return camera;
    },
    perspCamera,
    orthoCamera,
    sun,
    ground,
    render,
    resize,
    setQuality(next) {
      // Pilihan manual dari pemain mematikan penurunan otomatis.
      autoQuality = false;
      setQuality(next);
    },
    setAutoQuality(next) {
      autoQuality = true;
      setQuality(next);
    },
    onQualityChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    setClock,
    setPreviewHour,
    setBlueprint,
    setCameraMode,
    getCameraMode: () => cameraMode,
    getPreviewHour: () => env.preview,
    getSkyHour: () => env.hour,
    getNight: () => night,
    getWeather: () => WEATHER_NAME[env.weather] ?? 'Cerah',
    getQuality: () => quality,
    isSoftwareGpu: () => softwareGpu,
    getPalette: () => current,
  };
}
