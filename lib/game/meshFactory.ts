import * as THREE from 'three';
import {
  ENEMY_CONFIGS,
  TOWER_CONFIGS,
  getLevelConfig,
} from './configs';
import {
  BuildPadConfig,
  EnemyArchetype,
  LaneId,
  LevelConfig,
  LevelId,
  PadCategory,
  TowerArchetype,
  TowerBranch,
} from './types';

export function disposeObjectTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      geometries.add(mesh.geometry);
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        materials.add(m);
        const std = m as THREE.MeshStandardMaterial;
        if (std.map) textures.add(std.map);
        if (std.emissiveMap) textures.add(std.emissiveMap);
      }
    }
  });

  geometries.forEach((g) => g.dispose());
  textures.forEach((t) => t.dispose());
  materials.forEach((m) => m.dispose());
}

function createStoneTexture(
  baseHex: string,
  lineHex: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle flagstone grain & carved stone tiles
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const shade = Math.random() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
    ctx.fillStyle = shade;
    ctx.fillRect(x, y, 3, 3);
  }

  ctx.strokeStyle = lineHex;
  ctx.lineWidth = 2;
  const rows = 4;
  const rowH = 256 / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();

    const offset = (r % 2) * 32;
    for (let c = 0; c < 4; c++) {
      const x = (c * 64 + offset) % 256;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + rowH);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createHighlandTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#243028';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 2 + Math.random() * 9;
    const palette = ['#2a392e', '#1e2822', '#313d32', '#2b332f', '#363b34'];
    ctx.fillStyle = palette[Math.floor(Math.random() * palette.length)];
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createAbyssTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#060912';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle glowing abyssal rifts & mist veins in the depths below the causeways
  for (let i = 0; i < 18; i++) {
    const x0 = Math.random() * 512;
    const y0 = Math.random() * 512;
    const grad = ctx.createRadialGradient(x0, y0, 4, x0, y0, 75 + Math.random() * 90);
    grad.addColorStop(0, i % 3 === 0 ? 'rgba(56, 189, 248, 0.24)' : 'rgba(99, 102, 241, 0.18)');
    grad.addColorStop(1, 'rgba(6, 9, 18, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export interface ArenaBuildResult {
  arenaRoot: THREE.Group;
  padHitMeshes: THREE.Mesh[];
  padVisuals: Map<string, { group: THREE.Group; ring: THREE.Mesh; baseMat: THREE.MeshStandardMaterial }>;
  flowArrowGroups: Partial<Record<LaneId, THREE.Group>>;
  citadelBraziers: THREE.Mesh[];
}

export function buildArenaForLevel(
  levelId: LevelId,
  scene: THREE.Scene,
  maxAnisotropy: number,
): ArenaBuildResult {
  if (levelId === LevelId.ShatteredCauseway) {
    return buildShatteredCausewayArena(scene, maxAnisotropy);
  }
  return buildIronhornArena(scene, maxAnisotropy);
}

function buildFlowArrowsForLevel(
  arenaRoot: THREE.Group,
  levelCfg: LevelConfig,
): Partial<Record<LaneId, THREE.Group>> {
  const flowArrowGroups: Partial<Record<LaneId, THREE.Group>> = {};
  const arrowColors: Partial<Record<LaneId, number>> = {
    [LaneId.PrimaryGround]: 0xfbbf24,
    [LaneId.NorthFlank]: 0x38bdf8,
    [LaneId.AerialCorridor]: 0xf87171,
    [LaneId.CausewayNWtoNE]: 0xfbbf24,
    [LaneId.CausewayNWtoSE]: 0xf59e0b,
    [LaneId.CausewaySWtoSE]: 0x38bdf8,
    [LaneId.CausewaySWtoNE]: 0xa78bfa,
    [LaneId.CausewayAerial]: 0xf87171,
  };

  (Object.keys(levelCfg.lanes) as LaneId[]).forEach((lane) => {
    const rawPts = levelCfg.lanes[lane];
    if (!rawPts || rawPts.length < 2) return;

    const group = new THREE.Group();
    const pts = rawPts.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    const curve = new THREE.CatmullRomCurve3(pts);
    const isAir = lane === LaneId.AerialCorridor || lane === LaneId.CausewayAerial;
    const count = isAir ? 8 : 12;
    const color = arrowColors[lane] ?? 0xfbbf24;

    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.85,
      roughness: 0.3,
      transparent: true,
      opacity: 0.85,
    });
    const coneGeo = new THREE.ConeGeometry(0.3, 0.76, 4);
    coneGeo.rotateX(Math.PI / 2);

    for (let i = 0; i < count; i++) {
      const arrow = new THREE.Mesh(coneGeo, mat);
      arrow.userData.phase = i / count;
      arrow.userData.lane = lane;
      const p = curve.getPointAt(arrow.userData.phase);
      const t = curve.getTangentAt(arrow.userData.phase);
      arrow.position.copy(p).add(new THREE.Vector3(0, isAir ? 0.1 : 0.32, 0));
      arrow.lookAt(arrow.position.clone().add(t));
      group.add(arrow);
    }

    arenaRoot.add(group);
    flowArrowGroups[lane] = group;
  });

  return flowArrowGroups;
}

