import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ENEMY_CONFIGS } from '../configs';
import { EnemyArchetype } from '../types';
import { BoneName, IntruderRig, LocomotionState } from './types';

export const BONE_ORDER: readonly BoneName[] = [
  'root',
  'pelvis',
  'spine',
  'chest',
  'head',
  'hipL',
  'kneeL',
  'footL',
  'hipR',
  'kneeR',
  'footR',
  'shoulderL',
  'elbowL',
  'handL',
  'shoulderR',
  'elbowR',
  'handR',
] as const;

const BONE_INDEX: Record<BoneName, number> = {
  root: 0,
  pelvis: 1,
  spine: 2,
  chest: 3,
  head: 4,
  hipL: 5,
  kneeL: 6,
  footL: 7,
  hipR: 8,
  kneeR: 9,
  footR: 10,
  shoulderL: 11,
  elbowL: 12,
  handL: 13,
  shoulderR: 14,
  elbowR: 15,
  handR: 16,
};

const BONE_PARENT: Record<BoneName, BoneName | null> = {
  root: null,
  pelvis: 'root',
  spine: 'pelvis',
  chest: 'spine',
  head: 'chest',
  hipL: 'pelvis',
  kneeL: 'hipL',
  footL: 'kneeL',
  hipR: 'pelvis',
  kneeR: 'hipR',
  footR: 'kneeR',
  shoulderL: 'chest',
  elbowL: 'shoulderL',
  handL: 'elbowL',
  shoulderR: 'chest',
  elbowR: 'shoulderR',
  handR: 'elbowR',
};

type BoneOffsets = Record<BoneName, readonly [number, number, number]>;
type BoneWorldPositions = Record<BoneName, THREE.Vector3>;

interface CachedArchetypeAsset {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  offsets: BoneOffsets;
  upperLegLen: number;
  lowerLegLen: number;
  legLength: number;
}

interface TransformSpec {
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
}

interface HumanoidSpec {
  scale: number;
  ankleH: number;
  upperLegLen: number;
  lowerLegLen: number;
  hipX: number;
  spineLen: number;
  chestLen: number;
  headLen: number;
  headZ: number;
  shoulderX: number;
  shoulderY: number;
  elbowDx: number;
  elbowDy: number;
  elbowDz: number;
  handDx: number;
  handDy: number;
  handDz: number;
  thighR: number;
  kneeR: number;
  ankleR: number;
  bootW: number;
  bootD: number;
  upperArmR: number;
  elbowR: number;
  wristR: number;
  shoulderCapR: number;
}

interface ArachnidLegSpec {
  zRoot: number;
  kneeX: number;
  kneeY: number;
  kneeZ: number;
  ankleX: number;
  ankleY: number;
  ankleZ: number;
  footX: number;
  footY: number;
  footZ: number;
}

type SkinAssigner = (
  pos: THREE.BufferAttribute,
  skinIndices: Uint16Array,
  skinWeights: Float32Array,
  count: number,
) => void;

const RIG_SCALE_MULT: Record<EnemyArchetype, number> = {
  [EnemyArchetype.GoblinSkirmisher]: 1.22,
  [EnemyArchetype.IroncladOrc]: 1.22,
  [EnemyArchetype.WraithWardedCultist]: 1.18,
  [EnemyArchetype.FellWyvern]: 1.15,
  [EnemyArchetype.BroodSpider]: 1.10,
  [EnemyArchetype.Broodling]: 1.22,
  [EnemyArchetype.DarkShaman]: 1.20,
  [EnemyArchetype.ArmoredSiegeTroll]: 1.45,
};

const MATERIAL_SPECS: Record<EnemyArchetype, { roughness: number; metalness: number }> = {
  [EnemyArchetype.GoblinSkirmisher]: { roughness: 0.78, metalness: 0.14 },
  [EnemyArchetype.IroncladOrc]: { roughness: 0.50, metalness: 0.44 },
  [EnemyArchetype.WraithWardedCultist]: { roughness: 0.72, metalness: 0.18 },
  [EnemyArchetype.FellWyvern]: { roughness: 0.66, metalness: 0.10 },
  [EnemyArchetype.BroodSpider]: { roughness: 0.46, metalness: 0.22 },
  [EnemyArchetype.Broodling]: { roughness: 0.48, metalness: 0.20 },
  [EnemyArchetype.DarkShaman]: { roughness: 0.75, metalness: 0.14 },
  [EnemyArchetype.ArmoredSiegeTroll]: { roughness: 0.56, metalness: 0.36 },
};

const archetypeCache = new Map<EnemyArchetype, CachedArchetypeAsset>();

// Reusable scratch objects for geometry construction
const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scl = new THREE.Vector3();
const _segDir = new THREE.Vector3();
const _segMid = new THREE.Vector3();
const _segQuat = new THREE.Quaternion();
const _unitScale = new THREE.Vector3(1, 1, 1);
const _upAxis = new THREE.Vector3(0, 1, 0);
const _tmpCol = new THREE.Color();
const _tmpV = new THREE.Vector3();

function resolveArchetype(archetype: string): EnemyArchetype {
  if (Object.prototype.hasOwnProperty.call(ENEMY_CONFIGS, archetype)) {
    return archetype as EnemyArchetype;
  }
  return EnemyArchetype.GoblinSkirmisher;
}

function getWorldScale(archetype: EnemyArchetype): number {
  return ENEMY_CONFIGS[archetype].scale * RIG_SCALE_MULT[archetype];
}

function computeBoneWorldPositions(offsets: BoneOffsets): BoneWorldPositions {
  const result = {} as BoneWorldPositions;
  for (let i = 0; i < BONE_ORDER.length; i++) {
    const name = BONE_ORDER[i];
    const parent = BONE_PARENT[name];
    const [ox, oy, oz] = offsets[name];
    if (parent === null) {
      result[name] = new THREE.Vector3(ox, oy, oz);
    } else {
      result[name] = result[parent].clone().add(new THREE.Vector3(ox, oy, oz));
    }
  }
  return result;
}

function transformGeo(geo: THREE.BufferGeometry, spec: TransformSpec = {}): THREE.BufferGeometry {
  const {
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  } = spec;
  if (x !== 0 || y !== 0 || z !== 0 || rx !== 0 || ry !== 0 || rz !== 0 || sx !== 1 || sy !== 1 || sz !== 1) {
    _pos.set(x, y, z);
    _euler.set(rx, ry, rz, 'XYZ');
    _quat.setFromEuler(_euler);
    _scl.set(sx, sy, sz);
    _mat4.compose(_pos, _quat, _scl);
    geo.applyMatrix4(_mat4);
  }
  return geo;
}

function box(w: number, h: number, d: number, spec?: TransformSpec): THREE.BufferGeometry {
  return transformGeo(new THREE.BoxGeometry(w, h, d), spec);
}

function cyl(
  rTop: number,
  rBot: number,
  h: number,
  radialSegments: number,
  spec?: TransformSpec,
  openEnded = false,
  heightSegments = 1,
): THREE.BufferGeometry {
  return transformGeo(
    new THREE.CylinderGeometry(rTop, rBot, h, radialSegments, heightSegments, openEnded),
    spec,
  );
}

function cone(
  r: number,
  h: number,
  radialSegments: number,
  spec?: TransformSpec,
  openEnded = false,
): THREE.BufferGeometry {
  return transformGeo(new THREE.ConeGeometry(r, h, radialSegments, 1, openEnded), spec);
}

function octa(r: number, spec?: TransformSpec): THREE.BufferGeometry {
  return transformGeo(new THREE.OctahedronGeometry(r, 0), spec);
}

function ico(r: number, spec?: TransformSpec): THREE.BufferGeometry {
  return transformGeo(new THREE.IcosahedronGeometry(r, 0), spec);
}

function segmentCyl(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  rStart: number,
  rEnd: number,
  radialSegments: number,
  openEnded = false,
  extendStart = 0,
  extendEnd = 0,
  twistY = 0,
  heightSegments = 1,
): THREE.BufferGeometry {
  _segDir.set(x1 - x0, y1 - y0, z1 - z0);
  const baseLen = _segDir.length();
  if (baseLen < 1e-5) {
    return cyl(rEnd, rStart, 0.01, radialSegments, { x: x0, y: y0, z: z0 }, openEnded, heightSegments);
  }
  _segDir.divideScalar(baseLen);
  const len = baseLen + extendStart + extendEnd;
  const cx = (x0 + x1) * 0.5 + _segDir.x * ((extendEnd - extendStart) * 0.5);
  const cy = (y0 + y1) * 0.5 + _segDir.y * ((extendEnd - extendStart) * 0.5);
  const cz = (z0 + z1) * 0.5 + _segDir.z * ((extendEnd - extendStart) * 0.5);

  const geo = new THREE.CylinderGeometry(rEnd, rStart, len, radialSegments, heightSegments, openEnded);
  if (twistY !== 0) {
    geo.rotateY(twistY);
  }
  if (_segDir.y < -0.9999) {
    _segQuat.set(1, 0, 0, 0);
  } else {
    _segQuat.setFromUnitVectors(_upAxis, _segDir);
  }
  _segMid.set(cx, cy, cz);
  _mat4.compose(_segMid, _segQuat, _unitScale);
  geo.applyMatrix4(_mat4);
  return geo;
}

function segmentCone(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  rBase: number,
  radialSegments: number,
  openEnded = false,
  extendBase = 0,
  twistY = 0,
): THREE.BufferGeometry {
  _segDir.set(x1 - x0, y1 - y0, z1 - z0);
  const baseLen = _segDir.length();
  if (baseLen < 1e-5) {
    return cone(rBase, 0.01, radialSegments, { x: x0, y: y0, z: z0 }, openEnded);
  }
  _segDir.divideScalar(baseLen);
  const len = baseLen + extendBase;
  const cx = (x0 + x1) * 0.5 - _segDir.x * (extendBase * 0.5);
  const cy = (y0 + y1) * 0.5 - _segDir.y * (extendBase * 0.5);
  const cz = (z0 + z1) * 0.5 - _segDir.z * (extendBase * 0.5);

  const geo = new THREE.ConeGeometry(rBase, len, radialSegments, 1, openEnded);
  if (twistY !== 0) {
    geo.rotateY(twistY);
  }
  if (_segDir.y < -0.9999) {
    _segQuat.set(1, 0, 0, 0);
  } else {
    _segQuat.setFromUnitVectors(_upAxis, _segDir);
  }
  _segMid.set(cx, cy, cz);
  _mat4.compose(_segMid, _segQuat, _unitScale);
  geo.applyMatrix4(_mat4);
  return geo;
}

