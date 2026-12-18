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
  movementWeight?: number;
  posture?: number;
  chillRatio?: number;
  hasWard?: boolean;
  wardRatio?: number;
  hitFlinch?: number;
  flash?: number;
  hitZone?: 'head' | 'torso' | 'legs';
  turnLean?: number;
  stunned?: boolean;
  armorShed?: boolean;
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
const _frostRimeColor = new THREE.Color(0xb2f0ff);
const _wardRimColor = new THREE.Color(0xc4b5fd);
const _hitFlashColor = new THREE.Color(0xff2b2b);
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
  private knockoutSeq = 0;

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
        rot: new THREE.Euler(0, 0, 0, 'YXZ'),
        angVel: new THREE.Vector3(),
        age: 0,
        maxAge: 1.55,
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

    let impulse = 4.5;
    let upwardPop = 3.2;
    if (spec.locomotion === 'troll') {
      impulse = 2.9;
      upwardPop = 2.4;
    } else if (spec.locomotion === 'march') {
      impulse = 3.9;
      upwardPop = 2.9;
    } else if (spec.locomotion === 'stalk') {
      impulse = 4.2;
      upwardPop = 3.1;
    } else if (spec.locomotion === 'wyvern') {
      impulse = 4.5;
      upwardPop = -0.6;
    } else {
      impulse = 4.8;
      upwardPop = 3.35;
    }

    const seq = this.knockoutSeq++;
    const sideSign = (seq & 1) === 0 ? 1 : -1;
    const spinSign = (seq & 2) === 0 ? 1 : -1;

    slot.vel.set(_pos.x * impulse, upwardPop, _pos.z * impulse);
    slot.rot.set(0, Math.atan2(_pos.x, _pos.z), 0, 'YXZ');
    slot.angVel.set(
      -(5.4 + (seq % 3) * 0.9),
      spinSign * (2.6 + (seq % 4) * 0.45),
      sideSign * (3.5 + (seq % 3) * 0.65),
    );
    slot.age = 0;
    slot.maxAge = 1.55;
  }

  private applyPartTint(
    baseHex: number,
    chillRatio: number,
    hasWard: boolean,
    wardPulse: number,
    flashRatio: number,
  ): THREE.Color {
    _col.setHex(baseHex);
    if (chillRatio > 0) {
      _col.lerp(_frostRimeColor, 0.6 * chillRatio);
    }
    if (hasWard) {
      _col.lerp(_wardRimColor, 0.2 + 0.12 * wardPulse);
    }
    if (flashRatio > 0) {
      _col.lerp(_hitFlashColor, 0.78 * flashRatio);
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
    const stepDt = Math.min(Math.max(dt, 0), 0.1);
    this.elapsedTime += stepDt;

    for (let p = 0; p < this.poolList.length; p++) {
      this.poolList[p].count = 0;
    }
    let wardCount = 0;

    // 1. Active Enemies (Procedural Articulated Locomotion & Combat Reactions)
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

      const chillRatio = Math.max(0, Math.min(1, e.chillRatio ?? 0));
      const hasWard = e.hasWard ?? false;
      const wardRatio = Math.max(0, Math.min(1, e.wardRatio ?? 1));
      const hitFlinch = Math.max(0, Math.min(1, e.hitFlinch ?? 0));
      const flash = Math.max(0, Math.min(1, e.flash ?? 0));
      const movementWeight = Math.max(0, Math.min(1.35, e.movementWeight ?? 1));
      const posture = Math.max(0, Math.min(3, e.posture ?? 0));
      const hitZone = e.hitZone ?? 'torso';
      const rawTurnLean = Math.max(-0.42, Math.min(0.42, e.turnLean ?? 0));
      const bankLean = -rawTurnLean * (1.0 - 0.18 * Math.abs(rawTurnLean));
      const stunned = e.stunned ?? false;
      const armorShed = e.armorShed ?? false;
      const wardPulse = hasWard ? 0.5 + 0.5 * Math.sin(this.elapsedTime * 5.2 + e.id) : 0;

      // Combat & Status Reactions
      const flinchDir = (e.id & 1) === 0 ? 1 : -1;
      const flinchPitch = -0.36 * hitFlinch;
      const flinchTwist = flinchDir * 0.24 * hitFlinch;
      const flinchRoll = -flinchDir * 0.11 * hitFlinch;
      const headImpact = hitZone === 'head' ? -0.52 * hitFlinch : 0;
      const legImpact = hitZone === 'legs' ? hitFlinch : 0;

      const shiverRoll =
        chillRatio > 0 ? Math.sin(this.elapsedTime * 34.0 + e.id * 2.13) * 0.032 * chillRatio : 0;
      const shiverYaw =
        chillRatio > 0 ? Math.cos(this.elapsedTime * 29.0 + e.id * 1.37) * 0.025 * chillRatio : 0;

      const stunSwayRoll = stunned ? Math.sin(this.elapsedTime * 4.6 + e.id * 1.7) * 0.22 : 0;
      const stunSwayPitch = stunned ? 0.18 + Math.sin(this.elapsedTime * 3.1 + e.id) * 0.075 : 0;
      const stunSwayYaw = stunned ? Math.sin(this.elapsedTime * 2.8 + e.id * 0.9) * 0.16 : 0;
      const stunHeadPitch = stunned ? 0.34 + Math.sin(this.elapsedTime * 4.1 + e.id) * 0.065 : 0;
      const stunHeadRoll = stunned ? Math.sin(this.elapsedTime * 4.6 + e.id * 1.7 + 0.75) * 0.28 : 0;
      const stunArmDroop = stunned ? 0.26 : 0;

      const sx = s * (1 + 0.08 * hitFlinch);
      const sy = s * (1 - 0.07 * hitFlinch);
      const sz = s * (1 + 0.06 * hitFlinch);

      let legLPitch = 0;
      let legRPitch = 0;
      let legLRoll = 0;
      let legRRoll = 0;
      let legLYawOff = 0;
      let legRYawOff = 0;
      let legLLiftY = 0;
      let legRLiftY = 0;

      let armLPitch = 0;
      let armRPitch = 0;
      let armLRoll = 0;
      let armRRoll = 0;
      let armLYawOff = 0;
      let armRYawOff = 0;
      let armBobFactor = 0.85;

      let torsoPitch = 0;
      let torsoRoll = 0;
      let torsoYawOff = 0;
      let headPitch = 0;
      let headRoll = 0;
      let headYawOff = 0;
      let bobY = 0;

      const strideScale =
        (stunned ? 0.08 : 0.65 + 0.35 * movementWeight) * (armorShed ? 1.12 : 1);

      if (spec.locomotion === 'scurry') {
        const p = e.phase * 1.48;
        const s1 = Math.sin(p);
        const c1 = Math.cos(p);
        const s2 = Math.sin(p * 2);
        const strideL = (s1 + 0.2 * s2) * 0.78 * strideScale;
        const strideR = (s1 - 0.2 * s2) * 0.78 * strideScale;
        const pitchBob = s2 * 0.055 * strideScale;

        bobY = Math.pow(Math.abs(c1), 0.72) * 0.085 * s * strideScale;
        torsoPitch = 0.28 + pitchBob;
        torsoYawOff = s1 * 0.13 * strideScale;
        torsoRoll = bankLean * 1.1 + c1 * 0.095 * strideScale;

        legLPitch = -strideL;
        legRPitch = strideR;
        legLLiftY = Math.pow(Math.max(0, c1), 0.75) * 0.032 * s * strideScale;
        legRLiftY = Math.pow(Math.max(0, -c1), 0.75) * 0.032 * s * strideScale;
        legLYawOff = -torsoYawOff * 0.25;
        legRYawOff = -torsoYawOff * 0.25;

        armLPitch = strideR * 0.86 - 0.16;
        armRPitch = -strideL * 0.86 - 0.16;
        armLYawOff = torsoYawOff * 0.55;
        armRYawOff = torsoYawOff * 0.55;
        armBobFactor = 0.8;

        headPitch = -0.16 - pitchBob * 0.65;
        headYawOff = -torsoYawOff * 0.75 + Math.sin(p * 0.5) * 0.08 * strideScale;
        headRoll = torsoRoll * 0.45;
      } else if (spec.locomotion === 'march') {
        const p = e.phase * 0.88;
        const s1 = Math.sin(p);
        const c1 = Math.cos(p);
        const s2 = Math.sin(p * 2);
        const strideL = (s1 + 0.18 * s2) * 0.54 * strideScale;
        const strideR = (s1 - 0.18 * s2) * 0.54 * strideScale;
        const pitchBob = s2 * 0.03 * strideScale;

        bobY = Math.pow(Math.abs(c1), 0.62) * 0.05 * s * strideScale;
        torsoPitch = 0.11 + pitchBob;
        torsoYawOff = s1 * 0.085 * strideScale;
        torsoRoll = bankLean * 0.72 + c1 * 0.045 * strideScale;

        legLPitch = -strideL;
        legRPitch = strideR;
        legLLiftY = Math.pow(Math.max(0, c1), 0.7) * 0.032 * s * strideScale;
        legRLiftY = Math.pow(Math.max(0, -c1), 0.7) * 0.032 * s * strideScale;
        legLYawOff = -torsoYawOff * 0.25;
        legRYawOff = -torsoYawOff * 0.25;

        armLPitch = strideR * 0.78;
        armRPitch = -strideL * 0.4 - 0.2;
        armLYawOff = torsoYawOff * 0.5;
        armRYawOff = torsoYawOff * 0.35;
        armBobFactor = 0.82;

        headPitch = -0.05 - pitchBob * 0.65;
        headYawOff = -torsoYawOff * 0.7;
        headRoll = torsoRoll * 0.42;
      } else if (spec.locomotion === 'troll') {
        const p = e.phase * 0.58;
        const s1 = Math.sin(p);
        const c1 = Math.cos(p);
        const s2 = Math.sin(p * 2);
        const strideL = (s1 + 0.24 * s2) * 0.45 * strideScale;
        const strideR = (s1 - 0.24 * s2) * 0.45 * strideScale;
        const pitchBob = s2 * 0.04 * strideScale;

        bobY = Math.pow(Math.abs(c1), 0.52) * 0.085 * s * strideScale;
        torsoPitch = 0.18 + pitchBob;
        torsoYawOff = s1 * 0.11 * strideScale;
        torsoRoll = bankLean * 0.62 + c1 * 0.12 * strideScale;

        legLPitch = -strideL;
        legRPitch = strideR;
        legLLiftY = Math.pow(Math.max(0, c1), 0.65) * 0.042 * s * strideScale;
        legRLiftY = Math.pow(Math.max(0, -c1), 0.65) * 0.042 * s * strideScale;
        legLYawOff = -torsoYawOff * 0.3;
        legRYawOff = -torsoYawOff * 0.3;

        // Heavy maul & buckler lag behind torso swing
        const armLag = Math.sin(p - 0.28) * 0.45 * strideScale;
        armLPitch = armLag * 0.74 - 0.12;
        armRPitch = -armLag * 0.52 - 0.12;
        armLYawOff = torsoYawOff * 0.45;
        armRYawOff = torsoYawOff * 0.4;
        armBobFactor = 0.74;

        headPitch = -0.09 - pitchBob * 0.65;
        headYawOff = -torsoYawOff * 0.65;
        headRoll = torsoRoll * 0.4;
      } else if (spec.locomotion === 'stalk') {
        const p = e.phase * 0.94;
        const s1 = Math.sin(p);
        const c1 = Math.cos(p);
        const s2 = Math.sin(p * 2);
        const c2 = Math.cos(p * 2);
        const strideL = (s1 + 0.15 * s2) * 0.43 * strideScale;
        const strideR = (s1 - 0.15 * s2) * 0.43 * strideScale;
        const pitchBob = s2 * 0.022 * strideScale;

        bobY = (0.02 + 0.028 * (0.5 * (1 + c2))) * s * strideScale;
        torsoPitch = 0.08 + pitchBob;
        torsoYawOff = s1 * 0.075 * strideScale;
        torsoRoll = bankLean * 0.85 + c1 * 0.042 * strideScale;

        legLPitch = -strideL;
        legRPitch = strideR;
        legLLiftY = Math.pow(Math.max(0, c1), 0.75) * 0.024 * s * strideScale;
        legRLiftY = Math.pow(Math.max(0, -c1), 0.75) * 0.024 * s * strideScale;
        legLYawOff = -torsoYawOff * 0.22;
        legRYawOff = -torsoYawOff * 0.22;

        armLPitch = strideR * 0.34 - 0.15;
        armRPitch = -strideL * 0.72;
        armLYawOff = torsoYawOff * 0.4;
        armRYawOff = torsoYawOff * 0.55;
        armBobFactor = 0.85;

        headPitch = -0.03 - pitchBob * 0.7;
        headYawOff = -torsoYawOff * 0.8;
        headRoll = torsoRoll * 0.4;
      } else if (spec.locomotion === 'wyvern') {
        const p = e.phase * 1.65;
        const wingScale = stunned ? 0.35 : 1.0;
        const flap = (Math.sin(p) + 0.24 * Math.sin(p * 2)) * 0.52 * wingScale;

        bobY = (-Math.cos(p) * 0.14 - 0.032 * Math.cos(p * 2)) * s * wingScale;
        torsoPitch = Math.sin(p - 0.22) * 0.11 * wingScale;
        torsoYawOff = Math.sin(p * 0.5) * 0.045 * wingScale;
        torsoRoll = bankLean * 1.65;

        armLRoll = flap;
        armRRoll = -flap;
        armLPitch = 0.07 * Math.cos(p) * wingScale;
        armRPitch = 0.07 * Math.cos(p) * wingScale;
        armLYawOff = torsoYawOff * 0.5;
        armRYawOff = torsoYawOff * 0.5;
        armBobFactor = 1.0;

        legLPitch = 0.14 + Math.sin(p - 0.35) * 0.1 * wingScale;
        legRPitch = 0.14 + Math.sin(p - 0.35) * 0.1 * wingScale;
        legLYawOff = torsoYawOff * 0.4;
        legRYawOff = torsoYawOff * 0.4;

        headPitch = -torsoPitch * 0.68;
        headYawOff = -torsoYawOff * 0.82;
        headRoll = torsoRoll * 0.38;
      } else {
        // Spider / Broodling alternating arachnid scuttle
        const mult = e.archetype === EnemyArchetype.Broodling ? 1.85 : 1.35;
        const p = e.phase * mult;
        const s1 = Math.sin(p);
        const c1 = Math.cos(p);
        const s2 = Math.sin(p * 2);
        const swingA = (s1 + 0.2 * s2) * 0.26 * strideScale;
        const swingB = (-s1 + 0.2 * s2) * 0.26 * strideScale;
        const lift = c1 * 0.15 * strideScale;

        bobY = Math.pow(Math.abs(s2), 0.72) * 0.034 * s * strideScale;
        torsoPitch = s2 * 0.045 * strideScale;
        torsoYawOff = s1 * 0.075 * strideScale;
        torsoRoll = bankLean * 0.9 + c1 * 0.055 * strideScale;

        // Front-left & rear-right step together; front-right & rear-left opposite
        armLPitch = swingA;
        legRPitch = swingA;
        armRPitch = swingB;
        legLPitch = swingB;

        armLYawOff = -swingA * 0.85;
        legRYawOff = swingA * 0.85;
        armRYawOff = swingB * 0.85;
        legLYawOff = -swingB * 0.85;

        armLRoll = Math.max(0, lift);
        legRRoll = -Math.max(0, lift);
        armRRoll = -Math.max(0, -lift);
        legLRoll = Math.max(0, -lift);
        armBobFactor = 0.22;

        headPitch = -torsoPitch * 0.55;
        headYawOff = -torsoYawOff * 0.75;
        headRoll = torsoRoll * 0.45;
      }

      const kneelWeight = Math.max(0, Math.min(1, posture - 1));
      const crawlWeight = Math.max(0, Math.min(1, posture - 2));
      const torsoDrop = s * (0.14 * kneelWeight + 0.22 * crawlWeight);
      torsoPitch += 0.2 * kneelWeight + 0.55 * crawlWeight;
      headPitch -= 0.1 * kneelWeight + 0.18 * crawlWeight;
      armLPitch += 0.15 * kneelWeight + 0.42 * crawlWeight;
      armRPitch += 0.15 * kneelWeight + 0.42 * crawlWeight;
      legLPitch += 0.34 * kneelWeight + 0.56 * crawlWeight + 0.58 * legImpact;
      legRPitch += 0.3 * kneelWeight + 0.62 * crawlWeight + 0.42 * legImpact;

      // Combine locomotion with combat/status reactions
      const finalTorsoPitch = torsoPitch + flinchPitch + stunSwayPitch;
      const finalTorsoYaw = yaw + torsoYawOff + flinchTwist + shiverYaw + stunSwayYaw;
      const finalTorsoRoll = torsoRoll + flinchRoll + shiverRoll + stunSwayRoll;

      const finalHeadPitch = headPitch + flinchPitch * 0.55 + headImpact + stunHeadPitch;
      const finalHeadYaw = yaw + headYawOff - flinchTwist * 0.45 + shiverYaw * 1.2 + stunSwayYaw * 0.7;
      const finalHeadRoll = headRoll + flinchRoll * 0.65 + shiverRoll * 1.25 + stunHeadRoll;

      const armRollCarry = spec.isAerial ? finalTorsoRoll * 0.45 : finalTorsoRoll * 0.35;
      const armPitchFlair = flinchPitch * 0.65 + stunArmDroop;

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
        baseY + piv.torsoY * s + bobY - torsoDrop,
        baseZ,
        finalTorsoPitch,
        finalTorsoYaw,
        finalTorsoRoll,
        sx,
        sy,
        sz,
      );
      this.writePartMatrix(
        pool.head,
        idx,
        headX,
        baseY + piv.headY * s + bobY - torsoDrop * 0.7,
        headZ,
        finalHeadPitch,
        finalHeadYaw,
        finalHeadRoll,
        sx,
        sy,
        sz,
      );
      this.writePartMatrix(
        pool.armL,
        idx,
        baseX,
        baseY + piv.armY * s + bobY * armBobFactor - torsoDrop * 0.45,
        baseZ,
        armLPitch + armPitchFlair,
        yaw + armLYawOff + flinchTwist * 0.55 + stunSwayYaw * 0.5,
        armLRoll + armRollCarry + 0.18 * hitFlinch + shiverRoll * 0.9,
        sx,
        sy,
        sz,
      );
      this.writePartMatrix(
        pool.armR,
        idx,
        baseX,
        baseY + piv.armY * s + bobY * armBobFactor - torsoDrop * 0.45,
        baseZ,
        armRPitch + armPitchFlair,
        yaw + armRYawOff + flinchTwist * 0.55 + stunSwayYaw * 0.5,
        armRRoll + armRollCarry - 0.18 * hitFlinch - shiverRoll * 0.9,
        sx,
        sy,
        sz,
      );
      this.writePartMatrix(
        pool.legL,
        idx,
        baseX,
        baseY + piv.legY * s + (spec.isAerial ? bobY : legLLiftY),
        baseZ,
        legLPitch,
        yaw + legLYawOff,
        legLRoll + (spec.isAerial ? finalTorsoRoll * 0.5 : 0),
        sx,
        sy,
        sz,
      );
      this.writePartMatrix(
        pool.legR,
        idx,
        baseX,
        baseY + piv.legY * s + (spec.isAerial ? bobY : legRLiftY),
        baseZ,
        legRPitch,
        yaw + legRYawOff,
        legRRoll + (spec.isAerial ? finalTorsoRoll * 0.5 : 0),
        sx,
        sy,
        sz,
      );

      // Rebuild every part tint from its archetype base so expired flashes cannot stick.
      pool.torso.setColorAt(
        idx,
        this.applyPartTint(spec.tints.torso, chillRatio, hasWard, wardPulse, flash),
      );
      pool.head.setColorAt(
        idx,
        this.applyPartTint(spec.tints.head, chillRatio, hasWard, wardPulse, flash),
      );
      pool.armL.setColorAt(
        idx,
        this.applyPartTint(spec.tints.armL, chillRatio, hasWard, wardPulse, flash),
      );
      pool.armR.setColorAt(
        idx,
        this.applyPartTint(spec.tints.armR, chillRatio, hasWard, wardPulse, flash),
      );
      pool.legL.setColorAt(
        idx,
        this.applyPartTint(spec.tints.legL, chillRatio, hasWard, wardPulse, flash),
      );
      pool.legR.setColorAt(
        idx,
        this.applyPartTint(spec.tints.legR, chillRatio, hasWard, wardPulse, flash),
      );

      // Dark Ward arcane rim shell with subtle pulsing scale & strength modulation
      if (hasWard && wardCount < MAX_TOTAL_WARDED) {
        const wr =
          piv.wardRadius *
          s *
          (0.93 + 0.07 * wardRatio) *
          (0.97 + 0.06 * wardPulse);
        _pos.set(baseX, baseY + piv.wardY * s + bobY, baseZ);
        _euler.set(0.25, yaw + this.elapsedTime * 0.95, 0.15, 'YXZ');
        _quat.setFromEuler(_euler);
        _scale.set(wr, wr * 1.15, wr);
        _mat.compose(_pos, _quat, _scale);
        this.wardShellMesh.setMatrixAt(wardCount, _mat);
        _col.copy(_wardShellColor).multiplyScalar(0.75 + 0.35 * wardRatio + 0.12 * wardPulse);
        if (chillRatio > 0) _col.lerp(_frostRimeColor, 0.28 * chillRatio);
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

      r.age += stepDt;
      if (r.age >= r.maxAge) {
        r.active = false;
        continue;
      }

      const spec = ARCHETYPE_SPECS[r.archetype];
      const effScale = r.scale * spec.rigScale;
      const restY = r.groundY + 0.18 * effScale;

      r.vel.y -= 16.5 * stepDt;
      r.pos.addScaledVector(r.vel, stepDt);
      if (r.pos.y <= restY) {
        r.pos.y = restY;
        if (r.vel.y < -1.1) {
          r.vel.y = -r.vel.y * 0.38;
          r.vel.x *= 0.68;
          r.vel.z *= 0.68;
          r.angVel.multiplyScalar(0.58);
        } else {
          r.vel.y = 0;
          const slideDrag = Math.pow(0.035, stepDt);
          r.vel.x *= slideDrag;
          r.vel.z *= slideDrag;
          r.angVel.multiplyScalar(Math.pow(0.02, stepDt));
        }
      }
      r.rot.x += r.angVel.x * stepDt;
      r.rot.y += r.angVel.y * stepDt;
      r.rot.z += r.angVel.z * stepDt;

      const fadeStart = Math.max(0, r.maxAge - 0.5);
      let fade = 1.0;
      if (r.age > fadeStart) {
        const t = Math.min(1, (r.age - fadeStart) / 0.5);
        fade = 1.0 - t * t * (3.0 - 2.0 * t);
      }
      const ragScale = effScale * Math.max(0.005, fade);
      _pos.set(r.pos.x, r.pos.y - (1.0 - fade) * 0.24 * effScale, r.pos.z);
      _scale.set(ragScale, ragScale, ragScale);
      _quat.setFromEuler(r.rot);
      _ragMat.compose(_pos, _quat, _scale);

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

      // Darken & fade fallen corpses smoothly
      const corpseShade = 0.75 * (0.45 + 0.55 * fade);
      _col.setHex(spec.tints.torso).multiplyScalar(corpseShade);
      pool.torso.setColorAt(idx, _col);
      _col.setHex(spec.tints.head).multiplyScalar(corpseShade);
      pool.head.setColorAt(idx, _col);
      _col.setHex(spec.tints.armL).multiplyScalar(corpseShade);
      pool.armL.setColorAt(idx, _col);
      _col.setHex(spec.tints.armR).multiplyScalar(corpseShade);
      pool.armR.setColorAt(idx, _col);
      _col.setHex(spec.tints.legL).multiplyScalar(corpseShade);
      pool.legL.setColorAt(idx, _col);
      _col.setHex(spec.tints.legR).multiplyScalar(corpseShade);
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
      this.wardShellMat.opacity = 0.21 + 0.07 * Math.sin(this.elapsedTime * 3.8);
      this.wardShellMesh.instanceMatrix.needsUpdate = true;
      if (this.wardShellMesh.instanceColor) this.wardShellMesh.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    for (let p = 0; p < this.poolList.length; p++) {
      const pool = this.poolList[p];
      pool.torso.parent?.remove(pool.torso);
      pool.torso.dispose();
      pool.head.parent?.remove(pool.head);
      pool.head.dispose();
      pool.armL.parent?.remove(pool.armL);
      pool.armL.dispose();
      pool.armR.parent?.remove(pool.armR);
      pool.armR.dispose();
      pool.legL.parent?.remove(pool.legL);
      pool.legL.dispose();
      pool.legR.parent?.remove(pool.legR);
      pool.legR.dispose();
    }
    this.pools.clear();
    this.poolList.length = 0;
    for (let i = 0; i < this.ragdolls.length; i++) {
      this.ragdolls[i].active = false;
    }
    this.wardShellMesh.parent?.remove(this.wardShellMesh);
    this.wardShellMesh.dispose();
    this.wardShellGeo.dispose();
    this.wardShellMat.dispose();
    disposeEnemyPartRigs(this.rigs);
  }
}
