import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PbrMaterialSet } from './pbrMaterialFactory';
import { LaneId, LevelConfig, Vec3Data } from './types';

interface GeometryBuckets {
  warRoad: THREE.BufferGeometry[];
  ashlar: THREE.BufferGeometry[];
  granite: THREE.BufferGeometry[];
  slateRoof: THREE.BufferGeometry[];
  orcIron: THREE.BufferGeometry[];
  charredTimber: THREE.BufferGeometry[];
  banner: THREE.BufferGeometry[];
  emberGlow: THREE.BufferGeometry[];
}

interface BrazierMount {
  x: number;
  y: number;
  z: number;
  scale: number;
  phase: number;
}

interface BrazierLightMount {
  light: THREE.PointLight;
  baseX: number;
  baseY: number;
  baseZ: number;
  baseIntensity: number;
  phase: number;
}

interface ChasmMistPatch {
  baseX: number;
  baseY: number;
  baseZ: number;
  width: number;
  depth: number;
  speedX: number;
  speedZ: number;
  bobAmp: number;
  bobSpeed: number;
  yaw: number;
  yawSpeed: number;
  phase: number;
}

interface EmberSparkSeed {
  brazierIdx: number;
  speed: number;
  offset: number;
  radius: number;
  swirlSpeed: number;
  phase: number;
}

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3(1, 1, 1);
const _mat = new THREE.Matrix4();

const _animPos = new THREE.Vector3();
const _animQuat = new THREE.Quaternion();
const _animEuler = new THREE.Euler();
const _animScale = new THREE.Vector3(1, 1, 1);
const _animMat = new THREE.Matrix4();

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function createSeededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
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

function scaleBoxUVsForRoad(
  geo: THREE.BoxGeometry,
  width: number,
  length: number,
  uRepeatPerWorldUnit = 0.045,
): THREE.BoxGeometry {
  const pos = geo.getAttribute('position');
  const norm = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  const halfW = Math.max(0.01, width * 0.5);

  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);

    if (ny > 0.5) {
      // Road top/bottom: U along span direction (Z), V across span width (X)
      uv.setXY(i, (pz + length * 0.5) * uRepeatPerWorldUnit, (px + halfW) / width);
    } else if (nx > 0.5) {
      uv.setXY(i, (pz + length * 0.5) * uRepeatPerWorldUnit, (py + 0.3) * 0.5);
    } else {
      uv.setXY(i, (px + halfW) / width, (py + 0.3) * 0.5);
    }
  }
  uv.needsUpdate = true;
  return geo;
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

/**
 * Samples the displaced chasm floor (y ≈ -13.5) and jagged outer gorge cliffs
 * around the Shattered Causeway perimeter (|x| > 21 or |z| > 14).
 */
export function sampleLevel2TerrainHeight(x: number, z: number): number {
  const floorNoise = fbm4(x * 0.11 + 3.2, z * 0.11 - 2.4);
  const floorRidges = ridgedFbm3(x * 0.16 - 5.1, z * 0.16 + 7.3);

  // Tectonic dry fissure running obliquely along the deep chasm floor (no neon)
  const diag = Math.abs((z + x * 0.28) * 0.35 + (fbm4(x * 0.09, z * 0.09) - 0.5) * 1.4);
  const fissureDepth = (1 - smoothstep(0.0, 2.2, diag)) * 1.15;
  const chasmFloorY = -13.5 + (floorNoise - 0.48) * 1.35 + (floorRidges - 0.35) * 1.1 - fissureDepth;

  const warp = (fbm4(x * 0.065 + 9.4, z * 0.065 - 6.1) - 0.5) * 1.8;
  const edgeX = Math.max(0, Math.abs(x) - 21.0 + warp * 0.7);
  const edgeZ = Math.max(0, Math.abs(z) - 14.0 + warp * 0.7);

  if (Math.abs(x) <= 20.0 && Math.abs(z) <= 13.2) {
    return chasmFloorY;
  }

  const rimDist = Math.hypot(edgeX, edgeZ);
  if (rimDist <= 0.01) {
    return chasmFloorY;
  }

  // Stepped jagged cliff rise from -13.5 up to upper gorge shelves
  const cliffRise = smoothstep(0.0, 6.2, rimDist);
  const cragMod = 0.72 + 0.42 * ridgedFbm3(x * 0.12 - 1.7, z * 0.12 + 4.3) + 0.24 * floorNoise;

  // Keep south foreground rim lower so the default south camera sightline stays unobstructed
  const isSouthForeground = z > 13.5 && Math.abs(x) < 19.5;
  const southAtten = isSouthForeground ? 0.45 : 1.0;

  // Slightly higher crag walls on North and far East/West flanks
  const northBoost = z < -14.0 ? 2.4 * smoothstep(14.0, 24.0, -z) : 0;
  const flankBoost = Math.abs(x) > 22.0 ? 1.8 * smoothstep(22.0, 32.0, Math.abs(x)) : 0;

  const targetRise = cliffRise * (13.8 * southAtten + northBoost + flankBoost) * cragMod;
  // Quantize subtly into strata ledges for fractured gorge rock silhouette
  const rawY = chasmFloorY + targetRise;
  const strata = Math.round(rawY * 0.85) / 0.85;
  return rawY * 0.68 + strata * 0.32;
}

function buildChasmFloorAndGorgeCliffs(arenaRoot: THREE.Group, pbr: PbrMaterialSet): void {
  const geo = new THREE.PlaneGeometry(92, 70, 48, 48);
  geo.rotateX(-Math.PI / 2);

  const posAttr = geo.attributes.position;
  const uvAttr = geo.attributes.uv;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    posAttr.setY(i, sampleLevel2TerrainHeight(vx, vz));
    // Scale UVs cleanly so granite texture tiles richly across the 92x70 gorge
    uvAttr.setXY(i, (vx + 46) / 34, (vz + 35) / 28);
  }
  geo.computeVertexNormals();

  const floorMesh = new THREE.Mesh(geo, pbr.granite);
  floorMesh.castShadow = false;
  floorMesh.receiveShadow = true;
  arenaRoot.add(floorMesh);
}

