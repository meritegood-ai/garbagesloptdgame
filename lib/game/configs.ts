import {
  BuildPadConfig,
  ComboType,
  EnemyArchetype,
  EnemyConfig,
  LaneId,
  LevelConfig,
  LevelId,
  PadCategory,
  RunestoneConfig,
  RunestoneId,
  TargetingPriority,
  TowerArchetype,
  TowerConfig,
  Vec3Data,
  WaveConfig,
} from './types';

export const STARTING_GOLD = 180;
export const STARTING_LIVES = 20;
export const TOTAL_CAMPAIGN_WAVES = 12;
export const PRE_WAVE_DURATION = 16; // seconds between waves
export const ADJACENCY_LINK_RADIUS = 6.2;

export const LANE_WAYPOINTS: Partial<Record<LaneId, Vec3Data[]>> = {
  [LaneId.PrimaryGround]: [
    { x: -18.5, y: 0.15, z: -3.0 },
    { x: -10.5, y: 0.15, z: -3.0 },
    { x: -6.2, y: 0.15, z: 5.8 },
    { x: -0.8, y: 0.15, z: 7.8 },
    { x: 2.4, y: 0.15, z: 2.0 },
    { x: -1.0, y: 0.15, z: -4.2 },
    { x: 5.0, y: 0.15, z: -4.2 },
    { x: 9.8, y: 0.15, z: 2.8 },
    { x: 16.8, y: 0.15, z: 1.0 },
  ],
  [LaneId.NorthFlank]: [
    { x: 4.2, y: 0.15, z: -13.5 },
    { x: 4.6, y: 0.15, z: -8.6 },
    { x: 5.0, y: 0.15, z: -4.2 },
    { x: 9.8, y: 0.15, z: 2.8 },
    { x: 16.8, y: 0.15, z: 1.0 },
  ],
  [LaneId.AerialCorridor]: [
    { x: -15.5, y: 4.3, z: -11.0 },
    { x: -4.0, y: 4.3, z: -5.4 },
    { x: 6.2, y: 4.3, z: -1.8 },
    { x: 16.8, y: 3.6, z: 1.0 },
  ],
};

