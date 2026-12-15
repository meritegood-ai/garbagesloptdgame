import * as THREE from 'three';
import { EnemyArchetype } from './types';
import { MAX_ACTIVE_RAGDOLLS, PBR_TEX_SIZE } from './graphicsConfig';
import { buildAllEnemyPartRigs, disposeEnemyPartRigs, EnemyPartRigs } from './enemyRigBuilder';
import { getTolkienPbrMaterials } from './pbrMaterialFactory';

export interface EnemyRenderSample {
  id: number;
  archetype: EnemyArchetype;
  position: THREE.Vector3;
  heading: THREE.Vector3;
  phase: number;
  scale: number;
  chillRatio?: number;
  hasWard?: boolean;
  wardRatio?: number;
  hitFlinch?: number;
  turnLean?: number;
  stunned?: boolean;
}

type MaterialSlot = 'hide' | 'armor' | 'leather';
type LocomotionKind = 'scurry' | 'march' | 'troll' | 'stalk' | 'wyvern' | 'spider';

interface ArchetypeRenderSpec {
  rigScale: number;
  locomotion: LocomotionKind;
  isAerial: boolean;
  materials: {
    torso: MaterialSlot;
    head: MaterialSlot;
    armL: MaterialSlot;
    armR: MaterialSlot;
    legL: MaterialSlot;
    legR: MaterialSlot;
  };
  tints: {
    torso: number;
    head: number;
    armL: number;
    armR: number;
    legL: number;
    legR: number;
  };
  pivots: {
    legY: number;
    torsoY: number;
    armY: number;
    headY: number;
    headZ: number;
    wardY: number;
    wardRadius: number;
  };
}

interface ArchetypeMeshPool {
  archetype: EnemyArchetype;
  torso: THREE.InstancedMesh;
  head: THREE.InstancedMesh;
  armL: THREE.InstancedMesh;
  armR: THREE.InstancedMesh;
  legL: THREE.InstancedMesh;
  legR: THREE.InstancedMesh;
  count: number;
}

interface RagdollSlot {
  active: boolean;
  archetype: EnemyArchetype;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  angVel: THREE.Vector3;
  age: number;
  maxAge: number;
  scale: number;
  groundY: number;
}

const MAX_PER_ARCHETYPE = 64;
const MAX_TOTAL_WARDED = 96;
const MAX_RAGDOLL_POOL = 16;

// Pre-allocated scratch math objects (zero per-frame allocations)
const _mat = new THREE.Matrix4();
const _ragMat = new THREE.Matrix4();
const _localMat = new THREE.Matrix4();
const _partMat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _localPos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _localQuat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _unitScale = new THREE.Vector3(1, 1, 1);
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _localEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _col = new THREE.Color();
const _frostRimeColor = new THREE.Color(0x9be7ff);
const _wardRimColor = new THREE.Color(0xc4b5fd);
const _hitFlashColor = new THREE.Color(0xfff1d6);
const _wardShellColor = new THREE.Color(0xa78bfa);

