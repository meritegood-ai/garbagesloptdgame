import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PbrMaterialSet } from './pbrMaterialFactory';
import { BuildPadConfig, LaneId, LevelConfig, PadCategory, Vec3Data } from './types';

type PbrMaterialSetWithValley = PbrMaterialSet & {
  valleyGrass?: THREE.MeshStandardMaterial;
};

interface GeometryBuckets {
  ashlar: THREE.BufferGeometry[];
  granite: THREE.BufferGeometry[];
  slateRoof: THREE.BufferGeometry[];
  orcIron: THREE.BufferGeometry[];
  charredTimber: THREE.BufferGeometry[];
  emberGlow: THREE.BufferGeometry[];
}

interface BrazierLightTrack {
  light: THREE.PointLight;
  baseIntensity: number;
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
}

interface FlameSiteSpec {
  x: number;
  y: number;
  z: number;
  scale: number;
  isTorch: boolean;
  phase: number;
}

interface FlameInstanceData {
  baseX: number;
  baseY: number;
  baseZ: number;
  baseScaleXZ: number;
  baseScaleY: number;
  phase: number;
  speed: number;
  tiltBiasX: number;
  tiltBiasZ: number;
}

interface EmberSparkData {
  originX: number;
  originY: number;
  originZ: number;
  riseHeight: number;
  speed: number;
  phase: number;
  radius: number;
  baseScale: number;
}

interface AnimatedBannerSpec {
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  width: number;
  height: number;
  normalX: number;
  normalZ: number;
  phase: number;
  billowBias: number;
  rippleAmp: number;
}

interface AnimatedBannerSlice {
  startVertex: number;
  cols: number;
  rows: number;
  normalX: number;
  normalZ: number;
  tangentX: number;
  tangentZ: number;
  phase: number;
  billowBias: number;
  rippleAmp: number;
}

interface RoadSample {
  x: number;
  z: number;
  rx: number;
  rz: number;
  tx: number;
  tz: number;
}

type Level4RibbonMode = 'west' | 'branchNorth' | 'branchSouth' | 'east';

const SPLIT_X = -13.5;
const REJOIN_X = 13.0;

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3(1, 1, 1);
const _mat = new THREE.Matrix4();
const _color = new THREE.Color();

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function hash2D(ix: number, iz: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;

  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);

  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm4(x: number, z: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < 4; i++) {
    sum += valueNoise2D(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

function ridgedFbm3(x: number, z: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < 3; i++) {
    const n = valueNoise2D(x * freq, z * freq);
    const ridge = 1 - Math.abs(2 * n - 1);
    sum += ridge * ridge * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.11;
  }
  return sum / norm;
}

function fbm3D(x: number, y: number, z: number): number {
  const a = Math.sin(x * 2.1 + y * 1.7 + z * 2.5);
  const b = Math.sin(x * 4.7 - y * 3.3 + z * 4.1) * 0.5;
  const c = Math.cos(x * 8.3 + y * 6.9 - z * 7.7) * 0.25;
  return (a + b + c) / 1.75;
}

function distSqPointToSegmentXZ(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq <= 1e-8) {
    const dx = px - ax;
    const dz = pz - az;
    return dx * dx + dz * dz;
  }
  const t = clamp01(((px - ax) * abx + (pz - az) * abz) / lenSq);
  const cx = ax + abx * t;
  const cz = az + abz * t;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz;
}

function minDistToLanePolylineXZ(px: number, pz: number, pts: Vec3Data[] | undefined): number {
  if (!pts || pts.length < 2) return Infinity;
  let minSq = Infinity;

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    let ax = a.x;
    let az = a.z;
    let bx = b.x;
    let bz = b.z;

    if (i === 0) {
      const dx = ax - bx;
      const dz = az - bz;
      const len = Math.hypot(dx, dz) || 1;
      ax += (dx / len) * 2.2;
      az += (dz / len) * 2.2;
    }
    if (i === pts.length - 2) {
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz) || 1;
      bx += (dx / len) * 2.4;
      bz += (dz / len) * 2.4;
    }

    const dSq = distSqPointToSegmentXZ(px, pz, ax, az, bx, bz);
    if (dSq < minSq) minSq = dSq;
  }

  return Math.sqrt(minSq);
}

/**
 * Continuous 140x140 valley & twin-branch ridge height function for Level 4 (Twin-Branch Rejoin).
 * Keeps `y = 0` along BranchNorth, BranchSouth, the shared west entry & east rejoin corridors,
 * and around all build pads, rising smoothly into rugged rocky valley flanks and a central
 * split-island ridge between the two branches.
 */
export function sampleLevel4TerrainHeight(x: number, z: number, levelCfg: LevelConfig): number {
  const dNorth = minDistToLanePolylineXZ(x, z, levelCfg.lanes[LaneId.BranchNorth]);
  const dSouth = minDistToLanePolylineXZ(x, z, levelCfg.lanes[LaneId.BranchSouth]);
  const dRoad = Math.min(dNorth, dSouth);

  let dPadSq = Infinity;
  for (let i = 0; i < levelCfg.pads.length; i++) {
    const p = levelCfg.pads[i].position;
    const dx = x - p.x;
    const dz = z - p.z;
    const sq = dx * dx + dz * dz;
    if (sq < dPadSq) dPadSq = sq;
  }
  const dPad = Math.sqrt(dPadSq);

  const roadMask = smoothstep(2.1, 5.15, dRoad);
  const padMask = smoothstep(2.0, 4.25, dPad);
  const corridorMask = roadMask * padMask;
  if (corridorMask <= 0) {
    return 0;
  }

  // Central rocky split-island ridge nestled between BranchNorth and BranchSouth
  const islandX = smoothstep(-11.2, -5.5, x) * (1 - smoothstep(4.5, 10.2, x));
  const islandZ = 1 - smoothstep(1.5, 5.2, Math.abs(z));
  const islandNoise = 0.64 + 0.54 * ridgedFbm3(x * 0.12 + 3.4, z * 0.12 - 2.9);
  const centralIslandY = islandX * islandZ * 2.25 * islandNoise;

  // Flanking canyon shoulders along the West entry & East rejoin corridors
  const isSouthForeground = z > 13.5 && Math.abs(x) < 18.5;
  const southSightAtten = isSouthForeground ? 0.42 : 1.0;

  const rejoinWallX = smoothstep(10.5, 13.5, x) * (1 - smoothstep(19.5, 25.5, x));
  const rejoinWallZ = smoothstep(4.6, 8.8, Math.abs(z));
  const rejoinRidgeY = rejoinWallX * rejoinWallZ * 2.55 * southSightAtten;

  const westWallX = smoothstep(-13.5, -16.5, x) * (1 - smoothstep(-23.0, -28.0, x));
  const westWallZ = smoothstep(4.6, 9.0, Math.abs(z));
  const westRidgeY = westWallX * westWallZ * 2.2 * southSightAtten;

  // Outer elliptical valley bowl rising smoothly into rugged rocky flanks
  const ellipticalR = Math.hypot(x / 22.0, z / 14.5);
  const warp = (fbm4(x * 0.036 + 5.1, z * 0.036 - 3.9) - 0.5) * 0.14;
  const warpedR = ellipticalR + warp;

  let outerBowlY = 0;
  if (warpedR > 0.96) {
    const bowlMask = smoothstep(0.96, 1.52, warpedR);
    const excess = warpedR - 0.96;
    const baseRise = bowlMask * (1.85 + 5.0 * Math.pow(excess, 1.18));

    const hills = fbm4(x * 0.044 - 2.8, z * 0.044 + 6.9);
    const ridges = ridgedFbm3(x * 0.078 + 8.4, z * 0.078 - 5.1);
    const flankWeight = smoothstep(1.2, 2.45, warpedR);
    const terrainMod = 0.56 + 0.52 * hills + 0.48 * ridges * flankWeight;

    outerBowlY = baseRise * terrainMod * southSightAtten;
  }

  return Math.max(centralIslandY, rejoinRidgeY, westRidgeY, outerBowlY) * corridorMask;
}

function normalizeForMerge(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geo;
  if (g.index) {
    g = geo.toNonIndexed();
    geo.dispose();
  }
  if (!g.hasAttribute('normal')) {
    g.computeVertexNormals();
  }
  if (!g.hasAttribute('uv')) {
    const count = g.getAttribute('position').count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      g.deleteAttribute(attrName);
    }
  }
  return g;
}

function pushGeo(
  bucket: THREE.BufferGeometry[],
  geo: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): void {
  _euler.set(rx, ry, rz, 'XYZ');
  _quat.setFromEuler(_euler);
  _pos.set(x, y, z);
  _mat.compose(_pos, _quat, _scale);
  geo.applyMatrix4(_mat);
  bucket.push(normalizeForMerge(geo));
}

function localToWorldXZ(
  originX: number,
  originY: number,
  originZ: number,
  parentRotY: number,
  lx: number,
  ly: number,
  lz: number,
): [number, number, number] {
  const cos = Math.cos(parentRotY);
  const sin = Math.sin(parentRotY);
  return [
    originX + lx * cos + lz * sin,
    originY + ly,
    originZ - lx * sin + lz * cos,
  ];
}

function pushLocalGeo(
  bucket: THREE.BufferGeometry[],
  geo: THREE.BufferGeometry,
  originX: number,
  originY: number,
  originZ: number,
  parentRotY: number,
  lx: number,
  ly: number,
  lz: number,
  rx = 0,
  ry = 0,
  rz = 0,
): void {
  const [wx, wy, wz] = localToWorldXZ(originX, originY, originZ, parentRotY, lx, ly, lz);

  const localEuler = new THREE.Euler(rx, ry, rz, 'XYZ');
  const localQuat = new THREE.Quaternion().setFromEuler(localEuler);
  const parentQuat = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 1, 0),
    parentRotY,
  );
  parentQuat.multiply(localQuat);

  _pos.set(wx, wy, wz);
  _mat.compose(_pos, parentQuat, _scale);
  geo.applyMatrix4(_mat);
  bucket.push(normalizeForMerge(geo));
}

function createGablePrismGeometry(width: number, height: number, depth: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  const pushTri = (
    ax: number, ay: number, az: number, au: number, av: number,
    bx: number, by: number, bz: number, bu: number, bv: number,
    cx: number, cy: number, cz: number, cu: number, cv: number,
    nx: number, ny: number, nz: number,
  ) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    uvs.push(au, av, bu, bv, cu, cv);
  };

  pushTri(-hw, 0, hd, 0, 0, hw, 0, hd, 1, 0, 0, height, hd, 0.5, 1, 0, 0, 1);
  pushTri(hw, 0, -hd, 0, 0, -hw, 0, -hd, 1, 0, 0, height, -hd, 0.5, 1, 0, 0, -1);

  pushTri(-hw, 0, -hd, 0, 0, hw, 0, -hd, 1, 0, hw, 0, hd, 1, 1, 0, -1, 0);
  pushTri(-hw, 0, -hd, 0, 0, hw, 0, hd, 1, 1, -hw, 0, hd, 0, 1, 0, -1, 0);

  const len = Math.hypot(height, hw) || 1;
  const lnx = -height / len;
  const lny = hw / len;
  pushTri(-hw, 0, -hd, 0, 0, -hw, 0, hd, 1, 0, 0, height, hd, 1, 1, lnx, lny, 0);
  pushTri(-hw, 0, -hd, 0, 0, 0, height, hd, 1, 1, 0, height, -hd, 0, 1, lnx, lny, 0);

  const rnx = height / len;
  const rny = hw / len;
  pushTri(hw, 0, hd, 0, 0, hw, 0, -hd, 1, 0, 0, height, -hd, 1, 1, rnx, rny, 0);
  pushTri(hw, 0, hd, 0, 0, 0, height, -hd, 1, 1, 0, height, hd, 0, 1, rnx, rny, 0);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geo;
}

