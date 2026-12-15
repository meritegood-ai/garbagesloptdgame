import * as THREE from 'three';

interface ParticleSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  size: number;
  colorHex: number;
}

const MAX_PARTICLES = 480;
const _mat = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _col = new THREE.Color();

export class CombatVfxPool {
  private mesh: THREE.InstancedMesh;
  private slots: ParticleSlot[] = [];
  private activeLimit = 320;
  private geo: THREE.BufferGeometry;
  private mat: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene) {
    this.geo = new THREE.OctahedronGeometry(0.11, 0);
    this.mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, MAX_PARTICLES);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.slots.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.6,
        size: 1,
        colorHex: 0xffffff,
      });
    }
  }

  public setPoolLimit(limit: number): void {
    this.activeLimit = Math.max(32, Math.min(MAX_PARTICLES, limit));
  }

  public emitBurst(origin: THREE.Vector3, colorHex: number, count = 10, speed = 4.5): void {
    let spawned = 0;
    for (let i = 0; i < this.activeLimit && spawned < count; i++) {
      const s = this.slots[i];
      if (s.active) continue;
      s.active = true;
      s.pos.copy(origin);
      const angle = (spawned / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = speed * (0.5 + Math.random() * 0.7);
      s.vel.set(Math.cos(angle) * spd, 1.5 + Math.random() * 2.5, Math.sin(angle) * spd);
      s.age = 0;
      s.maxAge = 0.45 + Math.random() * 0.25;
      s.size = 0.75 + Math.random() * 0.6;
      s.colorHex = colorHex;
      spawned++;
    }
  }

  public emitShatter(origin: THREE.Vector3): void {
    this.emitBurst(origin, 0x93c5fd, 16, 6.0);
  }

  public emitStormBreak(origin: THREE.Vector3): void {
    this.emitBurst(origin, 0xc4b5fd, 16, 6.5);
  }

  public update(dt: number): void {
    let count = 0;
    for (let i = 0; i < this.activeLimit; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.maxAge) {
        s.active = false;
        continue;
      }
      s.vel.y -= 9.8 * dt;
      s.pos.addScaledVector(s.vel, dt);
      const t = 1 - s.age / s.maxAge;
      const sc = s.size * t;
      _scale.set(sc, sc, sc);
      _mat.compose(s.pos, _quat, _scale);
      this.mesh.setMatrixAt(count, _mat);
      _col.setHex(s.colorHex);
      this.mesh.setColorAt(count, _col);
      count++;
    }
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  public dispose(): void {
    this.mesh.parent?.remove(this.mesh);
    this.mesh.dispose();
    this.geo.dispose();
    this.mat.dispose();
  }
}