function addViaductSpansAndCentralIsland(
  buckets: GeometryBuckets,
  brazierMounts: BrazierMount[],
): void {
  const addSpan = (ptsData: Array<[number, number]>, width: number) => {
    const pts = ptsData.map(([x, z]) => new THREE.Vector3(x, 0, z));

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dir = new THREE.Vector3().subVectors(b, a);
      const len = dir.length();
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      const angle = Math.atan2(dir.x, dir.z);

      // 1. Cobblestone & earth causeway deck (top flush at y = +0.055)
      const deckLen = len + width * 0.42;
      const deckGeo = scaleBoxUVsForRoad(
        new THREE.BoxGeometry(width, 0.52, deckLen),
        width,
        deckLen,
      );
      pushGeo(buckets.warRoad, deckGeo, mid.x, -0.205, mid.z, 0, angle, 0);

      // 2. Heavy dressed-stone under-deck viaduct girder beam
      pushGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(width * 0.8, 0.78, len + width * 0.2),
        mid.x,
        -0.84,
        mid.z,
        0,
        angle,
        0,
      );

      // Arched corbelled haunches & stone rib brackets beneath each span
      for (const endSign of [-1, 1]) {
        const haunchDist = len * 0.32;
        const hx = mid.x + Math.sin(angle) * haunchDist * endSign;
        const hz = mid.z + Math.cos(angle) * haunchDist * endSign;
        pushGeo(
          buckets.ashlar,
          new THREE.BoxGeometry(width * 0.68, 0.65, 1.45),
          hx,
          -1.45,
          hz,
          endSign * 0.34,
          angle,
          0,
        );
      }

      // 3. Flanking stone kerbstones & weathered parapet blocks (NO cyan neon rails)
      const edgeOff = width * 0.5 + 0.13;
      const perpX = Math.cos(angle) * edgeOff;
      const perpZ = -Math.sin(angle) * edgeOff;

      for (const side of [-1, 1]) {
        const cx = mid.x + perpX * side;
        const cz = mid.z + perpZ * side;

        // Low continuous dressed stone kerbstone
        pushGeo(
          buckets.ashlar,
          new THREE.BoxGeometry(0.26, 0.28, len + 0.08),
          cx,
          0.02,
          cz,
          0,
          angle,
          0,
        );

        // Intermittent carved stone parapet bollards along the span
        const bollardCount = Math.max(2, Math.floor(len / 2.3));
        for (let k = 0; k < bollardCount; k++) {
          const t = (k + 0.5) / bollardCount - 0.5;
          const bx = cx + Math.sin(angle) * (t * len * 0.78);
          const bz = cz + Math.cos(angle) * (t * len * 0.78);
          pushGeo(
            buckets.ashlar,
            new THREE.BoxGeometry(0.32, 0.42, 0.44),
            bx,
            0.14,
            bz,
            0,
            angle,
            0,
          );
        }
      }

      // 4. Joint cap & stepped ashlar viaduct pier descending to chasm floor (y = -13.5)
      if (i > 0) {
        pushGeo(
          buckets.warRoad,
          new THREE.CylinderGeometry(width * 0.48, width * 0.48, 0.04, 8),
          a.x,
          0.045,
          a.z,
          0,
          angle,
          0,
        );
      }
      pushGeo(
        buckets.ashlar,
        new THREE.CylinderGeometry(width * 0.58, width * 0.63, 0.54, 8),
        a.x,
        -0.23,
        a.z,
      );
      // Corbelled pier capital
      pushGeo(
        buckets.ashlar,
        new THREE.CylinderGeometry(1.06, 0.78, 0.85, 8),
        a.x,
        -1.35,
        a.z,
      );
      // Tall octagonal viaduct shaft
      pushGeo(
        buckets.ashlar,
        new THREE.CylinderGeometry(0.76, 1.06, 12.2, 8),
        a.x,
        -7.75,
        a.z,
      );
      // Broad masonry plinth at chasm bottom
      pushGeo(
        buckets.ashlar,
        new THREE.CylinderGeometry(1.18, 1.48, 1.6, 8),
        a.x,
        -13.5,
        a.z,
      );
    }
  };

  // NW Outer Causeway -> Central Bridge
  addSpan(
    [
      [-18.8, -8.5],
      [-12.0, -8.5],
      [-8.0, -5.8],
      [-4.6, -0.8],
    ],
    2.45,
  );
  // SW Outer Causeway -> Central Bridge
  addSpan(
    [
      [-18.8, 8.5],
      [-12.0, 8.5],
      [-8.0, 5.8],
      [-4.6, 0.8],
    ],
    2.45,
  );
  // Central Bridge -> NE Citadel Gate
  addSpan(
    [
      [4.6, -0.8],
      [8.8, -5.2],
      [12.8, -6.5],
      [17.4, -6.5],
    ],
    2.45,
  );
  // Central Bridge -> SE Citadel Gate
  addSpan(
    [
      [4.6, 0.8],
      [8.8, 5.2],
      [12.8, 6.5],
      [17.4, 6.5],
    ],
    2.45,
  );

  // Central Bridge Island (11.2 x 7.6 at (0, -0.28, 0))
  pushGeo(buckets.ashlar, new THREE.BoxGeometry(11.2, 0.68, 7.6), 0, -0.3, 0);
  pushGeo(buckets.ashlar, new THREE.BoxGeometry(10.3, 0.62, 6.7), 0, -0.94, 0);

  // Worn cobblestone war-road deck overlay across the Central Bridge Island (top at y = +0.065)
  const islandRoadGeo = scaleBoxUVsForRoad(
    new THREE.BoxGeometry(6.9, 0.05, 10.6),
    6.9,
    10.6,
    0.05,
  );
  pushGeo(buckets.warRoad, islandRoadGeo, 0, 0.04, 0, 0, Math.PI * 0.5, 0);

  // Flanking stone kerbstones & hammered orc-iron rim bindings along North & South bridge edges
  for (const zSide of [-1, 1]) {
    pushGeo(buckets.ashlar, new THREE.BoxGeometry(11.2, 0.28, 0.26), 0, 0.14, zSide * 3.68);
    pushGeo(buckets.orcIron, new THREE.BoxGeometry(11.0, 0.09, 0.12), 0, 0.09, zSide * 3.82);
    for (const bx of [-4.2, -1.4, 1.4, 4.2]) {
      pushGeo(buckets.ashlar, new THREE.BoxGeometry(0.42, 0.42, 0.34), bx, 0.22, zSide * 3.68);
    }
  }

  // Massive twin central chasm columns anchoring the Central Bridge Island
  for (const xOff of [-3.2, 3.2]) {
    pushGeo(buckets.ashlar, new THREE.CylinderGeometry(2.15, 1.68, 1.05, 8), xOff, -1.65, 0);
    pushGeo(buckets.ashlar, new THREE.CylinderGeometry(1.62, 2.08, 12.1, 8), xOff, -7.8, 0);
    pushGeo(buckets.ashlar, new THREE.CylinderGeometry(2.35, 2.75, 1.9, 8), xOff, -13.5, 0);
    // 4 vertical stone buttress ribs on each massive chasm column
    for (let r = 0; r < 4; r++) {
      const ang = (r / 4) * Math.PI * 2 + Math.PI * 0.25;
      pushGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(0.55, 12.0, 0.65),
        xOff + Math.cos(ang) * 1.72,
        -7.7,
        Math.sin(ang) * 1.72,
        0,
        -ang,
        0,
      );
    }
  }

  // Subtle iron-bound seams & corner amber-iron braziers on Central Bridge (NO garish neon)
  for (const xSeam of [-3.0, 0, 3.0]) {
    pushGeo(buckets.orcIron, new THREE.BoxGeometry(0.28, 0.04, 3.3), xSeam, 0.068, 0);
    pushGeo(buckets.emberGlow, new THREE.BoxGeometry(0.075, 0.048, 2.9), xSeam, 0.07, 0);
  }

  // 4 carved stone & iron braziers at the Central Bridge corners (strictly clear of C1..C4 pads)
  for (const xSign of [-1, 1]) {
    for (const zSign of [-1, 1]) {
      const bx = xSign * 5.05;
      const bz = zSign * 3.25;
      pushGeo(buckets.ashlar, new THREE.CylinderGeometry(0.26, 0.36, 0.56, 8), bx, 0.34, bz);
      pushGeo(buckets.orcIron, new THREE.CylinderGeometry(0.32, 0.18, 0.28, 8), bx, 0.72, bz);
      pushGeo(buckets.emberGlow, new THREE.DodecahedronGeometry(0.2, 0), bx, 0.84, bz);
      brazierMounts.push({
        x: bx,
        y: 0.88,
        z: bz,
        scale: 0.82,
        phase: bx * 0.73 + bz * 1.17,
      });
    }
  }
}