function flushMergedBucket(
  arenaRoot: THREE.Group,
  geos: THREE.BufferGeometry[],
  material: THREE.Material,
  castShadow: boolean,
  receiveShadow: boolean,
): void {
  if (geos.length === 0) return;
  const merged = mergeGeometries(geos, false);
  for (const g of geos) {
    g.dispose();
  }
  geos.length = 0;
  if (!merged) return;

  const mesh = new THREE.Mesh(merged, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  arenaRoot.add(mesh);
}

function buildExtendedCurve(rawPts: Vec3Data[], extendStart: number, extendEnd: number): THREE.CatmullRomCurve3 {
  const pts = rawPts.map((p) => new THREE.Vector3(p.x, 0, p.z));
  if (extendStart > 0 && pts.length >= 2) {
    const dir = new THREE.Vector3().subVectors(pts[0], pts[1]).normalize();
    pts[0] = pts[0].clone().addScaledVector(dir, extendStart);
  }
  if (extendEnd > 0 && pts.length >= 2) {
    const last = pts.length - 1;
    const dir = new THREE.Vector3().subVectors(pts[last], pts[last - 1]).normalize();
    pts[last] = pts[last].clone().addScaledVector(dir, extendEnd);
  }
  return new THREE.CatmullRomCurve3(pts);
}

function findCurveParameterNearPoint(
  curve: THREE.CatmullRomCurve3,
  targetX: number,
  targetZ: number,
  samples = 220,
): number {
  let bestT = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const p = curve.getPointAt(t);
    const dx = p.x - targetX;
    const dz = p.z - targetZ;
    const sq = dx * dx + dz * dz;
    if (sq < bestDistSq) {
      bestDistSq = sq;
      bestT = t;
    }
  }
  return bestT;
}

/**
 * Builds a recessed 5-column road ribbon for Level 4.
 * Clamps vertices cleanly along `x = SPLIT_X` (-13.5), `x = REJOIN_X` (13.0), and `z = 0`
 * at the Y-split and Y-rejoin so the shared West entry, North/South branches, and shared
 * East rejoin meet edge-to-edge with zero overlapping triangles and zero z-fighting.
 */
function buildLevel4RoadRibbon(
  curve: THREE.CatmullRomCurve3,
  width: number,
  segments: number,
  tStart: number,
  tEnd: number,
  levelCfg: LevelConfig,
  mode: Level4RibbonMode,
  initialArcLen = 0,
): { geometry: THREE.BufferGeometry; samples: RoadSample[]; endArcLen: number } {
  const halfW = width * 0.5;
  const skirtW = halfW + 0.16;
  const cols = 5;
  const offsets = [-skirtW, -halfW, 0, halfW, skirtW];
  const yOffsets = [-0.04, 0.012, 0.025, 0.012, -0.04];
  const vCoords = [0.0, 0.0, 0.5, 1.0, 1.0];

  const vertexCount = (segments + 1) * cols;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const indices: number[] = [];
  const samples: RoadSample[] = [];

  let arcLen = initialArcLen;
  let prevX = 0;
  let prevZ = 0;

  for (let i = 0; i <= segments; i++) {
    const frac = i / segments;
    const t = tStart + frac * (tEnd - tStart);
    const pt = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);

    let cx = pt.x;
    let cz = pt.z;
    let tx = tan.x;
    let tz = tan.z;

    if (mode === 'west' && i === segments) {
      cx = SPLIT_X;
      cz = 0;
      tx = 1;
      tz = 0;
    } else if ((mode === 'branchNorth' || mode === 'branchSouth') && i === 0) {
      cx = SPLIT_X;
      cz = 0;
      tx = 1;
      tz = 0;
    } else if ((mode === 'branchNorth' || mode === 'branchSouth') && i === segments) {
      cx = REJOIN_X;
      cz = 0;
      tx = 1;
      tz = 0;
    } else if (mode === 'east' && i === 0) {
      cx = REJOIN_X;
      cz = 0;
      tx = 1;
      tz = 0;
    }

    const tanLen = Math.hypot(tx, tz) || 1;
    tx /= tanLen;
    tz /= tanLen;
    const rx = -tz;
    const rz = tx;

    if (i > 0) {
      arcLen += Math.hypot(cx - prevX, cz - prevZ);
    }
    prevX = cx;
    prevZ = cz;

    samples.push({ x: cx, z: cz, rx, rz, tx, tz });
    const u = arcLen / 22.0;

    for (let k = 0; k < cols; k++) {
      let vx = cx + rx * offsets[k];
      let vz = cz + rz * offsets[k];
      let yOff = yOffsets[k];
      let vCoord = vCoords[k];

      if (mode === 'west') {
        if (vx > SPLIT_X) vx = SPLIT_X;
      } else if (mode === 'east') {
        if (vx < REJOIN_X) vx = REJOIN_X;
      } else {
        if (vx < SPLIT_X) vx = SPLIT_X;
        if (vx > REJOIN_X) vx = REJOIN_X;

        if (vx < -9.5 || vx > 9.0) {
          if (mode === 'branchNorth' && vz > 0) {
            vz = 0;
            yOff = 0.025;
            vCoord = clamp01(0.5 + (vz - cz) / width);
          } else if (mode === 'branchSouth' && vz < 0) {
            vz = 0;
            yOff = 0.025;
            vCoord = clamp01(0.5 + (vz - cz) / width);
          }
        }
      }

      const terrainY = sampleLevel4TerrainHeight(vx, vz, levelCfg);
      const vy = terrainY + yOff;

      const vIdx = i * cols + k;
      positions[vIdx * 3] = vx;
      positions[vIdx * 3 + 1] = vy;
      positions[vIdx * 3 + 2] = vz;

      normals[vIdx * 3] = 0;
      normals[vIdx * 3 + 1] = 1;
      normals[vIdx * 3 + 2] = 0;

      uvs[vIdx * 2] = u;
      uvs[vIdx * 2 + 1] = vCoord;
    }

    if (i > 0) {
      const rowPrev = (i - 1) * cols;
      const rowCurr = i * cols;
      for (let k = 0; k < cols - 1; k++) {
        const a = rowPrev + k;
        const b = rowPrev + k + 1;
        const c = rowCurr + k;
        const d = rowCurr + k + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  return { geometry: geo, samples, endArcLen: arcLen };
}

function minDistToSampleSegmentsXZ(
  x: number,
  z: number,
  samples: Array<{ x: number; z: number }>,
): number {
  if (samples.length === 0) return Infinity;
  if (samples.length === 1) {
    return Math.hypot(x - samples[0].x, z - samples[0].z);
  }
  let minSq = Infinity;
  for (let i = 0; i < samples.length - 1; i++) {
    const dSq = distSqPointToSegmentXZ(
      x,
      z,
      samples[i].x,
      samples[i].z,
      samples[i + 1].x,
      samples[i + 1].z,
    );
    if (dSq < minSq) minSq = dSq;
  }
  return Math.sqrt(minSq);
}

function appendRoadEdgingBlocks(
  curbGeos: THREE.BufferGeometry[],
  samples: RoadSample[],
  halfWidth: number,
  otherBranches: Array<{ samples: RoadSample[]; halfWidth: number }>,
  levelCfg: LevelConfig,
  rand: () => number,
): void {
  const mat4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3(1, 1, 1);

  let accum = 0;
  let nextLeft = 0.25;
  let nextRight = 0.55;

  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    accum += segLen;

    const curvature = Math.hypot(b.tx - a.tx, b.tz - a.tz) / Math.max(0.05, segLen);
    const isTightBend = curvature > 0.22;

    const placeKerb = (side: -1 | 1) => {
      const curbOffset = halfWidth + 0.16 + (rand() - 0.5) * 0.03;
      const kx = b.x + b.rx * curbOffset * side;
      const kz = b.z + b.rz * curbOffset * side;

      // Skip kerbstones inside gate footprints
      if (kx < -20.5 || kx > 17.8) return;

      const stoneLen = isTightBend ? 0.38 + rand() * 0.14 : 0.6 + rand() * 0.32;
      const stoneWidth = 0.19 + rand() * 0.05;
      const stoneHeight = 0.095 + rand() * 0.04;

      const yawJitter = isTightBend ? (rand() - 0.5) * 0.04 : (rand() - 0.5) * 0.08;
      const yaw = Math.atan2(b.tx, b.tz) + yawJitter;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const halfLen = stoneLen * 0.5;
      const halfStoneW = stoneWidth * 0.5;
      const inX = -b.rx * side;
      const inZ = -b.rz * side;

      // 6-point clearance check so kerbstones never cross this road, merging branches, or build pads
      const checkPts: Array<[number, number]> = [
        [kx, kz],
        [kx + fx * halfLen, kz + fz * halfLen],
        [kx - fx * halfLen, kz - fz * halfLen],
        [kx + inX * halfStoneW, kz + inZ * halfStoneW],
        [kx + fx * halfLen + inX * halfStoneW, kz + fz * halfLen + inZ * halfStoneW],
        [kx - fx * halfLen + inX * halfStoneW, kz - fz * halfLen + inZ * halfStoneW],
      ];

      for (let p = 0; p < checkPts.length; p++) {
        const [px, pz] = checkPts[p];
        if (minDistToSampleSegmentsXZ(px, pz, samples) < halfWidth + 0.02) {
          return;
        }
        for (let o = 0; o < otherBranches.length; o++) {
          const other = otherBranches[o];
          if (
            other.samples.length > 0 &&
            minDistToSampleSegmentsXZ(px, pz, other.samples) < other.halfWidth + 0.08
          ) {
            return;
          }
        }
        for (let k = 0; k < levelCfg.pads.length; k++) {
          const pad = levelCfg.pads[k].position;
          if (Math.hypot(px - pad.x, pz - pad.z) < 1.18) {
            return;
          }
        }
      }

      const terrainY = sampleLevel4TerrainHeight(kx, kz, levelCfg);
      const box = new THREE.BoxGeometry(stoneWidth, stoneHeight, stoneLen);
      const tiltX = (rand() - 0.5) * 0.05;
      const tiltZ = (rand() - 0.5) * 0.05;

      pos.set(kx, terrainY + stoneHeight * 0.5 - 0.02, kz);
      euler.set(tiltX, yaw, tiltZ);
      quat.setFromEuler(euler);
      mat4.compose(pos, quat, scale);
      box.applyMatrix4(mat4);
      curbGeos.push(normalizeForMerge(box));
    };

    const stepAdvance = isTightBend ? 0.52 + rand() * 0.16 : 0.78 + rand() * 0.34;
    if (accum >= nextLeft) {
      placeKerb(-1);
      nextLeft = accum + stepAdvance;
    }
    if (accum >= nextRight) {
      placeKerb(1);
      nextRight = accum + stepAdvance;
    }
  }
}

function appendPadPlinthGeometry(
  plinthGeos: THREE.BufferGeometry[],
  pad: BuildPadConfig,
  baseY: number,
): void {
  const { x, z } = pad.position;
  const mat4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3(1, 1, 1);

  const pushTransformed = (
    geo: THREE.BufferGeometry,
    gx: number,
    gy: number,
    gz: number,
    rotY = 0,
  ) => {
    pos.set(gx, gy, gz);
    euler.set(0, rotY, 0);
    quat.setFromEuler(euler);
    mat4.compose(pos, quat, scale);
    geo.applyMatrix4(mat4);
    plinthGeos.push(normalizeForMerge(geo));
  };

  // Compact tapered stone plinths (<= 1.08 outer radius for tight-bend clearance)
  const apron = new THREE.CylinderGeometry(0.9, 1.04, 0.14, 8);
  pushTransformed(apron, x, baseY + 0.04, z, Math.PI / 8);

  if (
    pad.category === PadCategory.PrimeJunction ||
    pad.category === PadCategory.ElevatedOverlook
  ) {
    const outerTier = new THREE.CylinderGeometry(0.98, 1.08, 0.09, 8);
    pushTransformed(outerTier, x, baseY + 0.015, z, Math.PI / 8);
  }

  const blockCount = pad.category === PadCategory.PrimeJunction ? 8 : 4;
  const blockRadius = pad.category === PadCategory.PrimeJunction ? 0.88 : 0.84;
  for (let i = 0; i < blockCount; i++) {
    const angle = (i * Math.PI * 2) / blockCount + Math.PI / 8;
    const bx = x + Math.cos(angle) * blockRadius;
    const bz = z + Math.sin(angle) * blockRadius;
    const block = new THREE.BoxGeometry(0.34, 0.12, 0.22);
    pushTransformed(block, bx, baseY + 0.04, bz, -angle + Math.PI / 2);
  }
}

function addRejoinRetainingWalls(
  buckets: GeometryBuckets,
  levelCfg: LevelConfig,
): void {
  // 1. Carved ashlar retaining walls flanking the East rejoin choke behind B_R1/B_R3 (North)
  //    and B_R2/B_R4 (South). North wall is taller (2.3m) with merlons; South is lower (1.35m).
  const walls: Array<{ side: -1 | 1; wallH: number; zPos: number }> = [
    { side: -1, wallH: 2.3, zPos: -4.55 },
    { side: 1, wallH: 1.35, zPos: 4.55 },
  ];

  for (const { side, wallH, zPos } of walls) {
    const baseY = Math.min(0, sampleLevel4TerrainHeight(14.4, zPos, levelCfg));
    const spanLen = 6.6; // x from 11.1 to 17.7
    const centerX = 14.4;

    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(spanLen, 0.9, 1.15),
      centerX,
      baseY + 0.25,
      zPos,
    );
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(spanLen - 0.2, wallH, 0.82),
      centerX,
      baseY + wallH * 0.5 + 0.35,
      zPos,
    );
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(spanLen, 0.22, 0.96),
      centerX,
      baseY + wallH + 0.42,
      zPos,
    );

    const buttressXs = [11.4, 13.5, 15.6, 17.4];
    for (const bx of buttressXs) {
      pushGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(0.72, wallH + 0.72, 1.22),
        bx,
        baseY + (wallH + 0.72) * 0.5 - 0.08,
        zPos - side * 0.1,
      );
      pushGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(0.84, 0.24, 1.34),
        bx,
        baseY + wallH + 0.72,
        zPos - side * 0.1,
      );
    }

    if (side === -1) {
      for (let mx = 11.9; mx <= 16.9; mx += 1.25) {
        pushGeo(
          buckets.ashlar,
          new THREE.BoxGeometry(0.56, 0.48, 0.34),
          mx,
          baseY + wallH + 0.76,
          zPos + 0.28,
        );
      }
    }
  }

  // 2. Low carved ashlar parapet curbs in the gap between B_R1/B_R3 and B_R2/B_R4 (x = 13.5, |z| = 2.35)
  for (const side of [-1, 1]) {
    const gz = side * 2.35;
    pushGeo(buckets.ashlar, new THREE.BoxGeometry(1.06, 0.32, 0.34), 13.5, 0.15, gz);
    pushGeo(buckets.ashlar, new THREE.BoxGeometry(0.32, 0.48, 0.42), 13.06, 0.23, gz);
    pushGeo(buckets.ashlar, new THREE.BoxGeometry(0.32, 0.48, 0.42), 13.94, 0.23, gz);
  }

  // 3. Low flanking retaining curbs along the West entry between the Orc gate and split pads (x = -18.2, |z| = 2.5)
  for (const side of [-1, 1]) {
    const gz = side * 2.55;
    pushGeo(buckets.ashlar, new THREE.BoxGeometry(1.45, 0.36, 0.4), -18.2, 0.17, gz);
    pushGeo(buckets.ashlar, new THREE.BoxGeometry(0.38, 0.54, 0.48), -18.85, 0.26, gz);
    pushGeo(buckets.ashlar, new THREE.BoxGeometry(0.38, 0.54, 0.48), -17.55, 0.26, gz);
  }
}

