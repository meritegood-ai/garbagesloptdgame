import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EnemyArchetype } from './types';

/**
 * Six-part articulated geometry set for an enemy archetype.
 * Part origins sit at their anatomical joint pivots (`(0, 0, 0)` at shoulder/hip/neck)
 * with +Z forward, +Y up, and +X character-left.
 */
export interface EnemyPartRigs {
  torso: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  armL: THREE.BufferGeometry;
  armR: THREE.BufferGeometry;
  legL: THREE.BufferGeometry;
  legR: THREE.BufferGeometry;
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

interface HumanoidArmSpec {
  shoulderX: number;
  elbowX: number;
  elbowY: number;
  elbowZ: number;
  handX: number;
  handY: number;
  handZ: number;
  rUpper: number;
  rElbow: number;
  rWrist: number;
  shoulderR: number;
}

const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scl = new THREE.Vector3();
const _segDir = new THREE.Vector3();
const _segMid = new THREE.Vector3();
const _segQuat = new THREE.Quaternion();
const _segUnitScale = new THREE.Vector3(1, 1, 1);
const _upAxis = new THREE.Vector3(0, 1, 0);

/**
 * Applies scale -> rotation -> translation directly onto a BufferGeometry in-place.
 */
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
): THREE.BufferGeometry {
  return transformGeo(
    new THREE.CylinderGeometry(rTop, rBot, h, radialSegments, 1, openEnded),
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

/**
 * Builds a tapered cylinder spanning exact 3D endpoints `(x0,y0,z0) -> (x1,y1,z1)`
 * with optional joint overlap extensions so articulated limbs never show seams.
 */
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
): THREE.BufferGeometry {
  _segDir.set(x1 - x0, y1 - y0, z1 - z0);
  const baseLen = _segDir.length();
  if (baseLen < 1e-5) {
    return cyl(rEnd, rStart, 0.01, radialSegments, { x: x0, y: y0, z: z0 }, openEnded);
  }
  _segDir.divideScalar(baseLen);
  const len = baseLen + extendStart + extendEnd;
  const cx = (x0 + x1) * 0.5 + _segDir.x * ((extendEnd - extendStart) * 0.5);
  const cy = (y0 + y1) * 0.5 + _segDir.y * ((extendEnd - extendStart) * 0.5);
  const cz = (z0 + z1) * 0.5 + _segDir.z * ((extendEnd - extendStart) * 0.5);

  const geo = new THREE.CylinderGeometry(rEnd, rStart, len, radialSegments, 1, openEnded);
  if (twistY !== 0) {
    geo.rotateY(twistY);
  }
  if (_segDir.y < -0.9999) {
    _segQuat.set(1, 0, 0, 0);
  } else {
    _segQuat.setFromUnitVectors(_upAxis, _segDir);
  }
  _segMid.set(cx, cy, cz);
  _mat4.compose(_segMid, _segQuat, _segUnitScale);
  geo.applyMatrix4(_mat4);
  return geo;
}

/**
 * Builds a cone whose base sits at `(x0,y0,z0)` and whose tip points to `(x1,y1,z1)`.
 */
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
  _mat4.compose(_segMid, _segQuat, _segUnitScale);
  geo.applyMatrix4(_mat4);
  return geo;
}

/**
 * Normalizes temporary geometries to matching non-indexed attributes, merges them into
 * one BufferGeometry, and disposes every temporary geometry afterwards.
 */
function mergePart(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized: THREE.BufferGeometry[] = [];
  try {
    for (let i = 0; i < parts.length; i++) {
      const src = parts[i];
      let g = src;
      if (src.index) {
        g = src.toNonIndexed();
        src.dispose();
      }
      if (!g.getAttribute('normal')) {
        g.computeVertexNormals();
      }
      if (!g.getAttribute('uv')) {
        const count = g.getAttribute('position').count;
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
      }
      normalized.push(g);
    }

    const merged = mergeGeometries(normalized, false);
    if (!merged) {
      throw new Error('mergeGeometries returned null while building enemy rig part');
    }
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    return merged;
  } finally {
    for (let i = 0; i < parts.length; i++) {
      parts[i].dispose();
    }
    for (let i = 0; i < normalized.length; i++) {
      normalized[i].dispose();
    }
  }
}

/**
 * Builds an articulated humanoid leg (hip cap + forward-raked thigh + back-raked shin + boot)
 * with hip socket cleanly centered at `(side * hipX, 0, 0)` and sole flush at `y = -0.24`.
 */