function addGondorianGatehouse(
  buckets: GeometryBuckets,
  gx: number,
  gz: number,
  scale: number,
  lightMounts: BrazierLightMount[],
  brazierMounts: BrazierMount[],
  arenaRoot: THREE.Group,
): void {
  const localPush = (
    bucket: THREE.BufferGeometry[],
    geo: THREE.BufferGeometry,
    lx: number,
    ly: number,
    lz: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => {
    geo.scale(scale, scale, scale);
    pushGeo(
      bucket,
      geo,
      gx + lx * scale,
      ly * scale,
      gz + lz * scale,
      rx,
      ry,
      rz,
    );
  };

  // Twin austere octagonal watchtowers flanking the archway
  for (const zOff of [-2.85, 2.85]) {
    const tx = 0.25;
    const tz = zOff;

    // Stepped ashlar plinth descending below gate floor
    localPush(buckets.ashlar, new THREE.CylinderGeometry(1.56, 1.84, 1.9, 8), tx, 0.45, tz);
    // Main octagonal tower shaft
    localPush(buckets.ashlar, new THREE.CylinderGeometry(1.3, 1.46, 5.0, 8), tx, 3.85, tz);

    // 4 stepped vertical buttresses
    for (const ang of [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]) {
      localPush(
        buckets.ashlar,
        new THREE.BoxGeometry(0.4, 4.2, 0.5),
        tx + Math.cos(ang) * 1.36,
        2.1,
        tz + Math.sin(ang) * 1.36,
        0,
        -ang,
        0,
      );
      localPush(
        buckets.ashlar,
        new THREE.BoxGeometry(0.54, 1.6, 0.64),
        tx + Math.cos(ang) * 1.52,
        0.8,
        tz + Math.sin(ang) * 1.52,
        0,
        -ang,
        0,
      );
    }

    // Corbelled parapet ring + 8 crenellated merlons
    localPush(buckets.ashlar, new THREE.CylinderGeometry(1.56, 1.32, 0.7, 8), tx, 6.55, tz);
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
      localPush(
        buckets.ashlar,
        new THREE.BoxGeometry(0.34, 0.62, 0.52),
        tx + Math.cos(ang) * 1.36,
        7.18,
        tz + Math.sin(ang) * 1.36,
        0,
        -ang,
        0,
      );
    }

    // Dark weathered slate conical spire (NO royal blue) + iron finial
    localPush(buckets.slateRoof, new THREE.ConeGeometry(1.44, 2.75, 8), tx, 8.28, tz);
    localPush(buckets.orcIron, new THREE.CylinderGeometry(0.15, 0.22, 0.22, 6), tx, 9.65, tz);
    localPush(buckets.orcIron, new THREE.ConeGeometry(0.1, 0.62, 4), tx, 10.0, tz);

    // Muted weathered navy/slate banner on West face
    const bannerX = tx - 1.76;
    localPush(
      buckets.charredTimber,
      new THREE.CylinderGeometry(0.05, 0.05, 1.0, 6),
      bannerX,
      5.1,
      tz,
      Math.PI * 0.5,
      0,
      0,
    );
    localPush(buckets.orcIron, new THREE.BoxGeometry(0.3, 0.08, 0.08), bannerX + 0.15, 5.1, tz);
    localPush(buckets.banner, new THREE.BoxGeometry(0.06, 2.05, 0.74), bannerX, 4.02, tz);
    localPush(buckets.banner, new THREE.BoxGeometry(0.06, 0.34, 0.24), bannerX, 2.86, tz - 0.22);
    localPush(buckets.banner, new THREE.BoxGeometry(0.06, 0.34, 0.24), bannerX, 2.86, tz + 0.22);
  }

  // Central gatehouse bridge & arched portal
  localPush(buckets.ashlar, new THREE.BoxGeometry(2.15, 2.0, 4.2), 0.35, 4.4, 0);
  for (const side of [-1, 1]) {
    localPush(buckets.ashlar, new THREE.BoxGeometry(1.36, 3.6, 0.62), -0.38, 1.8, side * 1.48);
    localPush(buckets.ashlar, new THREE.BoxGeometry(1.52, 0.48, 0.82), -0.38, 3.45, side * 1.34);
  }
  // Keystone lintel trim
  localPush(buckets.ashlar, new THREE.BoxGeometry(0.32, 0.7, 3.1), -0.82, 3.82, 0);
  localPush(buckets.ashlar, new THREE.BoxGeometry(0.42, 0.86, 0.66), -0.84, 4.0, 0);

  // Recessed battlements along central bridge top + pitched dark slate gable cap
  localPush(buckets.ashlar, new THREE.BoxGeometry(0.32, 0.32, 3.7), -0.56, 5.58, 0);
  for (let i = -2; i <= 2; i++) {
    localPush(buckets.ashlar, new THREE.BoxGeometry(0.34, 0.6, 0.44), -0.56, 6.02, i * 0.76);
    localPush(buckets.ashlar, new THREE.BoxGeometry(0.34, 0.6, 0.44), 1.24, 5.8, i * 0.76);
  }
  localPush(
    buckets.slateRoof,
    createGablePrismGeometry(1.55, 0.9, 3.6),
    0.35,
    5.42,
    0,
    0,
    Math.PI * 0.5,
    0,
  );

  // Raised blackened-iron portcullis (clear of ground path so units enter smoothly)
  const portX = -0.36;
  for (let i = -2; i <= 2; i++) {
    const barZ = i * 0.5;
    localPush(buckets.orcIron, new THREE.BoxGeometry(0.09, 1.5, 0.09), portX, 2.82, barZ);
    localPush(
      buckets.orcIron,
      new THREE.ConeGeometry(0.075, 0.28, 4),
      portX,
      1.95,
      barZ,
      Math.PI,
      0,
      0,
    );
  }
  for (const barY of [2.4, 2.96, 3.42]) {
    localPush(buckets.orcIron, new THREE.BoxGeometry(0.11, 0.1, 2.4), portX, barY, 0);
  }

  // Recessed heavy timber double gate doors slightly ajar inside the archway
  for (const side of [-1, 1]) {
    localPush(
      buckets.charredTimber,
      new THREE.BoxGeometry(0.28, 3.2, 0.94),
      0.75,
      1.6,
      side * 1.15,
      0,
      side * 0.34,
      0,
    );
    localPush(
      buckets.orcIron,
      new THREE.BoxGeometry(0.32, 0.12, 0.86),
      0.75,
      2.42,
      side * 1.15,
      0,
      side * 0.34,
      0,
    );
    localPush(
      buckets.orcIron,
      new THREE.BoxGeometry(0.32, 0.12, 0.86),
      0.75,
      1.05,
      side * 1.15,
      0,
      side * 0.34,
      0,
    );
  }

  // Warm ember braziers flanking each gatehouse archway
  for (const zOff of [-1.78, 1.78]) {
    const bx = -1.42;
    localPush(buckets.ashlar, new THREE.CylinderGeometry(0.32, 0.45, 1.15, 8), bx, 0.35, zOff);
    localPush(buckets.ashlar, new THREE.CylinderGeometry(0.42, 0.32, 0.18, 8), bx, 1.0, zOff);
    localPush(buckets.orcIron, new THREE.CylinderGeometry(0.4, 0.2, 0.32, 8), bx, 1.22, zOff);
    localPush(buckets.emberGlow, new THREE.DodecahedronGeometry(0.26, 0), bx, 1.36, zOff);
    brazierMounts.push({
      x: gx + bx * scale,
      y: 1.41 * scale,
      z: gz + zOff * scale,
      scale,
      phase: gx * 0.31 + zOff * 1.41 + gz * 0.19,
    });
  }

  // One warm ambient torch PointLight per Gondorian gatehouse (<= 4 total across level)
  const light = new THREE.PointLight(0xff9642, 2.4, 12, 2);
  light.position.set(gx - 1.3 * scale, 2.0 * scale, gz);
  light.castShadow = false;
  arenaRoot.add(light);
  lightMounts.push({
    light,
    baseX: light.position.x,
    baseY: light.position.y,
    baseZ: light.position.z,
    baseIntensity: 2.4,
    phase: gz * 0.43 + 0.8,
  });
}