function addGondorianEastGatehouse(
  buckets: GeometryBuckets,
  sampleHeight: (x: number, z: number) => number,
  brazierLights: BrazierLightTrack[],
  flameSites: FlameSiteSpec[],
  bannerSpecs: AnimatedBannerSpec[],
  arenaRoot: THREE.Group,
): void {
  const gx = 19.2;
  const gz = 0.0;
  const baseY = sampleHeight(gx, gz);
  const foot = -0.65;

  // Twin austere octagonal watchtowers flanking the East exit
  for (const zOff of [-2.95, 2.95]) {
    const tx = gx + 0.25;
    const tz = gz + zOff;
    const towerGround = Math.min(baseY, sampleHeight(tx, tz));

    pushGeo(
      buckets.ashlar,
      new THREE.CylinderGeometry(1.56, 1.84, 1.5 - foot, 8),
      tx,
      towerGround + (1.5 + foot) * 0.5,
      tz,
    );
    pushGeo(
      buckets.ashlar,
      new THREE.CylinderGeometry(1.3, 1.46, 5.1, 8),
      tx,
      towerGround + 1.5 + 2.55,
      tz,
    );

    for (const ang of [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]) {
      pushGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(0.42, 4.3, 0.52),
        tx + Math.cos(ang) * 1.36,
        towerGround + 2.15,
        tz + Math.sin(ang) * 1.36,
        0,
        -ang,
        0,
      );
      pushGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(0.56, 1.7, 0.66),
        tx + Math.cos(ang) * 1.52,
        towerGround + 0.85,
        tz + Math.sin(ang) * 1.52,
        0,
        -ang,
        0,
      );
    }

    pushGeo(
      buckets.ashlar,
      new THREE.CylinderGeometry(1.56, 1.32, 0.72, 8),
      tx,
      towerGround + 6.72,
      tz,
    );

    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
      pushGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(0.36, 0.65, 0.56),
        tx + Math.cos(ang) * 1.36,
        towerGround + 7.36,
        tz + Math.sin(ang) * 1.36,
        0,
        -ang,
        0,
      );
    }

    // Dark weathered slate spire (NO royal blue) + iron finial
    pushGeo(
      buckets.slateRoof,
      new THREE.ConeGeometry(1.44, 2.85, 8),
      tx,
      towerGround + 8.5,
      tz,
    );
    pushGeo(
      buckets.orcIron,
      new THREE.CylinderGeometry(0.16, 0.24, 0.22, 6),
      tx,
      towerGround + 9.9,
      tz,
    );
    pushGeo(
      buckets.orcIron,
      new THREE.ConeGeometry(0.1, 0.65, 4),
      tx,
      towerGround + 10.28,
      tz,
    );

    // Muted weathered slate-charcoal Gondorian banner on West face
    const bannerX = tx - 1.76;
    pushGeo(
      buckets.charredTimber,
      new THREE.CylinderGeometry(0.05, 0.05, 1.05, 6),
      bannerX,
      towerGround + 5.25,
      tz,
      Math.PI * 0.5,
      0,
      0,
    );
    pushGeo(
      buckets.orcIron,
      new THREE.BoxGeometry(0.32, 0.08, 0.08),
      bannerX + 0.16,
      towerGround + 5.25,
      tz,
    );
    bannerSpecs.push({
      anchorX: bannerX,
      anchorY: towerGround + 5.22,
      anchorZ: tz,
      width: 0.78,
      height: 2.48,
      normalX: -1,
      normalZ: 0,
      phase: zOff < 0 ? 0.45 : 2.25,
      billowBias: 0.09,
      rippleAmp: 0.11,
    });
  }

  // Central gatehouse bridge & arched portal
  pushGeo(buckets.ashlar, new THREE.BoxGeometry(2.2, 2.05, 4.35), gx + 0.35, baseY + 4.45, gz);
  for (const side of [-1, 1]) {
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(1.4, 3.6, 0.65),
      gx - 0.4,
      baseY + 1.8,
      gz + side * 1.54,
    );
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(1.56, 0.5, 0.85),
      gx - 0.4,
      baseY + 3.45,
      gz + side * 1.4,
    );
  }
  pushGeo(buckets.ashlar, new THREE.BoxGeometry(0.32, 0.72, 3.25), gx - 0.84, baseY + 3.82, gz);
  pushGeo(buckets.ashlar, new THREE.BoxGeometry(0.42, 0.88, 0.68), gx - 0.86, baseY + 4.02, gz);

  // Recessed battlements & dark slate gable cap
  pushGeo(buckets.ashlar, new THREE.BoxGeometry(0.34, 0.32, 3.85), gx - 0.58, baseY + 5.62, gz);
  for (let i = -2; i <= 2; i++) {
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(0.36, 0.62, 0.46),
      gx - 0.58,
      baseY + 6.08,
      gz + i * 0.78,
    );
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(0.36, 0.62, 0.46),
      gx + 1.28,
      baseY + 5.85,
      gz + i * 0.78,
    );
  }
  pushGeo(
    buckets.slateRoof,
    createGablePrismGeometry(1.6, 0.95, 3.75),
    gx + 0.35,
    baseY + 5.48,
    gz,
    0,
    Math.PI * 0.5,
    0,
  );

  // Raised blackened-iron portcullis (clear of ground exit)
  const portX = gx - 0.38;
  for (let i = -2; i <= 2; i++) {
    const barZ = gz + i * 0.52;
    pushGeo(buckets.orcIron, new THREE.BoxGeometry(0.09, 1.55, 0.09), portX, baseY + 2.82, barZ);
    pushGeo(
      buckets.orcIron,
      new THREE.ConeGeometry(0.075, 0.3, 4),
      portX,
      baseY + 1.92,
      barZ,
      Math.PI,
      0,
      0,
    );
  }
  for (const barY of [2.38, 2.96, 3.45]) {
    pushGeo(buckets.orcIron, new THREE.BoxGeometry(0.11, 0.1, 2.45), portX, baseY + barY, gz);
  }

  // Heavy charred-timber double doors slightly ajar inside archway
  for (const side of [-1, 1]) {
    pushGeo(
      buckets.charredTimber,
      new THREE.BoxGeometry(0.28, 3.25, 0.96),
      gx + 0.75,
      baseY + 1.62,
      gz + side * 1.2,
      0,
      side * 0.34,
      0,
    );
    pushGeo(
      buckets.orcIron,
      new THREE.BoxGeometry(0.32, 0.12, 0.88),
      gx + 0.75,
      baseY + 2.45,
      gz + side * 1.2,
      0,
      side * 0.34,
      0,
    );
    pushGeo(
      buckets.orcIron,
      new THREE.BoxGeometry(0.32, 0.12, 0.88),
      gx + 0.75,
      baseY + 1.05,
      gz + side * 1.2,
      0,
      side * 0.34,
      0,
    );
  }

  // Flanking East curtain walls tying the gatehouse into the canyon slopes
  for (const side of [-1, 1]) {
    const wz = gz + side * 6.8;
    const wallY = Math.min(baseY, sampleHeight(gx + 0.65, wz));
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(2.15, 1.4 - foot, 5.4),
      gx + 0.65,
      wallY + (1.4 + foot) * 0.5,
      wz,
    );
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(1.58, 3.0, 5.3),
      gx + 0.72,
      wallY + 1.4 + 1.5,
      wz,
    );
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(0.34, 0.3, 5.2),
      gx + 0.08,
      wallY + 4.55,
      wz,
    );
    for (let m = -2; m <= 2; m++) {
      pushGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(0.36, 0.56, 0.6),
        gx + 0.08,
        wallY + 4.98,
        wz + m * 1.05,
      );
    }
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(2.2, 5.1 - foot, 1.5),
      gx + 0.65,
      wallY + (5.1 + foot) * 0.5,
      gz + side * 9.5,
    );
  }

  // Warm ember braziers flanking the archway (2 PointLights)
  for (const zOff of [-1.85, 1.85]) {
    const bx = gx - 1.45;
    const bz = gz + zOff;
    const by = sampleHeight(bx, bz);

    pushGeo(
      buckets.ashlar,
      new THREE.CylinderGeometry(0.34, 0.48, 0.95 - foot, 8),
      bx,
      by + (0.95 + foot) * 0.5,
      bz,
    );
    pushGeo(buckets.ashlar, new THREE.CylinderGeometry(0.44, 0.34, 0.2, 8), bx, by + 1.02, bz);
    pushGeo(buckets.orcIron, new THREE.CylinderGeometry(0.42, 0.22, 0.34, 8), bx, by + 1.24, bz);
    pushGeo(buckets.emberGlow, new THREE.DodecahedronGeometry(0.28, 0), bx, by + 1.38, bz);

    const light = new THREE.PointLight(0xff9642, 2.5, 11, 2);
    light.position.set(bx, by + 1.72, bz);
    light.castShadow = false;
    arenaRoot.add(light);
    brazierLights.push({
      light,
      baseIntensity: 2.5,
      baseX: bx,
      baseY: by + 1.72,
      baseZ: bz,
      phase: zOff < 0 ? 0.3 : 2.4,
    });
    flameSites.push({
      x: bx,
      y: by + 1.42,
      z: bz,
      scale: 1.05,
      isTorch: false,
      phase: zOff < 0 ? 0.4 : 2.1,
    });

    // Iron wall sconce torches flanking the upper West archway piers
    const torchAnchorZ = gz + (zOff < 0 ? -1 : 1) * 1.54;
    const torchWallX = gx - 1.1;
    const torchY = baseY + 2.86;
    pushGeo(buckets.orcIron, new THREE.BoxGeometry(0.24, 0.08, 0.08), torchWallX - 0.1, torchY, torchAnchorZ);
    pushGeo(
      buckets.charredTimber,
      new THREE.CylinderGeometry(0.045, 0.032, 0.42, 6),
      torchWallX - 0.24,
      torchY + 0.14,
      torchAnchorZ,
      0,
      0,
      0.36,
    );
    pushGeo(
      buckets.emberGlow,
      new THREE.DodecahedronGeometry(0.085, 0),
      torchWallX - 0.31,
      torchY + 0.32,
      torchAnchorZ,
    );
    flameSites.push({
      x: torchWallX - 0.31,
      y: torchY + 0.35,
      z: torchAnchorZ,
      scale: 0.68,
      isTorch: true,
      phase: zOff < 0 ? 1.25 : 3.55,
    });
  }
}

