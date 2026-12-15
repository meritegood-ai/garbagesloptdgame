import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EnemyArchetype } from './types';

/**
 * Six-part articulated geometry set for an enemy archetype.
 * Part origins sit near their anatomical joint pivots with +Z forward and +X character-left.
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

const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scl = new THREE.Vector3();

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
    for (let i = 0; i < normalized.length; i++) {
      normalized[i].dispose();
    }
  }
}

/**
 * Builds a single tapered humanoid leg + boot with hip pivot at y = 0 and sole near y = -0.24.
 */
function buildHumanoidLeg(
  side: 1 | -1,
  hipX: number,
  legRadius: number,
  bootW: number,
  bootD: number,
  hunchZ = 0,
): THREE.BufferGeometry {
  return mergePart([
    cyl(legRadius, legRadius * 0.78, 0.2, 4, {
      x: side * hipX,
      y: -0.09,
      z: hunchZ,
      ry: Math.PI * 0.25,
    }),
    box(bootW, 0.08, bootD, {
      x: side * hipX,
      y: -0.2,
      z: hunchZ + bootD * 0.22,
    }),
  ]);
}

/**
 * Builds a two-segment jointed arachnid leg pair (two legs on one side, front or rear).
 */
function buildArachnidLegPair(
  side: 1 | -1,
  zFront: number,
  zBack: number,
  spread: number,
  height: number,
  thickness: number,
  lean: boolean,
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const zOffsets = [zFront, zBack];
  for (let i = 0; i < zOffsets.length; i++) {
    const zAnchor = zOffsets[i];
    const zTip = zAnchor + (zAnchor >= 0 ? 0.14 : -0.14);
    const kneeX = side * spread * 0.56;
    const kneeY = height * 0.55;
    const footX = side * spread;
    const footY = -height * 0.65;
    const zMid = (zAnchor + zTip) * 0.5;

    if (lean) {
      parts.push(
        cone(thickness, spread * 0.55, 4, {
          x: kneeX * 0.58,
          y: kneeY * 0.55,
          z: zAnchor * 0.7 + zMid * 0.3,
          rz: side * -1.05,
        }),
        cone(thickness * 0.85, spread * 0.62, 3, {
          x: (kneeX + footX) * 0.5,
          y: (kneeY + footY) * 0.5,
          z: zMid * 0.4 + zTip * 0.6,
          rz: side * -2.65,
        }),
      );
    } else {
      parts.push(
        cyl(thickness * 0.75, thickness, spread * 0.56, 4, {
          x: kneeX * 0.58,
          y: kneeY * 0.55,
          z: zAnchor * 0.7 + zMid * 0.3,
          rz: side * -1.05,
        }, true),
        cone(thickness * 0.9, spread * 0.66, 4, {
          x: (kneeX + footX) * 0.5,
          y: (kneeY + footY) * 0.5,
          z: zMid * 0.4 + zTip * 0.6,
          rz: side * -2.65,
        }),
      );
    }
  }
  return mergePart(parts);
}

