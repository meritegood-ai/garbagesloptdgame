import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PBR_TEX_SIZE } from './graphicsConfig';
import {
  getTolkienPbrMaterials,
  PbrMaterialSet,
  TOWER_ATLAS_COLUMNS,
  TOWER_ATLAS_GUTTER,
  TOWER_ATLAS_ROWS,
  TOWER_ATLAS_TILE,
  TOWER_ATLAS_TILE_SIZE,
} from './pbrMaterialFactory';
import { buildArticulatedTolkienTower } from './towerMeshBuilder';
import { TowerArchetype, TowerBranch } from './types';

export interface TowerRenderSample {
  archetype: TowerArchetype;
  tier: number;
  branch: TowerBranch;
  position: THREE.Vector3;
  yaw: number;
  pitch: number;
  recoil: number;
  barrelSide: number;
}

interface TowerBucket {
  key: number;
  capacity: number;
  count: number;
  base: THREE.InstancedMesh;
  yaw: THREE.InstancedMesh;
  pitch: THREE.InstancedMesh | null;
  barrels: THREE.InstancedMesh | null;
  baseGeo: THREE.BufferGeometry;
  yawGeo: THREE.BufferGeometry;
  pitchGeo: THREE.BufferGeometry | null;
  barrelGeo: THREE.BufferGeometry | null;
  yawOffsetY: number;
  pitchOffset: THREE.Vector3;
  restPitch: number;
  releasePitch: number;
  restZ: number;
  recoilZ: number;
  barrelTipZ: number;
  barrelLocalY: number;
}

const BUCKET_CAPACITY = 16;

const ARCHETYPE_INDEX: Record<TowerArchetype, number> = {
  [TowerArchetype.ElvenWatchtower]: 0,
  [TowerArchetype.FrostRuneCairn]: 1,
  [TowerArchetype.DwarvenTrebuchet]: 2,
  [TowerArchetype.IronwoodBallista]: 3,
  [TowerArchetype.WizardsBeacon]: 4,
};

const BRANCH_INDEX: Record<TowerBranch, number> = {
  [TowerBranch.None]: 0,
  [TowerBranch.PathA]: 1,
  [TowerBranch.PathB]: 2,
};

// Pre-allocated scratch math objects (zero per-frame allocations)
const _mat = new THREE.Matrix4();
const _yawMat = new THREE.Matrix4();
const _localMat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _localPos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _localQuat = new THREE.Quaternion();
const _scale = new THREE.Vector3(1, 1, 1);
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _localEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const _tmpColor = new THREE.Color();

function resolveMaterialTint(mat: THREE.Material): number {
  const std = mat as THREE.MeshStandardMaterial;
  if (std.emissive && std.emissive.getHex() !== 0x000000) {
    return std.emissive.getHex();
  }
  if (std.color) {
    return std.color.getHex();
  }
  return 0xffffff;
}

function getAtlasTile(mat: THREE.Material, pbr: PbrMaterialSet): number {
  if (mat === pbr.ashlar || mat === pbr.slateRoof) return TOWER_ATLAS_TILE.ashlar;
  if (mat === pbr.granite) return TOWER_ATLAS_TILE.granite;
  if (mat === pbr.charredTimber) return TOWER_ATLAS_TILE.timber;
  if (mat === pbr.orcIron) return TOWER_ATLAS_TILE.iron;
  if (mat === pbr.burnishedBrass) return TOWER_ATLAS_TILE.bronze;
  return TOWER_ATLAS_TILE.detail;
}

function remapGeometryUv(
  geometry: THREE.BufferGeometry,
  tile: number,
  repeatX: number,
  repeatY: number,
): void {
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
  const col = tile % TOWER_ATLAS_COLUMNS;
  const row = Math.floor(tile / TOWER_ATLAS_COLUMNS);
  const gutter = TOWER_ATLAS_GUTTER / TOWER_ATLAS_TILE_SIZE;
  const inner = 1 - gutter * 2;
  const values = new Float32Array(uv.count * 2);
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i) * repeatX;
    const v = uv.getY(i) * repeatY;
    const wrappedU = u - Math.floor(u);
    const wrappedV = v - Math.floor(v);
    values[i * 2] = (col + gutter + wrappedU * inner) / TOWER_ATLAS_COLUMNS;
    values[i * 2 + 1] = (TOWER_ATLAS_ROWS - row - gutter - wrappedV * inner) / TOWER_ATLAS_ROWS;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(values, 2));
}