const RAW_PADS: Array<Omit<BuildPadConfig, 'adjacentPadIds'>> = [
  // 2 Prime Junction / Hairpin Pads
  {
    id: 'P1',
    label: 'Hairpin Core',
    category: PadCategory.PrimeJunction,
    position: { x: 0.2, y: 0, z: 3.3 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'P2',
    label: 'Stone Junction',
    category: PadCategory.PrimeJunction,
    position: { x: 4.6, y: 0, z: -0.6 },
    rangeBonusMultiplier: 1.0,
  },
  // 4 Chokepoint / Corner Pads
  {
    id: 'P3',
    label: 'West Bend Choke',
    category: PadCategory.Chokepoint,
    position: { x: -4.6, y: 0, z: 1.8 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'P4',
    label: 'South Hairpin Rim',
    category: PadCategory.Chokepoint,
    position: { x: -3.2, y: 0, z: 8.6 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'P5',
    label: 'North Merge Choke',
    category: PadCategory.Chokepoint,
    position: { x: 2.0, y: 0, z: -6.8 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'P6',
    label: 'East Curve Corner',
    category: PadCategory.Chokepoint,
    position: { x: 8.4, y: 0, z: -1.4 },
    rangeBonusMultiplier: 1.0,
  },
  // 2 Elevated Overlook Pads (+15% range, cover ground bends + aerial corridor)
  {
    id: 'P7',
    label: 'Northwest Overlook',
    category: PadCategory.ElevatedOverlook,
    position: { x: -5.2, y: 1.5, z: -5.6 },
    rangeBonusMultiplier: 1.15,
  },
  {
    id: 'P8',
    label: 'Northeast Overlook',
    category: PadCategory.ElevatedOverlook,
    position: { x: 8.2, y: 1.5, z: -6.2 },
    rangeBonusMultiplier: 1.15,
  },
  // 8 Standard & Backline Cleanup Pads
  {
    id: 'P9',
    label: 'Ravine Guard South',
    category: PadCategory.Standard,
    position: { x: -13.2, y: 0, z: -0.2 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'P10',
    label: 'Ravine Guard North',
    category: PadCategory.Standard,
    position: { x: -11.4, y: 0, z: -6.2 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'P11',
    label: 'Southwest Shelf',
    category: PadCategory.Standard,
    position: { x: -9.4, y: 0, z: 4.8 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'P12',
    label: 'Crag Pass Watch',
    category: PadCategory.Standard,
    position: { x: 1.4, y: 0, z: -10.8 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'P13',
    label: 'South Crossing',
    category: PadCategory.Standard,
    position: { x: 5.5, y: 0, z: 4.8 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'P14',
    label: 'Citadel North Flank',
    category: PadCategory.Standard,
    position: { x: 12.2, y: 0, z: -1.6 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'P15',
    label: 'Citadel South Flank',
    category: PadCategory.Standard,
    position: { x: 11.8, y: 0, z: 5.4 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'P16',
    label: 'Bastion Last Stand',
    category: PadCategory.Standard,
    position: { x: 14.6, y: 0, z: 3.4 },
    rangeBonusMultiplier: 1.0,
  },
];

// Compute pad adjacency automatically based on planar XZ proximity
export const BUILD_PADS: BuildPadConfig[] = RAW_PADS.map((pad) => {
  const adjacentPadIds = RAW_PADS.filter((other) => {
    if (other.id === pad.id) return false;
    const dx = other.position.x - pad.position.x;
    const dz = other.position.z - pad.position.z;
    return Math.hypot(dx, dz) <= ADJACENCY_LINK_RADIUS;
  }).map((o) => o.id);
  return { ...pad, adjacentPadIds };
});

export const BUILD_PAD_MAP: Record<string, BuildPadConfig> = Object.fromEntries(
  BUILD_PADS.map((p) => [p.id, p]),
);

export const TOWER_CONFIGS: Record<TowerArchetype, TowerConfig> = {
  [TowerArchetype.ElvenWatchtower]: {
    archetype: TowerArchetype.ElvenWatchtower,
    displayName: 'Elven Watchtower',
    roleTag: 'Rapid Single-Target · Ground & Air',
    comboRole: 'PRIMER',
    canHitAir: true,
    canHitGround: true,
    defaultPriority: TargetingPriority.First,
    colorHex: '#34d399',
    accentHex: '#a7f3d0',
    tier1: {
      name: 'Elven Watchtower',
      cost: 60,
      damage: 12,
      attacksPerSecond: 2.0,
      range: 6.8,
      splashRadius: 0,
      chainCount: 0,
      auraRadius: 0,
      auraFireRateBonus: 0,
      auraComboBonus: 0,
      description: 'Fast arrow volleys with reliable anti-air coverage. Punished by flat armor.',
      effectTag: 'Rapid Volley',
    },
    tier2: {
      name: 'Silverleaf Spire',
      cost: 55,
      damage: 18,
      attacksPerSecond: 2.4,
      range: 7.4,
      splashRadius: 0,
      chainCount: 0,
      auraRadius: 0,
      auraFireRateBonus: 0,
      auraComboBonus: 0,
      description: 'Improved draw speed and fletching for higher sustained pressure.',
      effectTag: 'Quickened Bow',
    },
    tier3A: {
      name: 'Sunder Volley',
      cost: 95,
      damage: 22,
      attacksPerSecond: 2.8,
      range: 7.8,
      splashRadius: 0,
      chainCount: 0,
      auraRadius: 0,
      auraFireRateBonus: 0,
      auraComboBonus: 0,
      description: 'Applies Sundered (-3 flat armor per stack, max 5, 4s). Primes Armor Crush.',
      effectTag: 'Sunder Primer',
    },
    tier3B: {
      name: 'Trueflight Marksmen',
      cost: 95,
      damage: 28,
      attacksPerSecond: 2.5,
      range: 8.6,
      splashRadius: 0,
      chainCount: 0,
      auraRadius: 0,
      auraFireRateBonus: 0,
      auraComboBonus: 0,
      description: '+50% critical damage against enemies afflicted by any status effect.',
      effectTag: 'Status Executioner',
    },
  },
  [TowerArchetype.FrostRuneCairn]: {
    archetype: TowerArchetype.FrostRuneCairn,
    displayName: 'Frost-Rune Cairn',
    roleTag: 'Crowd Control Primer · Ground Only',
    comboRole: 'PRIMER',
    canHitAir: false,
    canHitGround: true,
    defaultPriority: TargetingPriority.Closest,
    colorHex: '#38bdf8',
    accentHex: '#bae6fd',
    tier1: {
      name: 'Frost-Rune Cairn',
      cost: 75,
      damage: 10,
      attacksPerSecond: 0.75,
      range: 4.5,
      splashRadius: 4.5,
      chainCount: 0,
      auraRadius: 0,
      auraFireRateBonus: 0,
      auraComboBonus: 0,
      description: 'Base-centered frost pulse chilling nearby ground foes (35% slow, 3s).',
      effectTag: 'Chilled Primer',
    },
    tier2: {
      name: 'Glacier Monolith',
      cost: 65,
      damage: 16,
      attacksPerSecond: 0.9,
      range: 5.0,
      splashRadius: 5.0,
      chainCount: 0,
      auraRadius: 0,
      auraFireRateBonus: 0,
      auraComboBonus: 0,
      description: 'Wider pulse radius and heavier frost bite (40% slow, 3.2s).',
      effectTag: 'Deep Chill',
    },
    tier3A: {
      name: 'Rime Ward',
      cost: 105,
      damage: 20,
      attacksPerSecond: 1.0,
      range: 5.3,
      splashRadius: 5.3,
      chainCount: 0,
      auraRadius: 0,
      auraFireRateBonus: 0,
      auraComboBonus: 0,
      description: 'Leaves a 4s frozen ground rune that continuously reapplies Chilled.',
      effectTag: 'Persistent Rune',
    },
    tier3B: {
      name: 'Brittle Frost',
      cost: 105,
      damage: 24,
      attacksPerSecond: 0.95,
      range: 5.3,
      splashRadius: 5.3,
      chainCount: 0,
      auraRadius: 0,
      auraFireRateBonus: 0,
      auraComboBonus: 0,
      description: 'Chilled enemies suffer +25% incoming damage from all sources.',
      effectTag: '+25% Vulnerability',
    },
  },
  [TowerArchetype.DwarvenTrebuchet]: {
    archetype: TowerArchetype.DwarvenTrebuchet,
    displayName: 'Dwarven Trebuchet',
    roleTag: 'Splash AoE Detonator · Ground Only',
    comboRole: 'DETONATOR',
    canHitAir: false,
    canHitGround: true,
    defaultPriority: TargetingPriority.First,
    colorHex: '#f59e0b',
    accentHex: '#fde68a',
    tier1: {
      name: 'Dwarven Trebuchet',
      cost: 90,
      damage: 36,
      attacksPerSecond: 0.55,
      range: 7.6,
      splashRadius: 2.6,
      chainCount: 0,
      auraRadius: 0,
      auraFireRateBonus: 0,
      auraComboBonus: 0,
      description: 'Arcing boulder with circular splash. Shatters Chilled foes & crushes swarms.',
      effectTag: 'Splash Detonator',
    },
    tier2: {
      name: 'Ironforge Bombard',
      cost: 80,
      damage: 58,
      attacksPerSecond: 0.62,
      range: 8.1,
      splashRadius: 2.9,
      chainCount: 0,
      auraRadius: 0,
      auraFireRateBonus: 0,
      auraComboBonus: 0,
      description: 'Reinforced counterweight launches heavier boulders across wider clusters.',
      effectTag: 'Heavy Splash',
    },
    tier3A: {
      name: 'Pitch Pot',
      cost: 120,
      damage: 66,
      attacksPerSecond: 0.65,
      range: 8.3,
      splashRadius: 3.1,
      chainCount: 0,
      auraRadius: 0,
      auraFireRateBonus: 0,
      auraComboBonus: 0,
      description: 'Ignites targets in blast radius with Burning DoT (18 DPS, 4s, ignores flat armor).',
      effectTag: 'Burning Primer',
    },
    tier3B: {
      name: 'Siege Quake',
      cost: 125,
      damage: 84,
      attacksPerSecond: 0.62,
      range: 8.3,
      splashRadius: 4.0,
      chainCount: 0,
      auraRadius: 0,
      auraFireRateBonus: 0,
      auraComboBonus: 0,
      description: '+35% splash radius and delivers a 0.6s seismic micro-stun on impact.',
      effectTag: 'Seismic Stun',
    },
  },
  [TowerArchetype.IronwoodBallista]: {
    archetype: TowerArchetype.IronwoodBallista,
    displayName: 'Ironwood Ballista',
    roleTag: 'Heavy Sniper Detonator · Ground & Air',
    comboRole: 'DETONATOR',
    canHitAir: true,
    canHitGround: true,
    defaultPriority: TargetingPriority.HighestArmor,
    colorHex: '#ef4444',
    accentHex: '#fecaca',
    tier1: {
      name: 'Ironwood Ballista',
      cost: 110,
      damage: 75,
      attacksPerSecond: 0.52,
      range: 9.2,
      splashRadius: 0,
      chainCount: 0,
      auraRadius: 0,
      auraFireRateBonus: 0,
      auraComboBonus: 0,
      description: 'Massive single-hit bolt piercing flat armor. Triggers Shatter & Armor Crush.',
      effectTag: 'Heavy Detonator',
    },
    tier2: {
      name: 'Wyrmbone Scorpion',
      cost: 95,
      damage: 125,
      attacksPerSecond: 0.58,
      range: 9.8,
      splashRadius: 0,
      chainCount: 0,
      auraRadius: 0,
      auraFireRateBonus: 0,
      auraComboBonus: 0,
      description: 'High-tension steel arms deliver devastating long-range armor penetration.',
      effectTag: 'Armor Breaker',
    },
    tier3A: {
      name: 'Skewering Bolt',
      cost: 135,
      damage: 145,
      attacksPerSecond: 0.6,
      range: 10.4,
      splashRadius: 0,
      chainCount: 4, // pierce count
      auraRadius: 0,
      auraFireRateBonus: 0,
      auraComboBonus: 0,
      description: 'Fires a straight-line heavy bolt piercing through up to 4 enemies.',
      effectTag: '4-Target Pierce',
    },
    tier3B: {
      name: 'Giantslayer',
      cost: 140,
      damage: 195,
      attacksPerSecond: 0.62,
      range: 10.8,
      splashRadius: 0,
      chainCount: 0,
      auraRadius: 0,
      auraFireRateBonus: 0,
      auraComboBonus: 0,
      description: '+40% damage vs Elites/Bosses & Skill Refresh on Upgrade (instant shot).',
      effectTag: 'Boss Execution',
    },
  },
  [TowerArchetype.WizardsBeacon]: {
    archetype: TowerArchetype.WizardsBeacon,
    displayName: "Wizard's Beacon",
    roleTag: 'Chain Lightning & Aura · Ground & Air',
    comboRole: 'DETONATOR',
    canHitAir: true,
    canHitGround: true,
    defaultPriority: TargetingPriority.SpecialWarded,
    colorHex: '#a78bfa',
    accentHex: '#ddd6fe',
    tier1: {
      name: "Wizard's Beacon",
      cost: 85,
      damage: 20,
      attacksPerSecond: 0.95,
      range: 6.5,
      splashRadius: 0,
      chainCount: 3,
      auraRadius: 6.2,
      auraFireRateBonus: 0.08,
      auraComboBonus: 0,
      description: 'Chains to 3 foes, deals 2x to Dark Wards, grants +8% fire rate aura to neighbors.',
      effectTag: 'Ward Breaker & Aura',
    },
    tier2: {
      name: 'Arcane Obelisk',
      cost: 75,
      damage: 32,
      attacksPerSecond: 1.05,
      range: 7.0,
      splashRadius: 0,
      chainCount: 3,
      auraRadius: 6.2,
      auraFireRateBonus: 0.12,
      auraComboBonus: 0.1,
      description: 'Stronger storm arcs and amplified Runic Aura (+12% APS, +10% combo damage).',
      effectTag: 'Runic Amplifier',
    },
    tier3A: {
      name: 'Tempest Spire',
      cost: 115,
      damage: 44,
      attacksPerSecond: 1.15,
      range: 7.5,
      splashRadius: 0,
      chainCount: 5,
      auraRadius: 6.2,
      auraFireRateBonus: 0.12,
      auraComboBonus: 0.1,
      description: '+2 chain bounces (5 total) and applies Jolted (+20% combo trigger damage, 3s).',
      effectTag: 'Jolt Primer',
    },
    tier3B: {
      name: 'Starlight Conclave',
      cost: 115,
      damage: 36,
      attacksPerSecond: 1.1,
      range: 7.5,
      splashRadius: 0,
      chainCount: 3,
      auraRadius: 6.5,
      auraFireRateBonus: 0.2,
      auraComboBonus: 0.25,
      description: 'Boosts fire rate (+20%) and combo detonation bonus (+25%) of nearby towers.',
      effectTag: 'Master Aura',
    },
  },
};

export const TOWER_ORDER: TowerArchetype[] = [
  TowerArchetype.ElvenWatchtower,
  TowerArchetype.FrostRuneCairn,
  TowerArchetype.DwarvenTrebuchet,
  TowerArchetype.IronwoodBallista,
  TowerArchetype.WizardsBeacon,
];

export const ENEMY_CONFIGS: Record<EnemyArchetype, EnemyConfig> = {
  [EnemyArchetype.GoblinSkirmisher]: {
    archetype: EnemyArchetype.GoblinSkirmisher,
    displayName: 'Goblin Skirmisher',
    archetypeTag: 'Swarm',
    maxHp: 58,
    flatArmor: 0,
    percentArmor: 0,
    maxWard: 0,
    wardRegenPerSec: 0,
    speed: 3.3,
    bountyGold: 5,
    livesDamage: 1,
    isAir: false,
    isElite: false,
    isBoss: false,
    healsNearby: false,
    splitsOnDeath: false,
    colorHex: '#65a30d',
    accentHex: '#bef264',
    scale: 0.72,
    traitSummary: 'Fast Swarm · Counter with Splash AoE',
  },
  [EnemyArchetype.IroncladOrc]: {
    archetype: EnemyArchetype.IroncladOrc,
    displayName: 'Ironclad Orc',
    archetypeTag: 'Armored',
    maxHp: 175,
    flatArmor: 9,
    percentArmor: 0.12,
    maxWard: 0,
    wardRegenPerSec: 0,
    speed: 1.75,
    bountyGold: 10,
    livesDamage: 2,
    isAir: false,
    isElite: false,
    isBoss: false,
    healsNearby: false,
    splitsOnDeath: false,
    colorHex: '#64748b',
    accentHex: '#cbd5e1',
    scale: 1.05,
    traitSummary: 'High Flat Armor · Counter with Ballista, Burn DoT, or Armor Crush',
  },
  [EnemyArchetype.WraithWardedCultist]: {
    archetype: EnemyArchetype.WraithWardedCultist,
    displayName: 'Wraith-Warded Cultist',
    archetypeTag: 'Warded',
    maxHp: 150,
    flatArmor: 2,
    percentArmor: 0,
    maxWard: 130,
    wardRegenPerSec: 8,
    speed: 2.15,
    bountyGold: 14,
    livesDamage: 2,
    isAir: false,
    isElite: true,
    isBoss: false,
    healsNearby: false,
    splitsOnDeath: false,
    colorHex: '#7c3aed',
    accentHex: '#c4b5fd',
    scale: 0.96,
    traitSummary: 'Regenerating Dark Ward · Counter with Beacon & Storm-Break',
  },
  [EnemyArchetype.FellWyvern]: {
    archetype: EnemyArchetype.FellWyvern,
    displayName: 'Fell Wyvern',
    archetypeTag: 'Air',
    maxHp: 165,
    flatArmor: 3,
    percentArmor: 0.05,
    maxWard: 0,
    wardRegenPerSec: 0,
    speed: 2.85,
    bountyGold: 12,
    livesDamage: 2,
    isAir: true,
    isElite: false,
    isBoss: false,
    healsNearby: false,
    splitsOnDeath: false,
    colorHex: '#dc2626',
    accentHex: '#fca5a5',
    scale: 1.08,
    traitSummary: 'Aerial Corridor · Counter with Watchtower, Ballista, or Beacon',
  },
  [EnemyArchetype.BroodSpider]: {
    archetype: EnemyArchetype.BroodSpider,
    displayName: 'Brood Spider',
    archetypeTag: 'Splitter',
    maxHp: 210,
    flatArmor: 3,
    percentArmor: 0,
    maxWard: 0,
    wardRegenPerSec: 0,
    speed: 2.3,
    bountyGold: 13,
    livesDamage: 2,
    isAir: false,
    isElite: false,
    isBoss: false,
    healsNearby: false,
    splitsOnDeath: true,
    colorHex: '#4d2c5e',
    accentHex: '#e879f9',
    scale: 1.02,
    traitSummary: 'Splits into 3 Broodlings on death · Counter with Splash Follow-up',
  },
  [EnemyArchetype.Broodling]: {
    archetype: EnemyArchetype.Broodling,
    displayName: 'Broodling',
    archetypeTag: 'Swarm',
    maxHp: 38,
    flatArmor: 0,
    percentArmor: 0,
    maxWard: 0,
    wardRegenPerSec: 0,
    speed: 3.7,
    bountyGold: 1,
    livesDamage: 1,
    isAir: false,
    isElite: false,
    isBoss: false,
    healsNearby: false,
    splitsOnDeath: false,
    colorHex: '#a21caf',
    accentHex: '#f5d0fe',
    scale: 0.52,
    traitSummary: 'Spawned Swarm · Fast leak threat',
  },
  [EnemyArchetype.DarkShaman]: {
    archetype: EnemyArchetype.DarkShaman,
    displayName: 'Dark Shaman',
    archetypeTag: 'Healer',
    maxHp: 265,
    flatArmor: 4,
    percentArmor: 0.08,
    maxWard: 70,
    wardRegenPerSec: 4,
    speed: 1.95,
    bountyGold: 18,
    livesDamage: 3,
    isAir: false,
    isElite: true,
    isBoss: false,
    healsNearby: true,
    splitsOnDeath: false,
    colorHex: '#0f766e',
    accentHex: '#5eead4',
    scale: 1.05,
    traitSummary: 'Heals Nearby Allies · Target with Strongest/Special & Burst',
  },
  [EnemyArchetype.ArmoredSiegeTroll]: {
    archetype: EnemyArchetype.ArmoredSiegeTroll,
    displayName: 'Armored Siege Troll',
    archetypeTag: 'Boss',
    maxHp: 2850,
    flatArmor: 14,
    percentArmor: 0.25,
    maxWard: 750,
    wardRegenPerSec: 18,
    speed: 1.25,
    bountyGold: 150,
    livesDamage: 10,
    isAir: false,
    isElite: true,
    isBoss: true,
    healsNearby: false,
    splitsOnDeath: false,
    colorHex: '#991b1b',
    accentHex: '#fbbf24',
    scale: 1.75,
    traitSummary: 'BOSS · Alternates Ironclad & Dark-Warded Phases · 10 Lives',
  },
};

export const RUNESTONE_CONFIGS: Record<RunestoneId, RunestoneConfig> = {
  [RunestoneId.FrostEtchedRune]: {
    id: RunestoneId.FrostEtchedRune,
    name: 'Frost-Etched Rune',
    shortTag: 'Chill on 4th Hit',
    comboRole: 'PRIMER',
    description: 'Every 4th attack applies Chilled (35% slow, 2.5s), enabling self-primed Shatter.',
    colorHex: '#38bdf8',
  },
  [RunestoneId.CatalystGem]: {
    id: RunestoneId.CatalystGem,
    name: 'Catalyst Gem',
    shortTag: '+35% Combo DMG',
    comboRole: 'DETONATOR',
    description: 'Amplifies all combo reaction detonations triggered by this tower by +35%.',
    colorHex: '#f59e0b',
  },
  [RunestoneId.SunderRune]: {
    id: RunestoneId.SunderRune,
    name: 'Sunder Rune',
    shortTag: '+3 Armor Sunder',
    comboRole: 'PRIMER',
    description: 'Attacks apply 1 stack of Sundered (-3 flat armor, max 5 stacks, 4s).',
    colorHex: '#ef4444',
  },
  [RunestoneId.PlunderSigil]: {
    id: RunestoneId.PlunderSigil,
    name: 'Plunder Sigil',
    shortTag: '+20% Kill Gold',
    description: 'Enemies slain by this tower grant +20% bonus gold.',
    colorHex: '#eab308',
  },
  [RunestoneId.FarSightCrystal]: {
    id: RunestoneId.FarSightCrystal,
    name: 'Far-Sight Crystal',
    shortTag: '+20% RNG · +15% APS',
    description: 'Extends effective attack range by +20% and accelerates fire rate by +15%.',
    colorHex: '#a78bfa',
  },
};

export const ALL_RUNESTONES: RunestoneId[] = Object.values(RunestoneId);

export const COMBO_META: Record<
  ComboType,
  { label: string; color: string; formula: string }
> = {
  [ComboType.Shatter]: {
    label: 'SHATTER!',
    color: '#7dd3fc',
    formula: 'Chilled + Trebuchet/Ballista → +65% burst & ice shards',
  },
  [ComboType.StormBreak]: {
    label: 'STORM-BREAK!',
    color: '#c4b5fd',
    formula: 'Chilled + Beacon → +3 chains, -50% Dark Ward, +1s Chill',
  },
  [ComboType.FrostfireBurst]: {
    label: 'FROSTFIRE!',
    color: '#fb923c',
    formula: 'Burning + Frost Cairn → 12% Max HP steam blast & 0.75s stun',
  },
  [ComboType.ArmorCrush]: {
    label: 'ARMOR CRUSH!',
    color: '#f87171',
    formula: 'Sundered (3+) + Ballista/Trebuchet → Ignore Armor & 1.75x Crit',
  },
};

export const CAMPAIGN_WAVES: WaveConfig[] = [
  {
    waveNumber: 1,
    title: 'Ravine Scouts',
    subtitle: 'Goblin Skirmishers probe the West Ravine.',
    clearBonusGold: 24,
    dropsRunestone: false,
    hpMultiplier: 1.0,
    defenseMultiplier: 1.0,
    groups: [
      {
        enemy: EnemyArchetype.GoblinSkirmisher,
        lane: LaneId.PrimaryGround,
        count: 10,
        interval: 0.95,
        startDelay: 0,
      },
    ],
  },
  {
    waveNumber: 2,
    title: 'Iron Vanguard',
    subtitle: 'Ironclad Orcs test flat-armor counters.',
    clearBonusGold: 29,
    dropsRunestone: false,
    hpMultiplier: 1.05,
    defenseMultiplier: 1.0,
    groups: [
      {
        enemy: EnemyArchetype.IroncladOrc,
        lane: LaneId.PrimaryGround,
        count: 5,
        interval: 1.8,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.GoblinSkirmisher,
        lane: LaneId.PrimaryGround,
        count: 6,
        interval: 0.75,
        startDelay: 5.0,
      },
    ],
  },
  {
    waveNumber: 3,
    title: 'Hammer & Swarm',
    subtitle: 'Mixed skirmishers and armored linebreakers.',
    clearBonusGold: 32,
    dropsRunestone: false,
    hpMultiplier: 1.12,
    defenseMultiplier: 1.0,
    groups: [
      {
        enemy: EnemyArchetype.GoblinSkirmisher,
        lane: LaneId.PrimaryGround,
        count: 12,
        interval: 0.6,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.IroncladOrc,
        lane: LaneId.PrimaryGround,
        count: 6,
        interval: 1.4,
        startDelay: 3.2,
      },
    ],
  },
  {
    waveNumber: 4,
    title: 'Wraith Covenant',
    subtitle: 'Elite Wraith-Warded Cultists · Drops Runestone!',
    clearBonusGold: 38,
    dropsRunestone: true,
    hpMultiplier: 1.2,
    defenseMultiplier: 1.0,
    groups: [
      {
        enemy: EnemyArchetype.WraithWardedCultist,
        lane: LaneId.PrimaryGround,
        count: 5,
        interval: 1.85,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.GoblinSkirmisher,
        lane: LaneId.PrimaryGround,
        count: 10,
        interval: 0.65,
        startDelay: 4.0,
      },
    ],
  },
  {
    waveNumber: 5,
    title: 'Crag Flank & Fell Wings',
    subtitle: 'North Crag Pass opens & Fell Wyverns take flight!',
    clearBonusGold: 42,
    dropsRunestone: false,
    hpMultiplier: 1.28,
    defenseMultiplier: 1.0,
    groups: [
      {
        enemy: EnemyArchetype.GoblinSkirmisher,
        lane: LaneId.NorthFlank,
        count: 12,
        interval: 0.65,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.FellWyvern,
        lane: LaneId.AerialCorridor,
        count: 5,
        interval: 1.7,
        startDelay: 2.2,
      },
      {
        enemy: EnemyArchetype.IroncladOrc,
        lane: LaneId.PrimaryGround,
        count: 5,
        interval: 1.6,
        startDelay: 3.0,
      },
    ],
  },
  {
    waveNumber: 6,
    title: 'Lull Before the Brood',
    subtitle: 'Economic recovery wave — invest in Tier 2 & combos.',
    clearBonusGold: 47,
    dropsRunestone: false,
    hpMultiplier: 1.32,
    defenseMultiplier: 1.0,
    groups: [
      {
        enemy: EnemyArchetype.GoblinSkirmisher,
        lane: LaneId.PrimaryGround,
        count: 14,
        interval: 0.55,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.IroncladOrc,
        lane: LaneId.NorthFlank,
        count: 5,
        interval: 1.7,
        startDelay: 2.0,
      },
    ],
  },
  {
    waveNumber: 7,
    title: 'Brood Emergence',
    subtitle: 'Brood Spiders burst into fast Broodlings on death.',
    clearBonusGold: 50,
    dropsRunestone: false,
    hpMultiplier: 1.44,
    defenseMultiplier: 1.0,
    groups: [
      {
        enemy: EnemyArchetype.BroodSpider,
        lane: LaneId.PrimaryGround,
        count: 6,
        interval: 1.55,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.BroodSpider,
        lane: LaneId.NorthFlank,
        count: 4,
        interval: 1.8,
        startDelay: 3.5,
      },
    ],
  },
  {
    waveNumber: 8,
    title: 'Sky & Ward Assault',
    subtitle: 'Elite dual-vector strike · +20% Late-Wave Armor/Ward · Drops Runestone!',
    clearBonusGold: 66,
    dropsRunestone: true,
    hpMultiplier: 1.9,
    defenseMultiplier: 1.2,
    groups: [
      {
        enemy: EnemyArchetype.WraithWardedCultist,
        lane: LaneId.PrimaryGround,
        count: 6,
        interval: 1.45,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.FellWyvern,
        lane: LaneId.AerialCorridor,
        count: 7,
        interval: 1.3,
        startDelay: 1.8,
      },
      {
        enemy: EnemyArchetype.IroncladOrc,
        lane: LaneId.NorthFlank,
        count: 6,
        interval: 1.5,
        startDelay: 4.0,
      },
    ],
  },
  {
    waveNumber: 9,
    title: 'Blood-Rite Shamans',
    subtitle: 'Dark Shamans mend nearby allies — focus-fire & burst!',
    clearBonusGold: 60,
    dropsRunestone: false,
    hpMultiplier: 2.09,
    defenseMultiplier: 1.2,
    groups: [
      {
        enemy: EnemyArchetype.IroncladOrc,
        lane: LaneId.PrimaryGround,
        count: 8,
        interval: 1.15,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.DarkShaman,
        lane: LaneId.PrimaryGround,
        count: 4,
        interval: 2.3,
        startDelay: 1.2,
      },
      {
        enemy: EnemyArchetype.BroodSpider,
        lane: LaneId.NorthFlank,
        count: 5,
        interval: 1.45,
        startDelay: 4.0,
      },
    ],
  },
  {
    waveNumber: 10,
    title: 'Ironhorn Crucible',
    subtitle: 'Elite tri-lane siege · Drops final Runestone!',
    clearBonusGold: 69,
    dropsRunestone: true,
    hpMultiplier: 2.08,
    defenseMultiplier: 1.2,
    groups: [
      {
        enemy: EnemyArchetype.WraithWardedCultist,
        lane: LaneId.NorthFlank,
        count: 6,
        interval: 1.3,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.DarkShaman,
        lane: LaneId.PrimaryGround,
        count: 4,
        interval: 2.1,
        startDelay: 1.0,
      },
      {
        enemy: EnemyArchetype.BroodSpider,
        lane: LaneId.PrimaryGround,
        count: 6,
        interval: 1.35,
        startDelay: 2.5,
      },
      {
        enemy: EnemyArchetype.FellWyvern,
        lane: LaneId.AerialCorridor,
        count: 8,
        interval: 1.1,
        startDelay: 3.5,
      },
    ],
  },
  {
    waveNumber: 11,
    title: 'Vanguard of the Breaker',
    subtitle: 'Heavy prelude before the Armored Siege Troll arrives.',
    clearBonusGold: 79,
    dropsRunestone: false,
    hpMultiplier: 2.32,
    defenseMultiplier: 1.2,
    groups: [
      {
        enemy: EnemyArchetype.IroncladOrc,
        lane: LaneId.PrimaryGround,
        count: 10,
        interval: 0.95,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.WraithWardedCultist,
        lane: LaneId.NorthFlank,
        count: 7,
        interval: 1.2,
        startDelay: 1.5,
      },
      {
        enemy: EnemyArchetype.DarkShaman,
        lane: LaneId.NorthFlank,
        count: 4,
        interval: 2.0,
        startDelay: 2.8,
      },
      {
        enemy: EnemyArchetype.FellWyvern,
        lane: LaneId.AerialCorridor,
        count: 8,
        interval: 1.05,
        startDelay: 4.5,
      },
    ],
  },
  {
    waveNumber: 12,
    title: 'The Siege Troll of Ironhorn',
    subtitle: 'BOSS WAVE · Fortified Ironclad & Dark-Warded phases!',
    clearBonusGold: 113,
    dropsRunestone: false,
    hpMultiplier: 2.88,
    defenseMultiplier: 1.2,
    groups: [
      {
        enemy: EnemyArchetype.ArmoredSiegeTroll,
        lane: LaneId.PrimaryGround,
        count: 1,
        interval: 1.0,
        startDelay: 1.0,
      },
      {
        enemy: EnemyArchetype.DarkShaman,
        lane: LaneId.PrimaryGround,
        count: 4,
        interval: 2.6,
        startDelay: 2.4,
      },
      {
        enemy: EnemyArchetype.WraithWardedCultist,
        lane: LaneId.NorthFlank,
        count: 6,
        interval: 1.5,
        startDelay: 4.5,
      },
      {
        enemy: EnemyArchetype.FellWyvern,
        lane: LaneId.AerialCorridor,
        count: 7,
        interval: 1.35,
        startDelay: 6.0,
      },
      {
        enemy: EnemyArchetype.BroodSpider,
        lane: LaneId.PrimaryGround,
        count: 5,
        interval: 1.6,
        startDelay: 9.0,
      },
    ],
  },
];

// ==================== LEVEL 2: SHATTERED CAUSEWAY ====================

export const CAUSEWAY_LANE_WAYPOINTS: Partial<Record<LaneId, Vec3Data[]>> = {
  [LaneId.CausewayNWtoNE]: [
    { x: -18.2, y: 0.15, z: -8.5 },
    { x: -12.0, y: 0.15, z: -8.5 },
    { x: -8.0, y: 0.15, z: -5.8 },
    { x: -4.6, y: 0.15, z: -0.8 },
    { x: 0.0, y: 0.15, z: -0.4 },
    { x: 4.6, y: 0.15, z: -0.8 },
    { x: 8.8, y: 0.15, z: -5.2 },
    { x: 12.8, y: 0.15, z: -6.5 },
    { x: 16.8, y: 0.15, z: -6.5 },
  ],
  [LaneId.CausewayNWtoSE]: [
    { x: -18.2, y: 0.15, z: -8.5 },
    { x: -12.0, y: 0.15, z: -8.5 },
    { x: -8.0, y: 0.15, z: -5.8 },
    { x: -4.6, y: 0.15, z: -0.8 },
    { x: 0.0, y: 0.15, z: 0.0 },
    { x: 4.6, y: 0.15, z: 0.8 },
    { x: 8.8, y: 0.15, z: 5.2 },
    { x: 12.8, y: 0.15, z: 6.5 },
    { x: 16.8, y: 0.15, z: 6.5 },
  ],
  [LaneId.CausewaySWtoSE]: [
    { x: -18.2, y: 0.15, z: 8.5 },
    { x: -12.0, y: 0.15, z: 8.5 },
    { x: -8.0, y: 0.15, z: 5.8 },
    { x: -4.6, y: 0.15, z: 0.8 },
    { x: 0.0, y: 0.15, z: 0.4 },
    { x: 4.6, y: 0.15, z: 0.8 },
    { x: 8.8, y: 0.15, z: 5.2 },
    { x: 12.8, y: 0.15, z: 6.5 },
    { x: 16.8, y: 0.15, z: 6.5 },
  ],
  [LaneId.CausewaySWtoNE]: [
    { x: -18.2, y: 0.15, z: 8.5 },
    { x: -12.0, y: 0.15, z: 8.5 },
    { x: -8.0, y: 0.15, z: 5.8 },
    { x: -4.6, y: 0.15, z: 0.8 },
    { x: 0.0, y: 0.15, z: 0.0 },
    { x: 4.6, y: 0.15, z: -0.8 },
    { x: 8.8, y: 0.15, z: -5.2 },
    { x: 12.8, y: 0.15, z: -6.5 },
    { x: 16.8, y: 0.15, z: -6.5 },
  ],
  [LaneId.CausewayAerial]: [
    { x: -16.5, y: 4.4, z: -10.4 },
    { x: -5.5, y: 4.5, z: -4.6 },
    { x: 5.5, y: 4.5, z: 1.2 },
    { x: 16.8, y: 3.6, z: 6.5 },
  ],
};

// 14 Scarcity Build Pads: 4 Central Bridge Island + 6 Outer Causeway + 4 Rear Gate
const RAW_CAUSEWAY_PADS: Array<Omit<BuildPadConfig, 'adjacentPadIds'>> = [
  // 4 Central Bridge Island Pads (high-value spots covering both converging lanes)
  {
    id: 'C1',
    label: 'Bridge West North',
    category: PadCategory.PrimeJunction,
    position: { x: -2.8, y: 0, z: -2.8 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'C2',
    label: 'Bridge West South',
    category: PadCategory.PrimeJunction,
    position: { x: -2.8, y: 0, z: 2.8 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'C3',
    label: 'Bridge Spire North',
    category: PadCategory.ElevatedOverlook,
    position: { x: 2.8, y: 1.35, z: -2.9 },
    rangeBonusMultiplier: 1.15,
  },
  {
    id: 'C4',
    label: 'Bridge Spire South',
    category: PadCategory.ElevatedOverlook,
    position: { x: 2.8, y: 1.35, z: 2.9 },
    rangeBonusMultiplier: 1.15,
  },
  // 6 Outer Causeway Pads (3 along NW approach, 3 along SW approach)
  {
    id: 'C5',
    label: 'NW Causeway Watch',
    category: PadCategory.Standard,
    position: { x: -14.6, y: 0, z: -5.6 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'C6',
    label: 'NW Outer Bastion',
    category: PadCategory.Chokepoint,
    position: { x: -10.8, y: 0, z: -11.0 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'C7',
    label: 'NW Chasm Bend',
    category: PadCategory.Chokepoint,
    position: { x: -7.2, y: 0, z: -8.6 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'C8',
    label: 'SW Causeway Watch',
    category: PadCategory.Standard,
    position: { x: -14.6, y: 0, z: 5.6 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'C9',
    label: 'SW Outer Bastion',
    category: PadCategory.Chokepoint,
    position: { x: -10.8, y: 0, z: 11.0 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'C10',
    label: 'SW Chasm Bend',
    category: PadCategory.Chokepoint,
    position: { x: -7.2, y: 0, z: 8.6 },
    rangeBonusMultiplier: 1.0,
  },
  // 4 Rear Gate Pads (2 guarding NE Citadel approach, 2 guarding SE Citadel approach)
  {
    id: 'C11',
    label: 'NE Gate Buttress',
    category: PadCategory.Standard,
    position: { x: 10.6, y: 0, z: -3.2 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'C12',
    label: 'NE Citadel Guard',
    category: PadCategory.Standard,
    position: { x: 13.8, y: 0, z: -9.2 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'C13',
    label: 'SE Gate Buttress',
    category: PadCategory.Standard,
    position: { x: 10.6, y: 0, z: 3.2 },
    rangeBonusMultiplier: 1.0,
  },
  {
    id: 'C14',
    label: 'SE Citadel Guard',
    category: PadCategory.Standard,
    position: { x: 13.8, y: 0, z: 9.2 },
    rangeBonusMultiplier: 1.0,
  },
];

export const CAUSEWAY_BUILD_PADS: BuildPadConfig[] = RAW_CAUSEWAY_PADS.map((pad) => {
  const adjacentPadIds = RAW_CAUSEWAY_PADS.filter((other) => {
    if (other.id === pad.id) return false;
    const dx = other.position.x - pad.position.x;
    const dz = other.position.z - pad.position.z;
    return Math.hypot(dx, dz) <= ADJACENCY_LINK_RADIUS;
  }).map((o) => o.id);
  return { ...pad, adjacentPadIds };
});

export const CAUSEWAY_BUILD_PAD_MAP: Record<string, BuildPadConfig> = Object.fromEntries(
  CAUSEWAY_BUILD_PADS.map((p) => [p.id, p]),
);

export const CAUSEWAY_WAVES: WaveConfig[] = [
  {
    waveNumber: 1,
    title: 'Abyssal Probes',
    subtitle: 'Goblin Skirmishers sprint across the Unstable Bridge (+15% speed).',
    clearBonusGold: 24,
    dropsRunestone: false,
    hpMultiplier: 1.0,
    defenseMultiplier: 1.0,
    groups: [
      {
        enemy: EnemyArchetype.GoblinSkirmisher,
        lane: LaneId.CausewayNWtoNE,
        count: 10,
        interval: 0.9,
        startDelay: 0,
      },
    ],
  },
  {
    waveNumber: 2,
    title: 'Twin-Span Pincer',
    subtitle: 'Both West Spawn Gates open simultaneously toward the Central Bridge!',
    clearBonusGold: 29,
    dropsRunestone: false,
    hpMultiplier: 1.05,
    defenseMultiplier: 1.0,
    groups: [
      {
        enemy: EnemyArchetype.GoblinSkirmisher,
        lane: LaneId.CausewayNWtoNE,
        count: 7,
        interval: 0.85,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.IroncladOrc,
        lane: LaneId.CausewaySWtoSE,
        count: 4,
        interval: 1.75,
        startDelay: 0.6,
      },
    ],
  },
  {
    waveNumber: 3,
    title: 'Crossed Causeways',
    subtitle: 'Split pushes cross the bridge to opposite East Citadel Gates.',
    clearBonusGold: 32,
    dropsRunestone: false,
    hpMultiplier: 1.12,
    defenseMultiplier: 1.0,
    groups: [
      {
        enemy: EnemyArchetype.IroncladOrc,
        lane: LaneId.CausewayNWtoSE,
        count: 5,
        interval: 1.5,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.GoblinSkirmisher,
        lane: LaneId.CausewaySWtoNE,
        count: 12,
        interval: 0.6,
        startDelay: 1.2,
      },
    ],
  },
  {
    waveNumber: 4,
    title: 'Chasm Wings & Wards',
    subtitle: 'Diagonal Wyvern flank opens & Warded Cultists surge · Drops Runestone!',
    clearBonusGold: 38,
    dropsRunestone: true,
    hpMultiplier: 1.2,
    defenseMultiplier: 1.0,
    groups: [
      {
        enemy: EnemyArchetype.WraithWardedCultist,
        lane: LaneId.CausewayNWtoNE,
        count: 4,
        interval: 1.85,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.FellWyvern,
        lane: LaneId.CausewayAerial,
        count: 4,
        interval: 1.75,
        startDelay: 1.8,
      },
      {
        enemy: EnemyArchetype.GoblinSkirmisher,
        lane: LaneId.CausewaySWtoSE,
        count: 8,
        interval: 0.65,
        startDelay: 3.0,
      },
    ],
  },
  {
    waveNumber: 5,
    title: 'Unstable Bridge Blitz',
    subtitle: 'Fast dual-gate rush — anchor the Central Bridge with Frost slows!',
    clearBonusGold: 42,
    dropsRunestone: false,
    hpMultiplier: 1.28,
    defenseMultiplier: 1.0,
    groups: [
      {
        enemy: EnemyArchetype.GoblinSkirmisher,
        lane: LaneId.CausewayNWtoSE,
        count: 12,
        interval: 0.55,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.BroodSpider,
        lane: LaneId.CausewaySWtoNE,
        count: 4,
        interval: 1.65,
        startDelay: 1.4,
      },
      {
        enemy: EnemyArchetype.FellWyvern,
        lane: LaneId.CausewayAerial,
        count: 4,
        interval: 1.65,
        startDelay: 3.5,
      },
    ],
  },
  {
    waveNumber: 6,
    title: 'Causeway Respite',
    subtitle: 'Steady armored columns — invest in Tier-2 upgrades & bridge links.',
    clearBonusGold: 57,
    dropsRunestone: false,
    hpMultiplier: 1.34,
    defenseMultiplier: 1.0,
    groups: [
      {
        enemy: EnemyArchetype.IroncladOrc,
        lane: LaneId.CausewayNWtoNE,
        count: 6,
        interval: 1.45,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.IroncladOrc,
        lane: LaneId.CausewaySWtoSE,
        count: 6,
        interval: 1.45,
        startDelay: 1.2,
      },
    ],
  },
  {
    waveNumber: 7,
    title: 'Brood Convergence',
    subtitle: 'Splitters converge on the bridge — prepare splash follow-up!',
    clearBonusGold: 60,
    dropsRunestone: false,
    hpMultiplier: 1.45,
    defenseMultiplier: 1.0,
    groups: [
      {
        enemy: EnemyArchetype.BroodSpider,
        lane: LaneId.CausewayNWtoSE,
        count: 5,
        interval: 1.5,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.BroodSpider,
        lane: LaneId.CausewaySWtoNE,
        count: 5,
        interval: 1.5,
        startDelay: 1.5,
      },
      {
        enemy: EnemyArchetype.FellWyvern,
        lane: LaneId.CausewayAerial,
        count: 5,
        interval: 1.4,
        startDelay: 3.2,
      },
    ],
  },
  {
    waveNumber: 8,
    title: 'Obsidian Split Push',
    subtitle: 'Elite shielded & armored split push · +20% Armor/Ward · Drops Runestone!',
    clearBonusGold: 66,
    dropsRunestone: true,
    hpMultiplier: 1.9,
    defenseMultiplier: 1.2,
    groups: [
      {
        enemy: EnemyArchetype.WraithWardedCultist,
        lane: LaneId.CausewayNWtoNE,
        count: 5,
        interval: 1.45,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.IroncladOrc,
        lane: LaneId.CausewaySWtoSE,
        count: 7,
        interval: 1.25,
        startDelay: 0.8,
      },
      {
        enemy: EnemyArchetype.FellWyvern,
        lane: LaneId.CausewayAerial,
        count: 6,
        interval: 1.3,
        startDelay: 2.2,
      },
    ],
  },
  {
    waveNumber: 9,
    title: 'Chasm Blood-Rites',
    subtitle: 'Dark Shamans sustain dual armored columns across both approaches.',
    clearBonusGold: 60,
    dropsRunestone: false,
    hpMultiplier: 2.09,
    defenseMultiplier: 1.2,
    groups: [
      {
        enemy: EnemyArchetype.IroncladOrc,
        lane: LaneId.CausewayNWtoSE,
        count: 6,
        interval: 1.2,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.DarkShaman,
        lane: LaneId.CausewayNWtoSE,
        count: 3,
        interval: 2.2,
        startDelay: 1.0,
      },
      {
        enemy: EnemyArchetype.WraithWardedCultist,
        lane: LaneId.CausewaySWtoNE,
        count: 5,
        interval: 1.4,
        startDelay: 1.5,
      },
      {
        enemy: EnemyArchetype.DarkShaman,
        lane: LaneId.CausewaySWtoNE,
        count: 2,
        interval: 2.4,
        startDelay: 2.5,
      },
    ],
  },
  {
    waveNumber: 10,
    title: 'Shattered Crucible',
    subtitle: 'All vectors under heavy pressure · Drops final Runestone!',
    clearBonusGold: 69,
    dropsRunestone: true,
    hpMultiplier: 2.08,
    defenseMultiplier: 1.2,
    groups: [
      {
        enemy: EnemyArchetype.WraithWardedCultist,
        lane: LaneId.CausewayNWtoNE,
        count: 5,
        interval: 1.3,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.BroodSpider,
        lane: LaneId.CausewaySWtoSE,
        count: 6,
        interval: 1.3,
        startDelay: 0.8,
      },
      {
        enemy: EnemyArchetype.DarkShaman,
        lane: LaneId.CausewayNWtoNE,
        count: 3,
        interval: 2.0,
        startDelay: 1.6,
      },
      {
        enemy: EnemyArchetype.FellWyvern,
        lane: LaneId.CausewayAerial,
        count: 7,
        interval: 1.15,
        startDelay: 2.4,
      },
    ],
  },
  {
    waveNumber: 11,
    title: 'Twin Gate Siege',
    subtitle: 'Fortified armored & warded assault on both East Citadel Gates.',
    clearBonusGold: 79,
    dropsRunestone: false,
    hpMultiplier: 2.32,
    defenseMultiplier: 1.2,
    groups: [
      {
        enemy: EnemyArchetype.IroncladOrc,
        lane: LaneId.CausewayNWtoNE,
        count: 8,
        interval: 1.0,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.WraithWardedCultist,
        lane: LaneId.CausewaySWtoSE,
        count: 6,
        interval: 1.2,
        startDelay: 0.6,
      },
      {
        enemy: EnemyArchetype.DarkShaman,
        lane: LaneId.CausewaySWtoSE,
        count: 3,
        interval: 2.0,
        startDelay: 1.8,
      },
      {
        enemy: EnemyArchetype.FellWyvern,
        lane: LaneId.CausewayAerial,
        count: 8,
        interval: 1.05,
        startDelay: 3.5,
      },
    ],
  },
  {
    waveNumber: 12,
    title: 'Twin Siege Wardens',
    subtitle: 'DUAL BOSS FINALE · Two Armored Siege Trolls split toward both Citadel Gates!',
    clearBonusGold: 113,
    dropsRunestone: false,
    hpMultiplier: 2.18,
    defenseMultiplier: 1.2,
    groups: [
      {
        enemy: EnemyArchetype.ArmoredSiegeTroll,
        lane: LaneId.CausewayNWtoNE,
        count: 1,
        interval: 1.0,
        startDelay: 1.0,
      },
      {
        enemy: EnemyArchetype.ArmoredSiegeTroll,
        lane: LaneId.CausewaySWtoSE,
        count: 1,
        interval: 1.0,
        startDelay: 4.5,
      },
      {
        enemy: EnemyArchetype.DarkShaman,
        lane: LaneId.CausewayNWtoNE,
        count: 3,
        interval: 2.6,
        startDelay: 2.2,
      },
      {
        enemy: EnemyArchetype.WraithWardedCultist,
        lane: LaneId.CausewaySWtoSE,
        count: 5,
        interval: 1.6,
        startDelay: 5.5,
      },
      {
        enemy: EnemyArchetype.FellWyvern,
        lane: LaneId.CausewayAerial,
        count: 6,
        interval: 1.35,
        startDelay: 6.5,
      },
    ],
  },
];

// ==================== LEVEL 3: SPLIT-TO-MERGE CHOKE ====================

export const SPLIT_MERGE_LANE_WAYPOINTS: Partial<Record<LaneId, Vec3Data[]>> = {
  [LaneId.ChokeNorthEntry]: [
    { x: -21.5, y: 0.15, z: -10.5 },
    { x: -15.5, y: 0.15, z: -10.5 },
    { x: -11.0, y: 0.15, z: -6.5 },
    { x: -5.5, y: 0.15, z: -6.5 },
    { x: -1.0, y: 0.15, z: -2.5 },
    { x: 2.5, y: 0.15, z: 0.0 },
    { x: 8.0, y: 0.15, z: 0.0 },
    { x: 13.5, y: 0.15, z: 0.0 },
    { x: 18.5, y: 0.15, z: 0.0 },
  ],
  [LaneId.ChokeSouthEntry]: [
    { x: -21.5, y: 0.15, z: 10.5 },
    { x: -15.5, y: 0.15, z: 10.5 },
    { x: -11.0, y: 0.15, z: 6.5 },
    { x: -5.5, y: 0.15, z: 6.5 },
    { x: -1.0, y: 0.15, z: 2.5 },
    { x: 2.5, y: 0.15, z: 0.0 },
    { x: 8.0, y: 0.15, z: 0.0 },
    { x: 13.5, y: 0.15, z: 0.0 },
    { x: 18.5, y: 0.15, z: 0.0 },
  ],
  [LaneId.ChokeAerial]: [
    { x: -20.0, y: 4.4, z: -7.5 },
    { x: -6.0, y: 4.5, z: -2.5 },
    { x: 6.0, y: 4.5, z: 0.0 },
    { x: 18.5, y: 3.6, z: 0.0 },
  ],
};

// 16 Pads: 6 Early Split Corners + 4 Merge Junction Kill-Box + 6 Shared Corridor
const RAW_SPLIT_MERGE_PADS: Array<Omit<BuildPadConfig, 'adjacentPadIds'>> = [
  // Early North Corners
  { id: 'M_N1', label: 'North Bend West', category: PadCategory.Chokepoint, position: { x: -13.2, y: 0, z: -8.2 }, rangeBonusMultiplier: 1.0 },
  { id: 'M_N2', label: 'North Ridge Corner', category: PadCategory.ElevatedOverlook, position: { x: -8.2, y: 0, z: -8.8 }, rangeBonusMultiplier: 1.06 },
  { id: 'M_N3', label: 'North Funnel Corner', category: PadCategory.Chokepoint, position: { x: -3.2, y: 0, z: -4.5 }, rangeBonusMultiplier: 1.0 },
  // Early South Corners
  { id: 'M_S1', label: 'South Bend West', category: PadCategory.Chokepoint, position: { x: -13.2, y: 0, z: 8.2 }, rangeBonusMultiplier: 1.0 },
  { id: 'M_S2', label: 'South Ridge Corner', category: PadCategory.ElevatedOverlook, position: { x: -8.2, y: 0, z: 8.8 }, rangeBonusMultiplier: 1.06 },
  { id: 'M_S3', label: 'South Funnel Corner', category: PadCategory.Chokepoint, position: { x: -3.2, y: 0, z: 4.5 }, rangeBonusMultiplier: 1.0 },
  // Merge Junction Kill-Box (prime primer/slow/detonator overlap)
  { id: 'M_J1', label: 'Merge North Lip', category: PadCategory.PrimeJunction, position: { x: 0.8, y: 0, z: -2.6 }, rangeBonusMultiplier: 1.05 },
  { id: 'M_J2', label: 'Merge South Lip', category: PadCategory.PrimeJunction, position: { x: 0.8, y: 0, z: 2.6 }, rangeBonusMultiplier: 1.05 },
  { id: 'M_J3', label: 'Kill-Box North', category: PadCategory.PrimeJunction, position: { x: 4.6, y: 0, z: -2.4 }, rangeBonusMultiplier: 1.05 },
  { id: 'M_J4', label: 'Kill-Box South', category: PadCategory.PrimeJunction, position: { x: 4.6, y: 0, z: 2.4 }, rangeBonusMultiplier: 1.05 },
  // Shared Killing Corridor & Rear Gate
  { id: 'M_C1', label: 'Corridor Mid North', category: PadCategory.Chokepoint, position: { x: 8.2, y: 0, z: -2.6 }, rangeBonusMultiplier: 1.0 },
  { id: 'M_C2', label: 'Corridor Mid South', category: PadCategory.Chokepoint, position: { x: 8.2, y: 0, z: 2.6 }, rangeBonusMultiplier: 1.0 },
  { id: 'M_C3', label: 'Corridor East North', category: PadCategory.Standard, position: { x: 12.0, y: 0, z: -2.6 }, rangeBonusMultiplier: 1.0 },
  { id: 'M_C4', label: 'Corridor East South', category: PadCategory.Standard, position: { x: 12.0, y: 0, z: 2.6 }, rangeBonusMultiplier: 1.0 },
  { id: 'M_R1', label: 'Citadel North Flank', category: PadCategory.Standard, position: { x: 15.6, y: 0, z: -2.4 }, rangeBonusMultiplier: 1.0 },
  { id: 'M_R2', label: 'Citadel South Flank', category: PadCategory.Standard, position: { x: 15.6, y: 0, z: 2.4 }, rangeBonusMultiplier: 1.0 },
];

export const SPLIT_MERGE_BUILD_PADS: BuildPadConfig[] = RAW_SPLIT_MERGE_PADS.map((pad) => {
  const adjacentPadIds = RAW_SPLIT_MERGE_PADS.filter((other) => {
    if (other.id === pad.id) return false;
    const dx = other.position.x - pad.position.x;
    const dz = other.position.z - pad.position.z;
    return Math.hypot(dx, dz) <= ADJACENCY_LINK_RADIUS;
  }).map((o) => o.id);
  return { ...pad, adjacentPadIds };
});
export const SPLIT_MERGE_BUILD_PAD_MAP: Record<string, BuildPadConfig> = Object.fromEntries(
  SPLIT_MERGE_BUILD_PADS.map((p) => [p.id, p]),
);

export const SPLIT_MERGE_WAVES: WaveConfig[] = [
  {
    waveNumber: 1,
    title: 'Split Vanguard',
    subtitle: 'Scouts probe both North and South approaches before converging.',
    clearBonusGold: 55,
    dropsRunestone: false,
    hpMultiplier: 1.0,
    defenseMultiplier: 1.0,
    groups: [
      { lane: LaneId.ChokeNorthEntry, enemy: EnemyArchetype.GoblinSkirmisher, count: 6, interval: 1.05, startDelay: 0.4 },
      { lane: LaneId.ChokeSouthEntry, enemy: EnemyArchetype.GoblinSkirmisher, count: 6, interval: 1.05, startDelay: 0.8 },
    ],
  },
  {
    waveNumber: 2,
    title: 'Twin Brood Rush',
    subtitle: 'Fast Broodlings test early corner coverage on both flanks.',
    clearBonusGold: 62,
    dropsRunestone: false,
    hpMultiplier: 1.05,
    defenseMultiplier: 1.0,
    groups: [
      { lane: LaneId.ChokeNorthEntry, enemy: EnemyArchetype.Broodling, count: 7, interval: 0.85, startDelay: 0.3 },
      { lane: LaneId.ChokeSouthEntry, enemy: EnemyArchetype.Broodling, count: 7, interval: 0.85, startDelay: 0.6 },
    ],
  },
  {
    waveNumber: 3,
    title: 'Armored Pincer',
    subtitle: 'Ironclad Orcs march down both lanes into the merge junction.',
    clearBonusGold: 70,
    dropsRunestone: false,
    hpMultiplier: 1.1,
    defenseMultiplier: 1.0,
    groups: [
      { lane: LaneId.ChokeNorthEntry, enemy: EnemyArchetype.IroncladOrc, count: 4, interval: 1.5, startDelay: 0.5 },
      { lane: LaneId.ChokeSouthEntry, enemy: EnemyArchetype.IroncladOrc, count: 4, interval: 1.5, startDelay: 1.0 },
      { lane: LaneId.ChokeNorthEntry, enemy: EnemyArchetype.GoblinSkirmisher, count: 6, interval: 0.8, startDelay: 2.0 },
    ],
  },
  {
    waveNumber: 4,
    title: 'Highland Wing',
    subtitle: 'Fell Wyverns soar over the split while ground forces press.',
    clearBonusGold: 75,
    dropsRunestone: true,
    hpMultiplier: 1.15,
    defenseMultiplier: 1.05,
    groups: [
      { lane: LaneId.ChokeAerial, enemy: EnemyArchetype.FellWyvern, count: 6, interval: 1.1, startDelay: 0.5 },
      { lane: LaneId.ChokeSouthEntry, enemy: EnemyArchetype.GoblinSkirmisher, count: 9, interval: 0.75, startDelay: 1.0 },
    ],
  },
  {
    waveNumber: 5,
    title: 'Converged Phalanx',
    subtitle: 'Primer + Detonator combos shine as both lanes pack the kill-box.',
    clearBonusGold: 82,
    dropsRunestone: false,
    hpMultiplier: 1.25,
    defenseMultiplier: 1.05,
    groups: [
      { lane: LaneId.ChokeNorthEntry, enemy: EnemyArchetype.IroncladOrc, count: 5, interval: 1.35, startDelay: 0.4 },
      { lane: LaneId.ChokeSouthEntry, enemy: EnemyArchetype.IroncladOrc, count: 5, interval: 1.35, startDelay: 0.9 },
      { lane: LaneId.ChokeNorthEntry, enemy: EnemyArchetype.Broodling, count: 8, interval: 0.7, startDelay: 1.8 },
    ],
  },
  {
    waveNumber: 6,
    title: 'Warded Cultists',
    subtitle: 'Dark Shamans and Wraith-Warded Cultists test magic & physical balance.',
    clearBonusGold: 90,
    dropsRunestone: false,
    hpMultiplier: 1.35,
    defenseMultiplier: 1.1,
    groups: [
      { lane: LaneId.ChokeNorthEntry, enemy: EnemyArchetype.DarkShaman, count: 5, interval: 1.05, startDelay: 0.4 },
      { lane: LaneId.ChokeSouthEntry, enemy: EnemyArchetype.WraithWardedCultist, count: 6, interval: 1.15, startDelay: 0.8 },
    ],
  },
  {
    waveNumber: 7,
    title: 'Sky & Stone',
    subtitle: 'Simultaneous aerial and armored ground pressure.',
    clearBonusGold: 96,
    dropsRunestone: false,
    hpMultiplier: 1.45,
    defenseMultiplier: 1.1,
    groups: [
      { lane: LaneId.ChokeAerial, enemy: EnemyArchetype.FellWyvern, count: 9, interval: 0.95, startDelay: 0.4 },
      { lane: LaneId.ChokeNorthEntry, enemy: EnemyArchetype.IroncladOrc, count: 6, interval: 1.25, startDelay: 1.0 },
      { lane: LaneId.ChokeSouthEntry, enemy: EnemyArchetype.BroodSpider, count: 5, interval: 1.1, startDelay: 1.4 },
    ],
  },
  {
    waveNumber: 8,
    title: 'Troll Escort',
    subtitle: 'An Armored Siege Troll leads the North column.',
    clearBonusGold: 105,
    dropsRunestone: true,
    hpMultiplier: 1.55,
    defenseMultiplier: 1.15,
    groups: [
      { lane: LaneId.ChokeNorthEntry, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 1, interval: 2.0, startDelay: 0.5 },
      { lane: LaneId.ChokeSouthEntry, enemy: EnemyArchetype.IroncladOrc, count: 7, interval: 1.1, startDelay: 1.0 },
      { lane: LaneId.ChokeNorthEntry, enemy: EnemyArchetype.WraithWardedCultist, count: 6, interval: 1.0, startDelay: 2.2 },
    ],
  },
  {
    waveNumber: 9,
    title: 'Relentless Surge',
    subtitle: 'Dense mixed waves flood both approaches.',
    clearBonusGold: 112,
    dropsRunestone: false,
    hpMultiplier: 1.7,
    defenseMultiplier: 1.15,
    groups: [
      { lane: LaneId.ChokeNorthEntry, enemy: EnemyArchetype.BroodSpider, count: 7, interval: 0.85, startDelay: 0.3 },
      { lane: LaneId.ChokeSouthEntry, enemy: EnemyArchetype.DarkShaman, count: 7, interval: 0.9, startDelay: 0.7 },
      { lane: LaneId.ChokeAerial, enemy: EnemyArchetype.FellWyvern, count: 8, interval: 0.9, startDelay: 1.5 },
    ],
  },
  {
    waveNumber: 10,
    title: 'Twin Juggernauts',
    subtitle: 'Siege Trolls on both flanks converge at the kill-box.',
    clearBonusGold: 120,
    dropsRunestone: false,
    hpMultiplier: 1.9,
    defenseMultiplier: 1.2,
    groups: [
      { lane: LaneId.ChokeNorthEntry, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 1, interval: 2.0, startDelay: 0.5 },
      { lane: LaneId.ChokeSouthEntry, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 1, interval: 2.0, startDelay: 1.2 },
      { lane: LaneId.ChokeNorthEntry, enemy: EnemyArchetype.IroncladOrc, count: 8, interval: 1.0, startDelay: 2.5 },
    ],
  },
  {
    waveNumber: 11,
    title: 'Apex Convergence',
    subtitle: 'Every lane erupts before the final boss.',
    clearBonusGold: 130,
    dropsRunestone: false,
    hpMultiplier: 2.1,
    defenseMultiplier: 1.25,
    groups: [
      { lane: LaneId.ChokeNorthEntry, enemy: EnemyArchetype.WraithWardedCultist, count: 9, interval: 0.9, startDelay: 0.4 },
      { lane: LaneId.ChokeSouthEntry, enemy: EnemyArchetype.IroncladOrc, count: 10, interval: 0.95, startDelay: 0.8 },
      { lane: LaneId.ChokeAerial, enemy: EnemyArchetype.FellWyvern, count: 10, interval: 0.8, startDelay: 1.2 },
    ],
  },
  {
    waveNumber: 12,
    title: 'Split-to-Merge Warlord',
    subtitle: 'The Warlord marches with a full converged escort!',
    clearBonusGold: 150,
    dropsRunestone: true,
    hpMultiplier: 2.45,
    defenseMultiplier: 1.3,
    groups: [
      { lane: LaneId.ChokeNorthEntry, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 2, interval: 3.0, startDelay: 0.5 },
      { lane: LaneId.ChokeSouthEntry, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 1, interval: 2.0, startDelay: 1.5 },
      { lane: LaneId.ChokeNorthEntry, enemy: EnemyArchetype.DarkShaman, count: 8, interval: 0.8, startDelay: 2.5 },
      { lane: LaneId.ChokeSouthEntry, enemy: EnemyArchetype.WraithWardedCultist, count: 8, interval: 0.85, startDelay: 3.0 },
      { lane: LaneId.ChokeAerial, enemy: EnemyArchetype.FellWyvern, count: 9, interval: 0.8, startDelay: 3.5 },
    ],
  },
];

// ==================== LEVEL 4: TWIN-BRANCH REJOIN ====================

export const TWIN_BRANCH_LANE_WAYPOINTS: Partial<Record<LaneId, Vec3Data[]>> = {
  [LaneId.BranchNorth]: [
    { x: -21.5, y: 0.15, z: 0.0 },
    { x: -16.5, y: 0.15, z: 0.0 },
    { x: -13.5, y: 0.15, z: 0.0 },
    { x: -10.5, y: 0.15, z: -6.5 },
    { x: -5.0, y: 0.15, z: -9.5 },
    { x: 1.5, y: 0.15, z: -7.0 },
    { x: 6.5, y: 0.15, z: -9.0 },
    { x: 10.5, y: 0.15, z: -4.5 },
    { x: 13.0, y: 0.15, z: 0.0 },
    { x: 18.5, y: 0.15, z: 0.0 },
  ],
  [LaneId.BranchSouth]: [
    { x: -21.5, y: 0.15, z: 0.0 },
    { x: -16.5, y: 0.15, z: 0.0 },
    { x: -13.5, y: 0.15, z: 0.0 },
    { x: -10.5, y: 0.15, z: 6.5 },
    { x: -5.0, y: 0.15, z: 9.5 },
    { x: 1.5, y: 0.15, z: 7.0 },
    { x: 6.5, y: 0.15, z: 9.0 },
    { x: 10.5, y: 0.15, z: 4.5 },
    { x: 13.0, y: 0.15, z: 0.0 },
    { x: 18.5, y: 0.15, z: 0.0 },
  ],
  [LaneId.BranchAerial]: [
    { x: -20.0, y: 4.4, z: 0.0 },
    { x: -5.0, y: 4.5, z: 3.5 },
    { x: 7.5, y: 4.5, z: -2.5 },
    { x: 18.5, y: 3.6, z: 0.0 },
  ],
};

// 16 Pads: 2 Early Split + 5 North Bends + 5 South Bends + 4 Late Rejoin Choke
const RAW_TWIN_BRANCH_PADS: Array<Omit<BuildPadConfig, 'adjacentPadIds'>> = [
  { id: 'B_E1', label: 'Split Gate North', category: PadCategory.Chokepoint, position: { x: -15.2, y: 0, z: -2.5 }, rangeBonusMultiplier: 1.0 },
  { id: 'B_E2', label: 'Split Gate South', category: PadCategory.Chokepoint, position: { x: -15.2, y: 0, z: 2.5 }, rangeBonusMultiplier: 1.0 },
  { id: 'B_N1', label: 'North Bend Entry', category: PadCategory.Standard, position: { x: -8.0, y: 0, z: -6.8 }, rangeBonusMultiplier: 1.0 },
  { id: 'B_N2', label: 'North Apex', category: PadCategory.ElevatedOverlook, position: { x: -4.8, y: 0, z: -11.8 }, rangeBonusMultiplier: 1.06 },
  { id: 'B_N3', label: 'North Inner Elbow', category: PadCategory.Chokepoint, position: { x: -1.6, y: 0, z: -6.2 }, rangeBonusMultiplier: 1.0 },
  { id: 'B_N4', label: 'North Outer Crest', category: PadCategory.ElevatedOverlook, position: { x: 4.2, y: 0, z: -10.5 }, rangeBonusMultiplier: 1.06 },
  { id: 'B_N5', label: 'North Rejoin Turn', category: PadCategory.Chokepoint, position: { x: 8.6, y: 0, z: -6.2 }, rangeBonusMultiplier: 1.0 },
  { id: 'B_S1', label: 'South Bend Entry', category: PadCategory.Standard, position: { x: -8.0, y: 0, z: 6.8 }, rangeBonusMultiplier: 1.0 },
  { id: 'B_S2', label: 'South Apex', category: PadCategory.ElevatedOverlook, position: { x: -4.8, y: 0, z: 11.8 }, rangeBonusMultiplier: 1.06 },
  { id: 'B_S3', label: 'South Inner Elbow', category: PadCategory.Chokepoint, position: { x: -1.6, y: 0, z: 6.2 }, rangeBonusMultiplier: 1.0 },
  { id: 'B_S4', label: 'South Outer Crest', category: PadCategory.ElevatedOverlook, position: { x: 4.2, y: 0, z: 10.5 }, rangeBonusMultiplier: 1.06 },
  { id: 'B_S5', label: 'South Rejoin Turn', category: PadCategory.Chokepoint, position: { x: 8.6, y: 0, z: 6.2 }, rangeBonusMultiplier: 1.0 },
  { id: 'B_R1', label: 'Rejoin Choke North', category: PadCategory.PrimeJunction, position: { x: 11.4, y: 0, z: -2.3 }, rangeBonusMultiplier: 1.06 },
  { id: 'B_R2', label: 'Rejoin Choke South', category: PadCategory.PrimeJunction, position: { x: 11.4, y: 0, z: 2.3 }, rangeBonusMultiplier: 1.06 },
  { id: 'B_R3', label: 'Citadel Approach North', category: PadCategory.PrimeJunction, position: { x: 15.6, y: 0, z: -2.4 }, rangeBonusMultiplier: 1.04 },
  { id: 'B_R4', label: 'Citadel Approach South', category: PadCategory.PrimeJunction, position: { x: 15.6, y: 0, z: 2.4 }, rangeBonusMultiplier: 1.04 },
];

export const TWIN_BRANCH_BUILD_PADS: BuildPadConfig[] = RAW_TWIN_BRANCH_PADS.map((pad) => {
  const adjacentPadIds = RAW_TWIN_BRANCH_PADS.filter((other) => {
    if (other.id === pad.id) return false;
    const dx = other.position.x - pad.position.x;
    const dz = other.position.z - pad.position.z;
    return Math.hypot(dx, dz) <= ADJACENCY_LINK_RADIUS;
  }).map((o) => o.id);
  return { ...pad, adjacentPadIds };
});
export const TWIN_BRANCH_BUILD_PAD_MAP: Record<string, BuildPadConfig> = Object.fromEntries(
  TWIN_BRANCH_BUILD_PADS.map((p) => [p.id, p]),
);

export const TWIN_BRANCH_WAVES: WaveConfig[] = [
  {
    waveNumber: 1,
    title: 'Forking Scouts',
    subtitle: 'Goblin Skirmishers split at the West gate across both branches.',
    clearBonusGold: 58,
    dropsRunestone: false,
    hpMultiplier: 1.0,
    defenseMultiplier: 1.0,
    groups: [
      { lane: LaneId.BranchNorth, enemy: EnemyArchetype.GoblinSkirmisher, count: 6, interval: 1.0, startDelay: 0.4 },
      { lane: LaneId.BranchSouth, enemy: EnemyArchetype.GoblinSkirmisher, count: 6, interval: 1.0, startDelay: 0.9 },
    ],
  },
  {
    waveNumber: 2,
    title: 'Branching Brood',
    subtitle: 'Fast Broodlings race around the outer bends toward the late rejoin.',
    clearBonusGold: 64,
    dropsRunestone: false,
    hpMultiplier: 1.05,
    defenseMultiplier: 1.0,
    groups: [
      { lane: LaneId.BranchNorth, enemy: EnemyArchetype.Broodling, count: 8, interval: 0.8, startDelay: 0.3 },
      { lane: LaneId.BranchSouth, enemy: EnemyArchetype.Broodling, count: 8, interval: 0.8, startDelay: 0.7 },
    ],
  },
  {
    waveNumber: 3,
    title: 'Ironclad Divergence',
    subtitle: 'Armored Orcs force you to balance branch coverage vs. rejoin upgrades.',
    clearBonusGold: 72,
    dropsRunestone: false,
    hpMultiplier: 1.12,
    defenseMultiplier: 1.02,
    groups: [
      { lane: LaneId.BranchNorth, enemy: EnemyArchetype.IroncladOrc, count: 4, interval: 1.45, startDelay: 0.5 },
      { lane: LaneId.BranchSouth, enemy: EnemyArchetype.IroncladOrc, count: 4, interval: 1.45, startDelay: 1.0 },
      { lane: LaneId.BranchNorth, enemy: EnemyArchetype.GoblinSkirmisher, count: 6, interval: 0.8, startDelay: 2.0 },
    ],
  },
  {
    waveNumber: 4,
    title: 'Wyvern Crosswind',
    subtitle: 'Fell Wyverns cut diagonally over the separated mid-lanes.',
    clearBonusGold: 78,
    dropsRunestone: true,
    hpMultiplier: 1.18,
    defenseMultiplier: 1.05,
    groups: [
      { lane: LaneId.BranchAerial, enemy: EnemyArchetype.FellWyvern, count: 7, interval: 1.05, startDelay: 0.4 },
      { lane: LaneId.BranchSouth, enemy: EnemyArchetype.GoblinSkirmisher, count: 9, interval: 0.75, startDelay: 1.0 },
    ],
  },
  {
    waveNumber: 5,
    title: 'Rejoin Ambush',
    subtitle: 'Heavy columns converge at the late choke—prime and detonate.',
    clearBonusGold: 85,
    dropsRunestone: false,
    hpMultiplier: 1.28,
    defenseMultiplier: 1.08,
    groups: [
      { lane: LaneId.BranchNorth, enemy: EnemyArchetype.IroncladOrc, count: 5, interval: 1.3, startDelay: 0.4 },
      { lane: LaneId.BranchSouth, enemy: EnemyArchetype.IroncladOrc, count: 5, interval: 1.3, startDelay: 0.9 },
      { lane: LaneId.BranchSouth, enemy: EnemyArchetype.Broodling, count: 8, interval: 0.7, startDelay: 1.8 },
    ],
  },
  {
    waveNumber: 6,
    title: 'Shaman & Cultist',
    subtitle: 'Dark Shamans and Wraith-Warded Cultists split down opposite arms.',
    clearBonusGold: 92,
    dropsRunestone: false,
    hpMultiplier: 1.38,
    defenseMultiplier: 1.1,
    groups: [
      { lane: LaneId.BranchNorth, enemy: EnemyArchetype.DarkShaman, count: 6, interval: 1.0, startDelay: 0.4 },
      { lane: LaneId.BranchSouth, enemy: EnemyArchetype.WraithWardedCultist, count: 6, interval: 1.1, startDelay: 0.8 },
    ],
  },
  {
    waveNumber: 7,
    title: 'Broodmother Swarm',
    subtitle: 'Brood Spiders & Wyverns test sustained AoE and anti-air.',
    clearBonusGold: 98,
    dropsRunestone: false,
    hpMultiplier: 1.48,
    defenseMultiplier: 1.12,
    groups: [
      { lane: LaneId.BranchAerial, enemy: EnemyArchetype.FellWyvern, count: 9, interval: 0.9, startDelay: 0.4 },
      { lane: LaneId.BranchNorth, enemy: EnemyArchetype.BroodSpider, count: 6, interval: 1.1, startDelay: 1.0 },
      { lane: LaneId.BranchSouth, enemy: EnemyArchetype.IroncladOrc, count: 6, interval: 1.2, startDelay: 1.4 },
    ],
  },
  {
    waveNumber: 8,
    title: 'North Siege Push',
    subtitle: 'An Armored Siege Troll lumbers down the North bends.',
    clearBonusGold: 108,
    dropsRunestone: true,
    hpMultiplier: 1.6,
    defenseMultiplier: 1.15,
    groups: [
      { lane: LaneId.BranchNorth, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 1, interval: 2.0, startDelay: 0.5 },
      { lane: LaneId.BranchSouth, enemy: EnemyArchetype.IroncladOrc, count: 8, interval: 1.05, startDelay: 1.0 },
      { lane: LaneId.BranchNorth, enemy: EnemyArchetype.WraithWardedCultist, count: 6, interval: 1.0, startDelay: 2.2 },
    ],
  },
  {
    waveNumber: 9,
    title: 'Twin-Lane Onslaught',
    subtitle: 'Relentless mixed pressure across both branches and the sky.',
    clearBonusGold: 115,
    dropsRunestone: false,
    hpMultiplier: 1.75,
    defenseMultiplier: 1.18,
    groups: [
      { lane: LaneId.BranchNorth, enemy: EnemyArchetype.BroodSpider, count: 7, interval: 0.85, startDelay: 0.3 },
      { lane: LaneId.BranchSouth, enemy: EnemyArchetype.DarkShaman, count: 8, interval: 0.85, startDelay: 0.7 },
      { lane: LaneId.BranchAerial, enemy: EnemyArchetype.FellWyvern, count: 8, interval: 0.85, startDelay: 1.5 },
    ],
  },
  {
    waveNumber: 10,
    title: 'Dual Siege Trolls',
    subtitle: 'One Siege Troll on each branch—stop them at the rejoin!',
    clearBonusGold: 125,
    dropsRunestone: false,
    hpMultiplier: 1.95,
    defenseMultiplier: 1.22,
    groups: [
      { lane: LaneId.BranchNorth, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 1, interval: 2.0, startDelay: 0.5 },
      { lane: LaneId.BranchSouth, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 1, interval: 2.0, startDelay: 1.2 },
      { lane: LaneId.BranchNorth, enemy: EnemyArchetype.IroncladOrc, count: 8, interval: 1.0, startDelay: 2.5 },
    ],
  },
  {
    waveNumber: 11,
    title: 'Converging Storm',
    subtitle: 'Every enemy type floods both arms before the final boss.',
    clearBonusGold: 135,
    dropsRunestone: false,
    hpMultiplier: 2.15,
    defenseMultiplier: 1.25,
    groups: [
      { lane: LaneId.BranchNorth, enemy: EnemyArchetype.WraithWardedCultist, count: 10, interval: 0.85, startDelay: 0.4 },
      { lane: LaneId.BranchSouth, enemy: EnemyArchetype.IroncladOrc, count: 10, interval: 0.9, startDelay: 0.8 },
      { lane: LaneId.BranchAerial, enemy: EnemyArchetype.FellWyvern, count: 10, interval: 0.8, startDelay: 1.2 },
    ],
  },
  {
    waveNumber: 12,
    title: 'Twin-Branch Overlord',
    subtitle: 'Three Siege Trolls and full escorts converge at the Citadel!',
    clearBonusGold: 155,
    dropsRunestone: true,
    hpMultiplier: 2.5,
    defenseMultiplier: 1.3,
    groups: [
      { lane: LaneId.BranchNorth, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 2, interval: 3.0, startDelay: 0.5 },
      { lane: LaneId.BranchSouth, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 1, interval: 2.0, startDelay: 1.5 },
      { lane: LaneId.BranchNorth, enemy: EnemyArchetype.DarkShaman, count: 9, interval: 0.8, startDelay: 2.5 },
      { lane: LaneId.BranchSouth, enemy: EnemyArchetype.WraithWardedCultist, count: 9, interval: 0.8, startDelay: 3.0 },
      { lane: LaneId.BranchAerial, enemy: EnemyArchetype.FellWyvern, count: 10, interval: 0.75, startDelay: 3.5 },
    ],
  },
];

export const THREEFOLD_BREACH_LANE_WAYPOINTS: Partial<Record<LaneId, Vec3Data[]>> = {
  [LaneId.BreachNorth]: [
    { x: -21.5, y: 0.15, z: -10.5 },
    { x: -14.5, y: 0.15, z: -10.5 },
    { x: -7.5, y: 0.15, z: -9.0 },
    { x: 1.0, y: 0.15, z: -5.2 },
    { x: 8.5, y: 0.15, z: 0.0 },
    { x: 13.5, y: 0.15, z: 0.0 },
    { x: 18.5, y: 0.15, z: 0.0 },
  ],
  [LaneId.BreachCenter]: [
    { x: -22.5, y: 0.15, z: 0.0 },
    { x: -15.0, y: 0.15, z: 0.0 },
    { x: -6.0, y: 0.15, z: 0.0 },
    { x: 2.0, y: 0.15, z: 0.0 },
    { x: 8.5, y: 0.15, z: 0.0 },
    { x: 13.5, y: 0.15, z: 0.0 },
    { x: 18.5, y: 0.15, z: 0.0 },
  ],
  [LaneId.BreachSouth]: [
    { x: -21.5, y: 0.15, z: 10.5 },
    { x: -14.5, y: 0.15, z: 10.5 },
    { x: -7.5, y: 0.15, z: 9.0 },
    { x: 1.0, y: 0.15, z: 5.2 },
    { x: 8.5, y: 0.15, z: 0.0 },
    { x: 13.5, y: 0.15, z: 0.0 },
    { x: 18.5, y: 0.15, z: 0.0 },
  ],
  [LaneId.BreachAerial]: [
    { x: -21.5, y: 4.4, z: -7.0 },
    { x: -8.0, y: 4.4, z: -2.5 },
    { x: 4.0, y: 4.4, z: 2.0 },
    { x: 18.5, y: 4.4, z: 0.0 },
  ],
};

// 16 Pads: North/Center/South breaches, Mid Funnel, (8.5, 0) PrimeJunction convergence, and East Citadel choke
const RAW_THREEFOLD_BREACH_PADS: Array<Omit<BuildPadConfig, 'adjacentPadIds'>> = [
  { id: 'F_N1', label: 'North Breach West', category: PadCategory.Standard, position: { x: -16.0, y: 0, z: -13.5 }, rangeBonusMultiplier: 1.0 },
  { id: 'F_N2', label: 'North Ridge Overlook', category: PadCategory.ElevatedOverlook, position: { x: -10.5, y: 0, z: -12.7 }, rangeBonusMultiplier: 1.06 },
  { id: 'F_N3', label: 'North-Center Saddle', category: PadCategory.Chokepoint, position: { x: -10.5, y: 0, z: -6.6 }, rangeBonusMultiplier: 1.0 },
  { id: 'F_N4', label: 'North Funnel Crest', category: PadCategory.ElevatedOverlook, position: { x: -4.5, y: 0, z: -11.4 }, rangeBonusMultiplier: 1.06 },
  { id: 'F_C1', label: 'Center Gate West', category: PadCategory.Standard, position: { x: -16.5, y: 0, z: 3.2 }, rangeBonusMultiplier: 1.0 },
  { id: 'F_C2', label: 'Center Bastion Mid', category: PadCategory.Chokepoint, position: { x: -11.2, y: 0, z: 3.4 }, rangeBonusMultiplier: 1.0 },
  { id: 'F_C3', label: 'Center Inner Flank', category: PadCategory.Chokepoint, position: { x: -5.6, y: 0, z: 3.8 }, rangeBonusMultiplier: 1.0 },
  { id: 'F_S1', label: 'South Breach West', category: PadCategory.Standard, position: { x: -16.0, y: 0, z: 13.5 }, rangeBonusMultiplier: 1.0 },
  { id: 'F_S2', label: 'South Ridge Overlook', category: PadCategory.ElevatedOverlook, position: { x: -10.5, y: 0, z: 12.7 }, rangeBonusMultiplier: 1.06 },
  { id: 'F_S3', label: 'South Funnel Crest', category: PadCategory.ElevatedOverlook, position: { x: -4.5, y: 0, z: 11.4 }, rangeBonusMultiplier: 1.06 },
  { id: 'F_M1', label: 'North Convergence Lip', category: PadCategory.Chokepoint, position: { x: 0.8, y: 0, z: -8.5 }, rangeBonusMultiplier: 1.0 },
  { id: 'F_M2', label: 'South Convergence Lip', category: PadCategory.Chokepoint, position: { x: 0.8, y: 0, z: 8.5 }, rangeBonusMultiplier: 1.0 },
  { id: 'F_J1', label: 'Convergence Bastion North', category: PadCategory.PrimeJunction, position: { x: 8.5, y: 0, z: -3.5 }, rangeBonusMultiplier: 1.06 },
  { id: 'F_J2', label: 'Convergence Bastion South', category: PadCategory.PrimeJunction, position: { x: 8.5, y: 0, z: 4.8 }, rangeBonusMultiplier: 1.06 },
  { id: 'F_E1', label: 'East Choke North', category: PadCategory.PrimeJunction, position: { x: 13.8, y: 0, z: -3.1 }, rangeBonusMultiplier: 1.04 },
  { id: 'F_E2', label: 'East Choke South', category: PadCategory.PrimeJunction, position: { x: 13.8, y: 0, z: 3.5 }, rangeBonusMultiplier: 1.04 },
];

export const THREEFOLD_BREACH_BUILD_PADS: BuildPadConfig[] = RAW_THREEFOLD_BREACH_PADS.map((pad) => {
  const adjacentPadIds = RAW_THREEFOLD_BREACH_PADS.filter((other) => {
    if (other.id === pad.id) return false;
    const dx = other.position.x - pad.position.x;
    const dz = other.position.z - pad.position.z;
    return Math.hypot(dx, dz) <= ADJACENCY_LINK_RADIUS;
  }).map((o) => o.id);
  return { ...pad, adjacentPadIds };
});
export const THREEFOLD_BREACH_BUILD_PAD_MAP: Record<string, BuildPadConfig> = Object.fromEntries(
  THREEFOLD_BREACH_BUILD_PADS.map((p) => [p.id, p]),
);

export const THREEFOLD_BREACH_WAVES: WaveConfig[] = [
  {
    waveNumber: 1,
    title: 'Threefold Vanguard',
    subtitle: 'Goblin Skirmishers probe all three Western breaches simultaneously.',
    clearBonusGold: 60,
    dropsRunestone: false,
    hpMultiplier: 1.0,
    defenseMultiplier: 1.0,
    groups: [
      { lane: LaneId.BreachNorth, enemy: EnemyArchetype.GoblinSkirmisher, count: 5, interval: 1.0, startDelay: 0.4 },
      { lane: LaneId.BreachCenter, enemy: EnemyArchetype.GoblinSkirmisher, count: 6, interval: 0.95, startDelay: 0.7 },
      { lane: LaneId.BreachSouth, enemy: EnemyArchetype.GoblinSkirmisher, count: 5, interval: 1.0, startDelay: 1.0 },
    ],
  },
  {
    waveNumber: 2,
    title: 'Scuttling Tide',
    subtitle: 'Fast Broodlings surge through all three lanes toward the convergence.',
    clearBonusGold: 66,
    dropsRunestone: false,
    hpMultiplier: 1.06,
    defenseMultiplier: 1.0,
    groups: [
      { lane: LaneId.BreachNorth, enemy: EnemyArchetype.Broodling, count: 6, interval: 0.85, startDelay: 0.3 },
      { lane: LaneId.BreachCenter, enemy: EnemyArchetype.Broodling, count: 8, interval: 0.75, startDelay: 0.6 },
      { lane: LaneId.BreachSouth, enemy: EnemyArchetype.Broodling, count: 6, interval: 0.85, startDelay: 0.9 },
    ],
  },
  {
    waveNumber: 3,
    title: 'Armored Advance',
    subtitle: 'Ironclad Orcs march down every breach—anchor the convergence bastion.',
    clearBonusGold: 74,
    dropsRunestone: false,
    hpMultiplier: 1.14,
    defenseMultiplier: 1.02,
    groups: [
      { lane: LaneId.BreachCenter, enemy: EnemyArchetype.IroncladOrc, count: 4, interval: 1.35, startDelay: 0.4 },
      { lane: LaneId.BreachNorth, enemy: EnemyArchetype.IroncladOrc, count: 3, interval: 1.45, startDelay: 0.9 },
      { lane: LaneId.BreachSouth, enemy: EnemyArchetype.IroncladOrc, count: 3, interval: 1.45, startDelay: 1.2 },
      { lane: LaneId.BreachCenter, enemy: EnemyArchetype.GoblinSkirmisher, count: 6, interval: 0.8, startDelay: 2.2 },
    ],
  },
  {
    waveNumber: 4,
    title: 'Cross-Breach Wyverns',
    subtitle: 'Fell Wyverns slice diagonally across the three breaches.',
    clearBonusGold: 82,
    dropsRunestone: true,
    hpMultiplier: 1.22,
    defenseMultiplier: 1.05,
    groups: [
      { lane: LaneId.BreachAerial, enemy: EnemyArchetype.FellWyvern, count: 8, interval: 1.0, startDelay: 0.4 },
      { lane: LaneId.BreachNorth, enemy: EnemyArchetype.GoblinSkirmisher, count: 6, interval: 0.8, startDelay: 1.0 },
      { lane: LaneId.BreachSouth, enemy: EnemyArchetype.GoblinSkirmisher, count: 6, interval: 0.8, startDelay: 1.3 },
    ],
  },
  {
    waveNumber: 5,
    title: 'Convergence Crush',
    subtitle: 'Heavy Orc columns meet at the East Bastion—stack primers and AoE.',
    clearBonusGold: 90,
    dropsRunestone: false,
    hpMultiplier: 1.32,
    defenseMultiplier: 1.08,
    groups: [
      { lane: LaneId.BreachNorth, enemy: EnemyArchetype.IroncladOrc, count: 4, interval: 1.3, startDelay: 0.4 },
      { lane: LaneId.BreachCenter, enemy: EnemyArchetype.IroncladOrc, count: 5, interval: 1.2, startDelay: 0.7 },
      { lane: LaneId.BreachSouth, enemy: EnemyArchetype.IroncladOrc, count: 4, interval: 1.3, startDelay: 1.0 },
      { lane: LaneId.BreachCenter, enemy: EnemyArchetype.Broodling, count: 8, interval: 0.65, startDelay: 2.0 },
    ],
  },
  {
    waveNumber: 6,
    title: 'Wards & Totems',
    subtitle: 'Dark Shamans and Wraith-Warded Cultists split across the three breaches.',
    clearBonusGold: 98,
    dropsRunestone: false,
    hpMultiplier: 1.44,
    defenseMultiplier: 1.12,
    groups: [
      { lane: LaneId.BreachCenter, enemy: EnemyArchetype.DarkShaman, count: 6, interval: 1.0, startDelay: 0.4 },
      { lane: LaneId.BreachNorth, enemy: EnemyArchetype.WraithWardedCultist, count: 5, interval: 1.05, startDelay: 0.8 },
      { lane: LaneId.BreachSouth, enemy: EnemyArchetype.WraithWardedCultist, count: 5, interval: 1.05, startDelay: 1.1 },
    ],
  },
  {
    waveNumber: 7,
    title: 'Brood & Wing',
    subtitle: 'Brood Spiders flank the outer breaches beneath a Wyvern assault.',
    clearBonusGold: 106,
    dropsRunestone: false,
    hpMultiplier: 1.56,
    defenseMultiplier: 1.15,
    groups: [
      { lane: LaneId.BreachAerial, enemy: EnemyArchetype.FellWyvern, count: 10, interval: 0.85, startDelay: 0.4 },
      { lane: LaneId.BreachNorth, enemy: EnemyArchetype.BroodSpider, count: 5, interval: 1.1, startDelay: 0.9 },
      { lane: LaneId.BreachSouth, enemy: EnemyArchetype.BroodSpider, count: 5, interval: 1.1, startDelay: 1.2 },
      { lane: LaneId.BreachCenter, enemy: EnemyArchetype.IroncladOrc, count: 5, interval: 1.15, startDelay: 1.8 },
    ],
  },
  {
    waveNumber: 8,
    title: 'Center Siege Ram',
    subtitle: 'An Armored Siege Troll charges the center breach with Shaman healing.',
    clearBonusGold: 116,
    dropsRunestone: true,
    hpMultiplier: 1.7,
    defenseMultiplier: 1.18,
    groups: [
      { lane: LaneId.BreachCenter, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 1, interval: 2.0, startDelay: 0.5 },
      { lane: LaneId.BreachCenter, enemy: EnemyArchetype.DarkShaman, count: 5, interval: 1.0, startDelay: 1.2 },
      { lane: LaneId.BreachNorth, enemy: EnemyArchetype.WraithWardedCultist, count: 6, interval: 0.95, startDelay: 1.6 },
      { lane: LaneId.BreachSouth, enemy: EnemyArchetype.IroncladOrc, count: 6, interval: 1.05, startDelay: 2.0 },
    ],
  },
  {
    waveNumber: 9,
    title: 'Threefold Tempest',
    subtitle: 'Simultaneous elite waves test anti-ward, anti-air, and armor shred.',
    clearBonusGold: 124,
    dropsRunestone: false,
    hpMultiplier: 1.88,
    defenseMultiplier: 1.2,
    groups: [
      { lane: LaneId.BreachNorth, enemy: EnemyArchetype.BroodSpider, count: 6, interval: 0.9, startDelay: 0.3 },
      { lane: LaneId.BreachCenter, enemy: EnemyArchetype.DarkShaman, count: 7, interval: 0.85, startDelay: 0.7 },
      { lane: LaneId.BreachSouth, enemy: EnemyArchetype.WraithWardedCultist, count: 7, interval: 0.9, startDelay: 1.0 },
      { lane: LaneId.BreachAerial, enemy: EnemyArchetype.FellWyvern, count: 9, interval: 0.8, startDelay: 1.5 },
    ],
  },
  {
    waveNumber: 10,
    title: 'Pincer Titans',
    subtitle: 'Armored Siege Trolls crush down both outer flanks toward the bastion.',
    clearBonusGold: 135,
    dropsRunestone: false,
    hpMultiplier: 2.08,
    defenseMultiplier: 1.24,
    groups: [
      { lane: LaneId.BreachNorth, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 1, interval: 2.0, startDelay: 0.5 },
      { lane: LaneId.BreachSouth, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 1, interval: 2.0, startDelay: 1.1 },
      { lane: LaneId.BreachCenter, enemy: EnemyArchetype.IroncladOrc, count: 8, interval: 0.95, startDelay: 2.0 },
      { lane: LaneId.BreachAerial, enemy: EnemyArchetype.FellWyvern, count: 8, interval: 0.85, startDelay: 2.5 },
    ],
  },
  {
    waveNumber: 11,
    title: 'Bastion Brink',
    subtitle: 'Relentless multi-lane legions ahead of the final Threefold assault.',
    clearBonusGold: 148,
    dropsRunestone: false,
    hpMultiplier: 2.3,
    defenseMultiplier: 1.28,
    groups: [
      { lane: LaneId.BreachNorth, enemy: EnemyArchetype.WraithWardedCultist, count: 9, interval: 0.85, startDelay: 0.4 },
      { lane: LaneId.BreachCenter, enemy: EnemyArchetype.IroncladOrc, count: 10, interval: 0.85, startDelay: 0.7 },
      { lane: LaneId.BreachSouth, enemy: EnemyArchetype.DarkShaman, count: 8, interval: 0.85, startDelay: 1.0 },
      { lane: LaneId.BreachCenter, enemy: EnemyArchetype.BroodSpider, count: 6, interval: 1.0, startDelay: 1.8 },
      { lane: LaneId.BreachAerial, enemy: EnemyArchetype.FellWyvern, count: 11, interval: 0.75, startDelay: 2.2 },
    ],
  },
  {
    waveNumber: 12,
    title: 'The Threefold Reckoning',
    subtitle: 'Four Siege Trolls and full warbands converge from all three breaches!',
    clearBonusGold: 175,
    dropsRunestone: true,
    hpMultiplier: 2.65,
    defenseMultiplier: 1.35,
    groups: [
      { lane: LaneId.BreachNorth, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 1, interval: 2.5, startDelay: 0.5 },
      { lane: LaneId.BreachCenter, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 2, interval: 3.2, startDelay: 1.0 },
      { lane: LaneId.BreachSouth, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 1, interval: 2.5, startDelay: 1.6 },
      { lane: LaneId.BreachCenter, enemy: EnemyArchetype.DarkShaman, count: 8, interval: 0.8, startDelay: 2.4 },
      { lane: LaneId.BreachNorth, enemy: EnemyArchetype.WraithWardedCultist, count: 8, interval: 0.85, startDelay: 2.8 },
      { lane: LaneId.BreachSouth, enemy: EnemyArchetype.WraithWardedCultist, count: 8, interval: 0.85, startDelay: 3.1 },
      { lane: LaneId.BreachAerial, enemy: EnemyArchetype.FellWyvern, count: 12, interval: 0.75, startDelay: 3.5 },
    ],
  },
];

// ==================== LEVEL 6: BARROW-BEND SWITCHBACKS ====================

export const BARROW_BEND_LANE_WAYPOINTS: Partial<Record<LaneId, Vec3Data[]>> = {
  [LaneId.BarrowBendGround]: [
    { x: -27, y: 0.15, z: 0 },
    { x: -22, y: 0.15, z: 0 },
    { x: -18, y: 0.15, z: -4 },
    { x: -14, y: 0.15, z: -7 },
    { x: -5, y: 0.15, z: -7 },
    { x: 0, y: 0.15, z: -6 },
    { x: 2, y: 0.15, z: -3 },
    { x: 0, y: 0.15, z: 0 },
    { x: -6, y: 0.15, z: 1 },
    { x: -14, y: 0.15, z: 1 },
    { x: -18, y: 0.15, z: 4 },
    { x: -16, y: 0.15, z: 8 },
    { x: -10, y: 0.15, z: 10 },
    { x: -3, y: 0.15, z: 10 },
    { x: 2, y: 0.15, z: 7 },
    { x: 6, y: 0.15, z: 5 },
    { x: 10, y: 0.15, z: 3 },
    { x: 12, y: 0.15, z: 0 },
    { x: 10, y: 0.15, z: -3 },
    { x: 8, y: 0.15, z: -5 },
    { x: 12, y: 0.15, z: -7 },
    { x: 17, y: 0.15, z: -7 },
    { x: 21, y: 0.15, z: -6 },
    { x: 23, y: 0.15, z: -3 },
    { x: 22, y: 0.15, z: 0 },
    { x: 19, y: 0.15, z: 3 },
    { x: 19, y: 0.15, z: 5 },
    { x: 23, y: 0.15, z: 7 },
    { x: 26, y: 0.15, z: 4 },
  ],
  [LaneId.BarrowBendAerial]: [
    { x: -27, y: 4.4, z: -11 },
    { x: -18, y: 4.6, z: -4 },
    { x: -8, y: 4.6, z: 5 },
    { x: 2, y: 4.8, z: -4 },
    { x: 11, y: 4.8, z: 5 },
    { x: 19, y: 4.6, z: -2 },
    { x: 26, y: 4.2, z: 4 },
  ],
};

const RAW_BARROW_BEND_PADS: Array<Omit<BuildPadConfig, 'adjacentPadIds'>> = [
  { id: 'BB_01', label: 'First Fold Interior', category: PadCategory.PrimeJunction, position: { x: -10, y: 0, z: -3 }, rangeBonusMultiplier: 1.08 },
  { id: 'BB_02', label: 'Ridge Fold Interior', category: PadCategory.PrimeJunction, position: { x: -10, y: 0, z: 5.5 }, rangeBonusMultiplier: 1.08 },
  { id: 'BB_03', label: 'Breach Flank', category: PadCategory.Standard, position: { x: -24, y: 0, z: -8 }, rangeBonusMultiplier: 1.0 },
  { id: 'BB_04', label: 'West Ridge Overlook', category: PadCategory.ElevatedOverlook, position: { x: -4, y: 0, z: -12 }, rangeBonusMultiplier: 1.12 },
  { id: 'BB_05', label: 'Granite Bend North', category: PadCategory.Chokepoint, position: { x: 9, y: 0, z: 10 }, rangeBonusMultiplier: 1.0 },
  { id: 'BB_06', label: 'Granite Bend South', category: PadCategory.Chokepoint, position: { x: 13, y: 0, z: 9 }, rangeBonusMultiplier: 1.0 },
  { id: 'BB_07', label: 'Lower Switchback', category: PadCategory.ElevatedOverlook, position: { x: 15, y: 0, z: -13 }, rangeBonusMultiplier: 1.12 },
  { id: 'BB_08', label: 'Outer South Flank', category: PadCategory.Standard, position: { x: 23, y: 0, z: -12 }, rangeBonusMultiplier: 1.0 },
  { id: 'BB_09', label: 'Keepward Overlook', category: PadCategory.ElevatedOverlook, position: { x: 27, y: 0, z: 11 }, rangeBonusMultiplier: 1.12 },
  { id: 'BB_10', label: 'North Breach Flank', category: PadCategory.Standard, position: { x: -24, y: 0, z: 8 }, rangeBonusMultiplier: 1.0 },
  { id: 'BB_11', label: 'West Terrace', category: PadCategory.Standard, position: { x: -28, y: 0, z: 13 }, rangeBonusMultiplier: 1.0 },
  { id: 'BB_12', label: 'East Crag Overlook', category: PadCategory.ElevatedOverlook, position: { x: 3, y: 0, z: -13 }, rangeBonusMultiplier: 1.12 },
  { id: 'BB_13', label: 'Outer Ridge Flank', category: PadCategory.Standard, position: { x: -14, y: 0, z: -13 }, rangeBonusMultiplier: 1.0 },
];

export const BARROW_BEND_BUILD_PADS: BuildPadConfig[] = RAW_BARROW_BEND_PADS.map((pad) => {
  const adjacentPadIds = RAW_BARROW_BEND_PADS.filter((other) => {
    if (other.id === pad.id) return false;
    const dx = other.position.x - pad.position.x;
    const dz = other.position.z - pad.position.z;
    return Math.hypot(dx, dz) <= ADJACENCY_LINK_RADIUS;
  }).map((other) => other.id);
  return { ...pad, adjacentPadIds };
});

export const BARROW_BEND_BUILD_PAD_MAP: Record<string, BuildPadConfig> = Object.fromEntries(
  BARROW_BEND_BUILD_PADS.map((pad) => [pad.id, pad]),
);

export const BARROW_BEND_WAVES: WaveConfig[] = [
  {
    waveNumber: 1, title: 'Breach-Side Scouts', subtitle: 'Goblin scouts probe the outer flank before the first fold.',
    clearBonusGold: 72, dropsRunestone: false, hpMultiplier: 1.08, defenseMultiplier: 1.02,
    groups: [{ lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.GoblinSkirmisher, count: 10, interval: 0.82, startDelay: 0.4 }],
  },
  {
    waveNumber: 2, title: 'Burrow-Ridge Brood', subtitle: 'Broodlings race the parallel switchback legs.',
    clearBonusGold: 78, dropsRunestone: false, hpMultiplier: 1.14, defenseMultiplier: 1.03,
    groups: [{ lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.Broodling, count: 16, interval: 0.58, startDelay: 0.3 }],
  },
  {
    waveNumber: 3, title: 'Ironclad Fold', subtitle: 'Armored Orcs press the first interior crossfire; invest in primers.',
    clearBonusGold: 86, dropsRunestone: false, hpMultiplier: 1.22, defenseMultiplier: 1.08,
    groups: [
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.IroncladOrc, count: 6, interval: 1.05, startDelay: 0.5 },
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.GoblinSkirmisher, count: 8, interval: 0.62, startDelay: 1.7 },
    ],
  },
  {
    waveNumber: 4, title: 'Warded Lanterns', subtitle: 'Wraith-Warded Cultists demand a deliberate primer-and-detonator cycle.',
    clearBonusGold: 92, dropsRunestone: true, hpMultiplier: 1.3, defenseMultiplier: 1.1,
    groups: [
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.WraithWardedCultist, count: 8, interval: 0.9, startDelay: 0.4 },
      { lane: LaneId.BarrowBendAerial, enemy: EnemyArchetype.FellWyvern, count: 5, interval: 1.05, startDelay: 1.1 },
    ],
  },
  {
    waveNumber: 5, title: 'S-Curve Ambush', subtitle: 'Shamans ward an Ironclad column around the granite outcrop.',
    clearBonusGold: 100, dropsRunestone: false, hpMultiplier: 1.4, defenseMultiplier: 1.12,
    groups: [
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.DarkShaman, count: 5, interval: 1.1, startDelay: 0.4 },
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.IroncladOrc, count: 8, interval: 0.9, startDelay: 1.2 },
    ],
  },
  {
    waveNumber: 6, title: 'Switchback Skies', subtitle: 'Wyverns cross the ridge while armored raiders fill both folds.',
    clearBonusGold: 108, dropsRunestone: false, hpMultiplier: 1.5, defenseMultiplier: 1.15,
    groups: [
      { lane: LaneId.BarrowBendAerial, enemy: EnemyArchetype.FellWyvern, count: 9, interval: 0.78, startDelay: 0.4 },
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.IroncladOrc, count: 8, interval: 0.9, startDelay: 0.8 },
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.BroodSpider, count: 5, interval: 1.0, startDelay: 2.1 },
    ],
  },
  {
    waveNumber: 7, title: 'Crag-Ward Host', subtitle: 'Warded troops and a fast brood rush split pressure between early coverage and the S-curve.',
    clearBonusGold: 116, dropsRunestone: false, hpMultiplier: 1.62, defenseMultiplier: 1.18,
    groups: [
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.WraithWardedCultist, count: 9, interval: 0.82, startDelay: 0.4 },
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.Broodling, count: 12, interval: 0.55, startDelay: 1.2 },
      { lane: LaneId.BarrowBendAerial, enemy: EnemyArchetype.FellWyvern, count: 6, interval: 0.9, startDelay: 2.0 },
    ],
  },
  {
    waveNumber: 8, title: 'Ironclad Siege Column', subtitle: 'A Siege Troll leads an armored push through the compound bend.',
    clearBonusGold: 126, dropsRunestone: true, hpMultiplier: 1.78, defenseMultiplier: 1.2,
    groups: [
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 1, interval: 2.0, startDelay: 0.5 },
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.IroncladOrc, count: 10, interval: 0.8, startDelay: 1.3 },
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.WraithWardedCultist, count: 6, interval: 0.9, startDelay: 2.4 },
    ],
  },
  {
    waveNumber: 9, title: 'The Long Fold', subtitle: 'A dense mixed host tests overlap, upgrades, and aerial coverage.',
    clearBonusGold: 136, dropsRunestone: false, hpMultiplier: 1.95, defenseMultiplier: 1.22,
    groups: [
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.BroodSpider, count: 9, interval: 0.75, startDelay: 0.3 },
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.DarkShaman, count: 7, interval: 0.85, startDelay: 0.9 },
      { lane: LaneId.BarrowBendAerial, enemy: EnemyArchetype.FellWyvern, count: 9, interval: 0.72, startDelay: 1.4 },
    ],
  },
  {
    waveNumber: 10, title: 'Two-Front Breaker', subtitle: 'Two Siege Trolls force a kill-box before the short Keep approach.',
    clearBonusGold: 148, dropsRunestone: false, hpMultiplier: 2.12, defenseMultiplier: 1.25,
    groups: [
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 2, interval: 3.0, startDelay: 0.5 },
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.IroncladOrc, count: 10, interval: 0.78, startDelay: 1.3 },
      { lane: LaneId.BarrowBendAerial, enemy: EnemyArchetype.FellWyvern, count: 8, interval: 0.8, startDelay: 2.1 },
    ],
  },
  {
    waveNumber: 11, title: 'Barrow-Bend Host', subtitle: 'Warded cultists, shamans, and wyverns screen the final armored column.',
    clearBonusGold: 160, dropsRunestone: false, hpMultiplier: 2.34, defenseMultiplier: 1.28,
    groups: [
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.WraithWardedCultist, count: 11, interval: 0.72, startDelay: 0.4 },
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.DarkShaman, count: 8, interval: 0.78, startDelay: 1.0 },
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.IroncladOrc, count: 12, interval: 0.7, startDelay: 1.8 },
      { lane: LaneId.BarrowBendAerial, enemy: EnemyArchetype.FellWyvern, count: 10, interval: 0.68, startDelay: 2.2 },
    ],
  },
  {
    waveNumber: 12, title: 'The Barrow-Bend Warlord', subtitle: 'Siege Trolls and full warbands surge through every bend to the Keep.',
    clearBonusGold: 190, dropsRunestone: true, hpMultiplier: 2.72, defenseMultiplier: 1.34,
    groups: [
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.ArmoredSiegeTroll, count: 2, interval: 3.0, startDelay: 0.5 },
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.DarkShaman, count: 8, interval: 0.72, startDelay: 1.4 },
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.WraithWardedCultist, count: 10, interval: 0.7, startDelay: 2.1 },
      { lane: LaneId.BarrowBendGround, enemy: EnemyArchetype.IroncladOrc, count: 14, interval: 0.62, startDelay: 2.8 },
      { lane: LaneId.BarrowBendAerial, enemy: EnemyArchetype.FellWyvern, count: 12, interval: 0.62, startDelay: 3.2 },
    ],
  },
];

