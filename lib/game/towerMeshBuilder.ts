import * as THREE from 'three';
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

export function buildArticulatedTolkienTower(
  archetype: TowerArchetype,
  tier: number,
  _branch: TowerBranch,
  maxAnisotropy = 8,
): ArticulatedTowerRig {
  const pbr = getTolkienPbrMaterials(PBR_TEX_SIZE, maxAnisotropy);
  const root = new THREE.Group();
  const baseGroup = new THREE.Group();
  const yawGroup = new THREE.Group();
  const pitchGroup = new THREE.Group();
  const fxGroup = new THREE.Group();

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

  // Tier 1: fieldstone + oak; Tier 2: dressed ashlar + iron; Tier 3: tall stepped bastion + bronze/silver trim
  const plinthMat = tier === 1 ? pbr.granite : pbr.ashlar;
  const frameMat = tier === 1 ? pbr.charredTimber : pbr.orcIron;
  const heightScale = tier === 1 ? 1.0 : tier === 2 ? 1.24 : 1.48;

  // 1. baseGroup (Static, flush at y = 0)
  const plinth = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.92, 1.08, 0.55 * heightScale, 8)),
    plinthMat,
  );
  plinth.position.y = 0.275 * heightScale;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  baseGroup.add(plinth);

  if (tier >= 2) {
    const collar = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.76, 0.86, 0.32 * heightScale, 8)),
      pbr.ashlar,
    );
    collar.position.y = 0.65 * heightScale;
    collar.castShadow = true;
    baseGroup.add(collar);
  }
  if (tier >= 3) {
    const trimMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xb8964e, roughness: 0.42, metalness: 0.72 }),
    );
    const crown = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.8, 0.8, 0.12, 8)), trimMat);
    crown.position.y = 0.84 * heightScale;
    baseGroup.add(crown);
  }

  // 2. yawGroup (Horizontal tracking)
  const yawY = (tier === 1 ? 0.62 : tier === 2 ? 0.95 : 1.28);
  yawGroup.position.y = yawY;

  const carriage = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.72, 0.24, 0.82)),
    frameMat,
  );
  carriage.castShadow = true;
  yawGroup.add(carriage);

  // 3. pitchGroup (Weapon assembly & recoil)
  pitchGroup.position.y = 0.22;
  if (archetype === TowerArchetype.ElvenWatchtower || archetype === TowerArchetype.IronwoodBallista) {
    const prod = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(archetype === TowerArchetype.IronwoodBallista ? 1.35 : 0.95, 0.1, 0.14)),
      pbr.charredTimber,
    );
    prod.position.set(0, 0.08, 0.28);
    pitchGroup.add(prod);

    const rail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.12, 1.05)), pbr.orcIron);
    rail.position.set(0, 0.08, 0.1);
    pitchGroup.add(rail);
  } else if (archetype === TowerArchetype.DwarvenTrebuchet) {
    const arm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.16, 1.45)), pbr.charredTimber);
    arm.position.set(0, 0.35, -0.1);
    arm.rotation.x = -0.35;
    pitchGroup.add(arm);

    const counter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 0.42, 0.42)), pbr.orcIron);
    counter.position.set(0, 0.15, -0.55);
    pitchGroup.add(counter);
  } else if (archetype === TowerArchetype.FrostRuneCairn) {
    const obelisk = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.32, 1.15, 6)), pbr.ashlar);
    obelisk.position.y = 0.55;
    pitchGroup.add(obelisk);
    const frostCap = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.22, 0.42, 6)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x93c5fd, roughness: 0.35, metalness: 0.2 })),
    );
    frostCap.position.y = 1.15;
    pitchGroup.add(frostCap);
  } else {
    // WizardsBeacon — Weather-Spire copper/iron rod
    const spire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.24, 1.35, 8)), pbr.orcIron);
    spire.position.y = 0.65;
    pitchGroup.add(spire);
    const rod = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.04, 0.06, 0.55, 6)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xc27838, roughness: 0.38, metalness: 0.8 })),
    );
    rod.position.y = 1.45;
    pitchGroup.add(rod);
  }

  // 4. fxGroup (Subtle grounded motion: pennant / ember / rime)
  if (tier >= 2) {
    const pennant = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.04, 0.45, 0.32)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.85 })),
    );
    pennant.position.set(0.38, 0.35, -0.28);
    fxGroup.add(pennant);
  }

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
    muzzleOffset: new THREE.Vector3(0, yawY + 0.35, 0.55),
    dispose: () => {
      localGeos.forEach((g) => g.dispose());
      localMats.forEach((m) => m.dispose());
    },
  };
}