function mergeGroupGeometries(
  group: THREE.Object3D,
  referenceGroup: THREE.Object3D,
  pbr: PbrMaterialSet,
): THREE.BufferGeometry | null {
  const parts: THREE.BufferGeometry[] = [];
  const refInv = new THREE.Matrix4().copy(referenceGroup.matrixWorld).invert();
  const relMat = new THREE.Matrix4();

  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;

    const cloned = mesh.geometry.clone();
    const nonIndexed = cloned.index ? cloned.toNonIndexed() : cloned;
    if (nonIndexed !== cloned) cloned.dispose();

    relMat.multiplyMatrices(refInv, mesh.matrixWorld);
    nonIndexed.applyMatrix4(relMat);

    if (!nonIndexed.getAttribute('normal')) {
      nonIndexed.computeVertexNormals();
    }
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const posCount = nonIndexed.getAttribute('position').count;
    if (!nonIndexed.getAttribute('uv')) {
      nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posCount * 2), 2));
    }
    const texture = mat ? (mat as THREE.MeshStandardMaterial).map : null;
    const tile = mat ? getAtlasTile(mat, pbr) : TOWER_ATLAS_TILE.detail;
    remapGeometryUv(
      nonIndexed,
      tile,
      texture?.repeat.x ?? 1,
      texture?.repeat.y ?? 1,
    );

    if (!nonIndexed.getAttribute('color')) {
      const hex = mat ? resolveMaterialTint(mat) : 0xffffff;
      _tmpColor.setHex(hex);
      const colors = new Float32Array(posCount * 3);
      for (let i = 0; i < posCount; i++) {
        colors[i * 3] = _tmpColor.r;
        colors[i * 3 + 1] = _tmpColor.g;
        colors[i * 3 + 2] = _tmpColor.b;
      }
      nonIndexed.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }

    for (const attrName of Object.keys(nonIndexed.attributes)) {
      if (
        attrName !== 'position' &&
        attrName !== 'normal' &&
        attrName !== 'uv' &&
        attrName !== 'color'
      ) {
        nonIndexed.deleteAttribute(attrName);
      }
    }

    parts.push(nonIndexed);
  });

  if (parts.length === 0) return null;

  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  if (parts.length > 1) {
    parts.forEach((p) => p.dispose());
  }
  if (merged) {
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
  }
  return merged;
}

export class TowerInstancedRenderer {
  private readonly scene: THREE.Scene;
  private readonly maxAnisotropy: number;
  private readonly pbr: PbrMaterialSet;
  private readonly sharedMaterial: THREE.MeshStandardMaterial;
  private readonly buckets: TowerBucket[] = [];
  private readonly bucketsByKey: Array<TowerBucket | undefined> = new Array(45);

  constructor(scene: THREE.Scene, maxAnisotropy = 8) {
    this.scene = scene;
    this.maxAnisotropy = maxAnisotropy;
    this.pbr = getTolkienPbrMaterials(PBR_TEX_SIZE, maxAnisotropy);
    this.sharedMaterial = this.pbr.towerAtlas;
  }