function rigidSkin(bone: BoneName): SkinAssigner {
  const bIdx = BONE_INDEX[bone];
  return (_posAttr, skinIndices, skinWeights, count) => {
    for (let i = 0; i < count; i++) {
      const o = i * 4;
      skinIndices[o] = bIdx;
      skinIndices[o + 1] = 0;
      skinIndices[o + 2] = 0;
      skinIndices[o + 3] = 0;
      skinWeights[o] = 1;
      skinWeights[o + 1] = 0;
      skinWeights[o + 2] = 0;
      skinWeights[o + 3] = 0;
    }
  };
}

function blendPairSkin(
  boneA: BoneName,
  boneB: BoneName,
  pA: THREE.Vector3,
  pB: THREE.Vector3,
  minWeightB = 0,
  maxWeightB = 1,
): SkinAssigner {
  const idxA = BONE_INDEX[boneA];
  const idxB = BONE_INDEX[boneB];
  const dx = pB.x - pA.x;
  const dy = pB.y - pA.y;
  const dz = pB.z - pA.z;
  const lenSq = Math.max(1e-6, dx * dx + dy * dy + dz * dz);

  return (posAttr, skinIndices, skinWeights, count) => {
    for (let i = 0; i < count; i++) {
      _tmpV.fromBufferAttribute(posAttr, i);
      const tRaw = ((_tmpV.x - pA.x) * dx + (_tmpV.y - pA.y) * dy + (_tmpV.z - pA.z) * dz) / lenSq;
      const t = Math.max(0, Math.min(1, tRaw));
      const wB = minWeightB + t * (maxWeightB - minWeightB);
      const wA = 1 - wB;
      const o = i * 4;
      skinIndices[o] = idxA;
      skinIndices[o + 1] = idxB;
      skinIndices[o + 2] = 0;
      skinIndices[o + 3] = 0;
      skinWeights[o] = wA;
      skinWeights[o + 1] = wB;
      skinWeights[o + 2] = 0;
      skinWeights[o + 3] = 0;
    }
  };
}

function limbSegmentSkin(
  prevBone: BoneName | null,
  mainBone: BoneName,
  nextBone: BoneName | null,
  pA: THREE.Vector3,
  pB: THREE.Vector3,
  blendStart = 0.25,
  blendEnd = 0.25,
): SkinAssigner {
  const idxPrev = prevBone ? BONE_INDEX[prevBone] : 0;
  const idxMain = BONE_INDEX[mainBone];
  const idxNext = nextBone ? BONE_INDEX[nextBone] : 0;

  const dx = pB.x - pA.x;
  const dy = pB.y - pA.y;
  const dz = pB.z - pA.z;
  const lenSq = Math.max(1e-6, dx * dx + dy * dy + dz * dz);

  return (posAttr, skinIndices, skinWeights, count) => {
    for (let i = 0; i < count; i++) {
      _tmpV.fromBufferAttribute(posAttr, i);
      const tRaw = ((_tmpV.x - pA.x) * dx + (_tmpV.y - pA.y) * dy + (_tmpV.z - pA.z) * dz) / lenSq;
      const t = Math.max(0, Math.min(1, tRaw));
      const o = i * 4;

      if (prevBone && t < blendStart && blendStart > 1e-4) {
        const u = t / blendStart;
        const wPrev = 0.5 * (1 - u);
        skinIndices[o] = idxMain;
        skinIndices[o + 1] = idxPrev;
        skinIndices[o + 2] = 0;
        skinIndices[o + 3] = 0;
        skinWeights[o] = 1 - wPrev;
        skinWeights[o + 1] = wPrev;
        skinWeights[o + 2] = 0;
        skinWeights[o + 3] = 0;
      } else if (nextBone && t > 1 - blendEnd && blendEnd > 1e-4) {
        const u = (t - (1 - blendEnd)) / blendEnd;
        const wNext = 0.5 * u;
        skinIndices[o] = idxMain;
        skinIndices[o + 1] = idxNext;
        skinIndices[o + 2] = 0;
        skinIndices[o + 3] = 0;
        skinWeights[o] = 1 - wNext;
        skinWeights[o + 1] = wNext;
        skinWeights[o + 2] = 0;
        skinWeights[o + 3] = 0;
      } else {
        skinIndices[o] = idxMain;
        skinIndices[o + 1] = 0;
        skinIndices[o + 2] = 0;
        skinIndices[o + 3] = 0;
        skinWeights[o] = 1;
        skinWeights[o + 1] = 0;
        skinWeights[o + 2] = 0;
        skinWeights[o + 3] = 0;
      }
    }
  };
}

function finalizePart(
  rawGeo: THREE.BufferGeometry,
  colorHex: number,
  assignSkin: SkinAssigner,
  normalShade = 0.08,
): THREE.BufferGeometry {
  let g = rawGeo;
  if (rawGeo.index) {
    g = rawGeo.toNonIndexed();
    rawGeo.dispose();
  }
  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  const posAttr = g.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = g.getAttribute('normal') as THREE.BufferAttribute;
  const count = posAttr.count;

  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }

  _tmpCol.setHex(colorHex);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const ny = normAttr.getY(i);
    const shade = 1 + ny * normalShade;
    colors[i * 3] = Math.min(1, Math.max(0, _tmpCol.r * shade));
    colors[i * 3 + 1] = Math.min(1, Math.max(0, _tmpCol.g * shade));
    colors[i * 3 + 2] = Math.min(1, Math.max(0, _tmpCol.b * shade));
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);
  assignSkin(posAttr, skinIndices, skinWeights, count);

  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  return g;
}

function mergeSkinnedParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  try {
    const merged = mergeGeometries(parts, false);
    if (!merged) {
      throw new Error('mergeGeometries returned null while building intruder skinned rig');
    }
    const si = merged.getAttribute('skinIndex');
    if (si && !(si instanceof THREE.Uint16BufferAttribute)) {
      const arr = si.array instanceof Uint16Array ? si.array : new Uint16Array(si.array);
      merged.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(arr, 4));
    }
    const sw = merged.getAttribute('skinWeight');
    if (sw && !(sw instanceof THREE.Float32BufferAttribute)) {
      const arr = sw.array instanceof Float32Array ? sw.array : new Float32Array(sw.array);
      merged.setAttribute('skinWeight', new THREE.Float32BufferAttribute(arr, 4));
    }
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    return merged;
  } finally {
    for (let i = 0; i < parts.length; i++) {
      parts[i].dispose();
    }
  }
}

function makeHumanoidOffsets(spec: HumanoidSpec): BoneOffsets {
  const s = spec.scale;
  const ankleH = spec.ankleH * s;
  const upperLeg = spec.upperLegLen * s;
  const lowerLeg = spec.lowerLegLen * s;
  const pelvisY = ankleH + upperLeg + lowerLeg;

  return {
    root: [0, 0, 0],
    pelvis: [0, pelvisY, 0],
    spine: [0, spec.spineLen * s, 0],
    chest: [0, spec.chestLen * s, 0],
    head: [0, spec.headLen * s, spec.headZ * s],
    hipL: [spec.hipX * s, 0, 0],
    kneeL: [0, -upperLeg, 0],
    footL: [0, -lowerLeg, 0],
    hipR: [-spec.hipX * s, 0, 0],
    kneeR: [0, -upperLeg, 0],
    footR: [0, -lowerLeg, 0],
    shoulderL: [spec.shoulderX * s, spec.shoulderY * s, 0],
    elbowL: [spec.elbowDx * s, spec.elbowDy * s, spec.elbowDz * s],
    handL: [spec.handDx * s, spec.handDy * s, spec.handDz * s],
    shoulderR: [-spec.shoulderX * s, spec.shoulderY * s, 0],
    elbowR: [-spec.elbowDx * s, spec.elbowDy * s, spec.elbowDz * s],
    handR: [-spec.handDx * s, spec.handDy * s, spec.handDz * s],
  };
}

function addHumanoidLimbs(
  parts: THREE.BufferGeometry[],
  wb: BoneWorldPositions,
  spec: HumanoidSpec,
  palette: { legSkin: number; boot: number; armSkin: number; pauldron?: number },
): void {
  const s = spec.scale;

  // Left & Right legs with C0 knee/ankle blending
  for (const side of ['L', 'R'] as const) {
    const hipBone: BoneName = side === 'L' ? 'hipL' : 'hipR';
    const kneeBone: BoneName = side === 'L' ? 'kneeL' : 'kneeR';
    const footBone: BoneName = side === 'L' ? 'footL' : 'footR';
    const pHip = wb[hipBone];
    const pKnee = wb[kneeBone];
    const pFoot = wb[footBone];

    parts.push(
      finalizePart(
        segmentCyl(
          pHip.x, pHip.y + 0.015 * s, pHip.z,
          pKnee.x, pKnee.y, pKnee.z,
          spec.thighR * s, spec.kneeR * s,
          5, false, 0, 0.01 * s, Math.PI * 0.2, 2,
        ),
        palette.legSkin,
        limbSegmentSkin(null, hipBone, kneeBone, pHip, pKnee, 0, 0.28),
      ),
      finalizePart(
        segmentCyl(
          pKnee.x, pKnee.y, pKnee.z,
          pFoot.x, pFoot.y, pFoot.z,
          spec.kneeR * s, spec.ankleR * s,
          5, true, 0.01 * s, 0.008 * s, Math.PI * 0.2, 2,
        ),
        palette.legSkin,
        limbSegmentSkin(hipBone, kneeBone, footBone, pKnee, pFoot, 0.28, 0.25),
      ),
      // Boot with sole flush at y = 0
      finalizePart(
        box(spec.bootW * s, spec.ankleH * s, spec.bootD * s, {
          x: pFoot.x,
          y: pFoot.y * 0.5,
          z: pFoot.z + spec.bootD * 0.22 * s,
        }),
        palette.boot,
        rigidSkin(footBone),
      ),
    );
  }

  // Left & Right arms with C0 shoulder/elbow/wrist blending
  for (const side of ['L', 'R'] as const) {
    const shBone: BoneName = side === 'L' ? 'shoulderL' : 'shoulderR';
    const elBone: BoneName = side === 'L' ? 'elbowL' : 'elbowR';
    const hdBone: BoneName = side === 'L' ? 'handL' : 'handR';
    const pSh = wb[shBone];
    const pEl = wb[elBone];
    const pHd = wb[hdBone];

    parts.push(
      finalizePart(
        octa(spec.shoulderCapR * s, { x: pSh.x, y: pSh.y, z: pSh.z }),
        palette.pauldron ?? palette.armSkin,
        blendPairSkin('chest', shBone, wb.chest, pSh, 0.55, 0.9),
      ),
      finalizePart(
        segmentCyl(
          pSh.x, pSh.y, pSh.z,
          pEl.x, pEl.y, pEl.z,
          spec.upperArmR * s, spec.elbowR * s,
          4, true, 0.008 * s, 0.01 * s, Math.PI * 0.25, 2,
        ),
        palette.armSkin,
        limbSegmentSkin('chest', shBone, elBone, pSh, pEl, 0.2, 0.28),
      ),
      finalizePart(
        segmentCyl(
          pEl.x, pEl.y, pEl.z,
          pHd.x, pHd.y, pHd.z,
          spec.elbowR * s, spec.wristR * s,
          4, true, 0.01 * s, 0.008 * s, Math.PI * 0.25, 2,
        ),
        palette.armSkin,
        limbSegmentSkin(shBone, elBone, hdBone, pEl, pHd, 0.28, 0.25),
      ),
    );
  }
}

