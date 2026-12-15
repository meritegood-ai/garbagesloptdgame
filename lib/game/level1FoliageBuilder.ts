import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PbrMaterialSet } from './pbrMaterialFactory';
import type { LevelConfig } from './types';

interface Vec2 {
  x: number;
  z: number;
}

interface TreePlacement {
  x: number;
  z: number;
  scale: number;
  yaw: number;
  tiltX: number;
  tiltZ: number;
  colorHex: number;
}

interface RockPlacement {
  x: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  yaw: number;
  tiltX: number;
  tiltZ: number;
  colorHex: number;
}

interface GrassPlacement {
  x: number;
  z: number;
  scale: number;
  yaw: number;
  colorHex: number;
}

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function hash3(x: number, y: number, z: number): number {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

function fbm3(x: number, y: number, z: number): number {
  const a = Math.sin(x * 2.1 + y * 1.7 + z * 2.5);
  const b = Math.sin(x * 4.7 - y * 3.3 + z * 4.1) * 0.5;
  const c = Math.cos(x * 8.3 + y * 6.9 - z * 7.7) * 0.25;
  return (a + b + c) / 1.75;
}

function prepPart(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  if (!nonIndexed.attributes.uv) {
    const count = nonIndexed.attributes.position.count;
    nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (nonIndexed !== geo) {
    geo.dispose();
  }
  return nonIndexed;
}

function mergeAndDispose(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared = parts.map((p) => prepPart(p));
  const merged = mergeGeometries(prepared, false);
  for (const p of prepared) {
    p.dispose();
  }
  if (!merged) {
    return new THREE.BoxGeometry(0.5, 0.5, 0.5);
  }
  merged.computeVertexNormals();
  return merged;
}

function perturbGeometry(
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

/**
 * Multi-tiered gnarled woodland conifer:
 * - Tapered crooked trunk + flared buttress roots (extending to y = -0.35) + lower deadwood stubs
 * - 4 irregular scalloped foliage tiers + flanking bough clusters merged into 1 canopy geometry
 */
function buildConiferGeometries(): {
  trunk: THREE.BufferGeometry;
  canopy: THREE.BufferGeometry;
} {
  const trunkParts: THREE.BufferGeometry[] = [];

  // Root flare buttresses anchored below y = 0 for clean hillside seating
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + 0.35;
    const root = new THREE.CylinderGeometry(0.06, 0.19, 0.78, 4, 1, true);
    root.rotateZ(0.48);
    root.rotateY(ang);
    root.translate(Math.cos(ang) * 0.14, 0.0, Math.sin(ang) * 0.14);
    trunkParts.push(root);
  }

  // Lower, mid, and upper crooked trunk segments
  const lower = new THREE.CylinderGeometry(0.16, 0.27, 1.45, 5, 2, true);
  lower.rotateZ(0.04);
  lower.translate(0, 0.48, 0);
  perturbGeometry(lower, (x, y, z) => {
    const n = fbm3(x * 3, y * 2, z * 3) * 0.028;
    return [n, 0, n * 0.8];
  });
  trunkParts.push(lower);

  const mid = new THREE.CylinderGeometry(0.1, 0.16, 1.35, 5, 1, true);
  mid.rotateZ(-0.05);
  mid.rotateX(0.03);
  mid.translate(0.04, 1.72, -0.02);
  trunkParts.push(mid);

  const top = new THREE.CylinderGeometry(0.035, 0.1, 1.25, 4, 1, true);
  top.rotateZ(0.03);
  top.translate(0.01, 2.92, 0.01);
  trunkParts.push(top);

  // Lower gnarled deadwood branch stubs beneath lowest canopy tier
  const stubAngles = [0.6, 2.5, 4.4];
  stubAngles.forEach((ang, idx) => {
    const stub = new THREE.CylinderGeometry(0.02, 0.05, 0.58, 4, 1);
    stub.rotateZ(1.05 + idx * 0.08);
    stub.rotateY(ang);
    stub.translate(Math.cos(ang) * 0.28, 0.88 + idx * 0.18, Math.sin(ang) * 0.28);
    trunkParts.push(stub);
  });

  // 4 irregular stacked foliage tiers (no smooth single-cone silhouette)
  const canopyParts: THREE.BufferGeometry[] = [];
  const tiers: Array<{
    y: number;
    r: number;
    h: number;
    xOff: number;
    zOff: number;
    tiltX: number;
    tiltZ: number;
    lobes: number;
  }> = [
    { y: 1.62, r: 1.38, h: 1.32, xOff: 0.05, zOff: -0.03, tiltX: 0.04, tiltZ: -0.04, lobes: 5 },
    { y: 2.34, r: 1.14, h: 1.24, xOff: -0.06, zOff: 0.04, tiltX: -0.03, tiltZ: 0.05, lobes: 5 },
    { y: 3.04, r: 0.86, h: 1.14, xOff: 0.04, zOff: 0.03, tiltX: 0.03, tiltZ: 0.03, lobes: 4 },
    { y: 3.72, r: 0.56, h: 1.12, xOff: -0.02, zOff: -0.02, tiltX: -0.04, tiltZ: -0.02, lobes: 4 },
  ];

  tiers.forEach((tier, tIdx) => {
    const radialSegs = tIdx < 2 ? 7 : 6;
    const cone = new THREE.ConeGeometry(tier.r, tier.h, radialSegs, 1);
    perturbGeometry(cone, (x, y, z) => {
      const radial = Math.hypot(x, z);
      const tNorm = THREE.MathUtils.clamp((y + tier.h * 0.5) / tier.h, 0, 1);
      if (radial < 0.01) {
        return [0.03 * (tIdx % 2 === 0 ? 1 : -1), 0, 0.02];
      }
      const theta = Math.atan2(z, x);
      const boughWave = Math.sin(theta * tier.lobes + tIdx * 1.45);
      const secondaryWave = Math.cos(theta * (tier.lobes + 2) - tIdx * 0.9) * 0.45;
      const lobeFactor = boughWave + secondaryWave;
      const radialPush = lobeFactor * 0.19 * tier.r * (1 - tNorm * 0.55);
      const dirX = x / radial;
      const dirZ = z / radial;
      // Heavy outer bough tips droop downward
      const droopY = (lobeFactor > 0 ? -0.18 * lobeFactor : 0.06) * (1 - tNorm) + fbm3(x, y, z) * 0.08;
      return [dirX * radialPush, droopY, dirZ * radialPush];
    });
    cone.rotateX(tier.tiltX);
    cone.rotateZ(tier.tiltZ);
    cone.translate(tier.xOff, tier.y, tier.zOff);
    canopyParts.push(cone);

    // Subsidiary asymmetric bough clusters breaking up each tier's outline
    if (tIdx < 3) {
      const subCount = tIdx === 0 ? 3 : 2;
      for (let b = 0; b < subCount; b++) {
        const ang = (b / subCount) * Math.PI * 2 + tIdx * 1.15;
        const sub = new THREE.ConeGeometry(tier.r * 0.44, tier.h * 0.58, 5, 1);
        perturbGeometry(sub, (x, y, z) => [
          fbm3(x * 2, y * 2, z * 2) * 0.07,
          fbm3(z * 2, x * 2, y * 2) * 0.05,
          fbm3(y * 2, z * 2, x * 2) * 0.07,
        ]);
        sub.rotateZ(-0.42);
        sub.rotateY(ang);
        sub.translate(
          tier.xOff + Math.cos(ang) * tier.r * 0.48,
          tier.y - tier.h * 0.18,
          tier.zOff + Math.sin(ang) * tier.r * 0.48,
        );
        canopyParts.push(sub);
      }
    }
  });

  return {
    trunk: mergeAndDispose(trunkParts),
    canopy: mergeAndDispose(canopyParts),
  };
}

/**
 * Windswept valley oak:
 * - Gnarled flared root base + crooked trunk + 4 diverging boughs merged into 1 trunk geometry
 * - 8 clustered irregular organic canopy lobes merged into 1 windswept canopy geometry
 */
function buildOakGeometries(): {
  trunk: THREE.BufferGeometry;
  canopy: THREE.BufferGeometry;
} {
  const trunkParts: THREE.BufferGeometry[] = [];

  // Flared root buttresses extending below y = 0
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + 0.5;
    const root = new THREE.CylinderGeometry(0.09, 0.26, 0.85, 4, 1, true);
    root.rotateZ(0.58);
    root.rotateY(ang);
    root.translate(Math.cos(ang) * 0.22, -0.02, Math.sin(ang) * 0.22);
    trunkParts.push(root);
  }

  // Main gnarled bole with windward lean
  const bole = new THREE.CylinderGeometry(0.24, 0.39, 1.55, 6, 2, true);
  bole.rotateZ(-0.09);
  bole.rotateX(0.04);
  bole.translate(0.06, 0.52, 0);
  perturbGeometry(bole, (x, y, z) => {
    const twist = fbm3(x * 2.5, y * 2.2, z * 2.5) * 0.045;
    return [twist, 0, -twist * 0.7];
  });
  trunkParts.push(bole);

  // Diverging upper limbs
  const boughs: Array<{ ang: number; tilt: number; len: number; yStart: number; rBot: number }> = [
    { ang: 0.25, tilt: 0.68, len: 1.35, yStart: 1.15, rBot: 0.17 },
    { ang: 1.85, tilt: 0.74, len: 1.28, yStart: 1.18, rBot: 0.15 },
    { ang: 3.45, tilt: 0.62, len: 1.22, yStart: 1.22, rBot: 0.15 },
    { ang: 4.95, tilt: 0.78, len: 1.4, yStart: 1.12, rBot: 0.16 },
  ];

  const canopyParts: THREE.BufferGeometry[] = [];

  boughs.forEach((b, idx) => {
    const limb = new THREE.CylinderGeometry(0.075, b.rBot, b.len, 5, 1, true);
    limb.rotateZ(-b.tilt);
    limb.rotateY(b.ang);
    const tipX = 0.1 + Math.cos(b.ang) * Math.sin(b.tilt) * b.len * 0.52;
    const tipY = b.yStart + Math.cos(b.tilt) * b.len * 0.45;
    const tipZ = Math.sin(b.ang) * Math.sin(b.tilt) * b.len * 0.52;
    limb.translate(tipX, tipY, tipZ);
    trunkParts.push(limb);

    // Secondary crook branch
    const fork = new THREE.CylinderGeometry(0.04, 0.075, 0.75, 4, 1, true);
    fork.rotateZ(-b.tilt * 0.65);
    fork.rotateY(b.ang + 0.55);
    fork.translate(tipX * 1.3, tipY + 0.42, tipZ * 1.3);
    trunkParts.push(fork);

    // Organic foliage lobe over each bough
    const lobe = new THREE.IcosahedronGeometry(0.82 + (idx % 2) * 0.12, 0);
    lobe.scale(1.16, 0.68, 1.06);
    perturbGeometry(lobe, (x, y, z) => {
      const n = fbm3(x * 1.9 + idx, y * 2.1, z * 1.9 - idx);
      return [n * 0.16, n * 0.11, fbm3(z * 2, x * 2, y * 2) * 0.16];
    });
    lobe.translate(
      0.18 + Math.cos(b.ang) * 0.92,
      2.18 + (idx % 2) * 0.24,
      Math.sin(b.ang) * 0.85,
    );
    canopyParts.push(lobe);
  });

  // Upper crown & windswept leeward canopy clusters
  const crownSpecs: Array<[number, number, number, number, number, number]> = [
    [0.14, 2.78, 0.0, 1.08, 0.72, 1.02],
    [0.52, 2.52, -0.28, 0.9, 0.64, 0.85],
    [-0.48, 2.46, 0.32, 0.82, 0.65, 0.88],
    [0.85, 2.26, 0.18, 0.74, 0.58, 0.76],
  ];

  crownSpecs.forEach(([cx, cy, cz, sx, sy, sz], idx) => {
    const lobe = new THREE.IcosahedronGeometry(0.84, 0);
    lobe.scale(sx, sy, sz);
    perturbGeometry(lobe, (x, y, z) => {
      const n = fbm3(x * 2.2 + idx * 3, y * 2.2, z * 2.2);
      return [n * 0.17, n * 0.12, fbm3(z * 2.1, y * 2.1, x * 2.1 + idx) * 0.17];
    });
    lobe.translate(cx, cy, cz);
    canopyParts.push(lobe);
  });

  return {
    trunk: mergeAndDispose(trunkParts),
    canopy: mergeAndDispose(canopyParts),
  };
}

/**
 * Jagged granite/slate crag outcrop:
 * 5 interlocking tilted angular spires & fractured shelves extending below y = 0.
 */
function buildCragGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const shards: Array<{
    rTop: number;
    rBot: number;
    h: number;
    x: number;
    y: number;
    z: number;
    rotX: number;
    rotZ: number;
    rotY: number;
    sides: number;
  }> = [
    { rTop: 0.14, rBot: 0.92, h: 3.1, x: 0, y: 1.05, z: 0, rotX: 0.08, rotZ: -0.1, rotY: 0.2, sides: 5 },
    { rTop: 0.18, rBot: 0.78, h: 2.35, x: -0.68, y: 0.68, z: 0.24, rotX: 0.16, rotZ: 0.28, rotY: 1.1, sides: 5 },
    { rTop: 0.16, rBot: 0.74, h: 2.1, x: 0.66, y: 0.58, z: -0.22, rotX: -0.14, rotZ: -0.24, rotY: 2.4, sides: 5 },
    { rTop: 0.38, rBot: 0.95, h: 1.35, x: -0.24, y: 0.15, z: -0.58, rotX: -0.28, rotZ: 0.08, rotY: 0.7, sides: 5 },
    { rTop: 0.34, rBot: 0.88, h: 1.25, x: 0.34, y: 0.12, z: 0.56, rotX: 0.26, rotZ: -0.12, rotY: 1.9, sides: 5 },
  ];

  shards.forEach((s, idx) => {
    const geo = new THREE.CylinderGeometry(s.rTop, s.rBot, s.h, s.sides, idx === 0 ? 2 : 1);
    perturbGeometry(geo, (x, y, z) => {
      const strata = Math.sin(y * 4.2 + idx * 1.7) * 0.09;
      const cragNoise = fbm3(x * 2.3 + idx, y * 1.8, z * 2.3) * 0.14;
      const topShear = y > s.h * 0.25 ? (x * 0.18 - z * 0.14) : 0;
      return [strata + cragNoise, topShear, cragNoise - strata * 0.6];
    });
    geo.rotateX(s.rotX);
    geo.rotateZ(s.rotZ);
    geo.rotateY(s.rotY);
    geo.translate(s.x, s.y, s.z);
    parts.push(geo);
  });

  return mergeAndDispose(parts);
}