  private getOrCreateBucket(
    archetype: TowerArchetype,
    tier: number,
    branch: TowerBranch,
  ): TowerBucket {
    const clampedTier = Math.max(1, Math.min(3, tier));
    const effectiveBranch = clampedTier >= 3 ? branch : TowerBranch.None;
    const key =
      ARCHETYPE_INDEX[archetype] * 9 +
      (clampedTier - 1) * 3 +
      BRANCH_INDEX[effectiveBranch];

    const existing = this.bucketsByKey[key];
    if (existing) return existing;

    const rig = buildArticulatedTolkienTower(
      archetype,
      clampedTier,
      effectiveBranch,
      this.maxAnisotropy,
    );
    rig.root.updateMatrixWorld(true);

    const baseGeo =
      mergeGroupGeometries(rig.baseGroup, rig.baseGroup, this.pbr) ??
      new THREE.BoxGeometry(0.5, 0.5, 0.5);
    const pitchGeo = mergeGroupGeometries(rig.pitchGroup, rig.pitchGroup, this.pbr);
    const yawGeo = this.extractYawOnlyGeometry(rig.yawGroup, rig.pitchGroup);
    let barrelGeo: THREE.BufferGeometry | null = null;
    if (archetype === TowerArchetype.IronwoodBallista) {
      const barrelGeometry = new THREE.CylinderGeometry(0.055, 0.055, 0.76, 8);
      barrelGeometry.rotateX(Math.PI / 2);
      const barrelGroup = new THREE.Group();
      const barrelMesh = new THREE.Mesh(barrelGeometry, this.pbr.orcIron);
      barrelGroup.add(barrelMesh);
      barrelGroup.updateMatrixWorld(true);
      barrelGeo = mergeGroupGeometries(barrelGroup, barrelGroup, this.pbr);
      barrelGeometry.dispose();
    }

    const baseInst = new THREE.InstancedMesh(baseGeo, this.sharedMaterial, BUCKET_CAPACITY);
    baseInst.count = 0;
    baseInst.visible = false;
    baseInst.castShadow = true;
    baseInst.receiveShadow = true;
    baseInst.frustumCulled = false;

    const yawInst = new THREE.InstancedMesh(yawGeo, this.sharedMaterial, BUCKET_CAPACITY);
    yawInst.count = 0;
    yawInst.visible = false;
    yawInst.castShadow = true;
    yawInst.receiveShadow = true;
    yawInst.frustumCulled = false;

    this.scene.add(baseInst);
    this.scene.add(yawInst);

    let pitchInst: THREE.InstancedMesh | null = null;
    if (pitchGeo) {
      pitchInst = new THREE.InstancedMesh(pitchGeo, this.sharedMaterial, BUCKET_CAPACITY);
      pitchInst.count = 0;
      pitchInst.visible = false;
      pitchInst.castShadow = false;
      pitchInst.receiveShadow = true;
      pitchInst.frustumCulled = false;
      this.scene.add(pitchInst);
    }

    let barrelsInst: THREE.InstancedMesh | null = null;
    if (barrelGeo) {
      barrelsInst = new THREE.InstancedMesh(
        barrelGeo,
        this.sharedMaterial,
        BUCKET_CAPACITY * 2,
      );
      barrelsInst.count = 0;
      barrelsInst.visible = false;
      barrelsInst.castShadow = false;
      barrelsInst.receiveShadow = true;
      barrelsInst.frustumCulled = false;
      this.scene.add(barrelsInst);
    }

    const restPitch = (rig.pitchGroup.userData.restPitch as number | undefined) ?? 0;
    const releasePitch = (rig.pitchGroup.userData.releasePitch as number | undefined) ?? restPitch;
    const restZ = (rig.pitchGroup.userData.restZ as number | undefined) ?? rig.pitchGroup.position.z;
    const recoilZ = (rig.pitchGroup.userData.recoilZ as number | undefined) ?? restZ;
    const tierScale = clampedTier === 1 ? 1.0 : clampedTier === 2 ? 1.12 : 1.22;
    const barrelTipZ =
      archetype === TowerArchetype.IronwoodBallista ? 0.88 * tierScale + 0.13 : 0;
    const barrelLocalY =
      archetype === TowerArchetype.IronwoodBallista ? 0.09 : 0;

    const bucket: TowerBucket = {
      key,
      capacity: BUCKET_CAPACITY,
      count: 0,
      base: baseInst,
      yaw: yawInst,
      pitch: pitchInst,
      barrels: barrelsInst,
      baseGeo,
      yawGeo,
      pitchGeo,
      barrelGeo,
      yawOffsetY: rig.yawGroup.position.y,
      pitchOffset: rig.pitchGroup.position.clone(),
      restPitch,
      releasePitch,
      restZ,
      recoilZ,
      barrelTipZ,
      barrelLocalY,
    };

    rig.dispose();

    this.buckets.push(bucket);
    this.bucketsByKey[key] = bucket;
    return bucket;
  }

  private extractYawOnlyGeometry(
    yawGroup: THREE.Object3D,
    pitchGroup: THREE.Object3D,
  ): THREE.BufferGeometry {
    // Temporarily detach pitchGroup so yawGroup traversal excludes articulated pitch meshes
    yawGroup.remove(pitchGroup);
    const merged =
      mergeGroupGeometries(yawGroup, yawGroup, this.pbr) ??
      new THREE.BoxGeometry(0.1, 0.1, 0.1);
    yawGroup.add(pitchGroup);
    return merged;
  }

