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
  banner: THREE.BufferGeometry[];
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

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3(1, 1, 1);
const _mat = new THREE.Matrix4();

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

  // Quintic Hermite interpolation for C2 continuity across grid boundaries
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
 * Continuous 140x140 valley & choke canyon height function for Level 3 (Split-to-Merge Choke).
 * Keeps `y = 0` along ChokeNorthEntry, ChokeSouthEntry, the merged central choke corridor,
 * and around all build pads, rising smoothly into rugged rocky valley flanks and choke
 * canyon ridges outside the lanes.
 */
export function sampleLevel3TerrainHeight(x: number, z: number, levelCfg: LevelConfig): number {
  const dNorth = minDistToLanePolylineXZ(x, z, levelCfg.lanes[LaneId.ChokeNorthEntry]);
  const dSouth = minDistToLanePolylineXZ(x, z, levelCfg.lanes[LaneId.ChokeSouthEntry]);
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

  const roadMask = smoothstep(2.15, 5.4, dRoad);
  const padMask = smoothstep(2.05, 4.4, dPad);
  const corridorMask = roadMask * padMask;
  if (corridorMask <= 0) {
    return 0;
  }

  // Subtle central western rocky spur dividing North & South entry valleys before the merge
  const wedgeX = smoothstep(-2.0, -10.5, x) * (1 - smoothstep(-18.5, -26.0, x));
  const wedgeZ = 1 - smoothstep(1.2, 4.4, Math.abs(z));
  const wedgeNoise = 0.65 + 0.55 * ridgedFbm3(x * 0.11 + 2.7, z * 0.11 - 4.1);
  const centralSpurY = wedgeX * wedgeZ * 2.05 * wedgeNoise;

  // Narrower canyon walls flanking the merged East choke corridor (x in [2, 20], |z| > 4.6)
  const chokeWallX = smoothstep(0.5, 4.5, x) * (1 - smoothstep(19.5, 26.0, x));
  const chokeWallZ = smoothstep(4.6, 8.6, Math.abs(z));
  const isSouthForeground = z > 13.0 && Math.abs(x) < 19.0;
  const southSightAtten = isSouthForeground ? 0.38 : 1.0;
  const chokeRidgeY = chokeWallX * chokeWallZ * 2.7 * southSightAtten;

  // Outer elliptical valley bowl rising smoothly into rugged canyon ridges
  const ellipticalR = Math.hypot(x / 21.6, z / 13.8);
  const warp = (fbm4(x * 0.036 + 6.2, z * 0.036 - 4.8) - 0.5) * 0.14;
  const warpedR = ellipticalR + warp;

  let outerBowlY = 0;
  if (warpedR > 0.96) {
    const bowlMask = smoothstep(0.96, 1.52, warpedR);
    const excess = warpedR - 0.96;
    const baseRise = bowlMask * (1.85 + 5.1 * Math.pow(excess, 1.18));

    const hills = fbm4(x * 0.044 - 3.1, z * 0.044 + 7.4);
    const ridges = ridgedFbm3(x * 0.078 + 9.2, z * 0.078 - 5.6);
    const flankWeight = smoothstep(1.2, 2.45, warpedR);
    const terrainMod = 0.56 + 0.52 * hills + 0.48 * ridges * flankWeight;

    outerBowlY = baseRise * terrainMod * southSightAtten;
  }

  return Math.max(centralSpurY, chokeRidgeY, outerBowlY) * corridorMask;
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
  samples = 180,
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

/**
 * Builds a recessed 5-column road ribbon. When `mergeClampSide` is `-1` (North approach)
 * or `1` (South approach), vertices near the Y-merge (`x > 0.2`) are cleanly clamped to
 * `z <= 0` or `z >= 0` and `x <= mergeX` so the two converging roadbeds meet edge-to-edge
 * at the merge junction with zero overlapping triangles and zero z-fighting.
 */
function buildLevel3RoadRibbon(
  curve: THREE.CatmullRomCurve3,
  width: number,
  segments: number,
  tStart: number,
  tEnd: number,
  levelCfg: LevelConfig,
  mergeClampSide: -1 | 0 | 1,
  mergeX = 2.5,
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

    if (mergeClampSide !== 0 && i === segments) {
      cx = mergeX;
      cz = 0;
      tx = 1;
      tz = 0;
    } else if (mergeClampSide === 0 && i === 0) {
      cx = mergeX;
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

      if (mergeClampSide !== 0 && vx > 0.2) {
        if (vx > mergeX) {
          vx = mergeX;
        }
        if (mergeClampSide === -1 && vz > 0) {
          vz = 0;
          yOff = 0.025;
          vCoord = clamp01(0.5 + (vz - cz) / width);
        } else if (mergeClampSide === 1 && vz < 0) {
          vz = 0;
          yOff = 0.025;
          vCoord = clamp01(0.5 + (vz - cz) / width);
        }
      } else if (mergeClampSide === 0 && vx < mergeX) {
        vx = mergeX;
      }

      const terrainY = sampleLevel3TerrainHeight(vx, vz, levelCfg);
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
    const isTightBend = curvature > 0.25;

    const placeKerb = (side: -1 | 1) => {
      const curbOffset = halfWidth + 0.16 + (rand() - 0.5) * 0.03;
      const kx = b.x + b.rx * curbOffset * side;
      const kz = b.z + b.rz * curbOffset * side;

      // Skip kerbstones inside gate footprints
      if (kx < -21.0 || kx > 17.8) return;

      const stoneLen = isTightBend ? 0.4 + rand() * 0.14 : 0.62 + rand() * 0.32;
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

      // 6-point clearance check so kerbstones never cross this or any merging roadbed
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

      const terrainY = sampleLevel3TerrainHeight(kx, kz, levelCfg);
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

    const stepAdvance = isTightBend ? 0.54 + rand() * 0.18 : 0.78 + rand() * 0.34;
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

function addChokeRetainingWalls(
  buckets: GeometryBuckets,
  levelCfg: LevelConfig,
): void {
  // 1. Carved ashlar canyon retaining walls behind the North & South pad flanks along the central choke
  //    North wall is taller (2.5m), South wall is lower (1.45m) to preserve foreground camera sightline
  const walls: Array<{ side: -1 | 1; wallH: number; zPos: number }> = [
    { side: -1, wallH: 2.35, zPos: -4.45 },
    { side: 1, wallH: 1.4, zPos: 4.45 },
  ];

  for (const { side, wallH, zPos } of walls) {
    const baseY = Math.min(0, sampleLevel3TerrainHeight(9.5, zPos, levelCfg));
    const spanLen = 15.2; // x from 2.2 to 17.4
    const centerX = 9.8;

    // Lower battered ashlar footing
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(spanLen, 0.9, 1.15),
      centerX,
      baseY + 0.25,
      zPos,
    );
    // Main dressed ashlar retaining wall
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(spanLen - 0.2, wallH, 0.82),
      centerX,
      baseY + wallH * 0.5 + 0.35,
      zPos,
    );
    // Top coping ledge facing the corridor
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(spanLen, 0.22, 0.96),
      centerX,
      baseY + wallH + 0.42,
      zPos,
    );

    // Carved vertical pilaster buttresses & parapet merlons along the retaining wall
    const buttressXs = [2.7, 6.4, 10.1, 13.8, 17.1];
    for (const bx of buttressXs) {
      pushGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(0.74, wallH + 0.72, 1.24),
        bx,
        baseY + (wallH + 0.72) * 0.5 - 0.08,
        zPos - side * 0.1,
      );
      pushGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(0.86, 0.24, 1.36),
        bx,
        baseY + wallH + 0.72,
        zPos - side * 0.1,
      );
    }

    // Crenellated merlons on North wall only (keeps South foreground unobstructed)
    if (side === -1) {
      for (let mx = 3.6; mx <= 16.4; mx += 1.4) {
        pushGeo(
          buckets.ashlar,
          new THREE.BoxGeometry(0.58, 0.48, 0.34),
          mx,
          baseY + wallH + 0.76,
          zPos + 0.28,
        );
      }
    }
  }

  // 2. Low carved ashlar choke-curb parapet segments tucked between the central corridor pads
  //    Strictly centered in the X-gaps (2.7, 6.4, 10.1, 13.8) at |z| = 1.72, clear of both road & pads
  const gapXs = [6.4, 10.1, 13.8];
  for (const gx of gapXs) {
    for (const side of [-1, 1]) {
      const gz = side * 1.72;
      pushGeo(buckets.ashlar, new THREE.BoxGeometry(1.18, 0.34, 0.36), gx, 0.16, gz);
      pushGeo(buckets.ashlar, new THREE.BoxGeometry(0.36, 0.5, 0.44), gx - 0.48, 0.24, gz);
      pushGeo(buckets.ashlar, new THREE.BoxGeometry(0.36, 0.5, 0.44), gx + 0.48, 0.24, gz);
    }
  }
}

