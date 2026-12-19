import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildLevel1Landmarks } from './level1LandmarkBuilder';
import type { Level1LandmarkLayout } from './level1LandmarkBuilder';
import { buildLevel1TerrainAndRoads, sampleLevel1TerrainHeight } from './level1TerrainBuilder';
import type { PbrMaterialSet } from './pbrMaterialFactory';
import { LaneId, LevelConfig, Vec3Data } from './types';

const ROAD_WIDTH = 2.4;
const ROAD_HALF_WIDTH = ROAD_WIDTH * 0.5;
const PAD_RADIUS = 1.98;
const ROAD_CLEARANCE_MARGIN = 0.55;
const ROAD_CLEARANCE = ROAD_HALF_WIDTH + PAD_RADIUS + ROAD_CLEARANCE_MARGIN;
const ROAD_SEGMENTS = 240;

const _point = new THREE.Vector3();
const _position = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _quaternion = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _matrix = new THREE.Matrix4();

type LandmarkBucket = 'grass' | 'granite' | 'ashlar' | 'timber' | 'iron' | 'roof' | 'windows';
type LandmarkBuckets = Record<LandmarkBucket, THREE.BufferGeometry[]>;

function distanceSqToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lengthSq = abx * abx + abz * abz;
  const t = lengthSq > 1e-8
    ? THREE.MathUtils.clamp(((px - ax) * abx + (pz - az) * abz) / lengthSq, 0, 1)
    : 0;
  const dx = px - (ax + abx * t);
  const dz = pz - (az + abz * t);
  return dx * dx + dz * dz;
}

function distanceToPath(x: number, z: number, points: Vec3Data[] | undefined): number {
  if (!points || points.length < 2) return Infinity;
  let minSq = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    minSq = Math.min(minSq, distanceSqToSegment(x, z, a.x, a.z, b.x, b.z));
  }
  return Math.sqrt(minSq);
}

function distanceToGroundLane(x: number, z: number, levelCfg: LevelConfig): number {
  return distanceToPath(x, z, levelCfg.lanes[LaneId.BarrowBendGround]);
}

export function sampleLevel6TerrainHeight(x: number, z: number, levelCfg: LevelConfig): number {
  const terrainConfig = createLevel6TerrainConfig(levelCfg);
  return sampleLevel1TerrainHeight(x, z, terrainConfig);
}

function createLevel6TerrainConfig(levelCfg: LevelConfig): LevelConfig {
  return {
    ...levelCfg,
    lanes: {
      ...levelCfg.lanes,
      [LaneId.PrimaryGround]: levelCfg.lanes[LaneId.BarrowBendGround],
      [LaneId.NorthFlank]: [],
    },
  };
}

function makeGroundCurve(levelCfg: LevelConfig): THREE.CatmullRomCurve3 {
  const raw = levelCfg.lanes[LaneId.BarrowBendGround];
  if (!raw || raw.length < 2) {
    throw new Error('Level 6 requires at least two Barrow-Bend ground waypoints.');
  }
  return new THREE.CatmullRomCurve3(
    raw.map((point) => new THREE.Vector3(point.x, 0, point.z)),
  );
}

function validatePadClearance(levelCfg: LevelConfig, curve: THREE.CatmullRomCurve3): void {
  for (let padIndex = 0; padIndex < levelCfg.pads.length; padIndex++) {
    const pad = levelCfg.pads[padIndex];
    let minDistanceSq = Infinity;
    let previousX = 0;
    let previousZ = 0;
    for (let i = 0; i <= ROAD_SEGMENTS; i++) {
      const t = i / ROAD_SEGMENTS;
      curve.getPointAt(t, _point);
      if (i > 0) {
        minDistanceSq = Math.min(
          minDistanceSq,
          distanceSqToSegment(
            pad.position.x,
            pad.position.z,
            previousX,
            previousZ,
            _point.x,
            _point.z,
          ),
        );
      }
      previousX = _point.x;
      previousZ = _point.z;
    }
    const clearance = Math.sqrt(minDistanceSq);
    if (clearance < ROAD_CLEARANCE) {
      throw new Error(
        `Level 6 build pad "${pad.id}" is ${clearance.toFixed(2)}m from the road; ${ROAD_CLEARANCE.toFixed(2)}m is required.`,
      );
    }
  }
}

