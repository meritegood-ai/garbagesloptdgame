export enum LevelId {
  IronhornPass = 'ironhorn-pass',
  ShatteredCauseway = 'shattered-causeway',
  SplitMergeChoke = 'split-merge-choke',
  TwinBranchRejoin = 'twin-branch-rejoin',
  ThreefoldBreach = 'threefold-breach',
  BarrowBendSwitchbacks = 'barrow-bend-switchbacks',
}

export enum TowerArchetype {
  ElvenWatchtower = 'ElvenWatchtower',
  FrostRuneCairn = 'FrostRuneCairn',
  DwarvenTrebuchet = 'DwarvenTrebuchet',
  IronwoodBallista = 'IronwoodBallista',
  WizardsBeacon = 'WizardsBeacon',
}

export enum TowerBranch {
  None = 'None',
  PathA = 'PathA',
  PathB = 'PathB',
}

export enum TargetingPriority {
  First = 'First',
  Last = 'Last',
  Strongest = 'Strongest',
  Weakest = 'Weakest',
  Closest = 'Closest',
  HighestArmor = 'HighestArmor',
  SpecialWarded = 'SpecialWarded',
}

export enum EnemyArchetype {
  GoblinSkirmisher = 'GoblinSkirmisher',
  IroncladOrc = 'IroncladOrc',
  WraithWardedCultist = 'WraithWardedCultist',
  FellWyvern = 'FellWyvern',
  BroodSpider = 'BroodSpider',
  Broodling = 'Broodling',
  DarkShaman = 'DarkShaman',
  ArmoredSiegeTroll = 'ArmoredSiegeTroll',
}

export enum LaneId {
  PrimaryGround = 'PrimaryGround',
  NorthFlank = 'NorthFlank',
  AerialCorridor = 'AerialCorridor',
  CausewayNWtoNE = 'CausewayNWtoNE',
  CausewayNWtoSE = 'CausewayNWtoSE',
  CausewaySWtoSE = 'CausewaySWtoSE',
  CausewaySWtoNE = 'CausewaySWtoNE',
  CausewayAerial = 'CausewayAerial',
  ChokeNorthEntry = 'ChokeNorthEntry',
  ChokeSouthEntry = 'ChokeSouthEntry',
  ChokeAerial = 'ChokeAerial',
  BranchNorth = 'BranchNorth',
  BranchSouth = 'BranchSouth',
  BranchAerial = 'BranchAerial',
  BreachNorth = 'BreachNorth',
  BreachCenter = 'BreachCenter',
  BreachSouth = 'BreachSouth',
  BreachAerial = 'BreachAerial',
  BarrowBendGround = 'BarrowBendGround',
  BarrowBendAerial = 'BarrowBendAerial',
}

export enum PadCategory {
  PrimeJunction = 'PrimeJunction',
  Chokepoint = 'Chokepoint',
  ElevatedOverlook = 'ElevatedOverlook',
  Standard = 'Standard',
}

export enum ComboType {
  Shatter = 'Shatter',
  StormBreak = 'StormBreak',
  FrostfireBurst = 'FrostfireBurst',
  ArmorCrush = 'ArmorCrush',
}

export enum RunestoneId {
  FrostEtchedRune = 'FrostEtchedRune',
  CatalystGem = 'CatalystGem',
  SunderRune = 'SunderRune',
  PlunderSigil = 'PlunderSigil',
  FarSightCrystal = 'FarSightCrystal',
}

export enum GamePhase {
  Planning = 'Planning',
  Combat = 'Combat',
  Victory = 'Victory',
  Defeat = 'Defeat',
}

export interface Vec3Data {
  x: number;
  y: number;
  z: number;
}

export interface BuildPadConfig {
  id: string;
  label: string;
  category: PadCategory;
  position: Vec3Data;
  rangeBonusMultiplier: number; // 1.15 for ElevatedOverlook, 1.0 otherwise
  adjacentPadIds: string[];
}