function buildGoblinSkirmisherGeometry(): { geometry: THREE.BufferGeometry; offsets: BoneOffsets } {
  const s = getWorldScale(EnemyArchetype.GoblinSkirmisher);
  const spec: HumanoidSpec = {
    scale: s,
    ankleH: 0.055,
    upperLegLen: 0.145,
    lowerLegLen: 0.145,
    hipX: 0.105,
    spineLen: 0.13,
    chestLen: 0.15,
    headLen: 0.15,
    headZ: 0.04,
    shoulderX: 0.17,
    shoulderY: 0.03,
    elbowDx: 0.04,
    elbowDy: -0.14,
    elbowDz: -0.02,
    handDx: 0.01,
    handDy: -0.11,
    handDz: 0.11,
    thighR: 0.062,
    kneeR: 0.05,
    ankleR: 0.04,
    bootW: 0.10,
    bootD: 0.16,
    upperArmR: 0.048,
    elbowR: 0.042,
    wristR: 0.035,
    shoulderCapR: 0.055,
  };

  const offsets = makeHumanoidOffsets(spec);
  const wb = computeBoneWorldPositions(offsets);
  const parts: THREE.BufferGeometry[] = [];

  const skin = 0x6f8752;
  const skinBright = 0x7e995d;
  const leather = 0x5c4330;
  const iron = 0x8d959e;
  const wood = 0x543a24;

  addHumanoidLimbs(parts, wb, spec, {
    legSkin: leather,
    boot: 0x3b2c1f,
    armSkin: skin,
  });

  // Pelvis loincloth skirt
  parts.push(
    finalizePart(
      cyl(0.145 * s, 0.195 * s, 0.16 * s, 5, { x: wb.pelvis.x, y: wb.pelvis.y - 0.03 * s, z: wb.pelvis.z }),
      leather,
      rigidSkin('pelvis'),
    ),
    // Lower hunched torso
    finalizePart(
      segmentCyl(
        wb.pelvis.x, wb.pelvis.y, wb.pelvis.z,
        wb.chest.x, wb.chest.y + 0.06 * s, wb.chest.z + 0.02 * s,
        0.155 * s, 0.17 * s, 5, false, 0.02 * s, 0.02 * s, 0, 2,
      ),
      skin,
      blendPairSkin('pelvis', 'chest', wb.pelvis, wb.chest, 0.15, 0.9),
    ),
    // Leather shoulder collar
    finalizePart(
      box(0.32 * s, 0.08 * s, 0.18 * s, { x: wb.chest.x, y: wb.chest.y + 0.02 * s, z: wb.chest.z + 0.01 * s }),
      leather,
      rigidSkin('chest'),
    ),
    // Jagged dorsal spine crest
    finalizePart(
      cone(0.06 * s, 0.18 * s, 4, { x: wb.chest.x, y: wb.chest.y + 0.03 * s, z: wb.chest.z - 0.12 * s, rx: -0.75 }),
      0x4e6138,
      rigidSkin('chest'),
    ),
    // Neck plug
    finalizePart(
      segmentCyl(wb.chest.x, wb.chest.y + 0.04 * s, wb.chest.z, wb.head.x, wb.head.y + 0.02 * s, wb.head.z, 0.085 * s, 0.07 * s, 4, true),
      skin,
      blendPairSkin('chest', 'head', wb.chest, wb.head, 0.35, 0.95),
    ),
    // Wiry skull, snout, ears, rusty iron cap
    finalizePart(
      ico(0.13 * s, { x: wb.head.x, y: wb.head.y + 0.07 * s, z: wb.head.z + 0.02 * s }),
      skinBright,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.065 * s, 0.14 * s, 4, { x: wb.head.x, y: wb.head.y + 0.03 * s, z: wb.head.z + 0.15 * s, rx: Math.PI * 0.52 }),
      skinBright,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.13 * s, 0.10 * s, 5, { x: wb.head.x, y: wb.head.y + 0.175 * s, z: wb.head.z, rx: -0.14 }),
      iron,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.04 * s, 0.21 * s, 4, { x: wb.head.x + 0.14 * s, y: wb.head.y + 0.11 * s, z: wb.head.z - 0.02 * s, rz: -1.15, ry: -0.35 }),
      skin,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.04 * s, 0.21 * s, 4, { x: wb.head.x - 0.14 * s, y: wb.head.y + 0.11 * s, z: wb.head.z - 0.02 * s, rz: 1.15, ry: 0.35 }),
      skin,
      rigidSkin('head'),
    ),
  );

  // Left hand weapon: jagged goblin spear
  const hl = wb.handL;
  parts.push(
    finalizePart(
      segmentCyl(hl.x, hl.y - 0.03 * s, hl.z - 0.22 * s, hl.x, hl.y + 0.07 * s, hl.z + 0.36 * s, 0.022 * s, 0.02 * s, 4, false),
      wood,
      rigidSkin('handL'),
    ),
    finalizePart(
      segmentCone(hl.x, hl.y + 0.07 * s, hl.z + 0.35 * s, hl.x, hl.y + 0.11 * s, hl.z + 0.58 * s, 0.055 * s, 4, false, 0.01 * s),
      iron,
      rigidSkin('handL'),
    ),
  );

  // Right hand weapon: notched goblin dagger
  const hr = wb.handR;
  parts.push(
    finalizePart(
      box(0.036 * s, 0.036 * s, 0.11 * s, { x: hr.x, y: hr.y, z: hr.z + 0.03 * s }),
      wood,
      rigidSkin('handR'),
    ),
    finalizePart(
      segmentCone(hr.x, hr.y, hr.z + 0.08 * s, hr.x, hr.y + 0.04 * s, hr.z + 0.31 * s, 0.046 * s, 3, false),
      iron,
      rigidSkin('handR'),
    ),
  );

  return { geometry: mergeSkinnedParts(parts), offsets };
}

function buildIroncladOrcGeometry(): { geometry: THREE.BufferGeometry; offsets: BoneOffsets } {
  const s = getWorldScale(EnemyArchetype.IroncladOrc);
  const spec: HumanoidSpec = {
    scale: s,
    ankleH: 0.058,
    upperLegLen: 0.15,
    lowerLegLen: 0.15,
    hipX: 0.125,
    spineLen: 0.15,
    chestLen: 0.17,
    headLen: 0.17,
    headZ: 0.02,
    shoulderX: 0.23,
    shoulderY: 0.04,
    elbowDx: 0.04,
    elbowDy: -0.16,
    elbowDz: -0.02,
    handDx: 0.01,
    handDy: -0.12,
    handDz: 0.11,
    thighR: 0.075,
    kneeR: 0.064,
    ankleR: 0.052,
    bootW: 0.12,
    bootD: 0.18,
    upperArmR: 0.072,
    elbowR: 0.062,
    wristR: 0.054,
    shoulderCapR: 0.072,
  };

  const offsets = makeHumanoidOffsets(spec);
  const wb = computeBoneWorldPositions(offsets);
  const parts: THREE.BufferGeometry[] = [];

  const steel = 0x7b8594;
  const darkSteel = 0x565e69;
  const brightSteel = 0xaeb8c4;
  const leather = 0x5c4a3c;
  const orcSkin = 0x4f5c47;

  addHumanoidLimbs(parts, wb, spec, {
    legSkin: leather,
    boot: 0x3b312a,
    armSkin: steel,
    pauldron: steel,
  });

  // Iron waist tassets + armored breastplate
  parts.push(
    finalizePart(
      box(0.36 * s, 0.14 * s, 0.25 * s, { x: wb.pelvis.x, y: wb.pelvis.y - 0.02 * s, z: wb.pelvis.z }),
      darkSteel,
      rigidSkin('pelvis'),
    ),
    finalizePart(
      segmentCyl(
        wb.pelvis.x, wb.pelvis.y, wb.pelvis.z,
        wb.chest.x, wb.chest.y + 0.08 * s, wb.chest.z + 0.01 * s,
        0.185 * s, 0.23 * s, 5, false, 0.02 * s, 0.02 * s, 0, 2,
      ),
      steel,
      blendPairSkin('pelvis', 'chest', wb.pelvis, wb.chest, 0.15, 0.9),
    ),
    // Spiked shoulder pauldrons
    finalizePart(
      octa(0.14 * s, { x: wb.chest.x + 0.24 * s, y: wb.chest.y + 0.05 * s, z: wb.chest.z, sx: 1.15, sy: 0.82, sz: 1.05 }),
      steel,
      rigidSkin('chest'),
    ),
    finalizePart(
      octa(0.14 * s, { x: wb.chest.x - 0.24 * s, y: wb.chest.y + 0.05 * s, z: wb.chest.z, sx: 1.15, sy: 0.82, sz: 1.05 }),
      steel,
      rigidSkin('chest'),
    ),
    finalizePart(
      cone(0.045 * s, 0.14 * s, 4, { x: wb.chest.x + 0.28 * s, y: wb.chest.y + 0.14 * s, z: wb.chest.z, rz: -0.35 }, true),
      brightSteel,
      rigidSkin('chest'),
    ),
    finalizePart(
      cone(0.045 * s, 0.14 * s, 4, { x: wb.chest.x - 0.28 * s, y: wb.chest.y + 0.14 * s, z: wb.chest.z, rz: 0.35 }, true),
      brightSteel,
      rigidSkin('chest'),
    ),
    // Gorget collar
    finalizePart(
      segmentCyl(wb.chest.x, wb.chest.y + 0.06 * s, wb.chest.z, wb.head.x, wb.head.y + 0.02 * s, wb.head.z, 0.11 * s, 0.09 * s, 4, true),
      darkSteel,
      blendPairSkin('chest', 'head', wb.chest, wb.head, 0.35, 0.95),
    ),
    // Jaw & Uruk helm + nasal crest + horns
    finalizePart(
      box(0.20 * s, 0.19 * s, 0.20 * s, { x: wb.head.x, y: wb.head.y + 0.07 * s, z: wb.head.z + 0.01 * s }),
      orcSkin,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.175 * s, 0.15 * s, 4, { x: wb.head.x, y: wb.head.y + 0.195 * s, z: wb.head.z, ry: Math.PI * 0.25 }),
      steel,
      rigidSkin('head'),
    ),
    finalizePart(
      box(0.045 * s, 0.11 * s, 0.055 * s, { x: wb.head.x, y: wb.head.y + 0.095 * s, z: wb.head.z + 0.125 * s }),
      brightSteel,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.036 * s, 0.16 * s, 4, { x: wb.head.x + 0.13 * s, y: wb.head.y + 0.21 * s, z: wb.head.z - 0.01 * s, rz: -0.65 }),
      brightSteel,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.036 * s, 0.16 * s, 4, { x: wb.head.x - 0.13 * s, y: wb.head.y + 0.21 * s, z: wb.head.z - 0.01 * s, rz: 0.65 }),
      brightSteel,
      rigidSkin('head'),
    ),
  );

  // Left hand: notched Uruk cleaver
  const hl = wb.handL;
  parts.push(
    finalizePart(
      box(0.046 * s, 0.36 * s, 0.12 * s, { x: hl.x, y: hl.y + 0.12 * s, z: hl.z + 0.15 * s, rx: 0.85 }),
      brightSteel,
      rigidSkin('handL'),
    ),
    finalizePart(
      cone(0.055 * s, 0.12 * s, 3, { x: hl.x, y: hl.y + 0.26 * s, z: hl.z + 0.28 * s, rx: 0.85 }),
      brightSteel,
      rigidSkin('handL'),
    ),
  );

  // Right hand: spiked iron tower shield
  const hr = wb.handR;
  parts.push(
    finalizePart(
      box(0.068 * s, 0.48 * s, 0.32 * s, { x: hr.x - 0.06 * s, y: hr.y + 0.08 * s, z: hr.z }),
      darkSteel,
      rigidSkin('handR'),
    ),
    finalizePart(
      cone(0.068 * s, 0.11 * s, 4, { x: hr.x - 0.12 * s, y: hr.y + 0.08 * s, z: hr.z, rz: Math.PI * 0.5 }, true),
      brightSteel,
      rigidSkin('handR'),
    ),
    finalizePart(
      cone(0.038 * s, 0.11 * s, 3, { x: hr.x - 0.06 * s, y: hr.y + 0.36 * s, z: hr.z }, true),
      brightSteel,
      rigidSkin('handR'),
    ),
  );

  return { geometry: mergeSkinnedParts(parts), offsets };
}