const ARCHETYPE_SPECS: Record<EnemyArchetype, ArchetypeRenderSpec> = {
  [EnemyArchetype.GoblinSkirmisher]: {
    rigScale: 1.22,
    locomotion: 'scurry',
    isAerial: false,
    materials: {
      torso: 'hide',
      head: 'hide',
      armL: 'armor',
      armR: 'armor',
      legL: 'leather',
      legR: 'leather',
    },
    tints: {
      torso: 0x6f8752,
      head: 0x7c965c,
      armL: 0xd4d6ce,
      armR: 0xc8cbc2,
      legL: 0xb8a088,
      legR: 0xb8a088,
    },
    pivots: {
      legY: 0.24,
      torsoY: 0.44,
      armY: 0.56,
      headY: 0.65,
      headZ: 0.03,
      wardY: 0.5,
      wardRadius: 0.55,
    },
  },
  [EnemyArchetype.IroncladOrc]: {
    rigScale: 1.22,
    locomotion: 'march',
    isAerial: false,
    materials: {
      torso: 'armor',
      head: 'armor',
      armL: 'armor',
      armR: 'armor',
      legL: 'leather',
      legR: 'leather',
    },
    tints: {
      torso: 0xd4dce6,
      head: 0xc8d0da,
      armL: 0xe0e6ee,
      armR: 0xc2cbd6,
      legL: 0x9c8e82,
      legR: 0x9c8e82,
    },
    pivots: {
      legY: 0.24,
      torsoY: 0.48,
      armY: 0.62,
      headY: 0.72,
      headZ: 0.02,
      wardY: 0.58,
      wardRadius: 0.65,
    },
  },
  [EnemyArchetype.ArmoredSiegeTroll]: {
    rigScale: 1.45,
    locomotion: 'troll',
    isAerial: false,
    materials: {
      torso: 'armor',
      head: 'hide',
      armL: 'armor',
      armR: 'armor',
      legL: 'hide',
      legR: 'hide',
    },
    tints: {
      torso: 0xcfc4b8,
      head: 0x85786c,
      armL: 0xdcd4ca,
      armR: 0xc4b8ac,
      legL: 0x756a5e,
      legR: 0x756a5e,
    },
    pivots: {
      legY: 0.24,
      torsoY: 0.54,
      armY: 0.72,
      headY: 0.84,
      headZ: 0.04,
      wardY: 0.68,
      wardRadius: 0.82,
    },
  },
  [EnemyArchetype.WraithWardedCultist]: {
    rigScale: 1.18,
    locomotion: 'stalk',
    isAerial: false,
    materials: {
      torso: 'leather',
      head: 'leather',
      armL: 'leather',
      armR: 'armor',
      legL: 'leather',
      legR: 'leather',
    },
    tints: {
      torso: 0xa492dc,
      head: 0xb09ee8,
      armL: 0xb8a8ee,
      armR: 0xc4b8e8,
      legL: 0x8476b0,
      legR: 0x8476b0,
    },
    pivots: {
      legY: 0.24,
      torsoY: 0.48,
      armY: 0.64,
      headY: 0.74,
      headZ: 0.01,
      wardY: 0.62,
      wardRadius: 0.68,
    },
  },
  [EnemyArchetype.DarkShaman]: {
    rigScale: 1.2,
    locomotion: 'stalk',
    isAerial: false,
    materials: {
      torso: 'leather',
      head: 'leather',
      armL: 'leather',
      armR: 'hide',
      legL: 'leather',
      legR: 'leather',
    },
    tints: {
      torso: 0x6ab4a8,
      head: 0x7ec9bc,
      armL: 0x86d2c5,
      armR: 0x5c9c92,
      legL: 0x588a82,
      legR: 0x588a82,
    },
    pivots: {
      legY: 0.24,
      torsoY: 0.48,
      armY: 0.62,
      headY: 0.72,
      headZ: 0.02,
      wardY: 0.6,
      wardRadius: 0.68,
    },
  },
  [EnemyArchetype.FellWyvern]: {
    rigScale: 1.15,
    locomotion: 'wyvern',
    isAerial: true,
    materials: {
      torso: 'hide',
      head: 'hide',
      armL: 'leather',
      armR: 'leather',
      legL: 'hide',
      legR: 'hide',
    },
    tints: {
      torso: 0xb44840,
      head: 0xc4544c,
      armL: 0x9c3e38,
      armR: 0x9c3e38,
      legL: 0x8a3630,
      legR: 0x8a3630,
    },
    pivots: {
      legY: -0.08,
      torsoY: 0.0,
      armY: 0.04,
      headY: 0.06,
      headZ: 0.36,
      wardY: 0.05,
      wardRadius: 0.75,
    },
  },
  [EnemyArchetype.BroodSpider]: {
    rigScale: 1.1,
    locomotion: 'spider',
    isAerial: false,
    materials: {
      torso: 'hide',
      head: 'hide',
      armL: 'leather',
      armR: 'leather',
      legL: 'leather',
      legR: 'leather',
    },
    tints: {
      torso: 0x8e5ea8,
      head: 0xa46ec2,
      armL: 0x86689c,
      armR: 0x86689c,
      legL: 0x7c5e92,
      legR: 0x7c5e92,
    },
    pivots: {
      legY: 0.2,
      torsoY: 0.26,
      armY: 0.2,
      headY: 0.26,
      headZ: 0.3,
      wardY: 0.34,
      wardRadius: 0.75,
    },
  },
  [EnemyArchetype.Broodling]: {
    rigScale: 1.22,
    locomotion: 'spider',
    isAerial: false,
    materials: {
      torso: 'hide',
      head: 'hide',
      armL: 'leather',
      armR: 'leather',
      legL: 'leather',
      legR: 'leather',
    },
    tints: {
      torso: 0xb648b2,
      head: 0xc958c4,
      armL: 0x9e509c,
      armR: 0x9e509c,
      legL: 0x924890,
      legR: 0x924890,
    },
    pivots: {
      legY: 0.16,
      torsoY: 0.2,
      armY: 0.16,
      headY: 0.2,
      headZ: 0.26,
      wardY: 0.26,
      wardRadius: 0.55,
    },
  },
};

