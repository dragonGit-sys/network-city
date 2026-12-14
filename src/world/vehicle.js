import * as THREE from 'three';

/** Van NOC: mengikuti path jalan hasil A*, berhenti lalu memberi tahu pemanggil. */
export class TechnicianVan {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'van-noc';
    this.group.visible = false;

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(5.2, 2.4, 2.4),
      new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0,  color: 0xe8e2d4 }),
    );
    body.position.y = 1.7;

    const cab = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 1.7, 2.3),
      new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0,  color: 0xdfd8c8 }),
    );
    cab.position.set(2.6, 1.35, 0);

    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(5.21, 0.5, 2.41),
      new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0,  color: 0x2fd4c4, emissive: 0x0d5a54, emissiveIntensity: 0.8 }),
    );
    stripe.position.y = 1.5;

    const beacon = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 0.35, 0.7),
      new THREE.MeshBasicMaterial({ color: 0xf2a63f }),
    );
    beacon.position.set(1.6, 3.05, 0);

    const wheelGeo = new THREE.CylinderGeometry(0.62, 0.62, 0.44, 8);
    const wheelMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0,  color: 0x1a1f20 });
    for (const [x, z] of [[1.9, 1.2], [1.9, -1.2], [-1.7, 1.2], [-1.7, -1.2]]) {
      const wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(x, 0.62, z);
      this.group.add(wheel);
    }

    body.castShadow = true;
    cab.castShadow = true;
    this.group.add(body, cab, stripe, beacon);
    this.beacon = beacon;
    this.path = [];
    this.index = 0;
    this.speed = 26;
    // Pengali dari cuaca: hujan/badai membuat van lebih pelan.
    this.speedMul = 1;
    this.travelled = 0;
    this.total = 0;
    this.state = 'idle';
    this.onArrive = null;
    /** Tahan van tetap terlihat setelah tiba (dipakai saat pemain ikut POV). */
    this.hold = false;
    /** Sedang pulang ke data center: bukan perjalanan tiket, tidak bisa dinaiki. */
    this.returning = false;
    scene.add(this.group);
  }

  /** Posisi dan arah hadap van untuk kamera POV. */
  get x() {
    return this.group.position.x;
  }

  get z() {
    return this.group.position.z;
  }

  get heading() {
    return this.group.rotation.y;
  }

  send(points, { speed = 26, onArrive } = {}) {
    if (!points || points.length < 2) return false;
    this.path = points.map((p) => new THREE.Vector3(p.x, 0.15, p.z));
    this.index = 0;
    this.speed = speed;
    this.state = 'driving';
    this.onArrive = onArrive;
    this.hold = false;
    this.returning = false;
    this.total = 0;
    for (let i = 1; i < this.path.length; i += 1) this.total += this.path[i].distanceTo(this.path[i - 1]);
    this.travelled = 0;
    this.group.visible = true;
    this.group.position.copy(this.path[0]);
    const first = this.path[1].clone().sub(this.path[0]);
    if (first.lengthSq() > 0) this.group.rotation.y = Math.atan2(-first.z, first.x);
    return true;
  }

  /** Pemain ikut van: jangan sembunyikan van saat tiba. */
  holdAtArrival() {
    this.hold = true;
  }

  /**
   * Pulang ke data center setelah perbaikan. Memakai jalur yang sama dengan
   * perjalanan berangkat, tetapi `returning` mencegah pemain menaikinya atau
   * dispatch lain menganggap van sedang bertugas.
   */
  sendHome(points, { speed = 26, onArrive } = {}) {
    if (!this.send(points, { speed, onArrive })) {
      this.release();
      return false;
    }
    this.returning = true;
    return true;
  }

  /** Lewati sisa perjalanan dan langsung picu tiba. */
  skipToEnd() {
    if (this.state !== 'driving' || !this.path.length) return false;
    this.group.position.copy(this.path[this.path.length - 1]);
    this.index = this.path.length - 1;
    this.travelled = this.total;
    this.update(0);
    return true;
  }

  /** Selesai di lokasi: sembunyikan van dan kembali idle. */
  release() {
    this.hold = false;
    this.returning = false;
    this.onArrive = null;
    this.state = 'idle';
    this.group.visible = false;
  }

  get eta() {
    return this.state === 'driving' ? Math.max(0, (this.total - this.travelled) / (this.speed * this.speedMul)) : 0;
  }

  update(dt) {
    if (this.state !== 'driving') {
      if (this.state === 'arrived') {
        this.beacon.material.color.setHSL(0.35, 0.7, 0.55 + Math.sin(performance.now() * 0.01) * 0.1);
      }
      return;
    }

    let remaining = this.speed * this.speedMul * dt;
    while (remaining > 0 && this.index < this.path.length - 1) {
      const current = this.group.position;
      const next = this.path[this.index + 1];
      const distance = current.distanceTo(next);
      if (distance <= remaining) {
        const heading = Math.atan2(-(next.z - current.z), next.x - current.x);
        current.copy(next);
        this.index += 1;
        this.travelled += distance;
        remaining -= distance;
        if (Number.isFinite(heading) && distance > 0) this.group.rotation.y = heading;
      } else {
        const dir = next.clone().sub(current).normalize();
        current.addScaledVector(dir, remaining);
        this.travelled += remaining;
        this.group.rotation.y = Math.atan2(-dir.z, dir.x);
        remaining = 0;
      }
    }

    const pulse = Math.sin(performance.now() * 0.012) > 0 ? 1 : 0.25;
    this.beacon.material.color.setRGB(0.95 * pulse + 0.05, 0.65 * pulse + 0.1, 0.25 * pulse);

    if (this.index >= this.path.length - 1) {
      this.state = 'arrived';
      const cb = this.onArrive;
      this.onArrive = null;
      cb?.();
      if (this.hold) return;
      window.setTimeout(() => {
        if (this.state === 'arrived' && !this.hold) {
          this.state = 'idle';
          this.group.visible = false;
        }
      }, 2200);
    }
  }
}