function buildPadsForLevel(
  arenaRoot: THREE.Group,
  pads: BuildPadConfig[],
  isSuspendedChasm: boolean,
): {
  padHitMeshes: THREE.Mesh[];
  padVisuals: Map<string, { group: THREE.Group; ring: THREE.Mesh; baseMat: THREE.MeshStandardMaterial }>;
} {
  const padHitMeshes: THREE.Mesh[] = [];
  const padVisuals = new Map<
    string,
    { group: THREE.Group; ring: THREE.Mesh; baseMat: THREE.MeshStandardMaterial }
  >();

  const padColors: Record<PadCategory, { base: number; rim: number }> = {
    [PadCategory.PrimeJunction]: { base: 0x4b4334, rim: 0xf59e0b },
    [PadCategory.Chokepoint]: { base: 0x33414c, rim: 0x38bdf8 },
    [PadCategory.ElevatedOverlook]: { base: 0x4c4438, rim: 0xfbbf24 },
    [PadCategory.Standard]: { base: 0x3b4048, rim: 0x94a3b8 },
  };

  const pierMat = new THREE.MeshStandardMaterial({
    color: 0x262c38,
    roughness: 0.88,
    metalness: 0.12,
  });
  const chasmTrimMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.95,
    roughness: 0.3,
  });

  pads.forEach((pad: BuildPadConfig) => {
    const group = new THREE.Group();
    group.position.set(pad.position.x, pad.position.y, pad.position.z);

    // Suspended Chasm Level: every pad stands on a cantilevered stone bastion & deep chasm pier
    if (isSuspendedChasm) {
      const pierHeight = 14 + pad.position.y;
      const bastion = new THREE.Mesh(
        new THREE.CylinderGeometry(1.75, 1.55, 0.55, 8),
        new THREE.MeshStandardMaterial({ color: 0x3a4252, roughness: 0.82, metalness: 0.14 }),
      );
      bastion.position.y = -0.28 - pad.position.y;
      bastion.receiveShadow = true;
      bastion.castShadow = true;
      group.add(bastion);

      const glowCollar = new THREE.Mesh(
        new THREE.TorusGeometry(1.72, 0.05, 6, 16),
        chasmTrimMat,
      );
      glowCollar.rotation.x = Math.PI / 2;
      glowCollar.position.y = -0.52 - pad.position.y;
      group.add(glowCollar);

      const pier = new THREE.Mesh(
        new THREE.CylinderGeometry(0.95, 1.35, pierHeight, 6),
        pierMat,
      );
      pier.position.y = -0.55 - pierHeight * 0.5;
      pier.castShadow = true;
      group.add(pier);
    }

    // If Elevated Overlook, build a multi-tiered rocky outcrop pillar reaching down to deck level
    if (pad.category === PadCategory.ElevatedOverlook) {
      const rockMat = new THREE.MeshStandardMaterial({
        color: isSuspendedChasm ? 0x363e4d : 0x3e444d,
        roughness: 0.9,
        metalness: 0.08,
      });
      const crag = new THREE.Mesh(
        new THREE.CylinderGeometry(1.65, 2.25, pad.position.y, 7),
        rockMat,
      );
      crag.position.y = -pad.position.y * 0.5;
      crag.castShadow = true;
      crag.receiveShadow = true;
      group.add(crag);

      const ledge = new THREE.Mesh(
        new THREE.CylinderGeometry(1.78, 1.88, 0.24, 8),
        new THREE.MeshStandardMaterial({ color: 0x525a66, roughness: 0.78, metalness: 0.12 }),
      );
      ledge.position.y = -0.05;
      ledge.receiveShadow = true;
      group.add(ledge);
    }

    const palette = padColors[pad.category];
    const baseMat = new THREE.MeshStandardMaterial({
      color: palette.base,
      roughness: 0.72,
      metalness: 0.18,
    });
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.22, 1.38, 0.24, 8), baseMat);
    plinth.position.y = 0.12;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    group.add(plinth);

    // Engraved inner socket plate
    const socket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.92, 0.98, 0.06, 8),
      new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.85, metalness: 0.1 }),
    );
    socket.position.y = 0.25;
    socket.receiveShadow = true;
    group.add(socket);

    // Glowing status rim ring
    const ringMat = new THREE.MeshStandardMaterial({
      color: palette.rim,
      emissive: palette.rim,
      emissiveIntensity: pad.category === PadCategory.PrimeJunction ? 0.65 : 0.32,
      roughness: 0.35,
      metalness: 0.4,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.065, 8, 24), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.26;
    group.add(ring);

    // Invisible simplified raycast hit collider on layer 1
    const hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(1.45, 1.45, 1.2, 10),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.position.set(pad.position.x, pad.position.y + 0.5, pad.position.z);
    hitMesh.userData.padId = pad.id;
    hitMesh.layers.set(1);
    arenaRoot.add(hitMesh);
    padHitMeshes.push(hitMesh);

    arenaRoot.add(group);
    padVisuals.set(pad.id, { group, ring, baseMat });
  });

  return { padHitMeshes, padVisuals };
}

export function buildIronhornArena(
  scene: THREE.Scene,
  maxAnisotropy: number,
): ArenaBuildResult {
  const levelCfg = getLevelConfig(LevelId.IronhornPass);
  const arenaRoot = new THREE.Group();
  const terrainTex = createHighlandTexture(maxAnisotropy);
  const roadTex = createStoneTexture('#525864', '#2e333c', maxAnisotropy);
  roadTex.repeat.set(20, 1);

  // Extended natural highland terrain (140 x 140 fading into alpine horizon fog)
  const groundGeo = new THREE.PlaneGeometry(140, 140, 28, 28);
  groundGeo.rotateX(-Math.PI / 2);
  const posAttr = groundGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const edgeDist = Math.max(Math.abs(x) - 21, Math.abs(z) - 15, 0);
    if (edgeDist > 0) {
      const ridge =
        Math.sin(x * 0.14) * Math.cos(z * 0.14) * 2.2 +
        Math.min(edgeDist * 0.28, 8.5);
      posAttr.setY(i, Math.max(0, ridge));
    }
  }
  groundGeo.computeVertexNormals();

  const groundMat = new THREE.MeshStandardMaterial({
    map: terrainTex,
    roughness: 0.92,
    metalness: 0.04,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  arenaRoot.add(ground);

  // Subtle carved stone battle-pass apron beneath lanes
  const passPlateMat = new THREE.MeshStandardMaterial({
    color: 0x2b3138,
    roughness: 0.88,
    metalness: 0.06,
  });
  const passPlate = new THREE.Mesh(new THREE.BoxGeometry(40, 0.06, 29), passPlateMat);
  passPlate.position.set(0, 0.02, -0.5);
  passPlate.receiveShadow = true;
  arenaRoot.add(passPlate);

  // Build carved stone road ribbons for Primary Ground & North Flank lanes
  const buildRoadSpline = (lane: LaneId, width: number, tintHex: number) => {
    const rawPts = levelCfg.lanes[lane];
    if (!rawPts) return;
    const pts = rawPts.map((p) => new THREE.Vector3(p.x, 0.08, p.z));
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      color: tintHex,
      roughness: 0.82,
      metalness: 0.08,
    });
    const curbMat = new THREE.MeshStandardMaterial({
      color: 0x3b424d,
      roughness: 0.72,
      metalness: 0.12,
    });

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dir = new THREE.Vector3().subVectors(b, a);
      const len = dir.length();
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      const angle = Math.atan2(dir.x, dir.z);

      const seg = new THREE.Mesh(new THREE.BoxGeometry(width, 0.08, len + width * 0.45), roadMat);
      seg.position.set(mid.x, 0.07, mid.z);
      seg.rotation.y = angle;
      seg.receiveShadow = true;
      arenaRoot.add(seg);

      const curbOffset = width * 0.5 + 0.14;
      const perpX = Math.cos(angle) * curbOffset;
      const perpZ = -Math.sin(angle) * curbOffset;
      [-1, 1].forEach((side) => {
        const curb = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, len), curbMat);
        curb.position.set(mid.x + perpX * side, 0.1, mid.z + perpZ * side);
        curb.rotation.y = angle;
        curb.receiveShadow = true;
        curb.castShadow = true;
        arenaRoot.add(curb);
      });

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(width * 0.56, width * 0.6, 0.09, 10), roadMat);
      cap.position.set(a.x, 0.07, a.z);
      cap.receiveShadow = true;
      arenaRoot.add(cap);
    }
  };

  buildRoadSpline(LaneId.PrimaryGround, 2.35, 0x8e95a3);
  buildRoadSpline(LaneId.NorthFlank, 2.05, 0x7d8696);

  // Aerial Corridor visual sky-ribbon
  const airRaw = levelCfg.lanes[LaneId.AerialCorridor]!;
  const airPts = airRaw.map((p) => new THREE.Vector3(p.x, p.y - 0.15, p.z));
  const airCurve = new THREE.CatmullRomCurve3(airPts);
  const airRibbon = new THREE.Mesh(
    new THREE.TubeGeometry(airCurve, 40, 0.07, 6, false),
    new THREE.MeshStandardMaterial({
      color: 0xf87171,
      emissive: 0x991b1b,
      emissiveIntensity: 0.55,
      transparent: true,
      opacity: 0.42,
      roughness: 0.3,
    }),
  );
  arenaRoot.add(airRibbon);

  const flowArrowGroups = buildFlowArrowsForLevel(arenaRoot, levelCfg);

  // East Citadel Gate & West/North Enemy Gates
  const citadelBraziers = buildCitadelGate(arenaRoot, new THREE.Vector3(18.6, 0, 1.0), 1.0, true);
  buildEnemyGate(arenaRoot, new THREE.Vector3(-19.2, 0, -3.0), Math.PI / 2, 0x991b1b);
  buildEnemyGate(arenaRoot, new THREE.Vector3(4.2, 0, -14.2), 0, 0x0ea5e9);

  // 16 Strategic Build Pads
  const { padHitMeshes, padVisuals } = buildPadsForLevel(arenaRoot, levelCfg.pads, false);

  // Natural alpine perimeter
  buildNaturalPerimeter(arenaRoot);

  scene.add(arenaRoot);
  return { arenaRoot, padHitMeshes, padVisuals, flowArrowGroups, citadelBraziers };
}