function buildGoblinSkirmisherRig(): EnemyPartRigs {
  const torso = mergePart([
    // Hunched ribcage
    cyl(0.14, 0.19, 0.36, 5, { y: 0.04, z: 0.03, rx: 0.24 }),
    // Tattered loincloth skirt
    cyl(0.16, 0.22, 0.18, 4, { y: -0.18, z: -0.01, ry: Math.PI * 0.25 }),
    // Jagged dorsal spine ridge
    cone(0.08, 0.2, 4, { y: 0.14, z: -0.14, rx: -0.75 }),
  ]);

  const head = mergePart([
    // Wiry goblin skull
    ico(0.14, { y: 0.08, z: 0.04 }),
    // Forward snout
    cone(0.075, 0.15, 4, { y: 0.04, z: 0.18, rx: Math.PI * 0.52 }),
    // Rusty iron skullcap
    cone(0.14, 0.1, 5, { y: 0.19, z: 0.02, rx: -0.15 }),
    // Pointed swept-back goblin ears
    cone(0.045, 0.22, 4, { x: 0.15, y: 0.12, z: -0.02, rz: -1.15, ry: -0.35 }),
    cone(0.045, 0.22, 4, { x: -0.15, y: 0.12, z: -0.02, rz: 1.15, ry: 0.35 }),
  ]);

  // Left arm + jagged goblin spear
  const armL = mergePart([
    cyl(0.05, 0.04, 0.28, 4, { x: 0.23, y: -0.04, z: 0.05, rx: -0.35 }),
    // Spear shaft
    cyl(0.025, 0.025, 0.72, 4, { x: 0.25, y: 0.02, z: 0.22, rx: 1.12 }),
    // Jagged spearhead
    cone(0.06, 0.22, 4, { x: 0.25, y: 0.18, z: 0.56, rx: 1.12 }),
  ]);

  // Right arm + notched goblin dagger
  const armR = mergePart([
    cyl(0.05, 0.04, 0.28, 4, { x: -0.23, y: -0.05, z: 0.05, rx: -0.45 }),
    box(0.04, 0.04, 0.12, { x: -0.24, y: -0.1, z: 0.18 }),
    cone(0.05, 0.24, 3, { x: -0.24, y: -0.08, z: 0.34, rx: 1.4 }),
  ]);

  const legL = buildHumanoidLeg(1, 0.11, 0.06, 0.1, 0.16, 0.02);
  const legR = buildHumanoidLeg(-1, 0.11, 0.06, 0.1, 0.16, 0.02);

  return { torso, head, armL, armR, legL, legR };
}

function buildIroncladOrcRig(): EnemyPartRigs {
  const torso = mergePart([
    // Broad armored Uruk breastplate
    cyl(0.24, 0.19, 0.44, 6, { y: 0.02, z: 0.02, rx: 0.08 }),
    // Iron waist tassets
    box(0.38, 0.14, 0.26, { y: -0.2, z: 0 }),
    // Broad-shouldered spiked pauldrons
    octa(0.15, { x: 0.27, y: 0.18, z: 0, sx: 1.15, sy: 0.8, sz: 1.05 }),
    octa(0.15, { x: -0.27, y: 0.18, z: 0, sx: 1.15, sy: 0.8, sz: 1.05 }),
    cone(0.05, 0.16, 4, { x: 0.31, y: 0.28, z: 0, rz: -0.35 }),
    cone(0.05, 0.16, 4, { x: -0.31, y: 0.28, z: 0, rz: 0.35 }),
  ]);

  const head = mergePart([
    // Angular Orc skull & heavy jaw
    box(0.22, 0.22, 0.22, { y: 0.08, z: 0.02 }),
    // Uruk iron helm cap & nasal crest
    cone(0.18, 0.16, 5, { y: 0.23, z: 0.01 }),
    box(0.05, 0.12, 0.06, { y: 0.12, z: 0.14 }),
    // Twin swept helm horns
    cone(0.04, 0.18, 4, { x: 0.14, y: 0.24, z: -0.01, rz: -0.65 }),
    cone(0.04, 0.18, 4, { x: -0.14, y: 0.24, z: -0.01, rz: 0.65 }),
  ]);

  // Left arm + notched Uruk cleaver
  const armL = mergePart([
    cyl(0.075, 0.065, 0.34, 4, { x: 0.3, y: -0.05, z: 0.04, rx: -0.3 }),
    box(0.05, 0.42, 0.13, { x: 0.31, y: 0.02, z: 0.26, rx: 0.85 }),
    cone(0.06, 0.12, 3, { x: 0.31, y: 0.19, z: 0.41, rx: 0.85 }),
  ]);

  // Right arm + spiked iron tower shield
  const armR = mergePart([
    cyl(0.075, 0.065, 0.34, 4, { x: -0.3, y: -0.04, z: 0.05, rx: -0.2 }),
    box(0.07, 0.52, 0.34, { x: -0.37, y: -0.02, z: 0.14 }),
    cone(0.07, 0.12, 5, { x: -0.43, y: -0.02, z: 0.14, rz: Math.PI * 0.5 }),
    cone(0.04, 0.12, 3, { x: -0.37, y: 0.28, z: 0.14 }),
  ]);

  const legL = buildHumanoidLeg(1, 0.13, 0.075, 0.12, 0.18);
  const legR = buildHumanoidLeg(-1, 0.13, 0.075, 0.12, 0.18);

  return { torso, head, armL, armR, legL, legR };
}