function buildArmoredSiegeTrollGeometry(): { geometry: THREE.BufferGeometry; offsets: BoneOffsets } {
  const s = getWorldScale(EnemyArchetype.ArmoredSiegeTroll);
  const spec: HumanoidSpec = {
    scale: s,
    ankleH: 0.062,
    upperLegLen: 0.16,
    lowerLegLen: 0.16,
    hipX: 0.16,
    spineLen: 0.17,
    chestLen: 0.21,
    headLen: 0.19,
    headZ: 0.04,
    shoulderX: 0.32,
    shoulderY: 0.05,
    elbowDx: 0.05,
    elbowDy: -0.20,
    elbowDz: -0.02,
    handDx: 0.02,
    handDy: -0.14,
    handDz: 0.13,
    thighR: 0.095,
    kneeR: 0.082,
    ankleR: 0.068,
    bootW: 0.16,
    bootD: 0.22,
    upperArmR: 0.094,
    elbowR: 0.082,
    wristR: 0.072,
    shoulderCapR: 0.095,
  };

  const offsets = makeHumanoidOffsets(spec);
  const wb = computeBoneWorldPositions(offsets);
  const parts: THREE.BufferGeometry[] = [];

  const trollHide = 0x6b5f54;
  const siegeIron = 0x827a72;
  const brightIron = 0xb5aba0;
  const brassTrim = 0xd49b35;
  const warCrimson = 0x991b1b;

  addHumanoidLimbs(parts, wb, spec, {
    legSkin: trollHide,
    boot: 0x4a423b,
    armSkin: trollHide,
    pauldron: siegeIron,
  });

  parts.push(
    // Iron waist apron
    finalizePart(
      box(0.46 * s, 0.18 * s, 0.30 * s, { x: wb.pelvis.x, y: wb.pelvis.y - 0.03 * s, z: wb.pelvis.z }),
      siegeIron,
      rigidSkin('pelvis'),
    ),
    // Barrel chest
    finalizePart(
      segmentCyl(
        wb.pelvis.x, wb.pelvis.y, wb.pelvis.z,
        wb.chest.x, wb.chest.y + 0.10 * s, wb.chest.z + 0.02 * s,
        0.25 * s, 0.33 * s, 6, false, 0.02 * s, 0.02 * s, 0, 2,
      ),
      siegeIron,
      blendPairSkin('pelvis', 'chest', wb.pelvis, wb.chest, 0.15, 0.9),
    ),
    // Hunched shoulder yoke & boss emblem
    finalizePart(
      box(0.55 * s, 0.18 * s, 0.31 * s, { x: wb.chest.x, y: wb.chest.y + 0.08 * s, z: wb.chest.z - 0.02 * s, rx: 0.16 }),
      siegeIron,
      rigidSkin('chest'),
    ),
    finalizePart(
      octa(0.085 * s, { x: wb.chest.x, y: wb.chest.y + 0.04 * s, z: wb.chest.z + 0.25 * s }),
      brassTrim,
      rigidSkin('chest'),
    ),
    // Heavy plated troll pauldrons + spikes
    finalizePart(
      octa(0.165 * s, { x: wb.chest.x + 0.33 * s, y: wb.chest.y + 0.08 * s, z: wb.chest.z, sx: 1.2, sy: 0.9, sz: 1.1 }),
      siegeIron,
      rigidSkin('chest'),
    ),
    finalizePart(
      octa(0.165 * s, { x: wb.chest.x - 0.33 * s, y: wb.chest.y + 0.08 * s, z: wb.chest.z, sx: 1.2, sy: 0.9, sz: 1.1 }),
      siegeIron,
      rigidSkin('chest'),
    ),
    finalizePart(
      cone(0.055 * s, 0.16 * s, 4, { x: wb.chest.x + 0.37 * s, y: wb.chest.y + 0.21 * s, z: wb.chest.z, rz: -0.4 }, true),
      brightIron,
      rigidSkin('chest'),
    ),
    finalizePart(
      cone(0.055 * s, 0.16 * s, 4, { x: wb.chest.x - 0.37 * s, y: wb.chest.y + 0.21 * s, z: wb.chest.z, rz: 0.4 }, true),
      brightIron,
      rigidSkin('chest'),
    ),
    // Thick troll neck
    finalizePart(
      segmentCyl(wb.chest.x, wb.chest.y + 0.08 * s, wb.chest.z, wb.head.x, wb.head.y + 0.02 * s, wb.head.z, 0.15 * s, 0.12 * s, 5, true),
      trollHide,
      blendPairSkin('chest', 'head', wb.chest, wb.head, 0.35, 0.95),
    ),
    // Troll skull, jutting jaw, siege cap, war-crest & tusks
    finalizePart(
      box(0.24 * s, 0.20 * s, 0.24 * s, { x: wb.head.x, y: wb.head.y + 0.06 * s, z: wb.head.z + 0.04 * s }),
      trollHide,
      rigidSkin('head'),
    ),
    finalizePart(
      box(0.20 * s, 0.09 * s, 0.16 * s, { x: wb.head.x, y: wb.head.y - 0.02 * s, z: wb.head.z + 0.12 * s }),
      0x584e44,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.185 * s, 0.15 * s, 5, { x: wb.head.x, y: wb.head.y + 0.19 * s, z: wb.head.z + 0.03 * s }),
      siegeIron,
      rigidSkin('head'),
    ),
    finalizePart(
      box(0.05 * s, 0.08 * s, 0.18 * s, { x: wb.head.x, y: wb.head.y + 0.24 * s, z: wb.head.z }),
      warCrimson,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.038 * s, 0.15 * s, 3, { x: wb.head.x + 0.13 * s, y: wb.head.y + 0.14 * s, z: wb.head.z + 0.08 * s, rz: -0.7, rx: 0.2 }, true),
      0xdfd5c0,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.038 * s, 0.15 * s, 3, { x: wb.head.x - 0.13 * s, y: wb.head.y + 0.14 * s, z: wb.head.z + 0.08 * s, rz: 0.7, rx: 0.2 }, true),
      0xdfd5c0,
      rigidSkin('head'),
    ),
  );

  // Left hand: colossal siege war-maul
  const hl = wb.handL;
  parts.push(
    finalizePart(
      segmentCyl(hl.x, hl.y - 0.08 * s, hl.z - 0.18 * s, hl.x, hl.y + 0.24 * s, hl.z + 0.34 * s, 0.036 * s, 0.036 * s, 4, false),
      0x4a3522,
      rigidSkin('handL'),
    ),
    finalizePart(
      box(0.20 * s, 0.20 * s, 0.30 * s, { x: hl.x, y: hl.y + 0.30 * s, z: hl.z + 0.38 * s, rx: 0.7 }),
      siegeIron,
      rigidSkin('handL'),
    ),
    finalizePart(
      cone(0.062 * s, 0.16 * s, 4, { x: hl.x, y: hl.y + 0.42 * s, z: hl.z + 0.27 * s, rx: -0.88 }, true),
      brassTrim,
      rigidSkin('handL'),
    ),
  );

  // Right hand: spiked siege buckler shield
  const hr = wb.handR;
  parts.push(
    finalizePart(
      box(0.085 * s, 0.52 * s, 0.38 * s, { x: hr.x - 0.06 * s, y: hr.y + 0.10 * s, z: hr.z }),
      siegeIron,
      rigidSkin('handR'),
    ),
    finalizePart(
      cone(0.082 * s, 0.13 * s, 4, { x: hr.x - 0.13 * s, y: hr.y + 0.10 * s, z: hr.z, rz: Math.PI * 0.5 }, true),
      brassTrim,
      rigidSkin('handR'),
    ),
    finalizePart(
      cone(0.044 * s, 0.12 * s, 3, { x: hr.x - 0.06 * s, y: hr.y + 0.39 * s, z: hr.z }, true),
      brightIron,
      rigidSkin('handR'),
    ),
  );

  return { geometry: mergeSkinnedParts(parts), offsets };
}