export function buildShatteredCausewayArena(
  scene: THREE.Scene,
  maxAnisotropy: number,
): ArenaBuildResult {
  const levelCfg = getLevelConfig(LevelId.ShatteredCauseway);
  const arenaRoot = new THREE.Group();

  const abyssTex = createAbyssTexture(maxAnisotropy);
  const causewayTex = createStoneTexture('#485060', '#1f2530', maxAnisotropy);
  causewayTex.repeat.set(10, 1);

  // 1. Deep Dark Chasm Floor (y = -13.5) with glowing abyssal rift veins
  const chasmFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(150, 150),
    new THREE.MeshStandardMaterial({
      map: abyssTex,
      roughness: 0.95,
      metalness: 0.05,
      emissive: 0x0b162a,
      emissiveIntensity: 0.65,
    }),
  );
  chasmFloor.rotation.x = -Math.PI / 2;
  chasmFloor.position.y = -13.5;
  arenaRoot.add(chasmFloor);

  // Glowing abyss rift bands running through the deep gorge beneath the bridge
  const riftMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  [-4.2, 0, 4.2].forEach((xOff, i) => {
    const rift = new THREE.Mesh(new THREE.PlaneGeometry(1.1 + i * 0.2, 64), riftMat);
    rift.rotation.x = -Math.PI / 2;
    rift.rotation.z = (i - 1) * 0.14;
    rift.position.set(xOff * 2.2, -13.1, 0);
    arenaRoot.add(rift);
  });

  // 2. Suspended Carved Stone Causeway Spans + Glowing Abyss Edges + Supporting Piers
  const deckMat = new THREE.MeshStandardMaterial({
    map: causewayTex,
    color: 0x828ca0,
    roughness: 0.78,
    metalness: 0.12,
  });
  const underDeckMat = new THREE.MeshStandardMaterial({
    color: 0x242a36,
    roughness: 0.88,
    metalness: 0.14,
  });
  const abyssEdgeMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    emissive: 0x0284c7,
    emissiveIntensity: 1.25,
    roughness: 0.25,
  });

  const buildSuspendedSpan = (ptsData: Array<[number, number]>, width: number) => {
    const pts = ptsData.map(([x, z]) => new THREE.Vector3(x, 0, z));
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dir = new THREE.Vector3().subVectors(b, a);
      const len = dir.length();
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      const angle = Math.atan2(dir.x, dir.z);

      // Thick stone bridge deck
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(width, 0.55, len + width * 0.42),
        deckMat,
      );
      deck.position.set(mid.x, -0.22, mid.z);
      deck.rotation.y = angle;
      deck.receiveShadow = true;
      deck.castShadow = true;
      arenaRoot.add(deck);

      // Stepped under-arch stone beam
      const under = new THREE.Mesh(
        new THREE.BoxGeometry(width * 0.78, 0.85, len + width * 0.2),
        underDeckMat,
      );
      under.position.set(mid.x, -0.82, mid.z);
      under.rotation.y = angle;
      arenaRoot.add(under);

      // Glowing abyssal edge trim rails on both sides of the causeway
      const edgeOff = width * 0.5 + 0.12;
      const perpX = Math.cos(angle) * edgeOff;
      const perpZ = -Math.sin(angle) * edgeOff;
      [-1, 1].forEach((side) => {
        const parapet = new THREE.Mesh(
          new THREE.BoxGeometry(0.24, 0.34, len),
          underDeckMat,
        );
        parapet.position.set(mid.x + perpX * side, 0.04, mid.z + perpZ * side);
        parapet.rotation.y = angle;
        parapet.castShadow = true;
        arenaRoot.add(parapet);

        const glowEdge = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, 0.1, len),
          abyssEdgeMat,
        );
        glowEdge.position.set(
          mid.x + (perpX + Math.cos(angle) * 0.14) * side,
          -0.08,
          mid.z + (perpZ - Math.sin(angle) * 0.14) * side,
        );
        glowEdge.rotation.y = angle;
        arenaRoot.add(glowEdge);
      });

      // Joint cap + deep bridge pier descending into the chasm
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(width * 0.58, width * 0.62, 0.56, 8),
        deckMat,
      );
      cap.position.set(a.x, -0.22, a.z);
      cap.receiveShadow = true;
      arenaRoot.add(cap);

      const pier = new THREE.Mesh(
        new THREE.CylinderGeometry(0.75, 1.15, 13.5, 6),
        underDeckMat,
      );
      pier.position.set(a.x, -7.2, a.z);
      arenaRoot.add(pier);
    }
  };

  // NW Outer Causeway -> Central Bridge
  buildSuspendedSpan(
    [
      [-18.8, -8.5],
      [-12.0, -8.5],
      [-8.0, -5.8],
      [-4.6, -0.8],
    ],
    2.45,
  );
  // SW Outer Causeway -> Central Bridge
  buildSuspendedSpan(
    [
      [-18.8, 8.5],
      [-12.0, 8.5],
      [-8.0, 5.8],
      [-4.6, 0.8],
    ],
    2.45,
  );
  // Central Bridge -> NE Citadel Gate
  buildSuspendedSpan(
    [
      [4.6, -0.8],
      [8.8, -5.2],
      [12.8, -6.5],
      [17.4, -6.5],
    ],
    2.45,
  );
  // Central Bridge -> SE Citadel Gate
  buildSuspendedSpan(
    [
      [4.6, 0.8],
      [8.8, 5.2],
      [12.8, 6.5],
      [17.4, 6.5],
    ],
    2.45,
  );

  // 3. Shared Central Bridge Island ("Unstable Bridge Choke" — +15% Enemy Speed Zone)
  const bridgeIsland = new THREE.Group();
  const bridgeMain = new THREE.Mesh(
    new THREE.BoxGeometry(11.2, 0.72, 7.6),
    new THREE.MeshStandardMaterial({
      map: causewayTex,
      color: 0x6f7a90,
      roughness: 0.74,
      metalness: 0.16,
    }),
  );
  bridgeMain.position.set(0, -0.28, 0);
  bridgeMain.receiveShadow = true;
  bridgeMain.castShadow = true;
  bridgeIsland.add(bridgeMain);

  // Massive twin central chasm columns anchoring the Central Bridge Island
  [-3.2, 3.2].forEach((xOff) => {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.3, 13.8, 8), underDeckMat);
    col.position.set(xOff, -7.2, 0);
    bridgeIsland.add(col);
  });

  // Glowing amber-orange "Unstable Bridge" runic seams & warning edge strips (signals +15% speed)
  const unstableGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xea580c,
    emissiveIntensity: 1.35,
    roughness: 0.25,
  });
  [-3.82, 3.82].forEach((zEdge) => {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(11.3, 0.14, 0.18), unstableGlowMat);
    strip.position.set(0, 0.06, zEdge);
    bridgeIsland.add(strip);
  });
  // Glowing cracked-stone chevron seams across the central speedway
  [-3.0, 0, 3.0].forEach((xSeam) => {
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 2.8), unstableGlowMat);
    seam.position.set(xSeam, 0.09, 0);
    bridgeIsland.add(seam);
  });
  arenaRoot.add(bridgeIsland);

  // 4. Western Cliff Abutments (for Spawn Gate A NW & Spawn Gate B SW) + Eastern Citadel Bastions
  const cliffMat = new THREE.MeshStandardMaterial({
    color: 0x262d3a,
    roughness: 0.9,
    metalness: 0.08,
  });
  [
    [-20.5, -8.5, 6.2, 5.5],
    [-20.5, 8.5, 6.2, 5.5],
    [19.8, -6.5, 6.8, 6.8],
    [19.8, 6.5, 6.8, 6.8],
  ].forEach(([x, z, w, d]) => {
    const abutment = new THREE.Mesh(new THREE.BoxGeometry(w, 14.2, d), cliffMat);
    abutment.position.set(x, -7.1, z);
    abutment.receiveShadow = true;
    arenaRoot.add(abutment);
  });

  // Eastern fortress curtain wall connecting the two Citadel gates across the East rim
  const curtain = new THREE.Mesh(
    new THREE.BoxGeometry(2.2, 4.2, 7.6),
    new THREE.MeshStandardMaterial({ color: 0x3f4756, roughness: 0.84, metalness: 0.1 }),
  );
  curtain.position.set(20.0, 1.9, 0);
  curtain.castShadow = true;
  curtain.receiveShadow = true;
  arenaRoot.add(curtain);

  // 5. Dual West Spawn Gates & Dual East Citadel Gates
  buildEnemyGate(arenaRoot, new THREE.Vector3(-18.9, 0, -8.5), Math.PI / 2, 0xef4444);
  buildEnemyGate(arenaRoot, new THREE.Vector3(-18.9, 0, 8.5), Math.PI / 2, 0xa855f7);

  const braziersNE = buildCitadelGate(arenaRoot, new THREE.Vector3(18.5, 0, -6.5), 0.84, false);
  const braziersSE = buildCitadelGate(arenaRoot, new THREE.Vector3(18.5, 0, 6.5), 0.84, false);
  const citadelBraziers = [...braziersNE, ...braziersSE];

  // 6. Diagonal Aerial Corridor sky-ribbon (NW -> SE across open chasm)
  const airRaw = levelCfg.lanes[LaneId.CausewayAerial]!;
  const airPts = airRaw.map((p) => new THREE.Vector3(p.x, p.y - 0.15, p.z));
  const airCurve = new THREE.CatmullRomCurve3(airPts);
  const airRibbon = new THREE.Mesh(
    new THREE.TubeGeometry(airCurve, 40, 0.08, 6, false),
    new THREE.MeshStandardMaterial({
      color: 0xf87171,
      emissive: 0xb91c1c,
      emissiveIntensity: 0.7,
      transparent: true,
      opacity: 0.48,
      roughness: 0.3,
    }),
  );
  arenaRoot.add(airRibbon);

  // 7. Animated Pre-Wave Flow Arrows & 14 Grounded Scarcity Build Pads
  const flowArrowGroups = buildFlowArrowsForLevel(arenaRoot, levelCfg);
  const { padHitMeshes, padVisuals } = buildPadsForLevel(arenaRoot, levelCfg.pads, true);

  // 8. Dramatic Chasm Spire Perimeter (InstancedMesh obsidian crags rising from abyssal fog)
  buildChasmPerimeter(arenaRoot);

  scene.add(arenaRoot);
  return { arenaRoot, padHitMeshes, padVisuals, flowArrowGroups, citadelBraziers };
}