/**
 * Stratified granite cliff wall monolith flanking the pass (anchored down to y = -1.8).
 */
function buildCliffWallGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const columns: Array<[number, number, number, number, number, number, number]> = [
    // [rTop, rBot, h, x, y, z, scaleX]
    [0.95, 1.75, 6.2, 0.0, 1.3, 0.0, 1.45],
    [0.75, 1.55, 5.1, -1.65, 0.85, 0.25, 1.25],
    [0.8, 1.5, 4.8, 1.65, 0.75, -0.2, 1.25],
    [1.1, 1.85, 2.9, -0.5, -0.2, 0.95, 1.5],
    [1.0, 1.75, 2.7, 0.8, -0.3, -0.85, 1.4],
  ];

  columns.forEach(([rTop, rBot, h, x, y, z, sx], idx) => {
    const col = new THREE.CylinderGeometry(rTop, rBot, h, 5, 2);
    col.scale(sx, 1, 0.92);
    perturbGeometry(col, (vx, vy, vz) => {
      const ledge = Math.sin(vy * 3.1 + idx) * 0.16;
      const jitter = fbm3(vx * 1.4 + idx, vy * 1.2, vz * 1.4) * 0.24;
      return [ledge + jitter, jitter * 0.45, jitter - ledge * 0.5];
    });
    col.rotateY(idx * 0.55);
    col.translate(x, y, z);
    parts.push(col);
  });

  // Summit jagged teeth
  for (let i = -1; i <= 1; i++) {
    const tooth = new THREE.ConeGeometry(0.75, 1.9, 4, 1);
    perturbGeometry(tooth, (vx, vy, vz) => [
      fbm3(vx * 2, vy * 2, vz * 2) * 0.14,
      0,
      fbm3(vz * 2, vx * 2, vy * 2) * 0.14,
    ]);
    tooth.rotateZ(i * 0.15);
    tooth.translate(i * 1.25, 4.2 - Math.abs(i) * 0.45, (i % 2) * 0.25);
    parts.push(tooth);
  }

  return mergeAndDispose(parts);
}