function createBuckets(): LandmarkBuckets {
  return { grass: [], granite: [], ashlar: [], timber: [], iron: [], roof: [], windows: [] };
}

function addPart(
  buckets: LandmarkBuckets,
  bucket: LandmarkBucket,
  geometry: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  scaleX = 1,
  scaleY = 1,
  scaleZ = 1,
  rotationY = 0,
  rotationZ = 0,
): void {
  let mergedGeo = geometry;
  if (geometry.index) {
    mergedGeo = geometry.toNonIndexed();
    geometry.dispose();
  }
  if (!mergedGeo.attributes.normal) mergedGeo.computeVertexNormals();
  if (!mergedGeo.attributes.uv) {
    mergedGeo.setAttribute(
      'uv',
      new THREE.BufferAttribute(new Float32Array(mergedGeo.attributes.position.count * 2), 2),
    );
  }
  for (const name of Object.keys(mergedGeo.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') {
      mergedGeo.deleteAttribute(name);
    }
  }
  _position.set(x, y, z);
  _scale.set(scaleX, scaleY, scaleZ);
  _euler.set(0, rotationY, rotationZ, 'XYZ');
  _quaternion.setFromEuler(_euler);
  _matrix.compose(_position, _quaternion, _scale);
  mergedGeo.applyMatrix4(_matrix);
  buckets[bucket].push(mergedGeo);
}

function addHillBurrow(
  buckets: LandmarkBuckets,
  sampleHeight: (x: number, z: number) => number,
  x: number,
  z: number,
  scale: number,
): void {
  const ground = sampleHeight(x, z);
  addPart(
    buckets,
    'grass',
    new THREE.SphereGeometry(2.2, 12, 8),
    x,
    ground + 1.0 * scale,
    z,
    1.45 * scale,
    0.68 * scale,
    1.2 * scale,
  );
  addPart(buckets, 'granite', new THREE.BoxGeometry(4.6, 0.55, 0.35), x, ground + 0.28, z - 1.25, 1, 1, 1);
  addPart(buckets, 'timber', new THREE.CircleGeometry(0.65 * scale, 16), x, ground + 0.75 * scale, z + 1.32 * scale, 1, 1, 1, 0);
  addPart(buckets, 'iron', new THREE.TorusGeometry(0.68 * scale, 0.075, 6, 16), x, ground + 0.75 * scale, z + 1.34 * scale);
  addPart(buckets, 'iron', new THREE.BoxGeometry(0.12, 1.25 * scale, 0.1), x, ground + 0.75 * scale, z + 1.4 * scale);
  addPart(buckets, 'windows', new THREE.CircleGeometry(0.16 * scale, 10), x - 1.0 * scale, ground + 1.25 * scale, z + 0.78 * scale);
  addPart(buckets, 'granite', new THREE.CylinderGeometry(0.16, 0.22, 0.85 * scale, 6), x + 1.0 * scale, ground + 1.6 * scale, z - 0.25 * scale);
}