function buildCitadelGate(
  parent: THREE.Object3D,
  pos: THREE.Vector3,
  scale = 1.0,
  includeSideWalls = true,
): THREE.Mesh[] {
  const citadel = new THREE.Group();
  citadel.position.copy(pos);
  citadel.scale.setScalar(scale);

  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x7b838f,
    roughness: 0.78,
    metalness: 0.1,
  });
  const darkStoneMat = new THREE.MeshStandardMaterial({
    color: 0x4a515c,
    roughness: 0.85,
    metalness: 0.08,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xeab308,
    roughness: 0.28,
    metalness: 0.85,
  });
  const timberMat = new THREE.MeshStandardMaterial({
    color: 0x5c3a21,
    roughness: 0.82,
    metalness: 0.08,
  });
  const bannerMat = new THREE.MeshStandardMaterial({
    color: 0x1d4ed8,
    roughness: 0.65,
    metalness: 0.05,
  });

  // Twin flanking bastion towers
  [-2.6, 2.6].forEach((zOff) => {
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.6, 6.2, 8), stoneMat);
    tower.position.set(0.2, 3.1, zOff);
    tower.castShadow = true;
    tower.receiveShadow = true;
    citadel.add(tower);

    const crown = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.38, 0.85, 8), darkStoneMat);
    crown.position.set(0.2, 6.3, zOff);
    crown.castShadow = true;
    citadel.add(crown);

    const spire = new THREE.Mesh(
      new THREE.ConeGeometry(1.3, 2.4, 8),
      new THREE.MeshStandardMaterial({
        color: 0x1e3a5f,
        roughness: 0.48,
        metalness: 0.35,
      }),
    );
    spire.position.set(0.2, 7.9, zOff);
    spire.castShadow = true;
    citadel.add(spire);

    const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.28), goldMat);
    finial.position.set(0.2, 9.25, zOff);
    citadel.add(finial);

    const banner = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, 0.8), bannerMat);
    banner.position.set(-1.2, 4.3, zOff);
    citadel.add(banner);
  });

  // Central gatehouse bridge & portcullis arch
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.1, 4.2), stoneMat);
  bridge.position.set(0.3, 4.3, 0);
  bridge.castShadow = true;
  bridge.receiveShadow = true;
  citadel.add(bridge);

  const gateDoor = new THREE.Mesh(new THREE.BoxGeometry(0.55, 3.3, 2.6), timberMat);
  gateDoor.position.set(-0.6, 1.65, 0);
  gateDoor.castShadow = true;
  citadel.add(gateDoor);

  for (let i = -0.9; i <= 0.9; i += 0.45) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.65, 3.2, 0.08), darkStoneMat);
    bar.position.set(-0.62, 1.65, i);
    citadel.add(bar);
  }

  const crest = new THREE.Mesh(new THREE.OctahedronGeometry(0.62), goldMat);
  crest.scale.set(0.4, 1.15, 0.9);
  crest.position.set(-1.05, 4.3, 0);
  citadel.add(crest);

  const braziers: THREE.Mesh[] = [];
  const fireMat = new THREE.MeshStandardMaterial({
    color: 0xffedd5,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  [-1.65, 1.65].forEach((zOff) => {
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.2, 0.5, 6), darkStoneMat);
    bowl.position.set(-1.3, 0.85, zOff);
    citadel.add(bowl);

    const flame = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32), fireMat);
    flame.position.set(-1.3, 1.25, zOff);
    citadel.add(flame);
    braziers.push(flame);
  });

  if (includeSideWalls) {
    [-6.8, 6.8].forEach((zOff) => {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(2.0, 4.4, 6.2), darkStoneMat);
      wall.position.set(0.8, 2.2, zOff);
      wall.castShadow = true;
      wall.receiveShadow = true;
      citadel.add(wall);
    });
  }

  parent.add(citadel);
  return braziers;
}