  public syncTowers(samples: TowerRenderSample[], count: number): void {
    for (let i = 0; i < this.buckets.length; i++) {
      this.buckets[i].count = 0;
    }

    const limit = Math.min(count, samples.length);
    for (let i = 0; i < limit; i++) {
      const s = samples[i];
      const bucket = this.getOrCreateBucket(s.archetype, s.tier, s.branch);
      if (bucket.count >= bucket.capacity) continue;

      const idx = bucket.count++;

      // 1. Base transform (stationary on pad)
      _quat.identity();
      _mat.compose(s.position, _quat, _scale);
      bucket.base.setMatrixAt(idx, _mat);

      // 2. Yaw turntable transform
      _pos.set(s.position.x, s.position.y + bucket.yawOffsetY, s.position.z);
      _euler.set(0, s.yaw, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _yawMat.compose(_pos, _quat, _scale);
      bucket.yaw.setMatrixAt(idx, _yawMat);

      // 3. Articulated pitch/recoil transform (child of yaw)
      if (bucket.pitch) {
        const clampedRecoil = Math.max(0, Math.min(1, s.recoil));
        const localZ =
          bucket.restZ + (bucket.recoilZ - bucket.restZ) * clampedRecoil;
        const localPitch =
          bucket.restPitch +
          s.pitch +
          (bucket.releasePitch - bucket.restPitch) * clampedRecoil;

        _localPos.set(bucket.pitchOffset.x, bucket.pitchOffset.y, localZ);
        _localEuler.set(localPitch, 0, 0, 'XYZ');
        _localQuat.setFromEuler(_localEuler);
        _localMat.compose(_localPos, _localQuat, _scale);
        _mat.multiplyMatrices(_yawMat, _localMat);
        bucket.pitch.setMatrixAt(idx, _mat);
      }

      if (bucket.barrels) {
        const localPitch =
          bucket.restPitch +
          s.pitch +
          (bucket.releasePitch - bucket.restPitch) * Math.max(0, Math.min(1, s.recoil));
        const localZ =
          bucket.barrelTipZ -
          0.38 +
          (bucket.recoilZ - bucket.restZ) * Math.max(0, Math.min(1, s.recoil));
        for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
          const side = sideIndex === 0 ? -1 : 1;
          const barrelRecoil = s.barrelSide === side ? s.recoil * 0.16 : 0;
          _localPos.set(
            bucket.pitchOffset.x + side * 0.15,
            bucket.pitchOffset.y + bucket.barrelLocalY,
            localZ - barrelRecoil,
          );
          _localEuler.set(localPitch, 0, 0, 'XYZ');
          _localQuat.setFromEuler(_localEuler);
          _localMat.compose(_localPos, _localQuat, _scale);
          _mat.multiplyMatrices(_yawMat, _localMat);
          bucket.barrels.setMatrixAt(idx * 2 + sideIndex, _mat);
        }
      }
    }

    for (let i = 0; i < this.buckets.length; i++) {
      const b = this.buckets[i];
      const activeCount = b.count;
      const visible = activeCount > 0;

      b.base.count = activeCount;
      b.base.visible = visible;
      if (visible) b.base.instanceMatrix.needsUpdate = true;

      b.yaw.count = activeCount;
      b.yaw.visible = visible;
      if (visible) b.yaw.instanceMatrix.needsUpdate = true;

      if (b.pitch) {
        b.pitch.count = activeCount;
        b.pitch.visible = visible;
        if (visible) b.pitch.instanceMatrix.needsUpdate = true;
      }
      if (b.barrels) {
        b.barrels.count = activeCount * 2;
        b.barrels.visible = visible;
        if (visible) b.barrels.instanceMatrix.needsUpdate = true;
      }
    }
  }

  public refreshSkinTints(): void {
    for (let i = 0; i < this.buckets.length; i++) {
      const bucket = this.buckets[i];
      this.refreshGeometrySkinTint(bucket.baseGeo);
      this.refreshGeometrySkinTint(bucket.yawGeo);
      if (bucket.pitchGeo) this.refreshGeometrySkinTint(bucket.pitchGeo);
      if (bucket.barrelGeo) this.refreshGeometrySkinTint(bucket.barrelGeo);
    }
  }

  private refreshGeometrySkinTint(geometry: THREE.BufferGeometry): void {
    const uv = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const color = geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (!uv || !color) return;

    for (let i = 0; i < uv.count; i++) {
      const col = Math.floor(uv.getX(i) * TOWER_ATLAS_COLUMNS);
      const row = uv.getY(i) < 0.5 ? 1 : 0;
      const tile = row * TOWER_ATLAS_COLUMNS + col;
      let tint: THREE.Color | null = null;
      if (tile === TOWER_ATLAS_TILE.ashlar) tint = this.pbr.ashlar.color;
      else if (tile === TOWER_ATLAS_TILE.granite) tint = this.pbr.granite.color;
      else if (tile === TOWER_ATLAS_TILE.timber) tint = this.pbr.charredTimber.color;
      else if (tile === TOWER_ATLAS_TILE.iron) tint = this.pbr.orcIron.color;
      else if (tile === TOWER_ATLAS_TILE.bronze) tint = this.pbr.burnishedBrass.color;
      if (tint) color.setXYZ(i, tint.r, tint.g, tint.b);
    }
    color.needsUpdate = true;
  }

  public dispose(): void {
    for (let i = 0; i < this.buckets.length; i++) {
      const b = this.buckets[i];
      this.scene.remove(b.base);
      this.scene.remove(b.yaw);
      b.baseGeo.dispose();
      b.yawGeo.dispose();
      if (b.pitch) {
        this.scene.remove(b.pitch);
        b.pitchGeo?.dispose();
      }
      if (b.barrels) {
        this.scene.remove(b.barrels);
        b.barrelGeo?.dispose();
      }
    }
    this.buckets.length = 0;
    this.bucketsByKey.fill(undefined);
  }
}