function addOrcBreachGate(
  buckets: GeometryBuckets,
  sampleHeight: (x: number, z: number) => number,
  gx: number,
  gz: number,
  rotY: number,
  brazierLights: BrazierLightTrack[],
  flameSites: FlameSiteSpec[],
  arenaRoot: THREE.Group,
): void {
  const baseY = sampleHeight(gx, gz);
  const foot = -0.65;

  const localPush = (
    bucket: THREE.BufferGeometry[],
    geo: THREE.BufferGeometry,
    lx: number,
    ly: number,
    lz: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => pushLocalGeo(bucket, geo, gx, baseY, gz, rotY, lx, ly, lz, rx, ry, rz);

  for (const side of [-1, 1]) {
    localPush(
      buckets.granite,
      new THREE.BoxGeometry(1.75, 1.3 - foot, 1.75),
      side * 2.05,
      (1.3 + foot) * 0.5,
      0,
    );
    localPush(
      buckets.granite,
      new THREE.BoxGeometry(1.26, 3.6, 1.3),
      side * 1.92,
      2.75,
      0,
      0,
      side * 0.12,
      side * 0.08,
    );
    localPush(
      buckets.granite,
      new THREE.ConeGeometry(0.82, 1.2, 5),
      side * 1.85,
      4.95,
      0,
      0,
      side * 0.4,
      0,
    );
    localPush(
      buckets.granite,
      new THREE.BoxGeometry(1.65, 2.05 - foot, 1.15),
      side * 3.28,
      (2.05 + foot) * 0.5,
      -0.18,
      0,
      side * -0.18,
      0,
    );

    localPush(
      buckets.charredTimber,
      new THREE.BoxGeometry(0.42, 3.85 - foot, 0.46),
      side * 1.36,
      (3.85 + foot) * 0.5,
      0.16,
    );
    localPush(
      buckets.charredTimber,
      new THREE.BoxGeometry(0.32, 2.15, 0.34),
      side * 2.5,
      1.58,
      0.42,
      0.22,
      0,
      side * 0.48,
    );

    for (const bandY of [1.8, 3.12]) {
      localPush(
        buckets.orcIron,
        new THREE.BoxGeometry(1.36, 0.24, 1.4),
        side * 1.92,
        bandY,
        0,
        0,
        side * 0.12,
        side * 0.08,
      );
    }

    localPush(
      buckets.orcIron,
      new THREE.ConeGeometry(0.18, 1.35, 4),
      side * 1.85,
      5.55,
      0.08,
      0.15,
      0,
      side * -0.12,
    );
    localPush(
      buckets.orcIron,
      new THREE.ConeGeometry(0.14, 1.0, 4),
      side * 2.34,
      4.65,
      0.42,
      0.46,
      0,
      side * -0.32,
    );
    localPush(
      buckets.orcIron,
      new THREE.ConeGeometry(0.14, 1.08, 4),
      side * 3.35,
      2.5,
      0.2,
      0.34,
      0,
      side * -0.25,
    );

    // Warm ember brazier flanking the breach gate
    localPush(
      buckets.granite,
      new THREE.CylinderGeometry(0.28, 0.42, 0.7 - foot, 6),
      side * 1.68,
      (0.7 + foot) * 0.5,
      0.95,
    );
    localPush(
      buckets.orcIron,
      new THREE.CylinderGeometry(0.38, 0.2, 0.34, 6),
      side * 1.68,
      0.84,
      0.95,
    );
    localPush(
      buckets.emberGlow,
      new THREE.DodecahedronGeometry(0.24, 0),
      side * 1.68,
      1.0,
      0.95,
    );
    const [fx, fy, fz] = localToWorldXZ(gx, baseY, gz, rotY, side * 1.68, 1.04, 0.95);
    flameSites.push({
      x: fx,
      y: fy,
      z: fz,
      scale: 0.96,
      isTorch: false,
      phase: side < 0 ? 1.55 : 4.25,
    });
  }

  localPush(buckets.charredTimber, new THREE.BoxGeometry(5.1, 0.62, 0.72), 0, 3.8, 0.05);
  localPush(buckets.charredTimber, new THREE.BoxGeometry(4.3, 0.42, 0.52), 0, 4.35, -0.1, 0, 0, 0.03);

  for (const sx of [-1.2, 0, 1.2]) {
    localPush(buckets.orcIron, new THREE.BoxGeometry(0.26, 0.74, 0.82), sx, 3.8, 0.05);
  }
  for (let i = -2; i <= 2; i++) {
    localPush(
      buckets.orcIron,
      new THREE.ConeGeometry(0.11, 0.62, 4),
      i * 0.54,
      3.22,
      0.16,
      Math.PI,
      0,
      0,
    );
    localPush(
      buckets.orcIron,
      new THREE.ConeGeometry(0.14, 0.95, 4),
      i * 0.72,
      4.92,
      0.05,
      0.18,
      0,
      i * 0.08,
    );
  }

  const light = new THREE.PointLight(0xff7d33, 2.1, 10, 2);
  light.position.set(gx + 1.1, baseY + 1.85, gz);
  light.castShadow = false;
  arenaRoot.add(light);
  brazierLights.push({
    light,
    baseIntensity: 2.1,
    baseX: gx + 1.1,
    baseY: baseY + 1.85,
    baseZ: gz,
    phase: 3.1,
  });
}

function isClearOfLevel4PlayArea(
  x: number,
  z: number,
  levelCfg: LevelConfig,
  minPadDist: number,
  minLaneDist: number,
): boolean {
  for (let i = 0; i < levelCfg.pads.length; i++) {
    const p = levelCfg.pads[i].position;
    if (Math.hypot(x - p.x, z - p.z) < minPadDist) {
      return false;
    }
  }
  if (minDistToLanePolylineXZ(x, z, levelCfg.lanes[LaneId.BranchNorth]) < minLaneDist) {
    return false;
  }
  if (minDistToLanePolylineXZ(x, z, levelCfg.lanes[LaneId.BranchSouth]) < minLaneDist) {
    return false;
  }
  return true;
}

function addIslandBastionRuinsWatchPillarsAndCrags(
  buckets: GeometryBuckets,
  levelCfg: LevelConfig,
  sampleHeight: (x: number, z: number) => number,
  brazierLights: BrazierLightTrack[],
  flameSites: FlameSiteSpec[],
  bannerSpecs: AnimatedBannerSpec[],
  arenaRoot: THREE.Group,
): void {
  const rand = seededRand(4093);

  // 1. Fortified Rejoin Watch-Pillars flanking the East rejoin throat (x = 13.5, z = ±4.55)
  for (const side of [-1, 1]) {
    const px = 13.5;
    const pz = side * 4.55;
    if (!isClearOfLevel4PlayArea(px, pz, levelCfg, 2.5, 3.0)) continue;
    const py = sampleHeight(px, pz);
    const pillarH = side === -1 ? 3.7 : 2.2;

    pushGeo(buckets.ashlar, new THREE.BoxGeometry(1.5, 1.1, 1.5), px, py + 0.35, pz);
    pushGeo(buckets.ashlar, new THREE.BoxGeometry(1.16, pillarH, 1.16), px, py + pillarH * 0.5 + 0.5, pz);
    pushGeo(buckets.ashlar, new THREE.BoxGeometry(1.4, 0.28, 1.4), px, py + pillarH + 0.55, pz);
    if (side === -1) {
      for (const cx of [-0.44, 0.44]) {
        for (const cz of [-0.44, 0.44]) {
          pushGeo(buckets.ashlar, new THREE.BoxGeometry(0.3, 0.44, 0.3), px + cx, py + pillarH + 0.86, pz + cz);
        }
      }
    }
    pushGeo(buckets.orcIron, new THREE.CylinderGeometry(0.32, 0.18, 0.28, 6), px, py + pillarH + 0.8, pz);
    pushGeo(buckets.emberGlow, new THREE.DodecahedronGeometry(0.2, 0), px, py + pillarH + 0.92, pz);
    flameSites.push({
      x: px,
      y: py + pillarH + 0.96,
      z: pz,
      scale: 0.9,
      isTorch: false,
      phase: side < 0 ? 4.1 : 5.6,
    });

    // Rejoin gate watch-pillar war banner hanging on inner road-facing face
    const inwardZ = -side;
    const crossbarZ = pz + inwardZ * 0.78;
    const crossbarY = py + (side === -1 ? 3.45 : 2.25);
    const bannerW = side === -1 ? 0.66 : 0.58;
    const bannerH = side === -1 ? 1.72 : 1.25;
    pushGeo(
      buckets.charredTimber,
      new THREE.CylinderGeometry(0.04, 0.04, bannerW + 0.26, 6),
      px,
      crossbarY,
      crossbarZ,
      0,
      0,
      Math.PI * 0.5,
    );
    pushGeo(
      buckets.orcIron,
      new THREE.BoxGeometry(0.08, 0.08, 0.28),
      px,
      crossbarY,
      crossbarZ - inwardZ * 0.14,
    );
    bannerSpecs.push({
      anchorX: px,
      anchorY: crossbarY - 0.02,
      anchorZ: crossbarZ,
      width: bannerW,
      height: bannerH,
      normalX: 0,
      normalZ: inwardZ,
      phase: side < 0 ? 1.35 : 3.8,
      billowBias: 0.075,
      rippleAmp: 0.09,
    });
  }

  // 2. Central Split-Island Bastion & Watch-Pillar Ruins (kept <= 2.6m above terrain below BranchAerial)
  const islandBastionX = -2.2;
  const islandBastionZ = 0.0;
  if (isClearOfLevel4PlayArea(islandBastionX, islandBastionZ, levelCfg, 3.4, 3.4)) {
    const baseY = sampleHeight(islandBastionX, islandBastionZ);

    pushLocalGeo(
      buckets.granite,
      new THREE.CylinderGeometry(2.1, 2.65, 1.5, 8),
      islandBastionX,
      baseY - 0.55,
      islandBastionZ,
      0.15,
      0,
      0,
      0,
    );

    const bastionWalls: Array<[number, number, number, number]> = [
      [-1.15, -0.55, 2.25, 0.22],
      [1.15, -0.55, 1.85, -0.24],
      [0.0, -1.25, 2.55, 0.0],
      [-0.75, 1.05, 1.35, 0.55],
      [0.9, 0.95, 1.15, -0.42],
    ];
    for (const [lx, lz, h, yaw] of bastionWalls) {
      pushLocalGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(0.68, h, 1.18),
        islandBastionX,
        baseY + h * 0.5 - 0.1,
        islandBastionZ,
        0.15,
        lx,
        0,
        lz,
        0,
        yaw,
        0,
      );
    }

    // Central watch-pillar stub with smoldering signal brazier
    pushLocalGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(0.95, 2.15, 0.95),
      islandBastionX,
      baseY + 1.0,
      islandBastionZ,
      0.15,
      0.1,
      0,
      -0.1,
    );
    pushLocalGeo(
      buckets.orcIron,
      new THREE.CylinderGeometry(0.32, 0.18, 0.28, 6),
      islandBastionX,
      baseY + 2.2,
      islandBastionZ,
      0.15,
      0.1,
      0,
      -0.1,
    );
    pushLocalGeo(
      buckets.emberGlow,
      new THREE.DodecahedronGeometry(0.2, 0),
      islandBastionX,
      baseY + 2.34,
      islandBastionZ,
      0.15,
      0.1,
      0,
      -0.1,
    );
    const [cbx, cby, cbz] = localToWorldXZ(
      islandBastionX,
      baseY + 2.38,
      islandBastionZ,
      0.15,
      0.1,
      0,
      -0.1,
    );
    flameSites.push({
      x: cbx,
      y: cby,
      z: cbz,
      scale: 0.92,
      isTorch: false,
      phase: 1.9,
    });
    const centralLight = new THREE.PointLight(0xff8b36, 1.45, 8.0, 2);
    centralLight.position.set(cbx, cby + 0.32, cbz);
    centralLight.castShadow = false;
    arenaRoot.add(centralLight);
    brazierLights.push({
      light: centralLight,
      baseIntensity: 1.45,
      baseX: cbx,
      baseY: cby + 0.32,
      baseZ: cbz,
      phase: 1.9,
    });

    // Flanking iron wall torches on the central bastion ruins (kept <= 2.4m above terrain)
    for (const dir of [-1, 1] as const) {
      const txLocal = dir === -1 ? -0.44 : 0.64;
      const tzLocal = dir === -1 ? -1.25 : -0.1;
      const tyLocal = dir === -1 ? 1.58 : 1.44;
      pushLocalGeo(
        buckets.orcIron,
        new THREE.BoxGeometry(0.22, 0.08, 0.08),
        islandBastionX,
        baseY + tyLocal,
        islandBastionZ,
        0.15,
        txLocal,
        0,
        tzLocal,
      );
      pushLocalGeo(
        buckets.charredTimber,
        new THREE.CylinderGeometry(0.042, 0.03, 0.4, 6),
        islandBastionX,
        baseY + tyLocal + 0.14,
        islandBastionZ,
        0.15,
        txLocal + dir * 0.12,
        0,
        tzLocal,
        0,
        0,
        -dir * 0.34,
      );
      pushLocalGeo(
        buckets.emberGlow,
        new THREE.DodecahedronGeometry(0.08, 0),
        islandBastionX,
        baseY + tyLocal + 0.31,
        islandBastionZ,
        0.15,
        txLocal + dir * 0.18,
        0,
        tzLocal,
      );
      const [ftx, fty, ftz] = localToWorldXZ(
        islandBastionX,
        baseY + tyLocal + 0.34,
        islandBastionZ,
        0.15,
        txLocal + dir * 0.18,
        0,
        tzLocal,
      );
      flameSites.push({
        x: ftx,
        y: fty,
        z: ftz,
        scale: 0.64,
        isTorch: true,
        phase: dir < 0 ? 2.75 : 4.95,
      });
    }

    // Central bastion weathered war banner hanging from the South face of the watch-pillar stub
    pushLocalGeo(
      buckets.charredTimber,
      new THREE.CylinderGeometry(0.038, 0.038, 0.78, 6),
      islandBastionX,
      baseY + 1.94,
      islandBastionZ,
      0.15,
      0.1,
      0,
      0.54,
      0,
      0,
      Math.PI * 0.5,
    );
    pushLocalGeo(
      buckets.orcIron,
      new THREE.BoxGeometry(0.08, 0.08, 0.24),
      islandBastionX,
      baseY + 1.94,
      islandBastionZ,
      0.15,
      0.1,
      0,
      0.42,
    );
    const [bax, bay, baz] = localToWorldXZ(
      islandBastionX,
      baseY + 1.92,
      islandBastionZ,
      0.15,
      0.1,
      0,
      0.54,
    );
    bannerSpecs.push({
      anchorX: bax,
      anchorY: bay,
      anchorZ: baz,
      width: 0.58,
      height: 1.24,
      normalX: Math.sin(0.15),
      normalZ: Math.cos(0.15),
      phase: 2.9,
      billowBias: 0.075,
      rippleAmp: 0.095,
    });

    pushLocalGeo(
      buckets.charredTimber,
      new THREE.BoxGeometry(0.22, 1.95, 0.22),
      islandBastionX,
      baseY + 1.35,
      islandBastionZ,
      0.15,
      -0.35,
      0,
      0.7,
      0.34,
      0.2,
      0.56,
    );
  }

  // Secondary watch-pillar & outpost ruins on the island ends + north valley flank
  const ruinSites: Array<[number, number, number, number]> = [
    [-7.6, 0.0, -0.22, 0.82],
    [4.4, 0.0, 0.28, 0.8],
    [-15.5, -14.8, 0.35, 0.95],
    [7.8, -14.8, -0.25, 0.92],
    [18.2, -13.6, 0.42, 0.9],
  ];

  for (const [rx, rz, rotY, sc] of ruinSites) {
    if (!isClearOfLevel4PlayArea(rx, rz, levelCfg, 3.2, 3.2)) continue;
    const baseY = sampleHeight(rx, rz);

    pushLocalGeo(
      buckets.granite,
      new THREE.CylinderGeometry(1.45 * sc, 1.9 * sc, 1.5, 8),
      rx,
      baseY - 0.45,
      rz,
      rotY,
      0,
      0,
      0,
    );

    const walls: Array<[number, number, number, number]> = [
      [-0.85, -0.4, 2.2, 0.28],
      [0.85, -0.36, 1.75, -0.22],
      [0.0, -0.92, 2.45, 0.0],
      [-0.58, 0.74, 1.15, 0.65],
    ];
    for (const [lx, lz, h, yaw] of walls) {
      pushLocalGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(0.6 * sc, h * sc, 1.05 * sc),
        rx,
        baseY + (h * sc) * 0.5 - 0.1,
        rz,
        rotY,
        lx * sc,
        0,
        lz * sc,
        0,
        yaw,
        0,
      );
    }

    pushLocalGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(0.92 * sc, 0.44 * sc, 0.66 * sc),
      rx,
      baseY + 0.12,
      rz,
      rotY,
      1.3 * sc,
      0,
      0.82 * sc,
      0.14,
      0.5,
      -0.1,
    );
    pushLocalGeo(
      buckets.charredTimber,
      new THREE.BoxGeometry(0.22 * sc, 1.75 * sc, 0.22 * sc),
      rx,
      baseY + 1.38 * sc,
      rz,
      rotY,
      -0.25 * sc,
      0,
      -0.62 * sc,
      0.3,
      0.2,
      0.52,
    );

    // Add a low tattered war banner on the eastern central-island ruin outpost (4.4, 0.0)
    if (rx > 4.0 && rx < 5.0 && Math.abs(rz) < 0.5) {
      const barY = baseY + 1.72 * sc;
      pushLocalGeo(
        buckets.charredTimber,
        new THREE.CylinderGeometry(0.034, 0.034, 0.68, 6),
        rx,
        barY,
        rz,
        rotY,
        0,
        0,
        -0.28 * sc,
        0,
        0,
        Math.PI * 0.5,
      );
      pushLocalGeo(
        buckets.orcIron,
        new THREE.BoxGeometry(0.07, 0.07, 0.22),
        rx,
        barY,
        rz,
        rotY,
        0,
        0,
        -0.42 * sc,
      );
      const [rbx, rby, rbz] = localToWorldXZ(rx, barY - 0.02, rz, rotY, 0, 0, -0.28 * sc);
      bannerSpecs.push({
        anchorX: rbx,
        anchorY: rby,
        anchorZ: rbz,
        width: 0.5,
        height: 1.06,
        normalX: Math.sin(rotY),
        normalZ: Math.cos(rotY),
        phase: 4.7,
        billowBias: 0.07,
        rippleAmp: 0.085,
      });
    }
  }

  // 3. Sculpted Jagged Granite Crags framing the central island & valley flanks
  const cragCoords: Array<[number, number, number, number]> = [
    [-5.2, -1.6, 1.15, 0.42],
    [1.6, 1.8, 1.2, 0.44],
    [7.2, 0.0, 1.1, 0.4],
    [-25.5, -15.5, 1.9, 1.15],
    [-18.5, -16.8, 1.8, 1.05],
    [-8.5, -16.5, 1.9, 1.1],
    [1.5, -15.8, 1.85, 1.08],
    [11.8, -14.8, 1.75, 1.05],
    [22.5, -14.5, 1.9, 1.15],
    [-25.5, 15.5, 1.85, 1.05],
    [-18.5, 16.5, 1.65, 0.85],
    [22.5, 14.5, 1.85, 1.0],
    [-25.2, -5.2, 1.65, 0.95],
    [-25.2, 5.2, 1.65, 0.95],
  ];

  for (let i = 0; i < cragCoords.length; i++) {
    const [mx, mz, sx, sy] = cragCoords[i];
    if (!isClearOfLevel4PlayArea(mx, mz, levelCfg, 3.2, 3.2)) continue;
    if (mz > 13.5 && Math.abs(mx) < 18.0) continue;

    const groundY = sampleHeight(mx, mz);
    const height = 6.2 * sy;
    const spireGeo = new THREE.CylinderGeometry(0.4 * sx, 1.65 * sx, height, 6, 2);
    const pos = spireGeo.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const px = pos.getX(v);
      const py = pos.getY(v);
      const pz = pos.getZ(v);
      const n = fbm3D(px * 0.7 + i * 2.1, py * 0.25, pz * 0.7 - i * 1.3);
      pos.setXYZ(v, px + n * 0.32 * sx, py, pz + n * 0.32 * sx);
    }
    spireGeo.computeVertexNormals();

    pushGeo(
      buckets.granite,
      spireGeo,
      mx,
      groundY + height * 0.38 - 0.8,
      mz,
      (rand() - 0.5) * 0.14,
      rand() * Math.PI * 2,
      (rand() - 0.5) * 0.14,
    );
  }
}