function buildHumanoidLeg(
  side: 1 | -1,
  hipX: number,
  legRadius: number,
  bootW: number,
  bootD: number,
  kneeZ = 0.032,
): THREE.BufferGeometry {
  const sx = side * hipX;
  const kneeY = -0.105;
  const ankleY = -0.202;
  const ankleZ = 0.004;
  return mergePart([
    segmentCyl(
      sx,
      0.025,
      0,
      sx,
      kneeY,
      kneeZ,
      legRadius,
      legRadius * 0.82,
      4,
      false,
      0,
      0.01,
      Math.PI * 0.25,
    ),
    segmentCyl(
      sx,
      kneeY,
      kneeZ,
      sx,
      ankleY,
      ankleZ,
      legRadius * 0.78,
      legRadius * 0.68,
      4,
      true,
      0.012,
      0.012,
      Math.PI * 0.25,
    ),
    box(bootW, 0.068, bootD, {
      x: sx,
      y: -0.206,
      z: ankleZ + bootD * 0.24,
    }),
  ]);
}

/**
 * Builds shoulder socket + articulated upper arm + bent forearm anchored at `(side * shoulderX, 0, 0)`.
 */
function buildHumanoidArmParts(side: 1 | -1, spec: HumanoidArmSpec): THREE.BufferGeometry[] {
  const sx = side * spec.shoulderX;
  const ex = side * spec.elbowX;
  const hx = side * spec.handX;
  return [
    // Rounded deltoid socket tucked inward into the torso shoulder
    octa(spec.shoulderR, { x: side * (spec.shoulderX - 0.015), y: 0, z: 0 }),
    segmentCyl(
      sx,
      0,
      0,
      ex,
      spec.elbowY,
      spec.elbowZ,
      spec.rUpper,
      spec.rElbow,
      4,
      true,
      0.01,
      0.015,
      Math.PI * 0.25,
    ),
    segmentCyl(
      ex,
      spec.elbowY,
      spec.elbowZ,
      hx,
      spec.handY,
      spec.handZ,
      spec.rElbow,
      spec.rWrist,
      4,
      true,
      0.015,
      0.01,
      Math.PI * 0.25,
    ),
  ];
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

/**
 * Builds a pair of three-segment articulated arachnid legs (coxa->femur knee->metatarsus->claw tip)
 * anchored into the cephalothorax with exact joint continuity and ground-flush claw tips.
 */
function buildArachnidLegPair(
  side: 1 | -1,
  legs: [ArachnidLegSpec, ArachnidLegSpec],
  xRoot: number,
  yRoot: number,
  rBase: number,
  femurSides: number,
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    const rx = side * xRoot;
    const kx = side * leg.kneeX;
    const ax = side * leg.ankleX;
    const fx = side * leg.footX;

    parts.push(
      // Rising femur from cephalothorax to high arachnid knee
      segmentCyl(
        rx,
        yRoot,
        leg.zRoot,
        kx,
        leg.kneeY,
        leg.kneeZ,
        rBase,
        rBase * 0.8,
        femurSides,
        true,
        0.02,
        0.014,
      ),
      // Steeply descending tibia/metatarsus
      segmentCyl(
        kx,
        leg.kneeY,
        leg.kneeZ,
        ax,
        leg.ankleY,
        leg.ankleZ,
        rBase * 0.78,
        rBase * 0.56,
        3,
        true,
        0.014,
        0.012,
      ),
      // Splayed tarsus claw tip planting onto the ground
      segmentCone(
        ax,
        leg.ankleY,
        leg.ankleZ,
        fx,
        leg.footY,
        leg.footZ,
        rBase * 0.58,
        3,
        false,
        0.012,
      ),
    );
  }
  return mergePart(parts);
}

