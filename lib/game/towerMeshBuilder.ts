import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TowerArchetype, TowerBranch } from './types';
import { getTolkienPbrMaterials } from './pbrMaterialFactory';
import { PBR_TEX_SIZE } from './graphicsConfig';

export interface ArticulatedTowerRig {
  root: THREE.Group;
  baseGroup: THREE.Group;
  yawGroup: THREE.Group;
  pitchGroup: THREE.Group;
  fxGroup: THREE.Group;
  headGroup: THREE.Group;
  muzzleOffset: THREE.Vector3;
  dispose: () => void;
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
const _tmpColor = new THREE.Color();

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
): THREE.BufferGeometry {
  return transformGeo(new THREE.CylinderGeometry(rTop, rBot, h, radialSegments), spec);
}

function cone(
  r: number,
  h: number,
  radialSegments: number,
  spec?: TransformSpec,
): THREE.BufferGeometry {
  return transformGeo(new THREE.ConeGeometry(r, h, radialSegments), spec);
}

function torus(
  r: number,
  tube: number,
  radialSegments: number,
  tubularSegments: number,
  spec?: TransformSpec,
): THREE.BufferGeometry {
  return transformGeo(new THREE.TorusGeometry(r, tube, radialSegments, tubularSegments), spec);
}

function dodeca(r: number, spec?: TransformSpec): THREE.BufferGeometry {
  return transformGeo(new THREE.DodecahedronGeometry(r, 0), spec);
}

function sphere(r: number, wSegs: number, hSegs: number, spec?: TransformSpec): THREE.BufferGeometry {
  return transformGeo(new THREE.SphereGeometry(r, wSegs, hSegs), spec);
}

/** Connects two 3D points with a cylinder beam/rod of radius `r`. */
function rodBetween(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  rTop: number,
  rBot: number,
  radialSegments = 6,
): THREE.BufferGeometry {
  const start = new THREE.Vector3(ax, ay, az);
  const end = new THREE.Vector3(bx, by, bz);
  const dir = end.clone().sub(start);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(rTop, rBot, Math.max(0.001, len), radialSegments);
  if (len > 1e-5) {
    const mid = start.add(end).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.normalize(),
    );
    const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
    geo.applyMatrix4(m);
  }
  return geo;
}

interface BucketEntry {
  geos: THREE.BufferGeometry[];
  castShadow: boolean;
  receiveShadow: boolean;
}

class GroupBatcher {
  private buckets = new Map<THREE.Material, BucketEntry>();

  public add(
    mat: THREE.Material,
    rawGeo: THREE.BufferGeometry,
    opts?: { colorHex?: number; castShadow?: boolean; receiveShadow?: boolean },
  ): void {
    let geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
    if (geo !== rawGeo) rawGeo.dispose();

    if (!geo.getAttribute('normal')) {
      geo.computeVertexNormals();
    }
    const posCount = geo.getAttribute('position').count;
    if (!geo.getAttribute('uv')) {
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posCount * 2), 2));
    }

    const usesVertexColors = Boolean((mat as THREE.MeshStandardMaterial).vertexColors);
    if (usesVertexColors) {
      _tmpColor.setHex(opts?.colorHex ?? 0xffffff);
      const colors = new Float32Array(posCount * 3);
      for (let i = 0; i < posCount; i++) {
        colors[i * 3] = _tmpColor.r;
        colors[i * 3 + 1] = _tmpColor.g;
        colors[i * 3 + 2] = _tmpColor.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    } else if (geo.getAttribute('color')) {
      geo.deleteAttribute('color');
    }

    // Strip any non-standard attributes so mergeGeometries never fails on mismatch
    for (const attrName of Object.keys(geo.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv' && attrName !== 'color') {
        geo.deleteAttribute(attrName);
      }
    }

    let entry = this.buckets.get(mat);
    if (!entry) {
      entry = {
        geos: [],
        castShadow: opts?.castShadow ?? true,
        receiveShadow: opts?.receiveShadow ?? true,
      };
      this.buckets.set(mat, entry);
    } else {
      if (opts?.castShadow === false) entry.castShadow = false;
      if (opts?.receiveShadow === false) entry.receiveShadow = false;
    }
    entry.geos.push(geo);
  }

  public flush(target: THREE.Group, trackGeo: <T extends THREE.BufferGeometry>(g: T) => T): void {
    this.buckets.forEach((entry, mat) => {
      if (entry.geos.length === 0) return;
      const merged =
        entry.geos.length === 1 ? entry.geos[0] : mergeGeometries(entry.geos, false);
      if (entry.geos.length > 1) {
        entry.geos.forEach((g) => g.dispose());
      }
      if (!merged) return;
      merged.computeBoundingBox();
      merged.computeBoundingSphere();
      trackGeo(merged);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = entry.castShadow;
      mesh.receiveShadow = entry.receiveShadow;
      target.add(mesh);
    });
    this.buckets.clear();
  }
}

function addTowerFoundation(
  batch: GroupBatcher,
  pbr: ReturnType<typeof getTolkienPbrMaterials>,
  tier: number,
  branch: TowerBranch,
): void {
  const hardware = tier >= 3 && branch === TowerBranch.PathA ? pbr.burnishedBrass : pbr.orcIron;

  // Subterranean masonry skirt (y <= 0) so towers never float on sloped/elevated plinths
  batch.add(
    pbr.granite,
    cyl(1.06, 1.14, 0.24, 8, { y: -0.10, ry: Math.PI / 8 }),
  );
  batch.add(
    pbr.ashlar,
    cyl(0.96, 1.08, 0.22, 8, { y: 0.02, ry: Math.PI / 8 }),
  );
  batch.add(
    pbr.ashlar,
    cyl(0.86, 0.98, 0.14, 8, { y: 0.20, ry: Math.PI / 8 }),
  );
  batch.add(
    pbr.ashlar,
    cyl(0.76, 0.86, 0.12, 8, { y: 0.33, ry: Math.PI / 8 }),
  );
  batch.add(
    pbr.orcIron,
    torus(0.92, 0.032, 6, 16, { y: 0.25, rx: Math.PI / 2 }),
  );

  // Every tier gets a stepped, subterranean corner buttress profile; higher tiers add mass.
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2 + Math.PI / 4;
    const bx = Math.cos(angle) * 0.78;
    const bz = Math.sin(angle) * 0.78;
    const buttressH = tier >= 3 ? 0.72 : tier >= 2 ? 0.60 : 0.48;
    const buttressW = tier >= 3 ? 0.26 : tier >= 2 ? 0.22 : 0.18;
    batch.add(
      pbr.ashlar,
      box(buttressW, buttressH, buttressW, {
        x: bx,
        y: buttressH * 0.5,
        z: bz,
        ry: -angle + Math.PI / 2,
      }),
    );
  }

  if (tier >= 2) {
    const braceSize = tier >= 3 ? 0.24 : 0.20;
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2 + Math.PI / 4;
      const x = Math.cos(angle) * 0.70;
      const z = Math.sin(angle) * 0.70;
      batch.add(
        pbr.ashlar,
        box(braceSize, 0.58, braceSize, {
          x,
          y: 0.38,
          z,
          ry: -angle + Math.PI / 2,
        }),
      );
      if (tier >= 3) {
        batch.add(
          hardware,
          box(0.26, 0.12, 0.28, {
            x,
            y: 0.65,
            z,
            ry: -angle + Math.PI / 2,
          }),
        );
      }
    }
  }

  const rivetMaterial = tier >= 3 ? hardware : pbr.orcIron;
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    batch.add(
      rivetMaterial,
      sphere(0.038, 8, 6, {
        x: Math.cos(angle) * 0.94,
        y: 0.25,
        z: Math.sin(angle) * 0.94,
      }),
    );
  }
}

