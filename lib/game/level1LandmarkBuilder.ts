import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PbrMaterialSet } from './pbrMaterialFactory';

interface GeometryBuckets {
  ashlar: THREE.BufferGeometry[];
  granite: THREE.BufferGeometry[];
  slateRoof: THREE.BufferGeometry[];
  orcIron: THREE.BufferGeometry[];
  charredTimber: THREE.BufferGeometry[];
  banner: THREE.BufferGeometry[];
  windowGlow: THREE.BufferGeometry[];
  emberGlow: THREE.BufferGeometry[];
}

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3(1, 1, 1);
const _mat = new THREE.Matrix4();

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

  // Front (+Z) & Back (-Z) triangles
  pushTri(-hw, 0, hd, 0, 0, hw, 0, hd, 1, 0, 0, height, hd, 0.5, 1, 0, 0, 1);
  pushTri(hw, 0, -hd, 0, 0, -hw, 0, -hd, 1, 0, 0, height, -hd, 0.5, 1, 0, 0, -1);

  // Bottom (-Y)
  pushTri(-hw, 0, -hd, 0, 0, hw, 0, -hd, 1, 0, hw, 0, hd, 1, 1, 0, -1, 0);
  pushTri(-hw, 0, -hd, 0, 0, hw, 0, hd, 1, 1, -hw, 0, hd, 0, 1, 0, -1, 0);

  // Left roof-gable slope
  const len = Math.hypot(height, hw) || 1;
  const lnx = -height / len;
  const lny = hw / len;
  pushTri(-hw, 0, -hd, 0, 0, -hw, 0, hd, 1, 0, 0, height, hd, 1, 1, lnx, lny, 0);
  pushTri(-hw, 0, -hd, 0, 0, 0, height, hd, 1, 1, 0, height, -hd, 0, 1, lnx, lny, 0);

  // Right roof-gable slope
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