function buildEnemyGate(
  parent: THREE.Object3D,
  pos: THREE.Vector3,
  rotY: number,
  glowHex: number,
): void {
  const g = new THREE.Group();
  g.position.copy(pos);
  g.rotation.y = rotY;

  const obsidianMat = new THREE.MeshStandardMaterial({
    color: 0x262930,
    roughness: 0.72,
    metalness: 0.35,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: glowHex,
    emissive: glowHex,
    emissiveIntensity: 1.2,
    roughness: 0.3,
  });

  [-1.7, 1.7].forEach((xOff) => {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 3.8, 1.0), obsidianMat);
    pillar.position.set(xOff, 1.9, 0);
    pillar.castShadow = true;
    g.add(pillar);

    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.4, 4), obsidianMat);
    spike.position.set(xOff, 4.5, 0);
    g.add(spike);

    const rune = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.5, 1.06), glowMat);
    rune.position.set(xOff, 2.0, 0);
    g.add(rune);
  });

  const lintel = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.85, 1.15), obsidianMat);
  lintel.position.set(0, 3.85, 0);
  lintel.castShadow = true;
  g.add(lintel);

  parent.add(g);
}

function buildChasmPerimeter(parent: THREE.Object3D): void {
  // Shattered basalt monoliths rising out of the deep chasm around the perimeter
  const spireGeo = new THREE.ConeGeometry(2.2, 18.0, 6);
  const spireMat = new THREE.MeshStandardMaterial({
    color: 0x1d2330,
    roughness: 0.9,
    metalness: 0.14,
  });
  const spireCoords: Array<[number, number, number, number]> = [
    [-24, -15, 2.4, 1.1],
    [-16, -17.5, 2.8, 1.2],
    [-6, -16.5, 2.2, 0.95],
    [4, -17.5, 2.6, 1.05],
    [14, -16.5, 2.4, 1.0],
    [24, -14.5, 2.7, 1.25],
    [-24, 15, 2.5, 1.15],
    [-16, 17.5, 2.7, 1.1],
    [-6, 16.5, 2.3, 0.9],
    [4, 17.5, 2.5, 1.05],
    [14, 16.5, 2.4, 1.0],
    [24, 14.5, 2.6, 1.2],
    [-24, 0, 2.1, 0.85],
    [-16, 0, 1.4, 0.55],
    [24, 0, 2.5, 1.15],
    [0, -13.5, 1.6, 0.65],
    [0, 13.5, 1.6, 0.65],
  ];

  const spires = new THREE.InstancedMesh(spireGeo, spireMat, spireCoords.length);
  const dummy = new THREE.Object3D();
  const c = new THREE.Color();
  spireCoords.forEach(([x, z, sx, sy], idx) => {
    dummy.position.set(x, -6.5 + sy * 4.5, z);
    dummy.scale.set(sx * 0.6, sy, sx * 0.55);
    dummy.rotation.set(0, idx * 0.9, (idx % 2 === 0 ? 1 : -1) * 0.08);
    dummy.updateMatrix();
    spires.setMatrixAt(idx, dummy.matrix);
    c.setHex(0x1f2736).offsetHSL(0, 0, (idx % 3 - 1) * 0.03);
    spires.setColorAt(idx, c);
  });
  spires.castShadow = true;
  spires.receiveShadow = true;
  spires.computeBoundingSphere();
  parent.add(spires);
}