export function buildArticulatedTolkienTower(
  archetype: TowerArchetype,
  tier: number,
  branch: TowerBranch,
  maxAnisotropy = 8,
): ArticulatedTowerRig {
  const pbr = getTolkienPbrMaterials(PBR_TEX_SIZE, maxAnisotropy);
  const root = new THREE.Group();
  const baseGroup = new THREE.Group();
  const yawGroup = new THREE.Group();
  const pitchGroup = new THREE.Group();
  const fxGroup = new THREE.Group();

  root.name = 'towerRoot';
  baseGroup.name = 'baseGroup';
  yawGroup.name = 'yawGroup';
  pitchGroup.name = 'pitchGroup';
  fxGroup.name = 'fxGroup';

  const localGeos: THREE.BufferGeometry[] = [];
  const localMats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    localGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    localMats.push(m);
    return m;
  };

  const baseBatch = new GroupBatcher();
  const yawBatch = new GroupBatcher();
  const pitchBatch = new GroupBatcher();
  const fxBatch = new GroupBatcher();

  const detailMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.62,
      metalness: 0.24,
      vertexColors: true,
    }),
  );

  const clampedTier = Math.max(1, Math.min(3, tier));
  const muzzleOffset = new THREE.Vector3(0, 1.8, 0.5);

  if (archetype === TowerArchetype.ElvenWatchtower) {
    const tierScale = clampedTier === 1 ? 1.0 : clampedTier === 2 ? 1.15 : 1.3;
    const plinthH = 0.34;
    const shaftH = 1.42 * tierScale;
    const galleryY = plinthH + shaftH;
    const roofBaseY = galleryY + 0.88;
    addTowerFoundation(baseBatch, pbr, clampedTier, branch);

    // 1. baseGroup — Slender pale carved stone shaft, arched embrasures, curved timber spire ribs & silver-slate roof
    baseBatch.add(pbr.ashlar, cyl(0.76, 0.86, plinthH, 8, { y: plinthH * 0.5, ry: Math.PI / 8 }));
    baseBatch.add(
      pbr.ashlar,
      cyl(0.42, 0.56, shaftH, 8, { y: plinthH + shaftH * 0.5, ry: Math.PI / 8 }),
    );

    // Flared corbelled archery gallery floor & carved low corner merlons
    baseBatch.add(pbr.ashlar, cyl(0.74, 0.44, 0.18, 8, { y: galleryY, ry: Math.PI / 8 }));
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4 + Math.PI / 8;
      const mx = Math.cos(ang) * 0.68;
      const mz = Math.sin(ang) * 0.68;
      baseBatch.add(
        pbr.ashlar,
        box(0.14, 0.16, 0.12, { x: mx, y: galleryY + 0.16, z: mz, ry: -ang + Math.PI / 2 }),
      );
    }

    // 4 arched embrasures carved into upper shaft faces
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      const sin = Math.sin(ang);
      const cos = Math.cos(ang);
      const ey = plinthH + shaftH * 0.66;
      const er = 0.46;
      baseBatch.add(
        detailMat,
        box(0.14, 0.42, 0.08, { x: sin * er, y: ey, z: cos * er, ry: ang }),
        { colorHex: 0x161c24 },
      );
      // Pointed Elven arch lintel stones
      baseBatch.add(
        pbr.ashlar,
        box(0.24, 0.07, 0.12, { x: sin * (er + 0.02), y: ey + 0.22, z: cos * (er + 0.02), ry: ang }),
      );
    }

    // Graceful curved timber buttress ribs climbing corners + open gallery roof posts
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      const cx = Math.cos(ang);
      const cz = Math.sin(ang);
      baseBatch.add(
        pbr.charredTimber,
        rodBetween(cx * 0.72, 0.26, cz * 0.72, cx * 0.48, plinthH + shaftH * 0.55, cz * 0.48, 0.05, 0.065, 6),
      );
      baseBatch.add(
        pbr.charredTimber,
        rodBetween(cx * 0.48, plinthH + shaftH * 0.55, cz * 0.48, cx * 0.62, galleryY + 0.04, cz * 0.62, 0.048, 0.052, 6),
      );
      // Slender curved gallery canopy pillars supporting the silver-slate roof above archer
      baseBatch.add(
        pbr.charredTimber,
        rodBetween(cx * 0.58, galleryY + 0.08, cz * 0.58, cx * 0.46, roofBaseY + 0.04, cz * 0.46, 0.04, 0.048, 6),
      );
    }

    // Timber roof ring beam
    baseBatch.add(
      pbr.charredTimber,
      torus(0.50, 0.045, 6, 8, { y: roofBaseY + 0.02, rx: Math.PI / 2, ry: Math.PI / 8 }),
    );

    // Sloped silver-slate spire roof (lower flared skirt + slender tall spire + silver finial)
    baseBatch.add(
      detailMat,
      cone(0.76, 0.34, 8, { y: roofBaseY + 0.15, ry: Math.PI / 8 }),
      { colorHex: 0x627384 },
    );
    baseBatch.add(
      detailMat,
      cone(0.52, 0.82, 8, { y: roofBaseY + 0.56, ry: Math.PI / 8 }),
      { colorHex: 0x738596 },
    );
    baseBatch.add(
      detailMat,
      cyl(0.014, 0.042, 0.34, 6, { y: roofBaseY + 1.06 }),
      { colorHex: 0xcbd5e1 },
    );

    if (clampedTier >= 2) {
      // T2+: Sculpted corner base buttresses & upper spire eaves trim
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2 + Math.PI / 4;
        const bx = Math.cos(ang) * 0.72;
        const bz = Math.sin(ang) * 0.72;
        baseBatch.add(
          pbr.ashlar,
          box(0.20, 0.62, 0.26, { x: bx, y: 0.31, z: bz, ry: -ang + Math.PI / 2 }),
        );
      }
      baseBatch.add(
        detailMat,
        torus(0.53, 0.03, 6, 8, { y: roofBaseY + 0.28, rx: Math.PI / 2, ry: Math.PI / 8 }),
        { colorHex: 0xbac7d4 },
      );
    }

    if (clampedTier >= 3) {
      // T3: Silver-leaf heraldic collar, extra spire lantern finial & vertical Elven banners
      baseBatch.add(
        detailMat,
        torus(0.70, 0.036, 6, 16, { y: galleryY - 0.06, rx: Math.PI / 2 }),
        { colorHex: 0xd4be82 },
      );
      const bannerColor = branch === TowerBranch.PathA ? 0x8b2c22 : 0x1e4d3b;
      [-0.56, 0.56].forEach((xOff) => {
        baseBatch.add(
          detailMat,
          box(0.04, 0.68, 0.28, { x: xOff, y: galleryY - 0.42, z: 0 }),
          { colorHex: bannerColor },
        );
        baseBatch.add(
          detailMat,
          box(0.05, 0.08, 0.30, { x: xOff, y: galleryY - 0.74, z: 0 }),
          { colorHex: 0xd4be82 },
        );
      });
      if (branch === TowerBranch.PathB) {
        // Trueflight Marksmen: twin silver-slate pinnacle dormers
        [-0.42, 0.42].forEach((xOff) => {
          baseBatch.add(detailMat, cone(0.12, 0.36, 6, { x: xOff, y: roofBaseY + 0.38 }), {
            colorHex: 0xcbd5e1,
          });
        });
      }
    }

    // 2. yawGroup — Archer turntable & mounted Elven bowman tracking targets (+Z forward)
    const yawY = galleryY + 0.09;
    yawGroup.position.y = yawY;
    yawBatch.add(detailMat, cyl(0.32, 0.34, 0.06, 8, { y: 0.03 }), { colorHex: 0x3b2d22 });

    // Mounted Elven bowman standing forward at z = +0.26
    const cloakColor = clampedTier === 3 && branch === TowerBranch.PathA ? 0x7a2b24 : 0x264b3c;
    yawBatch.add(
      detailMat,
      cyl(0.10, 0.14, 0.34, 6, { x: 0, y: 0.23, z: 0.26 }),
      { colorHex: cloakColor },
    );
    yawBatch.add(
      detailMat,
      box(0.18, 0.28, 0.06, { x: 0, y: 0.21, z: 0.16, rx: 0.22 }),
      { colorHex: cloakColor },
    );
    yawBatch.add(detailMat, sphere(0.085, 8, 6, { x: 0, y: 0.46, z: 0.27 }), {
      colorHex: 0xe2d2be,
    });
    yawBatch.add(
      detailMat,
      cone(0.10, 0.15, 6, { x: 0, y: 0.51, z: 0.26, rx: -0.18 }),
      { colorHex: 0x94a3b8 },
    );
    // Quiver slung on back
    yawBatch.add(
      detailMat,
      cyl(0.035, 0.028, 0.24, 5, { x: -0.07, y: 0.32, z: 0.16, rx: -0.35, rz: 0.3 }),
      { colorHex: 0x5c3d28 },
    );

    // 3. pitchGroup — Curved Elven bow-frame & nocked arrow aiming along +Z
    pitchGroup.position.set(0, 0.34, 0.30);
    pitchGroup.userData.restZ = 0.30;
    pitchGroup.userData.recoilZ = 0.22;

    // Extended bow-arm & graceful recurve bow limbs
    pitchBatch.add(
      detailMat,
      box(0.06, 0.06, 0.22, { x: 0, y: -0.02, z: 0.10 }),
      { colorHex: 0x4b5c6b },
    );
    pitchBatch.add(
      detailMat,
      rodBetween(0, 0.0, 0.22, 0, 0.22, 0.18, 0.02, 0.028, 5),
      { colorHex: 0x543b26 },
    );
    pitchBatch.add(
      detailMat,
      rodBetween(0, 0.22, 0.18, 0, 0.34, 0.08, 0.014, 0.02, 5),
      { colorHex: 0x543b26 },
    );
    pitchBatch.add(
      detailMat,
      rodBetween(0, 0.0, 0.22, 0, -0.22, 0.18, 0.028, 0.02, 5),
      { colorHex: 0x543b26 },
    );
    pitchBatch.add(
      detailMat,
      rodBetween(0, -0.22, 0.18, 0, -0.34, 0.08, 0.02, 0.014, 5),
      { colorHex: 0x543b26 },
    );
    // Taut bowstring & nocked arrow
    pitchBatch.add(detailMat, rodBetween(0, 0.33, 0.08, 0, 0.02, 0.01, 0.008, 0.008, 4), {
      colorHex: 0xe2e8f0,
    });
    pitchBatch.add(detailMat, rodBetween(0, -0.33, 0.08, 0, 0.02, 0.01, 0.008, 0.008, 4), {
      colorHex: 0xe2e8f0,
    });
    pitchBatch.add(
      detailMat,
      cyl(0.014, 0.014, 0.44, 5, { x: 0, y: 0.02, z: 0.22, rx: Math.PI / 2 }),
      { colorHex: clampedTier === 3 && branch === TowerBranch.PathA ? 0xfca5a5 : 0xa7f3d0 },
    );
    pitchBatch.add(
      detailMat,
      cone(0.036, 0.10, 4, { x: 0, y: 0.02, z: 0.46, rx: Math.PI / 2 }),
      { colorHex: 0xdbeafe },
    );

    if (clampedTier >= 2) {
      fxBatch.add(
        detailMat,
        box(0.03, 0.18, 0.34, { x: 0, y: 0.56, z: -0.26 }),
        { colorHex: cloakColor, castShadow: false },
      );
    }

    muzzleOffset.set(0, yawY + 0.36, 0.81);
  } else if (archetype === TowerArchetype.FrostRuneCairn) {
    const tierScale = clampedTier === 1 ? 1.0 : clampedTier === 2 ? 1.14 : 1.28;
    const baseH = 0.28;
    const monolithH = 1.38 * tierScale;
    addTowerFoundation(baseBatch, pbr, clampedTier, branch);

    // 1. baseGroup — Grounded mountain granite foundation, stacked monolith stones, iron binding bands & frost-encrusted capstones (NO floating crystals)
    baseBatch.add(pbr.granite, cyl(0.80, 0.90, baseH, 8, { y: baseH * 0.5, ry: Math.PI / 8 }));

    // Grounded boulder collar at y = 0
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI * 2) / 6 + 0.25;
      const br = 0.72;
      baseBatch.add(
        pbr.granite,
        dodeca(0.22, { x: Math.cos(ang) * br, y: 0.14, z: Math.sin(ang) * br, sy: 0.68 }),
      );
    }

    // Stacked central ancient mountain monolith (lower wide block + upper tapered monolith)
    const lowerH = monolithH * 0.46;
    const upperH = monolithH * 0.54;
    baseBatch.add(
      pbr.granite,
      box(0.58, lowerH, 0.50, { y: baseH + lowerH * 0.5 - 0.02 }),
    );
    baseBatch.add(
      pbr.granite,
      cyl(0.24, 0.36, upperH, 6, { y: baseH + lowerH + upperH * 0.5 - 0.05, ry: Math.PI / 6 }),
    );

    // Leaning flanking standing monolith stones seated solidly on base slab
    const sideSpecs = [
      { x: -0.44, z: 0.06, rz: -0.14, rx: 0.04, h: monolithH * 0.72 },
      { x: 0.44, z: -0.05, rz: 0.14, rx: -0.04, h: monolithH * 0.68 },
    ];
    if (clampedTier >= 2) {
      sideSpecs.push({ x: 0.04, z: -0.42, rz: 0.03, rx: -0.15, h: monolithH * 0.76 });
    }
    sideSpecs.forEach((s) => {
      baseBatch.add(
        pbr.granite,
        box(0.28, s.h, 0.28, { x: s.x, y: baseH + s.h * 0.46, z: s.z, rx: s.rx, rz: s.rz }),
      );
    });

    // Forged iron binding bands & corner clamp studs wrapping the stacked stones
    const bandY1 = baseH + lowerH * 0.85;
    baseBatch.add(
      pbr.orcIron,
      box(0.64, 0.10, 0.56, { y: bandY1 }),
    );
    for (let cx = -1; cx <= 1; cx += 2) {
      for (let cz = -1; cz <= 1; cz += 2) {
        baseBatch.add(
          pbr.orcIron,
          box(0.09, 0.16, 0.09, { x: cx * 0.31, y: bandY1, z: cz * 0.27 }),
        );
      }
    }
    if (clampedTier >= 2) {
      const bandY2 = baseH + lowerH + upperH * 0.45;
      baseBatch.add(pbr.orcIron, torus(0.32, 0.045, 6, 8, { y: bandY2, rx: Math.PI / 2 }));
    }

    // Frost-encrusted carved capstones resting solidly atop monoliths (matte rime crust, NOT arcade crystal)
    const capY = baseH + monolithH - 0.04;
    baseBatch.add(
      detailMat,
      cyl(0.38, 0.44, 0.16, 6, { y: capY, ry: Math.PI / 6 }),
      { colorHex: 0x7b8ea1 },
    );
    baseBatch.add(
      detailMat,
      cyl(0.26, 0.40, 0.12, 6, { y: capY + 0.12, ry: Math.PI / 6 }),
      { colorHex: 0xd4e9f7 },
    );
    baseBatch.add(
      detailMat,
      cone(0.24, 0.28, 6, { y: capY + 0.28, ry: Math.PI / 6 }),
      { colorHex: 0xc2dff2 },
    );

    // Subtle ice-rimmed etched runes on stone faces (restrained cold emissive, NO neon washout)
    const runeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xb6e3ff,
        emissive: 0x38bdf8,
        emissiveIntensity: clampedTier === 1 ? 0.34 : clampedTier === 2 ? 0.42 : 0.48,
        roughness: 0.42,
        metalness: 0.1,
      }),
    );
    const addRuneGlyph = (x: number, y: number, z: number, ry: number) => {
      baseBatch.add(runeMat, box(0.032, 0.30, 0.024, { x, y, z, ry }), {
        castShadow: false,
        receiveShadow: false,
      });
      baseBatch.add(
        runeMat,
        box(0.14, 0.028, 0.024, { x, y: y + 0.06, z, ry, rz: 0.55 }),
        { castShadow: false, receiveShadow: false },
      );
      baseBatch.add(
        runeMat,
        box(0.12, 0.028, 0.024, { x, y: y - 0.04, z, ry, rz: -0.55 }),
        { castShadow: false, receiveShadow: false },
      );
    };
    addRuneGlyph(0, baseH + 0.34, 0.26, 0);
    addRuneGlyph(0, baseH + 0.34, -0.26, Math.PI);
    addRuneGlyph(0.30, baseH + 0.32, 0, Math.PI / 2);
    addRuneGlyph(-0.30, baseH + 0.32, 0, -Math.PI / 2);

    if (clampedTier >= 3) {
      // T3: 4 outer iron-bound boundary stones + PathA/PathB specialization
      const wardCount = branch === TowerBranch.PathA ? 6 : 4;
      const wardRadius = branch === TowerBranch.PathA ? 0.84 : 0.76;
      for (let i = 0; i < wardCount; i++) {
        const ang = (i * Math.PI * 2) / wardCount + Math.PI / 6;
        const wx = Math.cos(ang) * wardRadius;
        const wz = Math.sin(ang) * wardRadius;
        baseBatch.add(
          pbr.granite,
          box(0.18, 0.44, 0.18, { x: wx, y: 0.22, z: wz, ry: -ang }),
        );
        baseBatch.add(
          detailMat,
          cone(0.12, 0.14, 4, { x: wx, y: 0.49, z: wz, ry: -ang }),
          { colorHex: 0xcbe4f5 },
        );
        if (branch === TowerBranch.PathA) {
          addRuneGlyph(wx * 1.09, 0.28, wz * 1.09, -ang + Math.PI / 2);
        }
      }
      if (branch === TowerBranch.PathB) {
        // Brittle Frost: jagged iron-clamped glacial slate crests flanking capstone
        for (let i = 0; i < 4; i++) {
          const ang = (i * Math.PI) / 2 + Math.PI / 4;
          baseBatch.add(
            pbr.orcIron,
            box(0.08, 0.34, 0.14, {
              x: Math.cos(ang) * 0.32,
              y: capY + 0.18,
              z: Math.sin(ang) * 0.32,
              ry: -ang,
              rz: -0.24,
            }),
          );
        }
      }
    }

    // 2. yawGroup — Grounded rotating iron rune-compass collar (rotates smoothly via engine ambient animation)
    yawGroup.position.y = baseH + 0.04;
    yawBatch.add(pbr.orcIron, torus(0.56, 0.036, 6, 16, { rx: Math.PI / 2 }));
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      yawBatch.add(
        pbr.orcIron,
        box(0.09, 0.08, 0.12, { x: Math.cos(ang) * 0.56, y: 0.02, z: Math.sin(ang) * 0.56, ry: -ang }),
      );
    }

    // 3. pitchGroup & 4. fxGroup
    pitchGroup.position.y = 0.6;
    if (clampedTier >= 2) {
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2 + Math.PI / 4;
        fxBatch.add(
          detailMat,
          box(0.06, 0.03, 0.22, { x: Math.cos(ang) * 0.62, y: 0.02, z: Math.sin(ang) * 0.62, ry: -ang }),
          { colorHex: 0xd4eaf7, castShadow: false },
        );
      }
    }

    muzzleOffset.set(0, capY + 0.42, 0);
  } else if (archetype === TowerArchetype.DwarvenTrebuchet) {
    const tierScale = clampedTier === 1 ? 1.0 : clampedTier === 2 ? 1.12 : 1.24;
    const baseTopY = clampedTier === 1 ? 0.44 : clampedTier === 2 ? 0.56 : 0.68;
    const axleY = 0.94 * tierScale;
    addTowerFoundation(baseBatch, pbr, clampedTier, branch);

    // 1. baseGroup — Heavy beveled Khazad geometric stonework base
    const lowerH = baseTopY * 0.62;
    const upperH = baseTopY * 0.40;
    baseBatch.add(
      pbr.ashlar,
      cyl(0.84, 0.92, lowerH, 8, { y: lowerH * 0.5, ry: Math.PI / 8 }),
    );
    baseBatch.add(
      pbr.ashlar,
      cyl(0.74, 0.84, upperH, 8, { y: baseTopY - upperH * 0.5, ry: Math.PI / 8 }),
    );

    // 4 heavy beveled Khazad corner buttresses
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      const bx = Math.cos(ang) * 0.72;
      const bz = Math.sin(ang) * 0.72;
      baseBatch.add(
        pbr.ashlar,
        box(0.28, baseTopY * 0.86, 0.34, { x: bx, y: baseTopY * 0.43, z: bz, ry: -ang + Math.PI / 2 }),
      );
      if (clampedTier >= 2) {
        // Riveted Khazad iron/bronze corner armor plating
        baseBatch.add(
          detailMat,
          box(0.30, 0.14, 0.36, { x: bx, y: baseTopY * 0.78, z: bz, ry: -ang + Math.PI / 2 }),
          { colorHex: clampedTier === 3 ? 0xb8964e : 0x353b44 },
        );
      }
    }

    if (clampedTier >= 3) {
      // T3: Stepped brass geometric frieze + Dwarven crimson/ochre war banners
      baseBatch.add(
        detailMat,
        torus(0.76, 0.038, 6, 8, { y: baseTopY - 0.06, rx: Math.PI / 2, ry: Math.PI / 8 }),
        { colorHex: 0xc29346 },
      );
      const bannerColor = branch === TowerBranch.PathA ? 0x8f2d14 : 0x7a1f1f;
      [-0.78, 0.78].forEach((xOff) => {
        baseBatch.add(
          detailMat,
          box(0.04, 0.46, 0.28, { x: xOff, y: baseTopY - 0.28, z: 0 }),
          { colorHex: bannerColor },
        );
      });
    }

    // 2. yawGroup — Turntable deck & braced dark-oak siege A-frame
    yawGroup.position.y = baseTopY;
    yawBatch.add(pbr.orcIron, cyl(0.64, 0.68, 0.06, 16, { y: 0.03 }));
    yawBatch.add(pbr.charredTimber, box(0.92, 0.09, 1.16, { y: 0.08 }));

    // Twin side sill beams & braced triangular A-frames
    [-0.38, 0.38].forEach((xSide) => {
      yawBatch.add(pbr.charredTimber, box(0.13, 0.12, 1.16, { x: xSide, y: 0.16 }));
      // Front & rear angled A-frame legs converging on axle (xSide, axleY, 0)
      yawBatch.add(
        pbr.charredTimber,
        rodBetween(xSide, 0.18, 0.44, xSide, axleY, 0, 0.065, 0.08, 4),
      );
      yawBatch.add(
        pbr.charredTimber,
        rodBetween(xSide, 0.18, -0.44, xSide, axleY, 0, 0.065, 0.08, 4),
      );
      // Center vertical king-post brace
      yawBatch.add(
        pbr.charredTimber,
        box(0.10, axleY - 0.20, 0.10, { x: xSide, y: 0.16 + (axleY - 0.20) * 0.5 }),
      );
      // Iron apex axle bearing gusset
      yawBatch.add(pbr.orcIron, box(0.16, 0.18, 0.20, { x: xSide, y: axleY }));
      if (clampedTier >= 2) {
        // Reinforced iron armor cheek plates on A-frame bases
        yawBatch.add(pbr.orcIron, box(0.15, 0.24, 0.22, { x: xSide, y: 0.28, z: 0.34 }));
        yawBatch.add(pbr.orcIron, box(0.15, 0.24, 0.22, { x: xSide, y: 0.28, z: -0.34 }));
      }
    });

    // Cross-ties & rear windlass drum
    yawBatch.add(pbr.charredTimber, box(0.88, 0.10, 0.12, { y: 0.38, z: -0.30 }));
    yawBatch.add(pbr.charredTimber, box(0.88, 0.10, 0.12, { y: 0.38, z: 0.30 }));
    yawBatch.add(
      pbr.orcIron,
      cyl(0.09, 0.09, 0.68, 8, { y: 0.28, z: -0.46, rz: Math.PI / 2 }),
    );

    // 3. pitchGroup — Pivoting throwing arm centered right at axle (0, axleY, 0)
    // Rest pose: -0.38 rad (tail -Z lowered near windlass, counterweight +Z raised). Release swings toward +0.92 rad.
    pitchGroup.position.set(0, axleY, 0);
    pitchGroup.rotation.x = -0.38;
    pitchGroup.userData.restPitch = -0.38;
    pitchGroup.userData.releasePitch = 0.92;

    const armTailLen = 0.98 * tierScale;
    const armFrontLen = 0.36;
    const totalArmLen = armTailLen + armFrontLen;
    const armCenterZ = (armFrontLen - armTailLen) * 0.5;

    // Iron pivot axle
    pitchBatch.add(detailMat, cyl(0.055, 0.055, 0.94, 8, { rz: Math.PI / 2 }), {
      colorHex: 0x323842,
    });
    // Throwing beam + iron reinforcement straps
    pitchBatch.add(
      detailMat,
      box(0.14, 0.14, totalArmLen, { z: armCenterZ }),
      { colorHex: 0x4b3624 },
    );
    pitchBatch.add(detailMat, box(0.17, 0.17, 0.24, { z: 0 }), { colorHex: 0x2d333c });
    pitchBatch.add(detailMat, box(0.16, 0.16, 0.12, { z: -armTailLen * 0.55 }), {
      colorHex: 0x2d333c,
    });

    // Sling cup & payload at tail end (-Z)
    const payloadZ = -armTailLen + 0.06;
    pitchBatch.add(detailMat, box(0.24, 0.08, 0.24, { y: 0.08, z: payloadZ }), {
      colorHex: 0x2d333c,
    });
    if (clampedTier === 3 && branch === TowerBranch.PathA) {
      // Pitch Pot: iron-hooped incendiary cauldron + warm amber pitch core
      pitchBatch.add(detailMat, cyl(0.20, 0.14, 0.24, 8, { y: 0.22, z: payloadZ }), {
        colorHex: 0x252a30,
      });
      pitchBatch.add(detailMat, sphere(0.14, 6, 5, { y: 0.30, z: payloadZ }), {
        colorHex: 0xea580c,
      });
    } else {
      const boulderR = clampedTier === 3 && branch === TowerBranch.PathB ? 0.27 : 0.21;
      pitchBatch.add(detailMat, dodeca(boulderR, { y: 0.22, z: payloadZ }), {
        colorHex: clampedTier === 3 && branch === TowerBranch.PathB ? 0x525864 : 0x737982,
      });
    }

    // Suspended counterweight box on front (+Z) end of arm
    const cwW = clampedTier === 1 ? 0.44 : clampedTier === 2 ? 0.52 : 0.58;
    const cwH = clampedTier === 1 ? 0.34 : clampedTier === 2 ? 0.40 : 0.44;
    const cwD = clampedTier === 1 ? 0.38 : 0.44;
    pitchBatch.add(detailMat, box(0.05, 0.24, 0.06, { x: -0.20, y: -0.12, z: 0.34 }), {
      colorHex: 0x2d333c,
    });
    pitchBatch.add(detailMat, box(0.05, 0.24, 0.06, { x: 0.20, y: -0.12, z: 0.34 }), {
      colorHex: 0x2d333c,
    });
    pitchBatch.add(detailMat, box(cwW, cwH, cwD, { y: -0.32, z: 0.34 }), {
      colorHex: 0x3b2d22,
    });
    pitchBatch.add(detailMat, box(cwW + 0.04, 0.08, cwD + 0.04, { y: -0.20, z: 0.34 }), {
      colorHex: clampedTier >= 3 ? 0xb8964e : 0x2d333c,
    });
    pitchBatch.add(detailMat, box(cwW + 0.04, 0.08, cwD + 0.04, { y: -0.44, z: 0.34 }), {
      colorHex: 0x2d333c,
    });

    if (clampedTier >= 2) {
      fxBatch.add(
        detailMat,
        box(0.03, 0.22, 0.28, { x: 0.42, y: 0.62, z: -0.36 }),
        { colorHex: 0x8f2d14, castShadow: false },
      );
    }

    muzzleOffset.set(0, baseTopY + axleY + 0.22, payloadZ);
  } else if (archetype === TowerArchetype.IronwoodBallista) {
    const tierScale = clampedTier === 1 ? 1.0 : clampedTier === 2 ? 1.12 : 1.22;
    const baseTopY = clampedTier === 1 ? 0.56 : clampedTier === 2 ? 0.72 : 0.86;
    addTowerFoundation(baseBatch, pbr, clampedTier, branch);

    // 1. baseGroup — Gondorian ashlar stone drum & buttresses
    baseBatch.add(pbr.ashlar, cyl(0.84, 0.90, 0.18, 8, { y: 0.09, ry: Math.PI / 8 }));
    baseBatch.add(
      pbr.ashlar,
      cyl(0.74, 0.84, baseTopY - 0.16, 8, { y: 0.16 + (baseTopY - 0.16) * 0.5, ry: Math.PI / 8 }),
    );

    if (clampedTier >= 2) {
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2 + Math.PI / 4;
        baseBatch.add(
          pbr.ashlar,
          box(0.22, baseTopY * 0.82, 0.26, {
            x: Math.cos(ang) * 0.74,
            y: baseTopY * 0.41,
            z: Math.sin(ang) * 0.74,
            ry: -ang + Math.PI / 2,
          }),
        );
      }
      baseBatch.add(
        detailMat,
        torus(0.75, 0.035, 6, 8, { y: baseTopY - 0.05, rx: Math.PI / 2, ry: Math.PI / 8 }),
        { colorHex: clampedTier === 3 ? 0xcbd5e1 : 0x3b424c },
      );
    }

    if (clampedTier >= 3) {
      // Gondorian navy & silver banners
      [-0.76, 0.76].forEach((xOff) => {
        baseBatch.add(
          detailMat,
          box(0.04, 0.52, 0.28, { x: xOff, y: baseTopY - 0.34, z: 0 }),
          { colorHex: 0x1e3a5f },
        );
        baseBatch.add(
          detailMat,
          box(0.05, 0.08, 0.30, { x: xOff, y: baseTopY - 0.58, z: 0 }),
          { colorHex: 0xcbd5e1 },
        );
      });
    }

    // 2. yawGroup — Rotating iron gear ring & reinforced Gondorian/ironwood timber carriage
    yawGroup.position.y = baseTopY;
    yawBatch.add(pbr.orcIron, cyl(0.66, 0.70, 0.08, 16, { y: 0.04 }));
    for (let i = 0; i < 12; i++) {
      const ang = (i * Math.PI * 2) / 12;
      yawBatch.add(
        pbr.orcIron,
        box(0.09, 0.07, 0.11, { x: Math.cos(ang) * 0.70, y: 0.04, z: Math.sin(ang) * 0.70, ry: -ang }),
      );
    }

    // Timber carriage base & trunnion cheeks
    yawBatch.add(pbr.charredTimber, box(0.68, 0.10, 0.96, { y: 0.12 }));
    [-0.22, 0.22].forEach((xOff) => {
      yawBatch.add(pbr.charredTimber, box(0.11, 0.30, 0.56, { x: xOff, y: 0.28, z: 0.04 }));
      yawBatch.add(pbr.orcIron, box(0.13, 0.10, 0.14, { x: xOff, y: 0.38, z: 0.04 }));
    });
    // Rear winch crank assembly
    yawBatch.add(pbr.orcIron, cyl(0.07, 0.07, 0.54, 8, { y: 0.24, z: -0.44, rz: Math.PI / 2 }));

    if (clampedTier === 3 && branch === TowerBranch.PathB) {
      // Giantslayer: reinforced front iron mantlet shield on carriage
      yawBatch.add(pbr.orcIron, box(0.92, 0.38, 0.08, { y: 0.34, z: 0.42 }));
    }

    // 3. pitchGroup — Bolt rail, twin torsion bow limbs, taut bowstring & heavy bolt (+Z recoil axis)
    pitchGroup.position.set(0, 0.38, 0.04);
    pitchGroup.userData.restZ = 0.04;
    pitchGroup.userData.recoilZ = -0.22;

    const railLen = 1.46 * tierScale;
    // Grooved timber stock / bolt rail + iron head yoke
    pitchBatch.add(
      detailMat,
      box(0.18, 0.13, railLen, { y: 0, z: 0.10 }),
      { colorHex: 0x4b3624 },
    );
    pitchBatch.add(
      detailMat,
      box(0.64, 0.14, 0.22, { y: 0.02, z: 0.54 * tierScale }),
      { colorHex: 0x2f353f },
    );
    // Rear trigger housing
    pitchBatch.add(detailMat, box(0.22, 0.16, 0.22, { y: 0.04, z: -0.50 * tierScale }), {
      colorHex: 0x2f353f,
    });

    // Twin torsion-coil drums & swept ironwood bow limbs
    const limbSpan = 0.62 * tierScale;
    const headZ = 0.54 * tierScale;
    [-1, 1].forEach((side) => {
      pitchBatch.add(
        detailMat,
        cyl(0.12, 0.12, 0.28, 8, { x: side * 0.26, y: 0.03, z: headZ }),
        { colorHex: 0x3b2d22 },
      );
      if (clampedTier >= 2) {
        pitchBatch.add(
          detailMat,
          cyl(0.10, 0.10, 0.26, 8, { x: side * 0.42, y: 0.03, z: headZ - 0.04 }),
          { colorHex: clampedTier === 3 ? 0xb8964e : 0x2f353f },
        );
      }
      // Swept limb
      pitchBatch.add(
        detailMat,
        box(limbSpan, 0.09, 0.14, {
          x: side * (0.28 + limbSpan * 0.42),
          y: 0.03,
          z: headZ - 0.12,
          ry: side * 0.34,
        }),
        { colorHex: 0x4b3624 },
      );
      // Limb tip iron cap
      const tipX = side * (0.28 + limbSpan * 0.88);
      const tipZ = headZ - 0.26;
      pitchBatch.add(
        detailMat,
        box(0.09, 0.11, 0.12, { x: tipX, y: 0.03, z: tipZ }),
        { colorHex: 0x2f353f },
      );
      // Taut bowstring from tip back to trigger lock
      pitchBatch.add(
        detailMat,
        rodBetween(tipX, 0.06, tipZ, 0, 0.07, -0.32 * tierScale, 0.012, 0.012, 4),
        { colorHex: 0xd6d3d1 },
      );
    });

    // Heavy siege bolt loaded on rail pointing +Z
    const boltColor =
      clampedTier === 3 && branch === TowerBranch.PathA
        ? 0xd9a84e
        : clampedTier === 3 && branch === TowerBranch.PathB
          ? 0xdc2626
          : 0x9ca3af;
    pitchBatch.add(
      detailMat,
      cyl(0.03, 0.036, 1.24 * tierScale, 6, { y: 0.09, z: 0.20, rx: Math.PI / 2 }),
      { colorHex: 0x5c3d28 },
    );
    pitchBatch.add(
      detailMat,
      cone(0.075, 0.26, 4, { y: 0.09, z: 0.88 * tierScale, rx: Math.PI / 2 }),
      { colorHex: boltColor },
    );

    if (clampedTier >= 2) {
      fxBatch.add(
        detailMat,
        box(0.03, 0.18, 0.30, { x: -0.30, y: 0.44, z: -0.44 }),
        { colorHex: 0x1e3a5f, castShadow: false },
      );
    }

    muzzleOffset.set(0, baseTopY + 0.47, 0.04 + 0.88 * tierScale + 0.13);
  } else {
    // WizardsBeacon — Austere stepped stone tower topped with wrought-iron brazier cradle & warm-white/amber arcane hearth flame
    const tierScale = clampedTier === 1 ? 1.0 : clampedTier === 2 ? 1.14 : 1.28;
    const step1H = 0.42;
    const step2H = 0.62 * tierScale;
    const step3H = 0.54 * tierScale;
    const corniceY = step1H + step2H + step3H;
    const brazierY = corniceY + 0.14;
    addTowerFoundation(baseBatch, pbr, clampedTier, branch);

    // 1. baseGroup — Austere stepped Gondorian watch-beacon stonework + wrought-iron brazier cradle
    baseBatch.add(pbr.ashlar, cyl(0.84, 0.92, step1H, 8, { y: step1H * 0.5, ry: Math.PI / 8 }));
    baseBatch.add(
      pbr.ashlar,
      cyl(0.62, 0.74, step2H, 8, { y: step1H + step2H * 0.5, ry: Math.PI / 8 }),
    );
    baseBatch.add(
      pbr.ashlar,
      cyl(0.46, 0.58, step3H, 8, { y: step1H + step2H + step3H * 0.5, ry: Math.PI / 8 }),
    );
    // Top stone cornice platform supporting brazier
    baseBatch.add(pbr.ashlar, cyl(0.58, 0.48, 0.14, 8, { y: corniceY + 0.07, ry: Math.PI / 8 }));

    // 4 austere corner buttresses & narrow dark slit embrasures
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      baseBatch.add(
        pbr.ashlar,
        box(0.20, step1H + step2H * 0.85, 0.24, {
          x: Math.cos(ang) * 0.72,
          y: (step1H + step2H * 0.85) * 0.5,
          z: Math.sin(ang) * 0.72,
          ry: -ang + Math.PI / 2,
        }),
      );
      const slitAng = (i * Math.PI) / 2;
      baseBatch.add(
        detailMat,
        box(0.10, 0.30, 0.06, {
          x: Math.sin(slitAng) * 0.64,
          y: step1H + step2H * 0.55,
          z: Math.cos(slitAng) * 0.64,
          ry: slitAng,
        }),
        { colorHex: 0x151922 },
      );
    }

    // Wrought-iron brazier cradle bowl & curved iron clasp ribs
    baseBatch.add(pbr.orcIron, cyl(0.32, 0.38, 0.10, 8, { y: brazierY + 0.05 }));
    baseBatch.add(pbr.orcIron, cyl(0.54, 0.32, 0.24, 8, { y: brazierY + 0.20, ry: Math.PI / 8 }));
    baseBatch.add(
      pbr.orcIron,
      torus(0.54, 0.045, 6, 16, { y: brazierY + 0.32, rx: Math.PI / 2 }),
    );
    const ribCount = clampedTier >= 2 ? 6 : 4;
    for (let i = 0; i < ribCount; i++) {
      const ang = (i * Math.PI * 2) / ribCount;
      baseBatch.add(
        pbr.orcIron,
        rodBetween(
          Math.cos(ang) * 0.48,
          corniceY + 0.10,
          Math.sin(ang) * 0.48,
          Math.cos(ang) * 0.57,
          brazierY + 0.32,
          Math.sin(ang) * 0.57,
          0.032,
          0.04,
          5,
        ),
      );
    }

    if (clampedTier >= 2) {
      // T2+: Wrought-iron parapet collar & warm bronze heraldic ring
      baseBatch.add(
        detailMat,
        torus(0.58, 0.032, 6, 8, { y: corniceY + 0.12, rx: Math.PI / 2, ry: Math.PI / 8 }),
        { colorHex: 0xb8964e },
      );
    }

    if (clampedTier >= 3) {
      // T3: Istari/Gondor banners + PathA/PathB wrought-iron superstructure
      [-0.66, 0.66].forEach((xOff) => {
        baseBatch.add(
          detailMat,
          box(0.04, 0.56, 0.28, { x: xOff, y: step1H + step2H * 0.45, z: 0 }),
          { colorHex: 0x24324a },
        );
        baseBatch.add(
          detailMat,
          box(0.05, 0.08, 0.30, { x: xOff, y: step1H + step2H * 0.45 - 0.28, z: 0 }),
          { colorHex: 0xc8a252 },
        );
      });

      if (branch === TowerBranch.PathA) {
        // Tempest Spire: 4 wrought-iron storm-conductor prongs flanking the brazier
        for (let i = 0; i < 4; i++) {
          const ang = (i * Math.PI) / 2 + Math.PI / 4;
          baseBatch.add(
            pbr.orcIron,
            rodBetween(
              Math.cos(ang) * 0.56,
              brazierY + 0.28,
              Math.sin(ang) * 0.56,
              Math.cos(ang) * 0.64,
              brazierY + 0.86,
              Math.sin(ang) * 0.64,
              0.02,
              0.04,
              5,
            ),
          );
          baseBatch.add(
            detailMat,
            cone(0.042, 0.12, 4, {
              x: Math.cos(ang) * 0.64,
              y: brazierY + 0.92,
              z: Math.sin(ang) * 0.64,
            }),
            { colorHex: 0xd4a656 },
          );
        }
      } else {
        // Starlight Conclave: intersecting wrought-iron & bronze astrolabe meridian arches over brazier
        baseBatch.add(
          detailMat,
          torus(0.66, 0.032, 6, 20, { y: brazierY + 0.42, rx: 0.25 }),
          { colorHex: 0xc2984b },
        );
        baseBatch.add(
          pbr.orcIron,
          torus(0.66, 0.03, 6, 20, { y: brazierY + 0.42, ry: Math.PI / 2, rx: -0.25 }),
        );
      }
    }

    // 2. yawGroup & 3. pitchGroup — Inner brazier grate & glowing ember coal bed (rotates flame gently without spinning stone)
    yawGroup.position.y = brazierY + 0.24;
    yawBatch.add(pbr.orcIron, torus(0.40, 0.025, 5, 12, { y: 0.02, rx: Math.PI / 2 }));
    yawBatch.add(pbr.orcIron, box(0.76, 0.03, 0.05, { y: 0.02 }));
    yawBatch.add(pbr.orcIron, box(0.05, 0.03, 0.76, { y: 0.02 }));

    // 4. fxGroup — Restrained warm-white / amber arcane hearth flame & ember bed (NO neon washout)
    const flameMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xff9c38,
        emissiveIntensity: 0.62,
        roughness: 0.35,
        metalness: 0.0,
        vertexColors: true,
      }),
    );
    pitchGroup.position.y = 0.04;
    fxGroup.position.y = 0.04;
    fxGroup.userData.hearthFlameMat = flameMat;
    fxGroup.userData.baseEmissiveIntensity = 0.62;

    // Glowing coal bed seated inside brazier bowl + warm-white inner core + amber outer curling hearth tongues
    fxBatch.add(
      flameMat,
      cyl(0.36, 0.26, 0.10, 8, { y: 0 }),
      { colorHex: 0x9a3412, castShadow: false, receiveShadow: false },
    );
    fxBatch.add(
      flameMat,
      cone(0.18, 0.62 * tierScale, 6, { y: 0.06 + 0.28 * tierScale }),
      { colorHex: 0xfff5d6, castShadow: false, receiveShadow: false },
    );
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + 0.35;
      fxBatch.add(
        flameMat,
        cone(0.12, 0.42 * tierScale, 5, {
          x: Math.cos(ang) * 0.16,
          y: 0.06 + 0.18 * tierScale,
          z: Math.sin(ang) * 0.16,
          rx: Math.sin(ang) * 0.22,
          rz: -Math.cos(ang) * 0.22,
        }),
        { colorHex: i % 2 === 0 ? 0xffbe5c : 0xff9436, castShadow: false, receiveShadow: false },
      );
    }

    muzzleOffset.set(0, brazierY + 0.34 + 0.59 * tierScale, 0);
  }

  baseBatch.flush(baseGroup, trackGeo);
  yawBatch.flush(yawGroup, trackGeo);
  pitchBatch.flush(pitchGroup, trackGeo);
  fxBatch.flush(fxGroup, trackGeo);

  yawGroup.add(pitchGroup);
  yawGroup.add(fxGroup);
  root.add(baseGroup);
  root.add(yawGroup);

  return {
    root,
    baseGroup,
    yawGroup,
    pitchGroup,
    fxGroup,
    headGroup: yawGroup,
    muzzleOffset,
    dispose: () => {
      localGeos.forEach((g) => g.dispose());
      localMats.forEach((m) => m.dispose());
    },
  };
}