function addGondorianEastGatehouse(
  buckets: GeometryBuckets,
  sampleHeight: (x: number, z: number) => number,
  brazierLights: THREE.PointLight[],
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

    // Muted weathered slate/navy Gondorian banner on West face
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
    pushGeo(
      buckets.banner,
      new THREE.BoxGeometry(0.06, 2.15, 0.78),
      bannerX,
      towerGround + 4.12,
      tz,
    );
    pushGeo(
      buckets.banner,
      new THREE.BoxGeometry(0.06, 0.36, 0.26),
      bannerX,
      towerGround + 2.9,
      tz - 0.24,
    );
    pushGeo(
      buckets.banner,
      new THREE.BoxGeometry(0.06, 0.36, 0.26),
      bannerX,
      towerGround + 2.9,
      tz + 0.24,
    );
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
    brazierLights.push(light);
  }
}

function addOrcBreachGate(
  buckets: GeometryBuckets,
  sampleHeight: (x: number, z: number) => number,
  gx: number,
  gz: number,
  rotY: number,
  brazierLights: THREE.PointLight[],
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
      new THREE.BoxGeometry(1.7, 1.3 - foot, 1.7),
      side * 2.0,
      (1.3 + foot) * 0.5,
      0,
    );
    localPush(
      buckets.granite,
      new THREE.BoxGeometry(1.24, 3.5, 1.28),
      side * 1.88,
      2.7,
      0,
      0,
      side * 0.12,
      side * 0.08,
    );
    localPush(
      buckets.granite,
      new THREE.ConeGeometry(0.8, 1.15, 5),
      side * 1.82,
      4.85,
      0,
      0,
      side * 0.4,
      0,
    );
    localPush(
      buckets.granite,
      new THREE.BoxGeometry(1.55, 2.0 - foot, 1.1),
      side * 3.22,
      (2.0 + foot) * 0.5,
      -0.18,
      0,
      side * -0.18,
      0,
    );

    localPush(
      buckets.charredTimber,
      new THREE.BoxGeometry(0.4, 3.75 - foot, 0.44),
      side * 1.35,
      (3.75 + foot) * 0.5,
      0.16,
    );
    localPush(
      buckets.charredTimber,
      new THREE.BoxGeometry(0.3, 2.1, 0.32),
      side * 2.48,
      1.55,
      0.42,
      0.22,
      0,
      side * 0.48,
    );

    for (const bandY of [1.8, 3.08]) {
      localPush(
        buckets.orcIron,
        new THREE.BoxGeometry(1.34, 0.24, 1.38),
        side * 1.88,
        bandY,
        0,
        0,
        side * 0.12,
        side * 0.08,
      );
    }

    localPush(
      buckets.orcIron,
      new THREE.ConeGeometry(0.17, 1.3, 4),
      side * 1.82,
      5.45,
      0.08,
      0.15,
      0,
      side * -0.12,
    );
    localPush(
      buckets.orcIron,
      new THREE.ConeGeometry(0.14, 1.0, 4),
      side * 2.3,
      4.55,
      0.42,
      0.46,
      0,
      side * -0.32,
    );
    localPush(
      buckets.orcIron,
      new THREE.ConeGeometry(0.14, 1.05, 4),
      side * 3.3,
      2.45,
      0.2,
      0.34,
      0,
      side * -0.25,
    );

    // Warm ember brazier flanking each breach gate (NO neon strips)
    localPush(
      buckets.granite,
      new THREE.CylinderGeometry(0.28, 0.42, 0.7 - foot, 6),
      side * 1.68,
      (0.7 + foot) * 0.5,
      0.92,
    );
    localPush(
      buckets.orcIron,
      new THREE.CylinderGeometry(0.38, 0.2, 0.34, 6),
      side * 1.68,
      0.84,
      0.92,
    );
    localPush(
      buckets.emberGlow,
      new THREE.DodecahedronGeometry(0.24, 0),
      side * 1.68,
      1.0,
      0.92,
    );
  }

  localPush(buckets.charredTimber, new THREE.BoxGeometry(5.0, 0.6, 0.7), 0, 3.74, 0.05);
  localPush(buckets.charredTimber, new THREE.BoxGeometry(4.2, 0.42, 0.5), 0, 4.28, -0.1, 0, 0, 0.03);

  for (const sx of [-1.2, 0, 1.2]) {
    localPush(buckets.orcIron, new THREE.BoxGeometry(0.26, 0.72, 0.8), sx, 3.74, 0.05);
  }
  for (let i = -2; i <= 2; i++) {
    localPush(
      buckets.orcIron,
      new THREE.ConeGeometry(0.11, 0.62, 4),
      i * 0.54,
      3.18,
      0.16,
      Math.PI,
      0,
      0,
    );
    localPush(
      buckets.orcIron,
      new THREE.ConeGeometry(0.14, 0.92, 4),
      i * 0.7,
      4.84,
      0.05,
      0.18,
      0,
      i * 0.08,
    );
  }

  const light = new THREE.PointLight(0xff7d33, 2.0, 10, 2);
  light.position.set(gx + 1.0, baseY + 1.85, gz);
  light.castShadow = false;
  arenaRoot.add(light);
  brazierLights.push(light);
}