/**
 * Mossy trailside boulder cluster (main weathered granite block + 2 wedged companion stones).
 */
function buildBoulderGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const main = new THREE.DodecahedronGeometry(0.68, 0);
  main.scale(1.24, 0.76, 1.04);
  perturbGeometry(main, (x, y, z) => {
    const n = fbm3(x * 2.5, y * 2.5, z * 2.5) * 0.14;
    const flattenBottom = y < -0.22 ? (-0.22 - y) * 0.45 : 0;
    return [n, flattenBottom + n * 0.5, -n * 0.8];
  });
  main.translate(0, 0.22, 0);
  parts.push(main);

  const sideA = new THREE.DodecahedronGeometry(0.36, 0);
  sideA.scale(1.15, 0.72, 0.95);
  perturbGeometry(sideA, (x, y, z) => [
    fbm3(x * 3, y * 3, z * 3) * 0.07,
    0,
    fbm3(z * 3, x * 3, y * 3) * 0.07,
  ]);
  sideA.translate(0.62, 0.08, 0.3);
  parts.push(sideA);

  const sideB = new THREE.IcosahedronGeometry(0.26, 0);
  sideB.scale(1.1, 0.68, 1.0);
  sideB.translate(-0.56, 0.05, -0.32);
  parts.push(sideB);

  return mergeAndDispose(parts);
}