function buildWraithWardedCultistGeometry(): { geometry: THREE.BufferGeometry; offsets: BoneOffsets } {
  const s = getWorldScale(EnemyArchetype.WraithWardedCultist);
  const spec: HumanoidSpec = {
    scale: s,
    ankleH: 0.05,
    upperLegLen: 0.165,
    lowerLegLen: 0.165,
    hipX: 0.10,
    spineLen: 0.16,
    chestLen: 0.19,
    headLen: 0.17,
    headZ: 0.01,
    shoulderX: 0.19,
    shoulderY: 0.04,
    elbowDx: 0.04,
    elbowDy: -0.15,
    elbowDz: -0.01,
    handDx: 0.01,
    handDy: -0.11,
    handDz: 0.10,
    thighR: 0.055,
    kneeR: 0.048,
    ankleR: 0.040,
    bootW: 0.095,
    bootD: 0.15,
    upperArmR: 0.052,
    elbowR: 0.058,
    wristR: 0.062,
    shoulderCapR: 0.058,
  };

  const offsets = makeHumanoidOffsets(spec);
  const wb = computeBoneWorldPositions(offsets);
  const parts: THREE.BufferGeometry[] = [];

  const robe = 0x5c478a;
  const robeLight = 0x765eb0;
  const obsidian = 0x2b2538;
  const boneCol = 0xcfc6b8;
  const crystal = 0xc4b5fd;
  const bladeSteel = 0x8b95a5;

  addHumanoidLimbs(parts, wb, spec, {
    legSkin: 0x453566,
    boot: 0x261d38,
    armSkin: robeLight,
  });

  parts.push(
    // Tattered lower robe & fins
    finalizePart(
      cyl(0.18 * s, 0.25 * s, 0.26 * s, 6, { x: wb.pelvis.x, y: wb.pelvis.y - 0.06 * s, z: wb.pelvis.z }),
      robe,
      rigidSkin('pelvis'),
    ),
    finalizePart(
      cone(0.075 * s, 0.21 * s, 3, { x: wb.pelvis.x + 0.17 * s, y: wb.pelvis.y - 0.12 * s, z: wb.pelvis.z - 0.06 * s, rz: -0.25 }, true),
      robe,
      rigidSkin('pelvis'),
    ),
    finalizePart(
      cone(0.075 * s, 0.21 * s, 3, { x: wb.pelvis.x - 0.17 * s, y: wb.pelvis.y - 0.12 * s, z: wb.pelvis.z - 0.06 * s, rz: 0.25 }, true),
      robe,
      rigidSkin('pelvis'),
    ),
    // Slender robe torso
    finalizePart(
      segmentCyl(
        wb.pelvis.x, wb.pelvis.y, wb.pelvis.z,
        wb.chest.x, wb.chest.y + 0.06 * s, wb.chest.z,
        0.21 * s, 0.17 * s, 6, false, 0.02 * s, 0.02 * s, 0, 2,
      ),
      robe,
      blendPairSkin('pelvis', 'chest', wb.pelvis, wb.chest, 0.15, 0.9),
    ),
    // High wraith-mantle shoulder collar + arcane chest talisman
    finalizePart(
      cone(0.24 * s, 0.19 * s, 5, { x: wb.chest.x, y: wb.chest.y + 0.06 * s, z: wb.chest.z - 0.01 * s, rx: Math.PI }),
      robeLight,
      rigidSkin('chest'),
    ),
    finalizePart(
      octa(0.072 * s, { x: wb.chest.x, y: wb.chest.y - 0.01 * s, z: wb.chest.z + 0.16 * s }),
      crystal,
      rigidSkin('chest'),
    ),
    // Neck shroud
    finalizePart(
      segmentCyl(wb.chest.x, wb.chest.y + 0.05 * s, wb.chest.z, wb.head.x, wb.head.y + 0.02 * s, wb.head.z, 0.10 * s, 0.08 * s, 4, true),
      robe,
      blendPairSkin('chest', 'head', wb.chest, wb.head, 0.35, 0.95),
    ),
    // Shadowed mask face, tall swept cultist cowl, twin crown spires
    finalizePart(
      box(0.15 * s, 0.18 * s, 0.16 * s, { x: wb.head.x, y: wb.head.y + 0.07 * s, z: wb.head.z + 0.03 * s }),
      obsidian,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.18 * s, 0.38 * s, 5, { x: wb.head.x, y: wb.head.y + 0.22 * s, z: wb.head.z - 0.02 * s, rx: -0.28 }),
      robeLight,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.034 * s, 0.16 * s, 3, { x: wb.head.x + 0.08 * s, y: wb.head.y + 0.23 * s, z: wb.head.z + 0.07 * s, rz: -0.2 }, true),
      crystal,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.034 * s, 0.16 * s, 3, { x: wb.head.x - 0.08 * s, y: wb.head.y + 0.23 * s, z: wb.head.z + 0.07 * s, rz: 0.2 }, true),
      crystal,
      rigidSkin('head'),
    ),
  );

  // Left hand: wraith-crystal bone staff
  const hl = wb.handL;
  parts.push(
    finalizePart(
      segmentCyl(hl.x, hl.y - 0.16 * s, hl.z - 0.10 * s, hl.x, hl.y + 0.56 * s, hl.z + 0.18 * s, 0.024 * s, 0.028 * s, 4, false),
      boneCol,
      rigidSkin('handL'),
    ),
    finalizePart(
      cone(0.034 * s, 0.17 * s, 3, { x: hl.x - 0.05 * s, y: hl.y + 0.63 * s, z: hl.z + 0.20 * s, rz: 0.4, rx: 0.28 }, true),
      boneCol,
      rigidSkin('handL'),
    ),
    finalizePart(
      cone(0.034 * s, 0.17 * s, 3, { x: hl.x + 0.05 * s, y: hl.y + 0.63 * s, z: hl.z + 0.20 * s, rz: -0.4, rx: 0.28 }, true),
      boneCol,
      rigidSkin('handL'),
    ),
    finalizePart(
      octa(0.082 * s, { x: hl.x, y: hl.y + 0.68 * s, z: hl.z + 0.21 * s }),
      crystal,
      rigidSkin('handL'),
    ),
  );

  // Right hand: cursed athame blade
  const hr = wb.handR;
  parts.push(
    finalizePart(
      box(0.036 * s, 0.036 * s, 0.10 * s, { x: hr.x, y: hr.y, z: hr.z + 0.03 * s }),
      obsidian,
      rigidSkin('handR'),
    ),
    finalizePart(
      segmentCone(hr.x, hr.y, hr.z + 0.07 * s, hr.x, hr.y + 0.05 * s, hr.z + 0.30 * s, 0.04 * s, 4, false),
      bladeSteel,
      rigidSkin('handR'),
    ),
  );

  return { geometry: mergeSkinnedParts(parts), offsets };
}