function buildArmoredSiegeTrollRig(): EnemyPartRigs {
  const torso = mergePart([
    // Massive hulking siege-troll barrel chest
    cyl(0.35, 0.26, 0.56, 6, { y: 0.02, z: 0.04, rx: 0.16 }),
    // Hunched iron shoulder yoke
    box(0.58, 0.2, 0.34, { y: 0.24, z: -0.04, rx: 0.22 }),
    // Heavy plated troll pauldrons + spikes
    octa(0.18, { x: 0.36, y: 0.22, z: 0.02, sx: 1.2, sy: 0.9, sz: 1.1 }),
    octa(0.18, { x: -0.36, y: 0.22, z: 0.02, sx: 1.2, sy: 0.9, sz: 1.1 }),
    cone(0.06, 0.18, 4, { x: 0.4, y: 0.36, z: 0, rz: -0.4 }),
    cone(0.06, 0.18, 4, { x: -0.4, y: 0.36, z: 0, rz: 0.4 }),
    // Iron waist apron
    box(0.48, 0.18, 0.32, { y: -0.24, z: 0.02 }),
  ]);

  const head = mergePart([
    // Heavy troll skull & jutting underbite jaw
    box(0.26, 0.22, 0.26, { y: 0.04, z: 0.08 }),
    box(0.22, 0.1, 0.18, { y: -0.05, z: 0.16 }),
    // Iron siege cap
    cone(0.2, 0.16, 5, { y: 0.19, z: 0.06 }),
    // Heavy upturned tusks/horns
    cone(0.045, 0.18, 4, { x: 0.15, y: 0.15, z: 0.1, rz: -0.7, rx: 0.2 }),
    cone(0.045, 0.18, 4, { x: -0.15, y: 0.15, z: 0.1, rz: 0.7, rx: 0.2 }),
  ]);

  // Left arm + colossal siege war-maul
  const armL = mergePart([
    cyl(0.1, 0.085, 0.44, 4, { x: 0.4, y: -0.06, z: 0.06, rx: -0.28, ry: Math.PI * 0.25 }),
    // Heavy war-maul haft
    cyl(0.04, 0.04, 0.95, 4, { x: 0.43, y: 0.05, z: 0.26, rx: 0.65 }, true),
    // Flanged maul head + rear spike
    box(0.22, 0.22, 0.34, { x: 0.43, y: 0.36, z: 0.52, rx: 0.65 }),
    cone(0.07, 0.18, 4, { x: 0.43, y: 0.47, z: 0.4, rx: -0.92 }),
  ]);

  // Right arm + spiked siege buckler shield
  const armR = mergePart([
    cyl(0.1, 0.085, 0.44, 4, { x: -0.4, y: -0.06, z: 0.06, rx: -0.2, ry: Math.PI * 0.25 }),
    box(0.09, 0.58, 0.42, { x: -0.48, y: -0.04, z: 0.16 }),
    cone(0.09, 0.16, 4, { x: -0.56, y: -0.04, z: 0.16, rz: Math.PI * 0.5 }),
    cone(0.05, 0.14, 4, { x: -0.48, y: 0.28, z: 0.16 }),
  ]);

  const legL = buildHumanoidLeg(1, 0.17, 0.095, 0.16, 0.22, 0.02);
  const legR = buildHumanoidLeg(-1, 0.17, 0.095, 0.16, 0.22, 0.02);

  return { torso, head, armL, armR, legL, legR };
}