export interface TowerTierStats {
  name: string;
  cost: number; // incremental upgrade/build cost
  damage: number;
  attacksPerSecond: number;
  range: number;
  splashRadius: number;
  chainCount: number;
  auraRadius: number;
  auraFireRateBonus: number;
  auraComboBonus: number;
  description: string;
  effectTag: string;
}

export type ComboRoleBadge = 'PRIMER' | 'DETONATOR' | 'SUPPORT' | 'PRIMER / DETONATOR';

export interface TowerConfig {
  archetype: TowerArchetype;
  displayName: string;
  roleTag: string;
  comboRole?: ComboRoleBadge;
  canHitAir: boolean;
  canHitGround: boolean;
  defaultPriority: TargetingPriority;
  colorHex: string;
  accentHex: string;
  tier1: TowerTierStats;
  tier2: TowerTierStats;
  tier3A: TowerTierStats;
  tier3B: TowerTierStats;
}

export interface EnemyConfig {
  archetype: EnemyArchetype;
  displayName: string;
  archetypeTag: string;
  maxHp: number;
  flatArmor: number;
  percentArmor: number; // 0..0.75
  maxWard: number;
  wardRegenPerSec: number;
  speed: number;
  bountyGold: number;
  livesDamage: number;
  isAir: boolean;
  isElite: boolean;
  isBoss: boolean;
  healsNearby: boolean;
  splitsOnDeath: boolean;
  colorHex: string;
  accentHex: string;
  scale: number;
  traitSummary: string;
}

export interface WaveSpawnGroup {
  enemy: EnemyArchetype;
  lane: LaneId;
  count: number;
  interval: number;
  startDelay: number;
}

export interface WaveConfig {
  waveNumber: number;
  title: string;
  subtitle: string;
  groups: WaveSpawnGroup[];
  clearBonusGold: number;
  dropsRunestone: boolean;
  hpMultiplier: number;
  defenseMultiplier: number;
}

export interface SpeedZoneConfig {
  label: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  speedMultiplier: number;
}

export interface LevelConfig {
  id: LevelId;
  number: number;
  name: string;
  shortLabel: string;
  subtitle: string;
  mechanicTag?: string;
  lanes: Partial<Record<LaneId, Vec3Data[]>>;
  laneLabels: Partial<Record<LaneId, string>>;
  pads: BuildPadConfig[];
  padMap: Record<string, BuildPadConfig>;
  waves: WaveConfig[];
  startingGold?: number;
  victoryMessage: string;
  nextLevelId?: LevelId;
  speedZone?: SpeedZoneConfig;
  bgHex: number;
  fogHex: number;
  fogDensity: number;
}

export interface RunestoneConfig {
  id: RunestoneId;
  name: string;
  shortTag: string;
  comboRole?: ComboRoleBadge;
  description: string;
  colorHex: string;
}

export interface StatusEffectsState {
  chillTimer: number;
  chillStrength: number; // e.g., 0.35 or 0.40
  brittleBonus: number; // 0 or 0.25
  burnTimer: number;
  burnDps: number;
  burnSourceTowerId: string | null;
  sunderStacks: number;
  sunderTimer: number;
  joltTimer: number;
  stunTimer: number;
}

export interface ActiveStatusDetail {
  type: 'Chill' | 'Burn' | 'Sunder' | 'Jolt' | 'Stun';
  remainingSec: number;
  stacks?: number;
}

export interface EnemyInspectSnapshot {
  id: number;
  archetype: EnemyArchetype;
  displayName: string;
  archetypeTag: string;
  hp: number;
  maxHp: number;
  ward: number;
  maxWard: number;
  flatArmor: number;
  effectiveFlatArmor: number;
  percentArmor: number;
  speed: number;
  effectiveSpeed: number;
  bountyGold: number;
  livesDamage: number;
  isAir: boolean;
  isBoss: boolean;
  bossPhase?: 'Ironclad' | 'DarkWarded';
  traitSummary: string;
  accentHex: string;
  statuses: ActiveStatusDetail[];
}

export interface HoveredEnemyTooltip extends EnemyInspectSnapshot {
  cursorX: number;
  cursorY: number;
}