/**
 * Organic fanned grass tuft (6 curved/tilted tapered blades rooted below y = 0).
 */
function buildGrassTuftGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const bladeCount = 5;
  for (let i = 0; i < bladeCount; i++) {
    const ang = (i / bladeCount) * Math.PI * 2 + (i % 2) * 0.22;
    const h = 0.34 + (i % 3) * 0.085;
    const blade = new THREE.ConeGeometry(0.052, h, 3, 1, true);
    // Subtle bend along upper tip
    perturbGeometry(blade, (x, y, _z) => {
      const t = THREE.MathUtils.clamp((y + h * 0.5) / h, 0, 1);
      return [t * t * 0.09, 0, 0];
    });
    blade.rotateZ(-0.22 - (i % 3) * 0.1);
    blade.rotateY(ang);
    blade.translate(Math.cos(ang) * 0.07, h * 0.38 - 0.04, Math.sin(ang) * 0.07);
    parts.push(blade);
  }
  return mergeAndDispose(parts);
}

function distToSegmentXZ(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = THREE.MathUtils.clamp(((px - ax) * vx + (pz - az) * vz) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * vx), pz - (az + t * vz));
}

function isInSouthCameraSightline(x: number, z: number): boolean {
  // Default camera sits around (0.4, 22.3, 19.6) looking north toward (0.4, 0, -0.4).
  // Keep the southern foreground corridor free of tall trees, crags, and cliff walls.
  return z > 12.2 && z < 27.5 && Math.abs(x) < 17.5;
}

function sampleSeatedY(
  x: number,
  z: number,
  footprintRadius: number,
  skirtDepth: number,
  sampleHeight: (x: number, z: number) => number,
): number {
  const hCenter = sampleHeight(x, z);
  if (footprintRadius <= 0.05) {
    return hCenter - 0.02;
  }
  const hMin = Math.min(
    hCenter,
    sampleHeight(x + footprintRadius, z),
    sampleHeight(x - footprintRadius, z),
    sampleHeight(x, z + footprintRadius),
    sampleHeight(x, z - footprintRadius),
  );
  // Anchor base below the lowest downhill sample so no edge ever floats on steep ridges
  return Math.min(hCenter, hMin + skirtDepth * 0.35) - 0.04;
}