const ALL_ARCHETYPES: EnemyArchetype[] = [
  EnemyArchetype.GoblinSkirmisher,
  EnemyArchetype.IroncladOrc,
  EnemyArchetype.WraithWardedCultist,
  EnemyArchetype.FellWyvern,
  EnemyArchetype.BroodSpider,
  EnemyArchetype.Broodling,
  EnemyArchetype.DarkShaman,
  EnemyArchetype.ArmoredSiegeTroll,
];

export class EnemyInstancedRenderer {
  private rigs: Record<EnemyArchetype, EnemyPartRigs>;
  private pools = new Map<EnemyArchetype, ArchetypeMeshPool>();
  private poolList: ArchetypeMeshPool[] = [];
  private wardShellMesh: THREE.InstancedMesh;
  private wardShellGeo: THREE.BufferGeometry;
  private wardShellMat: THREE.MeshStandardMaterial;

  private ragdolls: RagdollSlot[] = [];
  private maxRagdolls = MAX_ACTIVE_RAGDOLLS;
  private elapsedTime = 0;

  constructor(scene: THREE.Scene, maxAnisotropy = 8) {
    this.rigs = buildAllEnemyPartRigs();
    const pbr = getTolkienPbrMaterials(PBR_TEX_SIZE, maxAnisotropy);

    const pickMaterial = (slot: MaterialSlot): THREE.MeshStandardMaterial => {
      if (slot === 'armor') return pbr.invaderArmor;
      if (slot === 'leather') return pbr.invaderLeather;
      return pbr.invaderHide;
    };

    const makeInstancedPart = (
      geo: THREE.BufferGeometry,
      mat: THREE.MeshStandardMaterial,
    ): THREE.InstancedMesh => {
      const m = new THREE.InstancedMesh(geo, mat, MAX_PER_ARCHETYPE);
      // Pre-warm instanceColor attribute so zero lazy allocations occur during combat
      _col.setHex(0xffffff);
      m.setColorAt(0, _col);
      m.count = 0;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      scene.add(m);
      return m;
    };

    for (let i = 0; i < ALL_ARCHETYPES.length; i++) {
      const arch = ALL_ARCHETYPES[i];
      const rig = this.rigs[arch];
      const spec = ARCHETYPE_SPECS[arch];
      const pool: ArchetypeMeshPool = {
        archetype: arch,
        torso: makeInstancedPart(rig.torso, pickMaterial(spec.materials.torso)),
        head: makeInstancedPart(rig.head, pickMaterial(spec.materials.head)),
        armL: makeInstancedPart(rig.armL, pickMaterial(spec.materials.armL)),
        armR: makeInstancedPart(rig.armR, pickMaterial(spec.materials.armR)),
        legL: makeInstancedPart(rig.legL, pickMaterial(spec.materials.legL)),
        legR: makeInstancedPart(rig.legR, pickMaterial(spec.materials.legR)),
        count: 0,
      };
      this.pools.set(arch, pool);
      this.poolList.push(pool);
    }

    // Shared translucent Dark Ward shell pool (at most 1 draw call for all warded units)
    this.wardShellGeo = new THREE.IcosahedronGeometry(1.0, 1);
    this.wardShellMat = new THREE.MeshStandardMaterial({
      color: 0xa78bfa,
      emissive: 0x7c3aed,
      emissiveIntensity: 0.85,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
      roughness: 0.2,
    });
    this.wardShellMesh = new THREE.InstancedMesh(
      this.wardShellGeo,
      this.wardShellMat,
      MAX_TOTAL_WARDED,
    );
    this.wardShellMesh.setColorAt(0, _wardShellColor);
    this.wardShellMesh.count = 0;
    this.wardShellMesh.castShadow = false;
    this.wardShellMesh.receiveShadow = false;
    this.wardShellMesh.frustumCulled = false;
    this.wardShellMesh.renderOrder = 5;
    scene.add(this.wardShellMesh);

    for (let i = 0; i < MAX_RAGDOLL_POOL; i++) {
      this.ragdolls.push({
        active: false,
        archetype: EnemyArchetype.GoblinSkirmisher,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        angVel: new THREE.Vector3(),
        age: 0,
        maxAge: 1.5,
        scale: 1,
        groundY: 0.15,
      });
    }
  }