function perturbConiferPart(
  geo: THREE.BufferGeometry,
  displacer: (x: number, y: number, z: number) => [number, number, number],
): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const [dx, dy, dz] = displacer(x, y, z);
    pos.setXYZ(i, x + dx, y + dy, z + dz);
  }
  pos.needsUpdate = true;
  return geo;
}

function buildGnarledConiferGeometries(): {
  trunk: THREE.BufferGeometry;
  canopy: THREE.BufferGeometry;
} {
  const trunkParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + 0.35;
    const root = new THREE.CylinderGeometry(0.06, 0.2, 0.9, 4, 1, true);
    root.rotateZ(0.48);
    root.rotateY(ang);
    root.translate(Math.cos(ang) * 0.15, -0.08, Math.sin(ang) * 0.15);
    trunkParts.push(normalizeForMerge(root));
  }

  const lower = new THREE.CylinderGeometry(0.15, 0.26, 1.45, 5, 1, true);
  lower.rotateZ(0.05);
  lower.translate(0, 0.45, 0);
  trunkParts.push(normalizeForMerge(lower));

  const mid = new THREE.CylinderGeometry(0.09, 0.15, 1.35, 5, 1, true);
  mid.rotateZ(-0.06);
  mid.translate(0.04, 1.7, -0.02);
  trunkParts.push(normalizeForMerge(mid));

  const top = new THREE.CylinderGeometry(0.035, 0.09, 1.2, 4, 1, true);
  top.rotateZ(0.04);
  top.translate(0.01, 2.88, 0.01);
  trunkParts.push(normalizeForMerge(top));

  const canopyParts: THREE.BufferGeometry[] = [];
  const tiers = [
    { y: 1.58, r: 1.32, h: 1.28, xOff: 0.04, zOff: -0.03, lobes: 5 },
    { y: 2.3, r: 1.08, h: 1.2, xOff: -0.05, zOff: 0.04, lobes: 5 },
    { y: 3.0, r: 0.82, h: 1.1, xOff: 0.04, zOff: 0.02, lobes: 4 },
    { y: 3.66, r: 0.54, h: 1.05, xOff: -0.02, zOff: -0.02, lobes: 4 },
  ];

  tiers.forEach((tier, tIdx) => {
    const cone = new THREE.ConeGeometry(tier.r, tier.h, tIdx < 2 ? 7 : 6, 1);
    perturbConiferPart(cone, (x, y, z) => {
      const radial = Math.hypot(x, z);
      const tNorm = clamp01((y + tier.h * 0.5) / tier.h);
      if (radial < 0.01) return [0.02, 0, 0.02];
      const theta = Math.atan2(z, x);
      const lobe = Math.sin(theta * tier.lobes + tIdx * 1.4) + Math.cos(theta * (tier.lobes + 2)) * 0.4;
      const radialPush = lobe * 0.18 * tier.r * (1 - tNorm * 0.55);
      const droopY = (lobe > 0 ? -0.16 * lobe : 0.05) * (1 - tNorm) + fbm3D(x, y, z) * 0.07;
      return [(x / radial) * radialPush, droopY, (z / radial) * radialPush];
    });
    cone.translate(tier.xOff, tier.y, tier.zOff);
    canopyParts.push(normalizeForMerge(cone));
  });

  const mergedTrunk = mergeGeometries(trunkParts, false) ?? new THREE.BoxGeometry(0.3, 2, 0.3);
  trunkParts.forEach((g) => g.dispose());
  mergedTrunk.computeVertexNormals();

  const mergedCanopy = mergeGeometries(canopyParts, false) ?? new THREE.ConeGeometry(1, 2, 5);
  canopyParts.forEach((g) => g.dispose());
  mergedCanopy.computeVertexNormals();

  return { trunk: mergedTrunk, canopy: mergedCanopy };
}