function addGondorianGatehouse(
  buckets: GeometryBuckets,
  sampleHeight: (x: number, z: number) => number,
  brazierLights: THREE.PointLight[],
  arenaRoot: THREE.Group,
): void {
  const gx = 18.6;
  const gz = 1.0;
  const baseY = sampleHeight(gx, gz);
  const foot = -0.6;

  // Twin buttressed octagonal watchtowers flanking the archway
  const towerZOffsets = [-2.9, 2.9];
  for (const zOff of towerZOffsets) {
    const tx = gx + 0.25;
    const tz = gz + zOff;
    const towerGround = Math.min(baseY, sampleHeight(tx, tz));

    // Stepped ashlar plinth
    pushGeo(
      buckets.ashlar,
      new THREE.CylinderGeometry(1.58, 1.86, 1.5 - foot, 8),
      tx,
      towerGround + (1.5 + foot) * 0.5,
      tz,
    );
    // Main octagonal ashlar tower shaft
    pushGeo(
      buckets.ashlar,
      new THREE.CylinderGeometry(1.32, 1.48, 5.1, 8),
      tx,
      towerGround + 1.5 + 2.55,
      tz,
    );
    // 4 stepped vertical stone buttresses around each watchtower
    const buttressAngles = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
    for (const ang of buttressAngles) {
      const bx = tx + Math.cos(ang) * 1.38;
      const bz = tz + Math.sin(ang) * 1.38;
      pushGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(0.42, 4.3, 0.52),
        bx,
        towerGround + 2.15,
        bz,
        0,
        -ang,
        0,
      );
      pushGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(0.56, 1.7, 0.66),
        tx + Math.cos(ang) * 1.54,
        towerGround + 0.85,
        tz + Math.sin(ang) * 1.54,
        0,
        -ang,
        0,
      );
    }

    // Corbelled parapet ring
    pushGeo(
      buckets.ashlar,
      new THREE.CylinderGeometry(1.58, 1.34, 0.72, 8),
      tx,
      towerGround + 6.72,
      tz,
    );

    // 8 crenellated merlons forming recessed battlements around tower crown
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const mx = tx + Math.cos(ang) * 1.38;
      const mz = tz + Math.sin(ang) * 1.38;
      pushGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(0.36, 0.65, 0.56),
        mx,
        towerGround + 7.36,
        mz,
        0,
        -ang,
        0,
      );
    }

    // Dark weathered slate spire (NO royal blue)
    pushGeo(
      buckets.slateRoof,
      new THREE.ConeGeometry(1.46, 2.85, 8),
      tx,
      towerGround + 8.5,
      tz,
    );
    // Iron spire collar & finial spike
    pushGeo(
      buckets.orcIron,
      new THREE.CylinderGeometry(0.16, 0.24, 0.22, 6),
      tx,
      towerGround + 9.9,
      tz,
    );
    pushGeo(
      buckets.orcIron,
      new THREE.ConeGeometry(0.1, 0.65, 4),
      tx,
      towerGround + 10.28,
      tz,
    );

    // Muted weathered navy/slate banner hanging on the West face of each watchtower
    const bannerX = tx - 1.78;
    pushGeo(
      buckets.charredTimber,
      new THREE.CylinderGeometry(0.05, 0.05, 1.05, 6),
      bannerX,
      towerGround + 5.25,
      tz,
      Math.PI * 0.5,
      0,
      0,
    );
    pushGeo(
      buckets.orcIron,
      new THREE.BoxGeometry(0.32, 0.08, 0.08),
      bannerX + 0.16,
      towerGround + 5.25,
      tz,
    );
    pushGeo(
      buckets.banner,
      new THREE.BoxGeometry(0.06, 2.15, 0.78),
      bannerX,
      towerGround + 4.12,
      tz,
    );
    // Subtle lower banner border trim (split swallowtail silhouette)
    pushGeo(
      buckets.banner,
      new THREE.BoxGeometry(0.06, 0.36, 0.26),
      bannerX,
      towerGround + 2.9,
      tz - 0.24,
    );
    pushGeo(
      buckets.banner,
      new THREE.BoxGeometry(0.06, 0.36, 0.26),
      bannerX,
      towerGround + 2.9,
      tz + 0.24,
    );
  }

  // Central gatehouse bridge & arched portal
  pushGeo(
    buckets.ashlar,
    new THREE.BoxGeometry(2.2, 2.05, 4.3),
    gx + 0.35,
    baseY + 4.45,
    gz,
  );
  // Stepped archway jamb pilasters & corbelled lintel
  for (const side of [-1, 1]) {
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(1.4, 3.6, 0.65),
      gx - 0.4,
      baseY + 1.8,
      gz + side * 1.52,
    );
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(1.56, 0.5, 0.85),
      gx - 0.4,
      baseY + 3.45,
      gz + side * 1.38,
    );
  }
  // Arch keystone / stepped lintel trim on West face
  pushGeo(
    buckets.ashlar,
    new THREE.BoxGeometry(0.32, 0.72, 3.2),
    gx - 0.84,
    baseY + 3.82,
    gz,
  );
  pushGeo(
    buckets.ashlar,
    new THREE.BoxGeometry(0.42, 0.88, 0.68),
    gx - 0.86,
    baseY + 4.02,
    gz,
  );

  // Recessed battlements along central bridge top
  pushGeo(
    buckets.ashlar,
    new THREE.BoxGeometry(0.34, 0.32, 3.8),
    gx - 0.58,
    baseY + 5.62,
    gz,
  );
  for (let i = -2; i <= 2; i++) {
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(0.36, 0.62, 0.46),
      gx - 0.58,
      baseY + 6.08,
      gz + i * 0.78,
    );
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(0.36, 0.62, 0.46),
      gx + 1.28,
      baseY + 5.85,
      gz + i * 0.78,
    );
  }
  // Pitched dark slate cap behind central gatehouse parapet
  pushGeo(
    buckets.slateRoof,
    createGablePrismGeometry(1.6, 0.95, 3.7),
    gx + 0.35,
    baseY + 5.48,
    gz,
    0,
    Math.PI * 0.5,
    0,
  );

  // Recessed iron-bound portcullis gate (raised above ground path so units enter cleanly)
  const portX = gx - 0.38;
  for (let i = -2; i <= 2; i++) {
    const barZ = gz + i * 0.52;
    pushGeo(
      buckets.orcIron,
      new THREE.BoxGeometry(0.09, 1.55, 0.09),
      portX,
      baseY + 2.82,
      barZ,
    );
    pushGeo(
      buckets.orcIron,
      new THREE.ConeGeometry(0.075, 0.3, 4),
      portX,
      baseY + 1.92,
      barZ,
      Math.PI,
      0,
      0,
    );
  }
  for (const barY of [2.38, 2.96, 3.45]) {
    pushGeo(
      buckets.orcIron,
      new THREE.BoxGeometry(0.11, 0.1, 2.45),
      portX,
      baseY + barY,
      gz,
    );
  }

  // Recessed heavy timber double gate doors slightly ajar inside the archway
  for (const side of [-1, 1]) {
    pushGeo(
      buckets.charredTimber,
      new THREE.BoxGeometry(0.28, 3.25, 0.96),
      gx + 0.75,
      baseY + 1.62,
      gz + side * 1.18,
      0,
      side * 0.34,
      0,
    );
    pushGeo(
      buckets.orcIron,
      new THREE.BoxGeometry(0.32, 0.12, 0.88),
      gx + 0.75,
      baseY + 2.45,
      gz + side * 1.18,
      0,
      side * 0.34,
      0,
    );
    pushGeo(
      buckets.orcIron,
      new THREE.BoxGeometry(0.32, 0.12, 0.88),
      gx + 0.75,
      baseY + 1.05,
      gz + side * 1.18,
      0,
      side * 0.34,
      0,
    );
  }

  // Tiered ashlar curtain walls extending North & South
  for (const side of [-1, 1]) {
    const wz = gz + side * 7.25;
    const wallY = Math.min(baseY, sampleHeight(gx + 0.65, wz));
    // Lower battered tier
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(2.15, 1.4 - foot, 6.1),
      gx + 0.65,
      wallY + (1.4 + foot) * 0.5,
      wz,
    );
    // Upper ashlar curtain wall
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(1.58, 3.1, 6.0),
      gx + 0.72,
      wallY + 1.4 + 1.55,
      wz,
    );
    // Wall parapet & merlons
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(0.34, 0.3, 5.9),
      gx + 0.08,
      wallY + 4.65,
      wz,
    );
    for (let m = -2; m <= 2; m++) {
      pushGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(0.36, 0.58, 0.62),
        gx + 0.08,
        wallY + 5.08,
        wz + m * 1.18,
      );
    }
    // Outer corner buttress pier
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(2.2, 5.2 - foot, 1.6),
      gx + 0.65,
      wallY + (5.2 + foot) * 0.5,
      gz + side * 10.2,
    );
  }

  // Warm flickering stone braziers flanking the archway
  for (const zOff of [-1.85, 1.85]) {
    const bx = gx - 1.45;
    const bz = gz + zOff;
    const by = sampleHeight(bx, bz);

    // Carved ashlar pedestal
    pushGeo(
      buckets.ashlar,
      new THREE.CylinderGeometry(0.34, 0.48, 0.95 - foot, 8),
      bx,
      by + (0.95 + foot) * 0.5,
      bz,
    );
    pushGeo(
      buckets.ashlar,
      new THREE.CylinderGeometry(0.44, 0.34, 0.2, 8),
      bx,
      by + 1.02,
      bz,
    );
    // Iron brazier bowl
    pushGeo(
      buckets.orcIron,
      new THREE.CylinderGeometry(0.42, 0.22, 0.34, 8),
      bx,
      by + 1.24,
      bz,
    );
    // Glowing ember bed
    pushGeo(
      buckets.emberGlow,
      new THREE.DodecahedronGeometry(0.28, 0),
      bx,
      by + 1.38,
      bz,
    );

    const light = new THREE.PointLight(0xff9642, 2.6, 11, 2);
    light.position.set(bx, by + 1.72, bz);
    light.castShadow = false;
    arenaRoot.add(light);
    brazierLights.push(light);
  }
}