function addOrcBreachGate(
  buckets: GeometryBuckets,
  gx: number,
  gz: number,
  rotY: number,
  scale: number,
  lightMounts: BrazierLightMount[],
  brazierMounts: BrazierMount[],
  arenaRoot: THREE.Group,
): void {
  const foot = -0.5;

  const localPush = (
    bucket: THREE.BufferGeometry[],
    geo: THREE.BufferGeometry,
    lx: number,
    ly: number,
    lz: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => {
    geo.scale(scale, scale, scale);
    pushLocalGeo(
      bucket,
      geo,
      gx,
      0,
      gz,
      rotY,
      lx * scale,
      ly * scale,
      lz * scale,
      rx,
      ry,
      rz,
    );
  };

  for (const side of [-1, 1]) {
    // Rough-hewn dark granite bastion foundation plinth
    localPush(
      buckets.granite,
      new THREE.BoxGeometry(1.7, 1.3 - foot, 1.7),
      side * 2.0,
      (1.3 + foot) * 0.5,
      0,
    );
    // Leaning menacing dark granite monolith pier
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
    // Jagged stone crown cap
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
    // Low flanking rough-stone wing spur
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

    // Upright scarred timber siege post inside jamb + diagonal brace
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

    // Hammered blackened-iron armor bands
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

    // Splayed clusters of blackened iron spikes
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

    // Warm ember brazier flanking the Orc breach (NO neon red/purple strips)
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
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const lx = side * 1.68 * scale;
    const lz = 0.92 * scale;
    brazierMounts.push({
      x: gx + lx * cos + lz * sin,
      y: 1.04 * scale,
      z: gz - lx * sin + lz * cos,
      scale: scale * 0.95,
      phase: gz * 0.57 + side * 1.9,
    });
  }

  // Heavy rough-hewn timber crossbeams spanning the breach opening
  localPush(buckets.charredTimber, new THREE.BoxGeometry(5.0, 0.6, 0.7), 0, 3.74, 0.05);
  localPush(buckets.charredTimber, new THREE.BoxGeometry(4.2, 0.42, 0.5), 0, 4.28, -0.1, 0, 0, 0.03);

  // Blackened-iron lintel straps & jagged downward iron gate teeth + top crown spikes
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

  const light = new THREE.PointLight(0xff7d33, 2.1, 10, 2);
  light.position.set(gx + 1.0, 1.8 * scale, gz);
  light.castShadow = false;
  arenaRoot.add(light);
  lightMounts.push({
    light,
    baseX: light.position.x,
    baseY: light.position.y,
    baseZ: light.position.z,
    baseIntensity: 2.1,
    phase: gz * 0.37 + 2.4,
  });
}

function addAbutmentsAndEastCurtainWall(buckets: GeometryBuckets): void {
  // Western Cliff Abutments (-20.5, ±8.5) & Eastern Citadel Bastions (19.8, ±6.5)
  const westAbutments: Array<[number, number, number, number]> = [
    [-20.6, -8.5, 6.4, 6.0],
    [-20.6, 8.5, 6.4, 6.0],
  ];
  for (const [x, z, w, d] of westAbutments) {
    pushGeo(buckets.granite, new THREE.BoxGeometry(w, 14.2, d), x, -7.1, z);
    pushGeo(buckets.granite, new THREE.BoxGeometry(w + 0.9, 6.5, d + 1.0), x - 0.5, -10.8, z);
  }

  const eastBastions: Array<[number, number, number, number]> = [
    [19.8, -6.5, 6.8, 6.8],
    [19.8, 6.5, 6.8, 6.8],
  ];
  for (const [x, z, w, d] of eastBastions) {
    pushGeo(buckets.granite, new THREE.BoxGeometry(w, 13.0, d), x + 0.3, -7.7, z);
    pushGeo(buckets.ashlar, new THREE.BoxGeometry(w - 0.4, 1.4, d - 0.4), x, -0.68, z);
  }

  // Eastern Fortress Curtain Wall connecting the NE & SE Citadel Gatehouses (z ∈ [-4.1, 4.1])
  // Deep chasm foundation pier beneath curtain wall
  pushGeo(buckets.granite, new THREE.BoxGeometry(2.8, 14.2, 8.4), 20.1, -7.1, 0);
  // Battered lower ashlar tier
  pushGeo(buckets.ashlar, new THREE.BoxGeometry(2.25, 1.5, 8.1), 19.75, 0.75, 0);
  // Upper dressed ashlar wall
  pushGeo(buckets.ashlar, new THREE.BoxGeometry(1.65, 3.0, 8.0), 19.82, 3.0, 0);
  // Parapet coping + 7 crenellated merlons facing West
  pushGeo(buckets.ashlar, new THREE.BoxGeometry(0.34, 0.3, 7.9), 19.12, 4.62, 0);
  for (let m = -3; m <= 3; m++) {
    pushGeo(buckets.ashlar, new THREE.BoxGeometry(0.36, 0.58, 0.66), 19.12, 5.05, m * 1.15);
  }
  // Central projecting stone buttress pier
  pushGeo(buckets.ashlar, new THREE.BoxGeometry(2.35, 5.1, 1.5), 19.55, 2.55, 0);

  // Outer wing curtain walls tying NE & SE gatehouses into the East gorge cliffs
  for (const side of [-1, 1]) {
    const wz = side * 11.4;
    pushGeo(buckets.granite, new THREE.BoxGeometry(2.6, 14.2, 4.8), 20.2, -7.1, wz);
    pushGeo(buckets.ashlar, new THREE.BoxGeometry(2.0, 1.5, 4.6), 19.8, 0.75, wz);
    pushGeo(buckets.ashlar, new THREE.BoxGeometry(1.55, 2.8, 4.5), 19.88, 2.9, wz);
    for (let m = -1; m <= 1; m++) {
      pushGeo(buckets.ashlar, new THREE.BoxGeometry(0.34, 0.54, 0.62), 19.22, 4.55, wz + m * 1.25);
    }
  }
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

function minDistToLaneXZ(px: number, pz: number, pts: Vec3Data[] | undefined): number {
  if (!pts || pts.length < 2) return Infinity;
  let minSq = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const dSq = distSqPointToSegmentXZ(px, pz, pts[i].x, pts[i].z, pts[i + 1].x, pts[i + 1].z);
    if (dSq < minSq) minSq = dSq;
  }
  return Math.sqrt(minSq);
}

function isClearOfLevel2PlayArea(
  x: number,
  z: number,
  levelCfg: LevelConfig,
  minPadDist: number,
  minLaneDist: number,
): boolean {
  for (const pad of levelCfg.pads) {
    if (Math.hypot(x - pad.position.x, z - pad.position.z) < minPadDist) {
      return false;
    }
  }
  for (const laneKey of Object.keys(levelCfg.lanes) as LaneId[]) {
    if (minDistToLaneXZ(x, z, levelCfg.lanes[laneKey]) < minLaneDist) {
      return false;
    }
  }
  return true;
}

function addRuinedWatchtowersAndMonoliths(
  buckets: GeometryBuckets,
  levelCfg: LevelConfig,
): void {
  const rand = createSeededRand(2049);

  // 1. Ruined Gondorian Watchtower Remnants on outer gorge ledges (|x| > 21 or |z| > 14)
  const ruinSites: Array<[number, number, number, number]> = [
    [-23.8, -16.2, 0.35, 1.0],
    [-2.8, -18.5, -0.22, 0.92],
    [15.4, -17.4, 0.48, 0.96],
    [25.2, 13.8, -0.4, 0.9],
  ];

  for (const [rx, rz, rotY, sc] of ruinSites) {
    if (!isClearOfLevel2PlayArea(rx, rz, levelCfg, 4.2, 4.2)) continue;
    const baseY = sampleLevel2TerrainHeight(rx, rz);

    // Granite foundation plinth anchored deep into the gorge cliff
    pushLocalGeo(
      buckets.granite,
      new THREE.CylinderGeometry(1.75 * sc, 2.25 * sc, 4.2, 8),
      rx,
      baseY - 1.4,
      rz,
      rotY,
      0,
      0,
      0,
    );

    // Uneven broken ashlar tower segments (ruined open ring)
    const wallSegments: Array<[number, number, number, number]> = [
      [-1.05, -0.5, 3.6, 0.3],
      [1.05, -0.45, 2.8, -0.25],
      [0.0, -1.12, 4.2, 0.0],
      [-0.75, 0.95, 1.8, 0.7],
    ];
    for (const [lx, lz, h, yaw] of wallSegments) {
      pushLocalGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(0.72 * sc, h * sc, 1.25 * sc),
        rx,
        baseY + (h * sc) * 0.5 - 0.15,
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

    // Fallen ashlar masonry blocks & charred timber beam stubs
    pushLocalGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(1.1 * sc, 0.55 * sc, 0.75 * sc),
      rx,
      baseY + 0.15,
      rz,
      rotY,
      1.6 * sc,
      0,
      1.1 * sc,
      0.15,
      0.6,
      -0.12,
    );
    pushLocalGeo(
      buckets.charredTimber,
      new THREE.BoxGeometry(0.24 * sc, 2.4 * sc, 0.24 * sc),
      rx,
      baseY + 2.3 * sc,
      rz,
      rotY,
      -0.3 * sc,
      0,
      -0.8 * sc,
      0.32,
      0.2,
      0.55,
    );
  }

  // 2. Sculpted Jagged Granite Monoliths & Chasm Crag Spires along perimeter
  const monolithCoords: Array<[number, number, number, number]> = [
    [-25.5, -14.5, 1.9, 1.15],
    [-16.2, -18.0, 2.2, 1.25],
    [-8.5, -17.5, 1.8, 0.95],
    [5.8, -18.2, 2.1, 1.12],
    [22.5, -15.5, 2.0, 1.2],
    [-26.0, 14.5, 2.0, 1.15],
    [-16.0, 17.8, 2.1, 1.05],
    [22.8, 15.8, 2.1, 1.18],
    [-26.5, 0.2, 2.2, 1.1],
    [26.2, -1.2, 2.1, 1.05],
    // Low deep-chasm basalt outcrops (strictly clear of spans, below deck level)
    [-16.5, 0.0, 1.35, 0.55],
    [0.0, -13.2, 1.5, 0.6],
    [0.0, 13.2, 1.45, 0.58],
  ];

  for (let i = 0; i < monolithCoords.length; i++) {
    const [mx, mz, sx, sy] = monolithCoords[i];
    if (!isClearOfLevel2PlayArea(mx, mz, levelCfg, 3.8, 3.8)) continue;
    const groundY = sampleLevel2TerrainHeight(mx, mz);
    const height = 10.5 * sy;

    const spireGeo = new THREE.CylinderGeometry(0.45 * sx, 1.85 * sx, height, 6, 2);
    const pos = spireGeo.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const px = pos.getX(v);
      const py = pos.getY(v);
      const pz = pos.getZ(v);
      const n = fbm3D(px * 0.7 + i * 2.1, py * 0.25, pz * 0.7 - i * 1.3);
      pos.setXYZ(v, px + n * 0.35 * sx, py, pz + n * 0.35 * sx);
    }
    spireGeo.computeVertexNormals();

    pushGeo(
      buckets.granite,
      spireGeo,
      mx,
      groundY + height * 0.38 - 1.5,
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

function buildRimConiferGeometries(): {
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

function addSparseRimConifers(
  arenaRoot: THREE.Group,
  levelCfg: LevelConfig,
  pbr: PbrMaterialSet,
): void {
  const rand = createSeededRand(907);
  const candidateSites: Array<[number, number]> = [
    [-27.5, -20.5],
    [-21.5, -21.2],
    [-12.8, -21.8],
    [-6.2, -22.2],
    [2.5, -21.6],
    [10.2, -21.0],
    [20.5, -20.0],
    [27.2, -18.5],
    [-28.5, -11.5],
    [-29.2, -2.5],
    [-28.0, 9.8],
    [-26.5, 19.5],
    [27.5, -9.5],
    [28.5, 1.8],
    [27.5, 10.2],
    [26.5, 19.2],
    [-23.5, 22.0],
    [22.5, 22.2],
  ];

  const placements: Array<{ x: number; z: number; scale: number; yaw: number; colorHex: number }> = [];
  const coniferPalette = [0x223a28, 0x29442e, 0x1c3222, 0x2e4a32];

  for (const [cx, cz] of candidateSites) {
    const tx = cx + (rand() - 0.5) * 1.8;
    const tz = cz + (rand() - 0.5) * 1.8;
    if (Math.abs(tx) <= 21.5 && Math.abs(tz) <= 14.5) continue;
    if (tz > 14.0 && Math.abs(tx) < 20.5) continue;
    if (!isClearOfLevel2PlayArea(tx, tz, levelCfg, 4.2, 4.4)) continue;

    placements.push({
      x: tx,
      z: tz,
      scale: 0.85 + rand() * 0.45,
      yaw: rand() * Math.PI * 2,
      colorHex: coniferPalette[Math.floor(rand() * coniferPalette.length)],
    });
  }

  if (placements.length === 0) return;

  const { trunk, canopy } = buildRimConiferGeometries();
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
    const gy = sampleLevel2TerrainHeight(p.x, p.z);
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

function createChasmMistTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  const rand = createSeededRand(4021);
  const puffs = [
    { x: 0.5, y: 0.5, r: 0.46, a: 0.34 },
    { x: 0.34, y: 0.46, r: 0.32, a: 0.24 },
    { x: 0.66, y: 0.54, r: 0.31, a: 0.24 },
    { x: 0.48, y: 0.34, r: 0.28, a: 0.2 },
    { x: 0.52, y: 0.66, r: 0.28, a: 0.2 },
  ];

  for (const puff of puffs) {
    const cx = puff.x * size + (rand() - 0.5) * 4;
    const cy = puff.y * size + (rand() - 0.5) * 4;
    const rad = puff.r * size;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    grad.addColorStop(0, `rgba(226, 234, 242, ${puff.a})`);
    grad.addColorStop(0.55, `rgba(205, 218, 230, ${puff.a * 0.45})`);
    grad.addColorStop(1, 'rgba(185, 200, 214, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function setupLevel2EnvAnimations(
  arenaRoot: THREE.Group,
  emberMat: THREE.MeshStandardMaterial,
  lightMounts: BrazierLightMount[],
  brazierMounts: BrazierMount[],
): void {
  const rand = createSeededRand(7331);

  // 1. Subtle chasm abyss mist wisps drifting deep below the viaduct deck (y ∈ [-10.8, -5.2])
  const mistCount = 16;
  const mistPatches: ChasmMistPatch[] = [];
  for (let i = 0; i < mistCount; i++) {
    mistPatches.push({
      baseX: -22 + (i / mistCount) * 44 + (rand() - 0.5) * 4,
      baseY: -10.8 + (i % 4) * 1.65 + (rand() - 0.5) * 0.8,
      baseZ: -12.5 + rand() * 25.0,
      width: 11.5 + rand() * 7.5,
      depth: 8.5 + rand() * 5.5,
      speedX: (i % 2 === 0 ? 1 : -1) * (0.35 + rand() * 0.35),
      speedZ: 0.14 + rand() * 0.18,
      bobAmp: 0.28 + rand() * 0.25,
      bobSpeed: 0.28 + rand() * 0.22,
      yaw: rand() * Math.PI * 2,
      yawSpeed: (rand() - 0.5) * 0.04,
      phase: rand() * Math.PI * 2,
    });
  }

  const mistTex = createChasmMistTexture();
  const mistGeo = new THREE.PlaneGeometry(1, 1);
  mistGeo.rotateX(-Math.PI * 0.5);
  const mistMat = new THREE.MeshBasicMaterial({
    color: 0x8ea0b2,
    map: mistTex ?? undefined,
    transparent: true,
    opacity: mistTex ? 0.18 : 0.07,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mistInst = new THREE.InstancedMesh(mistGeo, mistMat, mistPatches.length);
  mistInst.matrixAutoUpdate = false;
  mistInst.frustumCulled = false;

  const tmpColor = new THREE.Color();
  const mistPalette = [0x8295a6, 0x91a4b5, 0x768899, 0x9bb0c1];
  for (let i = 0; i < mistPatches.length; i++) {
    mistInst.setColorAt(i, tmpColor.setHex(mistPalette[i % mistPalette.length]));
  }
  if (mistInst.instanceColor) mistInst.instanceColor.needsUpdate = true;
  arenaRoot.add(mistInst);

  // 2. Swaying brazier fire tongues (2 layers per brazier: outer amber + inner gold core)
  const flameGeo = new THREE.ConeGeometry(0.16, 0.54, 5, 1);
  flameGeo.translate(0, 0.25, 0);
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
  });
  const flameCount = Math.max(1, brazierMounts.length * 2);
  const flameInst = new THREE.InstancedMesh(flameGeo, flameMat, flameCount);
  flameInst.matrixAutoUpdate = false;
  flameInst.frustumCulled = false;

  for (let i = 0; i < brazierMounts.length; i++) {
    flameInst.setColorAt(i * 2, tmpColor.setHex(0xd95f18));
    flameInst.setColorAt(i * 2 + 1, tmpColor.setHex(0xf6ad3c));
  }
  if (flameInst.instanceColor) flameInst.instanceColor.needsUpdate = true;
  arenaRoot.add(flameInst);

  // 3. Rising ember sparks drifting softly from each brazier
  const sparksPerBrazier = 3;
  const sparkSeeds: EmberSparkSeed[] = [];
  for (let i = 0; i < brazierMounts.length; i++) {
    for (let k = 0; k < sparksPerBrazier; k++) {
      sparkSeeds.push({
        brazierIdx: i,
        speed: 0.42 + rand() * 0.34,
        offset: rand(),
        radius: 0.1 + rand() * 0.14,
        swirlSpeed: 2.2 + rand() * 2.1,
        phase: rand() * Math.PI * 2,
      });
    }
  }

  const sparkGeo = new THREE.OctahedronGeometry(0.04, 0);
  const sparkMat = new THREE.MeshBasicMaterial({
    color: 0xffb347,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const sparkInst = new THREE.InstancedMesh(
    sparkGeo,
    sparkMat,
    Math.max(1, sparkSeeds.length),
  );
  sparkInst.matrixAutoUpdate = false;
  sparkInst.frustumCulled = false;
  arenaRoot.add(sparkInst);

  let disposed = false;
  let fallbackElapsed = 0;

  const updateLevelEnv = (dt: number, elapsed: number): void => {
    if (disposed) return;
    if (Number.isFinite(elapsed)) {
      fallbackElapsed = elapsed;
    } else if (Number.isFinite(dt) && dt > 0) {
      fallbackElapsed += dt;
    }
    const t = fallbackElapsed;

    // Chasm abyss mist drift (strictly zero heap allocations)
    const spanX = 48;
    for (let i = 0; i < mistPatches.length; i++) {
      const m = mistPatches[i];
      const wrappedX = ((((m.baseX + t * m.speedX + 24) % spanX) + spanX) % spanX) - 24;
      const z = m.baseZ + Math.sin(t * m.speedZ + m.phase) * 1.45;
      const y = m.baseY + Math.sin(t * m.bobSpeed + m.phase) * m.bobAmp;
      const edgeFade = smoothstep(24, 17.5, Math.abs(wrappedX));
      const breathe = 0.94 + 0.08 * Math.sin(t * 0.35 + m.phase);

      _animPos.set(wrappedX, y, z);
      _animEuler.set(0, m.yaw + t * m.yawSpeed, 0, 'XYZ');
      _animQuat.setFromEuler(_animEuler);
      _animScale.set(m.width * breathe * edgeFade, 1, m.depth * breathe * edgeFade);
      _animMat.compose(_animPos, _animQuat, _animScale);
      mistInst.setMatrixAt(i, _animMat);
    }
    mistInst.instanceMatrix.needsUpdate = true;

    // Swaying brazier flames
    for (let i = 0; i < brazierMounts.length; i++) {
      const b = brazierMounts[i];
      const flicker =
        0.92 +
        0.18 * Math.sin(t * 5.8 + b.phase) +
        0.09 * Math.sin(t * 11.3 + b.phase * 1.7);
      const swayX = Math.sin(t * 3.4 + b.phase) * 0.16;
      const swayZ = Math.cos(t * 2.9 + b.phase * 1.3) * 0.14;

      // Outer amber flame tongue
      _animPos.set(b.x, b.y, b.z);
      _animEuler.set(swayX, b.phase + t * 0.6, swayZ, 'XYZ');
      _animQuat.setFromEuler(_animEuler);
      const outerW = b.scale * (0.95 + 0.08 * Math.sin(t * 7.1 + b.phase));
      _animScale.set(outerW, b.scale * flicker, outerW);
      _animMat.compose(_animPos, _animQuat, _animScale);
      flameInst.setMatrixAt(i * 2, _animMat);

      // Inner bright core tongue
      _animEuler.set(-swayX * 0.7, b.phase - t * 0.85, swayZ * 1.15, 'XYZ');
      _animQuat.setFromEuler(_animEuler);
      const innerW = b.scale * 0.56;
      _animScale.set(innerW, b.scale * flicker * 0.72, innerW);
      _animMat.compose(_animPos, _animQuat, _animScale);
      flameInst.setMatrixAt(i * 2 + 1, _animMat);
    }
    flameInst.instanceMatrix.needsUpdate = true;

    // Rising brazier ember sparks
    for (let i = 0; i < sparkSeeds.length; i++) {
      const s = sparkSeeds[i];
      const b = brazierMounts[s.brazierIdx];
      const u = (t * s.speed + s.offset) % 1;
      const lifeScale = Math.sin(u * Math.PI) * b.scale;
      const angle = t * s.swirlSpeed + s.phase;
      const radial = s.radius * (0.4 + u * 1.4) * b.scale;

      _animPos.set(
        b.x + Math.cos(angle) * radial,
        b.y + 0.08 + u * 1.35 * b.scale,
        b.z + Math.sin(angle) * radial,
      );
      _animEuler.set(t * 2.1 + s.phase, t * 1.7, 0, 'XYZ');
      _animQuat.setFromEuler(_animEuler);
      _animScale.set(lifeScale, lifeScale, lifeScale);
      _animMat.compose(_animPos, _animQuat, _animScale);
      sparkInst.setMatrixAt(i, _animMat);
    }
    sparkInst.instanceMatrix.needsUpdate = true;

    // Warm gatehouse brazier PointLight flicker & subtle wind-sway
    for (let i = 0; i < lightMounts.length; i++) {
      const lm = lightMounts[i];
      const flicker =
        0.88 +
        0.1 * Math.sin(t * 6.3 + lm.phase) +
        0.06 * Math.sin(t * 11.7 + lm.phase * 1.7) +
        0.04 * Math.cos(t * 17.1 + lm.phase * 0.6);
      lm.light.intensity = lm.baseIntensity * flicker;
      lm.light.position.set(
        lm.baseX + Math.sin(t * 2.9 + lm.phase) * 0.07,
        lm.baseY + Math.sin(t * 4.7 + lm.phase * 1.3) * 0.04,
        lm.baseZ + Math.cos(t * 2.4 + lm.phase) * 0.07,
      );
    }

    // Gentle glowing coal pulse across all braziers & bridge seams
    emberMat.emissiveIntensity =
      1.35 + 0.22 * Math.sin(t * 3.4) + 0.1 * Math.sin(t * 7.9);
  };

  const disposeLevelEnv = (): void => {
    if (disposed) return;
    disposed = true;
    arenaRoot.remove(mistInst);
    arenaRoot.remove(flameInst);
    arenaRoot.remove(sparkInst);
    mistGeo.dispose();
    mistMat.dispose();
    mistTex?.dispose();
    flameGeo.dispose();
    flameMat.dispose();
    sparkGeo.dispose();
    sparkMat.dispose();
  };

  // Initialize instance matrices at t = 0 before first frame
  updateLevelEnv(0, 0);

  arenaRoot.userData.updateLevelEnv = updateLevelEnv;
  arenaRoot.userData.disposeLevelEnv = disposeLevelEnv;
}

/**
 * Builds the complete Level 2 (Shattered Causeway) Tolkien-inspired environment:
 * - Displaced 48x48 chasm floor & jagged outer gorge cliffs (pbr.granite)
 * - 4 suspended stone viaduct spans + Central Bridge Island (pbr.warRoad, pbr.ashlar, subtle amber-iron braziers)
 * - Western & Eastern cliff abutments, curtain wall, 2 Gondorian stone gatehouses, 2 Orc breach gates
 * - Ruined watchtowers, jagged perimeter monoliths & sparse instanced rim conifers
 * - Grounded chasm mist drift & swaying brazier firelight animations (updateLevelEnv / disposeLevelEnv)
 * Merged per material (~14 draw calls total).
 */
export function buildLevel2ShatteredCauseway(
  arenaRoot: THREE.Group,
  levelCfg: LevelConfig,
  pbr: PbrMaterialSet,
): void {
  const buckets: GeometryBuckets = {
    warRoad: [],
    ashlar: [],
    granite: [],
    slateRoof: [],
    orcIron: [],
    charredTimber: [],
    banner: [],
    emberGlow: [],
  };
  const lightMounts: BrazierLightMount[] = [];
  const brazierMounts: BrazierMount[] = [];

  // 1. Displaced 48x48 chasm floor & perimeter gorge cliffs (1 draw call)
  buildChasmFloorAndGorgeCliffs(arenaRoot, pbr);

  // 2. 4 Suspended stone viaduct spans + Central Bridge Island
  addViaductSpansAndCentralIsland(buckets, brazierMounts);

  // 3. Western & Eastern cliff abutments, East curtain wall & Tolkien gates
  addAbutmentsAndEastCurtainWall(buckets);
  addGondorianGatehouse(buckets, 18.5, -6.5, 0.84, lightMounts, brazierMounts, arenaRoot);
  addGondorianGatehouse(buckets, 18.5, 6.5, 0.84, lightMounts, brazierMounts, arenaRoot);
  addOrcBreachGate(buckets, -18.9, -8.5, Math.PI * 0.5, 0.92, lightMounts, brazierMounts, arenaRoot);
  addOrcBreachGate(buckets, -18.9, 8.5, Math.PI * 0.5, 0.92, lightMounts, brazierMounts, arenaRoot);

  // 4. Ruined watchtowers & jagged chasm monoliths
  addRuinedWatchtowersAndMonoliths(buckets, levelCfg);

  // Merge all static sub-parts per PBR material (8 draw calls)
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

  flushMergedBucket(arenaRoot, buckets.warRoad, pbr.warRoad, false, true);
  flushMergedBucket(arenaRoot, buckets.ashlar, pbr.ashlar, true, true);
  flushMergedBucket(arenaRoot, buckets.granite, pbr.granite, true, true);
  flushMergedBucket(arenaRoot, buckets.slateRoof, pbr.slateRoof, true, true);
  flushMergedBucket(arenaRoot, buckets.orcIron, pbr.orcIron, true, true);
  flushMergedBucket(arenaRoot, buckets.charredTimber, pbr.charredTimber, true, true);
  flushMergedBucket(arenaRoot, buckets.banner, bannerMat, true, true);
  flushMergedBucket(arenaRoot, buckets.emberGlow, emberMat, false, false);

  // 5. Sparse instanced gnarled conifers along outer gorge ledges (2 draw calls)
  addSparseRimConifers(arenaRoot, levelCfg, pbr);

  // 6. Grounded chasm abyss mist drift & swaying brazier firelight (3 draw calls)
  setupLevel2EnvAnimations(arenaRoot, emberMat, lightMounts, brazierMounts);
}