  public setMaxRagdolls(max: number): void {
    this.maxRagdolls = Math.max(0, Math.min(MAX_RAGDOLL_POOL, max));
  }

  public clear(): void {
    for (let i = 0; i < this.ragdolls.length; i++) {
      this.ragdolls[i].active = false;
    }
    this.update([], 0);
  }

  public spawnKnockout(
    archetype: EnemyArchetype,
    position: THREE.Vector3,
    shotDir: THREE.Vector3,
    scale: number,
  ): void {
    if (this.maxRagdolls <= 0) return;

    let slot: RagdollSlot | undefined;
    let oldestIdx = 0;
    let oldestAge = -1;
    for (let i = 0; i < this.maxRagdolls; i++) {
      const r = this.ragdolls[i];
      if (!r.active) {
        slot = r;
        break;
      }
      if (r.age > oldestAge) {
        oldestAge = r.age;
        oldestIdx = i;
      }
    }
    if (!slot) {
      slot = this.ragdolls[oldestIdx];
    }

    const spec = ARCHETYPE_SPECS[archetype];
    const effScale = scale * spec.rigScale;
    slot.active = true;
    slot.archetype = archetype;
    slot.scale = scale;
    slot.groundY = spec.isAerial ? 0.16 : position.y;
    slot.pos.set(
      position.x,
      position.y + (spec.isAerial ? 0 : spec.pivots.torsoY * effScale),
      position.z,
    );

    _pos.copy(shotDir);
    _pos.y = 0;
    if (_pos.lengthSq() < 0.0001) {
      _pos.set(1, 0, 0);
    } else {
      _pos.normalize();
    }
    const impulse = spec.locomotion === 'troll' ? 2.6 : 4.4;
    slot.vel.set(_pos.x * impulse, spec.isAerial ? -0.8 : 2.9, _pos.z * impulse);
    slot.rot.set(0, Math.atan2(_pos.x, _pos.z), 0);
    slot.angVel.set(5.2, 2.8, -4.1);
    slot.age = 0;
    slot.maxAge = 1.55;
  }

  private applyPartTint(
    baseHex: number,
    chillRatio: number,
    hasWard: boolean,
    wardPulse: number,
    hitFlinch: number,
  ): THREE.Color {
    _col.setHex(baseHex);
    if (chillRatio > 0) {
      _col.lerp(_frostRimeColor, 0.54 * chillRatio);
    }
    if (hasWard) {
      _col.lerp(_wardRimColor, 0.22 + 0.1 * wardPulse);
    }
    if (hitFlinch > 0) {
      _col.lerp(_hitFlashColor, 0.65 * hitFlinch);
    }
    return _col;
  }

  private writePartMatrix(
    mesh: THREE.InstancedMesh,
    idx: number,
    wx: number,
    wy: number,
    wz: number,
    pitch: number,
    yaw: number,
    roll: number,
    sx: number,
    sy: number,
    sz: number,
  ): void {
    _pos.set(wx, wy, wz);
    _euler.set(pitch, yaw, roll, 'YXZ');
    _quat.setFromEuler(_euler);
    _scale.set(sx, sy, sz);
    _mat.compose(_pos, _quat, _scale);
    mesh.setMatrixAt(idx, _mat);
  }