function buildDarkShamanGeometry(): { geometry: THREE.BufferGeometry; offsets: BoneOffsets } {
  const s = getWorldScale(EnemyArchetype.DarkShaman);
  const spec: HumanoidSpec = {
    scale: s,
    ankleH: 0.052,
    upperLegLen: 0.16,
    lowerLegLen: 0.16,
    hipX: 0.115,
    spineLen: 0.15,
    chestLen: 0.18,
    headLen: 0.17,
    headZ: 0.02,
    shoulderX: 0.20,
    shoulderY: 0.04,
    elbowDx: 0.04,
    elbowDy: -0.15,
    elbowDz: -0.01,
    handDx: 0.01,
    handDy: -0.11,
    handDz: 0.10,
    thighR: 0.064,
    kneeR: 0.054,
    ankleR: 0.044,
    bootW: 0.10,
    bootD: 0.16,
    upperArmR: 0.058,
    elbowR: 0.062,
    wristR: 0.066,
    shoulderCapR: 0.064,
  };

  const offsets = makeHumanoidOffsets(spec);
  const wb = computeBoneWorldPositions(offsets);
  const parts: THREE.BufferGeometry[] = [];

  const coat = 0x246b62;
  const coatLight = 0x378a7f;
  const hide = 0x45544d;
  const boneCol = 0xd9cfb8;
  const spiritOrb = 0x5eead4;

  addHumanoidLimbs(parts, wb, spec, {
    legSkin: hide,
    boot: 0x2c3632,
    armSkin: coatLight,
  });

  parts.push(
    // Tribal shaman lower skirt
    finalizePart(
      cyl(0.20 * s, 0.25 * s, 0.24 * s, 6, { x: wb.pelvis.x, y: wb.pelvis.y - 0.05 * s, z: wb.pelvis.z }),
      coat,
      rigidSkin('pelvis'),
    ),
    // Hunched tribal coat torso
    finalizePart(
      segmentCyl(
        wb.pelvis.x, wb.pelvis.y, wb.pelvis.z,
        wb.chest.x, wb.chest.y + 0.06 * s, wb.chest.z + 0.01 * s,
        0.22 * s, 0.185 * s, 6, false, 0.02 * s, 0.02 * s, 0, 2,
      ),
      coat,
      blendPairSkin('pelvis', 'chest', wb.pelvis, wb.chest, 0.15, 0.9),
    ),
    // Shoulder bone mantle & dorsal bone-trophy rack
    finalizePart(
      box(0.39 * s, 0.09 * s, 0.20 * s, { x: wb.chest.x, y: wb.chest.y + 0.04 * s, z: wb.chest.z }),
      boneCol,
      rigidSkin('chest'),
    ),
    finalizePart(
      box(0.43 * s, 0.055 * s, 0.055 * s, { x: wb.chest.x, y: wb.chest.y + 0.09 * s, z: wb.chest.z - 0.14 * s }),
      boneCol,
      rigidSkin('chest'),
    ),
    finalizePart(
      cone(0.044 * s, 0.20 * s, 4, { x: wb.chest.x + 0.18 * s, y: wb.chest.y + 0.19 * s, z: wb.chest.z - 0.16 * s, rz: -0.35, rx: -0.25 }, true),
      boneCol,
      rigidSkin('chest'),
    ),
    finalizePart(
      cone(0.044 * s, 0.20 * s, 4, { x: wb.chest.x - 0.18 * s, y: wb.chest.y + 0.19 * s, z: wb.chest.z - 0.16 * s, rz: 0.35, rx: -0.25 }, true),
      boneCol,
      rigidSkin('chest'),
    ),
    // Neck collar
    finalizePart(
      segmentCyl(wb.chest.x, wb.chest.y + 0.05 * s, wb.chest.z, wb.head.x, wb.head.y + 0.02 * s, wb.head.z, 0.10 * s, 0.08 * s, 4, true),
      coat,
      blendPairSkin('chest', 'head', wb.chest, wb.head, 0.35, 0.95),
    ),
    // Tribal cowl + carved beast-skull mask + wide stag horns
    finalizePart(
      cone(0.19 * s, 0.24 * s, 6, { x: wb.head.x, y: wb.head.y + 0.15 * s, z: wb.head.z - 0.01 * s, rx: -0.18 }),
      coatLight,
      rigidSkin('head'),
    ),
    finalizePart(
      box(0.17 * s, 0.15 * s, 0.18 * s, { x: wb.head.x, y: wb.head.y + 0.05 * s, z: wb.head.z + 0.05 * s }),
      boneCol,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.062 * s, 0.13 * s, 4, { x: wb.head.x, y: wb.head.y + 0.02 * s, z: wb.head.z + 0.18 * s, rx: Math.PI * 0.55 }),
      boneCol,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.038 * s, 0.24 * s, 4, { x: wb.head.x + 0.17 * s, y: wb.head.y + 0.19 * s, z: wb.head.z + 0.02 * s, rz: -1.0, rx: 0.15 }, true),
      boneCol,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.038 * s, 0.24 * s, 4, { x: wb.head.x - 0.17 * s, y: wb.head.y + 0.19 * s, z: wb.head.z + 0.02 * s, rz: 1.0, rx: 0.15 }, true),
      boneCol,
      rigidSkin('head'),
    ),
  );

  // Left hand: totemic bone staff
  const hl = wb.handL;
  parts.push(
    finalizePart(
      segmentCyl(hl.x, hl.y - 0.16 * s, hl.z - 0.10 * s, hl.x, hl.y + 0.54 * s, hl.z + 0.16 * s, 0.026 * s, 0.028 * s, 4, false),
      boneCol,
      rigidSkin('handL'),
    ),
    finalizePart(
      box(0.22 * s, 0.048 * s, 0.048 * s, { x: hl.x, y: hl.y + 0.46 * s, z: hl.z + 0.14 * s }),
      boneCol,
      rigidSkin('handL'),
    ),
    finalizePart(
      octa(0.082 * s, { x: hl.x, y: hl.y + 0.57 * s, z: hl.z + 0.17 * s }),
      spiritOrb,
      rigidSkin('handL'),
    ),
  );

  // Right hand: ritual claw-fetish
  const hr = wb.handR;
  parts.push(
    finalizePart(
      octa(0.065 * s, { x: hr.x, y: hr.y, z: hr.z + 0.03 * s }),
      boneCol,
      rigidSkin('handR'),
    ),
    finalizePart(
      segmentCone(hr.x, hr.y, hr.z + 0.06 * s, hr.x, hr.y + 0.04 * s, hr.z + 0.25 * s, 0.038 * s, 4, false),
      spiritOrb,
      rigidSkin('handR'),
    ),
  );

  return { geometry: mergeSkinnedParts(parts), offsets };
}

function buildFellWyvernGeometry(): { geometry: THREE.BufferGeometry; offsets: BoneOffsets } {
  const s = getWorldScale(EnemyArchetype.FellWyvern);

  const offsets: BoneOffsets = {
    root: [0, 0, 0],
    pelvis: [0, 0, -0.14 * s],
    spine: [0, 0.01 * s, 0.14 * s],
    chest: [0, 0.02 * s, 0.18 * s],
    head: [0, 0.05 * s, 0.22 * s],
    hipL: [0.13 * s, -0.04 * s, -0.04 * s],
    kneeL: [0.02 * s, -0.10 * s, -0.07 * s],
    footL: [0, -0.10 * s, 0.09 * s],
    hipR: [-0.13 * s, -0.04 * s, -0.04 * s],
    kneeR: [-0.02 * s, -0.10 * s, -0.07 * s],
    footR: [0, -0.10 * s, 0.09 * s],
    shoulderL: [0.14 * s, 0.01 * s, -0.02 * s],
    elbowL: [0.42 * s, 0.06 * s, 0.12 * s],
    handL: [0.60 * s, -0.04 * s, -0.32 * s],
    shoulderR: [-0.14 * s, 0.01 * s, -0.02 * s],
    elbowR: [-0.42 * s, 0.06 * s, 0.12 * s],
    handR: [-0.60 * s, -0.04 * s, -0.32 * s],
  };

  const wb = computeBoneWorldPositions(offsets);
  const parts: THREE.BufferGeometry[] = [];

  const scaleHide = 0xa83c34;
  const bellyHide = 0x872f29;
  const membrane = 0x6b2420;
  const hornCol = 0x2b2123;
  const eyeAmber = 0xf59e0b;

  // Tail (pelvis-weighted) + streamlined draconic torso (pelvis -> spine -> chest)
  parts.push(
    finalizePart(
      segmentCyl(wb.pelvis.x, wb.pelvis.y, wb.pelvis.z - 0.10 * s, wb.pelvis.x, wb.pelvis.y + 0.02 * s, wb.pelvis.z - 0.64 * s, 0.12 * s, 0.06 * s, 5, true),
      scaleHide,
      rigidSkin('pelvis'),
    ),
    finalizePart(
      segmentCyl(wb.pelvis.x, wb.pelvis.y + 0.02 * s, wb.pelvis.z - 0.63 * s, wb.pelvis.x, wb.pelvis.y + 0.01 * s, wb.pelvis.z - 1.02 * s, 0.06 * s, 0.022 * s, 4, true),
      scaleHide,
      rigidSkin('pelvis'),
    ),
    finalizePart(
      octa(0.092 * s, { x: wb.pelvis.x, y: wb.pelvis.y + 0.01 * s, z: wb.pelvis.z - 1.06 * s, sx: 1.4, sy: 0.32, sz: 1.6 }),
      hornCol,
      rigidSkin('pelvis'),
    ),
    // Body hull
    finalizePart(
      segmentCyl(
        wb.pelvis.x, wb.pelvis.y, wb.pelvis.z - 0.16 * s,
        wb.chest.x, wb.chest.y, wb.chest.z + 0.14 * s,
        0.135 * s, 0.21 * s, 6, false, 0, 0, 0, 2,
      ),
      scaleHide,
      blendPairSkin('pelvis', 'chest', wb.pelvis, wb.chest, 0.1, 0.9),
    ),
    // Thoracic chest keel + dorsal crest plates
    finalizePart(
      box(0.25 * s, 0.20 * s, 0.34 * s, { x: wb.chest.x, y: wb.chest.y - 0.04 * s, z: wb.chest.z - 0.02 * s }),
      bellyHide,
      rigidSkin('chest'),
    ),
    finalizePart(
      cone(0.046 * s, 0.15 * s, 3, { x: wb.chest.x, y: wb.chest.y + 0.16 * s, z: wb.chest.z + 0.04 * s, rx: -0.32 }, true),
      hornCol,
      rigidSkin('chest'),
    ),
    finalizePart(
      cone(0.042 * s, 0.14 * s, 3, { x: wb.spine.x, y: wb.spine.y + 0.15 * s, z: wb.spine.z + 0.02 * s, rx: -0.36 }, true),
      hornCol,
      rigidSkin('spine'),
    ),
    finalizePart(
      cone(0.036 * s, 0.12 * s, 3, { x: wb.pelvis.x, y: wb.pelvis.y + 0.12 * s, z: wb.pelvis.z - 0.02 * s, rx: -0.40 }, true),
      hornCol,
      rigidSkin('pelvis'),
    ),
    // Neck bridge + elongated skull + jaw + horns
    finalizePart(
      segmentCyl(wb.chest.x, wb.chest.y, wb.chest.z + 0.08 * s, wb.head.x, wb.head.y + 0.03 * s, wb.head.z + 0.06 * s, 0.13 * s, 0.095 * s, 5, true),
      scaleHide,
      blendPairSkin('chest', 'head', wb.chest, wb.head, 0.3, 0.95),
    ),
    finalizePart(
      cone(0.14 * s, 0.40 * s, 5, { x: wb.head.x, y: wb.head.y + 0.04 * s, z: wb.head.z + 0.22 * s, rx: Math.PI * 0.52 }),
      scaleHide,
      rigidSkin('head'),
    ),
    finalizePart(
      box(0.11 * s, 0.052 * s, 0.23 * s, { x: wb.head.x, y: wb.head.y - 0.02 * s, z: wb.head.z + 0.17 * s, rx: 0.14 }),
      bellyHide,
      rigidSkin('head'),
    ),
    finalizePart(
      octa(0.026 * s, { x: wb.head.x + 0.07 * s, y: wb.head.y + 0.06 * s, z: wb.head.z + 0.13 * s }),
      eyeAmber,
      rigidSkin('head'),
    ),
    finalizePart(
      octa(0.026 * s, { x: wb.head.x - 0.07 * s, y: wb.head.y + 0.06 * s, z: wb.head.z + 0.13 * s }),
      eyeAmber,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.036 * s, 0.24 * s, 4, { x: wb.head.x + 0.085 * s, y: wb.head.y + 0.14 * s, z: wb.head.z + 0.01 * s, rx: -0.95, rz: -0.25 }, true),
      hornCol,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.036 * s, 0.24 * s, 4, { x: wb.head.x - 0.085 * s, y: wb.head.y + 0.14 * s, z: wb.head.z + 0.01 * s, rx: -0.95, rz: 0.25 }, true),
      hornCol,
      rigidSkin('head'),
    ),
  );

  // Tucked raptor hind legs
  for (const side of ['L', 'R'] as const) {
    const hipBone: BoneName = side === 'L' ? 'hipL' : 'hipR';
    const kneeBone: BoneName = side === 'L' ? 'kneeL' : 'kneeR';
    const footBone: BoneName = side === 'L' ? 'footL' : 'footR';
    const pH = wb[hipBone];
    const pK = wb[kneeBone];
    const pF = wb[footBone];

    parts.push(
      finalizePart(
        segmentCyl(pH.x, pH.y, pH.z, pK.x, pK.y, pK.z, 0.052 * s, 0.038 * s, 4, false, 0, 0.01 * s, Math.PI * 0.25),
        scaleHide,
        limbSegmentSkin('pelvis', hipBone, kneeBone, pH, pK, 0.2, 0.3),
      ),
      finalizePart(
        segmentCone(pK.x, pK.y, pK.z, pF.x, pF.y, pF.z, 0.046 * s, 4, false, 0.01 * s),
        hornCol,
        limbSegmentSkin(hipBone, kneeBone, footBone, pK, pF, 0.25, 0.35),
      ),
    );
  }

  // Two-bay articulated wings mapped to shoulder -> elbow -> hand
  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? 1 : -1;
    const shBone: BoneName = side === 'L' ? 'shoulderL' : 'shoulderR';
    const elBone: BoneName = side === 'L' ? 'elbowL' : 'elbowR';
    const hdBone: BoneName = side === 'L' ? 'handL' : 'handR';
    const pSh = wb[shBone];
    const pEl = wb[elBone];
    const pHd = wb[hdBone];

    parts.push(
      // Shoulder root
      finalizePart(
        octa(0.072 * s, { x: pSh.x, y: pSh.y, z: pSh.z, sx: 1.25, sy: 0.75, sz: 1.2 }),
        scaleHide,
        blendPairSkin('chest', shBone, wb.chest, pSh, 0.5, 0.9),
      ),
      // Inner leading wing spar
      finalizePart(
        segmentCyl(pSh.x, pSh.y, pSh.z, pEl.x, pEl.y, pEl.z, 0.044 * s, 0.032 * s, 4, false, 0.01 * s, 0.01 * s, Math.PI * 0.25, 2),
        scaleHide,
        limbSegmentSkin('chest', shBone, elBone, pSh, pEl, 0.2, 0.28),
      ),
      // Inner cambered wing membrane
      finalizePart(
        cone(0.30 * s, 0.54 * s, 3, {
          x: (pSh.x + pEl.x) * 0.5,
          y: (pSh.y + pEl.y) * 0.5 - 0.02 * s,
          z: (pSh.z + pEl.z) * 0.5 - 0.22 * s,
          rx: -Math.PI * 0.5 + 0.14,
          rz: sign * 0.24,
          sx: 1.4,
          sz: 0.14,
        }),
        membrane,
        limbSegmentSkin('chest', shBone, elBone, pSh, pEl, 0.2, 0.28),
      ),
      // Outer wing spar
      finalizePart(
        segmentCyl(pEl.x, pEl.y, pEl.z, pHd.x, pHd.y, pHd.z, 0.032 * s, 0.016 * s, 4, false, 0.01 * s, 0, Math.PI * 0.25, 2),
        scaleHide,
        limbSegmentSkin(shBone, elBone, hdBone, pEl, pHd, 0.28, 0.25),
      ),
      // Mid-wing finger rib & wrist claw
      finalizePart(
        segmentCone(pEl.x, pEl.y, pEl.z, pEl.x + sign * 0.16 * s, pEl.y - 0.08 * s, pEl.z - 0.48 * s, 0.024 * s, 3, true, 0.01 * s),
        hornCol,
        rigidSkin(elBone),
      ),
      finalizePart(
        segmentCone(pEl.x, pEl.y, pEl.z, pEl.x + sign * 0.06 * s, pEl.y + 0.05 * s, pEl.z + 0.12 * s, 0.034 * s, 3, true),
        hornCol,
        rigidSkin(elBone),
      ),
      // Outer cambered wing membrane
      finalizePart(
        cone(0.28 * s, 0.60 * s, 3, {
          x: (pEl.x + pHd.x) * 0.5,
          y: (pEl.y + pHd.y) * 0.5 - 0.02 * s,
          z: (pEl.z + pHd.z) * 0.5 - 0.14 * s,
          rx: -Math.PI * 0.5 + 0.18,
          rz: sign * -0.36,
          sx: 1.38,
          sz: 0.13,
        }),
        membrane,
        limbSegmentSkin(shBone, elBone, hdBone, pEl, pHd, 0.28, 0.25),
      ),
    );
  }

  return { geometry: mergeSkinnedParts(parts), offsets };
}