function buildGoblinSkirmisherRig(): EnemyPartRigs {
  const torso = mergePart([
    // Hunched ribcage widened at upper shoulders for seamless socket overlap
    cyl(0.16, 0.18, 0.34, 5, { y: 0.04, z: 0.01, rx: 0.18 }),
    // Leather collar bridging shoulder sockets
    box(0.32, 0.08, 0.18, { y: 0.13, z: 0.01 }),
    // Tattered loincloth skirt covering hip sockets
    cyl(0.155, 0.21, 0.16, 4, { y: -0.17, z: 0, ry: Math.PI * 0.25 }),
    // Jagged dorsal spine crest
    cone(0.065, 0.19, 4, { y: 0.14, z: -0.12, rx: -0.75 }),
  ]);

  const head = mergePart([
    // Neck plug anchored at (0, 0, 0)
    cyl(0.075, 0.095, 0.08, 4, { y: -0.01, z: -0.01, ry: Math.PI * 0.25 }, true),
    // Wiry goblin skull
    ico(0.135, { y: 0.08, z: 0.03 }),
    // Forward snout
    cone(0.07, 0.15, 4, { y: 0.04, z: 0.17, rx: Math.PI * 0.52 }),
    // Rusty iron skullcap
    cone(0.135, 0.1, 5, { y: 0.19, z: 0.01, rx: -0.14 }),
    // Pointed swept-back goblin ears
    cone(0.042, 0.22, 4, { x: 0.15, y: 0.12, z: -0.02, rz: -1.15, ry: -0.35 }),
    cone(0.042, 0.22, 4, { x: -0.15, y: 0.12, z: -0.02, rz: 1.15, ry: 0.35 }),
  ]);

  const armSpec: HumanoidArmSpec = {
    shoulderX: 0.17,
    elbowX: 0.2,
    elbowY: -0.13,
    elbowZ: -0.015,
    handX: 0.21,
    handY: -0.2,
    handZ: 0.075,
    rUpper: 0.05,
    rElbow: 0.044,
    rWrist: 0.038,
    shoulderR: 0.055,
  };

  // Left arm + jagged goblin spear oriented along forearm thrust
  const armL = mergePart([
    ...buildHumanoidArmParts(1, armSpec),
    segmentCyl(0.21, -0.22, -0.14, 0.21, -0.12, 0.44, 0.024, 0.022, 3, false),
    segmentCone(0.21, -0.12, 0.43, 0.21, -0.08, 0.66, 0.058, 4, false, 0.01),
  ]);

  // Right arm + notched goblin dagger
  const armR = mergePart([
    ...buildHumanoidArmParts(-1, armSpec),
    box(0.038, 0.038, 0.11, { x: -0.21, y: -0.2, z: 0.1 }),
    segmentCone(-0.21, -0.2, 0.14, -0.21, -0.16, 0.38, 0.048, 3, false),
  ]);

  const legL = buildHumanoidLeg(1, 0.105, 0.06, 0.1, 0.16, 0.032);
  const legR = buildHumanoidLeg(-1, 0.105, 0.06, 0.1, 0.16, 0.032);

  return { torso, head, armL, armR, legL, legR };
}

function buildIroncladOrcRig(): EnemyPartRigs {
  const torso = mergePart([
    // Broad armored Uruk breastplate
    cyl(0.23, 0.185, 0.44, 5, { y: 0.02, z: 0.01, rx: 0.06 }),
    // Iron waist tassets
    box(0.36, 0.14, 0.25, { y: -0.2, z: 0 }),
    // Broad-shouldered spiked pauldrons overlapping arm sockets
    octa(0.145, { x: 0.25, y: 0.16, z: 0, sx: 1.15, sy: 0.82, sz: 1.05 }),
    octa(0.145, { x: -0.25, y: 0.16, z: 0, sx: 1.15, sy: 0.82, sz: 1.05 }),
    cone(0.045, 0.15, 4, { x: 0.29, y: 0.26, z: 0, rz: -0.35 }, true),
    cone(0.045, 0.15, 4, { x: -0.29, y: 0.26, z: 0, rz: 0.35 }, true),
  ]);

  const head = mergePart([
    // Armored gorget collar at neck pivot
    cyl(0.09, 0.11, 0.08, 4, { y: -0.01, z: -0.01, ry: Math.PI * 0.25 }, true),
    // Angular Orc skull & heavy jaw
    box(0.21, 0.21, 0.21, { y: 0.08, z: 0.02 }),
    // Uruk iron helm cap & nasal crest
    cone(0.175, 0.15, 4, { y: 0.22, z: 0.01, ry: Math.PI * 0.25 }),
    box(0.045, 0.11, 0.055, { y: 0.11, z: 0.135 }),
    // Twin swept helm horns
    cone(0.038, 0.17, 4, { x: 0.135, y: 0.23, z: -0.01, rz: -0.65 }),
    cone(0.038, 0.17, 4, { x: -0.135, y: 0.23, z: -0.01, rz: 0.65 }),
  ]);

  const armSpec: HumanoidArmSpec = {
    shoulderX: 0.23,
    elbowX: 0.26,
    elbowY: -0.15,
    elbowZ: -0.015,
    handX: 0.27,
    handY: -0.22,
    handZ: 0.085,
    rUpper: 0.075,
    rElbow: 0.066,
    rWrist: 0.058,
    shoulderR: 0.072,
  };

  // Left arm + notched Uruk cleaver
  const armL = mergePart([
    ...buildHumanoidArmParts(1, armSpec),
    box(0.048, 0.38, 0.125, { x: 0.27, y: -0.1, z: 0.24, rx: 0.85 }),
    cone(0.058, 0.12, 3, { x: 0.27, y: 0.05, z: 0.38, rx: 0.85 }),
  ]);

  // Right arm + spiked iron tower shield
  const armR = mergePart([
    ...buildHumanoidArmParts(-1, armSpec),
    box(0.068, 0.5, 0.33, { x: -0.33, y: -0.12, z: 0.08 }),
    cone(0.068, 0.11, 4, { x: -0.39, y: -0.12, z: 0.08, rz: Math.PI * 0.5 }, true),
    cone(0.038, 0.11, 3, { x: -0.33, y: 0.17, z: 0.08 }, true),
  ]);

  const legL = buildHumanoidLeg(1, 0.125, 0.075, 0.12, 0.18, 0.034);
  const legR = buildHumanoidLeg(-1, 0.125, 0.075, 0.12, 0.18, 0.034);

  return { torso, head, armL, armR, legL, legR };
}