function addSparseValleyConifers(
  arenaRoot: THREE.Group,
  levelCfg: LevelConfig,
  pbr: PbrMaterialSet,
  sampleHeight: (x: number, z: number) => number,
): void {
  const rand = seededRand(1409);
  const candidateSites: Array<[number, number]> = [
    [-27.5, -18.2],
    [-21.2, -18.6],
    [-13.5, -18.0],
    [-5.8, -17.6],
    [2.5, -17.4],
    [10.8, -17.0],
    [18.8, -16.8],
    [26.5, -15.5],
    [-28.2, -7.5],
    [-28.2, 7.2],
    [-26.5, 17.8],
    [-20.8, 18.8],
    [20.8, 17.2],
    [26.5, 15.8],
    [27.2, -6.8],
    [27.2, 6.8],
    [-19.2, -8.5],
    [-19.2, 8.5],
  ];

  const placements: Array<{ x: number; z: number; scale: number; yaw: number; colorHex: number }> = [];
  const coniferPalette = [0x223a28, 0x29442e, 0x1c3222, 0x2e4a32];

  for (const [cx, cz] of candidateSites) {
    const tx = cx + (rand() - 0.5) * 1.4;
    const tz = cz + (rand() - 0.5) * 1.4;
    if (tz > 13.0 && Math.abs(tx) < 18.5) continue;
    if (!isClearOfLevel4PlayArea(tx, tz, levelCfg, 3.6, 3.8)) continue;

    placements.push({
      x: tx,
      z: tz,
      scale: 0.85 + rand() * 0.42,
      yaw: rand() * Math.PI * 2,
      colorHex: coniferPalette[Math.floor(rand() * coniferPalette.length)],
    });
  }

  if (placements.length === 0) return;

  const { trunk, canopy } = buildGnarledConiferGeometries();
  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.02,
  });

  const trunkInst = new THREE.InstancedMesh(trunk, pbr.charredTimber, placements.length);
  const canopyInst = new THREE.InstancedMesh(canopy, canopyMat, placements.length);
  trunkInst.matrixAutoUpdate = false;
  canopyInst.matrixAutoUpdate = false;
  trunkInst.castShadow = false;
  trunkInst.receiveShadow = true;
  canopyInst.castShadow = true;
  canopyInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const colorTmp = new THREE.Color();

  placements.forEach((p, idx) => {
    const gy = sampleHeight(p.x, p.z);
    dummy.position.set(p.x, gy - 0.25, p.z);
    dummy.rotation.set((rand() - 0.5) * 0.07, p.yaw, (rand() - 0.5) * 0.07);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(idx, dummy.matrix);
    canopyInst.setMatrixAt(idx, dummy.matrix);
    canopyInst.setColorAt(idx, colorTmp.setHex(p.colorHex));
  });

  trunkInst.instanceMatrix.needsUpdate = true;
  canopyInst.instanceMatrix.needsUpdate = true;
  if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  canopyInst.computeBoundingSphere();

  arenaRoot.add(trunkInst);
  arenaRoot.add(canopyInst);
}

interface AnimatedBannerSystem {
  update: (t: number) => void;
  dispose: () => void;
}