function addScenery(
  buckets: LandmarkBuckets,
  levelCfg: LevelConfig,
  sampleHeight: (x: number, z: number) => number,
): void {
  addHillBurrow(buckets, sampleHeight, -5, 18, 1.0);
  addHillBurrow(buckets, sampleHeight, 5, 18, 0.9);

  const outcrops: Array<[number, number, number, number, number]> = [
    [7.6, 0, 2.4, 1.4, 2.0],
    [9.6, -0.4, 1.7, 1.0, 1.5],
    [6.4, -0.8, 1.35, 0.9, 1.1],
    [-1, 19, 1.9, 0.9, 1.4],
    [12, 18, 1.7, 0.85, 1.25],
  ];
  for (const [x, z, sx, sy, sz] of outcrops) {
    const ground = sampleHeight(x, z);
    addPart(
      buckets,
      'granite',
      new THREE.DodecahedronGeometry(1, 0),
      x,
      ground + sy * 0.42,
      z,
      sx,
      sy,
      sz,
      x * 0.17,
      z * 0.03,
    );
  }

  const trees: Array<[number, number, number]> = [
    [-31, -17, 1.0], [-24, -18, 0.9], [-12, -20, 1.15], [2, -19, 0.9],
    [15, -19, 1.0], [29, -17, 1.1], [-31, 18, 1.0], [-23, 20, 0.9],
    [26, 19, 1.1], [34, 3, 1.0], [33, -8, 0.9], [-32, 4, 1.05],
  ];
  for (let i = 0; i < trees.length; i++) {
    const [x, z, scale] = trees[i];
    if (distanceToGroundLane(x, z, levelCfg) < 5.2) continue;
    const ground = sampleHeight(x, z);
    addPart(buckets, 'timber', new THREE.CylinderGeometry(0.18, 0.28, 2.6, 6), x, ground + 1.2 * scale, z, scale, scale, scale);
    addPart(buckets, 'grass', new THREE.ConeGeometry(1.35, 3.7, 7), x, ground + 3.25 * scale, z, scale, scale, scale);
    addPart(buckets, 'grass', new THREE.ConeGeometry(1.05, 3.0, 7), x, ground + 4.25 * scale, z, scale, scale, scale);
  }

  const oaks: Array<[number, number]> = [[-34, -2], [33, 14]];
  for (const [x, z] of oaks) {
    const ground = sampleHeight(x, z);
    addPart(buckets, 'timber', new THREE.CylinderGeometry(0.35, 0.58, 3.8, 8), x, ground + 1.8, z);
    addPart(buckets, 'grass', new THREE.SphereGeometry(1, 10, 8), x, ground + 4.3, z, 2.4, 1.7, 2.1);
    addPart(buckets, 'grass', new THREE.SphereGeometry(1, 10, 8), x - 1.0, ground + 3.8, z + 0.8, 1.6, 1.2, 1.6);
  }
}

function flushBuckets(
  arenaRoot: THREE.Group,
  buckets: LandmarkBuckets,
  pbr: PbrMaterialSet,
): void {
  const windowMaterial = new THREE.MeshStandardMaterial({
    color: 0xffc06a,
    emissive: 0xb85b20,
    emissiveIntensity: 0.55,
    roughness: 0.72,
    metalness: 0.02,
  });
  const materials: Record<LandmarkBucket, THREE.Material> = {
    grass: pbr.valleyGrass,
    granite: pbr.granite,
    ashlar: pbr.ashlar,
    timber: pbr.charredTimber,
    iron: pbr.orcIron,
    roof: pbr.slateRoof,
    windows: windowMaterial,
  };
  for (const bucketName of Object.keys(buckets) as LandmarkBucket[]) {
    const geometries = buckets[bucketName];
    if (geometries.length === 0) continue;
    const merged = mergeGeometries(geometries, false);
    for (let i = 0; i < geometries.length; i++) geometries[i].dispose();
    if (!merged) {
      windowMaterial.dispose();
      throw new Error(`Could not merge Level 6 ${bucketName} landmark geometry.`);
    }
    const mesh = new THREE.Mesh(merged, materials[bucketName]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    arenaRoot.add(mesh);
  }
}

export function buildLevel6BarrowBendSwitchbacks(
  arenaRoot: THREE.Group,
  levelCfg: LevelConfig,
  pbr: PbrMaterialSet,
): void {
  const curve = makeGroundCurve(levelCfg);
  validatePadClearance(levelCfg, curve);
  const terrainConfig = createLevel6TerrainConfig(levelCfg);
  const sampleHeight = (x: number, z: number) =>
    sampleLevel1TerrainHeight(x, z, terrainConfig);

  buildLevel1TerrainAndRoads(arenaRoot, terrainConfig, pbr);
  const landmarkLayout: Level1LandmarkLayout = {
    keep: { x: 27.1, z: 4 },
    breaches: [{ x: -27.4, z: 0, rotationY: Math.PI * 0.5 }],
    cottages: [
      [-17, 15, 0],
      [17, 15, 0],
    ],
  };
  buildLevel1Landmarks(arenaRoot, pbr, sampleHeight, landmarkLayout);

  const buckets = createBuckets();
  addScenery(buckets, levelCfg, sampleHeight);
  flushBuckets(arenaRoot, buckets, pbr);
}
