import * as THREE from 'three';

export type ProjectileVisualKind = 'arrow' | 'boulder' | 'bolt' | 'pierce';

interface ParticleSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  size: number;
  gravity: number;
  drag: number;
  colorHex: number;
}

interface FrostShardSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rotAxis: THREE.Vector3;
  angle: number;
  spinSpeed: number;
  age: number;
  maxAge: number;
  scale: number;
  gravity: number;
  colorHex: number;
}

interface StormBoltSlot {
  active: boolean;
  start: THREE.Vector3;
  end: THREE.Vector3;
  age: number;
  maxAge: number;
  thickness: number;
  colorHex: number;
}

interface ShockRingSlot {
  active: boolean;
  pos: THREE.Vector3;
  age: number;
  maxAge: number;
  minScale: number;
  maxScale: number;
  colorHex: number;
}

interface FlashLightSlot {
  active: boolean;
  light: THREE.PointLight;
  age: number;
  duration: number;
  peakIntensity: number;
}

const MAX_ARROWS = 64;
const MAX_BOLTS = 64;
const MAX_BOULDERS = 32;
const MAX_PARTICLES = 480;
const MAX_FROST_SHARDS = 256;
const MAX_STORM_BOLTS = 192;
const MAX_RINGS = 48;
const MAX_FLASH_LIGHTS = 2;

// Pre-allocated scratch math objects (zero per-frame allocations)
const _mat = new THREE.Matrix4();
const _lookMat = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _spinQuat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _col = new THREE.Color();
const _origin = new THREE.Vector3(0, 0, 0);
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _side = new THREE.Vector3();
const _segStart = new THREE.Vector3();
const _segEnd = new THREE.Vector3();
const _midA = new THREE.Vector3();
const _midB = new THREE.Vector3();
const _tmpPos = new THREE.Vector3();

function mergeColoredParts(
  parts: Array<{ geo: THREE.BufferGeometry; color: number }>,
): THREE.BufferGeometry {
  const nonIndexed: Array<{ geo: THREE.BufferGeometry; color: THREE.Color }> = [];
  let totalVerts = 0;

  for (const part of parts) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }
    const posAttr = g.getAttribute('position');
    totalVerts += posAttr.count;
    nonIndexed.push({ geo: g, color: new THREE.Color(part.color) });
    if (g !== part.geo) {
      part.geo.dispose();
    }
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (const { geo, color } of nonIndexed) {
    const posAttr = geo.getAttribute('position');
    const normAttr = geo.getAttribute('normal');
    const count = posAttr.count;
    for (let i = 0; i < count; i++) {
      const idx = (offset + i) * 3;
      positions[idx] = posAttr.getX(i);
      positions[idx + 1] = posAttr.getY(i);
      positions[idx + 2] = posAttr.getZ(i);

      normals[idx] = normAttr.getX(i);
      normals[idx + 1] = normAttr.getY(i);
      normals[idx + 2] = normAttr.getZ(i);

      colors[idx] = color.r;
      colors[idx + 1] = color.g;
      colors[idx + 2] = color.b;
    }
    offset += count;
    geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return merged;
}

/** Builds a feathered Elven arrow oriented with tip pointing along +Z. */
function buildArrowGeometry(): THREE.BufferGeometry {
  const shaft = new THREE.CylinderGeometry(0.022, 0.022, 0.72, 6);
  shaft.rotateX(Math.PI / 2);
  shaft.translate(0, 0, -0.04);

  const head = new THREE.ConeGeometry(0.068, 0.22, 4);
  head.rotateX(Math.PI / 2);
  head.scale(1.15, 0.55, 1.0);
  head.translate(0, 0, 0.41);

  const fletchA = new THREE.BoxGeometry(0.14, 0.012, 0.2);
  fletchA.rotateZ(Math.PI / 5);
  fletchA.translate(0, 0, -0.32);

  const fletchB = new THREE.BoxGeometry(0.14, 0.012, 0.2);
  fletchB.rotateZ(-Math.PI / 5);
  fletchB.translate(0, 0, -0.32);

  return mergeColoredParts([
    { geo: shaft, color: 0xc8a472 },
    { geo: head, color: 0xe2e8f0 },
    { geo: fletchA, color: 0xf8fafc },
    { geo: fletchB, color: 0xd1fae5 },
  ]);
}

/** Builds a heavy Ironwood Ballista siege bolt oriented with tip pointing along +Z. */
function buildBoltGeometry(): THREE.BufferGeometry {
  const shaft = new THREE.CylinderGeometry(0.044, 0.038, 0.92, 6);
  shaft.rotateX(Math.PI / 2);
  shaft.translate(0, 0, -0.06);

  const collar = new THREE.CylinderGeometry(0.064, 0.056, 0.12, 6);
  collar.rotateX(Math.PI / 2);
  collar.translate(0, 0, 0.36);

  const head = new THREE.ConeGeometry(0.115, 0.32, 4);
  head.rotateX(Math.PI / 2);
  head.scale(1.2, 0.72, 1.0);
  head.translate(0, 0, 0.56);

  const finH = new THREE.BoxGeometry(0.24, 0.018, 0.24);
  finH.translate(0, 0, -0.41);

  const finV = new THREE.BoxGeometry(0.018, 0.24, 0.24);
  finV.translate(0, 0, -0.41);

  return mergeColoredParts([
    { geo: shaft, color: 0x6b4c35 },
    { geo: collar, color: 0x94a3b8 },
    { geo: head, color: 0xf1f5f9 },
    { geo: finH, color: 0x94a3b8 },
    { geo: finV, color: 0x94a3b8 },
  ]);
}