function buildArmoredSiegeTrollRig(): EnemyPartRigs {
  const torso = mergePart([
    // Massive hulking siege-troll barrel chest
    cyl(0.33, 0.25, 0.54, 5, { y: 0.02, z: 0.02, rx: 0.14 }),
    // Hunched iron shoulder yoke
    box(0.56, 0.18, 0.32, { y: 0.22, z: -0.02, rx: 0.18 }),
    // Heavy plated troll pauldrons + spikes
    octa(0.17, { x: 0.34, y: 0.2, z: 0, sx: 1.2, sy: 0.9, sz: 1.1 }),
    octa(0.17, { x: -0.34, y: 0.2, z: 0, sx: 1.2, sy: 0.9, sz: 1.1 }),
    cone(0.055, 0.17, 4, { x: 0.38, y: 0.34, z: 0, rz: -0.4 }, true),
    cone(0.055, 0.17, 4, { x: -0.38, y: 0.34, z: 0, rz: 0.4 }, true),
    // Iron waist apron
    box(0.46, 0.18, 0.3, { y: -0.24, z: 0.01 }),
  ]);

  const head = mergePart([
    // Thick troll neck plug anchored at (0, 0, 0)
    cyl(0.12, 0.15, 0.1, 4, { y: -0.02, z: -0.02, ry: Math.PI * 0.25 }, true),
    // Heavy troll skull & jutting underbite jaw
    box(0.25, 0.21, 0.25, { y: 0.05, z: 0.05 }),
    box(0.21, 0.09, 0.17, { y: -0.04, z: 0.13 }),
    // Iron siege cap
    cone(0.19, 0.15, 5, { y: 0.19, z: 0.04 }),
    // Heavy upturned tusks/horns
    cone(0.04, 0.16, 3, { x: 0.14, y: 0.14, z: 0.09, rz: -0.7, rx: 0.2 }, true),
    cone(0.04, 0.16, 3, { x: -0.14, y: 0.14, z: 0.09, rz: 0.7, rx: 0.2 }, true),
  ]);

  const armSpec: HumanoidArmSpec = {
    shoulderX: 0.32,
    elbowX: 0.36,
    elbowY: -0.2,
    elbowZ: -0.02,
    handX: 0.37,
    handY: -0.28,
    handZ: 0.1,
    rUpper: 0.095,
    rElbow: 0.084,
    rWrist: 0.074,
    shoulderR: 0.095,
  };

  // Left arm + colossal siege war-maul
  const armL = mergePart([
    ...buildHumanoidArmParts(1, armSpec),
    segmentCyl(0.37, -0.35, -0.09, 0.37, -0.02, 0.44, 0.038, 0.038, 3, false),
    box(0.21, 0.21, 0.32, { x: 0.37, y: 0.04, z: 0.48, rx: 0.7 }),
    cone(0.065, 0.17, 4, { x: 0.37, y: 0.16, z: 0.36, rx: -0.88 }, true),
  ]);

  // Right arm + spiked siege buckler shield
  const armR = mergePart([
    ...buildHumanoidArmParts(-1, armSpec),
    box(0.085, 0.54, 0.4, { x: -0.43, y: -0.15, z: 0.1 }),
    cone(0.085, 0.14, 3, { x: -0.5, y: -0.15, z: 0.1, rz: Math.PI * 0.5 }, true),
    cone(0.045, 0.12, 3, { x: -0.43, y: 0.16, z: 0.1 }, true),
  ]);

  const legL = buildHumanoidLeg(1, 0.16, 0.095, 0.16, 0.22, 0.038);
  const legR = buildHumanoidLeg(-1, 0.16, 0.095, 0.16, 0.22, 0.038);

  return { torso, head, armL, armR, legL, legR };
}