export const LEVEL_CONFIGS: Record<LevelId, LevelConfig> = {
  [LevelId.IronhornPass]: {
    id: LevelId.IronhornPass,
    number: 1,
    name: 'Ironhorn Pass',
    shortLabel: 'Level 1: Ironhorn Pass',
    subtitle: 'Highland ravine with hairpin choke, North Crag flank, and elevated overlooks.',
    lanes: LANE_WAYPOINTS,
    laneLabels: {
      [LaneId.PrimaryGround]: 'West Ravine',
      [LaneId.NorthFlank]: 'North Crag',
      [LaneId.AerialCorridor]: 'Aerial',
    },
    pads: BUILD_PADS,
    padMap: BUILD_PAD_MAP,
    waves: CAMPAIGN_WAVES,
    victoryMessage: 'The Armored Siege Troll has fallen before the East Citadel Gate.',
    nextLevelId: LevelId.ShatteredCauseway,
    bgHex: 0x111622,
    fogHex: 0x111622,
    fogDensity: 0.0115,
  },
  [LevelId.ShatteredCauseway]: {
    id: LevelId.ShatteredCauseway,
    number: 2,
    name: 'Shattered Causeway',
    shortLabel: 'Level 2: Shattered Causeway',
    subtitle: 'Suspended stone causeways over a glowing chasm with 14 scarcity build pads.',
    mechanicTag: 'Unstable Bridge: +15% Enemy Speed on Central Island',
    lanes: CAUSEWAY_LANE_WAYPOINTS,
    laneLabels: {
      [LaneId.CausewayNWtoNE]: 'NW → NE Gate',
      [LaneId.CausewayNWtoSE]: 'NW → SE Gate',
      [LaneId.CausewaySWtoSE]: 'SW → SE Gate',
      [LaneId.CausewaySWtoNE]: 'SW → NE Gate',
      [LaneId.CausewayAerial]: 'Chasm Aerial',
    },
    pads: CAUSEWAY_BUILD_PADS,
    padMap: CAUSEWAY_BUILD_PAD_MAP,
    waves: CAUSEWAY_WAVES,
    victoryMessage: 'Both Twin Siege Wardens have been cast into the Shattered Causeway chasm!',
    nextLevelId: LevelId.SplitMergeChoke,
    speedZone: {
      label: 'Unstable Bridge',
      minX: -5.4,
      maxX: 5.4,
      minZ: -3.4,
      maxZ: 3.4,
      speedMultiplier: 1.15,
    },
    bgHex: 0x080b13,
    fogHex: 0x080b13,
    fogDensity: 0.0125,
  },
  [LevelId.SplitMergeChoke]: {
    id: LevelId.SplitMergeChoke,
    number: 3,
    name: 'Split-to-Merge Choke',
    shortLabel: 'Level 3: Split-to-Merge Choke',
    subtitle: 'Two distant entry lanes converge into a shared killing corridor before the East Gate.',
    mechanicTag: 'Split-Lane Pressure → Converged Combo Kill-Box',
    lanes: SPLIT_MERGE_LANE_WAYPOINTS,
    laneLabels: {
      [LaneId.ChokeNorthEntry]: 'North Approach → Merge',
      [LaneId.ChokeSouthEntry]: 'South Approach → Merge',
      [LaneId.ChokeAerial]: 'Highland Aerial',
    },
    pads: SPLIT_MERGE_BUILD_PADS,
    padMap: SPLIT_MERGE_BUILD_PAD_MAP,
    waves: SPLIT_MERGE_WAVES,
    victoryMessage: 'The Split-to-Merge Warlord has been shattered in the converged kill-box!',
    bgHex: 0x0d151c,
    fogHex: 0x0d151c,
    fogDensity: 0.0105,
  },
  [LevelId.TwinBranchRejoin]: {
    id: LevelId.TwinBranchRejoin,
    number: 4,
    name: 'Twin-Branch Rejoin',
    shortLabel: 'Level 4: Twin-Branch Rejoin',
    subtitle: 'Early split into two winding mid-map branches that rejoin at a late Citadel choke.',
    mechanicTag: 'Early Split → Winding Branches → Late Rejoin Choke',
    lanes: TWIN_BRANCH_LANE_WAYPOINTS,
    laneLabels: {
      [LaneId.BranchNorth]: 'North Branch',
      [LaneId.BranchSouth]: 'South Branch',
      [LaneId.BranchAerial]: 'Crosswind Aerial',
    },
    pads: TWIN_BRANCH_BUILD_PADS,
    padMap: TWIN_BRANCH_BUILD_PAD_MAP,
    waves: TWIN_BRANCH_WAVES,
    victoryMessage: 'The Twin-Branch Overlord has been crushed at the Citadel rejoin!',
    nextLevelId: LevelId.ThreefoldBreach,
    bgHex: 0x10131e,
    fogHex: 0x10131e,
    fogDensity: 0.0105,
  },
  [LevelId.ThreefoldBreach]: {
    id: LevelId.ThreefoldBreach,
    number: 5,
    name: 'The Threefold Breach',
    shortLabel: 'Level 5: The Threefold Breach',
    subtitle: 'Three simultaneous Western breaches funneling into an East Convergence Bastion.',
    mechanicTag: 'Threefold Breach → Convergence Bastion',
    lanes: THREEFOLD_BREACH_LANE_WAYPOINTS,
    laneLabels: {
      [LaneId.BreachNorth]: 'North Breach',
      [LaneId.BreachCenter]: 'Center Breach',
      [LaneId.BreachSouth]: 'South Breach',
      [LaneId.BreachAerial]: 'Cross-Breach Aerial',
    },
    pads: THREEFOLD_BREACH_BUILD_PADS,
    padMap: THREEFOLD_BREACH_BUILD_PAD_MAP,
    waves: THREEFOLD_BREACH_WAVES,
    victoryMessage: 'The Threefold Siege has been broken at the Convergence Bastion!',
    nextLevelId: LevelId.BarrowBendSwitchbacks,
    bgHex: 0x10141c,
    fogHex: 0x10141c,
    fogDensity: 0.0105,
  },
  [LevelId.BarrowBendSwitchbacks]: {
    id: LevelId.BarrowBendSwitchbacks,
    number: 6,
    name: 'Barrow-Bend Switchbacks',
    shortLabel: 'Level 6: Barrow-Bend Switchbacks',
    subtitle: 'A breach-side double fold winds past Hill-Burrows, granite crags, and the Keep hairpin.',
    mechanicTag: 'Double Switchback → Compound S-Curve → Keep Hairpin',
    lanes: BARROW_BEND_LANE_WAYPOINTS,
    laneLabels: {
      [LaneId.BarrowBendGround]: 'Barrow-Bend Road',
      [LaneId.BarrowBendAerial]: 'Ridge Crosswind',
    },
    pads: BARROW_BEND_BUILD_PADS,
    padMap: BARROW_BEND_BUILD_PAD_MAP,
    waves: BARROW_BEND_WAVES,
    startingGold: 225,
    victoryMessage: 'The Barrow-Bend Warlord has fallen before the Keep gatehouse!',
    bgHex: 0x111713,
    fogHex: 0x111713,
    fogDensity: 0.0095,
  },
};