/** Builds a craggy faceted Dwarven Trebuchet boulder with watertight vertex displacement. */
function buildBoulderGeometry(): THREE.BufferGeometry {
  const base = new THREE.DodecahedronGeometry(0.34, 0);
  const geo = base.toNonIndexed();
  base.dispose();

  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const cLight = new THREE.Color(0xb2a898);
  const cDark = new THREE.Color(0x6e665c);
  const cTmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Quantized coordinate hash keeps shared vertices identical so mesh remains watertight
    const qx = Math.round(x * 100);
    const qy = Math.round(y * 100);
    const qz = Math.round(z * 100);
    const h = Math.sin(qx * 12.9898 + qy * 78.233 + qz * 37.719) * 43758.5453;
    const frac = h - Math.floor(h);
    const disp = 0.84 + frac * 0.3;
    pos.setXYZ(i, x * disp, y * disp, z * disp);

    cTmp.lerpColors(cDark, cLight, frac);
    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Builds an elongated double-ended glacial ice shard along +Y. */
function buildFrostShardGeometry(): THREE.BufferGeometry {
  const spire = new THREE.ConeGeometry(0.085, 0.34, 5);
  spire.translate(0, 0.17, 0);

  const root = new THREE.ConeGeometry(0.085, 0.16, 5);
  root.rotateX(Math.PI);
  root.translate(0, -0.08, 0);

  return mergeColoredParts([
    { geo: spire, color: 0xe0f2fe },
    { geo: root, color: 0x38bdf8 },
  ]);
}

/** Builds a unit lightning-arc prism spanning Z in [0, 1] for stretching between endpoints. */
function buildStormBoltGeometry(): THREE.BufferGeometry {
  const bolt = new THREE.CylinderGeometry(0.036, 0.044, 1.0, 4);
  bolt.rotateX(Math.PI / 2);
  bolt.translate(0, 0, 0.5);
  return bolt;
}

function initInstancedPool(
  scene: THREE.Scene,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  capacity: number,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, capacity);
  mesh.frustumCulled = false;
  const identity = new THREE.Matrix4();
  const white = new THREE.Color(0xffffff);
  for (let i = 0; i < capacity; i++) {
    mesh.setMatrixAt(i, identity);
    mesh.setColorAt(i, white);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.count = 0;
  scene.add(mesh);
  return mesh;
}

export class CombatVfxPool {
  // Projectile InstancedMeshes
  private arrowGeo: THREE.BufferGeometry;
  private arrowMat: THREE.MeshStandardMaterial;
  private arrowMesh: THREE.InstancedMesh;
  private arrowCount = 0;
  private prevArrowCount = 0;

  private boltGeo: THREE.BufferGeometry;
  private boltMat: THREE.MeshStandardMaterial;
  private boltMesh: THREE.InstancedMesh;
  private boltCount = 0;
  private prevBoltCount = 0;

  private boulderGeo: THREE.BufferGeometry;
  private boulderMat: THREE.MeshStandardMaterial;
  private boulderMesh: THREE.InstancedMesh;
  private boulderCount = 0;
  private prevBoulderCount = 0;

  // Particle InstancedMesh
  private particleGeo: THREE.BufferGeometry;
  private particleMat: THREE.MeshBasicMaterial;
  private particleMesh: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];
  private activeLimit = 320;
  private activeParticleCount = 0;
  private prevParticleCount = 0;

  // Frost Shard InstancedMesh
  private frostShardGeo: THREE.BufferGeometry;
  private frostShardMat: THREE.MeshStandardMaterial;
  private frostShardMesh: THREE.InstancedMesh;
  private frostShards: FrostShardSlot[] = [];
  private prevFrostCount = 0;

  // Storm Bolt InstancedMesh (chain lightning, STORM-BREAK! arcs, crossfire tethers)
  private stormBoltGeo: THREE.BufferGeometry;
  private stormBoltMat: THREE.MeshBasicMaterial;
  private stormBoltMesh: THREE.InstancedMesh;
  private stormBolts: StormBoltSlot[] = [];
  private prevStormBoltCount = 0;

  // Shockwave Ring InstancedMesh
  private ringGeo: THREE.BufferGeometry;
  private ringMat: THREE.MeshBasicMaterial;
  private ringMesh: THREE.InstancedMesh;
  private rings: ShockRingSlot[] = [];
  private prevRingCount = 0;

  // Pre-allocated PointLights (never added/removed at runtime)
  private flashLights: FlashLightSlot[] = [];

  constructor(scene: THREE.Scene) {
    // 1. Projectiles
    this.arrowGeo = buildArrowGeometry();
    this.arrowMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.45,
      metalness: 0.35,
      vertexColors: true,
    });
    this.arrowMesh = initInstancedPool(scene, this.arrowGeo, this.arrowMat, MAX_ARROWS);

    this.boltGeo = buildBoltGeometry();
    this.boltMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.35,
      metalness: 0.65,
      vertexColors: true,
    });
    this.boltMesh = initInstancedPool(scene, this.boltGeo, this.boltMat, MAX_BOLTS);

    this.boulderGeo = buildBoulderGeometry();
    this.boulderMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.08,
      vertexColors: true,
    });
    this.boulderMesh = initInstancedPool(scene, this.boulderGeo, this.boulderMat, MAX_BOULDERS);

    // 2. Impact / Trail / Ember Particles
    this.particleGeo = new THREE.OctahedronGeometry(0.11, 0);
    this.particleMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleMesh = initInstancedPool(scene, this.particleGeo, this.particleMat, MAX_PARTICLES);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.6,
        size: 1,
        gravity: 9.8,
        drag: 0,
        colorHex: 0xffffff,
      });
    }

    // 3. Frost Shards
    this.frostShardGeo = buildFrostShardGeometry();
    this.frostShardMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.18,
      metalness: 0.15,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.42,
      vertexColors: true,
    });
    this.frostShardMesh = initInstancedPool(scene, this.frostShardGeo, this.frostShardMat, MAX_FROST_SHARDS);
    for (let i = 0; i < MAX_FROST_SHARDS; i++) {
      this.frostShards.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rotAxis: new THREE.Vector3(1, 0, 0),
        angle: 0,
        spinSpeed: 8,
        age: 0,
        maxAge: 0.5,
        scale: 1,
        gravity: 7.5,
        colorHex: 0xffffff,
      });
    }

    // 4. Storm / Lightning Bolts
    this.stormBoltGeo = buildStormBoltGeometry();
    this.stormBoltMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.stormBoltMesh = initInstancedPool(scene, this.stormBoltGeo, this.stormBoltMat, MAX_STORM_BOLTS);
    for (let i = 0; i < MAX_STORM_BOLTS; i++) {
      this.stormBolts.push({
        active: false,
        start: new THREE.Vector3(),
        end: new THREE.Vector3(),
        age: 0,
        maxAge: 0.24,
        thickness: 1,
        colorHex: 0xc4b5fd,
      });
    }

    // 5. Shockwave Rings (additive fade via instanceColor)
    this.ringGeo = new THREE.RingGeometry(0.76, 1.0, 28);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ringMesh = initInstancedPool(scene, this.ringGeo, this.ringMat, MAX_RINGS);
    for (let i = 0; i < MAX_RINGS; i++) {
      this.rings.push({
        active: false,
        pos: new THREE.Vector3(),
        age: 0,
        maxAge: 0.36,
        minScale: 0.2,
        maxScale: 2.5,
        colorHex: 0x38bdf8,
      });
    }

    // 6. Pre-allocated PointLights (intensity 0 when idle; added once before renderer.compile)
    for (let i = 0; i < MAX_FLASH_LIGHTS; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 8.5, 2);
      light.castShadow = false;
      light.position.set(0, -100, 0);
      scene.add(light);
      this.flashLights.push({
        active: false,
        light,
        age: 0,
        duration: 0.25,
        peakIntensity: 0,
      });
    }
  }

  public setPoolLimit(limit: number): void {
    this.activeLimit = Math.max(32, Math.min(MAX_PARTICLES, limit));
  }

  public clear(): void {
    for (let i = 0; i < MAX_PARTICLES; i++) this.particles[i].active = false;
    for (let i = 0; i < MAX_FROST_SHARDS; i++) this.frostShards[i].active = false;
    for (let i = 0; i < MAX_STORM_BOLTS; i++) this.stormBolts[i].active = false;
    for (let i = 0; i < MAX_RINGS; i++) this.rings[i].active = false;
    for (let i = 0; i < MAX_FLASH_LIGHTS; i++) {
      this.flashLights[i].active = false;
      this.flashLights[i].light.intensity = 0;
    }

    this.arrowMesh.count = 0;
    this.boltMesh.count = 0;
    this.boulderMesh.count = 0;
    this.particleMesh.count = 0;
    this.frostShardMesh.count = 0;
    this.stormBoltMesh.count = 0;
    this.ringMesh.count = 0;

    this.arrowCount = 0;
    this.boltCount = 0;
    this.boulderCount = 0;
    this.prevArrowCount = 0;
    this.prevBoltCount = 0;
    this.prevBoulderCount = 0;
    this.activeParticleCount = 0;
    this.prevParticleCount = 0;
    this.prevFrostCount = 0;
    this.prevStormBoltCount = 0;
    this.prevRingCount = 0;
  }

  // ==================== INSTANCED PROJECTILES ====================

  public beginProjectileFrame(): void {
    this.arrowCount = 0;
    this.boltCount = 0;
    this.boulderCount = 0;
  }

  public pushProjectile(
    kind: ProjectileVisualKind,
    pos: THREE.Vector3,
    dir: THREE.Vector3,
    scale: number,
    colorHex: number,
    spinPhase: number,
  ): void {
    _dir.copy(dir);
    if (_dir.lengthSq() < 1e-8) {
      _dir.set(0, 0, 1);
    } else {
      _dir.normalize();
    }

    if (kind === 'boulder') {
      if (this.boulderCount >= MAX_BOULDERS) return;
      _side.crossVectors(_up, _dir);
      if (_side.lengthSq() < 1e-6) _side.set(1, 0, 0);
      else _side.normalize();
      _quat.setFromAxisAngle(_side, spinPhase);
      _spinQuat.setFromAxisAngle(_dir, spinPhase * 0.45);
      _quat.multiply(_spinQuat);
      _scale.set(scale, scale, scale);
      _mat.compose(pos, _quat, _scale);
      this.boulderMesh.setMatrixAt(this.boulderCount, _mat);
      _col.setHex(colorHex);
      this.boulderMesh.setColorAt(this.boulderCount, _col);
      this.boulderCount++;
      return;
    }

    // Upright-stabilized look rotation with +Z pointing along _dir
    _lookMat.lookAt(_dir, _origin, _up);
    _quat.setFromRotationMatrix(_lookMat);
    _scale.set(scale, scale, scale);
    _mat.compose(pos, _quat, _scale);

    if (kind === 'arrow') {
      if (this.arrowCount >= MAX_ARROWS) return;
      this.arrowMesh.setMatrixAt(this.arrowCount, _mat);
      _col.setHex(colorHex);
      this.arrowMesh.setColorAt(this.arrowCount, _col);
      this.arrowCount++;
    } else {
      if (this.boltCount >= MAX_BOLTS) return;
      this.boltMesh.setMatrixAt(this.boltCount, _mat);
      _col.setHex(colorHex);
      this.boltMesh.setColorAt(this.boltCount, _col);
      this.boltCount++;
    }
  }

  public endProjectileFrame(): void {
    if (this.arrowCount > 0 || this.prevArrowCount > 0) {
      this.arrowMesh.count = this.arrowCount;
      this.arrowMesh.instanceMatrix.needsUpdate = true;
      if (this.arrowMesh.instanceColor) this.arrowMesh.instanceColor.needsUpdate = true;
      this.prevArrowCount = this.arrowCount;
    }

    if (this.boltCount > 0 || this.prevBoltCount > 0) {
      this.boltMesh.count = this.boltCount;
      this.boltMesh.instanceMatrix.needsUpdate = true;
      if (this.boltMesh.instanceColor) this.boltMesh.instanceColor.needsUpdate = true;
      this.prevBoltCount = this.boltCount;
    }

    if (this.boulderCount > 0 || this.prevBoulderCount > 0) {
      this.boulderMesh.count = this.boulderCount;
      this.boulderMesh.instanceMatrix.needsUpdate = true;
      if (this.boulderMesh.instanceColor) this.boulderMesh.instanceColor.needsUpdate = true;
      this.prevBoulderCount = this.boulderCount;
    }
  }

  public emitProjectileTrail(
    kind: ProjectileVisualKind,
    pos: THREE.Vector3,
    isBurning: boolean,
    isChill: boolean,
  ): void {
    // Keep headroom so trails never starve combat impacts or combo bursts
    if (this.activeParticleCount >= Math.floor(this.activeLimit * 0.72)) return;

    if (kind === 'boulder') {
      const color = isBurning
        ? Math.random() < 0.55
          ? 0xf97316
          : 0xfacc15
        : 0x94a3b8;
      this.spawnParticle(
        pos.x + (Math.random() - 0.5) * 0.18,
        pos.y + (Math.random() - 0.5) * 0.18,
        pos.z + (Math.random() - 0.5) * 0.18,
        (Math.random() - 0.5) * 1.1,
        isBurning ? 1.1 + Math.random() * 0.9 : 0.4 + Math.random() * 0.6,
        (Math.random() - 0.5) * 1.1,
        0.28 + Math.random() * 0.16,
        isBurning ? 0.95 : 0.78,
        isBurning ? -1.5 : 2.5,
        1.5,
        color,
      );
      return;
    }

    if (kind === 'pierce' || kind === 'bolt') {
      this.spawnParticle(
        pos.x,
        pos.y,
        pos.z,
        (Math.random() - 0.5) * 0.7,
        0.2 + Math.random() * 0.4,
        (Math.random() - 0.5) * 0.7,
        0.16 + Math.random() * 0.08,
        kind === 'pierce' ? 0.65 : 0.45,
        1.2,
        2.0,
        kind === 'pierce' ? 0xf87171 : isChill ? 0x7dd3fc : 0xfef08a,
      );
      return;
    }

    this.spawnParticle(
      pos.x,
      pos.y,
      pos.z,
      (Math.random() - 0.5) * 0.4,
      0.15 + Math.random() * 0.25,
      (Math.random() - 0.5) * 0.4,
      0.14 + Math.random() * 0.08,
      0.4,
      0.8,
      2.0,
      isChill ? 0x93c5fd : 0xd1fae5,
    );
  }

  // ==================== HIT IMPACTS, COMBOS & POOLED LIGHTS ====================

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxAge: number,
    size: number,
    gravity: number,
    drag: number,
    colorHex: number,
    allowSteal = false,
  ): boolean {
    let slot: ParticleSlot | null = null;
    let oldestSlot: ParticleSlot | null = null;
    let oldestRatio = -1;

    for (let i = 0; i < this.activeLimit; i++) {
      const s = this.particles[i];
      if (!s.active) {
        slot = s;
        break;
      }
      if (allowSteal) {
        const ratio = s.age / s.maxAge;
        if (ratio > oldestRatio) {
          oldestRatio = ratio;
          oldestSlot = s;
        }
      }
    }

    if (!slot) {
      if (!allowSteal || !oldestSlot) return false;
      slot = oldestSlot;
    } else {
      this.activeParticleCount++;
    }

    slot.active = true;
    slot.pos.set(x, y, z);
    slot.vel.set(vx, vy, vz);
    slot.age = 0;
    slot.maxAge = maxAge;
    slot.size = size;
    slot.gravity = gravity;
    slot.drag = drag;
    slot.colorHex = colorHex;
    return true;
  }

  private spawnFrostShard(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxAge: number,
    scale: number,
    gravity: number,
    colorHex: number,
  ): void {
    let slot: FrostShardSlot | null = null;
    let oldest: FrostShardSlot | null = null;
    let oldestRatio = -1;
    for (let i = 0; i < MAX_FROST_SHARDS; i++) {
      const s = this.frostShards[i];
      if (!s.active) {
        slot = s;
        break;
      }
      const r = s.age / s.maxAge;
      if (r > oldestRatio) {
        oldestRatio = r;
        oldest = s;
      }
    }
    const target = slot ?? oldest;
    if (!target) return;

    target.active = true;
    target.pos.set(x, y, z);
    target.vel.set(vx, vy, vz);
    target.rotAxis.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
    if (target.rotAxis.lengthSq() < 1e-4) target.rotAxis.set(1, 0, 0);
    else target.rotAxis.normalize();
    target.angle = Math.random() * Math.PI * 2;
    target.spinSpeed = 6 + Math.random() * 10;
    target.age = 0;
    target.maxAge = maxAge;
    target.scale = scale;
    target.gravity = gravity;
    target.colorHex = colorHex;
  }

  private spawnStormBolt(
    start: THREE.Vector3,
    end: THREE.Vector3,
    maxAge: number,
    thickness: number,
    colorHex: number,
  ): void {
    let slot: StormBoltSlot | null = null;
    let oldest: StormBoltSlot | null = null;
    let oldestRatio = -1;
    for (let i = 0; i < MAX_STORM_BOLTS; i++) {
      const s = this.stormBolts[i];
      if (!s.active) {
        slot = s;
        break;
      }
      const r = s.age / s.maxAge;
      if (r > oldestRatio) {
        oldestRatio = r;
        oldest = s;
      }
    }
    const target = slot ?? oldest;
    if (!target) return;

    target.active = true;
    target.start.copy(start);
    target.end.copy(end);
    target.age = 0;
    target.maxAge = maxAge;
    target.thickness = thickness;
    target.colorHex = colorHex;
  }

  public emitRing(
    origin: { x: number; y: number; z: number },
    colorHex: number,
    maxScale: number,
    duration = 0.36,
    minScale = 0.2,
  ): void {
    let slot: ShockRingSlot | null = null;
    let oldest: ShockRingSlot | null = null;
    let oldestRatio = -1;
    for (let i = 0; i < MAX_RINGS; i++) {
      const r = this.rings[i];
      if (!r.active) {
        slot = r;
        break;
      }
      const ratio = r.age / r.maxAge;
      if (ratio > oldestRatio) {
        oldestRatio = ratio;
        oldest = r;
      }
    }
    const target = slot ?? oldest;
    if (!target) return;

    target.active = true;
    target.pos.set(origin.x, Math.max(0.2, origin.y + 0.12), origin.z);
    target.age = 0;
    target.maxAge = duration;
    target.minScale = minScale;
    target.maxScale = maxScale;
    target.colorHex = colorHex;
  }

  public triggerLightFlash(
    origin: { x: number; y: number; z: number },
    colorHex: number,
    peakIntensity = 4.2,
    duration = 0.22,
  ): void {
    let slot: FlashLightSlot | null = null;
    let oldest: FlashLightSlot | null = null;
    let oldestRatio = -1;

    for (let i = 0; i < MAX_FLASH_LIGHTS; i++) {
      const f = this.flashLights[i];
      if (!f.active) {
        slot = f;
        break;
      }
      const r = f.age / f.duration;
      if (r > oldestRatio) {
        oldestRatio = r;
        oldest = f;
      }
    }
    const target = slot ?? oldest;
    if (!target) return;

    target.active = true;
    target.age = 0;
    target.duration = duration;
    target.peakIntensity = peakIntensity;
    target.light.position.set(origin.x, origin.y + 0.75, origin.z);
    target.light.color.setHex(colorHex);
    target.light.intensity = peakIntensity;
  }

  public emitBurst(
    origin: { x: number; y: number; z: number },
    colorHex: number,
    count = 10,
    speed = 4.5,
  ): void {
    for (let i = 0; i < count; i++) {
      const angle = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.4;
      const spd = speed * (0.5 + Math.random() * 0.7);
      this.spawnParticle(
        origin.x,
        origin.y,
        origin.z,
        Math.cos(angle) * spd,
        1.5 + Math.random() * 2.5,
        Math.sin(angle) * spd,
        0.42 + Math.random() * 0.25,
        0.75 + Math.random() * 0.55,
        9.8,
        1.2,
        colorHex,
      );
    }
  }

  /** Frost Rune Cairn pulse: expanding ground ring + radial skimming ice shards. */
  public emitFrostPulse(origin: { x: number; y: number; z: number }, radius: number): void {
    this.emitRing(origin, 0x38bdf8, radius, 0.38, 0.3);

    const shardCount = 14;
    const speedBase = Math.max(4.5, radius * 2.1);
    for (let i = 0; i < shardCount; i++) {
      const angle = (i / shardCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
      const spd = speedBase * (0.75 + Math.random() * 0.4);
      this.spawnFrostShard(
        origin.x + Math.cos(angle) * 0.45,
        origin.y + 0.18,
        origin.z + Math.sin(angle) * 0.45,
        Math.cos(angle) * spd,
        0.8 + Math.random() * 1.1,
        Math.sin(angle) * spd,
        0.34 + Math.random() * 0.14,
        0.75 + Math.random() * 0.45,
        4.2,
        i % 2 === 0 ? 0xe0f2fe : 0x7dd3fc,
      );
    }

    this.triggerLightFlash(origin, 0x38bdf8, 2.8, 0.2);
  }

  /** SHATTER! payoff: crisp radial ice-shard burst + shockwave + glacial flash. */
  public emitShatter(origin: { x: number; y: number; z: number }): void {
    this.emitRing(origin, 0x7dd3fc, 2.9, 0.36, 0.25);

    const shardCount = 20;
    for (let i = 0; i < shardCount; i++) {
      const angle = (i / shardCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const spd = 4.8 + Math.random() * 4.4;
      this.spawnFrostShard(
        origin.x,
        origin.y + 0.55,
        origin.z,
        Math.cos(angle) * spd,
        2.4 + Math.random() * 3.6,
        Math.sin(angle) * spd,
        0.46 + Math.random() * 0.24,
        0.95 + Math.random() * 0.7,
        10.5,
        i % 3 === 0 ? 0xffffff : i % 3 === 1 ? 0xbae6fd : 0x38bdf8,
      );
    }

    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2 + Math.random() * 0.35;
      const spd = 3.2 + Math.random() * 3.8;
      this.spawnParticle(
        origin.x,
        origin.y + 0.6,
        origin.z,
        Math.cos(angle) * spd,
        1.8 + Math.random() * 2.8,
        Math.sin(angle) * spd,
        0.38 + Math.random() * 0.22,
        0.85 + Math.random() * 0.5,
        8.5,
        1.8,
        i % 2 === 0 ? 0xe0f2fe : 0x7dd3fc,
        true,
      );
    }

    this.triggerLightFlash(origin, 0x7dd3fc, 5.2, 0.24);
  }

  /** STORM-BREAK! payoff: jagged radial lightning arcs + electric/ember burst + flash. */
  public emitStormBreak(origin: { x: number; y: number; z: number }): void {
    this.emitRing(origin, 0xc4b5fd, 3.1, 0.34, 0.25);

    // 8 jagged 2-segment radial lightning bolts snapping outward
    const rays = 8;
    for (let i = 0; i < rays; i++) {
      const angle = (i / rays) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
      const reach = 1.9 + Math.random() * 1.15;
      const jitterAng = angle + (Math.random() - 0.5) * 0.55;
      const midR = reach * 0.52;

      _segStart.set(origin.x, origin.y + 0.75, origin.z);
      _midA.set(
        origin.x + Math.cos(jitterAng) * midR,
        origin.y + 0.65 + Math.random() * 0.9,
        origin.z + Math.sin(jitterAng) * midR,
      );
      _segEnd.set(
        origin.x + Math.cos(angle) * reach,
        origin.y + 0.22 + Math.random() * 0.55,
        origin.z + Math.sin(angle) * reach,
      );

      const boltCol = i % 3 === 0 ? 0xe0f2fe : i % 3 === 1 ? 0x7dd3fc : 0xc4b5fd;
      this.spawnStormBolt(_segStart, _midA, 0.24, 1.35, boltCol);
      this.spawnStormBolt(_midA, _segEnd, 0.24, 0.95, boltCol);
    }

    // Crisp electric sparks & hot amber-gold embers
    for (let i = 0; i < 20; i++) {
      const angle = (i / 20) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 4.0 + Math.random() * 4.5;
      const col = i % 4 === 0 ? 0xfbbf24 : i % 2 === 0 ? 0x7dd3fc : 0xc4b5fd;
      this.spawnParticle(
        origin.x,
        origin.y + 0.7,
        origin.z,
        Math.cos(angle) * spd,
        2.0 + Math.random() * 3.2,
        Math.sin(angle) * spd,
        0.36 + Math.random() * 0.24,
        0.85 + Math.random() * 0.55,
        7.5,
        2.2,
        col,
        true,
      );
    }

    this.triggerLightFlash(origin, 0xa78bfa, 5.6, 0.26);
  }

  public emitFrostfireBurst(origin: { x: number; y: number; z: number }): void {
    this.emitRing(origin, 0xfb923c, 3.2, 0.36, 0.25);
    for (let i = 0; i < 18; i++) {
      const angle = (i / 18) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 3.8 + Math.random() * 3.8;
      this.spawnParticle(
        origin.x,
        origin.y + 0.55,
        origin.z,
        Math.cos(angle) * spd,
        2.2 + Math.random() * 3.0,
        Math.sin(angle) * spd,
        0.44 + Math.random() * 0.22,
        0.95 + Math.random() * 0.55,
        6.8,
        1.6,
        i % 3 === 0 ? 0x7dd3fc : i % 2 === 0 ? 0xf97316 : 0xfacc15,
        true,
      );
    }
    this.triggerLightFlash(origin, 0xf97316, 5.0, 0.25);
  }

  public emitArmorCrush(origin: { x: number; y: number; z: number }): void {
    this.emitRing(origin, 0xf87171, 2.6, 0.32, 0.2);
    for (let i = 0; i < 14; i++) {
      const angle = (i / 14) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 3.5 + Math.random() * 3.5;
      this.spawnParticle(
        origin.x,
        origin.y + 0.65,
        origin.z,
        Math.cos(angle) * spd,
        2.0 + Math.random() * 2.8,
        Math.sin(angle) * spd,
        0.38 + Math.random() * 0.2,
        0.9 + Math.random() * 0.5,
        10.5,
        1.2,
        i % 2 === 0 ? 0xf87171 : 0xfef08a,
        true,
      );
    }
    this.triggerLightFlash(origin, 0xef4444, 4.2, 0.22);
  }

  public emitBoulderImpact(
    origin: { x: number; y: number; z: number },
    radius: number,
    isBurning: boolean,
  ): void {
    this.emitRing(origin, isBurning ? 0xf97316 : 0xf59e0b, radius, 0.36, 0.25);
    const count = isBurning ? 14 : 10;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 2.6 + Math.random() * 3.4;
      const col = isBurning
        ? i % 2 === 0
          ? 0xf97316
          : 0xfacc15
        : i % 2 === 0
          ? 0xa8a29e
          : 0xd97706;
      this.spawnParticle(
        origin.x,
        origin.y + 0.3,
        origin.z,
        Math.cos(angle) * spd,
        2.2 + Math.random() * 2.8,
        Math.sin(angle) * spd,
        0.4 + Math.random() * 0.22,
        0.85 + Math.random() * 0.55,
        11.0,
        1.0,
        col,
      );
    }
    this.triggerLightFlash(origin, isBurning ? 0xf97316 : 0xf59e0b, isBurning ? 4.4 : 3.2, 0.2);
  }

  public emitArrowImpact(
    origin: { x: number; y: number; z: number },
    isChill: boolean,
    isSunder: boolean,
  ): void {
    const col = isChill ? 0x93c5fd : isSunder ? 0xfef08a : 0xa7f3d0;
    for (let i = 0; i < 4; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 2.0;
      this.spawnParticle(
        origin.x,
        origin.y,
        origin.z,
        Math.cos(angle) * spd,
        1.0 + Math.random() * 1.4,
        Math.sin(angle) * spd,
        0.22 + Math.random() * 0.12,
        0.55 + Math.random() * 0.25,
        9.0,
        1.8,
        col,
      );
    }
  }

  public emitBoltImpact(origin: { x: number; y: number; z: number }, isPierce: boolean): void {
    const col = isPierce ? 0xf87171 : 0xfef08a;
    for (let i = 0; i < 6; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = 2.2 + Math.random() * 2.8;
      this.spawnParticle(
        origin.x,
        origin.y,
        origin.z,
        Math.cos(angle) * spd,
        1.4 + Math.random() * 1.8,
        Math.sin(angle) * spd,
        0.26 + Math.random() * 0.14,
        0.7 + Math.random() * 0.35,
        9.8,
        1.6,
        col,
      );
    }
  }

  /** Jagged multi-segment instanced chain-lightning arcs for Wizard's Beacon. */
  public emitLightningChain(
    points: THREE.Vector3[],
    pointCount: number,
    isStormBreak: boolean,
  ): void {
    if (pointCount < 2) return;
    const primaryCol = isStormBreak ? 0x7dd3fc : 0xc4b5fd;
    const coreCol = 0xf5f3ff;

    for (let i = 0; i < pointCount - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      _dir.subVectors(b, a);
      const len = _dir.length();
      if (len < 0.05) continue;

      _side.crossVectors(_dir, _up);
      if (_side.lengthSq() < 1e-4) _side.set(1, 0, 0);
      else _side.normalize();

      const jitter = Math.min(0.42, len * 0.12);
      _midA.lerpVectors(a, b, 0.33).addScaledVector(_side, (Math.random() - 0.5) * jitter * 2);
      _midA.y += (Math.random() - 0.5) * jitter;
      _midB.lerpVectors(a, b, 0.67).addScaledVector(_side, (Math.random() - 0.5) * jitter * 2);
      _midB.y += (Math.random() - 0.5) * jitter;

      const thick = isStormBreak ? 1.25 : 0.95;
      this.spawnStormBolt(a, _midA, 0.22, thick, primaryCol);
      this.spawnStormBolt(_midA, _midB, 0.22, thick, coreCol);
      this.spawnStormBolt(_midB, b, 0.22, thick, primaryCol);

      // Electric sparks at struck target
      for (let s = 0; s < 3; s++) {
        this.spawnParticle(
          b.x,
          b.y,
          b.z,
          (Math.random() - 0.5) * 3.5,
          1.2 + Math.random() * 2.0,
          (Math.random() - 0.5) * 3.5,
          0.22 + Math.random() * 0.12,
          0.65,
          7.0,
          2.0,
          s === 0 ? coreCol : primaryCol,
        );
      }
    }

    if (!isStormBreak) {
      this.triggerLightFlash(points[1], 0xc4b5fd, 2.8, 0.18);
    }
  }

  /** Golden-amber energy arc for Crossfire Proximity Link between adjacent towers. */
  public emitCrossfireTether(posA: THREE.Vector3, posB: THREE.Vector3): void {
    _midA.lerpVectors(posA, posB, 0.5);
    _midA.y += 0.38 + Math.random() * 0.18;
    this.spawnStormBolt(posA, _midA, 0.42, 0.72, 0xfbbf24);
    this.spawnStormBolt(_midA, posB, 0.42, 0.72, 0xfde68a);
  }

  // ==================== UPDATE & DISPOSE ====================

  public update(dt: number): void {
    // 1. Particles
    let pCount = 0;
    for (let i = 0; i < this.activeLimit; i++) {
      const s = this.particles[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.maxAge) {
        s.active = false;
        continue;
      }
      if (s.drag > 0) {
        const damp = Math.max(0, 1 - s.drag * dt);
        s.vel.x *= damp;
        s.vel.z *= damp;
      }
      s.vel.y -= s.gravity * dt;
      s.pos.addScaledVector(s.vel, dt);
      if (s.pos.y < 0.08) {
        s.pos.y = 0.08;
        s.vel.y = Math.abs(s.vel.y) * 0.25;
      }
      const t = 1 - s.age / s.maxAge;
      const sc = s.size * t;
      _quat.set(0, 0, 0, 1);
      _scale.set(sc, sc, sc);
      _mat.compose(s.pos, _quat, _scale);
      this.particleMesh.setMatrixAt(pCount, _mat);
      _col.setHex(s.colorHex);
      this.particleMesh.setColorAt(pCount, _col);
      pCount++;
    }
    this.activeParticleCount = pCount;
    if (pCount > 0 || this.prevParticleCount > 0) {
      this.particleMesh.count = pCount;
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
      this.prevParticleCount = pCount;
    }

    // 2. Frost Shards
    let fCount = 0;
    for (let i = 0; i < MAX_FROST_SHARDS; i++) {
      const s = this.frostShards[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.maxAge) {
        s.active = false;
        continue;
      }
      s.vel.y -= s.gravity * dt;
      s.pos.addScaledVector(s.vel, dt);
      if (s.pos.y < 0.1) {
        s.pos.y = 0.1;
        s.vel.y = Math.abs(s.vel.y) * 0.22;
        s.vel.x *= 0.85;
        s.vel.z *= 0.85;
      }
      s.angle += s.spinSpeed * dt;
      _quat.setFromAxisAngle(s.rotAxis, s.angle);
      const t = 1 - s.age / s.maxAge;
      const sc = s.scale * (0.25 + 0.75 * t);
      _scale.set(sc, sc, sc);
      _mat.compose(s.pos, _quat, _scale);
      this.frostShardMesh.setMatrixAt(fCount, _mat);
      _col.setHex(s.colorHex);
      this.frostShardMesh.setColorAt(fCount, _col);
      fCount++;
    }
    if (fCount > 0 || this.prevFrostCount > 0) {
      this.frostShardMesh.count = fCount;
      this.frostShardMesh.instanceMatrix.needsUpdate = true;
      if (this.frostShardMesh.instanceColor) this.frostShardMesh.instanceColor.needsUpdate = true;
      this.prevFrostCount = fCount;
    }

    // 3. Storm Bolts
    let bCount = 0;
    for (let i = 0; i < MAX_STORM_BOLTS; i++) {
      const s = this.stormBolts[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.maxAge) {
        s.active = false;
        continue;
      }
      _dir.subVectors(s.end, s.start);
      const len = _dir.length();
      if (len < 1e-4) {
        s.active = false;
        continue;
      }
      _dir.multiplyScalar(1 / len);
      _lookMat.lookAt(_dir, _origin, _up);
      _quat.setFromRotationMatrix(_lookMat);

      const t = 1 - s.age / s.maxAge;
      const w = s.thickness * t;
      _scale.set(w, w, len);
      _mat.compose(s.start, _quat, _scale);
      this.stormBoltMesh.setMatrixAt(bCount, _mat);
      _col.setHex(s.colorHex).multiplyScalar(0.45 + 0.55 * t);
      this.stormBoltMesh.setColorAt(bCount, _col);
      bCount++;
    }
    if (bCount > 0 || this.prevStormBoltCount > 0) {
      this.stormBoltMesh.count = bCount;
      this.stormBoltMesh.instanceMatrix.needsUpdate = true;
      if (this.stormBoltMesh.instanceColor) this.stormBoltMesh.instanceColor.needsUpdate = true;
      this.prevStormBoltCount = bCount;
    }

    // 4. Shockwave Rings
    let rCount = 0;
    for (let i = 0; i < MAX_RINGS; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      r.age += dt;
      const t = r.age / r.maxAge;
      if (t >= 1) {
        r.active = false;
        continue;
      }
      const sc = r.minScale + (r.maxScale - r.minScale) * t;
      _quat.set(0, 0, 0, 1);
      _scale.set(sc, sc, sc);
      _tmpPos.copy(r.pos);
      _mat.compose(_tmpPos, _quat, _scale);
      this.ringMesh.setMatrixAt(rCount, _mat);
      const fade = (1 - t) * (1 - t);
      _col.setHex(r.colorHex).multiplyScalar(fade);
      this.ringMesh.setColorAt(rCount, _col);
      rCount++;
    }
    if (rCount > 0 || this.prevRingCount > 0) {
      this.ringMesh.count = rCount;
      this.ringMesh.instanceMatrix.needsUpdate = true;
      if (this.ringMesh.instanceColor) this.ringMesh.instanceColor.needsUpdate = true;
      this.prevRingCount = rCount;
    }

    // 5. Pooled PointLight flashes
    for (let i = 0; i < MAX_FLASH_LIGHTS; i++) {
      const f = this.flashLights[i];
      if (!f.active) continue;
      f.age += dt;
      const t = f.age / f.duration;
      if (t >= 1) {
        f.active = false;
        f.light.intensity = 0;
      } else {
        const fade = 1 - t;
        f.light.intensity = f.peakIntensity * fade * fade;
      }
    }
  }

  public dispose(): void {
    const meshes = [
      this.arrowMesh,
      this.boltMesh,
      this.boulderMesh,
      this.particleMesh,
      this.frostShardMesh,
      this.stormBoltMesh,
      this.ringMesh,
    ];
    for (const m of meshes) {
      m.parent?.remove(m);
      m.dispose();
    }

    const geos = [
      this.arrowGeo,
      this.boltGeo,
      this.boulderGeo,
      this.particleGeo,
      this.frostShardGeo,
      this.stormBoltGeo,
      this.ringGeo,
    ];
    for (const g of geos) g.dispose();

    const mats = [
      this.arrowMat,
      this.boltMat,
      this.boulderMat,
      this.particleMat,
      this.frostShardMat,
      this.stormBoltMat,
      this.ringMat,
    ];
    for (const m of mats) m.dispose();

    for (const f of this.flashLights) {
      f.light.parent?.remove(f.light);
      f.light.dispose();
    }
  }
}