export function buildLevel1FoliageAndCrags(
  arenaRoot: THREE.Group,
  levelCfg: LevelConfig,
  pbr: PbrMaterialSet,
  sampleHeight: (x: number, z: number) => number,
): void {
  const rand = createSeededRandom(18471);

  // Collect clearance targets from LevelConfig
  const pads = levelCfg.pads.map((p) => p.position);
  const allWaypoints: Vec2[] = [];
  const groundSegments: Array<{ a: Vec2; b: Vec2 }> = [];

  for (const [laneId, pts] of Object.entries(levelCfg.lanes)) {
    if (!pts || pts.length === 0) continue;
    for (const pt of pts) {
      allWaypoints.push({ x: pt.x, z: pt.z });
    }
    const isAerial = laneId.toLowerCase().includes('aerial') || pts[0].y > 1.8;
    if (!isAerial) {
      for (let i = 0; i < pts.length - 1; i++) {
        groundSegments.push({
          a: { x: pts[i].x, z: pts[i].z },
          b: { x: pts[i + 1].x, z: pts[i + 1].z },
        });
      }
    }
  }

  // Gate & landmark exclusion spots (West gate, North gate, East Citadel gate, cottages)
  const landmarkExclusions: Array<{ x: number; z: number; r: number }> = [
    { x: -19.2, z: -3.0, r: 4.2 }, // West Enemy Gate
    { x: 4.2, z: -14.2, r: 4.2 }, // North Flank Gate
    { x: 18.6, z: 1.0, r: 4.6 }, // East Citadel Gate
    { x: -7.5, z: -9.2, r: 3.1 }, // NW Cottage
    { x: 6.5, z: -9.5, r: 3.1 }, // NE Cottage
    { x: -6.0, z: 9.8, r: 3.1 }, // SW Cottage
  ];

  const isClearOfPlayArea = (x: number, z: number, padClear: number, roadClear: number): boolean => {
    for (const p of pads) {
      if (Math.hypot(x - p.x, z - p.z) <= padClear) return false;
    }
    for (const wp of allWaypoints) {
      if (Math.hypot(x - wp.x, z - wp.z) <= roadClear) return false;
    }
    for (const seg of groundSegments) {
      if (distToSegmentXZ(x, z, seg.a.x, seg.a.z, seg.b.x, seg.b.z) <= roadClear) return false;
    }
    for (const lm of landmarkExclusions) {
      if (Math.hypot(x - lm.x, z - lm.z) <= lm.r) return false;
    }
    // Keep clear of the western stream channel (center at x = -10.5 + z * 0.22 approx)
    const streamCenterX = -10.5 - z * 0.22;
    if (Math.abs(x - streamCenterX) < 1.9 && Math.abs(z) < 22) return false;
    return true;
  };

  const occupiedTrees: Array<{ x: number; z: number; r: number }> = [];
  const isClearOfTrees = (x: number, z: number, minDist: number): boolean => {
    for (const t of occupiedTrees) {
      if (Math.hypot(x - t.x, z - t.z) < t.r + minDist) return false;
    }
    return true;
  };

  // 1. Cliff Walls Flanking the Pass (North rim, West ravine jaws, East flanks)
  const cliffZones: Array<{ x: number; z: number; yaw: number; sx: number; sy: number; sz: number }> = [
    // North pass ridge wall (split around North Gate at x = 4.2, z = -14.2)
    { x: -24.5, z: -17.5, yaw: 0.35, sx: 1.35, sy: 1.15, sz: 1.1 },
    { x: -18.5, z: -18.2, yaw: 0.12, sx: 1.4, sy: 1.25, sz: 1.1 },
    { x: -12.0, z: -18.6, yaw: -0.08, sx: 1.45, sy: 1.2, sz: 1.05 },
    { x: -4.8, z: -18.8, yaw: 0.06, sx: 1.35, sy: 1.15, sz: 1.05 },
    { x: 11.2, z: -18.4, yaw: -0.1, sx: 1.4, sy: 1.2, sz: 1.05 },
    { x: 17.8, z: -17.8, yaw: -0.22, sx: 1.45, sy: 1.25, sz: 1.1 },
    { x: 24.0, z: -16.8, yaw: -0.45, sx: 1.3, sy: 1.1, sz: 1.05 },
    // West ravine jaws (north & south of West Gate at x = -19.2, z = -3.0)
    { x: -23.8, z: -11.5, yaw: 1.45, sx: 1.25, sy: 1.1, sz: 1.05 },
    { x: -23.2, z: 3.5, yaw: 1.65, sx: 1.2, sy: 1.05, sz: 1.05 },
    { x: -23.6, z: 10.5, yaw: 1.42, sx: 1.3, sy: 1.1, sz: 1.05 },
    // East citadel flanks (north & south of East Gate at x = 18.6, z = 1.0)
    { x: 24.2, z: -10.5, yaw: -1.48, sx: 1.25, sy: 1.12, sz: 1.05 },
    { x: 24.4, z: -4.8, yaw: -1.62, sx: 1.15, sy: 1.0, sz: 1.0 },
    { x: 24.2, z: 7.2, yaw: -1.42, sx: 1.2, sy: 1.05, sz: 1.0 },
    { x: 22.8, z: 13.5, yaw: -1.1, sx: 1.25, sy: 1.0, sz: 1.0 },
    // Southwest outer corner flank (outside south sightline corridor)
    { x: -22.2, z: 16.5, yaw: 0.95, sx: 1.25, sy: 0.95, sz: 1.0 },
  ];

  const cliffPlacements: RockPlacement[] = [];
  for (const cz of cliffZones) {
    if (!isClearOfPlayArea(cz.x, cz.z, 3.8, 4.0) || isInSouthCameraSightline(cz.x, cz.z)) continue;
    cliffPlacements.push({
      x: cz.x,
      z: cz.z,
      sx: cz.sx,
      sy: cz.sy,
      sz: cz.sz,
      yaw: cz.yaw,
      tiltX: (rand() - 0.5) * 0.08,
      tiltZ: (rand() - 0.5) * 0.08,
      colorHex: rand() > 0.5 ? 0xf2f4f0 : 0xe4e9ec,
    });
    occupiedTrees.push({ x: cz.x, z: cz.z, r: 2.3 });
  }

  // 2. Jagged Granite/Slate Crag Outcrops along pass ridges & upper hills
  const cragPlacements: RockPlacement[] = [];
  const cragAnchorSeeds: Array<[number, number, number]> = [
    [-21.8, -14.8, 1.15],
    [-15.2, -16.2, 1.05],
    [-8.2, -16.8, 1.1],
    [-1.2, -17.2, 1.0],
    [8.8, -16.6, 1.08],
    [14.8, -15.8, 1.12],
    [21.6, -13.8, 1.15],
    [-21.5, -7.8, 0.95],
    [-21.6, 0.8, 0.92],
    [-21.4, 7.2, 1.02],
    [21.8, -7.2, 0.98],
    [22.0, 4.8, 0.95],
    [21.4, 11.2, 1.05],
    [-20.5, 14.2, 1.0],
    [19.5, 14.6, 0.98],
    // Outer ridge crags
    [-31.0, -24.0, 1.45],
    [-20.0, -25.5, 1.55],
    [-6.0, -26.0, 1.6],
    [9.5, -25.0, 1.5],
    [24.0, -23.5, 1.45],
    [-32.5, -6.0, 1.35],
    [-31.5, 10.0, 1.35],
    [31.5, -8.5, 1.35],
    [32.0, 8.5, 1.35],
    [-28.0, 22.0, 1.3],
    [27.5, 22.0, 1.3],
  ];

  for (const [ax, az, baseScale] of cragAnchorSeeds) {
    const clusterCount = 1 + (rand() > 0.45 ? 1 : 0);
    for (let k = 0; k < clusterCount; k++) {
      const cx = ax + (k === 0 ? 0 : (rand() - 0.5) * 2.8);
      const cz = az + (k === 0 ? 0 : (rand() - 0.5) * 2.8);
      if (!isClearOfPlayArea(cx, cz, 3.6, 3.9) || isInSouthCameraSightline(cx, cz)) continue;
      if (!isClearOfTrees(cx, cz, 1.1)) continue;
      const sc = baseScale * (k === 0 ? 1.0 : 0.68 + rand() * 0.25);
      cragPlacements.push({
        x: cx,
        z: cz,
        sx: sc * (0.9 + rand() * 0.3),
        sy: sc * (0.95 + rand() * 0.35),
        sz: sc * (0.9 + rand() * 0.3),
        yaw: rand() * Math.PI * 2,
        tiltX: (rand() - 0.5) * 0.14,
        tiltZ: (rand() - 0.5) * 0.14,
        colorHex: rand() > 0.6 ? 0xe3eadf : rand() > 0.3 ? 0xf2f4f5 : 0xd9e0e6,
      });
      occupiedTrees.push({ x: cx, z: cz, r: 1.25 * sc });
    }
  }

  // 3. Organic Woodland Conifer & Valley Oak Groves (|x| > 20 or |z| > 14, plus outer valley slopes)
  const coniferPlacements: TreePlacement[] = [];
  const oakPlacements: TreePlacement[] = [];

  const groveCenters: Array<{ x: number; z: number; radius: number; count: number; oakRatio: number }> = [
    // North & NW/NE ridge groves
    { x: -27, z: -20, radius: 6.5, count: 9, oakRatio: 0.25 },
    { x: -16, z: -21, radius: 5.5, count: 8, oakRatio: 0.3 },
    { x: -5, z: -22, radius: 5.5, count: 7, oakRatio: 0.25 },
    { x: 12, z: -21, radius: 5.8, count: 8, oakRatio: 0.3 },
    { x: 25, z: -19, radius: 6.2, count: 9, oakRatio: 0.25 },
    // Deep northern slopes
    { x: -34, z: -31, radius: 8.5, count: 8, oakRatio: 0.15 },
    { x: -12, z: -32, radius: 8.5, count: 8, oakRatio: 0.15 },
    { x: 14, z: -31, radius: 8.5, count: 8, oakRatio: 0.15 },
    { x: 35, z: -29, radius: 8.0, count: 7, oakRatio: 0.15 },
    // West valley slopes
    { x: -25, z: -10, radius: 4.5, count: 6, oakRatio: 0.45 },
    { x: -26, z: 5, radius: 4.8, count: 6, oakRatio: 0.45 },
    { x: -33, z: -2, radius: 7.5, count: 8, oakRatio: 0.25 },
    { x: -26, z: 16, radius: 5.5, count: 7, oakRatio: 0.4 },
    // East valley slopes
    { x: 25, z: -9, radius: 4.6, count: 6, oakRatio: 0.45 },
    { x: 26, z: 7, radius: 4.8, count: 6, oakRatio: 0.45 },
    { x: 34, z: 0, radius: 7.5, count: 8, oakRatio: 0.25 },
    { x: 25, z: 17, radius: 5.5, count: 7, oakRatio: 0.4 },
    // South outer slopes (far behind default camera so 360° orbit feels forested with zero sightline block)
    { x: -22, z: 26, radius: 6.0, count: 6, oakRatio: 0.45 },
    { x: 22, z: 26, radius: 6.0, count: 6, oakRatio: 0.45 },
    { x: -10, z: 33, radius: 6.5, count: 6, oakRatio: 0.35 },
    { x: 11, z: 33, radius: 6.5, count: 6, oakRatio: 0.35 },
  ];

  const coniferPalette = [0x243f2a, 0x2b4a30, 0x1f3725, 0x315235];
  const oakPalette = [0x3d5a32, 0x4b6837, 0x35502c, 0x586d39];

  for (const grove of groveCenters) {
    let placed = 0;
    let attempts = 0;
    while (placed < grove.count && attempts < grove.count * 8) {
      attempts++;
      const ang = rand() * Math.PI * 2;
      const dist = Math.sqrt(rand()) * grove.radius;
      const tx = grove.x + Math.cos(ang) * dist;
      const tz = grove.z + Math.sin(ang) * dist;

      // Enforce ridge / outer valley bounds (|x| > 20 or |z| > 14)
      if (Math.abs(tx) <= 20.2 && Math.abs(tz) <= 14.2) continue;
      if (isInSouthCameraSightline(tx, tz)) continue;
      if (!isClearOfPlayArea(tx, tz, 3.6, 3.9)) continue;
      if (!isClearOfTrees(tx, tz, 1.9)) continue;

      const isOak = rand() < grove.oakRatio;
      const scale = isOak ? 0.85 + rand() * 0.42 : 0.88 + rand() * 0.56;

      if (isOak) {
        oakPlacements.push({
          x: tx,
          z: tz,
          scale,
          yaw: rand() * Math.PI * 2,
          tiltX: (rand() - 0.5) * 0.07,
          tiltZ: (rand() - 0.5) * 0.07,
          colorHex: oakPalette[Math.floor(rand() * oakPalette.length)],
        });
        occupiedTrees.push({ x: tx, z: tz, r: 1.55 * scale });
      } else {
        coniferPlacements.push({
          x: tx,
          z: tz,
          scale,
          yaw: rand() * Math.PI * 2,
          tiltX: (rand() - 0.5) * 0.07,
          tiltZ: (rand() - 0.5) * 0.07,
          colorHex: coniferPalette[Math.floor(rand() * coniferPalette.length)],
        });
        occupiedTrees.push({ x: tx, z: tz, r: 1.3 * scale });
      }
      placed++;
    }
  }

  // 4. Mossy Trailside Boulders (strictly clear of pads > 3.2m and roads > 3.5m)
  const boulderPlacements: RockPlacement[] = [];
  const curatedBoulderSpots: Array<[number, number, number]> = [
    [-16.4, -7.8, 0.95],
    [-14.8, 2.2, 0.85],
    [-12.6, 8.8, 0.9],
    [-8.4, 11.4, 0.8],
    [-1.2, 11.8, 0.78],
    [4.4, 10.6, 0.85],
    [9.4, 9.8, 0.9],
    [15.4, 8.2, 0.95],
    [15.6, -5.8, 0.9],
    [12.4, -10.8, 0.95],
    [-2.4, -12.6, 0.88],
    [-15.2, -13.2, 1.0],
    [-4.8, -1.2, 0.72],
    [1.8, 6.2, 0.72],
    [19.4, -10.8, 1.05],
    [19.2, 8.8, 1.0],
    [-19.6, 7.6, 1.05],
    [-19.4, -10.4, 1.05],
  ];

  for (const [bx, bz, sc] of curatedBoulderSpots) {
    if (!isClearOfPlayArea(bx, bz, 3.45, 3.65)) continue;
    boulderPlacements.push({
      x: bx,
      z: bz,
      sx: sc * (0.9 + rand() * 0.25),
      sy: sc * (0.85 + rand() * 0.25),
      sz: sc * (0.9 + rand() * 0.25),
      yaw: rand() * Math.PI * 2,
      tiltX: (rand() - 0.5) * 0.14,
      tiltZ: (rand() - 0.5) * 0.14,
      colorHex: rand() > 0.45 ? 0xdde7d6 : 0xebeeec,
    });
  }

  // Additional scattered hillside boulders
  let extraBoulders = 0;
  let bAttempts = 0;
  while (extraBoulders < 24 && bAttempts < 240) {
    bAttempts++;
    const bx = (rand() - 0.5) * 56;
    const bz = (rand() - 0.5) * 42;
    if (!isClearOfPlayArea(bx, bz, 3.45, 3.65)) continue;
    if (!isClearOfTrees(bx, bz, 0.9)) continue;
    const isForeground = isInSouthCameraSightline(bx, bz);
    const sc = (isForeground ? 0.55 + rand() * 0.22 : 0.72 + rand() * 0.45);
    boulderPlacements.push({
      x: bx,
      z: bz,
      sx: sc * (0.9 + rand() * 0.25),
      sy: sc * (0.82 + rand() * 0.25),
      sz: sc * (0.9 + rand() * 0.25),
      yaw: rand() * Math.PI * 2,
      tiltX: (rand() - 0.5) * 0.16,
      tiltZ: (rand() - 0.5) * 0.16,
      colorHex: rand() > 0.45 ? 0xdce6d4 : 0xeaeceb,
    });
    extraBoulders++;
  }

  // 5. Scattered Grass Tufts (strictly clear of pads > 3.2m & roads > 3.5m)
  const grassPlacements: GrassPlacement[] = [];
  const grassPalette = [0x4c6b3a, 0x587640, 0x415c34, 0x647d44];
  let gAttempts = 0;
  while (grassPlacements.length < 210 && gAttempts < 1400) {
    gAttempts++;
    // Cluster 2-3 tufts near a random meadow spot
    const cx = (rand() - 0.5) * 58;
    const cz = (rand() - 0.5) * 44;
    const clusterSize = 1 + Math.floor(rand() * 3);
    for (let k = 0; k < clusterSize && grassPlacements.length < 210; k++) {
      const gx = cx + (rand() - 0.5) * 1.4;
      const gz = cz + (rand() - 0.5) * 1.4;
      if (!isClearOfPlayArea(gx, gz, 3.25, 3.55)) continue;
      grassPlacements.push({
        x: gx,
        z: gz,
        scale: 0.78 + rand() * 0.55,
        yaw: rand() * Math.PI * 2,
        colorHex: grassPalette[Math.floor(rand() * grassPalette.length)],
      });
    }
  }

  // Build geometries & InstancedMeshes (~8 draw calls total)
  const dummy = new THREE.Object3D();
  const colorTmp = new THREE.Color();

  const coniferGeo = buildConiferGeometries();
  const coniferCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.91,
    metalness: 0.02,
  });

  if (coniferPlacements.length > 0) {
    const trunkInst = new THREE.InstancedMesh(coniferGeo.trunk, pbr.charredTimber, coniferPlacements.length);
    const canopyInst = new THREE.InstancedMesh(coniferGeo.canopy, coniferCanopyMat, coniferPlacements.length);
    trunkInst.matrixAutoUpdate = false;
    canopyInst.matrixAutoUpdate = false;
    trunkInst.castShadow = false;
    trunkInst.receiveShadow = true;
    canopyInst.castShadow = true;
    canopyInst.receiveShadow = true;

    coniferPlacements.forEach((t, i) => {
      const y = sampleSeatedY(t.x, t.z, 0.5 * t.scale, 0.35 * t.scale, sampleHeight);
      dummy.position.set(t.x, y, t.z);
      dummy.rotation.set(t.tiltX, t.yaw, t.tiltZ);
      dummy.scale.set(t.scale, t.scale, t.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      canopyInst.setMatrixAt(i, dummy.matrix);
      canopyInst.setColorAt(i, colorTmp.setHex(t.colorHex));
    });

    trunkInst.instanceMatrix.needsUpdate = true;
    canopyInst.instanceMatrix.needsUpdate = true;
    if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
    trunkInst.computeBoundingSphere();
    canopyInst.computeBoundingSphere();
    arenaRoot.add(trunkInst);
    arenaRoot.add(canopyInst);
  }

  const oakGeo = buildOakGeometries();
  const oakCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.89,
    metalness: 0.02,
  });

  if (oakPlacements.length > 0) {
    const oakTrunkInst = new THREE.InstancedMesh(oakGeo.trunk, pbr.charredTimber, oakPlacements.length);
    const oakCanopyInst = new THREE.InstancedMesh(oakGeo.canopy, oakCanopyMat, oakPlacements.length);
    oakTrunkInst.matrixAutoUpdate = false;
    oakCanopyInst.matrixAutoUpdate = false;
    oakTrunkInst.castShadow = false;
    oakTrunkInst.receiveShadow = true;
    oakCanopyInst.castShadow = true;
    oakCanopyInst.receiveShadow = true;

    oakPlacements.forEach((t, i) => {
      const y = sampleSeatedY(t.x, t.z, 0.65 * t.scale, 0.35 * t.scale, sampleHeight);
      dummy.position.set(t.x, y, t.z);
      dummy.rotation.set(t.tiltX, t.yaw, t.tiltZ);
      dummy.scale.set(t.scale, t.scale, t.scale);
      dummy.updateMatrix();
      oakTrunkInst.setMatrixAt(i, dummy.matrix);
      oakCanopyInst.setMatrixAt(i, dummy.matrix);
      oakCanopyInst.setColorAt(i, colorTmp.setHex(t.colorHex));
    });

    oakTrunkInst.instanceMatrix.needsUpdate = true;
    oakCanopyInst.instanceMatrix.needsUpdate = true;
    if (oakCanopyInst.instanceColor) oakCanopyInst.instanceColor.needsUpdate = true;
    oakTrunkInst.computeBoundingSphere();
    oakCanopyInst.computeBoundingSphere();
    arenaRoot.add(oakTrunkInst);
    arenaRoot.add(oakCanopyInst);
  }

  if (cliffPlacements.length > 0) {
    const cliffGeo = buildCliffWallGeometry();
    const cliffInst = new THREE.InstancedMesh(cliffGeo, pbr.granite, cliffPlacements.length);
    cliffInst.matrixAutoUpdate = false;
    cliffInst.castShadow = false;
    cliffInst.receiveShadow = true;

    cliffPlacements.forEach((c, i) => {
      const y = sampleSeatedY(c.x, c.z, 1.8 * c.sx, 1.8 * c.sy, sampleHeight);
      dummy.position.set(c.x, y, c.z);
      dummy.rotation.set(c.tiltX, c.yaw, c.tiltZ);
      dummy.scale.set(c.sx, c.sy, c.sz);
      dummy.updateMatrix();
      cliffInst.setMatrixAt(i, dummy.matrix);
      cliffInst.setColorAt(i, colorTmp.setHex(c.colorHex));
    });

    cliffInst.instanceMatrix.needsUpdate = true;
    if (cliffInst.instanceColor) cliffInst.instanceColor.needsUpdate = true;
    cliffInst.computeBoundingSphere();
    arenaRoot.add(cliffInst);
  }

  if (cragPlacements.length > 0) {
    const cragGeo = buildCragGeometry();
    const cragInst = new THREE.InstancedMesh(cragGeo, pbr.granite, cragPlacements.length);
    cragInst.matrixAutoUpdate = false;
    cragInst.castShadow = true;
    cragInst.receiveShadow = true;

    cragPlacements.forEach((c, i) => {
      const y = sampleSeatedY(c.x, c.z, 0.9 * c.sx, 0.6 * c.sy, sampleHeight);
      dummy.position.set(c.x, y, c.z);
      dummy.rotation.set(c.tiltX, c.yaw, c.tiltZ);
      dummy.scale.set(c.sx, c.sy, c.sz);
      dummy.updateMatrix();
      cragInst.setMatrixAt(i, dummy.matrix);
      cragInst.setColorAt(i, colorTmp.setHex(c.colorHex));
    });

    cragInst.instanceMatrix.needsUpdate = true;
    if (cragInst.instanceColor) cragInst.instanceColor.needsUpdate = true;
    cragInst.computeBoundingSphere();
    arenaRoot.add(cragInst);
  }

  if (boulderPlacements.length > 0) {
    const boulderGeo = buildBoulderGeometry();
    const boulderInst = new THREE.InstancedMesh(boulderGeo, pbr.granite, boulderPlacements.length);
    boulderInst.matrixAutoUpdate = false;
    boulderInst.castShadow = true;
    boulderInst.receiveShadow = true;

    boulderPlacements.forEach((b, i) => {
      const y = sampleSeatedY(b.x, b.z, 0.55 * b.sx, 0.25 * b.sy, sampleHeight);
      dummy.position.set(b.x, y, b.z);
      dummy.rotation.set(b.tiltX, b.yaw, b.tiltZ);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.updateMatrix();
      boulderInst.setMatrixAt(i, dummy.matrix);
      boulderInst.setColorAt(i, colorTmp.setHex(b.colorHex));
    });

    boulderInst.instanceMatrix.needsUpdate = true;
    if (boulderInst.instanceColor) boulderInst.instanceColor.needsUpdate = true;
    boulderInst.computeBoundingSphere();
    arenaRoot.add(boulderInst);
  }

  if (grassPlacements.length > 0) {
    const grassGeo = buildGrassTuftGeometry();
    const grassMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.01,
    });
    const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, grassPlacements.length);
    grassInst.matrixAutoUpdate = false;
    grassInst.castShadow = false;
    grassInst.receiveShadow = true;

    grassPlacements.forEach((g, i) => {
      const y = sampleSeatedY(g.x, g.z, 0.12, 0.06 * g.scale, sampleHeight);
      dummy.position.set(g.x, y, g.z);
      dummy.rotation.set(0, g.yaw, 0);
      dummy.scale.set(g.scale, g.scale, g.scale);
      dummy.updateMatrix();
      grassInst.setMatrixAt(i, dummy.matrix);
      grassInst.setColorAt(i, colorTmp.setHex(g.colorHex));
    });

    grassInst.instanceMatrix.needsUpdate = true;
    if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
    grassInst.computeBoundingSphere();
    arenaRoot.add(grassInst);
  }
}