function buildWraithWardedCultistRig(): EnemyPartRigs {
  const torso = mergePart([
    // Tall slender tattered robe body
    cyl(0.17, 0.28, 0.56, 6, { y: -0.02, z: 0 }),
    // High wraith-mantle shoulder collar
    cone(0.26, 0.2, 5, { y: 0.2, z: -0.02, rx: Math.PI }),
    // Tattered lower robe fins
    cone(0.08, 0.24, 3, { x: 0.18, y: -0.24, z: -0.08, rz: -0.25 }),
    cone(0.08, 0.24, 3, { x: -0.18, y: -0.24, z: -0.08, rz: 0.25 }),
    // Arcane chest talisman
    octa(0.08, { y: 0.12, z: 0.18 }),
  ]);

  const head = mergePart([
    // Shadowed mask face
    box(0.16, 0.2, 0.18, { y: 0.07, z: 0.03 }),
    // Tall swept cultist cowl
    cone(0.19, 0.42, 5, { y: 0.24, z: -0.02, rx: -0.28 }),
    // Twin wraith-crown spires
    cone(0.035, 0.16, 3, { x: 0.09, y: 0.24, z: 0.08, rz: -0.2 }),
    cone(0.035, 0.16, 3, { x: -0.09, y: 0.24, z: 0.08, rz: 0.2 }),
  ]);

  // Left arm + wraith-crystal bone staff
  const armL = mergePart([
    cyl(0.055, 0.07, 0.34, 4, { x: 0.24, y: -0.04, z: 0.04, rx: -0.35 }),
    // Long staff
    cyl(0.028, 0.024, 0.96, 4, { x: 0.26, y: 0.06, z: 0.22, rx: 0.22 }),
    // Twin crescent prongs + hovering wraith gem
    cone(0.035, 0.18, 3, { x: 0.21, y: 0.56, z: 0.33, rz: 0.4, rx: 0.22 }),
    cone(0.035, 0.18, 3, { x: 0.31, y: 0.56, z: 0.33, rz: -0.4, rx: 0.22 }),
    octa(0.09, { x: 0.26, y: 0.62, z: 0.34 }),
  ]);

  // Right arm + cursed offhand athame blade
  const armR = mergePart([
    cyl(0.055, 0.07, 0.34, 4, { x: -0.24, y: -0.04, z: 0.05, rx: -0.45 }),
    box(0.04, 0.04, 0.12, { x: -0.24, y: -0.12, z: 0.2 }),
    cone(0.045, 0.26, 4, { x: -0.24, y: -0.08, z: 0.36, rx: 1.35 }),
  ]);

  const legL = buildHumanoidLeg(1, 0.1, 0.055, 0.09, 0.15);
  const legR = buildHumanoidLeg(-1, 0.1, 0.055, 0.09, 0.15);

  return { torso, head, armL, armR, legL, legR };
}

function buildDarkShamanRig(): EnemyPartRigs {
  const torso = mergePart([
    // Hunched tribal shaman coat
    cyl(0.19, 0.27, 0.52, 6, { y: 0, z: 0.02, rx: 0.14 }),
    // Dorsal bone-trophy rack crossbeam + twin spikes
    box(0.46, 0.06, 0.06, { y: 0.22, z: -0.14 }),
    cone(0.045, 0.22, 4, { x: 0.2, y: 0.32, z: -0.16, rz: -0.35, rx: -0.25 }),
    cone(0.045, 0.22, 4, { x: -0.2, y: 0.32, z: -0.16, rz: 0.35, rx: -0.25 }),
    // Shoulder bone mantle
    box(0.42, 0.1, 0.22, { y: 0.18, z: 0 }),
  ]);

  const head = mergePart([
    // Tribal cowl + carved beast-skull mask
    cone(0.2, 0.26, 6, { y: 0.16, z: -0.01, rx: -0.18 }),
    box(0.18, 0.16, 0.2, { y: 0.06, z: 0.06 }),
    cone(0.07, 0.14, 4, { y: 0.02, z: 0.2, rx: Math.PI * 0.55 }),
    // Wide curving stag horns
    cone(0.04, 0.26, 4, { x: 0.18, y: 0.2, z: 0.02, rz: -1.0, rx: 0.15 }),
    cone(0.04, 0.26, 4, { x: -0.18, y: 0.2, z: 0.02, rz: 1.0, rx: 0.15 }),
  ]);

  // Left arm + totemic bone staff
  const armL = mergePart([
    cyl(0.06, 0.075, 0.34, 4, { x: 0.27, y: -0.04, z: 0.05, rx: -0.3 }),
    cyl(0.03, 0.028, 0.94, 4, { x: 0.29, y: 0.05, z: 0.22, rx: 0.2 }),
    // Totem T-bar + glowing spirit orb
    box(0.24, 0.05, 0.05, { x: 0.29, y: 0.46, z: 0.31 }),
    octa(0.09, { x: 0.29, y: 0.57, z: 0.33 }),
  ]);

  // Right arm + ritual claw-fetish
  const armR = mergePart([
    cyl(0.06, 0.075, 0.34, 4, { x: -0.27, y: -0.04, z: 0.05, rx: -0.4 }),
    octa(0.07, { x: -0.28, y: -0.16, z: 0.2 }),
    cone(0.04, 0.18, 4, { x: -0.28, y: -0.12, z: 0.32, rx: 1.4 }),
  ]);

  const legL = buildHumanoidLeg(1, 0.12, 0.065, 0.1, 0.16);
  const legR = buildHumanoidLeg(-1, 0.12, 0.065, 0.1, 0.16);

  return { torso, head, armL, armR, legL, legR };
}