function buildWraithWardedCultistRig(): EnemyPartRigs {
  const torso = mergePart([
    // Tall slender tattered robe body
    cyl(0.17, 0.27, 0.54, 6, { y: -0.02, z: 0 }),
    // High wraith-mantle shoulder collar
    cone(0.25, 0.2, 5, { y: 0.2, z: -0.01, rx: Math.PI }),
    // Tattered lower robe fins
    cone(0.075, 0.22, 3, { x: 0.18, y: -0.24, z: -0.07, rz: -0.25 }, true),
    cone(0.075, 0.22, 3, { x: -0.18, y: -0.24, z: -0.07, rz: 0.25 }, true),
    // Arcane chest talisman
    octa(0.075, { y: 0.12, z: 0.17 }),
  ]);

  const head = mergePart([
    // Hooded neck shroud at (0, 0, 0)
    cyl(0.08, 0.11, 0.08, 4, { y: -0.01, z: -0.01, ry: Math.PI * 0.25 }, true),
    // Shadowed mask face
    box(0.155, 0.19, 0.17, { y: 0.07, z: 0.03 }),
    // Tall swept cultist cowl
    cone(0.185, 0.4, 5, { y: 0.23, z: -0.02, rx: -0.28 }),
    // Twin wraith-crown spires
    cone(0.035, 0.16, 3, { x: 0.085, y: 0.24, z: 0.08, rz: -0.2 }, true),
    cone(0.035, 0.16, 3, { x: -0.085, y: 0.24, z: 0.08, rz: 0.2 }, true),
  ]);

  const armSpec: HumanoidArmSpec = {
    shoulderX: 0.19,
    elbowX: 0.22,
    elbowY: -0.14,
    elbowZ: -0.01,
    handX: 0.23,
    handY: -0.2,
    handZ: 0.08,
    rUpper: 0.055,
    rElbow: 0.06,
    rWrist: 0.066,
    shoulderR: 0.06,
  };

  // Left arm + wraith-crystal bone staff
  const armL = mergePart([
    ...buildHumanoidArmParts(1, armSpec),
    segmentCyl(0.23, -0.34, -0.02, 0.23, 0.44, 0.26, 0.024, 0.028, 4, false),
    cone(0.035, 0.18, 3, { x: 0.18, y: 0.51, z: 0.28, rz: 0.4, rx: 0.28 }, true),
    cone(0.035, 0.18, 3, { x: 0.28, y: 0.51, z: 0.28, rz: -0.4, rx: 0.28 }, true),
    octa(0.085, { x: 0.23, y: 0.56, z: 0.29 }),
  ]);

  // Right arm + cursed offhand athame blade
  const armR = mergePart([
    ...buildHumanoidArmParts(-1, armSpec),
    box(0.038, 0.038, 0.11, { x: -0.23, y: -0.2, z: 0.11 }),
    segmentCone(-0.23, -0.2, 0.15, -0.23, -0.15, 0.39, 0.042, 4, false),
  ]);

  const legL = buildHumanoidLeg(1, 0.1, 0.055, 0.09, 0.15, 0.028);
  const legR = buildHumanoidLeg(-1, 0.1, 0.055, 0.09, 0.15, 0.028);

  return { torso, head, armL, armR, legL, legR };
}

function buildDarkShamanRig(): EnemyPartRigs {
  const torso = mergePart([
    // Hunched tribal shaman coat
    cyl(0.185, 0.26, 0.5, 6, { y: 0, z: 0.01, rx: 0.12 }),
    // Dorsal bone-trophy rack crossbeam + twin spikes
    box(0.44, 0.06, 0.06, { y: 0.21, z: -0.14 }),
    cone(0.045, 0.21, 4, { x: 0.19, y: 0.31, z: -0.16, rz: -0.35, rx: -0.25 }, true),
    cone(0.045, 0.21, 4, { x: -0.19, y: 0.31, z: -0.16, rz: 0.35, rx: -0.25 }, true),
    // Shoulder bone mantle
    box(0.4, 0.095, 0.21, { y: 0.16, z: 0 }),
  ]);

  const head = mergePart([
    // Neck collar anchored at (0, 0, 0)
    cyl(0.08, 0.1, 0.08, 4, { y: -0.01, z: -0.01, ry: Math.PI * 0.25 }, true),
    // Tribal cowl + carved beast-skull mask
    cone(0.195, 0.25, 6, { y: 0.16, z: -0.01, rx: -0.18 }),
    box(0.175, 0.155, 0.19, { y: 0.06, z: 0.05 }),
    cone(0.065, 0.14, 4, { y: 0.02, z: 0.19, rx: Math.PI * 0.55 }),
    // Wide curving stag horns
    cone(0.04, 0.25, 4, { x: 0.175, y: 0.2, z: 0.02, rz: -1.0, rx: 0.15 }, true),
    cone(0.04, 0.25, 4, { x: -0.175, y: 0.2, z: 0.02, rz: 1.0, rx: 0.15 }, true),
  ]);

  const armSpec: HumanoidArmSpec = {
    shoulderX: 0.2,
    elbowX: 0.23,
    elbowY: -0.14,
    elbowZ: -0.01,
    handX: 0.24,
    handY: -0.2,
    handZ: 0.08,
    rUpper: 0.06,
    rElbow: 0.064,
    rWrist: 0.068,
    shoulderR: 0.065,
  };

  // Left arm + totemic bone staff
  const armL = mergePart([
    ...buildHumanoidArmParts(1, armSpec),
    segmentCyl(0.24, -0.34, -0.01, 0.24, 0.42, 0.24, 0.028, 0.03, 4, false),
    box(0.23, 0.05, 0.05, { x: 0.24, y: 0.34, z: 0.22 }),
    octa(0.085, { x: 0.24, y: 0.45, z: 0.25 }),
  ]);

  // Right arm + ritual claw-fetish
  const armR = mergePart([
    ...buildHumanoidArmParts(-1, armSpec),
    octa(0.068, { x: -0.24, y: -0.2, z: 0.12 }),
    segmentCone(-0.24, -0.2, 0.14, -0.24, -0.16, 0.34, 0.04, 4, false),
  ]);

  const legL = buildHumanoidLeg(1, 0.115, 0.065, 0.1, 0.16, 0.03);
  const legR = buildHumanoidLeg(-1, 0.115, 0.065, 0.1, 0.16, 0.03);

  return { torso, head, armL, armR, legL, legR };
}