function buildNaturalPerimeter(parent: THREE.Object3D): void {
  const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x454c57,
    roughness: 0.92,
    metalness: 0.06,
  });
  const rockCoords: Array<[number, number, number, number]> = [
    [-21, -11, 4.2, 3.8],
    [-16, -14.5, 4.8, 4.4],
    [-9, -15, 4.5, 4.2],
    [-2, -16, 4.2, 4.0],
    [10, -15, 5.2, 4.8],
    [16, -13, 4.4, 4.2],
    [-22, 4, 4.6, 3.8],
    [-19, 11, 5.4, 4.5],
    [-11, 14, 4.9, 4.0],
    [-2, 14.8, 4.5, 3.6],
    [7, 14, 5.1, 4.2],
    [15, 12.5, 4.6, 4.0],
    [-15, -8.5, 2.2, 2.2],
    [-18, 6.5, 2.6, 2.2],
    [11, -10.5, 2.8, 2.5],
    [15, -8.5, 2.4, 2.0],
    [-8, 11.2, 2.2, 1.8],
    [2.5, 11.4, 2.4, 1.9],
    [8.5, 9.6, 2.1, 1.7],
    [-14.5, 8.2, 2.3, 1.8],
  ];

  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCoords.length);
  const dummy = new THREE.Object3D();
  const c = new THREE.Color();
  rockCoords.forEach(([x, z, sx, sy], idx) => {
    dummy.position.set(x, sy * 0.42, z);
    dummy.scale.set(sx, sy, sx * 0.85);
    dummy.rotation.set(idx * 0.3, idx * 1.1, idx * 0.2);
    dummy.updateMatrix();
    rocks.setMatrixAt(idx, dummy.matrix);
    c.setHex(0x47505c).offsetHSL(0, 0, (idx % 3 - 1) * 0.04);
    rocks.setColorAt(idx, c);
  });
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  rocks.computeBoundingSphere();
  parent.add(rocks);

  const treeSpots: Array<[number, number, number]> = [
    [-17, -8, 1.1],
    [-14.5, -10.5, 0.95],
    [-8.5, -11.5, 1.2],
    [-3.5, -12.5, 1.05],
    [11.5, -11.5, 1.15],
    [14.2, -9.8, 0.9],
    [16.5, -6.8, 1.05],
    [-17.2, 3.2, 1.15],
    [-15.5, 6.4, 0.95],
    [-13.0, 9.5, 1.2],
    [-7.5, 10.8, 1.0],
    [1.8, 10.6, 1.1],
    [6.8, 9.8, 1.05],
    [10.5, 9.6, 1.15],
    [14.5, 8.8, 0.95],
    [16.8, 7.6, 1.0],
    [-10.2, 1.6, 0.85],
    [-16.2, 0.8, 0.9],
    [13.4, -5.8, 0.92],
    [6.8, -11.8, 1.0],
    [-5.8, -11.0, 0.95],
    [-20.5, -6.5, 1.2],
    [-20.5, 1.2, 1.1],
    [13.0, 10.4, 1.12],
  ];

  const trunkGeo = new THREE.CylinderGeometry(0.14, 0.22, 1.1, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.9 });
  const foliageGeo = new THREE.ConeGeometry(0.95, 2.7, 7);
  const foliageMat = new THREE.MeshStandardMaterial({ color: 0x1e4231, roughness: 0.85 });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);
  const foliage = new THREE.InstancedMesh(foliageGeo, foliageMat, treeSpots.length);

  treeSpots.forEach(([x, z, s], i) => {
    dummy.position.set(x, 0.55 * s, z);
    dummy.scale.set(s, s, s);
    dummy.rotation.set(0, i * 0.7, 0);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 2.05 * s, z);
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    foliage.setMatrixAt(i, dummy.matrix);

    c.setHex(0x1f4534).offsetHSL((i % 3 - 1) * 0.02, 0, (i % 4 - 1.5) * 0.03);
    foliage.setColorAt(i, c);
  });
  trunks.castShadow = true;
  foliage.castShadow = true;
  trunks.computeBoundingSphere();
  foliage.computeBoundingSphere();
  parent.add(trunks);
  parent.add(foliage);
}