  private writeRagdollPart(
    mesh: THREE.InstancedMesh,
    idx: number,
    ox: number,
    oy: number,
    oz: number,
    rx: number,
    ry: number,
    rz: number,
  ): void {
    _localPos.set(ox, oy, oz);
    _localEuler.set(rx, ry, rz, 'YXZ');
    _localQuat.setFromEuler(_localEuler);
    _localMat.compose(_localPos, _localQuat, _unitScale);
    _partMat.multiplyMatrices(_ragMat, _localMat);
    mesh.setMatrixAt(idx, _partMat);
  }

  public update(enemies: EnemyRenderSample[], dt: number): void {
    this.elapsedTime += dt;

    for (let p = 0; p < this.poolList.length; p++) {
      this.poolList[p].count = 0;
    }
    let wardCount = 0;

    // 1. Active Enemies (Procedural Articulated Locomotion)
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      const pool = this.pools.get(e.archetype);
      if (!pool || pool.count >= MAX_PER_ARCHETYPE) continue;

      const spec = ARCHETYPE_SPECS[e.archetype];
      const idx = pool.count++;
      const s = e.scale * spec.rigScale;
      const yaw = Math.atan2(e.heading.x, e.heading.z);
      const sinYaw = Math.sin(yaw);
      const cosYaw = Math.cos(yaw);

      const chillRatio = e.chillRatio ?? 0;
      const hasWard = e.hasWard ?? false;
      const hitFlinch = e.hitFlinch ?? 0;
      const turnLean = e.turnLean ?? 0;
      const stunned = e.stunned ?? false;
      const wardPulse = hasWard ? 0.5 + 0.5 * Math.sin(this.elapsedTime * 5.0 + e.id) : 0;

      // Hit-flinch physical recoil & squash/stretch
      const flinchPitch = -0.32 * hitFlinch;
      const stunRoll = stunned ? Math.sin(this.elapsedTime * 11.0 + e.id) * 0.09 : 0;
      const sx = s * (1 + 0.08 * hitFlinch);
      const sy = s * (1 - 0.07 * hitFlinch);
      const sz = s * (1 + 0.06 * hitFlinch);

      let legLPitch = 0;
      let legRPitch = 0;
      let legLRoll = 0;
      let legRRoll = 0;
      let armLPitch = 0;
      let armRPitch = 0;
      let armLRoll = 0;
      let armRRoll = 0;
      let torsoPitch = 0;
      let torsoRoll = turnLean + stunRoll;
      let torsoYawOff = 0;
      let headPitch = 0;
      let headYawOff = 0;
      let bobY = 0;

      const strideScale = stunned ? 0.08 : 1.0;

      if (spec.locomotion === 'scurry') {
        const p = e.phase * 1.45;
        const stride = Math.sin(p) * 0.78 * strideScale;
        bobY = Math.abs(Math.cos(p)) * 0.085 * s * strideScale;
        torsoPitch = 0.28 + Math.sin(p * 2) * 0.04 * strideScale;
        torsoRoll += Math.cos(p) * 0.09 * strideScale;
        legLPitch = -stride;
        legRPitch = stride;
        armLPitch = stride * 0.85 - 0.15;
        armRPitch = -stride * 0.85 - 0.15;
        headPitch = -0.14;
        headYawOff = Math.sin(p * 0.5) * 0.14 * strideScale;
      } else if (spec.locomotion === 'march') {
        const p = e.phase * 0.85;
        const stride = Math.sin(p) * 0.52 * strideScale;
        bobY = Math.abs(Math.cos(p)) * 0.045 * s * strideScale;
        torsoPitch = 0.1 + Math.sin(p * 2) * 0.025 * strideScale;
        torsoRoll += Math.cos(p) * 0.04 * strideScale;
        legLPitch = -stride;
        legRPitch = stride;
        armLPitch = stride * 0.78;
        armRPitch = -stride * 0.45 - 0.18;
        headPitch = -0.04;
      } else if (spec.locomotion === 'troll') {
        const p = e.phase * 0.58;
        const stride = Math.sin(p) * 0.44 * strideScale;
        bobY = Math.pow(Math.abs(Math.cos(p)), 0.7) * 0.075 * s * strideScale;
        torsoPitch = 0.18 + Math.sin(p * 2) * 0.03 * strideScale;
        torsoRoll += Math.cos(p) * 0.11 * strideScale;
        torsoYawOff = Math.sin(p) * 0.06 * strideScale;
        legLPitch = -stride;
        legRPitch = stride;
        armLPitch = stride * 0.72 - 0.12;
        armRPitch = -stride * 0.52 - 0.12;
        headPitch = -0.08;
      } else if (spec.locomotion === 'stalk') {
        const p = e.phase * 0.92;
        const stride = Math.sin(p) * 0.42 * strideScale;
        bobY = (0.025 + Math.sin(p * 2) * 0.025) * s * strideScale;
        torsoPitch = 0.08;
        torsoRoll += Math.cos(p) * 0.04 * strideScale;
        legLPitch = -stride;
        legRPitch = stride;
        armLPitch = stride * 0.36 - 0.14;
        armRPitch = -stride * 0.72;
      } else if (spec.locomotion === 'wyvern') {
        const p = e.phase * 1.65;
        const flap = Math.sin(p) * 0.54 * (stunned ? 0.35 : 1.0);
        bobY = -Math.cos(p) * 0.14 * s * (stunned ? 0.35 : 1.0);
        torsoPitch = Math.sin(p) * 0.1 * (stunned ? 0.35 : 1.0);
        torsoRoll = turnLean * 1.45 + stunRoll;
        armLRoll = flap;
        armRRoll = -flap;
        armLPitch = 0.06 * Math.cos(p);
        armRPitch = 0.06 * Math.cos(p);
        legLPitch = 0.12 + Math.sin(p) * 0.1;
        legRPitch = 0.12 + Math.sin(p) * 0.1;
        headPitch = -torsoPitch * 0.55;
      } else {
        // Spider / Broodling alternating arachnid scuttle
        const mult = e.archetype === EnemyArchetype.Broodling ? 1.85 : 1.35;
        const p = e.phase * mult;
        const swing = Math.sin(p) * 0.28 * strideScale;
        const lift = Math.cos(p) * 0.13 * strideScale;
        bobY = Math.abs(Math.sin(p * 2)) * 0.03 * s * strideScale;
        torsoPitch = Math.sin(p * 2) * 0.04 * strideScale;
        torsoRoll += Math.cos(p) * 0.05 * strideScale;
        // Front-left & rear-right step together; front-right & rear-left opposite
        armLPitch = swing;
        legRPitch = swing;
        armRPitch = -swing;
        legLPitch = -swing;
        armLRoll = Math.max(0, lift);
        legRRoll = -Math.max(0, lift);
        armRRoll = -Math.max(0, -lift);
        legLRoll = Math.max(0, -lift);
        headPitch = Math.sin(p * 2) * 0.06 * strideScale;
      }

      const piv = spec.pivots;
      const baseX = e.position.x;
      const baseY = e.position.y;
      const baseZ = e.position.z;

      // Head forward offset rotated into world XZ
      const headOffZ = piv.headZ * s;
      const headX = baseX + sinYaw * headOffZ;
      const headZ = baseZ + cosYaw * headOffZ;

      // Write matrices (all parts grounded flush to baseY)
      this.writePartMatrix(
        pool.torso,
        idx,
        baseX,
        baseY + piv.torsoY * s + bobY,
        baseZ,
        torsoPitch + flinchPitch,
        yaw + torsoYawOff,
        torsoRoll,
        sx,
        sy,
        sz,
      );
      this.writePartMatrix(
        pool.head,
        idx,
        headX,
        baseY + piv.headY * s + bobY,
        headZ,
        headPitch + flinchPitch * 0.8,
        yaw + headYawOff,
        torsoRoll * 0.65,
        sx,
        sy,
        sz,
      );
      this.writePartMatrix(
        pool.armL,
        idx,
        baseX,
        baseY + piv.armY * s + (spec.locomotion === 'spider' ? bobY * 0.2 : bobY),
        baseZ,
        armLPitch + flinchPitch * 0.6,
        yaw + torsoYawOff * 0.5,
        spec.isAerial ? armLRoll + torsoRoll * 0.45 : armLRoll + torsoRoll * 0.4 + 0.16 * hitFlinch,
        sx,
        sy,
        sz,
      );
      this.writePartMatrix(
        pool.armR,
        idx,
        baseX,
        baseY + piv.armY * s + (spec.locomotion === 'spider' ? bobY * 0.2 : bobY),
        baseZ,
        armRPitch + flinchPitch * 0.6,
        yaw + torsoYawOff * 0.5,
        spec.isAerial ? armRRoll + torsoRoll * 0.45 : armRRoll + torsoRoll * 0.4 - 0.16 * hitFlinch,
        sx,
        sy,
        sz,
      );
      this.writePartMatrix(
        pool.legL,
        idx,
        baseX,
        baseY + piv.legY * s + (spec.isAerial ? bobY : 0),
        baseZ,
        legLPitch,
        yaw,
        legLRoll + (spec.isAerial ? torsoRoll * 0.5 : 0),
        sx,
        sy,
        sz,
      );
      this.writePartMatrix(
        pool.legR,
        idx,
        baseX,
        baseY + piv.legY * s + (spec.isAerial ? bobY : 0),
        baseZ,
        legRPitch,
        yaw,
        legRRoll + (spec.isAerial ? torsoRoll * 0.5 : 0),
        sx,
        sy,
        sz,
      );

      // Apply per-part tints + Chilled frost-rime + Dark Ward cue + hit-flinch
      pool.torso.setColorAt(
        idx,
        this.applyPartTint(spec.tints.torso, chillRatio, hasWard, wardPulse, hitFlinch),
      );
      pool.head.setColorAt(
        idx,
        this.applyPartTint(spec.tints.head, chillRatio, hasWard, wardPulse, hitFlinch),
      );
      pool.armL.setColorAt(
        idx,
        this.applyPartTint(spec.tints.armL, chillRatio, hasWard, wardPulse, hitFlinch),
      );
      pool.armR.setColorAt(
        idx,
        this.applyPartTint(spec.tints.armR, chillRatio, hasWard, wardPulse, hitFlinch),
      );
      pool.legL.setColorAt(
        idx,
        this.applyPartTint(spec.tints.legL, chillRatio, hasWard, wardPulse, hitFlinch),
      );
      pool.legR.setColorAt(
        idx,
        this.applyPartTint(spec.tints.legR, chillRatio, hasWard, wardPulse, hitFlinch),
      );

      // Dark Ward arcane rim shell
      if (hasWard && wardCount < MAX_TOTAL_WARDED) {
        const wr = piv.wardRadius * s * (1 + 0.045 * Math.sin(this.elapsedTime * 5.5 + e.id));
        _pos.set(baseX, baseY + piv.wardY * s + bobY, baseZ);
        _euler.set(0.25, yaw + this.elapsedTime * 0.9, 0.15, 'YXZ');
        _quat.setFromEuler(_euler);
        _scale.set(wr, wr * 1.15, wr);
        _mat.compose(_pos, _quat, _scale);
        this.wardShellMesh.setMatrixAt(wardCount, _mat);
        _col.copy(_wardShellColor);
        if (chillRatio > 0) _col.lerp(_frostRimeColor, 0.25 * chillRatio);
        this.wardShellMesh.setColorAt(wardCount, _col);
        wardCount++;
      }
    }