export interface HoveredTowerTooltip {
  id: string;
  padId: string;
  padLabel: string;
  displayName: string;
  tierLabel: string;
  accentHex: string;
  roleBadge: ComboRoleBadge;
  secondaryRoleBadge?: ComboRoleBadge;
  effectiveDamage: number;
  effectiveAps: number;
  effectiveRange: number;
  effectiveDps: number;
  auraFireRateBuff: number;
  auraComboBuff: number;
  auraGrantedLabel?: string;
  priorityLabel: string;
  socketedRunestoneName: string | null;
  socketedRunestoneSummary: string | null;
  socketedRunestoneColor: string | null;
  damageDealt: number;
  kills: number;
  comboTriggers: number;
  isSelected: boolean;
  cursorX: number;
  cursorY: number;
}

export interface TowerInstanceState {
  id: string;
  padId: string;
  archetype: TowerArchetype;
  tier: 1 | 2 | 3;
  branch: TowerBranch;
  priority: TargetingPriority;
  socketedRunestone: RunestoneId | null;
  totalInvestedGold: number;
  builtDuringPreWave: boolean;
  damageDealt: number;
  overkillDamage: number;
  kills: number;
  comboTriggers: number;
  hitCounter: number;
  // Computed live stats
  effectiveDamage: number;
  effectiveAps: number;
  effectiveRange: number;
  effectiveSplash: number;
  auraFireRateBuff: number;
  auraComboBuff: number;
}

export interface FloatingTextEvent {
  id: number;
  text: string;
  color: string;
  worldPos: Vec3Data;
  isCombo: boolean;
  age: number;
  duration: number;
}

export interface HudEnemyOverlay {
  id: number;
  screenX: number;
  screenY: number;
  hpRatio: number;
  wardRatio: number;
  hasWard: boolean;
  isBoss: boolean;
  bossPhase?: 'Ironclad' | 'DarkWarded';
  statuses: Array<'Chill' | 'Burn' | 'Sunder' | 'Jolt' | 'Stun'>;
  sunderStacks: number;
}

export interface TelemetryTowerRow {
  id: string;
  padLabel: string;
  name: string;
  tierLabel: string;
  investedGold: number;
  damageDealt: number;
  dpg: number;
  overkillPct: number;
  kills: number;
  comboTriggers: number;
}

export interface GameHudSnapshot {
  levelId: LevelId;
  phase: GamePhase;
  lives: number;
  maxLives: number;
  gold: number;
  waveNumber: number;
  totalWaves: number;
  isEndless: boolean;
  isPaused: boolean;
  timeScale: 1 | 2 | 3;
  autoWave: boolean;
  preWaveTimer: number;
  canCallEarly: boolean;
  earlyCallBonus: number;
  comboKills: number;
  totalComboTriggers: number;
  crossfireTriggers: number;
  earlyCallBonusEarned: number;
  totalDamageDealt: number;
  totalOverkillDamage: number;
  cumulativeGoldEarned: number;
  currentWaveTotalHp: number;
  activeEnemiesCount: number;
  selectedPadId: string | null;
  hoveredPadId: string | null;
  pinnedEnemy: EnemyInspectSnapshot | null;
  previewArchetype: TowerArchetype | null;
  towers: Record<string, TowerInstanceState>;
  ownedRunestones: RunestoneId[];
  pendingDraft: RunestoneId[] | null;
  perf?: {
    fps: number;
    frameTimeMs: number;
    calls: number;
    triangles: number;
    geometries: number;
    textures: number;
    dpr: number;
    preset: string;
    skin: string;
  };
  telemetryRows: TelemetryTowerRow[];
  soundMuted: boolean;
  bannerMessage: string | null;
}

export interface TelemetryCheckpoint {
  wave: number;
  fps: number;
  frameTimeMs: number;
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  lives: number;
  gold: number;
  occupiedPads: number;
  totalPads: number;
  padFillPct: number;
  overkillPct: number;
  comboKills: number;
  comboTriggers: number;
  activeEnemies: number;
  towerCount: number;
  maxFrameTimeMs?: number;
  minFps?: number;
}