function buildFellWyvernRig(): EnemyPartRigs {
  const torso = mergePart([
    // Streamlined draconic body tapering cleanly from broad chest (+Z) to slender hips (-Z)
    cyl(0.21, 0.135, 0.74, 6, { y: 0, z: 0.02, rx: Math.PI * 0.5 }),
    // Thoracic chest keel
    box(0.26, 0.21, 0.36, { y: -0.04, z: 0.15 }),
    // Swept dorsal spine crest (3 plates along spine)
    cone(0.048, 0.16, 3, { y: 0.18, z: 0.22, rx: -0.32 }, true),
    cone(0.044, 0.15, 3, { y: 0.16, z: 0.02, rx: -0.36 }, true),
    cone(0.038, 0.13, 3, { y: 0.13, z: -0.18, rx: -0.4 }, true),
    // Two-segment sinuous swept tail + diamond barbed blade
    segmentCyl(0, -0.01, -0.32, 0, 0.02, -0.78, 0.12, 0.06, 5, true),
    segmentCyl(0, 0.02, -0.77, 0, 0.01, -1.16, 0.06, 0.022, 4, true),
    octa(0.095, { y: 0.01, z: -1.2, sx: 1.4, sy: 0.32, sz: 1.6 }),
  ]);

  const head = mergePart([
    // Draconic neck bridge anchored at (0, 0, 0) overlapping back into chest
    segmentCyl(0, -0.01, -0.04, 0, 0.04, 0.16, 0.13, 0.098, 5, true),
    // Elongated wyvern skull & snout
    cone(0.145, 0.42, 5, { y: 0.05, z: 0.32, rx: Math.PI * 0.52 }),
    // Lower jaw
    box(0.115, 0.055, 0.24, { y: -0.01, z: 0.27, rx: 0.14 }),
    // Swept fell-beast horns + central brow crest
    cone(0.038, 0.25, 4, { x: 0.088, y: 0.16, z: 0.09, rx: -0.95, rz: -0.25 }, true),
    cone(0.038, 0.25, 4, { x: -0.088, y: 0.16, z: 0.09, rx: -0.95, rz: 0.25 }, true),
    cone(0.032, 0.15, 3, { y: 0.14, z: 0.14, rx: -0.85 }, true),
  ]);

  const buildWing = (side: 1 | -1): THREE.BufferGeometry =>
    mergePart([
      // Wing shoulder root anchored inside thorax at (side * 0.14, 0, 0)
      octa(0.075, { x: side * 0.14, y: 0, z: 0.01, sx: 1.25, sy: 0.75, sz: 1.2 }),
      // Inner leading wing spar (slight forward sweep & upward dihedral)
      segmentCyl(
        side * 0.13,
        0,
        0.02,
        side * 0.56,
        0.08,
        0.16,
        0.044,
        0.032,
        4,
        false,
        0.01,
        0.01,
        Math.PI * 0.25,
      ),
      // Outer swept hand-wing spar to crisp wingtip
      segmentCyl(
        side * 0.56,
        0.08,
        0.16,
        side * 1.2,
        0.03,
        -0.18,
        0.032,
        0.016,
        4,
        false,
        0.01,
        0,
        Math.PI * 0.25,
      ),
      // Mid-wing finger-spar rib separating inner and outer membrane bays
      segmentCone(side * 0.56, 0.08, 0.15, side * 0.72, -0.02, -0.34, 0.024, 3, true, 0.01),
      // Wing-wrist thumb claw
      segmentCone(side * 0.56, 0.08, 0.16, side * 0.62, 0.13, 0.28, 0.035, 3, true),
      // Cambered inner wing membrane (angled downward toward trailing edge)
      cone(0.31, 0.56, 3, {
        x: side * 0.36,
        y: 0.01,
        z: -0.14,
        rx: -Math.PI * 0.5 + 0.14,
        rz: side * 0.24,
        sx: 1.42,
        sz: 0.14,
      }),
      // Cambered outer wing membrane with airfoil twist
      cone(0.28, 0.62, 3, {
        x: side * 0.86,
        y: 0.01,
        z: -0.22,
        rx: -Math.PI * 0.5 + 0.18,
        rz: side * -0.36,
        sx: 1.38,
        sz: 0.13,
      }),
    ]);

  const armL = buildWing(1);
  const armR = buildWing(-1);

  // Tucked raptor hind legs + talons anchored at (side * 0.13, 0, 0)
  const buildTalonLeg = (side: 1 | -1): THREE.BufferGeometry =>
    mergePart([
      segmentCyl(side * 0.13, 0.01, 0, side * 0.15, -0.1, -0.08, 0.052, 0.038, 4, false, 0, 0.01, Math.PI * 0.25),
      segmentCone(side * 0.15, -0.1, -0.08, side * 0.15, -0.19, 0.05, 0.048, 4, false, 0.01),
    ]);

  const legL = buildTalonLeg(1);
  const legR = buildTalonLeg(-1);

  return { torso, head, armL, armR, legL, legR };
}

