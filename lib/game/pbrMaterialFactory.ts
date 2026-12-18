import * as THREE from 'three';

export interface PbrMaterialSet {
  granite: THREE.MeshStandardMaterial;
  valleyGrass: THREE.MeshStandardMaterial;
  warRoad: THREE.MeshStandardMaterial;
  ashlar: THREE.MeshStandardMaterial;
  slateRoof: THREE.MeshStandardMaterial;
  charredTimber: THREE.MeshStandardMaterial;
  orcIron: THREE.MeshStandardMaterial;
  burnishedBrass: THREE.MeshStandardMaterial;
  invaderHide: THREE.MeshStandardMaterial;
  invaderArmor: THREE.MeshStandardMaterial;
  invaderLeather: THREE.MeshStandardMaterial;
  towerAtlas: THREE.MeshStandardMaterial;
}

export const TOWER_ATLAS_TILE_SIZE = 512;
export const TOWER_ATLAS_COLUMNS = 3;
export const TOWER_ATLAS_ROWS = 2;
export const TOWER_ATLAS_GUTTER = 10;
export const TOWER_ATLAS_TILE = {
  ashlar: 0,
  granite: 1,
  timber: 2,
  iron: 3,
  bronze: 4,
  detail: 5,
} as const;

let cachedSet: PbrMaterialSet | null = null;
let cachedKey = '';
const cachedTextures: THREE.CanvasTexture[] = [];

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvasTexture(
  size: number,
  colorSpace: THREE.ColorSpace,
  anisotropy: number,
  repeatX: number,
  repeatY: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  height = size,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  cachedTextures.push(tex);
  return tex;
}

function makeTowerAtlasTexture(
  anisotropy: number,
  colorSpace: THREE.ColorSpace,
  sources: Array<THREE.Texture | null>,
  fallbackColor: string,
  tileValues?: number[],
): THREE.CanvasTexture {
  const width = TOWER_ATLAS_TILE_SIZE * TOWER_ATLAS_COLUMNS;
  const height = TOWER_ATLAS_TILE_SIZE * TOWER_ATLAS_ROWS;
  return makeCanvasTexture(width, colorSpace, anisotropy, 1, 1, (ctx) => {
    ctx.fillStyle = fallbackColor;
    ctx.fillRect(0, 0, width, height);
    for (let tile = 0; tile < TOWER_ATLAS_COLUMNS * TOWER_ATLAS_ROWS; tile++) {
      const x = (tile % TOWER_ATLAS_COLUMNS) * TOWER_ATLAS_TILE_SIZE;
      const y = Math.floor(tile / TOWER_ATLAS_COLUMNS) * TOWER_ATLAS_TILE_SIZE;
      const value = tileValues?.[tile];
      if (value !== undefined) {
        ctx.fillStyle = `rgb(${value},${value},${value})`;
        ctx.fillRect(x, y, TOWER_ATLAS_TILE_SIZE, TOWER_ATLAS_TILE_SIZE);
        continue;
      }

      const image = sources[tile]?.image as HTMLCanvasElement | undefined;
      if (!image) continue;

      const gutter = TOWER_ATLAS_GUTTER;
      const inner = TOWER_ATLAS_TILE_SIZE - gutter * 2;
      const sourceWidth = image.width;
      const sourceHeight = image.height;
      ctx.drawImage(image, 0, 0, sourceWidth, sourceHeight, x + gutter, y + gutter, inner, inner);
      ctx.drawImage(image, 0, 0, sourceWidth, 1, x + gutter, y, inner, gutter);
      ctx.drawImage(
        image,
        0,
        sourceHeight - 1,
        sourceWidth,
        1,
        x + gutter,
        y + TOWER_ATLAS_TILE_SIZE - gutter,
        inner,
        gutter,
      );
      ctx.drawImage(image, 0, 0, 1, sourceHeight, x, y + gutter, gutter, inner);
      ctx.drawImage(
        image,
        sourceWidth - 1,
        0,
        1,
        sourceHeight,
        x + TOWER_ATLAS_TILE_SIZE - gutter,
        y + gutter,
        gutter,
        inner,
      );
      ctx.drawImage(image, 0, 0, 1, 1, x, y, gutter, gutter);
      ctx.drawImage(
        image,
        sourceWidth - 1,
        0,
        1,
        1,
        x + TOWER_ATLAS_TILE_SIZE - gutter,
        y,
        gutter,
        gutter,
      );
      ctx.drawImage(
        image,
        0,
        sourceHeight - 1,
        1,
        1,
        x,
        y + TOWER_ATLAS_TILE_SIZE - gutter,
        gutter,
        gutter,
      );
      ctx.drawImage(
        image,
        sourceWidth - 1,
        sourceHeight - 1,
        1,
        1,
        x + TOWER_ATLAS_TILE_SIZE - gutter,
        y + TOWER_ATLAS_TILE_SIZE - gutter,
        gutter,
        gutter,
      );
    }
  }, height);
}

