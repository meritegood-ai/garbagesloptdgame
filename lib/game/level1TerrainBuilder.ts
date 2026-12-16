import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PbrMaterialSet } from './pbrMaterialFactory';
import { BuildPadConfig, LaneId, LevelConfig, PadCategory, Vec3Data } from './types';

type PbrMaterialSetWithValley = PbrMaterialSet & {
  valleyGrass?: THREE.MeshStandardMaterial;
};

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

    // Extend outer entry/exit segments slightly so spawn/citadel gates rest on flat terrain
    if (i === 0) {
      const dx = ax - bx;
      const dz = az - bz;
      const len = Math.hypot(dx, dz) || 1;
      ax += (dx / len) * 2.0;
      az += (dz / len) * 2.0;
    }
    if (i === pts.length - 2) {
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz) || 1;
      bx += (dx / len) * 2.2;
      bz += (dz / len) * 2.2;
    }

    const dSq = distSqPointToSegmentXZ(px, pz, ax, az, bx, bz);
    if (dSq < minSq) minSq = dSq;
  }

  return Math.sqrt(minSq);
}

/**
 * Continuous 140x140 valley height function for Ironhorn Pass.
 * Keeps `y = 0` along the PrimaryGround and NorthFlank road corridors and around
 * build pads, rising smoothly without rectangular seams into rolling hills and
 * rugged valley flanks beyond |x| > 19 or |z| > 13.
 */