// Composite 3–12 part Procedural 3D Tower Builder (with Tier 1 / 2 / 3A / 3B silhouettes!)
export function createTowerMesh(
  archetype: TowerArchetype,
  tier: 1 | 2 | 3,
  branch: TowerBranch,
): { root: THREE.Group; turret: THREE.Group; muzzleOffset: THREE.Vector3; hitMesh: THREE.Mesh } {
  const cfg = TOWER_CONFIGS[archetype];
  const root = new THREE.Group();
  const turret = new THREE.Group();

  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x626a78,
    roughness: 0.82,
    metalness: 0.12,
  });
  const darkMetal = new THREE.MeshStandardMaterial({
    color: 0x303642,
    roughness: 0.35,
    metalness: 0.82,
  });
  const primaryMat = new THREE.MeshStandardMaterial({
    color: cfg.colorHex,
    roughness: 0.42,
    metalness: 0.35,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: cfg.accentHex,
    emissive: cfg.colorHex,
    emissiveIntensity: tier === 3 ? 0.9 : tier === 2 ? 0.45 : 0.2,
    roughness: 0.25,
    metalness: 0.55,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x6b4423,
    roughness: 0.84,
    metalness: 0.05,
  });

  // Base pedestal (grounded flush at y = 0.25 atop pad)
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.0, 0.55, 8), stoneMat);
  base.position.y = 0.52;
  base.castShadow = true;
  base.receiveShadow = true;
  root.add(base);

  // Tier 2+ reinforced gold/iron band collar
  if (tier >= 2) {
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(0.88, 0.08, 8, 16),
      new THREE.MeshStandardMaterial({
        color: tier === 3 ? 0xfbbf24 : 0x94a3b8,
        roughness: 0.25,
        metalness: 0.88,
      }),
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.78;
    root.add(collar);
  }

  let muzzleOffset = new THREE.Vector3(0, 2.4, 0);

  if (archetype === TowerArchetype.ElvenWatchtower) {
    // Slender fluted white-stone & emerald spire
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.48, 0.68, 1.75 + tier * 0.22, 8),
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.65, metalness: 0.12 }),
    );
    shaft.position.y = 1.55;
    shaft.castShadow = true;
    root.add(shaft);

    const balcony = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.56, 0.35, 8), primaryMat);
    balcony.position.y = 2.45;
    balcony.castShadow = true;
    root.add(balcony);

    // Turret: archer pavilion & twin longbow crest
    turret.position.y = 2.68;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.88, 0.95, 6), primaryMat);
    roof.position.y = 0.78;
    roof.castShadow = true;
    turret.add(roof);

    const bowArm = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.12, 0.14), woodMat);
    bowArm.position.set(0, 0.18, 0.55);
    turret.add(bowArm);

    const arrowTip = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.55, 4), accentMat);
    arrowTip.rotation.x = Math.PI / 2;
    arrowTip.position.set(0, 0.18, 0.75);
    turret.add(arrowTip);

    if (tier === 3) {
      const crestColor = branch === TowerBranch.PathA ? 0xf87171 : 0x34d399;
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.06, 8, 16),
        new THREE.MeshStandardMaterial({
          color: crestColor,
          emissive: crestColor,
          emissiveIntensity: 1.0,
        }),
      );
      halo.position.set(0, 1.38, 0);
      turret.add(halo);
    }
    muzzleOffset = new THREE.Vector3(0, 2.86, 0);
  } else if (archetype === TowerArchetype.FrostRuneCairn) {
    // Stacked glacial standing stones + levitating frost crystal
    const obelisk = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.65, 1.5, 6), stoneMat);
    obelisk.position.y = 1.35;
    obelisk.castShadow = true;
    root.add(obelisk);

    // 3 angled rune stones around base
    for (let i = 0; i < 3; i++) {
      const ang = (i * Math.PI * 2) / 3;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.05, 0.42), darkMetal);
      fin.position.set(Math.cos(ang) * 0.65, 1.15, Math.sin(ang) * 0.65);
      fin.rotation.y = -ang;
      fin.rotation.z = 0.2;
      fin.castShadow = true;
      root.add(fin);
    }

    turret.position.y = 2.45;
    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.46 + tier * 0.07),
      accentMat,
    );
    crystal.scale.set(0.85, 1.45, 0.85);
    crystal.castShadow = true;
    turret.add(crystal);

    if (tier === 3) {
      const orbitColor = branch === TowerBranch.PathA ? 0x38bdf8 : 0xe0f2fe;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.74, 0.06, 8, 20),
        new THREE.MeshStandardMaterial({
          color: orbitColor,
          emissive: orbitColor,
          emissiveIntensity: 1.1,
        }),
      );
      ring.rotation.x = Math.PI / 3;
      turret.add(ring);
    }
    muzzleOffset = new THREE.Vector3(0, 2.45, 0);
  } else if (archetype === TowerArchetype.DwarvenTrebuchet) {
    // Squat fortress foundation + timber A-frame + throwing arm + counterweight
    const fort = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.85, 1.45), stoneMat);
    fort.position.y = 1.1;
    fort.castShadow = true;
    root.add(fort);

    turret.position.y = 1.55;
    [-0.48, 0.48].forEach((xOff) => {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.35, 0.85), woodMat);
      frame.position.set(xOff, 0.65, 0);
      frame.castShadow = true;
      turret.add(frame);
    });

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 2.0), woodMat);
    arm.position.set(0, 1.15, -0.1);
    arm.rotation.x = -0.45;
    arm.castShadow = true;
    turret.add(arm);

    const weight = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55), darkMetal);
    weight.position.set(0, 0.6, 0.68);
    weight.castShadow = true;
    turret.add(weight);

    const payloadColor =
      tier === 3 && branch === TowerBranch.PathA ? 0xf97316 : 0xf59e0b;
    const boulder = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.32),
      new THREE.MeshStandardMaterial({
        color: payloadColor,
        emissive: tier === 3 && branch === TowerBranch.PathA ? 0xea580c : 0x000000,
        emissiveIntensity: 0.9,
        roughness: 0.75,
      }),
    );
    boulder.position.set(0, 1.62, -0.95);
    turret.add(boulder);

    muzzleOffset = new THREE.Vector3(0, 3.1, 0);
  } else if (archetype === TowerArchetype.IronwoodBallista) {
    // Reinforced stone bastion + wide ironwood torsion bow arms + massive bolt rail
    const bastion = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.82, 1.1, 6), stoneMat);
    bastion.position.y = 1.25;
    bastion.castShadow = true;
    root.add(bastion);

    turret.position.y = 1.9;
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 1.9), woodMat);
    rail.position.set(0, 0.15, 0.15);
    rail.castShadow = true;
    turret.add(rail);

    // Swept torsion bow prod
    [-1, 1].forEach((side) => {
      const prod = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.14, 0.2), darkMetal);
      prod.position.set(side * 0.56, 0.2, 0.65);
      prod.rotation.y = side * 0.35;
      prod.castShadow = true;
      turret.add(prod);
    });

    const boltMat = new THREE.MeshStandardMaterial({
      color: tier === 3 ? 0xfef08a : 0xef4444,
      emissive: 0x991b1b,
      emissiveIntensity: tier === 3 ? 0.95 : 0.45,
      metalness: 0.8,
      roughness: 0.2,
    });
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.75, 6), boltMat);
    bolt.rotation.x = Math.PI / 2;
    bolt.position.set(0, 0.34, 0.35);
    turret.add(bolt);

    muzzleOffset = new THREE.Vector3(0, 2.25, 0);
  } else {
    // Wizard's Beacon: sculpted arcane spire with suspended storm orb & orbiting runic rings
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.62, 1.9, 6), darkMetal);
    pillar.position.y = 1.6;
    pillar.castShadow = true;
    root.add(pillar);

    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const prong = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.95, 0.16), primaryMat);
      prong.position.set(Math.cos(a) * 0.42, 2.65, Math.sin(a) * 0.42);
      prong.rotation.z = Math.cos(a) * -0.22;
      prong.rotation.x = Math.sin(a) * 0.22;
      root.add(prong);
    }

    turret.position.y = 3.05;
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.38 + tier * 0.05, 1), accentMat);
    turret.add(orb);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.64, 0.05, 8, 24),
      new THREE.MeshStandardMaterial({
        color: tier === 3 && branch === TowerBranch.PathB ? 0xfbbf24 : 0xa78bfa,
        emissive: tier === 3 && branch === TowerBranch.PathB ? 0xf59e0b : 0x7c3aed,
        emissiveIntensity: 1.0,
      }),
    );
    ring.rotation.x = Math.PI / 2.6;
    turret.add(ring);

    muzzleOffset = new THREE.Vector3(0, 3.05, 0);
  }

  root.add(turret);

  // Invisible full-height raycast collider on layer 3 so hovering/clicking any part of the 3D tower registers cleanly
  const hitMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(1.25, 1.25, 3.6, 8),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitMesh.position.y = 1.95;
  hitMesh.layers.set(3);
  root.add(hitMesh);

  return { root, turret, muzzleOffset, hitMesh };
}