function isClearOfLevel3PlayArea(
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
  if (minDistToLanePolylineXZ(x, z, levelCfg.lanes[LaneId.ChokeNorthEntry]) < minLaneDist) {
    return false;
  }
  if (minDistToLanePolylineXZ(x, z, levelCfg.lanes[LaneId.ChokeSouthEntry]) < minLaneDist) {
    return false;
  }
  return true;
}

function addBulwarkRuinsWatchPillarsAndCrags(
  buckets: GeometryBuckets,
  levelCfg: LevelConfig,
  sampleHeight: (x: number, z: number) => number,
): void {
  const rand = seededRand(3079);

  // 1. Fortified Merge-Choke Watch-Pillars flanking the merge throat (x = 2.6, z = ±4.55)
  for (const side of [-1, 1]) {
    const px = 2.6;
    const pz = side * 4.55;
    if (!isClearOfLevel3PlayArea(px, pz, levelCfg, 2.6, 3.0)) continue;
    const py = sampleHeight(px, pz);
    const pillarH = side === -1 ? 3.8 : 2.3;

    pushGeo(buckets.ashlar, new THREE.BoxGeometry(1.55, 1.1, 1.55), px, py + 0.35, pz);
    pushGeo(buckets.ashlar, new THREE.BoxGeometry(1.18, pillarH, 1.18), px, py + pillarH * 0.5 + 0.5, pz);
    pushGeo(buckets.ashlar, new THREE.BoxGeometry(1.42, 0.28, 1.42), px, py + pillarH + 0.55, pz);
    if (side === -1) {
      for (const cx of [-0.45, 0.45]) {
        for (const cz of [-0.45, 0.45]) {
          pushGeo(buckets.ashlar, new THREE.BoxGeometry(0.32, 0.45, 0.32), px + cx, py + pillarH + 0.88, pz + cz);
        }
      }
    }
    pushGeo(buckets.orcIron, new THREE.CylinderGeometry(0.32, 0.18, 0.28, 6), px, py + pillarH + 0.82, pz);
    pushGeo(buckets.emberGlow, new THREE.DodecahedronGeometry(0.2, 0), px, py + pillarH + 0.94, pz);
  }

  // 2. Central western divide bulwark ruins & broken watch-outposts (kept <= 2.9m tall below ChokeAerial)
  const ruinSites: Array<[number, number, number, number]> = [
    [-11.8, 0.0, 0.18, 0.85],
    [-6.2, 0.0, -0.25, 0.78],
    [-14.5, -16.0, 0.35, 0.95],
    [7.2, -14.8, -0.2, 0.92],
    [18.2, -13.5, 0.45, 0.9],
  ];

  for (const [rx, rz, rotY, sc] of ruinSites) {
    if (!isClearOfLevel3PlayArea(rx, rz, levelCfg, 3.2, 3.2)) continue;
    const baseY = sampleHeight(rx, rz);

    pushLocalGeo(
      buckets.granite,
      new THREE.CylinderGeometry(1.5 * sc, 1.95 * sc, 1.6, 8),
      rx,
      baseY - 0.45,
      rz,
      rotY,
      0,
      0,
      0,
    );

    const walls: Array<[number, number, number, number]> = [
      [-0.88, -0.42, 2.35, 0.28],
      [0.88, -0.38, 1.85, -0.22],
      [0.0, -0.95, 2.7, 0.0],
      [-0.6, 0.78, 1.2, 0.65],
    ];
    for (const [lx, lz, h, yaw] of walls) {
      pushLocalGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(0.62 * sc, h * sc, 1.08 * sc),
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
      new THREE.BoxGeometry(0.95 * sc, 0.45 * sc, 0.68 * sc),
      rx,
      baseY + 0.12,
      rz,
      rotY,
      1.35 * sc,
      0,
      0.85 * sc,
      0.14,
      0.5,
      -0.1,
    );
    pushLocalGeo(
      buckets.charredTimber,
      new THREE.BoxGeometry(0.22 * sc, 1.85 * sc, 0.22 * sc),
      rx,
      baseY + 1.45 * sc,
      rz,
      rotY,
      -0.25 * sc,
      0,
      -0.65 * sc,
      0.3,
      0.2,
      0.52,
    );
  }

  // 3. Sculpted Jagged Granite Crags framing the valley flanks & western divide
  const cragCoords: Array<[number, number, number, number]> = [
    [-16.8, 0.0, 1.45, 0.65],
    [-9.0, 0.0, 1.25, 0.55],
    [-25.5, -15.5, 1.9, 1.15],
    [-18.5, -16.8, 1.8, 1.05],
    [-8.5, -16.5, 1.9, 1.1],
    [1.5, -15.5, 1.85, 1.08],
    [11.8, -14.8, 1.75, 1.05],
    [22.5, -14.5, 1.9, 1.15],
    [-25.5, 15.5, 1.85, 1.05],
    [-18.5, 16.5, 1.65, 0.85],
    [22.5, 14.5, 1.85, 1.0],
    [-25.0, -3.5, 1.7, 0.95],
    [-25.0, 3.5, 1.7, 0.95],
  ];

  for (let i = 0; i < cragCoords.length; i++) {
    const [mx, mz, sx, sy] = cragCoords[i];
    if (!isClearOfLevel3PlayArea(mx, mz, levelCfg, 3.2, 3.2)) continue;
    // Keep southern foreground sightline free of tall monoliths
    if (mz > 13.0 && Math.abs(mx) < 17.5) continue;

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
  const rand = seededRand(1307);
  const candidateSites: Array<[number, number]> = [
    [-27.5, -18.5],
    [-21.2, -18.8],
    [-13.5, -18.2],
    [-5.8, -17.8],
    [2.5, -17.5],
    [10.8, -17.2],
    [18.8, -16.8],
    [26.5, -15.5],
    [-28.2, -5.5],
    [-28.2, 5.2],
    [-26.5, 17.8],
    [-20.8, 18.8],
    [20.8, 17.2],
    [26.5, 15.8],
    [27.2, -6.5],
    [27.2, 6.5],
    [-19.5, 0.4],
  ];

  const placements: Array<{ x: number; z: number; scale: number; yaw: number; colorHex: number }> = [];
  const coniferPalette = [0x223a28, 0x29442e, 0x1c3222, 0x2e4a32];

  for (const [cx, cz] of candidateSites) {
    const tx = cx + (rand() - 0.5) * 1.4;
    const tz = cz + (rand() - 0.5) * 1.4;
    // Keep southern camera sightline clear of tall trees
    if (tz > 12.2 && Math.abs(tx) < 18.5) continue;
    if (!isClearOfLevel3PlayArea(tx, tz, levelCfg, 3.6, 3.8)) continue;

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
 * Builds the complete Level 3 (Split-to-Merge Choke) Tolkien-inspired environment:
 * - Continuous 96x96 valley & choke canyon terrain (pbr.valleyGrass)
 * - Converging recessed war-roads stopping cleanly at the merge junction without z-fighting (pbr.warRoad)
 * - Cleared granite kerbstones + carved ashlar retaining walls along the central merge choke
 * - Austere Gondorian East Gatehouse, 2 jagged Orc breach gates, merge-choke bulwark ruins,
 *   watch-pillars, granite crags, tapered pad plinths (<= 1.08 radius), and sparse instanced conifers
 * - Merged per PBR material (~11 draw calls total)
 */
export function buildLevel3SplitMergeChoke(
  arenaRoot: THREE.Group,
  levelCfg: LevelConfig,
  pbr: PbrMaterialSet,
): void {
  const sampleHeight = (x: number, z: number) => sampleLevel3TerrainHeight(x, z, levelCfg);

  // 1. Continuous 96x96 valley & choke canyon terrain (1 draw call)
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

  // 2. Converging recessed roadbeds (1 draw call) & cleared granite kerbstones
  const northPts = levelCfg.lanes[LaneId.ChokeNorthEntry];
  const southPts = levelCfg.lanes[LaneId.ChokeSouthEntry];
  const approachWidth = 2.45;
  const corridorWidth = 2.45;

  const roadGeos: THREE.BufferGeometry[] = [];
  const curbGeos: THREE.BufferGeometry[] = [];

  let northSamples: RoadSample[] = [];
  let southSamples: RoadSample[] = [];
  let corridorSamples: RoadSample[] = [];
  let mergeArcLen = 0;

  if (northPts && northPts.length >= 6) {
    const northCurve = buildExtendedCurve(northPts, 1.3, 0);
    const tMerge = findCurveParameterNearPoint(northCurve, 2.5, 0.0);
    const ribbon = buildLevel3RoadRibbon(
      northCurve,
      approachWidth,
      58,
      0,
      tMerge,
      levelCfg,
      -1,
      2.5,
      0,
    );
    roadGeos.push(ribbon.geometry);
    northSamples = ribbon.samples;
    mergeArcLen = ribbon.endArcLen;
  }

  if (southPts && southPts.length >= 6) {
    const southCurve = buildExtendedCurve(southPts, 1.3, 0);
    const tMerge = findCurveParameterNearPoint(southCurve, 2.5, 0.0);
    const ribbon = buildLevel3RoadRibbon(
      southCurve,
      approachWidth,
      58,
      0,
      tMerge,
      levelCfg,
      1,
      2.5,
      0,
    );
    roadGeos.push(ribbon.geometry);
    southSamples = ribbon.samples;
    if (mergeArcLen === 0) mergeArcLen = ribbon.endArcLen;
  }

  const corridorRaw = (northPts && northPts.length >= 6 ? northPts.slice(5) : southPts?.slice(5)) ?? [];
  if (corridorRaw.length >= 2) {
    const corridorCurve = buildExtendedCurve(corridorRaw, 0, 2.0);
    const ribbon = buildLevel3RoadRibbon(
      corridorCurve,
      corridorWidth,
      40,
      0,
      1.0,
      levelCfg,
      0,
      2.5,
      mergeArcLen,
    );
    roadGeos.push(ribbon.geometry);
    corridorSamples = ribbon.samples;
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

  const rand = seededRand(917);
  if (northSamples.length > 1) {
    appendRoadEdgingBlocks(
      curbGeos,
      northSamples,
      approachWidth * 0.5,
      [
        { samples: southSamples, halfWidth: approachWidth * 0.5 },
        { samples: corridorSamples, halfWidth: corridorWidth * 0.5 },
      ],
      levelCfg,
      rand,
    );
  }
  if (southSamples.length > 1) {
    appendRoadEdgingBlocks(
      curbGeos,
      southSamples,
      approachWidth * 0.5,
      [
        { samples: northSamples, halfWidth: approachWidth * 0.5 },
        { samples: corridorSamples, halfWidth: corridorWidth * 0.5 },
      ],
      levelCfg,
      rand,
    );
  }
  if (corridorSamples.length > 1) {
    appendRoadEdgingBlocks(
      curbGeos,
      corridorSamples,
      corridorWidth * 0.5,
      [
        { samples: northSamples, halfWidth: approachWidth * 0.5 },
        { samples: southSamples, halfWidth: approachWidth * 0.5 },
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
    banner: [],
    emberGlow: [],
  };
  const brazierLights: THREE.PointLight[] = [];

  // Compact tapered stone plinths (<= 1.08 outer radius) under all Level 3 pads
  for (let i = 0; i < levelCfg.pads.length; i++) {
    const pad = levelCfg.pads[i];
    const baseY = sampleHeight(pad.position.x, pad.position.z);
    appendPadPlinthGeometry(buckets.ashlar, pad, baseY);
  }

  addChokeRetainingWalls(buckets, levelCfg);
  addGondorianEastGatehouse(buckets, sampleHeight, brazierLights, arenaRoot);
  addOrcBreachGate(buckets, sampleHeight, -21.9, -10.5, Math.PI * 0.5, brazierLights, arenaRoot);
  addOrcBreachGate(buckets, sampleHeight, -21.9, 10.5, Math.PI * 0.5, brazierLights, arenaRoot);
  addBulwarkRuinsWatchPillarsAndCrags(buckets, levelCfg, sampleHeight);

  const bannerMat = new THREE.MeshStandardMaterial({
    color: 0x263547,
    roughness: 0.9,
    metalness: 0.04,
  });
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
  flushMergedBucket(arenaRoot, buckets.banner, bannerMat, true, true);
  flushMergedBucket(arenaRoot, buckets.emberGlow, emberMat, false, false);

  // 4. Sparse instanced gnarled conifers clear of lanes and pads (2 draw calls)
  addSparseValleyConifers(arenaRoot, levelCfg, pbr, sampleHeight);
}