function buildSpiderRig(isBroodling: boolean): EnemyPartRigs {
  if (isBroodling) {
    const torso = mergePart([
      // Pointed hatchling abdomen
      ico(0.23, { y: 0.05, z: -0.17, sx: 0.9, sy: 0.78, sz: 1.24 }),
      // Dorsal spike
      cone(0.05, 0.16, 3, { y: 0.19, z: -0.21, rx: -0.45 }, true),
      // Cephalothorax
      octa(0.16, { y: 0.01, z: 0.15, sx: 1.0, sy: 0.74, sz: 1.1 }),
    ]);

    const head = mergePart([
      box(0.15, 0.095, 0.13, { y: 0.02, z: 0.04 }),
      cone(0.032, 0.13, 3, { x: 0.055, y: -0.02, z: 0.15, rx: 1.75 }),
      cone(0.032, 0.13, 3, { x: -0.055, y: -0.02, z: 0.15, rx: 1.75 }),
    ]);

    const frontPair: [ArachnidLegSpec, ArachnidLegSpec] = [
      {
        zRoot: 0.18,
        kneeX: 0.25,
        kneeY: 0.16,
        kneeZ: 0.28,
        ankleX: 0.37,
        ankleY: -0.08,
        ankleZ: 0.34,
        footX: 0.46,
        footY: -0.16,
        footZ: 0.4,
      },
      {
        zRoot: 0.11,
        kneeX: 0.27,
        kneeY: 0.17,
        kneeZ: 0.13,
        ankleX: 0.41,
        ankleY: -0.08,
        ankleZ: 0.15,
        footX: 0.5,
        footY: -0.16,
        footZ: 0.17,
      },
    ];
    const rearPair: [ArachnidLegSpec, ArachnidLegSpec] = [
      {
        zRoot: 0.04,
        kneeX: 0.27,
        kneeY: 0.17,
        kneeZ: -0.03,
        ankleX: 0.41,
        ankleY: -0.08,
        ankleZ: -0.06,
        footX: 0.5,
        footY: -0.16,
        footZ: -0.09,
      },
      {
        zRoot: -0.03,
        kneeX: 0.25,
        kneeY: 0.16,
        kneeZ: -0.17,
        ankleX: 0.37,
        ankleY: -0.08,
        ankleZ: -0.26,
        footX: 0.46,
        footY: -0.16,
        footZ: -0.35,
      },
    ];

    return {
      torso,
      head,
      armL: buildArachnidLegPair(1, frontPair, 0.09, 0.015, 0.03, 3),
      armR: buildArachnidLegPair(-1, frontPair, 0.09, 0.015, 0.03, 3),
      legL: buildArachnidLegPair(1, rearPair, 0.09, 0.015, 0.03, 3),
      legR: buildArachnidLegPair(-1, rearPair, 0.09, 0.015, 0.03, 3),
    };
  }

  // BroodSpider (Shelob / Mirkwood Broodmother)
  const torso = mergePart([
    // Bulbous spiked abdomen
    ico(0.35, { y: 0.08, z: -0.25, sx: 0.98, sy: 0.84, sz: 1.3 }),
    cone(0.055, 0.19, 3, { x: 0.11, y: 0.27, z: -0.23, rx: -0.35, rz: -0.2 }, true),
    cone(0.055, 0.19, 3, { x: -0.11, y: 0.27, z: -0.23, rx: -0.35, rz: 0.2 }, true),
    // Armored cephalothorax
    cyl(0.19, 0.23, 0.28, 6, { y: 0.01, z: 0.18, rx: Math.PI * 0.5 }),
    // Pedicel waist
    box(0.15, 0.13, 0.14, { y: 0.01, z: 0.01 }),
  ]);

  const head = mergePart([
    // Arachnid eye-cluster brow
    box(0.21, 0.12, 0.17, { y: 0.02, z: 0.04 }),
    // Twin curved venomous chelicerae fangs
    cone(0.042, 0.18, 4, { x: 0.075, y: -0.03, z: 0.18, rx: 1.78, rz: 0.15 }),
    cone(0.042, 0.18, 4, { x: -0.075, y: -0.03, z: 0.18, rx: 1.78, rz: -0.15 }),
    // Pedipalps
    cone(0.028, 0.14, 3, { x: 0.125, y: 0.01, z: 0.14, rx: 1.4 }),
    cone(0.028, 0.14, 3, { x: -0.125, y: 0.01, z: 0.14, rx: 1.4 }),
  ]);

  const frontPair: [ArachnidLegSpec, ArachnidLegSpec] = [
    {
      zRoot: 0.22,
      kneeX: 0.33,
      kneeY: 0.2,
      kneeZ: 0.36,
      ankleX: 0.5,
      ankleY: -0.1,
      ankleZ: 0.44,
      footX: 0.62,
      footY: -0.2,
      footZ: 0.52,
    },
    {
      zRoot: 0.13,
      kneeX: 0.36,
      kneeY: 0.21,
      kneeZ: 0.16,
      ankleX: 0.55,
      ankleY: -0.1,
      ankleZ: 0.19,
      footX: 0.68,
      footY: -0.2,
      footZ: 0.22,
    },
  ];
  const rearPair: [ArachnidLegSpec, ArachnidLegSpec] = [
    {
      zRoot: 0.04,
      kneeX: 0.36,
      kneeY: 0.21,
      kneeZ: -0.04,
      ankleX: 0.55,
      ankleY: -0.1,
      ankleZ: -0.08,
      footX: 0.68,
      footY: -0.2,
      footZ: -0.12,
    },
    {
      zRoot: -0.04,
      kneeX: 0.33,
      kneeY: 0.2,
      kneeZ: -0.22,
      ankleX: 0.5,
      ankleY: -0.1,
      ankleZ: -0.34,
      footX: 0.62,
      footY: -0.2,
      footZ: -0.46,
    },
  ];

  return {
    torso,
    head,
    armL: buildArachnidLegPair(1, frontPair, 0.13, 0.02, 0.042, 4),
    armR: buildArachnidLegPair(-1, frontPair, 0.13, 0.02, 0.042, 4),
    legL: buildArachnidLegPair(1, rearPair, 0.13, 0.02, 0.042, 4),
    legR: buildArachnidLegPair(-1, rearPair, 0.13, 0.02, 0.042, 4),
  };
}

