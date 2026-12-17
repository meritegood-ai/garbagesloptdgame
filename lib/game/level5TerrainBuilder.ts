import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PbrMaterialSet } from './pbrMaterialFactory';
import { BuildPadConfig, LaneId, LevelConfig, PadCategory, Vec3Data } from './types';

type PbrMaterialSetWithValley = PbrMaterialSet & {
  valleyGrass?: THREE.MeshStandardMaterial;
};

interface BrazierAnchor {
  x: number;
  y: number;
  z: number;
  scale: number;
  isEastern: boolean;
  phase: number;
}

interface BrazierLightAnim {
  light: THREE.PointLight;
  baseX: number;
  baseY: number;
  baseZ: number;
  baseIntensity: number;
  baseColor: THREE.Color;
  hotColor: THREE.Color;
  phase: number;
}

interface BannerBuildAccumulator {
  positions: number[];
  normals: number[];
  uvs: number[];
  colors: number[];
  indices: number[];
  dropWeight: number[];
  acrossCoord: number[];
  waveAxis: number[];
  tangentDir: number[];
  centerBias: number[];
  minOutBias: number[];
  phase: number[];
  ampScale: number[];
}

interface FlameInstanceState {
  x: number;
  y: number;
  z: number;
  scaleXZ: number;
  scaleY: number;
  phase: number;
  speed: number;
  yaw: number;
  leanWind: number;
}

interface SparkInstanceState {
  x: number;
  y: number;
  z: number;
  speed: number;
  phase: number;
  orbitRadius: number;
  maxRise: number;
  size: number;
}

interface GeometryBuckets {
  ashlar: THREE.BufferGeometry[];
  granite: THREE.BufferGeometry[];
  slateRoof: THREE.BufferGeometry[];
  orcIron: THREE.BufferGeometry[];
  charredTimber: THREE.BufferGeometry[];
  emberGlow: THREE.BufferGeometry[];
}

interface RoadSample {
  x: number;
  z: number;
  rx: number;
  rz: number;
  tx: number;
  tz: number;
}

type Level5RibbonRole = 'north' | 'center' | 'south' | 'east';

const MERGE_X = 8.5;
const MERGE_Z = 0.0;
const MERGE_CLAMP_START_X = 3.2;

const WIND_DIR_X = -0.94;
const WIND_DIR_Z = 0.34;

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3(1, 1, 1);
const _mat = new THREE.Matrix4();
const _colorTmp = new THREE.Color();
const _emberBaseColor = new THREE.Color(0xea580c);
const _emberHotColor = new THREE.Color(0xff9b35);
const _flameColorBase = new THREE.Color(0xff6b1a);
const _flameColorMid = new THREE.Color(0xffa733);
const _flameColorTip = new THREE.Color(0xffe082);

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

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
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
 * Continuous 140x140 valley & threefold-breach canyon height function for Level 5 (Threefold Breach).
 * Keeps `y = 0` along all three ground lanes (`BreachNorth`, `BreachCenter`, `BreachSouth`),
 * the converged East Citadel corridor (`x: 8.5 -> 18.5`), and around all `levelCfg.pads`,
 * rising smoothly into rocky ridge dividers between the 3 breach lanes and rugged outer canyon flanks.
 */
export function sampleLevel5TerrainHeight(x: number, z: number, levelCfg: LevelConfig): number {
  const dNorth = minDistToLanePolylineXZ(x, z, levelCfg.lanes[LaneId.BreachNorth]);
  const dCenter = minDistToLanePolylineXZ(x, z, levelCfg.lanes[LaneId.BreachCenter]);
  const dSouth = minDistToLanePolylineXZ(x, z, levelCfg.lanes[LaneId.BreachSouth]);
  const dRoad = Math.min(dNorth, dCenter, dSouth);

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

  // Rocky ridge dividers nestled between BreachNorth / BreachCenter / BreachSouth before x = 8.5
  const dividerX = smoothstep(-23.0, -16.0, x) * (1 - smoothstep(2.5, 7.2, x));
  const dividerZ = 1 - smoothstep(8.5, 13.5, Math.abs(z));
  const dividerNoise = 0.62 + 0.56 * ridgedFbm3(x * 0.115 + 3.8, z * 0.115 - 2.4);
  const laneDividerY = dividerX * dividerZ * 2.35 * dividerNoise;

  // Attenuate southern foreground so camera view across the South flank stays unobstructed
  const isSouthForeground = z > 13.5 && Math.abs(x) < 18.5;
  const southSightAtten = isSouthForeground ? 0.4 : 1.0;

  // Canyon walls flanking the converged East Citadel corridor (x: 8.5 -> 18.5)
  const eastWallX = smoothstep(6.2, 9.8, x) * (1 - smoothstep(19.5, 25.5, x));
  const eastWallZ = smoothstep(4.5, 8.8, Math.abs(z));
  const eastRidgeY = eastWallX * eastWallZ * 2.65 * southSightAtten;

  // Outer elliptical valley bowl rising smoothly into rugged canyon flanks
  const ellipticalR = Math.hypot(x / 22.5, z / 14.8);
  const warp = (fbm4(x * 0.036 + 4.7, z * 0.036 - 3.3) - 0.5) * 0.14;
  const warpedR = ellipticalR + warp;

  let outerBowlY = 0;
  if (warpedR > 0.96) {
    const bowlMask = smoothstep(0.96, 1.52, warpedR);
    const excess = warpedR - 0.96;
    const baseRise = bowlMask * (1.85 + 5.1 * Math.pow(excess, 1.18));

    const hills = fbm4(x * 0.044 - 2.9, z * 0.044 + 6.5);
    const ridges = ridgedFbm3(x * 0.078 + 8.1, z * 0.078 - 4.9);
    const flankWeight = smoothstep(1.2, 2.45, warpedR);
    const terrainMod = 0.56 + 0.52 * hills + 0.48 * ridges * flankWeight;

    outerBowlY = baseRise * terrainMod * southSightAtten;
  }

  return Math.max(laneDividerY, eastRidgeY, outerBowlY) * corridorMask;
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
  const cos = Math.cos(parentRotY);
  const sin = Math.sin(parentRotY);
  const wx = originX + lx * cos + lz * sin;
  const wy = originY + ly;
  const wz = originZ - lx * sin + lz * cos;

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
  let bestT = 1;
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

function sampleCurveCenterline(
  curve: THREE.CatmullRomCurve3,
  segments: number,
  tStart: number,
  tEnd: number,
  clampEndToMerge: boolean,
): RoadSample[] {
  const samples: RoadSample[] = [];
  for (let i = 0; i <= segments; i++) {
    const frac = i / segments;
    const t = tStart + frac * (tEnd - tStart);
    const pt = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);

    let cx = pt.x;
    let cz = pt.z;
    let tx = tan.x;
    let tz = tan.z;

    if (clampEndToMerge && i === segments) {
      cx = MERGE_X;
      cz = MERGE_Z;
      tx = 1;
      tz = 0;
    }

    const tanLen = Math.hypot(tx, tz) || 1;
    tx /= tanLen;
    tz /= tanLen;
    samples.push({ x: cx, z: cz, rx: -tz, rz: tx, tx, tz });
  }
  return samples;
}

