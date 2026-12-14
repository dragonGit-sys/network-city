/**
 * Teknisi prosedural (port dari fo-website `lib/splice-lab/technician.ts`).
 * Badan, helm, rompi, animasi jalan/lari/kerja. Bayangan memakai blob sederhana
 * karena peta bayangan kota hanya diperbarui sesekali, bukan tiap frame.
 */
import * as THREE from 'three';

export function buildTechnician() {
  const g = new THREE.Group();
  g.name = 'teknisi-pov';

  const skin = new THREE.MeshStandardMaterial({ color: 0xd9a066, roughness: 0.7 });
  const shirt = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.8 });
  const vest = new THREE.MeshStandardMaterial({
    color: 0xea580c,
    roughness: 0.6,
    emissive: 0x7c2d12,
    emissiveIntensity: 0.25,
  });
  const stripe = new THREE.MeshStandardMaterial({
    color: 0xfde68a,
    roughness: 0.4,
    emissive: 0xa16207,
    emissiveIntensity: 0.5,
  });
  const pants = new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.85 });
  const boots = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.7 });
  const helmetMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.05 });

  // --- kaki (pivot di pinggul y=0.82) ---
  function leg(side) {
    const hip = new THREE.Group();
    hip.position.set(0.13 * side, 0.82, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.3, 6, 12), pants);
    thigh.position.y = -0.22;
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.26), boots);
    boot.position.set(0, -0.76, 0.04);
    hip.add(thigh, boot);
    return hip;
  }
  const legL = leg(-1);
  const legR = leg(1);
  g.add(legL, legR);

  // --- torso ---
  const torso = new THREE.Group();
  torso.position.y = 0.86;
  const belly = new THREE.Mesh(new THREE.CapsuleGeometry(0.21, 0.42, 8, 16), shirt);
  belly.position.y = 0.32;
  const vestM = new THREE.Mesh(new THREE.CapsuleGeometry(0.225, 0.3, 8, 16), vest);
  vestM.position.y = 0.36;
  vestM.scale.set(1, 1, 0.92);
  const stripeM = new THREE.Mesh(new THREE.CylinderGeometry(0.232, 0.232, 0.07, 20), stripe);
  stripeM.position.y = 0.35;
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.215, 0.07, 20), boots);
  belt.position.y = 0.06;
  torso.add(belly, vestM, stripeM, belt);
  g.add(torso);

  // --- lengan (pivot bahu) ---
  function arm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(0.3 * side, 1.42, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.24, 6, 12), shirt);
    upper.position.y = -0.17;
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.2, 6, 12), skin);
    fore.position.y = -0.44;
    const handAnchor = new THREE.Object3D();
    handAnchor.position.y = -0.6;
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), skin);
    handAnchor.add(palm);
    shoulder.add(upper, fore, handAnchor);
    return { shoulder, hand: handAnchor };
  }
  const armL = arm(-1);
  const armR = arm(1);
  g.add(armL.shoulder, armR.shoulder);

  // --- kepala + helm ---
  const head = new THREE.Group();
  head.position.y = 1.62;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 16), skin);
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.175, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
    helmetMat,
  );
  helmet.position.y = 0.035;
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.03, 20), helmetMat);
  brim.position.y = 0.045;
  const lampBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.05, 0.06, 12),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 }),
  );
  lampBody.rotation.x = Math.PI / 2;
  lampBody.position.set(0, 0.06, 0.17);
  const lampLens = new THREE.Mesh(
    new THREE.CircleGeometry(0.032, 12),
    new THREE.MeshStandardMaterial({ color: 0xfffbeb, emissive: 0xfde68a, emissiveIntensity: 1.6 }),
  );
  lampLens.position.set(0, 0.06, 0.205);
  head.add(skull, helmet, brim, lampBody, lampLens);
  g.add(head);

  // Blob shadow: murah dan selalu ikut pemain.
  const blob = new THREE.Mesh(
    new THREE.CircleGeometry(0.6, 24),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.02;
  blob.renderOrder = 1;
  g.add(blob);

  g.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.frustumCulled = false;
    }
  });

  let phase = 0;
  let sitK = 0;

  function update(dt, t, blend, working, sit = false) {
    phase += dt * (4 + blend * 5);
    sitK += ((sit ? 1 : 0) - sitK) * Math.min(1, dt * 6);
    if (Math.abs(sitK - (sit ? 1 : 0)) < 0.002) sitK = sit ? 1 : 0;
    const swing = Math.min(1, blend) * 0.62 * (1 - sitK);
    const sw = Math.sin(phase) * swing;
    legL.rotation.x = sw * (1 - sitK) + -1.35 * sitK;
    legR.rotation.x = -sw * (1 - sitK) + -1.35 * sitK;
    torso.rotation.x = 0.12 * sitK;
    if (working || sitK > 0.5) {
      armR.shoulder.rotation.x += (-1.15 - armR.shoulder.rotation.x) * Math.min(1, dt * 6);
      armL.shoulder.rotation.x += (-0.95 - armL.shoulder.rotation.x) * Math.min(1, dt * 6);
      armR.shoulder.rotation.z = -0.15;
      armL.shoulder.rotation.z = 0.25;
      head.rotation.x = 0.28;
    } else {
      armR.shoulder.rotation.x = -sw * 0.8;
      armL.shoulder.rotation.x = sw * 0.8;
      armR.shoulder.rotation.z = -0.08;
      armL.shoulder.rotation.z = 0.08;
      head.rotation.x = 0;
    }
    const bob = Math.abs(Math.sin(phase)) * 0.045 * Math.min(1, blend);
    torso.position.y = 0.86 + bob * (1 - sitK) + Math.sin(t * 1.8) * 0.008;
    head.position.y = 1.62 + bob * 0.8 * (1 - sitK);
  }

  return {
    group: g,
    head,
    handR: armR.hand,
    handL: armL.hand,
    blob,
    update,
    sitOffset: () => -0.28 * sitK,
  };
}