function buildFellWyvernRig(): EnemyPartRigs {
  const torso = mergePart([
    // Streamlined draconic winged-body along Z
    cyl(0.17, 0.23, 0.78, 6, { y: 0, z: 0.04, rx: Math.PI * 0.5 }),
    // Thoracic chest keel
    box(0.28, 0.22, 0.38, { y: -0.04, z: 0.16 }),
    // Dorsal spine plates
    cone(0.05, 0.16, 3, { y: 0.18, z: 0.18, rx: -0.3 }),
    cone(0.045, 0.15, 3, { y: 0.17, z: -0.04, rx: -0.35 }),
    // Long swept barbed tail
    cyl(0.04, 0.14, 0.72, 5, { y: -0.02, z: -0.66, rx: Math.PI * 0.52 }),
    cone(0.09, 0.18, 4, { y: -0.04, z: -1.06, rx: -Math.PI * 0.5 }),
  ]);

  const head = mergePart([
    // Draconic neck bridge
    cyl(0.1, 0.14, 0.28, 5, { y: -0.02, z: 0.06, rx: 0.8 }),
    // Elongated wyvern skull & snout
    cone(0.15, 0.4, 5, { y: 0.06, z: 0.28, rx: Math.PI * 0.52 }),
    // Lower jaw
    box(0.12, 0.06, 0.24, { y: -0.01, z: 0.24, rx: 0.15 }),
    // Swept fell-beast horns
    cone(0.04, 0.24, 4, { x: 0.09, y: 0.16, z: 0.06, rx: -0.95, rz: -0.25 }),
    cone(0.04, 0.24, 4, { x: -0.09, y: 0.16, z: 0.06, rx: -0.95, rz: 0.25 }),
  ]);

  const buildWing = (side: 1 | -1): THREE.BufferGeometry =>
    mergePart([
      // Inner wing spar
      box(0.48, 0.05, 0.08, { x: side * 0.36, y: 0.05, z: 0.08, rz: side * 0.18 }),
      // Outer swept wing spar
      box(0.56, 0.04, 0.06, {
        x: side * 0.82,
        y: 0.08,
        z: -0.04,
        rz: side * -0.14,
        ry: side * -0.32,
      }),
      // Inner & outer leathery wing membranes
      cone(0.28, 0.52, 3, {
        x: side * 0.38,
        y: 0.04,
        z: -0.14,
        rx: -Math.PI * 0.5,
        rz: side * 0.25,
        sy: 1.0,
        sx: 1.35,
        sz: 0.15,
      }),
      cone(0.26, 0.56, 3, {
        x: side * 0.8,
        y: 0.05,
        z: -0.2,
        rx: -Math.PI * 0.5,
        rz: side * -0.35,
        sx: 1.3,
        sz: 0.15,
      }),
      // Wing-elbow claw
      cone(0.04, 0.14, 4, { x: side * 0.56, y: 0.08, z: 0.18, rx: 1.2 }),
    ]);

  const armL = buildWing(1);
  const armR = buildWing(-1);

  // Tucked raptor hind legs + talons
  const buildTalonLeg = (side: 1 | -1): THREE.BufferGeometry =>
    mergePart([
      cyl(0.055, 0.04, 0.22, 4, { x: side * 0.16, y: -0.08, z: -0.06, rx: -0.45 }),
      cone(0.055, 0.14, 4, { x: side * 0.16, y: -0.18, z: -0.02, rx: 1.25 }),
    ]);

  const legL = buildTalonLeg(1);
  const legR = buildTalonLeg(-1);

  return { torso, head, armL, armR, legL, legR };
}

