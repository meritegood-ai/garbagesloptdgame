import * as THREE from 'three';
import { getTolkienPbrMaterials } from './pbrMaterialFactory';
import { PBR_TEX_SIZE } from './graphicsConfig';

export type TolkienSkinId =
  | 'ironhorn-watch'
  | 'lothlorien-vale'
  | 'khazad-hold'
  | 'ashlands-front';

export interface TolkienSkinConfig {
  id: TolkienSkinId;
  label: string;
  graniteTint: number;
  grassTint: number;
  roadTint: number;
  ashlarTint: number;
  slateTint: number;
  ironTint: number;
  timberTint: number;
  brassTint: number;
  bannerColor: number;
  fogHex: number;
  keyColor: number;
  hemiSky: number;
  hemiGround: number;
  environmentIntensity: number;
}

export const TOLKIEN_SKINS: Record<TolkienSkinId, TolkienSkinConfig> = {
  'ironhorn-watch': {
    id: 'ironhorn-watch',
    label: 'Ironhorn Watch',
    graniteTint: 0xffffff,
    grassTint: 0xffffff,
    roadTint: 0xffffff,
    ashlarTint: 0xffffff,
    slateTint: 0xffffff,
    ironTint: 0xffffff,
    timberTint: 0xffffff,
    brassTint: 0xffffff,
    bannerColor: 0x1e3a5f,
    fogHex: 0x111622,
    keyColor: 0xfff0d4,
    hemiSky: 0x9cb4c9,
    hemiGround: 0x3b352c,
    environmentIntensity: 0.68,
  },
  'lothlorien-vale': {
    id: 'lothlorien-vale',
    label: 'Lothlórien Vale',
    graniteTint: 0xd9e0d2,
    grassTint: 0xcfe3b8,
    roadTint: 0xe6dec8,
    ashlarTint: 0xf4f1e6,
    slateTint: 0xbec7bf,
    ironTint: 0xcbd5e1,
    timberTint: 0xd6b88a,
    brassTint: 0xf7e7b4,
    bannerColor: 0x8a6d2f,
    fogHex: 0x1c241d,
    keyColor: 0xffe8b8,
    hemiSky: 0xb8d4c2,
    hemiGround: 0x47422c,
    environmentIntensity: 0.72,
  },
  'khazad-hold': {
    id: 'khazad-hold',
    label: 'Khazad Hold',
    graniteTint: 0x9aa0a8,
    grassTint: 0xa3ad92,
    roadTint: 0x9e958c,
    ashlarTint: 0x8c929c,
    slateTint: 0x9aa0a6,
    ironTint: 0xd99b52,
    timberTint: 0x9c7b5a,
    brassTint: 0xebb972,
    bannerColor: 0x7c2d12,
    fogHex: 0x141218,
    keyColor: 0xffd2a1,
    hemiSky: 0x8a95a8,
    hemiGround: 0x3d2e24,
    environmentIntensity: 0.58,
  },
  'ashlands-front': {
    id: 'ashlands-front',
    label: 'Ashlands Front',
    graniteTint: 0x75706c,
    grassTint: 0x8c826b,
    roadTint: 0x786f68,
    ashlarTint: 0x6b6866,
    slateTint: 0x7a7673,
    ironTint: 0x8f8b88,
    timberTint: 0x6e6259,
    brassTint: 0xc2ab8d,
    bannerColor: 0x451a1a,
    fogHex: 0x1c1714,
    keyColor: 0xe8bfa0,
    hemiSky: 0x968578,
    hemiGround: 0x2b231e,
    environmentIntensity: 0.55,
  },
};

export function applyTolkienSkin(
  skinId: TolkienSkinId,
  scene: THREE.Scene,
  keyLight?: THREE.DirectionalLight,
  hemiLight?: THREE.HemisphereLight,
  maxAnisotropy = 8,
): void {
  const skin = TOLKIEN_SKINS[skinId] ?? TOLKIEN_SKINS['ironhorn-watch'];
  const pbr = getTolkienPbrMaterials(PBR_TEX_SIZE, maxAnisotropy);
  pbr.granite.color.setHex(skin.graniteTint);
  pbr.valleyGrass.color.setHex(skin.grassTint);
  pbr.warRoad.color.setHex(skin.roadTint);
  pbr.ashlar.color.setHex(skin.ashlarTint);
  pbr.slateRoof.color.setHex(skin.slateTint);
  pbr.orcIron.color.setHex(skin.ironTint);
  pbr.charredTimber.color.setHex(skin.timberTint);
  pbr.burnishedBrass.color.setHex(skin.brassTint);
  pbr.invaderHide.color.setHex(0xffffff);
  pbr.invaderArmor.color.setHex(0xffffff);
  pbr.invaderLeather.color.setHex(0xffffff);

  scene.background = new THREE.Color(skin.fogHex);
  if (scene.fog instanceof THREE.FogExp2) {
    scene.fog.color.setHex(skin.fogHex);
  }
  scene.environmentIntensity = skin.environmentIntensity;
  if (keyLight) keyLight.color.setHex(skin.keyColor);
  if (hemiLight) {
    hemiLight.color.setHex(skin.hemiSky);
    hemiLight.groundColor.setHex(skin.hemiGround);
  }
}
