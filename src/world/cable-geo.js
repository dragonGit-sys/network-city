import * as THREE from 'three';

/**
 * Geometri kabel: pita datar mengikuti polyline (miter di tikungan) untuk
 * lapisan "data map" ala SimCity, dan titik 3D kabel udara yang melengkung
 * di antara tiang.
 */

/** Pita datar selebar 2·half di ketinggian y mengikuti titik {x,z}. */
export function ribbonGeometry(points, half, y) {
  const pts = points.filter((p, i) => i === 0 || Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z) > 0.3);
  const positions = [];
  const uvs = [];
  const normals = [];
  if (pts.length < 2) return new THREE.BufferGeometry();
  const left = [];
  const right = [];
  let dist = 0;
  const along = [0];
  for (let i = 0; i < pts.length; i += 1) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const a = i > 0 ? norm(pts[i].x - prev.x, pts[i].z - prev.z) : null;
    const b = i < pts.length - 1 ? norm(next.x - pts[i].x, next.z - pts[i].z) : null;
    const d1 = a ?? b;
    const d2 = b ?? a;
    let tx = d1.x + d2.x;
    let tz = d1.z + d2.z;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;
    const nx = -tz;
    const nz = tx;
    const miter = Math.min(2.2, 1 / Math.max(0.35, nx * -d1.z + nz * d1.x));
    left.push([pts[i].x + nx * half * miter, pts[i].z + nz * half * miter]);
    right.push([pts[i].x - nx * half * miter, pts[i].z - nz * half * miter]);
    if (i > 0) {
      dist += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      along.push(dist);
    }
  }
  for (let i = 0; i < pts.length - 1; i += 1) {
    const quad = [left[i], right[i], right[i + 1], left[i + 1]];
    const u = [along[i], along[i], along[i + 1], along[i + 1]];
    const v = [0, 1, 1, 0];
    // Urutan berlawanan jarum jam dilihat dari atas: muka menghadap +y.
    for (const k of [0, 2, 1, 0, 3, 2]) {
      positions.push(quad[k][0], y, quad[k][1]);
      uvs.push(u[k], v[k]);
      normals.push(0, 1, 0);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.computeBoundingSphere();
  // Jarak kumulatif tiap titik (6 verteks per segmen): dipakai animasi pita yang tumbuh.
  geo.userData.along = along;
  return geo;
}

function norm(x, z) {
  const l = Math.hypot(x, z) || 1;
  return { x: x / l, z: z / l };
}

/**
 * Titik 3D kabel udara: dari jangkar ke jangkar (tiang) dengan lengkung
 * gantung (sag) di tiap bentang. `anchors` = [{x,y,z}].
 */
export function sagPoints(anchors, sagPerMeter = 0.022) {
  const out = [];
  for (let i = 0; i < anchors.length - 1; i += 1) {
    const a = anchors[i];
    const b = anchors[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(2, Math.ceil(len / 4));
    const sag = Math.min(1.6, len * sagPerMeter);
    for (let s = i === 0 ? 0 : 1; s <= steps; s += 1) {
      const t = s / steps;
      out.push(
        new THREE.Vector3(
          a.x + (b.x - a.x) * t,
          a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t),
          a.z + (b.z - a.z) * t,
        ),
      );
    }
  }
  return out;
}

/** Tabung kabel dari polyline 3D padat (tanpa overshoot spline). */
export function cableTube(points3, radius) {
  const path = new THREE.CurvePath();
  for (let i = 1; i < points3.length; i += 1) path.add(new THREE.LineCurve3(points3[i - 1], points3[i]));
  return new THREE.TubeGeometry(path, Math.max(2, points3.length * 2), radius, 5, false);
}

/** Material pita data map: aliran cahaya bergerak sepanjang kabel. */
export function flowMaterial(color, timeUniform, opacity = 0.85) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeUniform,
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float edge = 1.0 - smoothstep(0.62, 1.0, abs(vUv.y - 0.5) * 2.0);
        float pulse = smoothstep(0.75, 1.0, fract(vUv.x / 26.0 - uTime * 0.6));
        vec3 col = uColor * (0.8 + pulse * 0.9);
        gl_FragColor = vec4(col, (0.62 + pulse * 0.35) * edge * uOpacity);
      }`,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    toneMapped: false,
  });
}