/**
 * Builds lean, articulated 6-part Tolkien BufferGeometry rigs for every EnemyArchetype.
 * Callers own the returned BufferGeometries and should dispose them on teardown.
 */
export function buildAllEnemyPartRigs(): Record<EnemyArchetype, EnemyPartRigs> {
  return {
    [EnemyArchetype.GoblinSkirmisher]: buildGoblinSkirmisherRig(),
    [EnemyArchetype.IroncladOrc]: buildIroncladOrcRig(),
    [EnemyArchetype.WraithWardedCultist]: buildWraithWardedCultistRig(),
    [EnemyArchetype.FellWyvern]: buildFellWyvernRig(),
    [EnemyArchetype.BroodSpider]: buildSpiderRig(false),
    [EnemyArchetype.Broodling]: buildSpiderRig(true),
    [EnemyArchetype.DarkShaman]: buildDarkShamanRig(),
    [EnemyArchetype.ArmoredSiegeTroll]: buildArmoredSiegeTrollRig(),
  };
}

/**
 * Disposes all BufferGeometries created by `buildAllEnemyPartRigs()`.
 */
export function disposeEnemyPartRigs(rigs: Record<EnemyArchetype, EnemyPartRigs>): void {
  const archetypes = Object.keys(rigs) as EnemyArchetype[];
  for (let i = 0; i < archetypes.length; i++) {
    const rig = rigs[archetypes[i]];
    rig.torso.dispose();
    rig.head.dispose();
    rig.armL.dispose();
    rig.armR.dispose();
    rig.legL.dispose();
    rig.legR.dispose();
  }
}