export const LEVEL_ORDER: LevelId[] = [
  LevelId.IronhornPass,
  LevelId.ShatteredCauseway,
  LevelId.SplitMergeChoke,
  LevelId.TwinBranchRejoin,
  LevelId.ThreefoldBreach,
  LevelId.BarrowBendSwitchbacks,
];

export function getLevelConfig(levelId: LevelId): LevelConfig {
  return LEVEL_CONFIGS[levelId] ?? LEVEL_CONFIGS[LevelId.IronhornPass];
}

export function getWaveConfig(
  waveNumber: number,
  levelId: LevelId = LevelId.IronhornPass,
): WaveConfig {
  const lvl = getLevelConfig(levelId);
  if (waveNumber >= 1 && waveNumber <= lvl.waves.length) {
    return lvl.waves[waveNumber - 1];
  }
  // Procedural Endless Mode wave scaling (~13% exponential HP per wave past Wave 12)
  const extra = waveNumber - lvl.waves.length;
  const hpMult = Number((2.88 * Math.pow(1.13, extra)).toFixed(2));
  const isBossWave = waveNumber % 4 === 0;
  const isCauseway = levelId === LevelId.ShatteredCauseway;
  const isSplitMerge = levelId === LevelId.SplitMergeChoke;
  const isTwinBranch = levelId === LevelId.TwinBranchRejoin;
  const isThreefold = levelId === LevelId.ThreefoldBreach;
  const isBarrowBend = levelId === LevelId.BarrowBendSwitchbacks;

  const mainLane = isBarrowBend
    ? LaneId.BarrowBendGround
    : isThreefold
    ? LaneId.BreachCenter
    : isTwinBranch
      ? LaneId.BranchNorth
      : isSplitMerge
        ? LaneId.ChokeNorthEntry
        : isCauseway
          ? LaneId.CausewayNWtoNE
          : LaneId.PrimaryGround;
  const flankLane = isBarrowBend
    ? LaneId.BarrowBendGround
    : isThreefold
    ? LaneId.BreachNorth
    : isTwinBranch
      ? LaneId.BranchSouth
      : isSplitMerge
        ? LaneId.ChokeSouthEntry
        : isCauseway
          ? LaneId.CausewaySWtoSE
          : LaneId.NorthFlank;
  const southLane = isBarrowBend ? LaneId.BarrowBendGround : isThreefold ? LaneId.BreachSouth : flankLane;
  const airLane = isBarrowBend
    ? LaneId.BarrowBendAerial
    : isThreefold
    ? LaneId.BreachAerial
    : isTwinBranch
      ? LaneId.BranchAerial
      : isSplitMerge
        ? LaneId.ChokeAerial
        : isCauseway
          ? LaneId.CausewayAerial
          : LaneId.AerialCorridor;

  return {
    waveNumber,
    title: isBossWave ? `Endless Siege Lord #${waveNumber}` : `Endless Onslaught #${waveNumber}`,
    subtitle: isBossWave
      ? 'Endless Boss & multi-lane escort!'
      : 'Escalating multi-lane horde with air & elite support.',
    clearBonusGold: Math.round((110 + extra * 12) * 0.75),
    dropsRunestone: waveNumber % 3 === 0,
    hpMultiplier: hpMult,
    defenseMultiplier: 1.2,
    groups: [
      ...(isBossWave
        ? [
            {
              enemy: EnemyArchetype.ArmoredSiegeTroll,
              lane: mainLane,
              count: 1 + Math.floor(extra / 8),
              interval: 4.0,
              startDelay: 0.5,
            },
          ]
        : []),
      {
        enemy: EnemyArchetype.IroncladOrc,
        lane: mainLane,
        count: 8 + Math.min(12, extra),
        interval: 0.85,
        startDelay: 0,
      },
      {
        enemy: EnemyArchetype.WraithWardedCultist,
        lane: flankLane,
        count: 6 + Math.min(10, extra),
        interval: 1.1,
        startDelay: 1.5,
      },
      {
        enemy: EnemyArchetype.DarkShaman,
        lane: mainLane,
        count: 3 + Math.min(6, Math.floor(extra / 2)),
        interval: 2.0,
        startDelay: 2.5,
      },
      {
        enemy: EnemyArchetype.FellWyvern,
        lane: airLane,
        count: 6 + Math.min(10, extra),
        interval: 1.0,
        startDelay: 3.0,
      },
      {
        enemy: EnemyArchetype.BroodSpider,
        lane: southLane,
        count: 5 + Math.min(8, extra),
        interval: 1.2,
        startDelay: 5.0,
      },
    ],
  };
}

export function computeWaveTotalHp(wave: WaveConfig): number {
  let total = 0;
  for (const g of wave.groups) {
    const cfg = ENEMY_CONFIGS[g.enemy];
    const unitHp = cfg.maxHp * wave.hpMultiplier + cfg.maxWard * wave.hpMultiplier * wave.defenseMultiplier;
    total += unitHp * g.count;
    if (cfg.splitsOnDeath) {
      total += ENEMY_CONFIGS[EnemyArchetype.Broodling].maxHp * wave.hpMultiplier * 3 * g.count;
    }
  }
  return Math.round(total);
}

export function computeWaveTotalBounty(wave: WaveConfig): number {
  let total = wave.clearBonusGold;
  for (const g of wave.groups) {
    const cfg = ENEMY_CONFIGS[g.enemy];
    total += cfg.bountyGold * g.count;
    if (cfg.splitsOnDeath) {
      total += ENEMY_CONFIGS[EnemyArchetype.Broodling].bountyGold * 3 * g.count;
    }
  }
  return total;
}
