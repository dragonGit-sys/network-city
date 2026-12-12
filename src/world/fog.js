import * as THREE from 'three';

/**
 * Cloud sea penutup area di luar Zona Inti. Murni visual: bidang datar di
 * ketinggian tetap dengan lubang transparan di dalam radius pandang.
 * Tidak menyentuh topologi, rumah, tiket, atau simpanan.
 */
export const VIEW_RADIUS = 1250;

const VERT = /* glsl */ `
varying vec2 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
uniform float uRadius;
uniform float uTime;
uniform float uStatic;
uniform float uDetail;
uniform float uOpacity;
uniform vec3 uColor;
varying vec2 vWorld;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float fbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += vnoise(p) * amp;
    p *= 2.03;
    amp *= 0.5;
  }
  return sum;
}

void main() {
  float d = length(vWorld);
  float edge = smoothstep(uRadius - 60.0, uRadius + 80.0, d);
  if (edge <= 0.001) discard;
  vec2 drift = uStatic > 0.5 ? vec2(0.0) : vec2(uTime * 0.006, uTime * 0.0032);
  vec2 p = vWorld * 0.0016 + drift;
  float n = fbm(p);
  if (uDetail > 1.5) n = n * 0.65 + fbm(p * 2.3 + 7.0) * 0.35;
  float a = edge * smoothstep(0.28, 0.82, n) * uOpacity;
  if (a < 0.012) discard;
  gl_FragColor = vec4(uColor, a);
}
`;

/**
 * @param {THREE.Scene} scene
 * @param {{radius?:number, quality?:'high'|'mid'|'low', reducedMotion?:boolean, y?:number}} opts
 */
export function createFog(scene, { radius = VIEW_RADIUS, quality = 'high', reducedMotion = false, y = 170 } = {}) {
  const staticNoise = reducedMotion || quality === 'low';
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uRadius: { value: radius },
      uTime: { value: 0 },
      uStatic: { value: staticNoise ? 1 : 0 },
      uDetail: { value: quality === 'low' ? 1 : 2 },
      uOpacity: { value: 0.94 },
      uColor: { value: new THREE.Color('#c6d8d6') },
    },
  });
  const geometry = new THREE.PlaneGeometry(12000, 12000);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = y;
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  mesh.name = 'cloudSea';
  scene.add(mesh);

  return {
    mesh,
    get radius() {
      return material.uniforms.uRadius.value;
    },
    /** @param {number} dt detik nyata */
    update(dt, color) {
      if (!staticNoise) material.uniforms.uTime.value += dt;
      if (color) material.uniforms.uColor.value.copy(color);
    },
    setRadius(r) {
      material.uniforms.uRadius.value = Math.max(200, r);
    },
    setEnabled(on) {
      mesh.visible = Boolean(on);
    },
    get enabled() {
      return mesh.visible;
    },
    dispose() {
      scene.remove(mesh);
      geometry.dispose();
      material.dispose();
    },
  };
}
