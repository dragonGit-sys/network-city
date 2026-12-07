import * as THREE from 'three';
import { clamp } from '../util/format.js';

const UP = new THREE.Vector3(0, 1, 0);
const MIN_DIST = 55;
const MAX_DIST = 1500;

/** Kontrol kamera ala city-builder: drag kiri geser, drag kanan putar, scroll zoom. */
export class CameraRig {
  constructor(camera, canvas, { onPick, onHover } = {}) {
    this.camera = camera;
    this.canvas = canvas;
    this.onPick = onPick;
    this.onHover = onHover;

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

  _bind() {
    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());

    c.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      c.setPointerCapture?.(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) {
        this.dragMode = e.button === 0 ? 'pan' : 'orbit';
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
      if (!this.enabled) return;
      const prev = this.pointers.get(e.pointerId);
      if (!prev) {
        this.onHover?.(e.clientX, e.clientY);
        return;
      }
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.moved += Math.abs(dx) + Math.abs(dy);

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

  panPixels(dx, dy) {
    const h = this.canvas.clientHeight || 800;
    const scale = (this.cur.dist * 2 * Math.tan((this.camera.fov * Math.PI) / 360)) / h;
    const forward = this._forward();
    const right = new THREE.Vector3().crossVectors(forward, UP).normalize();
    this.goal.target.addScaledVector(right, -dx * scale);
    this.goal.target.addScaledVector(forward, dy * scale);
    this._clampTarget();
  }

  _forward() {
    const f = new THREE.Vector3().subVectors(this.goal.target, this.camera.position);
    f.y = 0;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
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

  _clampTarget() {
    this.goal.target.x = clamp(this.goal.target.x, -2400, 2400);
    this.goal.target.z = clamp(this.goal.target.z, -2400, 2400);
    this.goal.target.y = 0;
  }

  reset() {
    this.goal.target.set(0, 0, 0);
    this.goal.dist = 900;
    this.goal.az = -2.35;
    this.goal.el = 0.9;
  }

  intro() {
    this.cur.target.set(this.goal.target.x + 120, 0, this.goal.target.z + 220);
    this.cur.dist = 1500;
    this.cur.el = 0.4;
    this.cur.az = this.goal.az - 0.5;
  }

  flyTo(x, z, dist = 220) {
    this.goal.target.set(x, 0, z);
    this.goal.dist = clamp(dist, MIN_DIST, MAX_DIST);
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

    const ce = Math.cos(this.cur.el);
    this.camera.position.set(
      this.cur.target.x + Math.sin(this.cur.az) * ce * this.cur.dist,
      this.cur.target.y + Math.sin(this.cur.el) * this.cur.dist,
      this.cur.target.z + Math.cos(this.cur.az) * ce * this.cur.dist,
    );
    this.camera.lookAt(this.cur.target);
  }
}

function makeGroundTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#4a5849';
  ctx.fillRect(0, 0, size, size);
  const rng = Math.random;
  for (let i = 0; i < 5200; i += 1) {
    const shade = 58 + Math.floor(rng() * 34);
    ctx.fillStyle = `rgba(${shade + 12}, ${shade + 18}, ${shade + 8}, ${0.16 + rng() * 0.22})`;
    const r = 0.6 + rng() * 2.4;
    ctx.beginPath();
    ctx.arc(rng() * size, rng() * size, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(180, 180);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function createViewport(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setClearAlpha(0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Bayangan hanya digambar ulang saat kamera bergeser jauh atau tiap 8 frame:
  // peta bayangan 2048px untuk 6.000 gedung terlalu mahal untuk setiap frame.
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x14292b, 0.00052);

  const camera = new THREE.PerspectiveCamera(42, 1, 1, 7000);

  const hemi = new THREE.HemisphereLight(0xc2e6de, 0x2d3226, 1.6);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffe2b8, 2.9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 1800;
  sun.shadow.camera.left = -620;
  sun.shadow.camera.right = 620;
  sun.shadow.camera.top = 620;
  sun.shadow.camera.bottom = -620;
  sun.shadow.bias = -0.0009;
  sun.shadow.normalBias = 1.2;
  scene.add(sun);
  scene.add(sun.target);

  const rim = new THREE.DirectionalLight(0x2fd4c4, 0.55);
  rim.position.set(-420, 220, -360);
  scene.add(rim);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(9000, 9000),
    new THREE.MeshLambertMaterial({ map: makeGroundTexture(), color: 0xd8e2cf }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.4;
  ground.receiveShadow = true;
  scene.add(ground);

  const sunOffset = new THREE.Vector3(-360, 620, -300);

  // ---- Langit, matahari, bulan, awan dan cuaca ----
  scene.background = new THREE.Color(0x0d1b24);

  const env = { hour: 8, weather: 'cerah', nextWeather: 70, seed: 424242 };
  const rand = () => {
    env.seed = (env.seed * 1664525 + 1013904223) % 4294967296;
    return env.seed / 4294967296;
  };

  const PALETTE = [
    { h: 0, top: 0x070f18, fog: 0x0a141c, sun: 0x93a9cc, sky: 0x1b2a3d, ground: 0x090e14, sunI: 0.18, hemiI: 0.42, exp: 0.96, fogD: 0.00082, cloud: 0x2c3648 },
    { h: 5, top: 0x0a1420, fog: 0x0d1822, sun: 0x93a9cc, sky: 0x1e2c3e, ground: 0x0b1016, sunI: 0.18, hemiI: 0.45, exp: 0.96, fogD: 0.0008, cloud: 0x2f3a4c },
    { h: 6.3, top: 0x5a4a63, fog: 0x6b5a62, sun: 0xffa26a, sky: 0x8d6c72, ground: 0x201b18, sunI: 0.9, hemiI: 0.85, exp: 1.05, fogD: 0.00072, cloud: 0xd08a72 },
    { h: 8, top: 0x7fb7c8, fog: 0x86a4a4, sun: 0xffd9a8, sky: 0xbfe0e0, ground: 0x2f3427, sunI: 2.2, hemiI: 1.45, exp: 1.14, fogD: 0.0006, cloud: 0xf2e6d8 },
    { h: 12, top: 0x74b6d4, fog: 0x9db9b6, sun: 0xfff4dd, sky: 0xd6eef0, ground: 0x39402d, sunI: 2.9, hemiI: 1.65, exp: 1.18, fogD: 0.0005, cloud: 0xffffff },
    { h: 16, top: 0x82b3c9, fog: 0x9fb2a8, sun: 0xffe0b0, sky: 0xcfe4e2, ground: 0x363a2a, sunI: 2.4, hemiI: 1.5, exp: 1.16, fogD: 0.00052, cloud: 0xf6e6d2 },
    { h: 18.3, top: 0x8a5b52, fog: 0x9a6a5a, sun: 0xff9b5c, sky: 0xd89a74, ground: 0x241a14, sunI: 1.05, hemiI: 0.9, exp: 1.07, fogD: 0.0007, cloud: 0xe0966e },
    { h: 19.6, top: 0x2a2438, fog: 0x2a2a34, sun: 0x9f8bb0, sky: 0x3a3448, ground: 0x14121a, sunI: 0.32, hemiI: 0.58, exp: 1.0, fogD: 0.00078, cloud: 0x4a4458 },
    { h: 21, top: 0x080f18, fog: 0x0b141d, sun: 0x93a9cc, sky: 0x1b2a3d, ground: 0x090e14, sunI: 0.18, hemiI: 0.42, exp: 0.96, fogD: 0.00082, cloud: 0x2c3648 },
    { h: 24, top: 0x070f18, fog: 0x0a141c, sun: 0x93a9cc, sky: 0x1b2a3d, ground: 0x090e14, sunI: 0.18, hemiI: 0.42, exp: 0.96, fogD: 0.00082, cloud: 0x2c3648 },
  ];
  const colA = new THREE.Color();
  const colB = new THREE.Color();

  function samplePalette(hour) {
    let a = PALETTE[0];
    let b = PALETTE[PALETTE.length - 1];
    for (let i = 0; i < PALETTE.length - 1; i += 1) {
      if (hour >= PALETTE[i].h && hour <= PALETTE[i + 1].h) {
        a = PALETTE[i];
        b = PALETTE[i + 1];
        break;
      }
    }
    const t = b.h === a.h ? 0 : (hour - a.h) / (b.h - a.h);
    const mix = (key, target) => {
      target.setHex(a[key]).lerp(colB.setHex(b[key]), t);
      return target;
    };
    return {
      top: mix('top', colA).clone(),
      fog: mix('fog', colA).clone(),
      sun: mix('sun', colA).clone(),
      sky: mix('sky', colA).clone(),
      ground: mix('ground', colA).clone(),
      cloud: mix('cloud', colA).clone(),
      sunI: a.sunI + (b.sunI - a.sunI) * t,
      hemiI: a.hemiI + (b.hemiI - a.hemiI) * t,
      exp: a.exp + (b.exp - a.exp) * t,
      fogD: a.fogD + (b.fogD - a.fogD) * t,
    };
  }

  // Awan: gumpalan pipih yang bergerak mengikuti angin.
  const CLOUD_COUNT = 36;
  const clouds = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, flatShading: true, depthWrite: false }),
    CLOUD_COUNT,
  );
  clouds.frustumCulled = false;
  clouds.castShadow = false;
  clouds.receiveShadow = false;
  scene.add(clouds);
  const cloudData = [];
  for (let i = 0; i < CLOUD_COUNT; i += 1) {
    const puff = {
      x: -1700 + rand() * 3400,
      y: 300 + rand() * 170,
      z: -1700 + rand() * 3400,
      sx: 44 + rand() * 74,
      sy: 10 + rand() * 8,
      sz: 26 + rand() * 42,
      speed: 3 + rand() * 5,
    };
    cloudData.push(puff);
  }
  const cloudMatrix = new THREE.Matrix4();
  const cloudQuat = new THREE.Quaternion();
  const cloudPos = new THREE.Vector3();
  const cloudScale = new THREE.Vector3();
  let cloudAcc = 0;
  function updateClouds(dt) {
    cloudAcc += dt;
    if (cloudAcc < 0.05) return;
    const step = cloudAcc;
    cloudAcc = 0;
    for (let i = 0; i < CLOUD_COUNT; i += 1) {
      const puff = cloudData[i];
      puff.x += puff.speed * step;
      if (puff.x > 1800) puff.x = -1800;
      cloudPos.set(puff.x, puff.y, puff.z);
      cloudScale.set(puff.sx, puff.sy, puff.sz);
      cloudMatrix.compose(cloudPos, cloudQuat, cloudScale);
      clouds.setMatrixAt(i, cloudMatrix);
    }
    clouds.instanceMatrix.needsUpdate = true;
  }

  // Hujan: titik-titik jatuh di sekitar kamera.
  const RAIN_COUNT = 1500;
  const rainPositions = new Float32Array(RAIN_COUNT * 3);
  for (let i = 0; i < RAIN_COUNT; i += 1) {
    rainPositions[i * 3] = (rand() - 0.5) * 1100;
    rainPositions[i * 3 + 1] = rand() * 320;
    rainPositions[i * 3 + 2] = (rand() - 0.5) * 1100;
  }
  const rainGeometry = new THREE.BufferGeometry();
  rainGeometry.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rain = new THREE.Points(
    rainGeometry,
    new THREE.PointsMaterial({ color: 0xb6d2de, size: 1.7, transparent: true, opacity: 0.55, depthWrite: false }),
  );
  rain.visible = false;
  rain.frustumCulled = false;
  scene.add(rain);

  // Bulan dan bintang untuk malam.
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
    const r = 2900;
    starPositions[i * 3] = Math.cos(theta) * Math.cos(phi) * r;
    starPositions[i * 3 + 1] = 380 + Math.sin(phi) * r;
    starPositions[i * 3 + 2] = Math.sin(theta) * Math.cos(phi) * r;
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const stars = new THREE.Points(
    starGeometry,
    new THREE.PointsMaterial({ color: 0xdfe9ff, size: 3.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }),
  );
  stars.frustumCulled = false;
  scene.add(stars);

  const WEATHER_NAME = { cerah: 'Cerah', berawan: 'Berawan', hujan: 'Hujan' };

  function applyEnvironment() {
    const p = samplePalette(env.hour);
    const wet = env.weather === 'hujan' ? 1 : env.weather === 'berawan' ? 0.4 : 0;
    scene.background.copy(p.top);
    scene.fog.color.copy(p.fog);
    scene.fog.density = p.fogD * (1 + wet * 0.95);
    sun.color.copy(p.sun);
    sun.intensity = p.sunI * (1 - wet * 0.5);
    hemi.color.copy(p.sky);
    hemi.groundColor.copy(p.ground);
    hemi.intensity = p.hemiI;
    renderer.toneMappingExposure = p.exp;
    clouds.material.color.copy(p.cloud);
    clouds.material.opacity = env.weather === 'hujan' ? 0.96 : env.weather === 'berawan' ? 0.88 : 0.72;

    const angle = ((env.hour - 6) / 12) * Math.PI;
    const elev = Math.sin(angle);
    const day = Math.max(0, elev);
    sunOffset.set(Math.cos(angle) * 640, 200 + day * 760, -300 + Math.sin(angle * 0.6) * 220);

    const night = clamp((0.04 - elev) * 4, 0, 1);
    moon.material.opacity = night * 0.92;
    stars.material.opacity = night * 0.9;
    rain.visible = env.weather === 'hujan';
    ground.material.color.setHex(elev > 0 ? 0xd8e2cf : 0x5e6a64);
  }

  function updateRain(dt, focus) {
    if (!rain.visible) return;
    const arr = rainGeometry.attributes.position.array;
    for (let i = 0; i < RAIN_COUNT; i += 1) {
      arr[i * 3 + 1] -= dt * 210;
      if (arr[i * 3 + 1] < 0) {
        arr[i * 3 + 1] = 320;
        arr[i * 3] = (rand() - 0.5) * 1100;
        arr[i * 3 + 2] = (rand() - 0.5) * 1100;
      }
    }
    rainGeometry.attributes.position.needsUpdate = true;
    if (focus) rain.position.set(focus.x, 0, focus.z);
  }

  let weatherClock = 0;
  let envDirty = false;
  function setClock(minutes, dt = 0, focus = null) {
    if (Number.isFinite(minutes)) {
      const hour = (minutes / 60) % 24;
      if (Math.abs(hour - env.hour) > 0.01) {
        env.hour = hour;
        envDirty = true;
      }
    }
    weatherClock += dt * 2.5;
    if (weatherClock >= env.nextWeather) {
      weatherClock = 0;
      env.nextWeather = 55 + rand() * 100;
      const roll = rand();
      env.weather = roll < 0.52 ? 'cerah' : roll < 0.84 ? 'berawan' : 'hujan';
      envDirty = true;
    }
    if (envDirty) {
      applyEnvironment();
      envDirty = false;
    }
    updateClouds(dt);
    updateRain(dt, focus);
  }
  applyEnvironment();

  let quality = 'high';

  function setQuality(next) {
    quality = next;
    if (next === 'low') {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.shadowMap.enabled = false;
      sun.castShadow = false;
      ground.receiveShadow = false;
    } else {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = true;
      sun.castShadow = true;
      ground.receiveShadow = true;
      renderer.shadowMap.needsUpdate = true;
    }
    scene.traverse((obj) => {
      if (obj.isMesh && obj.material) obj.material.needsUpdate = true;
    });
  }

  function resize() {
    const width = canvas.clientWidth || window.innerWidth;
    const height = canvas.clientHeight || window.innerHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / Math.max(1, height);
    camera.updateProjectionMatrix();
  }

  // Perenderan software (SwiftShader/llvmpipe) tidak sanggup bayangan penuh:
  // langsung pakai kualitas rendah supaya input tidak tersendat.
  try {
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '');
    if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) setQuality('low');
  } catch {
    /* WebGL tanpa ekstensi debug: biarkan deteksi fps yang memutuskan. */
  }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  const shadowFocus = new THREE.Vector3(Infinity, 0, Infinity);
  let shadowTick = 0;

  // Turunkan kualitas sendiri kalau frame lambat (laptop tanpa GPU, layar besar):
  // bayangan dan resolusi dikurangi supaya klik dan kamera tetap responsif.
  let perfLast = 0;
  let perfAcc = 0;
  let perfFrames = 0;
  function adaptQuality() {
    const now = performance.now();
    if (!perfLast) {
      perfLast = now;
      return;
    }
    perfAcc += now - perfLast;
    perfLast = now;
    perfFrames += 1;
    if (perfFrames < 60) return;
    const average = perfAcc / perfFrames;
    perfAcc = 0;
    perfFrames = 0;
    if (average > 34 && quality === 'high') setQuality('low');
  }

  function render(focus) {
    if (focus) adaptQuality();
    shadowTick = (shadowTick + 1) % 8;
    const focusMoved = focus
      ? !Number.isFinite(shadowFocus.x) || focus.distanceToSquared(shadowFocus) > 900
      : !Number.isFinite(shadowFocus.x);

    // Matahari hanya digeser ketika peta bayangannya ikut digambar ulang;
    // menggeser lampu tanpa memperbarui peta membuat bayangan bergeser.
    if (focusMoved || shadowTick === 0) {
      if (focus) {
        shadowFocus.copy(focus);
        sun.target.position.set(focus.x, 0, focus.z);
        sun.position.set(focus.x + sunOffset.x, sunOffset.y, focus.z + sunOffset.z);
      }
      if (!Number.isFinite(shadowFocus.x)) shadowFocus.set(0, 0, 0);
      renderer.shadowMap.needsUpdate = true;
    }
    renderer.render(scene, camera);
  }

  return {
    renderer,
    scene,
    camera,
    sun,
    ground,
    render,
    resize,
    setQuality,
    setClock,
    getWeather: () => WEATHER_NAME[env.weather] ?? 'Cerah',
    getQuality: () => quality,
  };
}
