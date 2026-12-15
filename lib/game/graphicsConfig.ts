export type QualityPreset = 'High' | 'Ultra' | 'Laptop-Safe';

// ==================== EXPOSED VISUAL TUNING CONSTANTS ====================
export const SHADOW_MAP_SIZE = 2048;
export const PBR_TEX_SIZE = 1024;
export const MAX_DPR = 1.5;
export const TONE_MAPPING_EXPOSURE = 1.08;
export const FOG_DENSITY = 0.0115;
export const KEY_LIGHT_INTENSITY = 2.1;
export const HEMI_INTENSITY = 0.68;
export const ENV_INTENSITY = 0.75;
export const MAX_ACTIVE_RAGDOLLS = 8;

export interface QualityPresetConfig {
  id: QualityPreset;
  maxDpr: number;
  shadowMapSize: number;
  pbrTexSize: number;
  maxAnisotropy: number;
  moteCount: number;
  enableShadows: boolean;
  maxActiveRagdolls: number;
}

export const QUALITY_PRESETS: Record<QualityPreset, QualityPresetConfig> = {
  High: {
    id: 'High',
    maxDpr: MAX_DPR,
    shadowMapSize: SHADOW_MAP_SIZE,
    pbrTexSize: PBR_TEX_SIZE,
    maxAnisotropy: 8,
    moteCount: 48,
    enableShadows: true,
    maxActiveRagdolls: MAX_ACTIVE_RAGDOLLS,
  },
  Ultra: {
    id: 'Ultra',
    maxDpr: 2.0,
    shadowMapSize: SHADOW_MAP_SIZE,
    pbrTexSize: PBR_TEX_SIZE,
    maxAnisotropy: 8,
    moteCount: 80,
    enableShadows: true,
    maxActiveRagdolls: 12,
  },
  'Laptop-Safe': {
    id: 'Laptop-Safe',
    maxDpr: 1.0,
    shadowMapSize: 1024,
    pbrTexSize: 512,
    maxAnisotropy: 2,
    moteCount: 18,
    enableShadows: true,
    maxActiveRagdolls: 4,
  },
};