function addOrcBreachGate(
  buckets: GeometryBuckets,
  sampleHeight: (x: number, z: number) => number,
  gx: number,
  gz: number,
  rotY: number,
): void {
  const baseY = sampleHeight(gx, gz);
  const foot = -0.6;

  const localPush = (
    bucket: THREE.BufferGeometry[],
    geo: THREE.BufferGeometry,
    lx: number,
    ly: number,
    lz: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => pushLocalGeo(bucket, geo, gx, baseY, gz, rotY, lx, ly, lz, rx, ry, rz);

  // Twin rough-hewn dark granite bastion pillars & wing buttresses
  for (const side of [-1, 1]) {
    // Stepped stone foundation plinth
    localPush(
      buckets.granite,
      new THREE.BoxGeometry(1.75, 1.3 - foot, 1.75),
      side * 2.05,
      (1.3 + foot) * 0.5,
      0,
    );
    // Leaning menacing dark stone monolith pier
    localPush(
      buckets.granite,
      new THREE.BoxGeometry(1.28, 3.6, 1.32),
      side * 1.92,
      2.75,
      0,
      0,
      side * 0.12,
      side * 0.08,
    );
    // Jagged stone crown cap
    localPush(
      buckets.granite,
      new THREE.ConeGeometry(0.82, 1.15, 5),
      side * 1.85,
      4.95,
      0,
      0,
      side * 0.4,
      0,
    );
    // Low flanking rough-stone wing spur
    localPush(
      buckets.granite,
      new THREE.BoxGeometry(1.65, 2.1 - foot, 1.15),
      side * 3.35,
      (2.1 + foot) * 0.5,
      -0.18,
      0,
      side * -0.18,
      0,
    );

    // Upright scarred timber siege post inside the jamb
    localPush(
      buckets.charredTimber,
      new THREE.BoxGeometry(0.42, 3.85 - foot, 0.46),
      side * 1.38,
      (3.85 + foot) * 0.5,
      0.16,
    );
    // Diagonal timber brace beam
    localPush(
      buckets.charredTimber,
      new THREE.BoxGeometry(0.32, 2.2, 0.34),
      side * 2.55,
      1.6,
      0.45,
      0.22,
      0,
      side * 0.48,
    );

    // Hammered blackened-iron armor bands around stone piers
    for (const bandY of [1.85, 3.15]) {
      localPush(
        buckets.orcIron,
        new THREE.BoxGeometry(1.38, 0.24, 1.42),
        side * 1.92,
        bandY,
        0,
        0,
        side * 0.12,
        side * 0.08,
      );
    }

    // Splayed clusters of rusted/blackened iron spikes atop piers & wing spurs
    localPush(
      buckets.orcIron,
      new THREE.ConeGeometry(0.18, 1.35, 4),
      side * 1.85,
      5.55,
      0.08,
      0.15,
      0,
      side * -0.12,
    );
    localPush(
      buckets.orcIron,
      new THREE.ConeGeometry(0.14, 1.05, 4),
      side * 2.35,
      4.65,
      0.45,
      0.48,
      0,
      side * -0.32,
    );
    localPush(
      buckets.orcIron,
      new THREE.ConeGeometry(0.15, 1.1, 4),
      side * 3.45,
      2.55,
      0.22,
      0.35,
      0,
      side * -0.25,
    );

    // Warm ember brazier flanking the Orc breach (NO cyan vertical strips)
    localPush(
      buckets.granite,
      new THREE.CylinderGeometry(0.3, 0.44, 0.7 - foot, 6),
      side * 1.72,
      (0.7 + foot) * 0.5,
      0.95,
    );
    localPush(
      buckets.orcIron,
      new THREE.CylinderGeometry(0.4, 0.2, 0.35, 6),
      side * 1.72,
      0.85,
      0.95,
    );
    localPush(
      buckets.emberGlow,
      new THREE.DodecahedronGeometry(0.26, 0),
      side * 1.72,
      1.02,
      0.95,
    );
  }

  // Heavy rough-hewn timber crossbeams spanning the breach opening
  localPush(
    buckets.charredTimber,
    new THREE.BoxGeometry(5.2, 0.62, 0.72),
    0,
    3.82,
    0.05,
  );
  localPush(
    buckets.charredTimber,
    new THREE.BoxGeometry(4.4, 0.44, 0.52),
    0,
    4.38,
    -0.1,
    0,
    0,
    0.03,
  );

  // Blackened-iron lintel straps & jagged downward iron gate teeth
  for (const sx of [-1.25, 0, 1.25]) {
    localPush(
      buckets.orcIron,
      new THREE.BoxGeometry(0.28, 0.74, 0.82),
      sx,
      3.82,
      0.05,
    );
  }
  for (let i = -2; i <= 2; i++) {
    localPush(
      buckets.orcIron,
      new THREE.ConeGeometry(0.11, 0.65, 4),
      i * 0.56,
      3.25,
      0.16,
      Math.PI,
      0,
      0,
    );
    // Upward crown spikes along top crossbeam
    localPush(
      buckets.orcIron,
      new THREE.ConeGeometry(0.14, 0.95, 4),
      i * 0.72,
      4.95,
      0.05,
      0.18,
      0,
      i * 0.08,
    );
  }
}

function addValleyCottage(
  buckets: GeometryBuckets,
  sampleHeight: (x: number, z: number) => number,
  cx: number,
  cz: number,
  rotY: number,
): void {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const sampleLocal = (lx: number, lz: number) =>
    sampleHeight(cx + lx * cos + lz * sin, cz - lx * sin + lz * cos);

  const cornerHeights = [
    sampleHeight(cx, cz),
    sampleLocal(-1.45, -1.15),
    sampleLocal(1.45, -1.15),
    sampleLocal(-1.45, 1.15),
    sampleLocal(1.45, 1.15),
  ];
  const minGround = Math.min(...cornerHeights);
  const maxGround = Math.max(...cornerHeights);
  const floorY = maxGround + 0.35;
  const plinthBottom = minGround - 0.5;
  const plinthHeight = floorY - plinthBottom;

  const localPush = (
    bucket: THREE.BufferGeometry[],
    geo: THREE.BufferGeometry,
    lx: number,
    ly: number,
    lz: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => pushLocalGeo(bucket, geo, cx, floorY, cz, rotY, lx, ly, lz, rx, ry, rz);

  // Stone foundation plinth seated flush down into the sloped hillside
  localPush(
    buckets.ashlar,
    new THREE.BoxGeometry(3.05, plinthHeight, 2.35),
    0,
    -plinthHeight * 0.5,
    0,
  );

  // Stone cottage walls + triangular gable end walls
  const wallH = 1.45;
  const wallW = 2.8;
  const wallD = 2.1;
  localPush(buckets.ashlar, new THREE.BoxGeometry(wallW, wallH, wallD), 0, wallH * 0.5, 0);

  const gableH = 1.05;
  localPush(
    buckets.ashlar,
    createGablePrismGeometry(wallD, gableH, wallW),
    0,
    wallH,
    0,
    0,
    Math.PI * 0.5,
    0,
  );

  // Exposed dark timber framing: corner posts, sill & wall-plate beams, door, and gable rafters
  for (const sx of [-1.38, 1.38]) {
    for (const sz of [-1.03, 1.03]) {
      localPush(
        buckets.charredTimber,
        new THREE.BoxGeometry(0.16, wallH + 0.08, 0.16),
        sx,
        wallH * 0.5,
        sz,
      );
    }
  }
  // Horizontal wall-plate and mid-timber beams
  for (const sz of [-1.04, 1.04]) {
    localPush(buckets.charredTimber, new THREE.BoxGeometry(2.88, 0.13, 0.14), 0, wallH, sz);
    localPush(buckets.charredTimber, new THREE.BoxGeometry(2.88, 0.12, 0.14), 0, 0.06, sz);
  }
  for (const sx of [-1.4, 1.4]) {
    localPush(buckets.charredTimber, new THREE.BoxGeometry(0.14, 0.13, 2.16), sx, wallH, 0);
    localPush(buckets.charredTimber, new THREE.BoxGeometry(0.14, 0.12, 2.16), sx, 0.06, 0);
    // Vertical gable king-post
    localPush(
      buckets.charredTimber,
      new THREE.BoxGeometry(0.12, gableH, 0.14),
      sx,
      wallH + gableH * 0.5,
      0,
    );
  }

  // Front oak door + frame (+Z side)
  localPush(buckets.charredTimber, new THREE.BoxGeometry(0.58, 1.08, 0.12), -0.62, 0.54, 1.04);
  localPush(buckets.charredTimber, new THREE.BoxGeometry(0.7, 0.12, 0.18), -0.62, 1.1, 1.06);

  // Pitched gabled slate roof (two overhanging roof planes + ridge timber beam)
  const slopeAngle = Math.atan2(gableH, wallD * 0.5);
  const slopeLen = Math.hypot(wallD * 0.5, gableH) + 0.36;
  const roofCenterY = wallH + gableH * 0.5 + 0.03;
  const roofOffsetZ = wallD * 0.25 + 0.05;

  for (const side of [-1, 1]) {
    localPush(
      buckets.slateRoof,
      new THREE.BoxGeometry(wallW + 0.44, 0.13, slopeLen),
      0,
      roofCenterY,
      side * roofOffsetZ,
      side * slopeAngle,
      0,
      0,
    );
    // Timber bargeboard trim at gable ends
    for (const sx of [-1.42, 1.42]) {
      localPush(
        buckets.charredTimber,
        new THREE.BoxGeometry(0.1, 0.16, slopeLen),
        sx,
        roofCenterY - 0.03,
        side * roofOffsetZ,
        side * slopeAngle,
        0,
        0,
      );
    }
  }
  // Timber ridge beam along roof peak
  localPush(
    buckets.charredTimber,
    new THREE.BoxGeometry(wallW + 0.52, 0.16, 0.16),
    0,
    wallH + gableH + 0.06,
    0,
  );

  // Stonework chimney rising cleanly through the back roof slope
  localPush(buckets.ashlar, new THREE.BoxGeometry(0.62, 2.75, 0.62), 0.92, 1.65, -0.58);
  localPush(buckets.ashlar, new THREE.BoxGeometry(0.76, 0.2, 0.76), 0.92, 3.06, -0.58);

  // Recessed warm amber hearth windows with dark timber frames
  const windowSpecs: Array<[number, number, number, number]> = [
    [0.58, 0.76, 1.06, 0],
    [-0.12, 0.76, -1.06, Math.PI],
    [-1.41, 0.76, 0, -Math.PI * 0.5],
  ];
  for (const [wx, wy, wz, wRotY] of windowSpecs) {
    localPush(
      buckets.charredTimber,
      new THREE.BoxGeometry(0.64, 0.56, 0.1),
      wx,
      wy,
      wz,
      0,
      wRotY,
      0,
    );
    localPush(
      buckets.windowGlow,
      new THREE.BoxGeometry(0.46, 0.38, 0.13),
      wx,
      wy,
      wz,
      0,
      wRotY,
      0,
    );
  }
}

function addTimberBridge(
  buckets: GeometryBuckets,
  sampleHeight: (x: number, z: number) => number,
): void {
  const bx = -11.2;
  const bz = -3.0;
  const halfSpan = 2.35;
  const westGround = sampleHeight(bx - halfSpan, bz);
  const eastGround = sampleHeight(bx + halfSpan, bz);
  const minBank = Math.min(westGround, eastGround, sampleHeight(bx, bz));
  const deckY = Math.max(westGround, eastGround, 0.16);
  const abutmentBottom = minBank - 0.85;
  const abutmentHeight = deckY + 0.05 - abutmentBottom;

  // Stone bridge abutments & flared wing-walls on both banks
  for (const side of [-1, 1]) {
    const ax = bx + side * halfSpan;
    pushGeo(
      buckets.ashlar,
      new THREE.BoxGeometry(0.95, abutmentHeight, 3.45),
      ax,
      abutmentBottom + abutmentHeight * 0.5,
      bz,
    );
    for (const zSide of [-1, 1]) {
      pushGeo(
        buckets.ashlar,
        new THREE.BoxGeometry(0.85, abutmentHeight + 0.45, 0.55),
        ax + side * 0.25,
        abutmentBottom + (abutmentHeight + 0.45) * 0.5,
        bz + zSide * 1.65,
        0,
        side * zSide * -0.22,
        0,
      );
    }
  }

  // Heavy longitudinal timber stringer beams beneath the planked deck
  for (const zOff of [-1.05, 0, 1.05]) {
    pushGeo(
      buckets.charredTimber,
      new THREE.BoxGeometry(4.65, 0.22, 0.24),
      bx,
      deckY - 0.12,
      bz + zOff,
    );
  }

  // Planked timber deck spanning across the stream/gully
  const plankCount = 12;
  const spanLen = 4.32;
  const stepX = spanLen / plankCount;
  for (let i = 0; i < plankCount; i++) {
    const px = bx - spanLen * 0.5 + stepX * (i + 0.5);
    pushGeo(
      buckets.charredTimber,
      new THREE.BoxGeometry(stepX - 0.04, 0.12, 3.12),
      px,
      deckY + 0.03,
      bz,
    );
  }

  // Side timber guardrails (posts + upper & lower rails)
  for (const zSide of [-1, 1]) {
    const railZ = bz + zSide * 1.48;
    for (let i = 0; i < 5; i++) {
      const postX = bx - 1.9 + i * 0.95;
      pushGeo(
        buckets.charredTimber,
        new THREE.BoxGeometry(0.16, 0.88, 0.16),
        postX,
        deckY + 0.44,
        railZ,
      );
    }
    pushGeo(
      buckets.charredTimber,
      new THREE.BoxGeometry(4.2, 0.12, 0.14),
      bx,
      deckY + 0.82,
      railZ,
    );
    pushGeo(
      buckets.charredTimber,
      new THREE.BoxGeometry(4.2, 0.09, 0.1),
      bx,
      deckY + 0.46,
      railZ,
    );
  }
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

export function buildLevel1Landmarks(
  arenaRoot: THREE.Group,
  pbr: PbrMaterialSet,
  sampleHeight: (x: number, z: number) => number,
): THREE.PointLight[] {
  const buckets: GeometryBuckets = {
    ashlar: [],
    granite: [],
    slateRoof: [],
    orcIron: [],
    charredTimber: [],
    banner: [],
    windowGlow: [],
    emberGlow: [],
  };
  const brazierLights: THREE.PointLight[] = [];

  // 1. Right Gondorian Gatehouse / Keep (18.6, 0, 1.0)
  addGondorianGatehouse(buckets, sampleHeight, brazierLights, arenaRoot);

  // 2. Left West Ravine Gate (-19.2, 0, -3.0) & Top North Gate (4.2, 0, -14.2)
  addOrcBreachGate(buckets, sampleHeight, -19.2, -3.0, Math.PI * 0.5);
  addOrcBreachGate(buckets, sampleHeight, 4.2, -14.2, 0);

  // 3. 3 Valley Cottages & Timber Bridge
  const cottageSites: Array<[number, number, number]> = [
    [-11.0, 10.5, 0.35],
    [2.5, 11.2, -0.28],
    [-13.5, -10.8, -0.38],
  ];
  for (const [cx, cz, rotY] of cottageSites) {
    addValleyCottage(buckets, sampleHeight, cx, cz, rotY);
  }
  addTimberBridge(buckets, sampleHeight);

  // Merge by material for minimal draw calls (8 meshes total)
  const bannerMat = new THREE.MeshStandardMaterial({
    color: 0x263547,
    roughness: 0.9,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 0.95,
    roughness: 0.45,
    metalness: 0.05,
  });
  const emberMat = new THREE.MeshStandardMaterial({
    color: 0xffb347,
    emissive: 0xea580c,
    emissiveIntensity: 1.65,
    roughness: 0.35,
    metalness: 0.05,
  });

  flushMergedBucket(arenaRoot, buckets.ashlar, pbr.ashlar, true, true);
  flushMergedBucket(arenaRoot, buckets.granite, pbr.granite, true, true);
  flushMergedBucket(arenaRoot, buckets.slateRoof, pbr.slateRoof, true, true);
  flushMergedBucket(arenaRoot, buckets.orcIron, pbr.orcIron, true, true);
  flushMergedBucket(arenaRoot, buckets.charredTimber, pbr.charredTimber, true, true);
  flushMergedBucket(arenaRoot, buckets.banner, bannerMat, true, true);
  flushMergedBucket(arenaRoot, buckets.windowGlow, windowMat, false, false);
  flushMergedBucket(arenaRoot, buckets.emberGlow, emberMat, false, false);

  return brazierLights;
}