function buildAnimatedBannerSystem(
  arenaRoot: THREE.Group,
  specs: AnimatedBannerSpec[],
): AnimatedBannerSystem | null {
  if (specs.length === 0) return null;

  const cols = 4;
  const rows = 10;
  const rowVerts = cols + 1;
  const colVerts = rows + 1;
  const vertsPerBanner = rowVerts * colVerts;
  const totalVerts = specs.length * vertsPerBanner;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const restPos = new Float32Array(totalVerts * 3);
  const hangT = new Float32Array(totalVerts);
  const edgeU = new Float32Array(totalVerts);
  const indices: number[] = [];
  const slices: AnimatedBannerSlice[] = [];

  for (let b = 0; b < specs.length; b++) {
    const spec = specs[b];
    const nLen = Math.hypot(spec.normalX, spec.normalZ) || 1;
    const nx = spec.normalX / nLen;
    const nz = spec.normalZ / nLen;
    const tx = nz;
    const tz = -nx;
    const startVertex = b * vertsPerBanner;

    slices.push({
      startVertex,
      cols,
      rows,
      normalX: nx,
      normalZ: nz,
      tangentX: tx,
      tangentZ: tz,
      phase: spec.phase,
      billowBias: spec.billowBias,
      rippleAmp: spec.rippleAmp,
    });

    for (let r = 0; r < colVerts; r++) {
      const vNorm = r / rows;
      for (let c = 0; c < rowVerts; c++) {
        const uFrac = c / cols;
        const uNorm = uFrac * 2 - 1;
        const idx = startVertex + r * rowVerts + c;

        // Swallowtail notch: outer hems extend full height, center notches upward
        const tailFactor = 0.84 + 0.16 * Math.abs(uNorm);
        const localT = uNorm * spec.width * 0.5;
        const localY = -vNorm * spec.height * tailFactor;

        const rx = spec.anchorX + tx * localT;
        const ry = spec.anchorY + localY;
        const rz = spec.anchorZ + tz * localT;

        restPos[idx * 3] = rx;
        restPos[idx * 3 + 1] = ry;
        restPos[idx * 3 + 2] = rz;

        positions[idx * 3] = rx;
        positions[idx * 3 + 1] = ry;
        positions[idx * 3 + 2] = rz;

        normals[idx * 3] = nx;
        normals[idx * 3 + 1] = 0;
        normals[idx * 3 + 2] = nz;

        // Subtle weathered patina toward lower hem + silver-slate side trim
        const hemShade = 1.0 - 0.24 * vNorm;
        const trimBoost = Math.abs(uNorm) > 0.9 ? 1.12 : 1.0;
        const shade = hemShade * trimBoost;
        colors[idx * 3] = shade;
        colors[idx * 3 + 1] = shade;
        colors[idx * 3 + 2] = shade;

        uvs[idx * 2] = uFrac;
        uvs[idx * 2 + 1] = 1 - vNorm;
        hangT[idx] = vNorm;
        edgeU[idx] = uNorm;
      }
    }

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = startVertex + r * rowVerts + c;
        const bIdx = a + 1;
        const d = a + rowVerts;
        const e = d + 1;
        indices.push(a, d, bIdx, bIdx, d, e);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const normAttr = new THREE.BufferAttribute(normals, 3);
  normAttr.setUsage(THREE.DynamicDrawUsage);

  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('normal', normAttr);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);

  const material = new THREE.MeshStandardMaterial({
    color: 0x263547,
    roughness: 0.9,
    metalness: 0.04,
    side: THREE.DoubleSide,
    vertexColors: true,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  arenaRoot.add(mesh);

  const posArr = posAttr.array as Float32Array;
  const normArr = normAttr.array as Float32Array;

  const update = (t: number) => {
    for (let s = 0; s < slices.length; s++) {
      const slice = slices[s];
      const sRowVerts = slice.cols + 1;
      const sColVerts = slice.rows + 1;
      const gust =
        0.72 +
        0.28 * Math.sin(t * 0.92 + slice.phase * 0.6) +
        0.14 * Math.cos(t * 1.85 - slice.phase);

      for (let r = 0; r < sColVerts; r++) {
        for (let c = 0; c < sRowVerts; c++) {
          const idx = slice.startVertex + r * sRowVerts + c;
          const vNorm = hangT[idx];
          const rx = restPos[idx * 3];
          const ry = restPos[idx * 3 + 1];
          const rz = restPos[idx * 3 + 2];

          if (vNorm === 0) {
            posArr[idx * 3] = rx;
            posArr[idx * 3 + 1] = ry;
            posArr[idx * 3 + 2] = rz;
          } else {
            const uNorm = edgeU[idx];
            const pinWeight = vNorm * (0.45 + 0.55 * vNorm);
            const wave1 = Math.sin(t * 3.7 - vNorm * 4.5 + uNorm * 0.85 + slice.phase);
            const wave2 =
              Math.sin(t * 6.8 - vNorm * 7.8 - uNorm * 1.5 + slice.phase * 1.7) * 0.42;
            const outDisp =
              (slice.billowBias * gust + (wave1 + wave2) * slice.rippleAmp * gust) * pinWeight;
            const latSway =
              Math.sin(t * 2.4 - vNorm * 2.6 + slice.phase * 0.9) *
              (slice.rippleAmp * 0.45) *
              vNorm;
            const liftY = (outDisp < 0 ? -outDisp : outDisp) * 0.12;

            posArr[idx * 3] = rx + slice.normalX * outDisp + slice.tangentX * latSway;
            posArr[idx * 3 + 1] = ry + liftY;
            posArr[idx * 3 + 2] = rz + slice.normalZ * outDisp + slice.tangentZ * latSway;
          }
        }
      }

      for (let r = 0; r < sColVerts; r++) {
        const rU = r > 0 ? r - 1 : 0;
        const rD = r < slice.rows ? r + 1 : slice.rows;
        for (let c = 0; c < sRowVerts; c++) {
          const cL = c > 0 ? c - 1 : 0;
          const cR = c < slice.cols ? c + 1 : slice.cols;

          const idxL = (slice.startVertex + r * sRowVerts + cL) * 3;
          const idxR = (slice.startVertex + r * sRowVerts + cR) * 3;
          const idxU = (slice.startVertex + rU * sRowVerts + c) * 3;
          const idxD = (slice.startVertex + rD * sRowVerts + c) * 3;

          const duX = posArr[idxR] - posArr[idxL];
          const duY = posArr[idxR + 1] - posArr[idxL + 1];
          const duZ = posArr[idxR + 2] - posArr[idxL + 2];

          const dvX = posArr[idxU] - posArr[idxD];
          const dvY = posArr[idxU + 1] - posArr[idxD + 1];
          const dvZ = posArr[idxU + 2] - posArr[idxD + 2];

          const nx = duY * dvZ - duZ * dvY;
          const ny = duZ * dvX - duX * dvZ;
          const nz = duX * dvY - duY * dvX;
          const len = Math.hypot(nx, ny, nz) || 1;

          const outIdx = (slice.startVertex + r * sRowVerts + c) * 3;
          normArr[outIdx] = nx / len;
          normArr[outIdx + 1] = ny / len;
          normArr[outIdx + 2] = nz / len;
        }
      }
    }

    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;
  };

  const dispose = () => {
    geometry.dispose();
    material.dispose();
    slices.length = 0;
  };

  return { update, dispose };
}

interface AnimatedFireSystem {
  update: (t: number) => void;
  dispose: () => void;
}

function buildAnimatedFireSystem(
  arenaRoot: THREE.Group,
  sites: FlameSiteSpec[],
): AnimatedFireSystem | null {
  if (sites.length === 0) return null;

  const flames: FlameInstanceData[] = [];
  const sparks: EmberSparkData[] = [];
  const flameColors: number[] = [];

  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    if (s.isTorch) {
      flames.push({
        baseX: s.x,
        baseY: s.y,
        baseZ: s.z,
        baseScaleXZ: 0.78 * s.scale,
        baseScaleY: 0.96 * s.scale,
        phase: s.phase,
        speed: 9.2,
        tiltBiasX: -0.06,
        tiltBiasZ: 0.02,
      });
      flameColors.push(0xffcf5c);

      flames.push({
        baseX: s.x - 0.03 * s.scale,
        baseY: s.y + 0.03 * s.scale,
        baseZ: s.z + 0.02 * s.scale,
        baseScaleXZ: 0.62 * s.scale,
        baseScaleY: 0.76 * s.scale,
        phase: s.phase + 1.9,
        speed: 11.4,
        tiltBiasX: -0.1,
        tiltBiasZ: -0.03,
      });
      flameColors.push(0xff7824);

      for (let k = 0; k < 2; k++) {
        sparks.push({
          originX: s.x,
          originY: s.y + 0.14 * s.scale,
          originZ: s.z,
          riseHeight: 0.78 * s.scale,
          speed: 0.65 + k * 0.19,
          phase: (s.phase * 0.37 + k * 0.47) % 1,
          radius: 0.14 * s.scale,
          baseScale: 0.8 * s.scale,
        });
      }
    } else {
      // Central tall hearth-gold flame core
      flames.push({
        baseX: s.x,
        baseY: s.y,
        baseZ: s.z,
        baseScaleXZ: 1.05 * s.scale,
        baseScaleY: 1.24 * s.scale,
        phase: s.phase,
        speed: 7.9,
        tiltBiasX: -0.05,
        tiltBiasZ: 0.01,
      });
      flameColors.push(0xffcf5c);

      // Two flanking ember-orange flame tongues
      flames.push({
        baseX: s.x - 0.075 * s.scale,
        baseY: s.y - 0.02 * s.scale,
        baseZ: s.z + 0.055 * s.scale,
        baseScaleXZ: 0.82 * s.scale,
        baseScaleY: 0.94 * s.scale,
        phase: s.phase + 1.5,
        speed: 9.8,
        tiltBiasX: -0.09,
        tiltBiasZ: 0.05,
      });
      flameColors.push(0xff7820);

      flames.push({
        baseX: s.x + 0.065 * s.scale,
        baseY: s.y - 0.02 * s.scale,
        baseZ: s.z - 0.06 * s.scale,
        baseScaleXZ: 0.78 * s.scale,
        baseScaleY: 0.88 * s.scale,
        phase: s.phase + 3.1,
        speed: 10.6,
        tiltBiasX: -0.03,
        tiltBiasZ: -0.05,
      });
      flameColors.push(0xff6218);

      for (let k = 0; k < 3; k++) {
        sparks.push({
          originX: s.x,
          originY: s.y + 0.16 * s.scale,
          originZ: s.z,
          riseHeight: 1.08 * s.scale,
          speed: 0.52 + k * 0.16,
          phase: (s.phase * 0.29 + k * 0.33) % 1,
          radius: 0.22 * s.scale,
          baseScale: 0.95 * s.scale,
        });
      }
    }
  }

  const flameGeo = new THREE.ConeGeometry(0.115, 0.48, 5, 1);
  flameGeo.translate(0, 0.22, 0);
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.86,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const flameInst = new THREE.InstancedMesh(flameGeo, flameMat, flames.length);
  flameInst.castShadow = false;
  flameInst.receiveShadow = false;
  flameInst.frustumCulled = false;
  for (let i = 0; i < flames.length; i++) {
    flameInst.setColorAt(i, _color.setHex(flameColors[i]));
  }
  if (flameInst.instanceColor) flameInst.instanceColor.needsUpdate = true;
  arenaRoot.add(flameInst);

  const sparkGeo = new THREE.OctahedronGeometry(0.032, 0);
  const sparkMat = new THREE.MeshBasicMaterial({
    color: 0xffb347,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, sparks.length);
  sparkInst.castShadow = false;
  sparkInst.receiveShadow = false;
  sparkInst.frustumCulled = false;
  arenaRoot.add(sparkInst);

  const update = (t: number) => {
    for (let i = 0; i < flames.length; i++) {
      const f = flames[i];
      const hPulse =
        0.78 +
        0.3 * Math.sin(t * f.speed + f.phase) +
        0.14 * Math.cos(t * (f.speed * 2.13) + f.phase * 1.4);
      const wPulse = 0.86 + 0.17 * Math.cos(t * (f.speed * 1.37) + f.phase * 0.8);
      const tiltX = f.tiltBiasX + 0.14 * Math.sin(t * 4.9 + f.phase) + 0.08 * Math.sin(t * 1.7);
      const tiltZ =
        f.tiltBiasZ + 0.14 * Math.cos(t * 5.3 + f.phase * 1.2) + 0.06 * Math.cos(t * 1.4);

      _pos.set(f.baseX, f.baseY, f.baseZ);
      _euler.set(tiltZ, f.phase + t * 0.75, -tiltX, 'XYZ');
      _quat.setFromEuler(_euler);
      _scale.set(f.baseScaleXZ * wPulse, f.baseScaleY * hPulse, f.baseScaleXZ * wPulse);
      _mat.compose(_pos, _quat, _scale);
      flameInst.setMatrixAt(i, _mat);
    }
    flameInst.instanceMatrix.needsUpdate = true;

    _quat.identity();
    for (let i = 0; i < sparks.length; i++) {
      const s = sparks[i];
      const raw = t * s.speed + s.phase;
      const frac = raw - Math.floor(raw);
      const arc = Math.sin(frac * Math.PI);
      const swirl = frac * 6.2831853 + s.phase * 6.2831853;

      _pos.set(
        s.originX + Math.cos(swirl) * s.radius * frac - 0.16 * frac,
        s.originY + frac * s.riseHeight,
        s.originZ + Math.sin(swirl) * s.radius * frac,
      );
      _scale.setScalar(s.baseScale * arc);
      _mat.compose(_pos, _quat, _scale);
      sparkInst.setMatrixAt(i, _mat);
    }
    sparkInst.instanceMatrix.needsUpdate = true;
  };

  const dispose = () => {
    flameGeo.dispose();
    flameMat.dispose();
    sparkGeo.dispose();
    sparkMat.dispose();
    flames.length = 0;
    sparks.length = 0;
  };

  return { update, dispose };
}

/**
 * Builds the complete Level 4 (Twin-Branch Rejoin) Tolkien-inspired environment:
 * - Continuous 96x96 valley & central split-island terrain (`pbr.valleyGrass`)
 * - Shared West entry, twin North/South branch curves, and shared East rejoin roadbeds
 *   with zero overlapping triangles or z-fighting (`pbr.warRoad`)
 * - Cleared granite kerbstones + carved ashlar retaining walls at the rejoin choke
 * - Austere Gondorian East Gatehouse, jagged Orc breach gate at (-21.5, 0, 0),
 *   central island bastion & watch-pillar ruins, granite crags, tapered pad plinths
 *   (<= 1.08 radius), and sparse instanced conifers
 * - Grounded Tolkien environmental animations (`updateLevelEnv`, `disposeLevelEnv`) for
 *   flickering bastion torches/braziers and wind-rippled war banners on the central ruins
 *   and rejoin gate (~14 draw calls total)
 */
export function buildLevel4TwinBranchRejoin(
  arenaRoot: THREE.Group,
  levelCfg: LevelConfig,
  pbr: PbrMaterialSet,
): void {
  const sampleHeight = (x: number, z: number) => sampleLevel4TerrainHeight(x, z, levelCfg);

  // 1. Continuous 96x96 valley terrain (1 draw call)
  const terrainGeo = new THREE.PlaneGeometry(140, 140, 96, 96);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    posAttr.setY(i, sampleHeight(vx, vz));
  }
  terrainGeo.computeVertexNormals();

  const terrainMaterial = (pbr as PbrMaterialSetWithValley).valleyGrass ?? pbr.granite;
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMaterial);
  terrainMesh.receiveShadow = true;
  arenaRoot.add(terrainMesh);

  // 2. Twin-branch & rejoin recessed roadbeds (1 draw call) & cleared granite kerbstones (1 draw call)
  const northPts = levelCfg.lanes[LaneId.BranchNorth];
  const southPts = levelCfg.lanes[LaneId.BranchSouth];
  const roadWidth = 2.45;
  const halfRoadW = roadWidth * 0.5;

  const roadGeos: THREE.BufferGeometry[] = [];
  const curbGeos: THREE.BufferGeometry[] = [];

  let westSamples: RoadSample[] = [];
  let northSamples: RoadSample[] = [];
  let southSamples: RoadSample[] = [];
  let eastSamples: RoadSample[] = [];

  let westEndArcLen = 0;
  let branchEndArcLen = 0;

  const entrySourcePts = northPts && northPts.length >= 3 ? northPts.slice(0, 3) : southPts?.slice(0, 3);
  if (entrySourcePts && entrySourcePts.length >= 2) {
    const westCurve = buildExtendedCurve(entrySourcePts, 1.4, 0);
    const ribbon = buildLevel4RoadRibbon(
      westCurve,
      roadWidth,
      24,
      0,
      1.0,
      levelCfg,
      'west',
      0,
    );
    roadGeos.push(ribbon.geometry);
    westSamples = ribbon.samples;
    westEndArcLen = ribbon.endArcLen;
  }

  if (northPts && northPts.length >= 9) {
    const northCurve = buildExtendedCurve(northPts, 1.4, 2.0);
    const tSplitN = findCurveParameterNearPoint(northCurve, SPLIT_X, 0.0);
    const tRejoinN = findCurveParameterNearPoint(northCurve, REJOIN_X, 0.0);
    const ribbon = buildLevel4RoadRibbon(
      northCurve,
      roadWidth,
      76,
      tSplitN,
      tRejoinN,
      levelCfg,
      'branchNorth',
      westEndArcLen,
    );
    roadGeos.push(ribbon.geometry);
    northSamples = ribbon.samples;
    branchEndArcLen = ribbon.endArcLen;
  }

  if (southPts && southPts.length >= 9) {
    const southCurve = buildExtendedCurve(southPts, 1.4, 2.0);
    const tSplitS = findCurveParameterNearPoint(southCurve, SPLIT_X, 0.0);
    const tRejoinS = findCurveParameterNearPoint(southCurve, REJOIN_X, 0.0);
    const ribbon = buildLevel4RoadRibbon(
      southCurve,
      roadWidth,
      76,
      tSplitS,
      tRejoinS,
      levelCfg,
      'branchSouth',
      westEndArcLen,
    );
    roadGeos.push(ribbon.geometry);
    southSamples = ribbon.samples;
    if (branchEndArcLen === 0) branchEndArcLen = ribbon.endArcLen;
  }

  const eastSourcePts = (northPts && northPts.length >= 10 ? northPts.slice(8) : southPts?.slice(8)) ?? [];
  if (eastSourcePts.length >= 2) {
    const eastCurve = buildExtendedCurve(eastSourcePts, 0, 2.0);
    const ribbon = buildLevel4RoadRibbon(
      eastCurve,
      roadWidth,
      22,
      0,
      1.0,
      levelCfg,
      'east',
      branchEndArcLen,
    );
    roadGeos.push(ribbon.geometry);
    eastSamples = ribbon.samples;
  }

  if (roadGeos.length > 0) {
    const mergedRoad = mergeGeometries(roadGeos, false);
    if (mergedRoad) {
      const roadMesh = new THREE.Mesh(mergedRoad, pbr.warRoad);
      roadMesh.receiveShadow = true;
      arenaRoot.add(roadMesh);
    }
    roadGeos.forEach((g) => g.dispose());
  }

  const rand = seededRand(941);
  if (westSamples.length > 1) {
    appendRoadEdgingBlocks(
      curbGeos,
      westSamples,
      halfRoadW,
      [
        { samples: northSamples, halfWidth: halfRoadW },
        { samples: southSamples, halfWidth: halfRoadW },
        { samples: eastSamples, halfWidth: halfRoadW },
      ],
      levelCfg,
      rand,
    );
  }
  if (northSamples.length > 1) {
    appendRoadEdgingBlocks(
      curbGeos,
      northSamples,
      halfRoadW,
      [
        { samples: westSamples, halfWidth: halfRoadW },
        { samples: southSamples, halfWidth: halfRoadW },
        { samples: eastSamples, halfWidth: halfRoadW },
      ],
      levelCfg,
      rand,
    );
  }
  if (southSamples.length > 1) {
    appendRoadEdgingBlocks(
      curbGeos,
      southSamples,
      halfRoadW,
      [
        { samples: westSamples, halfWidth: halfRoadW },
        { samples: northSamples, halfWidth: halfRoadW },
        { samples: eastSamples, halfWidth: halfRoadW },
      ],
      levelCfg,
      rand,
    );
  }
  if (eastSamples.length > 1) {
    appendRoadEdgingBlocks(
      curbGeos,
      eastSamples,
      halfRoadW,
      [
        { samples: westSamples, halfWidth: halfRoadW },
        { samples: northSamples, halfWidth: halfRoadW },
        { samples: southSamples, halfWidth: halfRoadW },
      ],
      levelCfg,
      rand,
    );
  }

  if (curbGeos.length > 0) {
    const mergedCurbs = mergeGeometries(curbGeos, false);
    if (mergedCurbs) {
      const curbMesh = new THREE.Mesh(mergedCurbs, pbr.granite);
      curbMesh.castShadow = false;
      curbMesh.receiveShadow = true;
      arenaRoot.add(curbMesh);
    }
    curbGeos.forEach((g) => g.dispose());
  }

  // 3. Landmarks, Retaining Walls, Pad Plinths & Crags batched per PBR material
  const buckets: GeometryBuckets = {
    ashlar: [],
    granite: [],
    slateRoof: [],
    orcIron: [],
    charredTimber: [],
    emberGlow: [],
  };
  const brazierLights: BrazierLightTrack[] = [];
  const flameSites: FlameSiteSpec[] = [];
  const bannerSpecs: AnimatedBannerSpec[] = [];

  for (let i = 0; i < levelCfg.pads.length; i++) {
    const pad = levelCfg.pads[i];
    const baseY = sampleHeight(pad.position.x, pad.position.z);
    appendPadPlinthGeometry(buckets.ashlar, pad, baseY);
  }

  addRejoinRetainingWalls(buckets, levelCfg);
  addGondorianEastGatehouse(buckets, sampleHeight, brazierLights, flameSites, bannerSpecs, arenaRoot);
  addOrcBreachGate(buckets, sampleHeight, -21.5, 0.0, Math.PI * 0.5, brazierLights, flameSites, arenaRoot);
  addIslandBastionRuinsWatchPillarsAndCrags(
    buckets,
    levelCfg,
    sampleHeight,
    brazierLights,
    flameSites,
    bannerSpecs,
    arenaRoot,
  );

  const emberMat = new THREE.MeshStandardMaterial({
    color: 0xffb347,
    emissive: 0xea580c,
    emissiveIntensity: 1.45,
    roughness: 0.35,
    metalness: 0.05,
  });

  flushMergedBucket(arenaRoot, buckets.ashlar, pbr.ashlar, true, true);
  flushMergedBucket(arenaRoot, buckets.granite, pbr.granite, true, true);
  flushMergedBucket(arenaRoot, buckets.slateRoof, pbr.slateRoof, true, true);
  flushMergedBucket(arenaRoot, buckets.orcIron, pbr.orcIron, true, true);
  flushMergedBucket(arenaRoot, buckets.charredTimber, pbr.charredTimber, true, true);
  flushMergedBucket(arenaRoot, buckets.emberGlow, emberMat, false, false);

  const bannerSystem = buildAnimatedBannerSystem(arenaRoot, bannerSpecs);
  const fireSystem = buildAnimatedFireSystem(arenaRoot, flameSites);

  // 4. Sparse instanced gnarled conifers clear of lanes and pads (2 draw calls)
  addSparseValleyConifers(arenaRoot, levelCfg, pbr, sampleHeight);

  // 5. Environmental animation loop & clean disposal hooks (zero per-frame heap allocations)
  let animTime = 0;
  let disposed = false;

  const updateLevelEnv = (dt: number, elapsed: number) => {
    if (disposed) return;
    const safeDt = Number.isFinite(dt) && dt > 0 ? (dt > 0.1 ? 0.1 : dt) : 0;
    animTime += safeDt;
    const t = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : animTime;

    emberMat.emissiveIntensity =
      1.38 + 0.28 * Math.sin(t * 6.2) + 0.14 * Math.sin(t * 14.9);

    for (let i = 0; i < brazierLights.length; i++) {
      const track = brazierLights[i];
      const f1 = Math.sin(t * 7.8 + track.phase);
      const f2 = Math.sin(t * 16.3 + track.phase * 1.73);
      const f3 = Math.cos(t * 27.1 + track.phase * 0.61);
      const flicker = 1.0 + 0.16 * f1 + 0.09 * f2 + 0.05 * f3;
      track.light.intensity = track.baseIntensity * flicker;
      track.light.position.set(
        track.baseX + f2 * 0.03,
        track.baseY + f1 * 0.04,
        track.baseZ + f3 * 0.03,
      );
    }

    fireSystem?.update(t);
    bannerSystem?.update(t);
  };

  const disposeLevelEnv = () => {
    if (disposed) return;
    disposed = true;
    bannerSystem?.dispose();
    fireSystem?.dispose();
    emberMat.dispose();
    brazierLights.length = 0;
    flameSites.length = 0;
    bannerSpecs.length = 0;
  };

  arenaRoot.userData.updateLevelEnv = updateLevelEnv;
  arenaRoot.userData.disposeLevelEnv = disposeLevelEnv;
  updateLevelEnv(0, 0);
}