    // 2. Pooled Articulated 3D Death Knockouts
    for (let i = 0; i < this.maxRagdolls; i++) {
      const r = this.ragdolls[i];
      if (!r.active) continue;
      const pool = this.pools.get(r.archetype);
      if (!pool || pool.count >= MAX_PER_ARCHETYPE) continue;

      r.age += dt;
      if (r.age >= r.maxAge) {
        r.active = false;
        continue;
      }

      const spec = ARCHETYPE_SPECS[r.archetype];
      const effScale = r.scale * spec.rigScale;
      const restY = r.groundY + 0.18 * effScale;

      r.vel.y -= 15.5 * dt;
      r.pos.addScaledVector(r.vel, dt);
      if (r.pos.y <= restY) {
        r.pos.y = restY;
        if (r.vel.y < -2.0) {
          r.vel.y = -r.vel.y * 0.28;
        } else {
          r.vel.y = 0;
        }
        const drag = Math.pow(0.06, dt);
        r.vel.x *= drag;
        r.vel.z *= drag;
        r.angVel.multiplyScalar(drag);
      }
      r.rot.x += r.angVel.x * dt;
      r.rot.y += r.angVel.y * dt;
      r.rot.z += r.angVel.z * dt;

      const sink = r.age > 1.05 ? Math.max(0.01, 1.0 - (r.age - 1.05) / 0.5) : 1.0;
      const ragScale = effScale * sink;
      _scale.set(ragScale, ragScale, ragScale);
      _quat.setFromEuler(r.rot);
      _ragMat.compose(r.pos, _quat, _scale);

      const idx = pool.count++;
      const piv = spec.pivots;
      const tY = piv.torsoY;

      // Compose coherent articulated corpse with splayed limbs
      this.writeRagdollPart(pool.torso, idx, 0, 0, 0, 0, 0, 0);
      this.writeRagdollPart(pool.head, idx, 0, piv.headY - tY, piv.headZ, -0.35, 0.25, 0.15);
      this.writeRagdollPart(pool.armL, idx, 0, piv.armY - tY, 0, -0.65, 0, 0.45);
      this.writeRagdollPart(pool.armR, idx, 0, piv.armY - tY, 0, 0.55, 0, -0.45);
      this.writeRagdollPart(pool.legL, idx, 0, piv.legY - tY, 0, 0.48, 0, 0.22);
      this.writeRagdollPart(pool.legR, idx, 0, piv.legY - tY, 0, -0.52, 0, -0.22);

      // Darken fallen corpses slightly
      _col.setHex(spec.tints.torso).multiplyScalar(0.75);
      pool.torso.setColorAt(idx, _col);
      _col.setHex(spec.tints.head).multiplyScalar(0.75);
      pool.head.setColorAt(idx, _col);
      _col.setHex(spec.tints.armL).multiplyScalar(0.75);
      pool.armL.setColorAt(idx, _col);
      _col.setHex(spec.tints.armR).multiplyScalar(0.75);
      pool.armR.setColorAt(idx, _col);
      _col.setHex(spec.tints.legL).multiplyScalar(0.75);
      pool.legL.setColorAt(idx, _col);
      _col.setHex(spec.tints.legR).multiplyScalar(0.75);
      pool.legR.setColorAt(idx, _col);
    }