function addArachnidLegPairParts(
  parts: THREE.BufferGeometry[],
  sideSign: 1 | -1,
  legs: [ArachnidLegSpec, ArachnidLegSpec],
  xRoot: number,
  yRoot: number,
  rBase: number,
  femurSides: number,
  s: number,
  rootBone: BoneName,
  kneeBone: BoneName,
  footBone: BoneName,
  pRoot: THREE.Vector3,
  pKnee: THREE.Vector3,
  pFoot: THREE.Vector3,
  legColor: number,
  clawColor: number,
): void {
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    const rx = sideSign * xRoot * s;
    const ry = yRoot * s;
    const rz = leg.zRoot * s;
    const kx = sideSign * leg.kneeX * s;
    const ky = leg.kneeY * s;
    const kz = leg.kneeZ * s;
    const ax = sideSign * leg.ankleX * s;
    const ay = leg.ankleY * s;
    const az = leg.ankleZ * s;
    const fx = sideSign * leg.footX * s;
    const fy = leg.footY * s;
    const fz = leg.footZ * s;

    parts.push(
      finalizePart(
        segmentCyl(rx, ry, rz, kx, ky, kz, rBase * s, rBase * 0.8 * s, femurSides, true, 0.02 * s, 0.014 * s, 0, 2),
        legColor,
        limbSegmentSkin(null, rootBone, kneeBone, pRoot, pKnee, 0, 0.3),
      ),
      finalizePart(
        segmentCyl(kx, ky, kz, ax, ay, az, rBase * 0.78 * s, rBase * 0.56 * s, 3, true, 0.014 * s, 0.012 * s),
        legColor,
        limbSegmentSkin(rootBone, kneeBone, footBone, pKnee, pFoot, 0.25, 0.3),
      ),
      finalizePart(
        segmentCone(ax, ay, az, fx, fy, fz, rBase * 0.58 * s, 3, false, 0.012 * s),
        clawColor,
        rigidSkin(footBone),
      ),
    );
  }
}