function evalSampleZAtX(samples: RoadSample[], targetX: number, fallbackZ: number): number {
  if (samples.length === 0) return fallbackZ;
  if (targetX <= samples[0].x) return samples[0].z;
  const last = samples[samples.length - 1];
  if (targetX >= last.x) return last.z;

  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i];
    const b = samples[i + 1];
    if ((a.x <= targetX && targetX <= b.x) || (b.x <= targetX && targetX <= a.x)) {
      const span = b.x - a.x;
      if (Math.abs(span) < 1e-6) return a.z;
      const t = clamp01((targetX - a.x) / span);
      return a.z + (b.z - a.z) * t;
    }
  }
  return last.z;
}

/**
 * Builds a recessed 5-column road ribbon for Level 5.
 * Clamps vertices cleanly near the 3-way convergence (`x = MERGE_X`, `z = MERGE_Z`)
 * so `BreachNorth`, `BreachCenter`, `BreachSouth`, and the shared East Citadel corridor
 * meet edge-to-edge with zero overlapping triangles and zero z-fighting.
 */
function buildLevel5RoadRibbon(
  curve: THREE.CatmullRomCurve3,
  width: number,
  segments: number,
  tStart: number,
  tEnd: number,
  levelCfg: LevelConfig,
  role: Level5RibbonRole,
  northRef: RoadSample[],
  centerRef: RoadSample[],
  southRef: RoadSample[],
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

    if (role !== 'east' && i === segments) {
      cx = MERGE_X;
      cz = MERGE_Z;
      tx = 1;
      tz = 0;
    } else if (role === 'east' && i === 0) {
      cx = MERGE_X;
      cz = MERGE_Z;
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

      if (role === 'east') {
        if (vx < MERGE_X) vx = MERGE_X;
      } else {
        if (vx > MERGE_X) vx = MERGE_X;

        if (vx > MERGE_CLAMP_START_X) {
          const cZ = evalSampleZAtX(centerRef, vx, MERGE_Z);
          const nZ = evalSampleZAtX(northRef, vx, -8.0);
          const sZ = evalSampleZAtX(southRef, vx, 8.0);

          const northBoundary = Math.min(cZ - halfW, Math.max(cZ - skirtW, nZ + halfW));
          const southBoundary = Math.max(cZ + halfW, Math.min(cZ + skirtW, sZ - halfW));

          if (role === 'north') {
            if (vz > northBoundary) {
              const fracSkirt = clamp01((northBoundary - (cZ - skirtW)) / (skirtW - halfW));
              vz = northBoundary;
              yOff = lerp(-0.04, 0.012, fracSkirt);
              vCoord = clamp01(0.5 + (vz - cz) / width);
            }
          } else if (role === 'south') {
            if (vz < southBoundary) {
              const fracSkirt = clamp01(((cZ + skirtW) - southBoundary) / (skirtW - halfW));
              vz = southBoundary;
              yOff = lerp(-0.04, 0.012, fracSkirt);
              vCoord = clamp01(0.5 + (vz - cz) / width);
            }
          } else if (role === 'center') {
            if (k === 0 && vz < northBoundary) {
              const fracSkirt = clamp01((northBoundary - (cZ - skirtW)) / (skirtW - halfW));
              vz = northBoundary;
              yOff = lerp(-0.04, 0.012, fracSkirt);
              vCoord = clamp01(0.5 + (vz - cz) / width);
            } else if (k === 4 && vz > southBoundary) {
              const fracSkirt = clamp01(((cZ + skirtW) - southBoundary) / (skirtW - halfW));
              vz = southBoundary;
              yOff = lerp(-0.04, 0.012, fracSkirt);
              vCoord = clamp01(0.5 + (vz - cz) / width);
            }
          }
        }
      }

      const terrainY = sampleLevel5TerrainHeight(vx, vz, levelCfg);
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
  gatePositions: Array<{ x: number; z: number }>,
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

      if (kx < -21.2 || kx > 17.6) return;
      for (let g = 0; g < gatePositions.length; g++) {
        if (Math.hypot(kx - gatePositions[g].x, kz - gatePositions[g].z) < 2.15) {
          return;
        }
      }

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

      // 6-point clearance check so kerbstones never cross any converging roadbed or build pad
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

      const terrainY = sampleLevel5TerrainHeight(kx, kz, levelCfg);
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

  // Compact tapered stone plinths (<= 1.08 outer radius)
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

function isClearOfLevel5PlayArea(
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
  if (minDistToLanePolylineXZ(x, z, levelCfg.lanes[LaneId.BreachNorth]) < minLaneDist) {
    return false;
  }
  if (minDistToLanePolylineXZ(x, z, levelCfg.lanes[LaneId.BreachCenter]) < minLaneDist) {
    return false;
  }
  if (minDistToLanePolylineXZ(x, z, levelCfg.lanes[LaneId.BreachSouth]) < minLaneDist) {
    return false;
  }
  return true;
}

function addConvergenceRetainingWalls(
  buckets: GeometryBuckets,
  levelCfg: LevelConfig,
  sampleHeight: (x: number, z: number) => number,
): void {
  // Carved ashlar retaining walls flanking the East convergence corridor (x: 10.6 -> 17.6)
  // North wall is taller (2.3m) with merlons; South wall is lower (1.35m) for clear camera sightlines.
  const walls: Array<{ side: -1 | 1; wallH: number; zPos: number; startX: number; endX: number }> = [
    { side: -1, wallH: 2.3, zPos: -5.45, startX: 10.6, endX: 17.6 },
    { side: 1, wallH: 1.35, zPos: 5.75, startX: 10.8, endX: 17.6 },
  ];

  for (const { side, wallH, zPos, startX, endX } of walls) {
    const centerX = (startX + endX) * 0.5;
    const spanLen = endX - startX;
    if (isClearOfLevel5PlayArea(centerX, zPos, levelCfg, 1.9, 2.2)) {
      const baseY = Math.min(0, sampleHeight(centerX, zPos));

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

      const buttressXs = [startX + 0.35, startX + spanLen * 0.38, startX + spanLen * 0.68, endX - 0.35];
      for (const bx of buttressXs) {
        if (!isClearOfLevel5PlayArea(bx, zPos, levelCfg, 1.85, 2.1)) continue;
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
        for (let mx = startX + 0.75; mx <= endX - 0.75; mx += 1.3) {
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
  }

  // Low carved ashlar convergence parapet curbs flanking the East approach (x = 11.8, |z| = 2.05)
  for (const side of [-1, 1]) {
    const gz = side * 2.05;
    if (!isClearOfLevel5PlayArea(11.8, gz, levelCfg, 1.45, 1.55)) continue;
    pushGeo(buckets.ashlar, new THREE.BoxGeometry(1.25, 0.32, 0.34), 11.8, 0.15, gz);
    pushGeo(buckets.ashlar, new THREE.BoxGeometry(0.32, 0.48, 0.42), 11.24, 0.23, gz);
    pushGeo(buckets.ashlar, new THREE.BoxGeometry(0.32, 0.48, 0.42), 12.36, 0.23, gz);
  }
}

function createBannerAccumulator(): BannerBuildAccumulator {
  return {
    positions: [],
    normals: [],
    uvs: [],
    colors: [],
    indices: [],
    dropWeight: [],
    acrossCoord: [],
    waveAxis: [],
    tangentDir: [],
    centerBias: [],
    minOutBias: [],
    phase: [],
    ampScale: [],
  };
}

function appendVerticalBanner(
  acc: BannerBuildAccumulator,
  opts: {
    originX: number;
    originY: number;
    originZ: number;
    facingX: number;
    facingZ: number;
    width: number;
    height: number;
    notchDepth: number;
    bodyHex: number;
    trimHex: number;
    sootHex: number;
    phase: number;
    ampScale: number;
    wallMounted: boolean;
  },
): void {
  const fLen = Math.hypot(opts.facingX, opts.facingZ) || 1;
  const fx = opts.facingX / fLen;
  const fz = opts.facingZ / fLen;
  const rx = fz;
  const rz = -fx;

  const cols = 6;
  const rows = 9;
  const baseVertex = acc.positions.length / 3;

  for (let i = 0; i <= rows; i++) {
    const vNorm = i / rows;
    for (let j = 0; j <= cols; j++) {
      const uNorm = j / cols;
      const across = uNorm * 2 - 1;
      const colH = opts.height - opts.notchDepth * (1 - Math.abs(across));

      const vx = opts.originX + rx * (across * opts.width * 0.5);
      const vy = opts.originY - vNorm * colH;
      const vz = opts.originZ + rz * (across * opts.width * 0.5);

      acc.positions.push(vx, vy, vz);
      acc.normals.push(fx, 0, fz);
      acc.uvs.push(uNorm, 1 - vNorm);

      _colorTmp.setHex(opts.bodyHex);
      if (Math.abs(across) < 0.22 && vNorm > 0.18 && vNorm < 0.68) {
        _colorTmp.lerp(new THREE.Color(opts.trimHex), 0.72);
      }
      if (vNorm > 0.65) {
        const sootT = (vNorm - 0.65) / 0.35;
        _colorTmp.lerp(new THREE.Color(opts.sootHex), sootT * 0.65);
      }
      acc.colors.push(_colorTmp.r, _colorTmp.g, _colorTmp.b);

      acc.dropWeight.push(vNorm);
      acc.acrossCoord.push(across);
      acc.waveAxis.push(fx, 0, fz);
      acc.tangentDir.push(0, -1, 0);
      acc.centerBias.push(opts.wallMounted ? 0.42 : 0.0);
      acc.minOutBias.push(opts.wallMounted ? -0.05 : -2.0);
      acc.phase.push(opts.phase);
      acc.ampScale.push(opts.ampScale);
    }
  }

  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const a = baseVertex + i * (cols + 1) + j;
      const b = a + 1;
      const c = a + (cols + 1);
      const d = c + 1;
      acc.indices.push(a, c, b, b, c, d);
    }
  }
}

function appendHorizontalPennant(
  acc: BannerBuildAccumulator,
  opts: {
    originX: number;
    originY: number;
    originZ: number;
    dirX: number;
    dirZ: number;
    length: number;
    baseHeight: number;
    tipHeight: number;
    notchDepth: number;
    bodyHex: number;
    trimHex: number;
    sootHex: number;
    phase: number;
    ampScale: number;
  },
): void {
  const dLen = Math.hypot(opts.dirX, opts.dirZ) || 1;
  const dx = opts.dirX / dLen;
  const dz = opts.dirZ / dLen;
  const nx = -dz;
  const nz = dx;

  const cols = 10;
  const rows = 4;
  const baseVertex = acc.positions.length / 3;

  for (let r = 0; r <= rows; r++) {
    const vNorm = r / rows;
    const across = vNorm * 2 - 1;
    for (let c = 0; c <= cols; c++) {
      const uNorm = c / cols;
      const colLen = opts.length - opts.notchDepth * (1 - Math.abs(across));
      const halfH = lerp(opts.baseHeight * 0.5, opts.tipHeight * 0.5, uNorm);

      const vx = opts.originX + dx * (uNorm * colLen);
      const vy = opts.originY + across * halfH;
      const vz = opts.originZ + dz * (uNorm * colLen);

      acc.positions.push(vx, vy, vz);
      acc.normals.push(nx, 0, nz);
      acc.uvs.push(uNorm, vNorm);

      _colorTmp.setHex(opts.bodyHex);
      if (Math.abs(across) < 0.25 && uNorm > 0.12 && uNorm < 0.65) {
        _colorTmp.lerp(new THREE.Color(opts.trimHex), 0.72);
      }
      if (uNorm > 0.65) {
        const sootT = (uNorm - 0.65) / 0.35;
        _colorTmp.lerp(new THREE.Color(opts.sootHex), sootT * 0.68);
      }
      acc.colors.push(_colorTmp.r, _colorTmp.g, _colorTmp.b);

      acc.dropWeight.push(uNorm);
      acc.acrossCoord.push(across);
      acc.waveAxis.push(nx, 0, nz);
      acc.tangentDir.push(dx, 0, dz);
      acc.centerBias.push(0.0);
      acc.minOutBias.push(-2.0);
      acc.phase.push(opts.phase);
      acc.ampScale.push(opts.ampScale);
    }
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = baseVertex + r * (cols + 1) + c;
      const b = a + 1;
      const cIdx = a + (cols + 1);
      const d = cIdx + 1;
      acc.indices.push(a, b, cIdx, b, d, cIdx);
    }
  }
}

function addGondorianEastGatehouse(
  buckets: GeometryBuckets,
  sampleHeight: (x: number, z: number) => number,
  brazierLights: BrazierLightAnim[],
  brazierAnchors: BrazierAnchor[],
  bannerAcc: BannerBuildAccumulator,
  arenaRoot: THREE.Group,
): void {
  const gx = 19.0;
  const gz = 0.0;
  const baseY = sampleHeight(gx, gz);
  const foot = -0.65;

  // Twin austere octagonal watchtowers flanking the East Citadel exit
  for (let tIdx = 0; tIdx < 2; tIdx++) {
    const zOff = tIdx === 0 ? -2.95 : 2.95;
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

    // Dark weathered slate spire + blackened-iron finial + tall pennant mast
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
    pushGeo(
      buckets.orcIron,
      new THREE.CylinderGeometry(0.025, 0.04, 0.85, 5),
      tx,
      towerGround + 10.95,
      tz,
    );
    pushGeo(
      buckets.orcIron,
      new THREE.ConeGeometry(0.055, 0.18, 4),
      tx,
      towerGround + 11.42,
      tz,
    );

    appendHorizontalPennant(bannerAcc, {
      originX: tx,
      originY: towerGround + 11.08,
      originZ: tz,
      dirX: WIND_DIR_X,
      dirZ: WIND_DIR_Z,
      length: 1.65,
      baseHeight: 0.44,
      tipHeight: 0.15,
      notchDepth: 0.28,
      bodyHex: 0x2a3b4f,
      trimHex: 0x738496,
      sootHex: 0x161f29,
      phase: 0.9 + tIdx * 2.1,
      ampScale: 0.26,
    });

    // Wind-whipped weathered slate-indigo Gondorian war banner on West face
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
    appendVerticalBanner(bannerAcc, {
      originX: bannerX,
      originY: towerGround + 5.25,
      originZ: tz,
      facingX: -1,
      facingZ: 0,
      width: 0.82,
      height: 2.38,
      notchDepth: 0.42,
      bodyHex: 0x263547,
      trimHex: 0x6c7c8e,
      sootHex: 0x151d26,
      phase: tIdx * 1.85,
      ampScale: 0.36,
      wallMounted: true,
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

  // Twin warm ember braziers flanking the archway (illuminated by independent flickering PointLights)
  for (let bIdx = 0; bIdx < 2; bIdx++) {
    const zOff = bIdx === 0 ? -1.85 : 1.85;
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

    brazierAnchors.push({
      x: bx,
      y: by + 1.42,
      z: bz,
      scale: 1.05,
      isEastern: true,
      phase: bIdx * 2.35,
    });

    const bastionLight = new THREE.PointLight(0xff9642, 2.1, 12.5, 2);
    bastionLight.position.set(bx, by + 2.05, bz);
    bastionLight.castShadow = false;
    arenaRoot.add(bastionLight);
    brazierLights.push({
      light: bastionLight,
      baseX: bx,
      baseY: by + 2.05,
      baseZ: bz,
      baseIntensity: 2.1,
      baseColor: new THREE.Color(0xff7e2e),
      hotColor: new THREE.Color(0xffbf5e),
      phase: bIdx * 2.7 + 0.4,
    });
  }
}

function addOrcBreachGate(
  buckets: GeometryBuckets,
  sampleHeight: (x: number, z: number) => number,
  gx: number,
  gz: number,
  rotY: number,
  brazierLights: BrazierLightAnim[],
  brazierAnchors: BrazierAnchor[],
  bannerAcc: BannerBuildAccumulator,
  gateIndex: number,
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

    const cosR = Math.cos(rotY);
    const sinR = Math.sin(rotY);
    const lx = side * 1.68;
    const lz = 0.95;
    brazierAnchors.push({
      x: gx + lx * cosR + lz * sinR,
      y: baseY + 1.04,
      z: gz - lx * sinR + lz * cosR,
      scale: 0.88,
      isEastern: false,
      phase: gateIndex * 1.9 + (side > 0 ? 1.1 : 0.0),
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

  // Tall blackened-iron Orc war standard rising above the breach gate lintel
  localPush(buckets.orcIron, new THREE.CylinderGeometry(0.035, 0.05, 1.95, 5), 0, 5.35, -0.15);
  localPush(buckets.orcIron, new THREE.ConeGeometry(0.075, 0.28, 4), 0, 6.44, -0.15);
  {
    const cosR = Math.cos(rotY);
    const sinR = Math.sin(rotY);
    const stdX = gx + -0.15 * sinR;
    const stdZ = gz + -0.15 * cosR;
    appendHorizontalPennant(bannerAcc, {
      originX: stdX,
      originY: baseY + 5.95,
      originZ: stdZ,
      dirX: WIND_DIR_X,
      dirZ: WIND_DIR_Z,
      length: 1.48,
      baseHeight: 0.5,
      tipHeight: 0.16,
      notchDepth: 0.34,
      bodyHex: 0x561a1c,
      trimHex: 0x872924,
      sootHex: 0x240f10,
      phase: 1.4 + gateIndex * 1.75,
      ampScale: 0.28,
    });
  }

  const fwdX = Math.sin(rotY);
  const fwdZ = Math.cos(rotY);
  const lightX = gx + fwdX * 1.1;
  const lightY = baseY + 1.85;
  const lightZ = gz + fwdZ * 1.1;
  const light = new THREE.PointLight(0xff7d33, 2.1, 10, 2);
  light.position.set(lightX, lightY, lightZ);
  light.castShadow = false;
  arenaRoot.add(light);
  brazierLights.push({
    light,
    baseX: lightX,
    baseY: lightY,
    baseZ: lightZ,
    baseIntensity: 2.1,
    baseColor: new THREE.Color(0xea5b1e),
    hotColor: new THREE.Color(0xff9c45),
    phase: 3.1 + gateIndex * 2.2,
  });
}

function resolveOrcGateTransform(
  pts: Vec3Data[] | undefined,
  fallbackX: number,
  fallbackZ: number,
): { x: number; z: number; rotY: number } {
  if (!pts || pts.length < 2) {
    return { x: fallbackX, z: fallbackZ, rotY: Math.PI * 0.5 };
  }
  const p0 = pts[0];
  const p1 = pts[1];
  const dx = p1.x - p0.x;
  const dz = p1.z - p0.z;
  const len = Math.hypot(dx, dz) || 1;
  const nx = dx / len;
  const nz = dz / len;
  return {
    x: p0.x - nx * 0.35,
    z: p0.z - nz * 0.35,
    rotY: Math.atan2(nx, nz),
  };
}

function addWatchPillarRuinsAndCrags(
  buckets: GeometryBuckets,
  levelCfg: LevelConfig,
  sampleHeight: (x: number, z: number) => number,
  brazierAnchors: BrazierAnchor[],
  bannerAcc: BannerBuildAccumulator,
): void {
  const rand = seededRand(5093);

  // 1. Fortified convergence Watch-Pillars flanking the East Citadel throat
  for (const [px, pz, side] of [
    [11.2, -5.45, -1],
    [11.2, 5.75, 1],
  ] as const) {
    if (!isClearOfLevel5PlayArea(px, pz, levelCfg, 2.3, 2.6)) continue;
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
      // Gondorian watch-pillar banner facing the convergence approach
      pushGeo(buckets.charredTimber, new THREE.CylinderGeometry(0.04, 0.04, 0.78, 6), px, py + 3.62, pz + 0.72, 0, 0, Math.PI * 0.5);
      pushGeo(buckets.orcIron, new THREE.BoxGeometry(0.08, 0.08, 0.24), px, py + 3.62, pz + 0.6);
      appendVerticalBanner(bannerAcc, {
        originX: px,
        originY: py + 3.62,
        originZ: pz + 0.72,
        facingX: 0,
        facingZ: 1,
        width: 0.58,
        height: 1.55,
        notchDepth: 0.28,
        bodyHex: 0x263547,
        trimHex: 0x6c7c8e,
        sootHex: 0x151d26,
        phase: 2.6,
        ampScale: 0.28,
        wallMounted: true,
      });
    }
    pushGeo(buckets.orcIron, new THREE.CylinderGeometry(0.32, 0.18, 0.28, 6), px, py + pillarH + 0.8, pz);
    pushGeo(buckets.emberGlow, new THREE.DodecahedronGeometry(0.2, 0), px, py + pillarH + 0.92, pz);
    brazierAnchors.push({
      x: px,
      y: py + pillarH + 0.96,
      z: pz,
      scale: 0.9,
      isEastern: true,
      phase: side < 0 ? 1.55 : 3.85,
    });
  }

  // 2. Watch-pillar & outpost ruins along the rocky divider ridges and North valley flank
  const ruinSites: Array<[number, number, number, number]> = [
    [-11.5, -5.2, 0.2, 0.86],
    [-11.5, 5.2, -0.2, 0.84],
    [-1.5, -5.0, -0.26, 0.82],
    [-1.5, 5.0, 0.26, 0.8],
    [-14.8, -15.2, 0.35, 0.95],
    [6.5, -14.8, -0.25, 0.92],
    [17.8, -13.6, 0.42, 0.9],
  ];

  for (const [rx, rz, rotY, sc] of ruinSites) {
    if (!isClearOfLevel5PlayArea(rx, rz, levelCfg, 3.0, 3.0)) continue;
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
  }

  // 3. Sculpted Jagged Granite Crags framing the ridge dividers & outer canyon flanks
  const cragCoords: Array<[number, number, number, number]> = [
    [-15.5, -5.2, 1.18, 0.46],
    [-6.5, -5.0, 1.22, 0.48],
    [1.8, -4.6, 1.1, 0.42],
    [-15.5, 5.2, 1.18, 0.46],
    [-6.5, 5.0, 1.22, 0.48],
    [1.8, 4.6, 1.1, 0.42],
    [-25.5, -16.0, 1.9, 1.15],
    [-18.5, -17.0, 1.8, 1.05],
    [-8.5, -16.8, 1.9, 1.1],
    [1.5, -16.0, 1.85, 1.08],
    [11.8, -14.8, 1.75, 1.05],
    [22.5, -14.5, 1.9, 1.15],
    [-25.5, 16.0, 1.85, 1.05],
    [-18.5, 16.8, 1.65, 0.85],
    [22.5, 14.5, 1.85, 1.0],
    [-25.8, -5.4, 1.65, 0.95],
    [-25.8, 5.4, 1.65, 0.95],
  ];

  for (let i = 0; i < cragCoords.length; i++) {
    const [mx, mz, sx, sy] = cragCoords[i];
    if (!isClearOfLevel5PlayArea(mx, mz, levelCfg, 3.0, 3.0)) continue;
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
  const rand = seededRand(1509);
  const candidateSites: Array<[number, number]> = [
    [-27.5, -18.5],
    [-21.2, -18.8],
    [-13.5, -18.2],
    [-5.8, -17.8],
    [2.5, -17.6],
    [10.8, -17.2],
    [18.8, -16.8],
    [26.5, -15.5],
    [-28.2, -5.2],
    [-28.2, 5.2],
    [-26.5, 18.0],
    [-20.8, 19.0],
    [20.8, 17.2],
    [26.5, 15.8],
    [27.2, -6.8],
    [27.2, 6.8],
    [-17.2, -5.2],
    [-17.2, 5.2],
    [-8.8, -5.0],
    [-8.8, 5.0],
  ];

  const placements: Array<{ x: number; z: number; scale: number; yaw: number; colorHex: number }> = [];
  const coniferPalette = [0x223a28, 0x29442e, 0x1c3222, 0x2e4a32];

  for (const [cx, cz] of candidateSites) {
    const tx = cx + (rand() - 0.5) * 1.2;
    const tz = cz + (rand() - 0.5) * 1.2;
    if (tz > 13.0 && Math.abs(tx) < 18.5) continue;
    if (!isClearOfLevel5PlayArea(tx, tz, levelCfg, 3.4, 3.5)) continue;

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

/**
 * Builds the complete Level 5 (Threefold Breach) Tolkien-inspired environment:
 * - Continuous 96x96 valley & lane-divider terrain (`pbr.valleyGrass`)
 * - 3 non-overlapping recessed `pbr.warRoad` breach roads converging cleanly at `x = 8.5`
 *   into the shared East Citadel corridor (`x: 8.5 -> 18.5`)
 * - Cleared `pbr.granite` kerbstones, `pbr.ashlar` convergence retaining walls,
 *   and tapered pad plinths (`<= 1.08` radius)
 * - Austere Gondorian East Gatehouse at `(19.0, 0, 0)`, 3 jagged Orc breach gates
 *   at the North/Center/South West entries, watch-pillar ruins, granite crags,
 *   and sparse instanced gnarled conifers
 * - Merged per PBR material (~12 draw calls total)
 */
export function buildLevel5ThreefoldBreach(
  arenaRoot: THREE.Group,
  levelCfg: LevelConfig,
  pbr: PbrMaterialSet,
): void {
  const sampleHeight = (x: number, z: number) => sampleLevel5TerrainHeight(x, z, levelCfg);

  // 1. Continuous 96x96 valley & ridge-divider terrain (1 draw call)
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

  // 2. Threefold converging recessed roadbeds (1 draw call) & cleared granite kerbstones (1 draw call)
  const northPts = levelCfg.lanes[LaneId.BreachNorth];
  const centerPts = levelCfg.lanes[LaneId.BreachCenter];
  const southPts = levelCfg.lanes[LaneId.BreachSouth];
  const roadWidth = 2.45;
  const halfRoadW = roadWidth * 0.5;

  const northCurve = northPts && northPts.length >= 2 ? buildExtendedCurve(northPts, 1.4, 2.0) : null;
  const centerCurve = centerPts && centerPts.length >= 2 ? buildExtendedCurve(centerPts, 1.4, 2.0) : null;
  const southCurve = southPts && southPts.length >= 2 ? buildExtendedCurve(southPts, 1.4, 2.0) : null;

  const tMergeN = northCurve ? findCurveParameterNearPoint(northCurve, MERGE_X, MERGE_Z) : 1;
  const tMergeC = centerCurve ? findCurveParameterNearPoint(centerCurve, MERGE_X, MERGE_Z) : 1;
  const tMergeS = southCurve ? findCurveParameterNearPoint(southCurve, MERGE_X, MERGE_Z) : 1;

  const northRef = northCurve ? sampleCurveCenterline(northCurve, 64, 0, tMergeN, true) : [];
  const centerRef = centerCurve ? sampleCurveCenterline(centerCurve, 64, 0, tMergeC, true) : [];
  const southRef = southCurve ? sampleCurveCenterline(southCurve, 64, 0, tMergeS, true) : [];

  const roadGeos: THREE.BufferGeometry[] = [];
  const curbGeos: THREE.BufferGeometry[] = [];

  let northSamples: RoadSample[] = [];
  let centerSamples: RoadSample[] = [];
  let southSamples: RoadSample[] = [];
  let eastSamples: RoadSample[] = [];
  let mergeArcLen = 0;

  if (northCurve) {
    const ribbon = buildLevel5RoadRibbon(
      northCurve,
      roadWidth,
      64,
      0,
      tMergeN,
      levelCfg,
      'north',
      northRef,
      centerRef,
      southRef,
      0,
    );
    roadGeos.push(ribbon.geometry);
    northSamples = ribbon.samples;
    mergeArcLen = Math.max(mergeArcLen, ribbon.endArcLen);
  }

  if (centerCurve) {
    const ribbon = buildLevel5RoadRibbon(
      centerCurve,
      roadWidth,
      64,
      0,
      tMergeC,
      levelCfg,
      'center',
      northRef,
      centerRef,
      southRef,
      0,
    );
    roadGeos.push(ribbon.geometry);
    centerSamples = ribbon.samples;
    mergeArcLen = Math.max(mergeArcLen, ribbon.endArcLen);
  }

  if (southCurve) {
    const ribbon = buildLevel5RoadRibbon(
      southCurve,
      roadWidth,
      64,
      0,
      tMergeS,
      levelCfg,
      'south',
      northRef,
      centerRef,
      southRef,
      0,
    );
    roadGeos.push(ribbon.geometry);
    southSamples = ribbon.samples;
    mergeArcLen = Math.max(mergeArcLen, ribbon.endArcLen);
  }

  const sharedTailPts =
    centerPts?.filter((p) => p.x > MERGE_X + 0.25) ??
    northPts?.filter((p) => p.x > MERGE_X + 0.25) ??
    southPts?.filter((p) => p.x > MERGE_X + 0.25) ??
    [];
  const eastSourcePts: Vec3Data[] = [
    { x: MERGE_X, y: 0.15, z: MERGE_Z },
    ...(sharedTailPts.length > 0 ? sharedTailPts : [{ x: 18.5, y: 0.15, z: MERGE_Z }]),
  ];
  const eastCurve = buildExtendedCurve(eastSourcePts, 0, 2.0);
  const eastRibbon = buildLevel5RoadRibbon(
    eastCurve,
    roadWidth,
    24,
    0,
    1.0,
    levelCfg,
    'east',
    northRef,
    centerRef,
    southRef,
    mergeArcLen,
  );
  roadGeos.push(eastRibbon.geometry);
  eastSamples = eastRibbon.samples;

  if (roadGeos.length > 0) {
    const mergedRoad = mergeGeometries(roadGeos, false);
    if (mergedRoad) {
      const roadMesh = new THREE.Mesh(mergedRoad, pbr.warRoad);
      roadMesh.receiveShadow = true;
      arenaRoot.add(roadMesh);
    }
    roadGeos.forEach((g) => g.dispose());
  }

  const northGate = resolveOrcGateTransform(northPts, -21.5, -10.5);
  const centerGate = resolveOrcGateTransform(centerPts, -21.5, 0.0);
  const southGate = resolveOrcGateTransform(southPts, -21.5, 10.5);
  const gatePositions = [
    { x: northGate.x, z: northGate.z },
    { x: centerGate.x, z: centerGate.z },
    { x: southGate.x, z: southGate.z },
  ];

  const rand = seededRand(953);
  if (northSamples.length > 1) {
    appendRoadEdgingBlocks(
      curbGeos,
      northSamples,
      halfRoadW,
      [
        { samples: centerSamples, halfWidth: halfRoadW },
        { samples: southSamples, halfWidth: halfRoadW },
        { samples: eastSamples, halfWidth: halfRoadW },
      ],
      gatePositions,
      levelCfg,
      rand,
    );
  }
  if (centerSamples.length > 1) {
    appendRoadEdgingBlocks(
      curbGeos,
      centerSamples,
      halfRoadW,
      [
        { samples: northSamples, halfWidth: halfRoadW },
        { samples: southSamples, halfWidth: halfRoadW },
        { samples: eastSamples, halfWidth: halfRoadW },
      ],
      gatePositions,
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
        { samples: northSamples, halfWidth: halfRoadW },
        { samples: centerSamples, halfWidth: halfRoadW },
        { samples: eastSamples, halfWidth: halfRoadW },
      ],
      gatePositions,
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
        { samples: northSamples, halfWidth: halfRoadW },
        { samples: centerSamples, halfWidth: halfRoadW },
        { samples: southSamples, halfWidth: halfRoadW },
      ],
      gatePositions,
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
  const brazierLights: BrazierLightAnim[] = [];
  const brazierAnchors: BrazierAnchor[] = [];
  const bannerAcc = createBannerAccumulator();

  for (let i = 0; i < levelCfg.pads.length; i++) {
    const pad = levelCfg.pads[i];
    const baseY = sampleHeight(pad.position.x, pad.position.z);
    appendPadPlinthGeometry(buckets.ashlar, pad, baseY);
  }

  addConvergenceRetainingWalls(buckets, levelCfg, sampleHeight);
  addGondorianEastGatehouse(buckets, sampleHeight, brazierLights, brazierAnchors, bannerAcc, arenaRoot);
  addOrcBreachGate(
    buckets,
    sampleHeight,
    northGate.x,
    northGate.z,
    northGate.rotY,
    brazierLights,
    brazierAnchors,
    bannerAcc,
    0,
    arenaRoot,
  );
  addOrcBreachGate(
    buckets,
    sampleHeight,
    centerGate.x,
    centerGate.z,
    centerGate.rotY,
    brazierLights,
    brazierAnchors,
    bannerAcc,
    1,
    arenaRoot,
  );
  addOrcBreachGate(
    buckets,
    sampleHeight,
    southGate.x,
    southGate.z,
    southGate.rotY,
    brazierLights,
    brazierAnchors,
    bannerAcc,
    2,
    arenaRoot,
  );
  addWatchPillarRuinsAndCrags(buckets, levelCfg, sampleHeight, brazierAnchors, bannerAcc);

  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const ownedInstancedMeshes: THREE.InstancedMesh[] = [];

  const emberMat = new THREE.MeshStandardMaterial({
    color: 0xffb347,
    emissive: 0xea580c,
    emissiveIntensity: 1.45,
    roughness: 0.35,
    metalness: 0.05,
  });
  ownedMaterials.push(emberMat);

  flushMergedBucket(arenaRoot, buckets.ashlar, pbr.ashlar, true, true);
  flushMergedBucket(arenaRoot, buckets.granite, pbr.granite, true, true);
  flushMergedBucket(arenaRoot, buckets.slateRoof, pbr.slateRoof, true, true);
  flushMergedBucket(arenaRoot, buckets.orcIron, pbr.orcIron, true, true);
  flushMergedBucket(arenaRoot, buckets.charredTimber, pbr.charredTimber, true, true);
  flushMergedBucket(arenaRoot, buckets.emberGlow, emberMat, false, false);

  // 3b. Wind-whipped war banners (1 merged mesh with zero-allocation vertex wave updater)
  const bannerVertCount = bannerAcc.positions.length / 3;
  let bannerPosAttr: THREE.BufferAttribute | null = null;
  let bannerNormAttr: THREE.BufferAttribute | null = null;
  let bannerPosArr: Float32Array | null = null;
  let bannerNormArr: Float32Array | null = null;
  let bannerRestPos: Float32Array | null = null;
  let bannerRestNorm: Float32Array | null = null;
  let bannerDropWeight: Float32Array | null = null;
  let bannerAcrossCoord: Float32Array | null = null;
  let bannerWaveAxis: Float32Array | null = null;
  let bannerTangentDir: Float32Array | null = null;
  let bannerCenterBias: Float32Array | null = null;
  let bannerMinOutBias: Float32Array | null = null;
  let bannerPhase: Float32Array | null = null;
  let bannerAmpScale: Float32Array | null = null;

  if (bannerVertCount > 0) {
    bannerRestPos = new Float32Array(bannerAcc.positions);
    bannerRestNorm = new Float32Array(bannerAcc.normals);
    bannerPosArr = new Float32Array(bannerAcc.positions);
    bannerNormArr = new Float32Array(bannerAcc.normals);
    bannerDropWeight = new Float32Array(bannerAcc.dropWeight);
    bannerAcrossCoord = new Float32Array(bannerAcc.acrossCoord);
    bannerWaveAxis = new Float32Array(bannerAcc.waveAxis);
    bannerTangentDir = new Float32Array(bannerAcc.tangentDir);
    bannerCenterBias = new Float32Array(bannerAcc.centerBias);
    bannerMinOutBias = new Float32Array(bannerAcc.minOutBias);
    bannerPhase = new Float32Array(bannerAcc.phase);
    bannerAmpScale = new Float32Array(bannerAcc.ampScale);

    const bannerGeo = new THREE.BufferGeometry();
    bannerPosAttr = new THREE.BufferAttribute(bannerPosArr, 3);
    bannerPosAttr.setUsage(THREE.DynamicDrawUsage);
    bannerNormAttr = new THREE.BufferAttribute(bannerNormArr, 3);
    bannerNormAttr.setUsage(THREE.DynamicDrawUsage);

    bannerGeo.setAttribute('position', bannerPosAttr);
    bannerGeo.setAttribute('normal', bannerNormAttr);
    bannerGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bannerAcc.uvs, 2));
    bannerGeo.setAttribute('color', new THREE.Float32BufferAttribute(bannerAcc.colors, 3));
    bannerGeo.setIndex(bannerAcc.indices);
    bannerGeo.computeBoundingSphere();
    if (bannerGeo.boundingSphere) {
      bannerGeo.boundingSphere.radius += 1.2;
    }

    const bannerMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });

    const bannerMesh = new THREE.Mesh(bannerGeo, bannerMat);
    bannerMesh.castShadow = true;
    bannerMesh.receiveShadow = true;
    arenaRoot.add(bannerMesh);

    ownedGeometries.push(bannerGeo);
    ownedMaterials.push(bannerMat);
  }

  // 3c. Animated siege brazier flames & rising ember sparks (2 InstancedMesh draw calls)
  const flameStates: FlameInstanceState[] = [];
  const sparkStates: SparkInstanceState[] = [];
  let flameInst: THREE.InstancedMesh | null = null;
  let sparkInst: THREE.InstancedMesh | null = null;

  if (brazierAnchors.length > 0) {
    const flameGeo = new THREE.ConeGeometry(0.15, 0.56, 5);
    flameGeo.translate(0, 0.24, 0);
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const sparkGeo = new THREE.OctahedronGeometry(0.036, 0);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffb84d,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    for (let i = 0; i < brazierAnchors.length; i++) {
      const a = brazierAnchors[i];
      const s = a.scale;
      flameStates.push(
        {
          x: a.x,
          y: a.y,
          z: a.z,
          scaleXZ: 1.05 * s,
          scaleY: 1.18 * s,
          phase: a.phase,
          speed: 7.4,
          yaw: i * 1.1,
          leanWind: a.isEastern ? 0.22 : 0.16,
        },
        {
          x: a.x - 0.08 * s,
          y: a.y - 0.02,
          z: a.z + 0.07 * s,
          scaleXZ: 0.78 * s,
          scaleY: 0.9 * s,
          phase: a.phase + 1.9,
          speed: 9.1,
          yaw: i * 1.1 + 2.0,
          leanWind: a.isEastern ? 0.26 : 0.18,
        },
        {
          x: a.x + 0.08 * s,
          y: a.y - 0.02,
          z: a.z - 0.07 * s,
          scaleXZ: 0.72 * s,
          scaleY: 0.82 * s,
          phase: a.phase + 3.7,
          speed: 10.6,
          yaw: i * 1.1 + 4.1,
          leanWind: a.isEastern ? 0.24 : 0.17,
        },
      );

      for (let k = 0; k < 3; k++) {
        sparkStates.push({
          x: a.x,
          y: a.y + 0.08,
          z: a.z,
          speed: 0.42 + ((i + k * 3) % 5) * 0.08,
          phase: (i * 0.37 + k * 0.33) % 1,
          orbitRadius: (0.1 + k * 0.05) * s,
          maxRise: a.isEastern ? 1.85 : 1.45,
          size: (0.85 + k * 0.2) * s,
        });
      }
    }

    flameInst = new THREE.InstancedMesh(flameGeo, flameMat, flameStates.length);
    flameInst.matrixAutoUpdate = false;
    flameInst.castShadow = false;
    flameInst.receiveShadow = false;
    for (let i = 0; i < flameStates.length; i++) {
      const mod = i % 3;
      const col = mod === 0 ? _flameColorTip : mod === 1 ? _flameColorMid : _flameColorBase;
      flameInst.setColorAt(i, col);
    }
    if (flameInst.instanceColor) flameInst.instanceColor.needsUpdate = true;

    sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, sparkStates.length);
    sparkInst.matrixAutoUpdate = false;
    sparkInst.castShadow = false;
    sparkInst.receiveShadow = false;

    arenaRoot.add(flameInst);
    arenaRoot.add(sparkInst);

    ownedGeometries.push(flameGeo, sparkGeo);
    ownedMaterials.push(flameMat, sparkMat);
    ownedInstancedMeshes.push(flameInst, sparkInst);
  }

  // 4. Sparse instanced gnarled conifers clear of lanes and pads (2 draw calls)
  addSparseValleyConifers(arenaRoot, levelCfg, pbr, sampleHeight);

  let fallbackElapsed = 0;
  let envDisposed = false;

  const updateLevelEnv = (dt: number, elapsed: number): void => {
    if (envDisposed) return;
    const t = Number.isFinite(elapsed) ? elapsed : (fallbackElapsed += dt);

    // 1. Pulse brazier coal beds
    const coalPulse =
      0.5 + 0.34 * Math.sin(t * 5.2) + 0.16 * Math.sin(t * 11.7 + 0.8);
    emberMat.emissiveIntensity = 1.25 + coalPulse * 0.55;
    emberMat.emissive.copy(_emberBaseColor).lerp(_emberHotColor, clamp01(coalPulse));

    // 2. Flicker bastion & breach-gate firelight PointLights
    for (let i = 0; i < brazierLights.length; i++) {
      const entry = brazierLights[i];
      const ph = entry.phase;
      const f1 = Math.sin(t * 7.3 + ph) * 0.13;
      const f2 = Math.sin(t * 13.7 + ph * 1.9) * 0.07;
      const f3 = Math.cos(t * 22.1 + ph * 0.7) * 0.04;
      const flicker = f1 + f2 + f3;
      const heat = clamp01(0.5 + flicker * 2.1);

      entry.light.intensity = entry.baseIntensity * (1.0 + flicker);
      entry.light.color.copy(entry.baseColor).lerp(entry.hotColor, heat);
      entry.light.position.set(
        entry.baseX + Math.sin(t * 9.4 + ph) * 0.04,
        entry.baseY + Math.cos(t * 12.2 + ph * 1.4) * 0.035,
        entry.baseZ + Math.cos(t * 8.6 + ph * 0.8) * 0.04,
      );
    }

    // 3. Animate stylized siege brazier flame tongues
    if (flameInst) {
      for (let i = 0; i < flameStates.length; i++) {
        const fs = flameStates[i];
        const ph = fs.phase;
        const f1 = Math.sin(t * fs.speed + ph);
        const f2 = Math.sin(t * (fs.speed * 1.71) + ph * 2.1);
        const f3 = Math.cos(t * (fs.speed * 2.63) + ph * 0.6);

        const sy = fs.scaleY * (0.86 + 0.28 * f1 + 0.12 * f2);
        const sxz = fs.scaleXZ * (0.95 - 0.1 * f1 + 0.07 * f3);
        const leanPitch = fs.leanWind * WIND_DIR_Z + f2 * 0.14;
        const leanRoll = -fs.leanWind * WIND_DIR_X + f3 * 0.14;

        _pos.set(fs.x + f3 * 0.018, fs.y, fs.z + f2 * 0.018);
        _euler.set(leanPitch, fs.yaw + t * 0.65, leanRoll, 'XYZ');
        _quat.setFromEuler(_euler);
        _scale.set(sxz, sy, sxz);
        _mat.compose(_pos, _quat, _scale);
        flameInst.setMatrixAt(i, _mat);
      }
      flameInst.instanceMatrix.needsUpdate = true;
    }

    // 4. Animate rising wind-blown ember sparks
    if (sparkInst) {
      for (let i = 0; i < sparkStates.length; i++) {
        const sp = sparkStates[i];
        const raw = t * sp.speed + sp.phase;
        const life = raw - Math.floor(raw);
        const swirl = life * 6.8 + sp.phase * 12.56;
        const fade = life < 0.18 ? life / 0.18 : 1.0 - (life - 0.18) / 0.82;
        const drift = life * life * 0.65;

        _pos.set(
          sp.x + Math.cos(swirl) * sp.orbitRadius + WIND_DIR_X * drift,
          sp.y + life * sp.maxRise,
          sp.z + Math.sin(swirl) * sp.orbitRadius + WIND_DIR_Z * drift,
        );
        _euler.set(swirl * 0.7, swirl, swirl * 0.4, 'XYZ');
        _quat.setFromEuler(_euler);
        _scale.setScalar(sp.size * (fade > 0 ? fade : 0));
        _mat.compose(_pos, _quat, _scale);
        sparkInst.setMatrixAt(i, _mat);
      }
      sparkInst.instanceMatrix.needsUpdate = true;
    }

    // 5. Animate wind-whipped war banners (zero per-frame heap allocations)
    if (
      bannerPosAttr &&
      bannerNormAttr &&
      bannerPosArr &&
      bannerNormArr &&
      bannerRestPos &&
      bannerRestNorm &&
      bannerDropWeight &&
      bannerAcrossCoord &&
      bannerWaveAxis &&
      bannerTangentDir &&
      bannerCenterBias &&
      bannerMinOutBias &&
      bannerPhase &&
      bannerAmpScale
    ) {
      for (let v = 0; v < bannerVertCount; v++) {
        const tDrop = bannerDropWeight[v];
        if (tDrop <= 0.0001) continue;

        const ac = bannerAcrossCoord[v];
        const ph = bannerPhase[v];
        const amp = bannerAmpScale[v];

        const gust =
          0.74 +
          0.24 * Math.sin(t * 0.95 + ph * 0.7) +
          0.12 * Math.sin(t * 2.15 + ph * 1.3);
        const w1 = Math.sin(tDrop * 5.4 - t * 6.8 + ph);
        const w2 = Math.sin(tDrop * 10.2 - t * 11.4 + ac * 1.7 + ph * 1.9) * 0.34;
        const w3 = Math.cos(tDrop * 3.1 - t * 4.2 + ac * 0.9 + ph * 0.5) * 0.16;

        const pinEnv = tDrop * (0.4 + 0.6 * tDrop);
        const cBias = bannerCenterBias[v];
        const rawDisp = cBias + (1.0 - cBias) * w1 + w2 + w3;
        const minBias = bannerMinOutBias[v];
        const clampedDisp = rawDisp < minBias ? minBias : rawDisp;
        const disp = pinEnv * amp * gust * clampedDisp;

        const liftY =
          Math.abs(disp) * 0.15 +
          pinEnv * Math.sin(t * 4.8 + ph + ac * 1.2) * 0.032;

        const v3 = v * 3;
        bannerPosArr[v3] = bannerRestPos[v3] + bannerWaveAxis[v3] * disp;
        bannerPosArr[v3 + 1] = bannerRestPos[v3 + 1] + bannerWaveAxis[v3 + 1] * disp + liftY;
        bannerPosArr[v3 + 2] = bannerRestPos[v3 + 2] + bannerWaveAxis[v3 + 2] * disp;

        const slope =
          pinEnv *
          amp *
          gust *
          (5.4 * (1.0 - cBias) * Math.cos(tDrop * 5.4 - t * 6.8 + ph) +
            10.2 * 0.34 * Math.cos(tDrop * 10.2 - t * 11.4 + ac * 1.7 + ph * 1.9));

        const nx = bannerRestNorm[v3] - bannerTangentDir[v3] * slope * 0.32;
        const ny = bannerRestNorm[v3 + 1] - bannerTangentDir[v3 + 1] * slope * 0.32;
        const nz = bannerRestNorm[v3 + 2] - bannerTangentDir[v3 + 2] * slope * 0.32;
        const invLen = 1 / (Math.hypot(nx, ny, nz) || 1);
        bannerNormArr[v3] = nx * invLen;
        bannerNormArr[v3 + 1] = ny * invLen;
        bannerNormArr[v3 + 2] = nz * invLen;
      }

      bannerPosAttr.needsUpdate = true;
      bannerNormAttr.needsUpdate = true;
    }
  };

  // Pose animated instances & banners immediately for frame 0
  updateLevelEnv(0, 0);
  if (flameInst) {
    flameInst.computeBoundingSphere();
    if (flameInst.boundingSphere) flameInst.boundingSphere.radius += 1.5;
  }
  if (sparkInst) {
    sparkInst.computeBoundingSphere();
    if (sparkInst.boundingSphere) sparkInst.boundingSphere.radius += 2.2;
  }

  arenaRoot.userData.updateLevelEnv = updateLevelEnv;
  arenaRoot.userData.disposeLevelEnv = () => {
    if (envDisposed) return;
    envDisposed = true;
    for (let i = 0; i < ownedInstancedMeshes.length; i++) {
      ownedInstancedMeshes[i].dispose();
    }
    for (let i = 0; i < ownedGeometries.length; i++) {
      ownedGeometries[i].dispose();
    }
    for (let i = 0; i < ownedMaterials.length; i++) {
      ownedMaterials[i].dispose();
    }
  };
}