/** Draws a circle wrapped across seamless texture boundaries. */
function fillWrappedArc(
  ctx: CanvasRenderingContext2D,
  size: number,
  x: number,
  y: number,
  r: number,
): void {
  const offsetsX = x - r < 0 ? [0, size] : x + r > size ? [0, -size] : [0];
  const offsetsY = y - r < 0 ? [0, size] : y + r > size ? [0, -size] : [0];
  for (const ox of offsetsX) {
    for (const oy of offsetsY) {
      ctx.beginPath();
      ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Draws a rectangle wrapped across seamless texture boundaries. */
function fillWrappedRect(
  ctx: CanvasRenderingContext2D,
  size: number,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const offsetsX = x < 0 ? [0, size] : x + w > size ? [0, -size] : [0];
  const offsetsY = y < 0 ? [0, size] : y + h > size ? [0, -size] : [0];
  for (const ox of offsetsX) {
    for (const oy of offsetsY) {
      ctx.fillRect(x + ox, y + oy, w, h);
    }
  }
}

/** Draws a line segment wrapped across seamless texture boundaries. */
function strokeWrappedLine(
  ctx: CanvasRenderingContext2D,
  size: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): void {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  const offsetsX = minX < 0 ? [0, size] : maxX > size ? [0, -size] : [0];
  const offsetsY = minY < 0 ? [0, size] : maxY > size ? [0, -size] : [0];
  for (const ox of offsetsX) {
    for (const oy of offsetsY) {
      ctx.beginPath();
      ctx.moveTo(x1 + ox, y1 + oy);
      ctx.lineTo(x2 + ox, y2 + oy);
      ctx.stroke();
    }
  }
}

export function getTolkienPbrMaterials(texSize: number, maxAnisotropy: number): PbrMaterialSet {
  const aniso = Math.min(Math.max(1, maxAnisotropy), 8);
  const key = `${texSize}_${aniso}`;
  if (cachedSet && cachedKey === key) {
    return cachedSet;
  }
  disposePbrCache();
  cachedKey = key;

  // 1. Stratified Highland / Dwarven Granite (rich faceted mineral & quartz contrast)
  const graniteMap = makeCanvasTexture(texSize, THREE.SRGBColorSpace, aniso, 6, 6, (ctx, s) => {
    const rand = seededRand(101);
    const scale = s / 512;
    ctx.fillStyle = '#585f66';
    ctx.fillRect(0, 0, s, s);

    // Stratified mineral bands
    const bandStep = Math.max(3, Math.round(5 * scale));
    for (let y = 0; y < s; y += bandStep) {
      const shade = 74 + Math.floor(rand() * 38);
      const warm = rand() > 0.65 ? 5 : 0;
      ctx.fillStyle = `rgb(${shade + warm}, ${shade + 4}, ${shade + 7})`;
      ctx.fillRect(0, y, s, bandStep + Math.floor(rand() * 3 * scale));
    }

    // Crag fracture ledges & chiseled mineral pockets
    for (let i = 0; i < 620; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const w = (10 + rand() * 34) * scale;
      const h = (3 + rand() * 8) * scale;
      const v = rand() > 0.5 ? 104 + Math.floor(rand() * 36) : 48 + Math.floor(rand() * 32);
      ctx.fillStyle = `rgba(${v}, ${v + 2}, ${v + 5}, 0.38)`;
      fillWrappedRect(ctx, s, x, y, w, h);
    }

    // Highland lichen, moss, dark crevices & bright quartz flecks
    for (let i = 0; i < 700; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const r = (1.5 + rand() * 6.5) * scale;
      const roll = rand();
      if (roll > 0.8) {
        ctx.fillStyle = 'rgba(72, 86, 56, 0.28)'; // moss/lichen
      } else if (roll > 0.58) {
        ctx.fillStyle = 'rgba(176, 182, 180, 0.28)'; // bright quartz fleck
      } else {
        ctx.fillStyle = 'rgba(26, 30, 34, 0.3)'; // dark crevice
      }
      fillWrappedArc(ctx, s, x, y, r);
    }
  });
  const graniteBump = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 6, 6, (ctx, s) => {
    const rand = seededRand(102);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(128,128,128)';
    ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += Math.max(3, Math.round(6 * scale))) {
      const v = 96 + Math.floor(rand() * 64);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, s, Math.max(2, Math.round(4 * scale)));
    }
    for (let i = 0; i < 700; i++) {
      const v = rand() > 0.35 ? 156 + Math.floor(rand() * 64) : 40 + Math.floor(rand() * 44);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      fillWrappedRect(ctx, s, rand() * s, rand() * s, (6 + rand() * 20) * scale, (2 + rand() * 6) * scale);
    }
  });
  const graniteRough = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 6, 6, (ctx, s) => {
    const rand = seededRand(103);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(224,224,224)';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 600; i++) {
      const v = rand() > 0.72 ? 174 + Math.floor(rand() * 34) : 212 + Math.floor(rand() * 38);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      fillWrappedRect(ctx, s, rand() * s, rand() * s, (6 + rand() * 18) * scale, (3 + rand() * 8) * scale);
    }
  });
  const granite = new THREE.MeshStandardMaterial({
    map: graniteMap,
    bumpMap: graniteBump,
    bumpScale: 0.055,
    roughnessMap: graniteRough,
    roughness: 0.88,
    metalness: 0.05,
  });

  // 2. Tolkien Valley Meadow Grass (muted mossy olive-green #48593a / #586945 + earthy loam #4d4335 + rock flecks)
  const grassMap = makeCanvasTexture(texSize, THREE.SRGBColorSpace, aniso, 8, 8, (ctx, s) => {
    const rand = seededRand(151);
    const scale = s / 512;
    ctx.fillStyle = '#48593a';
    ctx.fillRect(0, 0, s, s);

    // Organic meadow clover, sunlit olive & earthy loam patches
    for (let i = 0; i < 360; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const r = (10 + rand() * 28) * scale;
      const roll = rand();
      if (roll < 0.42) {
        ctx.fillStyle = 'rgba(88, 105, 69, 0.36)'; // #586945 meadow olive
      } else if (roll < 0.72) {
        ctx.fillStyle = 'rgba(77, 67, 53, 0.34)'; // #4d4335 earthy loam
      } else {
        ctx.fillStyle = 'rgba(62, 78, 49, 0.32)'; // deeper mossy turf
      }
      fillWrappedArc(ctx, s, x, y, r);
    }

    // Fine grass blade tufts & dry fescue wisps
    for (let i = 0; i < 1600; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const w = (1.2 + rand() * 1.8) * scale;
      const h = (4 + rand() * 8) * scale;
      const roll = rand();
      if (roll > 0.84) {
        ctx.fillStyle = 'rgba(116, 110, 74, 0.45)'; // dry meadow wisp
      } else if (roll > 0.4) {
        ctx.fillStyle = 'rgba(98, 118, 76, 0.42)'; // sunlit blade
      } else {
        ctx.fillStyle = 'rgba(54, 68, 44, 0.42)'; // shaded tuft
      }
      fillWrappedRect(ctx, s, x, y, w, h);
    }

    // Scattered weathered limestone/granite rock flecks
    for (let i = 0; i < 260; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const r = (1.2 + rand() * 3.2) * scale;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(110, 106, 96, 0.55)' : 'rgba(90, 86, 78, 0.55)';
      fillWrappedArc(ctx, s, x, y, r);
    }
  });
  const grassBump = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 8, 8, (ctx, s) => {
    const rand = seededRand(152);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(120,120,120)';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 1400; i++) {
      const v = 90 + Math.floor(rand() * 95);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      fillWrappedRect(ctx, s, rand() * s, rand() * s, (1.5 + rand() * 2.5) * scale, (3 + rand() * 7) * scale);
    }
    for (let i = 0; i < 200; i++) {
      const v = 185 + Math.floor(rand() * 45);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      fillWrappedArc(ctx, s, rand() * s, rand() * s, (1.5 + rand() * 3) * scale);
    }
  });
  const grassRough = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 8, 8, (ctx, s) => {
    const rand = seededRand(153);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(238,238,238)';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 540; i++) {
      const v = 222 + Math.floor(rand() * 30);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      fillWrappedArc(ctx, s, rand() * s, rand() * s, (4 + rand() * 14) * scale);
    }
  });
  const valleyGrass = new THREE.MeshStandardMaterial({
    map: grassMap,
    bumpMap: grassBump,
    bumpScale: 0.04,
    roughnessMap: grassRough,
    roughness: 0.94,
    metalness: 0.02,
  });

  // 3. Packed Earth & Worn Cobblestone War-Road with Mossy Edges
  const roadMap = makeCanvasTexture(texSize, THREE.SRGBColorSpace, aniso, 8, 1, (ctx, s) => {
    const rand = seededRand(201);
    const scale = s / 512;
    ctx.fillStyle = '#5b5043';
    ctx.fillRect(0, 0, s, s);

    // Mossy road shoulders along top and bottom V-edges
    const edgeGradTop = ctx.createLinearGradient(0, 0, 0, s * 0.18);
    edgeGradTop.addColorStop(0, 'rgba(72, 89, 58, 0.88)');
    edgeGradTop.addColorStop(1, 'rgba(72, 89, 58, 0)');
    ctx.fillStyle = edgeGradTop;
    ctx.fillRect(0, 0, s, s * 0.18);

    const edgeGradBot = ctx.createLinearGradient(0, s * 0.82, 0, s);
    edgeGradBot.addColorStop(0, 'rgba(72, 89, 58, 0)');
    edgeGradBot.addColorStop(1, 'rgba(72, 89, 58, 0.88)');
    ctx.fillStyle = edgeGradBot;
    ctx.fillRect(0, s * 0.82, s, s * 0.18);

    // Wagon-rut wear bands
    ctx.fillStyle = 'rgba(46, 39, 32, 0.34)';
    ctx.fillRect(0, s * 0.26, s, s * 0.13);
    ctx.fillRect(0, s * 0.61, s, s * 0.13);

    // Worn embedded cobblestones
    for (let i = 0; i < 360; i++) {
      const x = rand() * s;
      const y = s * 0.1 + rand() * (s * 0.8);
      const w = (10 + rand() * 20) * scale;
      const h = (7 + rand() * 13) * scale;
      const v = 88 + Math.floor(rand() * 28);
      ctx.fillStyle = `rgb(${v + 6}, ${v + 1}, ${v - 7})`;
      fillWrappedRect(ctx, s, x, y, w, h);
    }

    // Mossy tufts creeping into edge stones
    for (let i = 0; i < 240; i++) {
      const x = rand() * s;
      const y = rand() > 0.5 ? rand() * s * 0.16 : s * 0.84 + rand() * s * 0.16;
      const r = (3 + rand() * 8) * scale;
      ctx.fillStyle = rand() > 0.4 ? 'rgba(72, 89, 58, 0.55)' : 'rgba(88, 105, 69, 0.45)';
      fillWrappedArc(ctx, s, x, y, r);
    }
  });
  const roadBump = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 8, 1, (ctx, s) => {
    const rand = seededRand(202);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(112,112,112)';
    ctx.fillRect(0, 0, s, s);
    // Depressed wagon ruts
    ctx.fillStyle = 'rgb(78,78,78)';
    ctx.fillRect(0, s * 0.26, s, s * 0.13);
    ctx.fillRect(0, s * 0.61, s, s * 0.13);
    // Raised cobblestone crowns
    for (let i = 0; i < 360; i++) {
      const v = 148 + Math.floor(rand() * 62);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      fillWrappedRect(
        ctx,
        s,
        rand() * s,
        s * 0.1 + rand() * (s * 0.8),
        (9 + rand() * 18) * scale,
        (6 + rand() * 11) * scale,
      );
    }
  });
  const roadRough = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 8, 1, (ctx, s) => {
    const rand = seededRand(203);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(220,220,220)';
    ctx.fillRect(0, 0, s, s);
    // Slightly burnished cobbles
    for (let i = 0; i < 200; i++) {
      const v = 178 + Math.floor(rand() * 44);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      fillWrappedRect(
        ctx,
        s,
        rand() * s,
        s * 0.1 + rand() * (s * 0.8),
        (8 + rand() * 16) * scale,
        (7 + rand() * 12) * scale,
      );
    }
    // Matte mossy shoulders
    ctx.fillStyle = 'rgba(242,242,242,0.75)';
    ctx.fillRect(0, 0, s, s * 0.14);
    ctx.fillRect(0, s * 0.86, s, s * 0.14);
  });
  const warRoad = new THREE.MeshStandardMaterial({
    map: roadMap,
    bumpMap: roadBump,
    bumpScale: 0.045,
    roughnessMap: roadRough,
    roughness: 0.86,
    metalness: 0.04,
  });

  // 4. Dressed Elven/Gondorian Ashlar & Etched Frost-Stone Masonry (crisp mortar, bevels, chisel texture)
  const ashlarMap = makeCanvasTexture(texSize, THREE.SRGBColorSpace, aniso, 2, 2, (ctx, s) => {
    const rand = seededRand(301);
    const scale = s / 512;
    // Deep mortar bed base for strong block separation
    ctx.fillStyle = '#484d52';
    ctx.fillRect(0, 0, s, s);

    const rows = 8;
    const cols = 4;
    const rowH = s / rows;
    const colW = s / cols;
    const joint = Math.max(2, Math.round(3.2 * scale));

    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (colW * 0.5);
      for (let c = -1; c <= cols; c++) {
        const bx = c * colW + offset + joint;
        const by = r * rowH + joint;
        const bw = colW - joint * 2;
        const bh = rowH - joint * 2;
        const v = 172 + Math.floor(rand() * 34);
        ctx.fillStyle = `rgb(${v}, ${v + 2}, ${v + 4})`;
        ctx.fillRect(bx, by, bw, bh);

        // Dressed stone top/left bevel highlight for crisp carved relief
        ctx.fillStyle = 'rgba(232, 236, 240, 0.36)';
        ctx.fillRect(bx, by, bw, Math.max(1.5, 2.5 * scale));
        ctx.fillRect(bx, by, Math.max(1.5, 2.5 * scale), bh);

        // Dressed-stone chisel speckles & etched mineral grain
        for (let k = 0; k < 18; k++) {
          const sv = v - 20 + Math.floor(rand() * 30);
          ctx.fillStyle = `rgba(${sv}, ${sv + 1}, ${sv + 3}, 0.42)`;
          ctx.fillRect(bx + rand() * bw * 0.85, by + rand() * bh * 0.85, (5 + rand() * 4) * scale, (2 + rand() * 2) * scale);
        }
      }
    }

    // Rain-wash streaks
    for (let i = 0; i < 52; i++) {
      ctx.fillStyle = 'rgba(42, 48, 54, 0.18)';
      fillWrappedRect(ctx, s, rand() * s, 0, (2 + rand() * 5) * scale, s);
    }

    // Small weathered micro-pits catch light along block bevels and mortar breaks.
    for (let i = 0; i < 460; i++) {
      const r = (0.7 + rand() * 2.6) * scale;
      ctx.fillStyle = rand() > 0.62 ? 'rgba(18, 22, 24, 0.34)' : 'rgba(238, 242, 244, 0.22)';
      fillWrappedArc(ctx, s, rand() * s, rand() * s, r);
    }

    // Damp moss stains along mortar seams
    for (let i = 0; i < 140; i++) {
      const x = rand() * s;
      const y = Math.floor(rand() * rows) * rowH + (rand() - 0.5) * 8 * scale;
      const r = (4 + rand() * 11) * scale;
      ctx.fillStyle = 'rgba(66, 82, 52, 0.3)';
      fillWrappedArc(ctx, s, x, y, r);
    }
  });
  const ashlarBump = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 2, 2, (ctx, s) => {
    const rand = seededRand(302);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(38,38,38)';
    ctx.fillRect(0, 0, s, s);
    const rows = 8;
    const cols = 4;
    const rowH = s / rows;
    const colW = s / cols;
    const joint = Math.max(2, Math.round(3.2 * scale));
    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (colW * 0.5);
      for (let c = -1; c <= cols; c++) {
        const bx = c * colW + offset + joint;
        const by = r * rowH + joint;
        const bw = colW - joint * 2;
        const bh = rowH - joint * 2;
        const v = 180 + Math.floor(rand() * 42);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(bx, by, bw, bh);
        ctx.fillStyle = 'rgb(236,236,236)';
        ctx.fillRect(bx, by, bw, Math.max(1.5, 2.2 * scale));
      }
    }
    for (let i = 0; i < 520; i++) {
      const v = rand() > 0.55 ? 210 + Math.floor(rand() * 30) : 42 + Math.floor(rand() * 44);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      fillWrappedArc(ctx, s, rand() * s, rand() * s, (0.8 + rand() * 2.8) * scale);
    }
  });
  const ashlarRough = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 2, 2, (ctx, s) => {
    const rand = seededRand(303);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(244,244,244)';
    ctx.fillRect(0, 0, s, s);
    const rows = 8;
    const cols = 4;
    const rowH = s / rows;
    const colW = s / cols;
    const joint = Math.max(2, Math.round(3.2 * scale));
    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (colW * 0.5);
      for (let c = -1; c <= cols; c++) {
        const v = 152 + Math.floor(rand() * 58);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(c * colW + offset + joint, r * rowH + joint, colW - joint * 2, rowH - joint * 2);
      }
    }
    // High-roughness weathered patches
    for (let i = 0; i < 220; i++) {
      const v = 218 + Math.floor(rand() * 34);
      ctx.fillStyle = `rgba(${v},${v},${v},0.46)`;
      fillWrappedArc(ctx, s, rand() * s, rand() * s, (5 + rand() * 14) * scale);
    }
  });
  const ashlar = new THREE.MeshStandardMaterial({
    map: ashlarMap,
    bumpMap: ashlarBump,
    bumpScale: 0.052,
    roughnessMap: ashlarRough,
    roughness: 0.82,
    metalness: 0.06,
  });

  // 5. Dark Weathered Slate Roof Shingles (muted charcoal-slate #343b42, zero royal blue)
  const slateMap = makeCanvasTexture(texSize, THREE.SRGBColorSpace, aniso, 3, 3, (ctx, s) => {
    const rand = seededRand(351);
    const scale = s / 512;
    ctx.fillStyle = '#343b42';
    ctx.fillRect(0, 0, s, s);

    const rows = 10;
    const cols = 6;
    const rowH = s / rows;
    const colW = s / cols;

    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (colW * 0.5);
      for (let c = -1; c <= cols; c++) {
        const sx = c * colW + offset;
        const sy = r * rowH;
        const delta = Math.floor(rand() * 22) - 10;
        // Neutral muted charcoal-slate around #343b42 — strictly zero royal blue
        const rr = 54 + delta;
        const gg = 60 + delta;
        const bb = 66 + delta;
        ctx.fillStyle = `rgb(${rr}, ${gg}, ${bb})`;
        ctx.fillRect(sx + 1, sy, colW - 2, rowH - 2);

        // Subtle mineral bevel edge along upper shingle lip
        ctx.fillStyle = 'rgba(92, 98, 104, 0.36)';
        ctx.fillRect(sx + 1, sy, colW - 2, Math.max(1.5, 2 * scale));

        // Crisp overlap shadow along lower shingle lip
        ctx.fillStyle = 'rgba(16, 19, 22, 0.65)';
        ctx.fillRect(sx, sy + rowH - Math.max(2, Math.round(3 * scale)), colW, Math.max(2, Math.round(3 * scale)));
      }
    }

    // Subtle weathered mineral dust & moss specks
    for (let i = 0; i < 160; i++) {
      const x = rand() * s;
      const y = rand() * s;
      ctx.fillStyle = rand() > 0.65 ? 'rgba(68, 78, 56, 0.25)' : 'rgba(96, 100, 104, 0.24)';
      fillWrappedArc(ctx, s, x, y, (1.5 + rand() * 4) * scale);
    }
  });
  const slateBump = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 3, 3, (ctx, s) => {
    const rand = seededRand(352);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(62,62,62)';
    ctx.fillRect(0, 0, s, s);
    const rows = 10;
    const cols = 6;
    const rowH = s / rows;
    const colW = s / cols;
    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (colW * 0.5);
      for (let c = -1; c <= cols; c++) {
        const sx = c * colW + offset;
        const sy = r * rowH;
        const grad = ctx.createLinearGradient(0, sy, 0, sy + rowH);
        const topV = 106 + Math.floor(rand() * 24);
        const botV = 204 + Math.floor(rand() * 28);
        grad.addColorStop(0, `rgb(${topV},${topV},${topV})`);
        grad.addColorStop(0.88, `rgb(${botV},${botV},${botV})`);
        grad.addColorStop(1, 'rgb(32,32,32)');
        ctx.fillStyle = grad;
        ctx.fillRect(sx + Math.max(1, Math.round(1.5 * scale)), sy, colW - Math.max(2, Math.round(3 * scale)), rowH);
      }
    }
  });
  const slateRough = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 3, 3, (ctx, s) => {
    const rand = seededRand(353);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(198,198,198)';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 240; i++) {
      const v = 160 + Math.floor(rand() * 76);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      fillWrappedRect(ctx, s, rand() * s, rand() * s, (8 + rand() * 22) * scale, (3 + rand() * 8) * scale);
    }
  });
  const slateRoof = new THREE.MeshStandardMaterial({
    map: slateMap,
    bumpMap: slateBump,
    bumpScale: 0.052,
    roughnessMap: slateRough,
    roughness: 0.78,
    metalness: 0.08,
  });

  // 6. Rough-Hewn Dark Banded Ironwood & Oak Timber (crisp grain, knots, warm dark umber #3b2d22)
  const timberMap = makeCanvasTexture(texSize, THREE.SRGBColorSpace, aniso, 1, 2, (ctx, s) => {
    const rand = seededRand(501);
    const scale = s / 512;
    ctx.fillStyle = '#403024';
    ctx.fillRect(0, 0, s, s);

    // Longitudinal oak/ironwood grain fibers with stronger highlight/furrow separation
    const step = Math.max(2, Math.round(3 * scale));
    for (let x = 0; x < s; x += step) {
      const v = rand() > 0.3 ? 42 + Math.floor(rand() * 34) : 22 + Math.floor(rand() * 18);
      ctx.fillStyle = `rgb(${v + 18}, ${v + 6}, ${v - 5})`;
      ctx.fillRect(x, 0, step, s);
    }

    // Dark plank/beam grooves with chamfer highlight
    for (let p = 1; p < 4; p++) {
      const px = (s / 4) * p;
      ctx.fillStyle = 'rgba(20, 14, 9, 0.78)';
      ctx.fillRect(px - scale, 0, Math.max(2, Math.round(2.4 * scale)), s);
      ctx.fillStyle = 'rgba(104, 78, 56, 0.35)';
      ctx.fillRect(px + scale * 1.4, 0, Math.max(1, scale), s);
    }

    // Organic wood knots
    for (let k = 0; k < 24; k++) {
      const kx = rand() * s;
      const ky = rand() * s;
      const kr = (4 + rand() * 7) * scale;
      ctx.fillStyle = 'rgba(84, 62, 44, 0.42)';
      fillWrappedArc(ctx, s, kx, ky, kr * 1.45);
      ctx.fillStyle = 'rgba(24, 16, 11, 0.78)';
      fillWrappedArc(ctx, s, kx, ky, kr);
    }
  });
  const timberBump = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 1, 2, (ctx, s) => {
    const rand = seededRand(502);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(128,128,128)';
    ctx.fillRect(0, 0, s, s);
    const step = Math.max(2, Math.round(3 * scale));
    for (let x = 0; x < s; x += step) {
      const v = 74 + Math.floor(rand() * 124);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, 0, step, s);
    }
    for (let k = 0; k < 24; k++) {
      ctx.fillStyle = 'rgb(52,52,52)';
      fillWrappedArc(ctx, s, rand() * s, rand() * s, (4 + rand() * 6) * scale);
    }
  });
  const timberRough = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 1, 2, (ctx, s) => {
    const rand = seededRand(503);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(218,218,218)';
    ctx.fillRect(0, 0, s, s);
    const step = Math.max(2, Math.round(4 * scale));
    for (let x = 0; x < s; x += step) {
      const v = 178 + Math.floor(rand() * 66);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, 0, step, s);
    }
  });
  const charredTimber = new THREE.MeshStandardMaterial({
    map: timberMap,
    bumpMap: timberBump,
    bumpScale: 0.048,
    roughnessMap: timberRough,
    roughness: 0.86,
    metalness: 0.05,
  });

  // 7. Wrought & Pitted Orc-Forged Iron (metalness: 0.72, roughness: 0.48, brushed highlights & rust)
  const ironMap = makeCanvasTexture(texSize, THREE.SRGBColorSpace, aniso, 2, 2, (ctx, s) => {
    const rand = seededRand(401);
    const scale = s / 512;
    ctx.fillStyle = '#3a3f45';
    ctx.fillRect(0, 0, s, s);

    // Hammered anvil dimples & slag pitting
    for (let i = 0; i < 280; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const r = (2 + rand() * 7) * scale;
      const roll = rand();
      if (roll > 0.84) {
        ctx.fillStyle = 'rgba(122, 66, 38, 0.4)'; // oxidized rust pocket
      } else if (roll > 0.5) {
        const v = 74 + Math.floor(rand() * 34);
        ctx.fillStyle = `rgb(${v}, ${v + 2}, ${v + 5})`; // brushed iron facet
      } else {
        const v = 30 + Math.floor(rand() * 18);
        ctx.fillStyle = `rgb(${v}, ${v + 1}, ${v + 3})`; // blackened pit
      }
      fillWrappedArc(ctx, s, x, y, r);
    }

    // Fine forged edge scratches
    for (let i = 0; i < 85; i++) {
      ctx.fillStyle = 'rgba(150, 158, 168, 0.38)';
      fillWrappedRect(ctx, s, rand() * s, rand() * s, (12 + rand() * 28) * scale, Math.max(1, scale));
    }
  });
  const ironBump = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 2, 2, (ctx, s) => {
    const rand = seededRand(402);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(142,142,142)';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 260; i++) {
      const v = rand() > 0.45 ? 172 + Math.floor(rand() * 48) : 48 + Math.floor(rand() * 46);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      fillWrappedArc(ctx, s, rand() * s, rand() * s, (2 + rand() * 6.5) * scale);
    }
  });
  const ironRough = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 2, 2, (ctx, s) => {
    const rand = seededRand(403);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(146,146,146)';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 260; i++) {
      // Rust/pitting is rougher (205-242), hammered ridges are smoother (108-152)
      const v = rand() > 0.72 ? 205 + Math.floor(rand() * 38) : 108 + Math.floor(rand() * 44);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      fillWrappedArc(ctx, s, rand() * s, rand() * s, (2.5 + rand() * 7) * scale);
    }
  });
  const orcIron = new THREE.MeshStandardMaterial({
    map: ironMap,
    bumpMap: ironBump,
    bumpScale: 0.042,
    roughnessMap: ironRough,
    roughness: 0.48,
    metalness: 0.72,
  });

  // 7b. Burnished Brass Trim & Tower Fittings (#b8964e, metalness: 0.78, roughness: 0.36)
  const brassMap = makeCanvasTexture(texSize, THREE.SRGBColorSpace, aniso, 2, 2, (ctx, s) => {
    const rand = seededRand(451);
    const scale = s / 512;
    ctx.fillStyle = '#b8964e';
    ctx.fillRect(0, 0, s, s);

    // Subtle directional brushed grain
    const step = Math.max(2, Math.round(3 * scale));
    for (let y = 0; y < s; y += step) {
      const delta = Math.floor(rand() * 24) - 12;
      ctx.fillStyle = `rgb(${184 + delta}, ${150 + delta}, ${78 + Math.floor(delta * 0.6)})`;
      ctx.fillRect(0, y, s, step);
    }

    // Hammered artisan facets & warm aged patina crevices
    for (let i = 0; i < 360; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const r = (3 + rand() * 9) * scale;
      const roll = rand();
      if (roll > 0.78) {
        ctx.fillStyle = 'rgba(222, 190, 114, 0.36)'; // burnished crest
      } else if (roll < 0.22) {
        ctx.fillStyle = 'rgba(84, 66, 32, 0.32)'; // aged bronze tarnish
      } else {
        ctx.fillStyle = 'rgba(164, 130, 62, 0.26)';
      }
      fillWrappedArc(ctx, s, x, y, r);
    }

    // Crisp polished edge-wear streaks
    ctx.lineCap = 'round';
    for (let i = 0; i < 75; i++) {
      const x1 = rand() * s;
      const y1 = rand() * s;
      const angle = (rand() - 0.5) * 0.45;
      const len = (14 + rand() * 34) * scale;
      ctx.lineWidth = Math.max(1, 1.3 * scale);
      ctx.strokeStyle = 'rgba(238, 212, 146, 0.42)';
      strokeWrappedLine(ctx, s, x1, y1, x1 + Math.cos(angle) * len, y1 + Math.sin(angle) * len);
    }
  });
  const brassBump = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 2, 2, (ctx, s) => {
    const rand = seededRand(452);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(134,134,134)';
    ctx.fillRect(0, 0, s, s);
    const step = Math.max(2, Math.round(3 * scale));
    for (let y = 0; y < s; y += step) {
      const v = 114 + Math.floor(rand() * 44);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, s, step);
    }
    for (let i = 0; i < 180; i++) {
      const v = rand() > 0.45 ? 160 + Math.floor(rand() * 36) : 84 + Math.floor(rand() * 32);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      fillWrappedArc(ctx, s, rand() * s, rand() * s, (2.5 + rand() * 7) * scale);
    }
  });
  const brassRough = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 2, 2, (ctx, s) => {
    const rand = seededRand(453);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(168,168,168)';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 220; i++) {
      const v = rand() > 0.76 ? 210 + Math.floor(rand() * 34) : 122 + Math.floor(rand() * 48);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      fillWrappedArc(ctx, s, rand() * s, rand() * s, (3 + rand() * 8) * scale);
    }
  });
  const burnishedBrass = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: brassMap,
    bumpMap: brassBump,
    bumpScale: 0.028,
    roughnessMap: brassRough,
    roughness: 0.36,
    metalness: 0.78,
  });

  // 8. Invader Hide: Mottled ash-olive / sickly slate Goblin & scarred umber/charcoal Orc skin
  //    Uses white material color + vertexColors: false so InstancedMesh instanceColor multiplies cleanly.
  const hideMap = makeCanvasTexture(texSize, THREE.SRGBColorSpace, aniso, 1, 1, (ctx, s) => {
    const rand = seededRand(601);
    const scale = s / 512;
    ctx.fillStyle = '#9aa092';
    ctx.fillRect(0, 0, s, s);

    // Mottled ash-olive, sickly slate & scarred umber/charcoal skin patches
    for (let i = 0; i < 240; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const r = (10 + rand() * 32) * scale;
      const roll = rand();
      if (roll < 0.34) {
        ctx.fillStyle = 'rgba(124, 134, 102, 0.36)'; // ash-olive mottle
      } else if (roll < 0.64) {
        ctx.fillStyle = 'rgba(114, 124, 132, 0.34)'; // sickly slate
      } else if (roll < 0.88) {
        ctx.fillStyle = 'rgba(98, 86, 76, 0.32)'; // scarred umber/charcoal
      } else {
        ctx.fillStyle = 'rgba(176, 178, 164, 0.24)'; // pale callous highlight
      }
      fillWrappedArc(ctx, s, x, y, r);
    }

    // Fine dermal pores & warty stippling
    for (let i = 0; i < 880; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const r = (1.0 + rand() * 2.4) * scale;
      ctx.fillStyle =
        rand() > 0.35 ? 'rgba(54, 52, 46, 0.32)' : 'rgba(174, 174, 158, 0.24)';
      fillWrappedArc(ctx, s, x, y, r);
    }

    // Healed battle scars with dark cleft & pale scar welt
    ctx.lineCap = 'round';
    for (let i = 0; i < 28; i++) {
      const x1 = rand() * s;
      const y1 = rand() * s;
      const angle = (rand() - 0.5) * Math.PI * 1.4;
      const len = (18 + rand() * 44) * scale;
      const x2 = x1 + Math.cos(angle) * len;
      const y2 = y1 + Math.sin(angle) * len;

      ctx.lineWidth = Math.max(1.5, 3.2 * scale);
      ctx.strokeStyle = 'rgba(172, 166, 152, 0.34)';
      strokeWrappedLine(ctx, s, x1 + scale, y1 + scale, x2 + scale, y2 + scale);

      ctx.lineWidth = Math.max(1, 1.8 * scale);
      ctx.strokeStyle = 'rgba(56, 44, 38, 0.54)';
      strokeWrappedLine(ctx, s, x1, y1, x2, y2);
    }
  });
  const hideBump = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 1, 1, (ctx, s) => {
    const rand = seededRand(602);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(128,128,128)';
    ctx.fillRect(0, 0, s, s);

    for (let i = 0; i < 180; i++) {
      const v = 114 + Math.floor(rand() * 30);
      ctx.fillStyle = `rgba(${v},${v},${v},0.45)`;
      fillWrappedArc(ctx, s, rand() * s, rand() * s, (8 + rand() * 24) * scale);
    }
    for (let i = 0; i < 750; i++) {
      const v = rand() > 0.32 ? 78 + Math.floor(rand() * 24) : 156 + Math.floor(rand() * 30);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      fillWrappedArc(ctx, s, rand() * s, rand() * s, (1.0 + rand() * 2.4) * scale);
    }
    ctx.lineCap = 'round';
    for (let i = 0; i < 28; i++) {
      const x1 = rand() * s;
      const y1 = rand() * s;
      const angle = (rand() - 0.5) * Math.PI * 1.4;
      const len = (18 + rand() * 44) * scale;
      const x2 = x1 + Math.cos(angle) * len;
      const y2 = y1 + Math.sin(angle) * len;

      ctx.lineWidth = Math.max(1.5, 3.2 * scale);
      ctx.strokeStyle = 'rgb(174,174,174)';
      strokeWrappedLine(ctx, s, x1 + scale, y1 + scale, x2 + scale, y2 + scale);

      ctx.lineWidth = Math.max(1, 1.8 * scale);
      ctx.strokeStyle = 'rgb(56,56,56)';
      strokeWrappedLine(ctx, s, x1, y1, x2, y2);
    }
  });
  const hideRough = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 1, 1, (ctx, s) => {
    const rand = seededRand(603);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(218,218,218)';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 260; i++) {
      const v = rand() > 0.35 ? 200 + Math.floor(rand() * 42) : 176 + Math.floor(rand() * 26);
      ctx.fillStyle = `rgba(${v},${v},${v},0.52)`;
      fillWrappedArc(ctx, s, rand() * s, rand() * s, (5 + rand() * 16) * scale);
    }
  });
  const invaderHide = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: hideMap,
    bumpMap: hideBump,
    bumpScale: 0.028,
    roughnessMap: hideRough,
    roughness: 0.85,
    metalness: 0.05,
    vertexColors: false,
  });

  // 9. Invader Armor: Burnished gunmetal/steel (#6e7682-#8b939f) with crisp edge-wear highlights
  const invaderArmorMap = makeCanvasTexture(texSize, THREE.SRGBColorSpace, aniso, 1, 1, (ctx, s) => {
    const rand = seededRand(701);
    const scale = s / 512;
    ctx.fillStyle = '#7a828e';
    ctx.fillRect(0, 0, s, s);

    // Hammered gunmetal facets, steel sheen & subtle weathered tarnish pockets
    for (let i = 0; i < 320; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const r = (2 + rand() * 8) * scale;
      const roll = rand();
      if (roll > 0.84) {
        ctx.fillStyle = 'rgba(138, 86, 54, 0.30)'; // subtle bronze-rust tarnish
      } else if (roll > 0.44) {
        const v = 122 + Math.floor(rand() * 34);
        ctx.fillStyle = `rgb(${v}, ${v + 6}, ${v + 14})`; // burnished steel facet (#7a8088 - #9ca4ae)
      } else {
        const v = 88 + Math.floor(rand() * 24);
        ctx.fillStyle = `rgb(${v}, ${v + 5}, ${v + 12})`; // hammered gunmetal recess
      }
      fillWrappedArc(ctx, s, x, y, r);
    }

    // Subtle forged plate bevel bands & patina washes
    for (let i = 0; i < 36; i++) {
      ctx.fillStyle = 'rgba(104, 112, 122, 0.24)';
      fillWrappedRect(ctx, s, rand() * s, rand() * s, (6 + rand() * 18) * scale, (14 + rand() * 34) * scale);
    }

    // Crisp edge-wear highlights & weapon-blade grind marks
    ctx.lineCap = 'round';
    for (let i = 0; i < 120; i++) {
      const x1 = rand() * s;
      const y1 = rand() * s;
      const angle = (rand() - 0.5) * Math.PI * 0.9;
      const len = (14 + rand() * 42) * scale;
      const x2 = x1 + Math.cos(angle) * len;
      const y2 = y1 + Math.sin(angle) * len;

      ctx.lineWidth = Math.max(1, 1.4 * scale);
      ctx.strokeStyle = 'rgba(66, 72, 80, 0.34)';
      strokeWrappedLine(ctx, s, x1, y1 + scale, x2, y2 + scale);

      ctx.lineWidth = Math.max(1, 1.3 * scale);
      ctx.strokeStyle = 'rgba(208, 216, 228, 0.52)';
      strokeWrappedLine(ctx, s, x1, y1, x2, y2);
    }
  });
  const invaderArmorBump = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 1, 1, (ctx, s) => {
    const rand = seededRand(702);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(138,138,138)';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 300; i++) {
      const v = rand() > 0.45 ? 168 + Math.floor(rand() * 44) : 64 + Math.floor(rand() * 46);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      fillWrappedArc(ctx, s, rand() * s, rand() * s, (2 + rand() * 7) * scale);
    }
    ctx.lineCap = 'round';
    for (let i = 0; i < 120; i++) {
      const x1 = rand() * s;
      const y1 = rand() * s;
      const angle = (rand() - 0.5) * Math.PI * 0.9;
      const len = (14 + rand() * 42) * scale;
      const x2 = x1 + Math.cos(angle) * len;
      const y2 = y1 + Math.sin(angle) * len;

      ctx.lineWidth = Math.max(1, 1.6 * scale);
      ctx.strokeStyle = 'rgb(196,196,196)';
      strokeWrappedLine(ctx, s, x1, y1 + scale, x2, y2 + scale);

      ctx.lineWidth = Math.max(1, 1.2 * scale);
      ctx.strokeStyle = 'rgb(64,64,64)';
      strokeWrappedLine(ctx, s, x1, y1, x2, y2);
    }
  });
  const invaderArmorRough = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 1, 1, (ctx, s) => {
    const rand = seededRand(703);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(186,186,186)';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 280; i++) {
      // Tarnish pockets are rougher (226-250), burnished steel facets smoother (148-188)
      const v = rand() > 0.78 ? 226 + Math.floor(rand() * 24) : 148 + Math.floor(rand() * 40);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      fillWrappedArc(ctx, s, rand() * s, rand() * s, (2.5 + rand() * 7.5) * scale);
    }
    ctx.lineCap = 'round';
    for (let i = 0; i < 120; i++) {
      const x1 = rand() * s;
      const y1 = rand() * s;
      const angle = (rand() - 0.5) * Math.PI * 0.9;
      const len = (14 + rand() * 42) * scale;
      ctx.lineWidth = Math.max(1, 1.5 * scale);
      const v = 96 + Math.floor(rand() * 34);
      ctx.strokeStyle = `rgb(${v},${v},${v})`; // bright edge-wear specular glint
      strokeWrappedLine(ctx, s, x1, y1, x1 + Math.cos(angle) * len, y1 + Math.sin(angle) * len);
    }
  });
  const invaderArmor = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: invaderArmorMap,
    bumpMap: invaderArmorBump,
    bumpScale: 0.04,
    roughnessMap: invaderArmorRough,
    roughness: 0.42,
    metalness: 0.72,
    vertexColors: false,
  });

  // 10. Invader Leather: Cracked dark boiled leather, tattered war-cloth & bone/tusk accents
  const invaderLeatherMap = makeCanvasTexture(texSize, THREE.SRGBColorSpace, aniso, 1, 1, (ctx, s) => {
    const rand = seededRand(801);
    const scale = s / 512;
    ctx.fillStyle = '#473326';
    ctx.fillRect(0, 0, s, s);

    // Boiled hide, tattered war-cloth & worn tan blotches
    for (let i = 0; i < 220; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const r = (8 + rand() * 24) * scale;
      const roll = rand();
      if (roll < 0.4) {
        ctx.fillStyle = 'rgba(46, 32, 23, 0.48)'; // dark boiled leather
      } else if (roll < 0.74) {
        ctx.fillStyle = 'rgba(72, 62, 52, 0.42)'; // soot-stained tattered war-cloth
      } else {
        ctx.fillStyle = 'rgba(98, 72, 50, 0.36)'; // worn crease rub
      }
      fillWrappedArc(ctx, s, x, y, r);
    }

    // Woven war-cloth cross-hatch thread wisps
    for (let i = 0; i < 160; i++) {
      const horiz = rand() > 0.5;
      const w = horiz ? (10 + rand() * 22) * scale : Math.max(1, 1.4 * scale);
      const h = horiz ? Math.max(1, 1.4 * scale) : (10 + rand() * 22) * scale;
      ctx.fillStyle = rand() > 0.45 ? 'rgba(88, 76, 62, 0.28)' : 'rgba(32, 24, 18, 0.3)';
      fillWrappedRect(ctx, s, rand() * s, rand() * s, w, h);
    }

    // Cracked leather grain & crazing fissures
    ctx.lineCap = 'round';
    for (let i = 0; i < 140; i++) {
      const x1 = rand() * s;
      const y1 = rand() * s;
      const angle = rand() * Math.PI * 2;
      const len = (10 + rand() * 30) * scale;
      const x2 = x1 + Math.cos(angle) * len;
      const y2 = y1 + Math.sin(angle) * len;

      ctx.lineWidth = Math.max(1, 1.8 * scale);
      ctx.strokeStyle = 'rgba(110, 82, 58, 0.34)';
      strokeWrappedLine(ctx, s, x1 + scale, y1 + scale, x2 + scale, y2 + scale);

      ctx.lineWidth = Math.max(1, 1.4 * scale);
      ctx.strokeStyle = 'rgba(22, 15, 10, 0.7)';
      strokeWrappedLine(ctx, s, x1, y1, x2, y2);
    }

    // Sinew stitching & weathered bone/tusk accent flecks
    for (let i = 0; i < 65; i++) {
      const x1 = rand() * s;
      const y1 = rand() * s;
      const angle = rand() * Math.PI;
      const len = (5 + rand() * 11) * scale;
      ctx.lineWidth = Math.max(1.2, 1.8 * scale);
      ctx.strokeStyle =
        rand() > 0.4 ? 'rgba(186, 170, 138, 0.44)' : 'rgba(154, 138, 110, 0.36)';
      strokeWrappedLine(ctx, s, x1, y1, x1 + Math.cos(angle) * len, y1 + Math.sin(angle) * len);
    }
  });
  const invaderLeatherBump = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 1, 1, (ctx, s) => {
    const rand = seededRand(802);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(134,134,134)';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 450; i++) {
      const v = 110 + Math.floor(rand() * 52);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      fillWrappedArc(ctx, s, rand() * s, rand() * s, (1.5 + rand() * 4.5) * scale);
    }
    ctx.lineCap = 'round';
    for (let i = 0; i < 140; i++) {
      const x1 = rand() * s;
      const y1 = rand() * s;
      const angle = rand() * Math.PI * 2;
      const len = (10 + rand() * 30) * scale;
      ctx.lineWidth = Math.max(1, 1.5 * scale);
      ctx.strokeStyle = 'rgb(44,44,44)';
      strokeWrappedLine(ctx, s, x1, y1, x1 + Math.cos(angle) * len, y1 + Math.sin(angle) * len);
    }
    for (let i = 0; i < 65; i++) {
      const x1 = rand() * s;
      const y1 = rand() * s;
      const angle = rand() * Math.PI;
      const len = (5 + rand() * 11) * scale;
      ctx.lineWidth = Math.max(1.2, 1.8 * scale);
      ctx.strokeStyle = 'rgb(188,188,188)';
      strokeWrappedLine(ctx, s, x1, y1, x1 + Math.cos(angle) * len, y1 + Math.sin(angle) * len);
    }
  });
  const invaderLeatherRough = makeCanvasTexture(texSize, THREE.NoColorSpace, aniso, 1, 1, (ctx, s) => {
    const rand = seededRand(803);
    const scale = s / 512;
    ctx.fillStyle = 'rgb(224,224,224)';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 240; i++) {
      const v = rand() > 0.4 ? 228 + Math.floor(rand() * 20) : 178 + Math.floor(rand() * 28);
      ctx.fillStyle = `rgba(${v},${v},${v},0.55)`;
      fillWrappedArc(ctx, s, rand() * s, rand() * s, (5 + rand() * 16) * scale);
    }
  });
  const invaderLeather = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: invaderLeatherMap,
    bumpMap: invaderLeatherBump,
    bumpScale: 0.042,
    roughnessMap: invaderLeatherRough,
    roughness: 0.88,
    metalness: 0.06,
    vertexColors: false,
  });

  const towerMaps = [
    ashlar.map,
    granite.map,
    charredTimber.map,
    orcIron.map,
    burnishedBrass.map,
    null,
  ];
  const towerRoughnessMaps = [
    ashlar.roughnessMap,
    granite.roughnessMap,
    charredTimber.roughnessMap,
    orcIron.roughnessMap,
    burnishedBrass.roughnessMap,
    null,
  ];
  const towerBumpMaps = [
    ashlar.bumpMap,
    granite.bumpMap,
    charredTimber.bumpMap,
    orcIron.bumpMap,
    burnishedBrass.bumpMap,
    null,
  ];
  const towerAtlas = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: makeTowerAtlasTexture(aniso, THREE.SRGBColorSpace, towerMaps, '#ffffff'),
    roughnessMap: makeTowerAtlasTexture(aniso, THREE.NoColorSpace, towerRoughnessMaps, '#dedede'),
    bumpMap: makeTowerAtlasTexture(aniso, THREE.NoColorSpace, towerBumpMaps, '#808080'),
    bumpScale: 0.055,
    metalnessMap: makeTowerAtlasTexture(
      aniso,
      THREE.NoColorSpace,
      [null, null, null, null, null, null],
      '#000000',
      [10, 10, 6, 210, 220, 0],
    ),
    roughness: 0.82,
    metalness: 0.82,
    vertexColors: true,
  });

  cachedSet = {
    granite,
    valleyGrass,
    warRoad,
    ashlar,
    slateRoof,
    charredTimber,
    orcIron,
    burnishedBrass,
    invaderHide,
    invaderArmor,
    invaderLeather,
    towerAtlas,
  };
  return cachedSet;
}

export function disposePbrCache(): void {
  if (cachedSet) {
    cachedSet.granite.dispose();
    cachedSet.valleyGrass.dispose();
    cachedSet.warRoad.dispose();
    cachedSet.ashlar.dispose();
    cachedSet.slateRoof.dispose();
    cachedSet.charredTimber.dispose();
    cachedSet.orcIron.dispose();
    cachedSet.burnishedBrass.dispose();
    cachedSet.invaderHide.dispose();
    cachedSet.invaderArmor.dispose();
    cachedSet.invaderLeather.dispose();
    cachedSet.towerAtlas.dispose();
    cachedSet = null;
  }
  while (cachedTextures.length > 0) {
    cachedTextures.pop()?.dispose();
  }
  cachedKey = '';
}