export function sampleLevel1TerrainHeight(x: number, z: number, levelCfg: LevelConfig): number {
  const dPrimary = minDistToLanePolylineXZ(x, z, levelCfg.lanes[LaneId.PrimaryGround]);
  const dNorth = minDistToLanePolylineXZ(x, z, levelCfg.lanes[LaneId.NorthFlank]);
  const dRoad = Math.min(dPrimary, dNorth);

  let dPadSq = Infinity;
  for (let i = 0; i < levelCfg.pads.length; i++) {
    const p = levelCfg.pads[i].position;
    const dx = x - p.x;
    const dz = z - p.z;
    const sq = dx * dx + dz * dz;
    if (sq < dPadSq) dPadSq = sq;
  }
  const dPad = Math.sqrt(dPadSq);

  // Smooth elliptical valley floor with gentle domain warp (no rectangular corner creases)
  const ellipticalR = Math.hypot(x / 19.2, z / 13.2);
  const warp = (fbm4(x * 0.038 + 4.7, z * 0.038 - 3.1) - 0.5) * 0.14;
  const warpedR = ellipticalR + warp;

  if (warpedR <= 0.95) {
    return 0;
  }

  const roadMask = smoothstep(2.2, 5.8, dRoad);
  const padMask = smoothstep(2.1, 4.8, dPad);
  const corridorMask = roadMask * padMask;
  if (corridorMask <= 0) {
    return 0;
  }

  const bowlMask = smoothstep(0.95, 1.55, warpedR);
  const excess = warpedR - 0.95;
  const baseRise = bowlMask * (1.8 + 4.8 * Math.pow(excess, 1.18));

  const hills = fbm4(x * 0.042 - 2.3, z * 0.042 + 5.9);
  const ridges = ridgedFbm3(x * 0.075 + 11.4, z * 0.075 - 7.2);
  const flankWeight = smoothstep(1.25, 2.5, warpedR);
  const terrainMod = 0.55 + 0.55 * hills + 0.45 * ridges * flankWeight;

  return baseRise * terrainMod * corridorMask;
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
  samples = 160,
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

interface RoadRibbonResult {
  geometry: THREE.BufferGeometry;
  samples: Array<{ x: number; z: number; rx: number; rz: number; tx: number; tz: number }>;
}

function buildRoadRibbonGeometry(
  curve: THREE.CatmullRomCurve3,
  width: number,
  segments: number,
  tMax: number,
  levelCfg: LevelConfig,
): RoadRibbonResult {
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
  const samples: Array<{ x: number; z: number; rx: number; rz: number; tx: number; tz: number }> = [];

  let arcLen = 0;
  let prevX = 0;
  let prevZ = 0;

  for (let i = 0; i <= segments; i++) {
    const t = (i / segments) * tMax;
    const pt = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);
    const tanLen = Math.hypot(tan.x, tan.z) || 1;
    const tx = tan.x / tanLen;
    const tz = tan.z / tanLen;
    // Right vector in XZ plane (tan x up)
    const rx = -tz;
    const rz = tx;

    if (i > 0) {
      arcLen += Math.hypot(pt.x - prevX, pt.z - prevZ);
    }
    prevX = pt.x;
    prevZ = pt.z;

    samples.push({ x: pt.x, z: pt.z, rx, rz, tx, tz });
    const u = arcLen / 22.0;

    for (let k = 0; k < cols; k++) {
      const vx = pt.x + rx * offsets[k];
      const vz = pt.z + rz * offsets[k];
      const terrainY = sampleLevel1TerrainHeight(vx, vz, levelCfg);
      const vy = terrainY + yOffsets[k];

      const vIdx = i * cols + k;
      positions[vIdx * 3] = vx;
      positions[vIdx * 3 + 1] = vy;
      positions[vIdx * 3 + 2] = vz;

      normals[vIdx * 3] = 0;
      normals[vIdx * 3 + 1] = 1;
      normals[vIdx * 3 + 2] = 0;

      uvs[vIdx * 2] = u;
      uvs[vIdx * 2 + 1] = vCoords[k];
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

  return { geometry: geo, samples };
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
  samples: Array<{ x: number; z: number; rx: number; rz: number; tx: number; tz: number }>,
  halfWidth: number,
  otherSamples: Array<{ x: number; z: number }>,
  otherHalfWidth: number,
  levelCfg: LevelConfig,
  rand: () => number,
): void {
  const mat4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3();

  // Walk along the sampled centerline placing irregular granite kerbstones along both edges
  let accum = 0;
  let nextLeft = 0.25;
  let nextRight = 0.55;

  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    accum += segLen;

    // Local bend curvature (radians per unit arc length)
    const curvature = Math.hypot(b.tx - a.tx, b.tz - a.tz) / Math.max(0.05, segLen);
    const isTightBend = curvature > 0.25;

    const placeKerb = (side: -1 | 1) => {
      const curbOffset = halfWidth + 0.16 + (rand() - 0.5) * 0.03;
      const kx = b.x + b.rx * curbOffset * side;
      const kz = b.z + b.rz * curbOffset * side;

      const stoneLen = isTightBend ? 0.4 + rand() * 0.14 : 0.62 + rand() * 0.34;
      const stoneWidth = 0.19 + rand() * 0.05;
      const stoneHeight = 0.095 + rand() * 0.04;

      const yawJitter = isTightBend ? (rand() - 0.5) * 0.04 : (rand() - 0.5) * 0.08;
      const yaw = Math.atan2(b.tx, b.tz) + yawJitter;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const halfLen = stoneLen * 0.5;
      const halfStoneW = stoneWidth * 0.5;
      // Normal pointing inward from kerbstone center toward the road centerline
      const inX = -b.rx * side;
      const inZ = -b.rz * side;

      // Verify center, ends, and inner corners clear both this road and any merging road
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
        if (minDistToSampleSegmentsXZ(px, pz, samples) < halfWidth + 0.015) {
          return;
        }
        if (
          otherSamples.length > 0 &&
          minDistToSampleSegmentsXZ(px, pz, otherSamples) < otherHalfWidth + 0.06
        ) {
          return;
        }
      }

      const terrainY = sampleLevel1TerrainHeight(kx, kz, levelCfg);
      const box = new THREE.BoxGeometry(stoneWidth, stoneHeight, stoneLen);
      const tiltX = (rand() - 0.5) * 0.05;
      const tiltZ = (rand() - 0.5) * 0.05;

      pos.set(kx, terrainY + stoneHeight * 0.5 - 0.02, kz);
      euler.set(tiltX, yaw, tiltZ);
      quat.setFromEuler(euler);
      scale.set(1, 1, 1);
      mat4.compose(pos, quat, scale);
      box.applyMatrix4(mat4);
      curbGeos.push(box);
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
  const { x, y, z } = pad.position;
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
    plinthGeos.push(geo);
  };

  if (pad.category === PadCategory.ElevatedOverlook || y >= 0.5) {
    // Broad octagonal masonry footing collar around the rocky overlook crag base
    const collar = new THREE.CylinderGeometry(1.78, 1.98, 0.28, 8);
    pushTransformed(collar, x, baseY + 0.11, z, Math.PI / 8);

    const upperStep = new THREE.CylinderGeometry(1.66, 1.82, 0.18, 8);
    pushTransformed(upperStep, x, baseY + 0.31, z, Math.PI / 8);

    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2 + Math.PI / 4;
      const bx = x + Math.cos(angle) * 1.72;
      const bz = z + Math.sin(angle) * 1.72;
      const buttress = new THREE.BoxGeometry(0.48, 0.5, 0.62);
      pushTransformed(buttress, bx, baseY + 0.23, bz, -angle + Math.PI / 2);
    }
    return;
  }

  // Ground pad sculpted weathered-stone apron (trimmed <= 1.08 so invaders round sharp bends cleanly)
  const apron = new THREE.CylinderGeometry(0.9, 1.04, 0.14, 8);
  pushTransformed(apron, x, baseY + 0.04, z, Math.PI / 8);

  if (pad.category === PadCategory.PrimeJunction) {
    const outerTier = new THREE.CylinderGeometry(0.98, 1.08, 0.09, 8);
    pushTransformed(outerTier, x, baseY + 0.015, z, Math.PI / 8);
  }

  const blockCount = pad.category === PadCategory.PrimeJunction ? 8 : 4;
  const blockRadius = pad.category === PadCategory.PrimeJunction ? 0.88 : 0.84;
  for (let i = 0; i < blockCount; i++) {
    const angle = (i * Math.PI * 2) / blockCount + Math.PI / 8;
    const bx = x + Math.cos(angle) * blockRadius;
    const bz = z + Math.sin(angle) * blockRadius;
    const block = new THREE.BoxGeometry(0.36, 0.13, 0.24);
    pushTransformed(block, bx, baseY + 0.04, bz, -angle + Math.PI / 2);
  }
}