function buildSpiderRig(isBroodling: boolean): EnemyPartRigs {
  if (isBroodling) {
    const torso = mergePart([
      // Pointed hatchling abdomen
      ico(0.24, { y: 0.05, z: -0.18, sx: 0.9, sy: 0.78, sz: 1.25 }),
      // Dorsal spike
      cone(0.05, 0.16, 3, { y: 0.2, z: -0.22, rx: -0.45 }),
      // Cephalothorax
      octa(0.16, { y: 0.01, z: 0.16, sx: 1.0, sy: 0.72, sz: 1.05 }),
    ]);

    const head = mergePart([
      box(0.16, 0.1, 0.14, { y: 0.02, z: 0.06 }),
      cone(0.035, 0.13, 3, { x: 0.06, y: -0.02, z: 0.17, rx: 1.75 }),
      cone(0.035, 0.13, 3, { x: -0.06, y: -0.02, z: 0.17, rx: 1.75 }),
    ]);

    return {
      torso,
      head,
      armL: buildArachnidLegPair(1, 0.22, 0.06, 0.44, 0.22, 0.032, true),
      armR: buildArachnidLegPair(-1, 0.22, 0.06, 0.44, 0.22, 0.032, true),
      legL: buildArachnidLegPair(1, -0.08, -0.24, 0.46, 0.22, 0.032, true),
      legR: buildArachnidLegPair(-1, -0.08, -0.24, 0.46, 0.22, 0.032, true),
    };
  }

  // BroodSpider (Shelob / Mirkwood Broodmother)
  const torso = mergePart([
    // Bulbous spiked abdomen
    ico(0.36, { y: 0.08, z: -0.26, sx: 0.98, sy: 0.84, sz: 1.32 }),
    cone(0.06, 0.2, 4, { x: 0.12, y: 0.28, z: -0.24, rx: -0.35, rz: -0.2 }),
    cone(0.06, 0.2, 4, { x: -0.12, y: 0.28, z: -0.24, rx: -0.35, rz: 0.2 }),
    // Armored cephalothorax
    cyl(0.2, 0.24, 0.28, 6, { y: 0.02, z: 0.2, rx: Math.PI * 0.5 }),
    // Pedicel waist
    box(0.16, 0.14, 0.14, { y: 0.02, z: 0.02 }),
  ]);

  const head = mergePart([
    // Arachnid eye-cluster brow
    box(0.22, 0.13, 0.18, { y: 0.03, z: 0.06 }),
    // Twin curved venomous chelicerae fangs
    cone(0.045, 0.18, 4, { x: 0.08, y: -0.03, z: 0.2, rx: 1.78, rz: 0.15 }),
    cone(0.045, 0.18, 4, { x: -0.08, y: -0.03, z: 0.2, rx: 1.78, rz: -0.15 }),
    // Pedipalps
    cone(0.03, 0.14, 3, { x: 0.13, y: 0.01, z: 0.16, rx: 1.4 }),
    cone(0.03, 0.14, 3, { x: -0.13, y: 0.01, z: 0.16, rx: 1.4 }),
  ]);

  return {
    torso,
    head,
    armL: buildArachnidLegPair(1, 0.28, 0.08, 0.58, 0.28, 0.042, false),
    armR: buildArachnidLegPair(-1, 0.28, 0.08, 0.58, 0.28, 0.042, false),
    legL: buildArachnidLegPair(1, -0.08, -0.28, 0.6, 0.28, 0.042, false),
    legR: buildArachnidLegPair(-1, -0.08, -0.28, 0.6, 0.28, 0.042, false),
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