    // 3. Commit instance counts and dirty flags (zero draw calls for unused archetypes)
    for (let p = 0; p < this.poolList.length; p++) {
      const pool = this.poolList[p];
      const c = pool.count;
      pool.torso.count = c;
      pool.head.count = c;
      pool.armL.count = c;
      pool.armR.count = c;
      pool.legL.count = c;
      pool.legR.count = c;
      if (c > 0) {
        pool.torso.instanceMatrix.needsUpdate = true;
        pool.head.instanceMatrix.needsUpdate = true;
        pool.armL.instanceMatrix.needsUpdate = true;
        pool.armR.instanceMatrix.needsUpdate = true;
        pool.legL.instanceMatrix.needsUpdate = true;
        pool.legR.instanceMatrix.needsUpdate = true;
        if (pool.torso.instanceColor) pool.torso.instanceColor.needsUpdate = true;
        if (pool.head.instanceColor) pool.head.instanceColor.needsUpdate = true;
        if (pool.armL.instanceColor) pool.armL.instanceColor.needsUpdate = true;
        if (pool.armR.instanceColor) pool.armR.instanceColor.needsUpdate = true;
        if (pool.legL.instanceColor) pool.legL.instanceColor.needsUpdate = true;
        if (pool.legR.instanceColor) pool.legR.instanceColor.needsUpdate = true;
      }
    }

    this.wardShellMesh.count = wardCount;
    if (wardCount > 0) {
      this.wardShellMesh.instanceMatrix.needsUpdate = true;
      if (this.wardShellMesh.instanceColor) this.wardShellMesh.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    for (let p = 0; p < this.poolList.length; p++) {
      const pool = this.poolList[p];
      const parts = [pool.torso, pool.head, pool.armL, pool.armR, pool.legL, pool.legR];
      for (let i = 0; i < parts.length; i++) {
        parts[i].parent?.remove(parts[i]);
        parts[i].dispose();
      }
    }
    this.wardShellMesh.parent?.remove(this.wardShellMesh);
    this.wardShellMesh.dispose();
    this.wardShellGeo.dispose();
    this.wardShellMat.dispose();
    disposeEnemyPartRigs(this.rigs);
  }
}