/**
 * Builds the continuous 96x96 highland valley terrain, recessed packed-dirt &
 * cobblestone roads with mossy granite edging (2 draw calls), and sculpted
 * weathered-stone plinths under each build pad (1 draw call) for Level 1.
 */
export function buildLevel1TerrainAndRoads(
  arenaRoot: THREE.Group,
  levelCfg: LevelConfig,
  pbr: PbrMaterialSet,
): void {
  // 1. Continuous 96x96 valley floor & surrounding hills (1 draw call)
  const terrainGeo = new THREE.PlaneGeometry(140, 140, 96, 96);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    posAttr.setY(i, sampleLevel1TerrainHeight(vx, vz, levelCfg));
  }
  terrainGeo.computeVertexNormals();

  const terrainMaterial = (pbr as PbrMaterialSetWithValley).valleyGrass ?? pbr.granite;
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMaterial);
  terrainMesh.receiveShadow = true;
  arenaRoot.add(terrainMesh);

  // 2. Recessed packed-dirt & cobblestone road + mossy stone edging (2 draw calls total)
  const primaryPts = levelCfg.lanes[LaneId.PrimaryGround];
  const northPts = levelCfg.lanes[LaneId.NorthFlank];
  const primaryWidth = 2.4;
  const northWidth = 2.05;

  const roadGeos: THREE.BufferGeometry[] = [];
  const curbGeos: THREE.BufferGeometry[] = [];

  let primarySamples: Array<{ x: number; z: number; rx: number; rz: number; tx: number; tz: number }> = [];
  let northSamples: Array<{ x: number; z: number; rx: number; rz: number; tx: number; tz: number }> = [];

  if (primaryPts && primaryPts.length >= 2) {
    const primaryCurve = buildExtendedCurve(primaryPts, 1.1, 1.8);
    const ribbon = buildRoadRibbonGeometry(primaryCurve, primaryWidth, 96, 1.0, levelCfg);
    roadGeos.push(ribbon.geometry);
    primarySamples = ribbon.samples;
  }

  if (northPts && northPts.length >= 2) {
    const northCurve = buildExtendedCurve(northPts, 1.1, 0);
    // Stop NorthFlank ribbon slightly past the (5.0, -4.2) merge so it blends cleanly into PrimaryGround
    const mergePt = northPts[Math.min(2, northPts.length - 1)];
    const tMerge = findCurveParameterNearPoint(northCurve, mergePt.x, mergePt.z);
    const tStop = Math.min(1.0, tMerge + 0.03);
    const ribbon = buildRoadRibbonGeometry(northCurve, northWidth, 44, tStop, levelCfg);
    roadGeos.push(ribbon.geometry);
    northSamples = ribbon.samples;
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

  const rand = seededRand(713);
  if (primarySamples.length > 1) {
    appendRoadEdgingBlocks(
      curbGeos,
      primarySamples,
      primaryWidth * 0.5,
      northSamples,
      northWidth * 0.5,
      levelCfg,
      rand,
    );
  }
  if (northSamples.length > 1) {
    appendRoadEdgingBlocks(
      curbGeos,
      northSamples,
      northWidth * 0.5,
      primarySamples,
      primaryWidth * 0.5,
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

  // 3. Sculpted weathered-stone plinths under each build pad (1 draw call)
  const plinthGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < levelCfg.pads.length; i++) {
    const pad = levelCfg.pads[i];
    const baseY = sampleLevel1TerrainHeight(pad.position.x, pad.position.z, levelCfg);
    appendPadPlinthGeometry(plinthGeos, pad, baseY);
  }

  if (plinthGeos.length > 0) {
    const mergedPlinths = mergeGeometries(plinthGeos, false);
    if (mergedPlinths) {
      const plinthMesh = new THREE.Mesh(mergedPlinths, pbr.ashlar);
      plinthMesh.castShadow = true;
      plinthMesh.receiveShadow = true;
      arenaRoot.add(plinthMesh);
    }
    plinthGeos.forEach((g) => g.dispose());
  }
}