// Composite 3–10 part Procedural Enemy Mesh Builder
export function createEnemyMesh(archetype: EnemyArchetype): {
  root: THREE.Group;
  bodyMaterials: THREE.MeshStandardMaterial[];
  wardMesh: THREE.Mesh | null;
  wings: THREE.Mesh[];
  hitMesh: THREE.Mesh;
} {
  const cfg = ENEMY_CONFIGS[archetype];
  const root = new THREE.Group();
  const bodyMaterials: THREE.MeshStandardMaterial[] = [];
  const wings: THREE.Mesh[] = [];

  const mainMat = new THREE.MeshStandardMaterial({
    color: cfg.colorHex,
    roughness: 0.65,
    metalness: archetype === EnemyArchetype.IroncladOrc || archetype === EnemyArchetype.ArmoredSiegeTroll ? 0.55 : 0.12,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: cfg.accentHex,
    roughness: 0.4,
    metalness: 0.45,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x1e222a,
    roughness: 0.78,
    metalness: 0.25,
  });
  bodyMaterials.push(mainMat, accentMat);

  if (archetype === EnemyArchetype.FellWyvern) {
    // Sleek draconic air silhouette with flapping wings
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.38, 1.55, 6), mainMat);
    body.rotation.x = Math.PI / 2;
    body.position.y = 0.2;
    body.castShadow = true;
    root.add(body);

    const head = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.55, 5), accentMat);
    head.rotation.x = Math.PI / 2;
    head.position.set(0, 0.28, 0.92);
    root.add(head);

    [-1, 1].forEach((side) => {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.08, 0.7), mainMat);
      wing.position.set(side * 0.72, 0.3, 0.05);
      wing.castShadow = true;
      root.add(wing);
      wings.push(wing);
    });
  } else if (archetype === EnemyArchetype.BroodSpider || archetype === EnemyArchetype.Broodling) {
    const abdomen = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), mainMat);
    abdomen.position.set(0, 0.42, -0.22);
    abdomen.scale.set(0.95, 0.8, 1.25);
    abdomen.castShadow = true;
    root.add(abdomen);

    const thorax = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), accentMat);
    thorax.position.set(0, 0.38, 0.32);
    root.add(thorax);

    for (let i = 0; i < 6; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const row = Math.floor(i / 2) - 1;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.08, 0.08), darkMat);
      leg.position.set(side * 0.45, 0.25, row * 0.26);
      leg.rotation.z = side * -0.45;
      root.add(leg);
    }
  } else if (archetype === EnemyArchetype.ArmoredSiegeTroll) {
    // Massive boss silhouette: hulking torso, pauldrons, horned helmet, great warhammer
    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.9, 0.65), darkMat);
    legs.position.y = 0.45;
    legs.castShadow = true;
    root.add(legs);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.2, 0.85), mainMat);
    torso.position.y = 1.45;
    torso.castShadow = true;
    root.add(torso);

    [-0.78, 0.78].forEach((xOff) => {
      const pauldron = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42), accentMat);
      pauldron.position.set(xOff, 1.85, 0);
      pauldron.castShadow = true;
      root.add(pauldron);
    });

    const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 0.55, 6), darkMat);
    helm.position.y = 2.28;
    root.add(helm);

    const hammerHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.8, 6), darkMat);
    hammerHandle.position.set(0.95, 1.25, 0.45);
    hammerHandle.rotation.x = 0.45;
    root.add(hammerHandle);

    const hammerHead = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.48, 0.72), accentMat);
    hammerHead.position.set(0.95, 2.05, 0.82);
    root.add(hammerHead);
  } else {
    // Humanoid fantasy silhouettes (Goblin, Ironclad Orc, Cultist, Dark Shaman)
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.95, 7), mainMat);
    body.position.y = 0.52;
    body.castShadow = true;
    root.add(body);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), accentMat);
    head.position.y = 1.15;
    head.castShadow = true;
    root.add(head);

    if (archetype === EnemyArchetype.IroncladOrc) {
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.72, 0.52), accentMat);
      shield.position.set(-0.42, 0.65, 0.2);
      root.add(shield);
      const helmBand = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.16, 6), darkMat);
      helmBand.position.y = 1.24;
      root.add(helmBand);
    } else if (archetype === EnemyArchetype.DarkShaman) {
      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.55, 5), darkMat);
      staff.position.set(0.42, 0.82, 0.18);
      root.add(staff);
      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.18),
        new THREE.MeshStandardMaterial({
          color: 0x5eead4,
          emissive: 0x14b8a6,
          emissiveIntensity: 1.3,
        }),
      );
      orb.position.set(0.42, 1.62, 0.18);
      root.add(orb);
    } else if (archetype === EnemyArchetype.WraithWardedCultist) {
      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.52, 6), darkMat);
      hood.position.y = 1.42;
      root.add(hood);
    } else {
      // Goblin blade
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.55), accentMat);
      blade.position.set(0.34, 0.58, 0.28);
      root.add(blade);
    }
  }

  let wardMesh: THREE.Mesh | null = null;
  if (cfg.maxWard > 0) {
    const wardGeo = new THREE.IcosahedronGeometry(archetype === EnemyArchetype.ArmoredSiegeTroll ? 1.45 : 0.78, 1);
    const wardMat = new THREE.MeshStandardMaterial({
      color: 0xa78bfa,
      emissive: 0x7c3aed,
      emissiveIntensity: 0.7,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      roughness: 0.2,
    });
    wardMesh = new THREE.Mesh(wardGeo, wardMat);
    wardMesh.position.y = archetype === EnemyArchetype.ArmoredSiegeTroll ? 1.25 : 0.78;
    wardMesh.renderOrder = 5;
    root.add(wardMesh);
  }

  // Dedicated invisible Layer-2 raycast sphere for forgiving enemy hover/click targeting
  const hitRadius =
    archetype === EnemyArchetype.ArmoredSiegeTroll
      ? 1.65
      : archetype === EnemyArchetype.FellWyvern
        ? 1.2
        : archetype === EnemyArchetype.Broodling
          ? 0.95
          : 1.0;
  const hitY =
    archetype === EnemyArchetype.ArmoredSiegeTroll
      ? 1.35
      : archetype === EnemyArchetype.FellWyvern
        ? 0.25
        : 0.75;
  const hitMesh = new THREE.Mesh(
    new THREE.SphereGeometry(hitRadius, 8, 6),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitMesh.position.y = hitY;
  hitMesh.layers.set(2);
  root.add(hitMesh);

  root.scale.setScalar(cfg.scale);
  return { root, bodyMaterials, wardMesh, wings, hitMesh };
}