function buildSpiderGeometry(isBroodling: boolean): { geometry: THREE.BufferGeometry; offsets: BoneOffsets } {
  const archetype = isBroodling ? EnemyArchetype.Broodling : EnemyArchetype.BroodSpider;
  const s = getWorldScale(archetype);

  const bodyY = isBroodling ? 0.20 : 0.26;
  const legRootX = isBroodling ? 0.09 : 0.13;
  const legRootY = bodyY - (isBroodling ? 0.02 : 0.04);

  const offsets: BoneOffsets = {
    root: [0, 0, 0],
    pelvis: [0, bodyY * s, -0.06 * s],
    spine: [0, 0, 0.10 * s],
    chest: [0, 0, 0.14 * s],
    head: [0, 0.01 * s, 0.14 * s],
    hipL: [legRootX * s, -0.04 * s, 0.02 * s],
    kneeL: [0.16 * s, 0.14 * s, -0.04 * s],
    footL: [0.22 * s, -bodyY * s - 0.10 * s, -0.08 * s],
    hipR: [-legRootX * s, -0.04 * s, 0.02 * s],
    kneeR: [-0.16 * s, 0.14 * s, -0.04 * s],
    footR: [-0.22 * s, -bodyY * s - 0.10 * s, -0.08 * s],
    shoulderL: [legRootX * s, -0.04 * s, -0.02 * s],
    elbowL: [0.16 * s, 0.14 * s, 0.08 * s],
    handL: [0.22 * s, -bodyY * s - 0.10 * s, 0.08 * s],
    shoulderR: [-legRootX * s, -0.04 * s, -0.02 * s],
    elbowR: [-0.16 * s, 0.14 * s, 0.08 * s],
    handR: [-0.22 * s, -bodyY * s - 0.10 * s, 0.08 * s],
  };

  const wb = computeBoneWorldPositions(offsets);
  const parts: THREE.BufferGeometry[] = [];

  if (isBroodling) {
    const carapace = 0x993898;
    const legCol = 0x4f2654;
    const fangCol = 0xf0abfc;

    parts.push(
      finalizePart(
        ico(0.22 * s, { x: 0, y: (bodyY + 0.04) * s, z: -0.18 * s, sx: 0.9, sy: 0.78, sz: 1.24 }),
        carapace,
        rigidSkin('pelvis'),
      ),
      finalizePart(
        cone(0.048 * s, 0.15 * s, 3, { x: 0, y: (bodyY + 0.17) * s, z: -0.22 * s, rx: -0.45 }, true),
        fangCol,
        rigidSkin('pelvis'),
      ),
      finalizePart(
        octa(0.155 * s, { x: 0, y: bodyY * s, z: 0.14 * s, sx: 1.0, sy: 0.74, sz: 1.1 }),
        carapace,
        blendPairSkin('spine', 'chest', wb.spine, wb.chest, 0.25, 0.95),
      ),
      finalizePart(
        box(0.145 * s, 0.09 * s, 0.125 * s, { x: 0, y: (bodyY + 0.02) * s, z: 0.30 * s }),
        legCol,
        rigidSkin('head'),
      ),
      finalizePart(
        cone(0.03 * s, 0.12 * s, 3, { x: 0.052 * s, y: (bodyY - 0.02) * s, z: 0.40 * s, rx: 1.75 }),
        fangCol,
        rigidSkin('head'),
      ),
      finalizePart(
        cone(0.03 * s, 0.12 * s, 3, { x: -0.052 * s, y: (bodyY - 0.02) * s, z: 0.40 * s, rx: 1.75 }),
        fangCol,
        rigidSkin('head'),
      ),
    );

    const frontPair: [ArachnidLegSpec, ArachnidLegSpec] = [
      { zRoot: 0.18, kneeX: 0.25, kneeY: bodyY + 0.15, kneeZ: 0.28, ankleX: 0.37, ankleY: 0.08, ankleZ: 0.34, footX: 0.46, footY: 0, footZ: 0.40 },
      { zRoot: 0.11, kneeX: 0.27, kneeY: bodyY + 0.16, kneeZ: 0.13, ankleX: 0.41, ankleY: 0.08, ankleZ: 0.15, footX: 0.50, footY: 0, footZ: 0.17 },
    ];
    const rearPair: [ArachnidLegSpec, ArachnidLegSpec] = [
      { zRoot: 0.04, kneeX: 0.27, kneeY: bodyY + 0.16, kneeZ: -0.03, ankleX: 0.41, ankleY: 0.08, ankleZ: -0.06, footX: 0.50, footY: 0, footZ: -0.09 },
      { zRoot: -0.03, kneeX: 0.25, kneeY: bodyY + 0.15, kneeZ: -0.17, ankleX: 0.37, ankleY: 0.08, ankleZ: -0.26, footX: 0.46, footY: 0, footZ: -0.35 },
    ];

    addArachnidLegPairParts(parts, 1, frontPair, legRootX, legRootY, 0.03, 3, s, 'shoulderL', 'elbowL', 'handL', wb.shoulderL, wb.elbowL, wb.handL, legCol, fangCol);
    addArachnidLegPairParts(parts, -1, frontPair, legRootX, legRootY, 0.03, 3, s, 'shoulderR', 'elbowR', 'handR', wb.shoulderR, wb.elbowR, wb.handR, legCol, fangCol);
    addArachnidLegPairParts(parts, 1, rearPair, legRootX, legRootY, 0.03, 3, s, 'hipL', 'kneeL', 'footL', wb.hipL, wb.kneeL, wb.footL, legCol, fangCol);
    addArachnidLegPairParts(parts, -1, rearPair, legRootX, legRootY, 0.03, 3, s, 'hipR', 'kneeR', 'footR', wb.hipR, wb.kneeR, wb.footR, legCol, fangCol);

    return { geometry: mergeSkinnedParts(parts), offsets };
  }

  // BroodSpider
  const carapace = 0x62367a;
  const legCol = 0x3b2449;
  const fangCol = 0xe879f9;

  parts.push(
    finalizePart(
      ico(0.34 * s, { x: 0, y: (bodyY + 0.06) * s, z: -0.24 * s, sx: 0.98, sy: 0.84, sz: 1.3 }),
      carapace,
      rigidSkin('pelvis'),
    ),
    finalizePart(
      cone(0.052 * s, 0.18 * s, 3, { x: 0.105 * s, y: (bodyY + 0.25) * s, z: -0.22 * s, rx: -0.35, rz: -0.2 }, true),
      fangCol,
      rigidSkin('pelvis'),
    ),
    finalizePart(
      cone(0.052 * s, 0.18 * s, 3, { x: -0.105 * s, y: (bodyY + 0.25) * s, z: -0.22 * s, rx: -0.35, rz: 0.2 }, true),
      fangCol,
      rigidSkin('pelvis'),
    ),
    finalizePart(
      box(0.14 * s, 0.12 * s, 0.13 * s, { x: 0, y: bodyY * s, z: 0.01 * s }),
      legCol,
      rigidSkin('spine'),
    ),
    finalizePart(
      cyl(0.18 * s, 0.22 * s, 0.27 * s, 6, { x: 0, y: bodyY * s, z: 0.18 * s, rx: Math.PI * 0.5 }),
      carapace,
      rigidSkin('chest'),
    ),
    finalizePart(
      box(0.20 * s, 0.115 * s, 0.165 * s, { x: 0, y: (bodyY + 0.02) * s, z: 0.34 * s }),
      legCol,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.04 * s, 0.17 * s, 4, { x: 0.072 * s, y: (bodyY - 0.03) * s, z: 0.47 * s, rx: 1.78, rz: 0.15 }),
      fangCol,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.04 * s, 0.17 * s, 4, { x: -0.072 * s, y: (bodyY - 0.03) * s, z: 0.47 * s, rx: 1.78, rz: -0.15 }),
      fangCol,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.026 * s, 0.13 * s, 3, { x: 0.12 * s, y: (bodyY + 0.01) * s, z: 0.42 * s, rx: 1.4 }),
      carapace,
      rigidSkin('head'),
    ),
    finalizePart(
      cone(0.026 * s, 0.13 * s, 3, { x: -0.12 * s, y: (bodyY + 0.01) * s, z: 0.42 * s, rx: 1.4 }),
      carapace,
      rigidSkin('head'),
    ),
  );

  const frontPair: [ArachnidLegSpec, ArachnidLegSpec] = [
    { zRoot: 0.22, kneeX: 0.33, kneeY: bodyY + 0.19, kneeZ: 0.36, ankleX: 0.50, ankleY: 0.10, ankleZ: 0.44, footX: 0.62, footY: 0, footZ: 0.52 },
    { zRoot: 0.13, kneeX: 0.36, kneeY: bodyY + 0.20, kneeZ: 0.16, ankleX: 0.55, ankleY: 0.10, ankleZ: 0.19, footX: 0.68, footY: 0, footZ: 0.22 },
  ];
  const rearPair: [ArachnidLegSpec, ArachnidLegSpec] = [
    { zRoot: 0.04, kneeX: 0.36, kneeY: bodyY + 0.20, kneeZ: -0.04, ankleX: 0.55, ankleY: 0.10, ankleZ: -0.08, footX: 0.68, footY: 0, footZ: -0.12 },
    { zRoot: -0.04, kneeX: 0.33, kneeY: bodyY + 0.19, kneeZ: -0.22, ankleX: 0.50, ankleY: 0.10, ankleZ: -0.34, footX: 0.62, footY: 0, footZ: -0.46 },
  ];

  addArachnidLegPairParts(parts, 1, frontPair, legRootX, legRootY, 0.04, 4, s, 'shoulderL', 'elbowL', 'handL', wb.shoulderL, wb.elbowL, wb.handL, legCol, fangCol);
  addArachnidLegPairParts(parts, -1, frontPair, legRootX, legRootY, 0.04, 4, s, 'shoulderR', 'elbowR', 'handR', wb.shoulderR, wb.elbowR, wb.handR, legCol, fangCol);
  addArachnidLegPairParts(parts, 1, rearPair, legRootX, legRootY, 0.04, 4, s, 'hipL', 'kneeL', 'footL', wb.hipL, wb.kneeL, wb.footL, legCol, fangCol);
  addArachnidLegPairParts(parts, -1, rearPair, legRootX, legRootY, 0.04, 4, s, 'hipR', 'kneeR', 'footR', wb.hipR, wb.kneeR, wb.footR, legCol, fangCol);

  return { geometry: mergeSkinnedParts(parts), offsets };
}

function buildArchetypeAsset(archetype: EnemyArchetype): CachedArchetypeAsset {
  let built: { geometry: THREE.BufferGeometry; offsets: BoneOffsets };
  switch (archetype) {
    case EnemyArchetype.GoblinSkirmisher:
      built = buildGoblinSkirmisherGeometry();
      break;
    case EnemyArchetype.IroncladOrc:
      built = buildIroncladOrcGeometry();
      break;
    case EnemyArchetype.WraithWardedCultist:
      built = buildWraithWardedCultistGeometry();
      break;
    case EnemyArchetype.FellWyvern:
      built = buildFellWyvernGeometry();
      break;
    case EnemyArchetype.BroodSpider:
      built = buildSpiderGeometry(false);
      break;
    case EnemyArchetype.Broodling:
      built = buildSpiderGeometry(true);
      break;
    case EnemyArchetype.DarkShaman:
      built = buildDarkShamanGeometry();
      break;
    case EnemyArchetype.ArmoredSiegeTroll:
      built = buildArmoredSiegeTrollGeometry();
      break;
  }

  const matSpec = MATERIAL_SPECS[archetype];
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: matSpec.roughness,
    metalness: matSpec.metalness,
  });

  const [kx, ky, kz] = built.offsets.kneeL;
  const [fx, fy, fz] = built.offsets.footL;
  const upperLegLen = Math.hypot(kx, ky, kz);
  const lowerLegLen = Math.hypot(fx, fy, fz);

  return {
    geometry: built.geometry,
    material,
    offsets: built.offsets,
    upperLegLen,
    lowerLegLen,
    legLength: upperLegLen + lowerLegLen,
  };
}

function getOrCreateArchetypeAsset(archetype: EnemyArchetype): CachedArchetypeAsset {
  let asset = archetypeCache.get(archetype);
  if (!asset) {
    asset = buildArchetypeAsset(archetype);
    archetypeCache.set(archetype, asset);
  }
  return asset;
}

function instantiateBoneHierarchy(offsets: BoneOffsets): {
  bones: Record<BoneName, THREE.Bone>;
  boneArray: THREE.Bone[];
} {
  const bones = {} as Record<BoneName, THREE.Bone>;
  const boneArray: THREE.Bone[] = new Array(BONE_ORDER.length);

  for (let i = 0; i < BONE_ORDER.length; i++) {
    const name = BONE_ORDER[i];
    const bone = new THREE.Bone();
    bone.name = name;
    const [x, y, z] = offsets[name];
    bone.position.set(x, y, z);

    const parentName = BONE_PARENT[name];
    if (parentName !== null) {
      bones[parentName].add(bone);
    }

    bones[name] = bone;
    boneArray[i] = bone;
  }

  return { bones, boneArray };
}

/**
 * Creates an articulated 17-bone SkinnedMesh rig for the given enemy archetype,
 * backed by cached per-archetype BufferGeometry and MeshStandardMaterial.
 */
export function createIntruderRig(archetype: string): IntruderRig {
  const resolved = resolveArchetype(archetype);
  const asset = getOrCreateArchetypeAsset(resolved);
  const { bones, boneArray } = instantiateBoneHierarchy(asset.offsets);

  const mesh = new THREE.SkinnedMesh(asset.geometry, asset.material);
  mesh.name = `intruder_${resolved}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  mesh.add(bones.root);
  mesh.updateMatrixWorld(true);

  const skeleton = new THREE.Skeleton(boneArray);
  mesh.bind(skeleton);

  return {
    mesh,
    skeleton,
    bones,
    legLength: asset.legLength,
    upperLegLen: asset.upperLegLen,
    lowerLegLen: asset.lowerLegLen,
    archetype,
    disposeInstance: () => {
      skeleton.dispose();
    },
  };
}

/**
 * Creates a default zeroed LocomotionState ready for per-frame updates.
 */
export function createInitialLocomotionState(): LocomotionState {
  return {
    phase: 0,
    speed: 0,
    heading: 0,
    angularVel: 0,
    slopePitch: 0,
    hitImpulse: new THREE.Vector3(0, 0, 0),
    hitTimer: 0,
    attackTimer: 0,
    slowFactor: 1,
    isDying: false,
    deathProgress: 0,
    lodTier: 0,
  };
}

/**
 * Disposes all cached archetype BufferGeometries and Materials and clears the cache.
 */
export function disposeRigArchetypeCache(): void {
  archetypeCache.forEach((asset) => {
    asset.geometry.dispose();
    asset.material.dispose();
  });
  archetypeCache.clear();
}
