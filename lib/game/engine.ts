import * as THREE from 'three';
import {
  BLOOM_RADIUS_PIXELS,
  BLOOM_STRENGTH,
  BLOOM_THRESHOLD,
  ENV_INTENSITY,
  FOG_DENSITY_SCALE,
  HEMI_INTENSITY,
  KEY_LIGHT_INTENSITY,
  PBR_TEX_SIZE,
  QUALITY_PRESETS,
  QualityPreset,
  SHADOW_BIAS,
  SHADOW_FRUSTUM,
  SHADOW_NORMAL_BIAS,
  TONE_MAPPING_EXPOSURE,
} from './graphicsConfig';
import { disposePbrCache, getTolkienPbrMaterials } from './pbrMaterialFactory';
import { EnemyInstancedRenderer, EnemyRenderSample } from './enemyInstancedRenderer';
import { TowerInstancedRenderer, TowerRenderSample } from './towerInstancedRenderer';
import { applyTolkienSkin, TolkienSkinId } from './skinRegistry';
import { TacticalOverlayManager } from './tacticalOverlayManager';
import { CombatVfxPool } from './combatVfxPool';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { audioEngine } from './audioEngine';
import { musicEngine, MusicStage } from './musicEngine';
import {
  createIntruderRig,
  createInitialLocomotionState,
  disposeRigArchetypeCache,
} from './locomotion/rigBuilder';
import { updateProceduralGait } from './locomotion/gaitSolver';
import {
  assignLocomotionLOD,
  updateKinematicsFromTransform,
  applyAdditiveDynamics,
  triggerHitFlinch,
  triggerAttackSwing,
} from './locomotion/motionDynamics';
import type { IntruderRig, LocomotionState } from './locomotion/types';
import {
  ALL_RUNESTONES,
  COMBO_META,
  ENEMY_CONFIGS,
  PRE_WAVE_DURATION,
  RUNESTONE_CONFIGS,
  STARTING_GOLD,
  STARTING_LIVES,
  TOTAL_CAMPAIGN_WAVES,
  TOWER_CONFIGS,
  computeWaveTotalHp,
  getLevelConfig,
  getWaveConfig,
} from './configs';
import { TypedEventBus } from './eventBus';
import {
  ArenaBuildResult,
  buildArenaForLevel,
  createEnemyMesh,
  createTowerMesh,
  TowerMuzzlePose,
} from './meshFactory';
import {
  ActiveStatusDetail,
  ComboRoleBadge,
  ComboType,
  EnemyArchetype,
  EnemyInspectSnapshot,
  FloatingTextEvent,
  GameHudSnapshot,
  GamePhase,
  HoveredEnemyTooltip,
  HoveredTowerTooltip,
  HudEnemyOverlay,
  LaneId,
  LevelConfig,
  LevelId,
  PadCategory,
  RunestoneId,
  StatusEffectsState,
  TargetingPriority,
  TelemetryCheckpoint,
  TelemetryTowerRow,
  TowerArchetype,
  TowerBranch,
  TowerInstanceState,
  TowerTierStats,
  Vec3Data,
} from './types';

const PRIORITY_LABELS: Record<TargetingPriority, string> = {
  [TargetingPriority.First]: 'First',
  [TargetingPriority.Last]: 'Last',
  [TargetingPriority.Strongest]: 'Strongest',
  [TargetingPriority.Weakest]: 'Weakest',
  [TargetingPriority.Closest]: 'Closest',
  [TargetingPriority.HighestArmor]: 'Highest Armor',
  [TargetingPriority.SpecialWarded]: 'Special / Warded',
};

const RESTRAINED_BLOOM_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    bloomStrength: { value: BLOOM_STRENGTH },
    bloomThreshold: { value: BLOOM_THRESHOLD },
    bloomRadius: { value: BLOOM_RADIUS_PIXELS },
    resolution: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float bloomStrength;
    uniform float bloomThreshold;
    uniform float bloomRadius;
    uniform vec2 resolution;
    varying vec2 vUv;

    vec3 brightSample(vec2 uv) {
      vec3 color = texture2D(tDiffuse, uv).rgb;
      float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
      return color * smoothstep(bloomThreshold, bloomThreshold + 0.12, luminance);
    }

    void main() {
      vec2 texel = bloomRadius / resolution;
      vec3 bloom = brightSample(vUv) * 0.24;
      bloom += (
        brightSample(vUv + vec2(texel.x, 0.0)) +
        brightSample(vUv - vec2(texel.x, 0.0)) +
        brightSample(vUv + vec2(0.0, texel.y)) +
        brightSample(vUv - vec2(0.0, texel.y))
      ) * 0.12;
      bloom += (
        brightSample(vUv + texel) +
        brightSample(vUv - texel) +
        brightSample(vUv + vec2(texel.x, -texel.y)) +
        brightSample(vUv + vec2(-texel.x, texel.y))
      ) * 0.07;

      vec4 source = texture2D(tDiffuse, vUv);
      gl_FragColor = vec4(source.rgb + bloom * bloomStrength, source.a);
    }
  `,
};

// Reusable scratch math objects (Zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _proj = new THREE.Vector3();
const _muzzleLocal = new THREE.Vector3();
const _muzzlePivot = new THREE.Vector3();
const _muzzlePitchEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const _muzzlePitchQuat = new THREE.Quaternion();
const _muzzleYawQuat = new THREE.Quaternion();
const _muzzleUp = new THREE.Vector3(0, 1, 0);
const _mouse = new THREE.Vector2();
const _tmpColor = new THREE.Color();

interface LanePathData {
  points: THREE.Vector3[];
  cumLengths: number[];
  totalLength: number;
  curve: THREE.CatmullRomCurve3;
}

interface ActiveEnemy {
  id: number;
  archetype: EnemyArchetype;
  lane: LaneId;
  distance: number; // world units along lane
  progress: number; // 0..1
  position: THREE.Vector3;
  previousPosition: THREE.Vector3;
  hp: number;
  maxHp: number;
  ward: number;
  maxWard: number;
  flatArmor: number;
  percentArmor: number;
  defenseMultiplier: number;
  baseSpeed: number;
  bountyGold: number;
  livesDamage: number;
  isAir: boolean;
  isElite: boolean;
  isBoss: boolean;
  bossPhase: 'Ironclad' | 'DarkWarded';
  bossPhaseTimer: number;
  healTimer: number;
  hitFlashTimer: number;
  woundedKneelTimer: number;
  lastHitZone: 'head' | 'torso' | 'legs';
  locomotionState: number;
  locomotionWeight: number;
  bloodTrailTimer: number;
  armorShed: boolean;
  armorShedTimer: number;
  armorShedDebrisSpawned: boolean;
  flinchSpring: number;
  flinchVel: number;
  rig: IntruderRig | null;
  locoState: LocomotionState;
  heading: THREE.Vector3;
  animPhase: number;
  prevYaw: number;
  turnLean: number;
  statuses: StatusEffectsState;
  lastHitTowerId: string | null;
  lastHitArchetype: TowerArchetype | null;
  lastHitPadId: string | null;
  lastHitTime: number;
  alive: boolean;
  inPool: boolean;
  meshRoot: THREE.Group;
  bodyMaterials: THREE.MeshStandardMaterial[];
  wardMesh: THREE.Mesh | null;
  wings: THREE.Mesh[];
  hitMesh: THREE.Mesh;
}

interface ActiveTower {
  state: TowerInstanceState;
  meshRoot: THREE.Group;
  turret: THREE.Group;
  hitMesh: THREE.Mesh;
  muzzlePos: THREE.Vector3;
  muzzlePose: TowerMuzzlePose;
  auraRing: THREE.Mesh | null;
  cooldown: number;
  targetEnemyId: number | null;
  yaw: number;
  pitch: number;
  recoil: number;
  fireSide: number;
}

interface PooledProjectile {
  active: boolean;
  kind: 'arrow' | 'boulder' | 'bolt' | 'pierce';
  sourceTowerId: string;
  sourceArchetype: TowerArchetype;
  sourcePadId: string;
  targetEnemyId: number;
  pos: THREE.Vector3;
  prevPos: THREE.Vector3;
  startPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  direction: THREE.Vector3;
  age: number;
  flightDuration: number;
  arcHeight: number;
  visualScale: number;
  colorHex: number;
  trailAccum: number;
  spinPhase: number;
  damage: number;
  splashRadius: number;
  pierceLeft: number;
  hitEnemyIds: Set<number>;
  appliesBurn: boolean;
  appliesStun: boolean;
  appliesSunder: boolean;
  appliesChill: boolean;
}

interface ActiveGroundRune {
  active: boolean;
  mesh: THREE.Mesh;
  position: THREE.Vector3;
  radius: number;
  age: number;
  duration: number;
  tickTimer: number;
  sourceTowerId: string;
}

interface PendingSpawn {
  enemy: EnemyArchetype;
  lane: LaneId;
  spawnTime: number;
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: GameHudSnapshot) => void;
  onOverlaysUpdate: (
    enemies: HudEnemyOverlay[],
    floaters: Array<{ id: number; text: string; color: string; x: number; y: number; isCombo: boolean; opacity: number }>,
    hoveredEnemy: HoveredEnemyTooltip | null,
    hoveredTower: HoveredTowerTooltip | null,
  ) => void;
}

export class IronhornGameEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private eventBus = new TypedEventBus();

  private renderer!: THREE.WebGLRenderer;
  private effectComposer!: EffectComposer;
  private bloomPass!: ShaderPass;
  private outputPass!: OutputPass;
  private environmentTarget?: THREE.WebGLRenderTarget;
  private enemyInstancedRenderer?: EnemyInstancedRenderer;
  private towerInstancedRenderer?: TowerInstancedRenderer;
  private tacticalOverlays?: TacticalOverlayManager;
  private combatVfxPool?: CombatVfxPool;
  private sharedPbrMaterials = new Set<THREE.Material>();
  private sharedPbrTextures = new Set<THREE.Texture>();
  private keyLightRef?: THREE.DirectionalLight;
  private hemiLightRef?: THREE.HemisphereLight;
  private activePreset: QualityPreset = 'High';
  private activeSkin: TolkienSkinId = 'ironhorn-watch';
  private smoothedFps = 60;
  private smoothedFrameMs = 16.6;
  private consoleErrorCount = 0;
  private readonly handleWindowError = (): void => {
    this.consoleErrorCount++;
  };
  private static makeEmptyCheckpoint(): TelemetryCheckpoint {
    return {
      wave: 0,
      fps: 0,
      frameTimeMs: 0,
      calls: 0,
      triangles: 0,
      geometries: 0,
      textures: 0,
      lives: 0,
      gold: 0,
      occupiedPads: 0,
      totalPads: 0,
      padFillPct: 0,
      overkillPct: 0,
      comboKills: 0,
      comboTriggers: 0,
      activeEnemies: 0,
      towerCount: 0,
    };
  }
  private checkpointIdle: TelemetryCheckpoint = IronhornGameEngine.makeEmptyCheckpoint();
  private checkpointW3: TelemetryCheckpoint = IronhornGameEngine.makeEmptyCheckpoint();
  private checkpointW6: TelemetryCheckpoint = IronhornGameEngine.makeEmptyCheckpoint();
  private checkpointW9: TelemetryCheckpoint = IronhornGameEngine.makeEmptyCheckpoint();
  private checkpointW12: TelemetryCheckpoint = IronhornGameEngine.makeEmptyCheckpoint();
  private checkpointPeak: TelemetryCheckpoint = IronhornGameEngine.makeEmptyCheckpoint();
  private hasIdleCheckpoint = false;
  private hasW3Checkpoint = false;
  private hasW6Checkpoint = false;
  private hasW9Checkpoint = false;
  private hasW12Checkpoint = false;
  private hasPeakCheckpoint = false;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private isSoftwareGl = false;
  private currentLevelId: LevelId = LevelId.IronhornPass;
  private levelConfig: LevelConfig = getLevelConfig(LevelId.IronhornPass);
  private arena!: ArenaBuildResult;
  private lanes: Partial<Record<LaneId, LanePathData>> = {};

  // Camera rig state (smoothly damped)
  private camYaw = 0;
  private camPitch = 0.84;
  private camDistance = 30;
  private camTarget = new THREE.Vector3(0.4, 0, -0.4);
  private targetCamYaw = 0;
  private targetCamPitch = 0.84;
  private targetCamDistance = 30;
  private targetCamTarget = new THREE.Vector3(0.4, 0, -0.4);
  private isRightDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private keysDown = new Set<string>();

  // Raycast & interactive previews
  private raycaster = new THREE.Raycaster();
  private enemyHitScratch: THREE.Object3D[] = [];
  private towerHitScratch: THREE.Object3D[] = [];
  private lastHoverRaycastMs = 0;
  private lastOverlayHadContent = false;
  private selectedPadId: string | null = null;
  private hoveredPadId: string | null = null;
  private hoveredEnemyId: number | null = null;
  private pinnedEnemyId: number | null = null;
  private cursorClientX = 0;
  private cursorClientY = 0;
  private previewArchetype: TowerArchetype | null = null;
  private rangePreviewRing!: THREE.Mesh;
  private splashPreviewRing!: THREE.Mesh;
  private hoverRangeRing!: THREE.Mesh;
  private hoverRangeDisc!: THREE.Mesh;
  private synergyPreviewLines: THREE.Line[] = [];

  // Core simulation state
  private phase: GamePhase = GamePhase.Planning;
  private lives = STARTING_LIVES;
  private gold = STARTING_GOLD;
  private waveNumber = 1;
  private isEndless = false;
  private isPaused = false;
  private timeScale: 1 | 2 | 3 = 1;
  private autoWave = false;
  private preWaveTimer = PRE_WAVE_DURATION;
  private simTime = 0;
  private waveElapsed = 0;
  private spawnQueue: PendingSpawn[] = [];
  private nextEnemyId = 1;
  private nextFloaterId = 1;
  private nextTowerId = 1;

  // Entities & Pre-warmed Object Pools
  private activeEnemies: ActiveEnemy[] = [];
  private enemyPools = new Map<EnemyArchetype, ActiveEnemy[]>();
  private enemyRenderSamplePool: EnemyRenderSample[] = [];
  private activeEnemySamples: EnemyRenderSample[] = [];
  private towerRenderSamplePool: TowerRenderSample[] = [];
  private activeTowers = new Map<string, ActiveTower>(); // keyed by padId
  private towerById = new Map<string, ActiveTower>();
  private projectilePool: PooledProjectile[] = [];
  private groundRunePool: ActiveGroundRune[] = [];
  private floatingTexts: FloatingTextEvent[] = [];
  private readonly _beaconHitSet = new Set<number>();
  private readonly _beaconChainPoints: THREE.Vector3[] = Array.from(
    { length: 12 },
    () => new THREE.Vector3(),
  );
  private readonly _activeLanesScratch = new Set<LaneId>();
  private readonly _seenEnemyIdsScratch = new Set<number>();

  // Economy, Loot & Telemetry metrics
  private comboKills = 0;
  private totalComboTriggers = 0;
  private crossfireTriggers = 0;
  private earlyCallBonusEarned = 0;
  private totalDamageDealt = 0;
  private totalOverkillDamage = 0;
  private cumulativeGoldEarned = STARTING_GOLD;
  private currentWaveTotalHp = computeWaveTotalHp(getWaveConfig(1, LevelId.IronhornPass));
  private ownedRunestones: RunestoneId[] = [];
  private pendingDraft: RunestoneId[] | null = null;
  private bannerMessage: string | null = null;
  private bannerTimer = 0;
  private isRunestoneBannerActive = false;

  // Timers & Loop
  private targetingAccumulator = 0;
  private hudSyncAccumulator = 0;
  private frameId = 0;
  private lastFrameTs = 0;
  private disposed = false;
  private lastMusicStage: MusicStage = 'pastoral';
  private lastMusicPaused: boolean | null = null;

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.initScene();
    this.initLanes();
    this.initPools();
    this.initPreviews();
    this.bindEvents();
    this.emitHudSnapshot();

    this.lastFrameTs = performance.now();
    this.tick();
  }

  private detectSoftwareGl(): boolean {
    try {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      return false;
    }
  }

  private initScene(): void {
    this.isSoftwareGl = this.detectSoftwareGl();
    if (typeof window !== 'undefined') {
      window.addEventListener('error', this.handleWindowError);
      window.addEventListener('unhandledrejection', this.handleWindowError);
    }

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this.levelConfig.bgHex);
    this.scene.fog = new THREE.FogExp2(
      this.levelConfig.fogHex,
      this.levelConfig.fogDensity * FOG_DENSITY_SCALE,
    );

    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 160);
    this.updateCameraTransform();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = TONE_MAPPING_EXPOSURE;
    const presetCfg = QUALITY_PRESETS['High'];
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, presetCfg.maxDpr),
    );
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && presetCfg.enableShadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });

    // Procedural highland sky-to-horizon-to-ground gradient dome baked once into PMREM IBL
    const skyGeo = new THREE.SphereGeometry(40, 24, 16);
    const skyPos = skyGeo.attributes.position;
    const skyColors = new Float32Array(skyPos.count * 3);
    const topCol = new THREE.Color(0x526b84);
    const horizonCol = new THREE.Color(0x9ca5a8);
    const groundCol = new THREE.Color(0x2f352d);
    const tmpCol = new THREE.Color();
    for (let i = 0; i < skyPos.count; i++) {
      const ny = skyPos.getY(i) / 40;
      if (ny >= 0) {
        tmpCol.copy(horizonCol).lerp(topCol, Math.pow(ny, 0.7));
      } else {
        tmpCol.copy(horizonCol).lerp(groundCol, Math.pow(-ny, 0.6));
      }
      skyColors[i * 3] = tmpCol.r;
      skyColors[i * 3 + 1] = tmpCol.g;
      skyColors[i * 3 + 2] = tmpCol.b;
    }
    skyGeo.setAttribute('color', new THREE.BufferAttribute(skyColors, 3));
    const skyMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
    const skyMesh = new THREE.Mesh(skyGeo, skyMat);
    const iblScene = new THREE.Scene();
    iblScene.add(skyMesh);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.environmentTarget = pmrem.fromScene(iblScene, 0.04);
    this.scene.environment = this.environmentTarget.texture;
    this.scene.environmentIntensity = ENV_INTENSITY;
    pmrem.dispose();
    skyGeo.dispose();
    skyMat.dispose();

    // Naturalistic Highland Lighting Rig (<= 3 primary lights)
    const hemi = new THREE.HemisphereLight(0xa4bcd1, 0x4e473c, HEMI_INTENSITY);
    this.scene.add(hemi);
    this.hemiLightRef = hemi;

    const keyLight = new THREE.DirectionalLight(0xfff0d4, KEY_LIGHT_INTENSITY);
    keyLight.position.set(-16, 28, 18);
    keyLight.castShadow = !this.isSoftwareGl && presetCfg.enableShadows;
    keyLight.shadow.mapSize.set(presetCfg.shadowMapSize, presetCfg.shadowMapSize);
    keyLight.shadow.camera.left = SHADOW_FRUSTUM.left;
    keyLight.shadow.camera.right = SHADOW_FRUSTUM.right;
    keyLight.shadow.camera.top = SHADOW_FRUSTUM.top;
    keyLight.shadow.camera.bottom = SHADOW_FRUSTUM.bottom;
    keyLight.shadow.camera.near = SHADOW_FRUSTUM.near;
    keyLight.shadow.camera.far = SHADOW_FRUSTUM.far;
    keyLight.shadow.bias = SHADOW_BIAS;
    keyLight.shadow.normalBias = SHADOW_NORMAL_BIAS;
    keyLight.shadow.camera.updateProjectionMatrix();
    this.scene.add(keyLight);
    this.keyLightRef = keyLight;

    const rimLight = new THREE.DirectionalLight(0x88a8c4, 0.68);
    rimLight.position.set(22, 16, -20);
    this.scene.add(rimLight);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.arena = buildArenaForLevel(this.currentLevelId, this.scene, maxAniso);
    this.ensurePadHitLayers();
    this.enemyInstancedRenderer = new EnemyInstancedRenderer(this.scene, maxAniso);
    this.towerInstancedRenderer = new TowerInstancedRenderer(this.scene, maxAniso);
    this.refreshSharedPbrRefs(maxAniso);
    this.tacticalOverlays = new TacticalOverlayManager(this.scene);
    this.combatVfxPool = new CombatVfxPool(this.scene);
    this.initBloodPools();
    this.effectComposer = new EffectComposer(this.renderer);
    this.effectComposer.setPixelRatio(this.renderer.getPixelRatio());
    this.effectComposer.setSize(width, height);
    this.effectComposer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new ShaderPass(RESTRAINED_BLOOM_SHADER);
    this.bloomPass.material.toneMapped = false;
    this.bloomPass.uniforms['resolution'].value.set(
      width * this.renderer.getPixelRatio(),
      height * this.renderer.getPixelRatio(),
    );
    this.effectComposer.addPass(this.bloomPass);
    this.outputPass = new OutputPass();
    this.effectComposer.addPass(this.outputPass);
    this.renderer.info.autoReset = false;
    if (typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__tdSetSkin = (skinId: TolkienSkinId) => {
        this.setTolkienSkin(skinId);
      };
    }

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
    this.lastMusicStage = 'pastoral';
    musicEngine.setActiveLevel(this.currentLevelId);
    audioEngine.setActionTrackLevel(this.currentLevelId);
  }

  private initLanes(): void {
    this.lanes = {};
    (Object.keys(this.levelConfig.lanes) as LaneId[]).forEach((laneId) => {
      const rawPoints = this.levelConfig.lanes[laneId];
      if (!rawPoints || rawPoints.length < 2) return;
      const points = rawPoints.map((p) => new THREE.Vector3(p.x, p.y, p.z));
      const cumLengths: number[] = [0];
      let total = 0;
      for (let i = 1; i < points.length; i++) {
        total += points[i - 1].distanceTo(points[i]);
        cumLengths.push(total);
      }
      const curve = new THREE.CatmullRomCurve3(points);
      this.lanes[laneId] = { points, cumLengths, totalLength: total, curve };
    });
  }

  private initPools(): void {
    // Pre-warm enemy meshes per archetype
    const poolSizes: Record<EnemyArchetype, number> = {
      [EnemyArchetype.GoblinSkirmisher]: 28,
      [EnemyArchetype.IroncladOrc]: 16,
      [EnemyArchetype.WraithWardedCultist]: 12,
      [EnemyArchetype.FellWyvern]: 12,
      [EnemyArchetype.BroodSpider]: 12,
      [EnemyArchetype.Broodling]: 30,
      [EnemyArchetype.DarkShaman]: 10,
      [EnemyArchetype.ArmoredSiegeTroll]: 3,
    };

    (Object.keys(poolSizes) as EnemyArchetype[]).forEach((arch) => {
      const pool: ActiveEnemy[] = [];
      for (let i = 0; i < poolSizes[arch]; i++) {
        pool.push(this.createPooledEnemy(arch));
      }
      this.enemyPools.set(arch, pool);
    });

    // Pre-allocate render sample pool for zero-allocation instanced rendering
    this.enemyRenderSamplePool.length = 0;
    for (let i = 0; i < 256; i++) {
      this.enemyRenderSamplePool.push({
        id: 0,
        archetype: EnemyArchetype.GoblinSkirmisher,
        position: new THREE.Vector3(),
        heading: new THREE.Vector3(1, 0, 0),
        phase: 0,
        scale: 1,
        movementWeight: 1,
        posture: 0,
        chillRatio: 0,
        hasWard: false,
        wardRatio: 0,
        hitFlinch: 0,
        flash: 0,
        hitZone: 'torso',
        turnLean: 0,
        stunned: false,
        armorShed: false,
      });
    }

    // Pre-allocate tower render sample pool (capacity 32) for zero-allocation instanced rendering
    this.towerRenderSamplePool.length = 0;
    for (let i = 0; i < 32; i++) {
      this.towerRenderSamplePool.push({
        archetype: TowerArchetype.ElvenWatchtower,
        tier: 1,
        branch: TowerBranch.None,
        position: new THREE.Vector3(),
        yaw: 0,
        pitch: 0,
        recoil: 0,
        barrelSide: 1,
      });
    }

    // Pre-warm 64 pooled projectiles (rendered via CombatVfxPool InstancedMeshes)
    for (let i = 0; i < 64; i++) {
      this.projectilePool.push({
        active: false,
        kind: 'arrow',
        sourceTowerId: '',
        sourceArchetype: TowerArchetype.ElvenWatchtower,
        sourcePadId: '',
        targetEnemyId: -1,
        pos: new THREE.Vector3(),
        prevPos: new THREE.Vector3(),
        startPos: new THREE.Vector3(),
        targetPos: new THREE.Vector3(),
        direction: new THREE.Vector3(),
        age: 0,
        flightDuration: 0.2,
        arcHeight: 0,
        visualScale: 1,
        colorHex: 0xffffff,
        trailAccum: 0,
        spinPhase: 0,
        damage: 0,
        splashRadius: 0,
        pierceLeft: 0,
        hitEnemyIds: new Set(),
        appliesBurn: false,
        appliesStun: false,
        appliesSunder: false,
        appliesChill: false,
      });
    }

    // Pre-warm 8 Rime Ward frozen ground runes
    const runeGeo = new THREE.CircleGeometry(1, 28);
    runeGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(runeGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.groundRunePool.push({
        active: false,
        mesh,
        position: new THREE.Vector3(),
        radius: 4.5,
        age: 0,
        duration: 4.0,
        tickTimer: 0,
        sourceTowerId: '',
      });
    }
  }

  private createPooledEnemy(archetype: EnemyArchetype): ActiveEnemy {
    const built = createEnemyMesh(archetype);
    built.root.visible = false;
    this.scene.add(built.root);
    return {
      id: 0,
      archetype,
      lane: LaneId.PrimaryGround,
      distance: 0,
      progress: 0,
      position: new THREE.Vector3(),
      previousPosition: new THREE.Vector3(),
      hp: 1,
      maxHp: 1,
      ward: 0,
      maxWard: 0,
      flatArmor: 0,
      percentArmor: 0,
      defenseMultiplier: 1,
      baseSpeed: 1,
      bountyGold: 0,
      livesDamage: 1,
      isAir: false,
      isElite: false,
      isBoss: false,
      bossPhase: 'Ironclad',
      bossPhaseTimer: 0,
      healTimer: 0,
      hitFlashTimer: 0,
      woundedKneelTimer: 0,
      lastHitZone: 'torso',
      locomotionState: 0,
      locomotionWeight: 1,
      bloodTrailTimer: 0,
      armorShed: false,
      armorShedTimer: 0,
      armorShedDebrisSpawned: false,
      flinchSpring: 0,
      flinchVel: 0,
      rig: null,
      locoState: createInitialLocomotionState(),
      heading: new THREE.Vector3(1, 0, 0),
      animPhase: 0,
      prevYaw: 0,
      turnLean: 0,
      statuses: {
        chillTimer: 0,
        chillStrength: 0,
        brittleBonus: 0,
        burnTimer: 0,
        burnDps: 0,
        burnSourceTowerId: null,
        sunderStacks: 0,
        sunderTimer: 0,
        joltTimer: 0,
        stunTimer: 0,
      },
      lastHitTowerId: null,
      lastHitArchetype: null,
      lastHitPadId: null,
      lastHitTime: -99,
      alive: false,
      inPool: true,
      meshRoot: built.root,
      bodyMaterials: built.bodyMaterials,
      wardMesh: built.wardMesh,
      wings: built.wings,
      hitMesh: built.hitMesh,
    };
  }

  private releaseEnemyToPool(enemy: ActiveEnemy): void {
    enemy.alive = false;
    enemy.locoState.isDying = true;
    enemy.meshRoot.visible = false;
    if (enemy.inPool) return;
    enemy.inPool = true;
    this.enemyPools.get(enemy.archetype)?.push(enemy);
  }

  private sweepDeadEnemies(): void {
    for (let i = this.activeEnemies.length - 1; i >= 0; i--) {
      const e = this.activeEnemies[i];
      if (!e.alive) {
        this.activeEnemies.splice(i, 1);
        this.releaseEnemyToPool(e);
      }
    }
  }

  private initPreviews(): void {
    const ringGeo = new THREE.RingGeometry(0.95, 1.0, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.rangePreviewRing = new THREE.Mesh(ringGeo, ringMat);
    this.rangePreviewRing.visible = false;
    this.scene.add(this.rangePreviewRing);

    const splashGeo = new THREE.CircleGeometry(1, 32);
    splashGeo.rotateX(-Math.PI / 2);
    const splashMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    });
    this.splashPreviewRing = new THREE.Mesh(splashGeo, splashMat);
    this.splashPreviewRing.visible = false;
    this.scene.add(this.splashPreviewRing);

    // Subtle translucent hover range preview (independent of pinned selection)
    const hoverRingGeo = new THREE.RingGeometry(0.955, 1.0, 48);
    hoverRingGeo.rotateX(-Math.PI / 2);
    const hoverRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.44,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.hoverRangeRing = new THREE.Mesh(hoverRingGeo, hoverRingMat);
    this.hoverRangeRing.visible = false;
    this.scene.add(this.hoverRangeRing);

    const hoverDiscGeo = new THREE.CircleGeometry(1, 48);
    hoverDiscGeo.rotateX(-Math.PI / 2);
    const hoverDiscMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.08,
      depthWrite: false,
    });
    this.hoverRangeDisc = new THREE.Mesh(hoverDiscGeo, hoverDiscMat);
    this.hoverRangeDisc.visible = false;
    this.scene.add(this.hoverRangeDisc);

    // Up to 6 synergy preview tether lines
    for (let i = 0; i < 6; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.85,
      });
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      line.frustumCulled = false;
      this.scene.add(line);
      this.synergyPreviewLines.push(line);
    }
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    dom.addEventListener('pointermove', this.handlePointerMove);
    dom.addEventListener('pointerleave', this.handlePointerLeave);
    window.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('wheel', this.handleWheel, { passive: false });
    dom.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('resize', this.handleResize);
    dom.addEventListener('webglcontextlost', this.handleContextLost);
  }

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.resizePostProcessing(w, h);
  };

  private resizePostProcessing(width: number, height: number): void {
    const pixelRatio = this.renderer.getPixelRatio();
    this.effectComposer.setPixelRatio(pixelRatio);
    this.effectComposer.setSize(width, height);
    this.bloomPass.uniforms['resolution'].value.set(
      width * pixelRatio,
      height * pixelRatio,
    );
  }

  private handlePointerDown = (e: PointerEvent): void => {
    musicEngine.unlockAndStartIfLevel1();
    audioEngine.unlockActionMusic();
    if (e.button === 2) {
      this.isRightDragging = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      return;
    }
    if (e.button !== 0) return;

    // Prioritize clicking active enemies to pin their stat breakdown into the Command Dock
    const enemyId = this.pickEnemy(e.clientX, e.clientY);
    if (enemyId !== null) {
      audioEngine.playUiClick();
      this.pinnedEnemyId = enemyId;
      this.selectedPadId = null;
      this.previewArchetype = null;
      this.updateSelectionVisuals();
      this.emitHudSnapshot();
      return;
    }

    const padId = this.pickTower(e.clientX, e.clientY) ?? this.pickPad(e.clientX, e.clientY);
    if (padId) {
      audioEngine.playUiClick();
      this.selectedPadId = padId;
      this.pinnedEnemyId = null;
      this.previewArchetype = null;
      this.updateSelectionVisuals();
      this.emitHudSnapshot();
    } else {
      if (this.selectedPadId !== null || this.pinnedEnemyId !== null) {
        this.selectedPadId = null;
        this.pinnedEnemyId = null;
        this.previewArchetype = null;
        this.updateSelectionVisuals();
        this.emitHudSnapshot();
      }
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    this.cursorClientX = e.clientX;
    this.cursorClientY = e.clientY;

    if (this.isRightDragging) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.targetCamYaw -= dx * 0.0065;
      this.targetCamPitch = THREE.MathUtils.clamp(
        this.targetCamPitch + dy * 0.0055,
        0.48,
        1.28,
      );
      if (this.hoveredEnemyId !== null || this.hoveredPadId !== null) {
        this.hoveredEnemyId = null;
        this.hoveredPadId = null;
        this.updateSelectionVisuals();
      }
      return;
    }

    const now = performance.now();
    if (now - this.lastHoverRaycastMs < 40) return;
    this.lastHoverRaycastMs = now;

    const enemyId = this.pickEnemy(e.clientX, e.clientY);
    this.hoveredEnemyId = enemyId;

    const padId =
      enemyId !== null
        ? null
        : (this.pickTower(e.clientX, e.clientY) ?? this.pickPad(e.clientX, e.clientY));
    if (padId !== this.hoveredPadId) {
      this.hoveredPadId = padId;
      this.updateSelectionVisuals();
    }
    this.renderer.domElement.style.cursor = enemyId !== null || padId ? 'pointer' : 'default';
  };

  private handlePointerLeave = (): void => {
    if (this.hoveredEnemyId !== null || this.hoveredPadId !== null) {
      this.hoveredEnemyId = null;
      this.hoveredPadId = null;
      this.updateSelectionVisuals();
    }
    this.renderer.domElement.style.cursor = 'default';
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (e.button === 2) {
      this.isRightDragging = false;
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.targetCamDistance = THREE.MathUtils.clamp(
      this.targetCamDistance + e.deltaY * 0.022,
      14,
      44,
    );
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    // Ignore hotkeys if typing in an input
    if (
      document.activeElement &&
      ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)
    ) {
      return;
    }
    this.keysDown.add(e.code);
    musicEngine.unlockAndStartIfLevel1();
    audioEngine.unlockActionMusic();

    if (e.code === 'Space') {
      e.preventDefault();
      this.togglePause();
    } else if (e.code === 'Digit1') {
      this.setTimeScale(1);
    } else if (e.code === 'Digit2') {
      this.setTimeScale(2);
    } else if (e.code === 'Digit3') {
      this.setTimeScale(3);
    } else if (e.code === 'KeyR') {
      this.resetCamera();
    } else if (e.code === 'Escape') {
      this.selectedPadId = null;
      this.pinnedEnemyId = null;
      this.previewArchetype = null;
      this.updateSelectionVisuals();
      this.emitHudSnapshot();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
  };

  private pickEnemy(clientX: number, clientY: number): number | null {
    if (this.activeEnemies.length === 0) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    _mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.layers.set(2);
    this.raycaster.setFromCamera(_mouse, this.camera);

    this.enemyHitScratch.length = 0;
    for (const e of this.activeEnemies) {
      if (e.alive) this.enemyHitScratch.push(e.hitMesh);
    }
    if (this.enemyHitScratch.length === 0) return null;

    const hits = this.raycaster.intersectObjects(this.enemyHitScratch, false);
    if (hits.length > 0) {
      const id = hits[0].object.userData.enemyId as number | undefined;
      return typeof id === 'number' ? id : null;
    }
    return null;
  }

  private pickTower(clientX: number, clientY: number): string | null {
    if (this.activeTowers.size === 0) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    _mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.layers.set(3);
    this.raycaster.setFromCamera(_mouse, this.camera);

    this.towerHitScratch.length = 0;
    this.activeTowers.forEach((t) => {
      this.towerHitScratch.push(t.hitMesh);
    });
    if (this.towerHitScratch.length === 0) return null;

    const hits = this.raycaster.intersectObjects(this.towerHitScratch, false);
    if (hits.length > 0) {
      return (hits[0].object.userData.padId as string) || null;
    }
    return null;
  }

  private pickPad(clientX: number, clientY: number): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    _mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.layers.set(1);
    this.raycaster.setFromCamera(_mouse, this.camera);
    const hits = this.raycaster.intersectObjects(this.arena.padHitMeshes, false);
    if (hits.length > 0) {
      return (hits[0].object.userData.padId as string) || null;
    }
    return null;
  }

  public resetCamera(): void {
    if (this.currentLevelId === LevelId.BarrowBendSwitchbacks) {
      this.targetCamYaw = 0.03;
      this.targetCamPitch = 0.94;
      this.targetCamDistance = 58;
      this.targetCamTarget.set(-0.5, 0, 0.5);
      return;
    }
    this.targetCamYaw = 0;
    this.targetCamPitch = 0.84;
    this.targetCamDistance = 30;
    this.targetCamTarget.set(0.4, 0, -0.4);
  }

  public setPreviewArchetype(archetype: TowerArchetype | null): void {
    musicEngine.unlockAndStartIfLevel1();
    audioEngine.unlockActionMusic();
    this.previewArchetype = archetype;
    this.updateSelectionVisuals();
    this.emitHudSnapshot();
  }

  public selectPad(padId: string | null): void {
    musicEngine.unlockAndStartIfLevel1();
    audioEngine.unlockActionMusic();
    this.selectedPadId = padId;
    if (padId !== null) this.pinnedEnemyId = null;
    this.previewArchetype = null;
    this.updateSelectionVisuals();
    this.emitHudSnapshot();
  }

  public clearPinnedEnemy(): void {
    if (this.pinnedEnemyId === null) return;
    this.pinnedEnemyId = null;
    this.emitHudSnapshot();
  }

  private updateSelectionVisuals(): void {
    // Highlight pad rims (supports both instanced emissive proxies on L1/L2 and MeshBasicMaterial rings on L3/L4)
    this.arena.padVisuals.forEach((vis, padId) => {
      const mat = vis.ring.material as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;
      if ((mat as THREE.MeshBasicMaterial).isMeshBasicMaterial) {
        const basicMat = mat as THREE.MeshBasicMaterial;
        const pad = this.levelConfig.padMap[padId];
        const baseOpacity = pad?.category === PadCategory.PrimeJunction ? 0.65 : 0.35;
        basicMat.opacity =
          padId === this.selectedPadId ? 0.98 : padId === this.hoveredPadId ? 0.82 : baseOpacity;
      } else {
        const stdMat = mat as THREE.MeshStandardMaterial;
        if (padId === this.selectedPadId) {
          stdMat.emissiveIntensity = 1.8;
        } else if (padId === this.hoveredPadId) {
          stdMat.emissiveIntensity = 1.15;
        } else {
          stdMat.emissiveIntensity = 0.3;
        }
      }
    });

    // Clear synergy lines first
    this.synergyPreviewLines.forEach((l) => {
      l.visible = false;
    });

    // 1. Pinned / Selected Pad range ring, splash disc, and adjacency synergy lines
    const selectedPad = this.selectedPadId ? this.levelConfig.padMap[this.selectedPadId] : null;
    if (selectedPad && this.selectedPadId) {
      const existing = this.activeTowers.get(this.selectedPadId);
      let range = 0;
      let splash = 0;
      let color = 0xfbbf24;

      if (existing) {
        range = existing.state.effectiveRange;
        splash = existing.state.effectiveSplash;
        color = _tmpColor.set(TOWER_CONFIGS[existing.state.archetype].colorHex).getHex();
      } else if (this.previewArchetype) {
        const cfg = TOWER_CONFIGS[this.previewArchetype];
        range = cfg.tier1.range * selectedPad.rangeBonusMultiplier;
        splash = cfg.tier1.splashRadius;
        color = _tmpColor.set(cfg.colorHex).getHex();
      }

      if (range > 0) {
        this.rangePreviewRing.visible = true;
        this.rangePreviewRing.position.set(
          selectedPad.position.x,
          selectedPad.position.y + 0.34,
          selectedPad.position.z,
        );
        this.rangePreviewRing.scale.set(range, 1, range);
        (this.rangePreviewRing.material as THREE.MeshBasicMaterial).color.setHex(color);

        if (splash > 0 && splash < range) {
          this.splashPreviewRing.visible = true;
          this.splashPreviewRing.position.set(
            selectedPad.position.x,
            selectedPad.position.y + 0.32,
            selectedPad.position.z,
          );
          this.splashPreviewRing.scale.set(splash, 1, splash);
          (this.splashPreviewRing.material as THREE.MeshBasicMaterial).color.setHex(color);
        } else {
          this.splashPreviewRing.visible = false;
        }
      } else {
        this.rangePreviewRing.visible = false;
        this.splashPreviewRing.visible = false;
      }

      // Live adjacency synergy link preview lines for selected tower / build preview
      let lineIdx = 0;
      const candidateArch = existing?.state.archetype ?? this.previewArchetype;
      if (candidateArch) {
        for (const adjId of selectedPad.adjacentPadIds) {
          if (lineIdx >= this.synergyPreviewLines.length) break;
          const neighbor = this.activeTowers.get(adjId);
          if (!neighbor) continue;
          if (neighbor.state.archetype === candidateArch) continue;

          const adjPad = this.levelConfig.padMap[adjId];
          if (!adjPad) continue;
          const line = this.synergyPreviewLines[lineIdx++];
          const attr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
          attr.setXYZ(0, selectedPad.position.x, selectedPad.position.y + 1.4, selectedPad.position.z);
          attr.setXYZ(1, adjPad.position.x, adjPad.position.y + 1.4, adjPad.position.z);
          attr.needsUpdate = true;
          line.visible = true;
        }
      }
    } else {
      this.rangePreviewRing.visible = false;
      this.splashPreviewRing.visible = false;
    }

    // 2. Subtle translucent hover range preview for any placed tower under cursor (never disturbs pinned selection)
    const hoveredTower =
      this.hoveredPadId && this.hoveredPadId !== this.selectedPadId
        ? this.activeTowers.get(this.hoveredPadId) ?? null
        : null;
    const hoveredPad = hoveredTower && this.hoveredPadId ? this.levelConfig.padMap[this.hoveredPadId] : null;

    if (hoveredTower && hoveredPad) {
      const hoverRange = hoveredTower.state.effectiveRange;
      const hoverColor = _tmpColor
        .set(TOWER_CONFIGS[hoveredTower.state.archetype].colorHex)
        .getHex();

      this.hoverRangeRing.visible = true;
      this.hoverRangeRing.position.set(
        hoveredPad.position.x,
        hoveredPad.position.y + 0.3,
        hoveredPad.position.z,
      );
      this.hoverRangeRing.scale.set(hoverRange, 1, hoverRange);
      (this.hoverRangeRing.material as THREE.MeshBasicMaterial).color.setHex(hoverColor);

      this.hoverRangeDisc.visible = true;
      this.hoverRangeDisc.position.set(
        hoveredPad.position.x,
        hoveredPad.position.y + 0.28,
        hoveredPad.position.z,
      );
      this.hoverRangeDisc.scale.set(hoverRange, 1, hoverRange);
      (this.hoverRangeDisc.material as THREE.MeshBasicMaterial).color.setHex(hoverColor);
    } else {
      this.hoverRangeRing.visible = false;
      this.hoverRangeDisc.visible = false;
    }
  }

  // ==================== PUBLIC PLAYER ACTIONS ====================

  public togglePause(): void {
    this.isPaused = !this.isPaused;
    musicEngine.unlockAndStartIfLevel1();
    audioEngine.unlockActionMusic();
    this.syncMusicPaused(this.isPaused);
    audioEngine.playUiClick();
    this.emitHudSnapshot();
  }

  public setTimeScale(scale: 1 | 2 | 3): void {
    musicEngine.unlockAndStartIfLevel1();
    audioEngine.unlockActionMusic();
    this.timeScale = scale;
    audioEngine.playUiClick();
    this.emitHudSnapshot();
  }

  public toggleAutoWave(): void {
    musicEngine.unlockAndStartIfLevel1();
    audioEngine.unlockActionMusic();
    this.autoWave = !this.autoWave;
    audioEngine.playUiClick();
    this.emitHudSnapshot();
  }

  public toggleMute(): void {
    musicEngine.unlockAndStartIfLevel1();
    audioEngine.unlockActionMusic();
    audioEngine.setMuted(!audioEngine.isMuted());
    this.emitHudSnapshot();
  }

  public callWaveEarly(): void {
    musicEngine.unlockAndStartIfLevel1();
    audioEngine.unlockActionMusic();
    if (this.phase !== GamePhase.Planning) return;
    const bonus = this.computeEarlyCallBonus();
    this.gold += bonus;
    this.cumulativeGoldEarned += bonus;
    this.earlyCallBonusEarned += bonus;
    if (bonus > 0) {
      const firstLane = getWaveConfig(this.waveNumber, this.currentLevelId).groups[0]?.lane;
      const startPt = firstLane ? this.lanes[firstLane]?.points[0] : undefined;
      const fx = startPt ? Math.max(-17, startPt.x + 2.5) : -16;
      const fy = startPt ? Math.max(3.0, startPt.y + 0.6) : 3.0;
      const fz = startPt ? startPt.z : -3;
      this.spawnFloater(`+${bonus}G RUSH`, '#fbbf24', { x: fx, y: fy, z: fz }, false);
    }
    this.startCurrentWave(bonus);
  }

  private computeEarlyCallBonus(): number {
    if (this.phase !== GamePhase.Planning) return 0;
    if (this.waveNumber === 1 && this.activeTowers.size === 0) return 0;
    return Math.max(0, Math.round(this.preWaveTimer * 2.2));
  }

  public buildTower(padId: string, archetype: TowerArchetype): boolean {
    musicEngine.unlockAndStartIfLevel1();
    audioEngine.unlockActionMusic();
    if (this.activeTowers.has(padId)) return false;
    const pad = this.levelConfig.padMap[padId];
    if (!pad) return false;
    const cfg = TOWER_CONFIGS[archetype];
    const cost = cfg.tier1.cost;
    if (this.gold < cost) return false;

    this.gold -= cost;
    const id = `T_${padId}_${this.nextTowerId++}`;
    const built = createTowerMesh(
      archetype,
      1,
      TowerBranch.None,
      this.renderer.capabilities.getMaxAnisotropy(),
    );
    built.root.position.set(pad.position.x, pad.position.y, pad.position.z);
    built.root.visible = false;
    built.root.updateMatrixWorld(true);
    built.hitMesh.userData.padId = padId;
    this.scene.add(built.root);

    let auraRing: THREE.Mesh | null = null;
    if (archetype === TowerArchetype.WizardsBeacon) {
      const geo = new THREE.RingGeometry(cfg.tier1.auraRadius - 0.14, cfg.tier1.auraRadius, 40);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xa78bfa,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      auraRing = new THREE.Mesh(geo, mat);
      auraRing.position.set(pad.position.x, pad.position.y + 0.18, pad.position.z);
      this.scene.add(auraRing);
    }

    const tower: ActiveTower = {
      state: {
        id,
        padId,
        archetype,
        tier: 1,
        branch: TowerBranch.None,
        priority: cfg.defaultPriority,
        socketedRunestone: null,
        totalInvestedGold: cost,
        builtDuringPreWave: this.phase === GamePhase.Planning,
        damageDealt: 0,
        overkillDamage: 0,
        kills: 0,
        comboTriggers: 0,
        hitCounter: 0,
        effectiveDamage: cfg.tier1.damage,
        effectiveAps: cfg.tier1.attacksPerSecond,
        effectiveRange: cfg.tier1.range * pad.rangeBonusMultiplier,
        effectiveSplash: cfg.tier1.splashRadius,
        auraFireRateBuff: 0,
        auraComboBuff: 0,
      },
      meshRoot: built.root,
      turret: built.turret,
      hitMesh: built.hitMesh,
      muzzlePos: new THREE.Vector3(
        pad.position.x + built.muzzleOffset.x,
        pad.position.y + built.muzzleOffset.y,
        pad.position.z + built.muzzleOffset.z,
      ),
      muzzlePose: built.muzzlePose,
      auraRing,
      cooldown: 0,
      targetEnemyId: null,
      yaw: 0,
      pitch: 0,
      recoil: 0,
      fireSide: 1,
    };

    this.updateTowerMuzzlePosition(tower, pad);
    this.activeTowers.set(padId, tower);
    this.towerById.set(id, tower);
    this.recomputeAllTowerAuras();
    this.previewArchetype = null;
    audioEngine.playTowerBuild(pad.position.x);
    _tmpColor.set(cfg.colorHex);
    this.combatVfxPool?.emitRing(pad.position, _tmpColor.getHex(), 2.1, 0.36);
    this.eventBus.emit('tower_placed', { towerId: id, padId, archetype, cost });
    this.updateSelectionVisuals();
    this.emitHudSnapshot();
    return true;
  }

  public upgradeTower(padId: string, branchChoice: TowerBranch = TowerBranch.None): boolean {
    musicEngine.unlockAndStartIfLevel1();
    audioEngine.unlockActionMusic();
    const tower = this.activeTowers.get(padId);
    if (!tower) return false;
    const cfg = TOWER_CONFIGS[tower.state.archetype];

    let nextTier: 2 | 3;
    let nextBranch = TowerBranch.None;
    let stats: TowerTierStats;

    if (tower.state.tier === 1) {
      nextTier = 2;
      stats = cfg.tier2;
    } else if (tower.state.tier === 2) {
      if (branchChoice !== TowerBranch.PathA && branchChoice !== TowerBranch.PathB) return false;
      nextTier = 3;
      nextBranch = branchChoice;
      stats = branchChoice === TowerBranch.PathA ? cfg.tier3A : cfg.tier3B;
    } else {
      return false;
    }

    if (this.gold < stats.cost) return false;
    this.gold -= stats.cost;
    tower.state.tier = nextTier;
    tower.state.branch = nextBranch;
    tower.state.totalInvestedGold += stats.cost;
    tower.state.builtDuringPreWave = false;

    // Skill Refresh on Upgrade (especially impactful on Giantslayer & all tactical upgrades!)
    tower.cooldown = 0;

    // Rebuild 3D composite tower mesh for visual tier evolution
    const pad = this.levelConfig.padMap[padId];
    if (!pad) return false;
    this.scene.remove(tower.meshRoot);
    this.disposeOwnedObjectTree(tower.meshRoot);
    const rebuilt = createTowerMesh(
      tower.state.archetype,
      nextTier,
      nextBranch,
      this.renderer.capabilities.getMaxAnisotropy(),
    );
    rebuilt.root.position.set(pad.position.x, pad.position.y, pad.position.z);
    rebuilt.root.visible = false;
    rebuilt.root.updateMatrixWorld(true);
    rebuilt.hitMesh.userData.padId = padId;
    this.scene.add(rebuilt.root);
    tower.meshRoot = rebuilt.root;
    tower.turret = rebuilt.turret;
    tower.hitMesh = rebuilt.hitMesh;
    tower.muzzlePose = rebuilt.muzzlePose;
    tower.muzzlePos.set(
      pad.position.x + rebuilt.muzzleOffset.x,
      pad.position.y + rebuilt.muzzleOffset.y,
      pad.position.z + rebuilt.muzzleOffset.z,
    );
    tower.recoil = 0;
    tower.fireSide = 1;
    this.updateTowerMuzzlePosition(tower, pad);

    // Update Wizard's Beacon aura ring if applicable
    if (tower.auraRing && stats.auraRadius > 0) {
      const mat = tower.auraRing.material as THREE.MeshBasicMaterial;
      mat.color.setHex(nextTier === 3 && nextBranch === TowerBranch.PathB ? 0xfbbf24 : 0xa78bfa);
      mat.opacity = nextTier === 3 ? 0.45 : 0.36;
    }

    this.recomputeAllTowerAuras();
    audioEngine.playTowerBuild(pad.position.x);
    this.combatVfxPool?.emitRing(pad.position, 0xfbbf24, 2.8, 0.38);
    this.spawnFloater(
      nextTier === 3 ? `${stats.name}!` : 'UPGRADED!',
      '#fbbf24',
      { x: pad.position.x, y: pad.position.y + 3.2, z: pad.position.z },
      false,
    );
    this.eventBus.emit('tower_upgraded', {
      towerId: tower.state.id,
      tier: nextTier,
      branch: nextBranch,
      cost: stats.cost,
    });
    this.updateSelectionVisuals();
    this.emitHudSnapshot();
    return true;
  }

  public sellTower(padId: string): void {
    musicEngine.unlockAndStartIfLevel1();
    audioEngine.unlockActionMusic();
    const tower = this.activeTowers.get(padId);
    if (!tower) return;
    const refundRate =
      this.phase === GamePhase.Planning && tower.state.builtDuringPreWave ? 1.0 : 0.75;
    const refund = Math.round(tower.state.totalInvestedGold * refundRate);

    // Return any socketed runestone to inventory
    if (tower.state.socketedRunestone) {
      this.ownedRunestones.push(tower.state.socketedRunestone);
    }

    this.scene.remove(tower.meshRoot);
    this.disposeOwnedObjectTree(tower.meshRoot);
    if (tower.auraRing) {
      this.scene.remove(tower.auraRing);
      tower.auraRing.geometry.dispose();
      (tower.auraRing.material as THREE.Material).dispose();
    }
    this.activeTowers.delete(padId);
    this.towerById.delete(tower.state.id);

    this.gold += refund;
    const pad = this.levelConfig.padMap[padId];
    if (pad) {
      this.spawnFloater(`+${refund}G`, '#fde68a', { x: pad.position.x, y: pad.position.y + 2.2, z: pad.position.z }, false);
    }
    this.recomputeAllTowerAuras();
    audioEngine.playUiClick();
    this.eventBus.emit('tower_sold', { towerId: tower.state.id, padId, refund });
    this.updateSelectionVisuals();
    this.emitHudSnapshot();
  }

  public setTowerPriority(padId: string, priority: TargetingPriority): void {
    musicEngine.unlockAndStartIfLevel1();
    audioEngine.unlockActionMusic();
    const tower = this.activeTowers.get(padId);
    if (!tower) return;
    tower.state.priority = priority;
    audioEngine.playUiClick();
    this.emitHudSnapshot();
  }

  public selectRunestoneDraft(stone: RunestoneId): void {
    musicEngine.unlockAndStartIfLevel1();
    audioEngine.unlockActionMusic();
    if (!this.pendingDraft || !this.pendingDraft.includes(stone)) return;
    this.ownedRunestones.push(stone);
    this.pendingDraft = null;
    audioEngine.playTowerBuild();
    this.isRunestoneBannerActive = true;
    this.showBanner('Runestone acquired! Select any tower to socket it.', 8.0);
    this.emitHudSnapshot();
  }

  public socketRunestone(padId: string, stone: RunestoneId | null): void {
    musicEngine.unlockAndStartIfLevel1();
    audioEngine.unlockActionMusic();
    const tower = this.activeTowers.get(padId);
    if (!tower) return;
    // Allow swapping freely during Planning; allow socketing into an empty slot anytime
    if (tower.state.socketedRunestone && this.phase !== GamePhase.Planning) {
      this.isRunestoneBannerActive = false;
      this.showBanner('Runestones can only be swapped between waves.');
      return;
    }

    if (tower.state.socketedRunestone) {
      this.ownedRunestones.push(tower.state.socketedRunestone);
      tower.state.socketedRunestone = null;
    }

    if (stone) {
      const idx = this.ownedRunestones.indexOf(stone);
      if (idx === -1) return;
      this.ownedRunestones.splice(idx, 1);
      tower.state.socketedRunestone = stone;
      // Immediately dismiss the Runestone acquisition banner once socketed
      if (this.isRunestoneBannerActive || this.ownedRunestones.length === 0) {
        this.bannerMessage = null;
        this.bannerTimer = 0;
        this.isRunestoneBannerActive = false;
      }
    }

    if (this.ownedRunestones.length === 0 && this.isRunestoneBannerActive) {
      this.bannerMessage = null;
      this.bannerTimer = 0;
      this.isRunestoneBannerActive = false;
    }

    this.recomputeAllTowerAuras();
    audioEngine.playUiClick();
    this.updateSelectionVisuals();
    this.emitHudSnapshot();
  }

  public continueEndless(): void {
    musicEngine.unlockAndStartIfLevel1();
    audioEngine.unlockActionMusic();
    this.isEndless = true;
    this.phase = GamePhase.Planning;
    this.waveNumber = TOTAL_CAMPAIGN_WAVES + 1;
    this.preWaveTimer = PRE_WAVE_DURATION;
    this.currentWaveTotalHp = computeWaveTotalHp(
      getWaveConfig(this.waveNumber, this.currentLevelId),
    );
    this.showBanner('Endless Mode Engaged — Survive the Infinite Siege!');
    audioEngine.playWaveHorn();
    if (this.currentLevelId !== LevelId.IronhornPass) {
      audioEngine.setActionWaveIntensity(this.waveNumber);
    }
    this.emitHudSnapshot();
  }

  public loadLevel(levelId: LevelId): void {
    musicEngine.unlockAndStartIfLevel1();
    audioEngine.unlockActionMusic();
    if (this.currentLevelId === levelId) return;

    this.currentLevelId = levelId;
    this.levelConfig = getLevelConfig(levelId);

    // Dispose old arena geometry/materials cleanly (preserving shared cached PBR assets)
    if (this.arena?.arenaRoot) {
      this.scene.remove(this.arena.arenaRoot);
      this.arena.arenaRoot.userData?.disposeLevelEnv?.();
      this.disposeOwnedObjectTree(this.arena.arenaRoot);
    }

    // Apply level-specific atmosphere & rebuild 3D arena + lane splines
    this.scene.background = new THREE.Color(this.levelConfig.bgHex);
    this.scene.fog = new THREE.FogExp2(
      this.levelConfig.fogHex,
      this.levelConfig.fogDensity * FOG_DENSITY_SCALE,
    );
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.arena = buildArenaForLevel(levelId, this.scene, maxAniso);
    this.smoothedFrameMs = 16.7;
    this.ensurePadHitLayers();
    this.refreshSharedPbrRefs(maxAniso);
    applyTolkienSkin(this.activeSkin, this.scene, this.keyLightRef, this.hemiLightRef, maxAniso);
    this.towerInstancedRenderer?.refreshSkinTints();
    this.initLanes();

    // Reset all entities, timers, pools, and UI overlays
    this.restartGame();
    this.lastMusicStage = 'pastoral';
    musicEngine.setActiveLevel(this.currentLevelId);
    audioEngine.setActionTrackLevel(this.currentLevelId);
    this.showBanner(
      this.levelConfig.mechanicTag
        ? `${this.levelConfig.shortLabel} — ${this.levelConfig.mechanicTag}`
        : `${this.levelConfig.shortLabel} — Defend the Citadel!`,
      4.5,
    );
    audioEngine.playUiClick();
    this.emitHudSnapshot();
  }

  public restartGame(): void {
    // Clear & dispose towers
    this.activeTowers.forEach((t) => {
      this.scene.remove(t.meshRoot);
      this.disposeOwnedObjectTree(t.meshRoot);
      if (t.auraRing) {
        this.scene.remove(t.auraRing);
        t.auraRing.geometry.dispose();
        (t.auraRing.material as THREE.Material).dispose();
      }
    });
    this.activeTowers.clear();
    this.towerById.clear();
    this.towerInstancedRenderer?.syncTowers(this.towerRenderSamplePool, 0);

    // Return enemies safely to pool (guarded against duplicate pool pushes)
    this.activeEnemies.forEach((e) => {
      this.releaseEnemyToPool(e);
    });
    this.activeEnemies.length = 0;
    this.activeEnemySamples.length = 0;
    this.enemyInstancedRenderer?.clear();

    // Reset pools
    this.projectilePool.forEach((p) => {
      p.active = false;
    });
    this.clearBloodPools();
    this.combatVfxPool?.clear();
    this.tacticalOverlays?.hideRange();
    this.tacticalOverlays?.clearSynergyArcs();
    this.groundRunePool.forEach((r) => {
      r.active = false;
      r.mesh.visible = false;
    });
    this.floatingTexts.length = 0;
    this.spawnQueue.length = 0;
    this.resetTelemetryCheckpoints();

    // Reset game state (keep monotonic ID counters intact so React keys never collide)
    this.phase = GamePhase.Planning;
    this.lives = STARTING_LIVES;
    const startingGold = this.levelConfig.startingGold ?? STARTING_GOLD;
    this.gold = startingGold;
    this.waveNumber = 1;
    this.isEndless = false;
    this.isPaused = false;
    this.preWaveTimer = PRE_WAVE_DURATION;
    this.comboKills = 0;
    this.totalComboTriggers = 0;
    this.crossfireTriggers = 0;
    this.earlyCallBonusEarned = 0;
    this.totalDamageDealt = 0;
    this.totalOverkillDamage = 0;
    this.cumulativeGoldEarned = startingGold;
    this.currentWaveTotalHp = computeWaveTotalHp(getWaveConfig(1, this.currentLevelId));
    this.ownedRunestones = [];
    this.pendingDraft = null;
    this.selectedPadId = null;
    this.hoveredPadId = null;
    this.hoveredEnemyId = null;
    this.pinnedEnemyId = null;
    this.previewArchetype = null;
    this.bannerMessage = null;
    this.bannerTimer = 0;
    this.isRunestoneBannerActive = false;
    this.resetCamera();
    this.updateSelectionVisuals();
    this.lastOverlayHadContent = false;
    this.callbacks.onOverlaysUpdate([], [], null, null);
    this.lastMusicStage = 'pastoral';
    this.lastMusicPaused = false;
    musicEngine.setActiveLevel(this.currentLevelId);
    audioEngine.setActionTrackLevel(this.currentLevelId);
    musicEngine.setPaused(false);
    this.emitHudSnapshot();
  }

  private getTowerTierStats(t: TowerInstanceState): TowerTierStats {
    const cfg = TOWER_CONFIGS[t.archetype];
    if (t.tier === 1) return cfg.tier1;
    if (t.tier === 2) return cfg.tier2;
    return t.branch === TowerBranch.PathA ? cfg.tier3A : cfg.tier3B;
  }

  private recomputeAllTowerAuras(): void {
    // First clear aura buffs
    this.activeTowers.forEach((t) => {
      t.state.auraFireRateBuff = 0;
      t.state.auraComboBuff = 0;
    });

    // Apply Wizard's Beacon Runic Auras to nearby towers
    this.activeTowers.forEach((src) => {
      if (src.state.archetype !== TowerArchetype.WizardsBeacon) return;
      const srcStats = this.getTowerTierStats(src.state);
      const srcPad = this.levelConfig.padMap[src.state.padId];
      if (!srcPad) return;
      this.activeTowers.forEach((dst) => {
        if (dst.state.id === src.state.id) return;
        const dstPad = this.levelConfig.padMap[dst.state.padId];
        if (!dstPad) return;
        const dist = Math.hypot(
          dstPad.position.x - srcPad.position.x,
          dstPad.position.z - srcPad.position.z,
        );
        if (dist <= srcStats.auraRadius) {
          dst.state.auraFireRateBuff = Math.max(
            dst.state.auraFireRateBuff,
            srcStats.auraFireRateBonus,
          );
          dst.state.auraComboBuff = Math.max(
            dst.state.auraComboBuff,
            srcStats.auraComboBonus,
          );
        }
      });
    });

    // Finalize effective stats for each tower
    this.activeTowers.forEach((t) => {
      const stats = this.getTowerTierStats(t.state);
      const pad = this.levelConfig.padMap[t.state.padId];
      if (!pad) return;
      const hasFarSight = t.state.socketedRunestone === RunestoneId.FarSightCrystal;
      const rangeMult = pad.rangeBonusMultiplier * (hasFarSight ? 1.2 : 1.0);
      const apsMult = 1 + t.state.auraFireRateBuff + (hasFarSight ? 0.15 : 0);

      t.state.effectiveDamage = stats.damage;
      t.state.effectiveRange = Number((stats.range * rangeMult).toFixed(2));
      t.state.effectiveAps = Number((stats.attacksPerSecond * apsMult).toFixed(2));
      t.state.effectiveSplash = stats.splashRadius;
    });
  }

  // ==================== WAVE MANAGER ====================

  private startCurrentWave(earlyBonus: number): void {
    const wave = getWaveConfig(this.waveNumber, this.currentLevelId);
    this.phase = GamePhase.Combat;
    this.waveElapsed = 0;
    this.spawnQueue = [];
    this.currentWaveTotalHp = computeWaveTotalHp(wave);

    // Once combat starts, pre-wave built flags expire (sell refund drops to 75%)
    this.activeTowers.forEach((t) => {
      t.state.builtDuringPreWave = false;
    });

    for (const group of wave.groups) {
      for (let i = 0; i < group.count; i++) {
        this.spawnQueue.push({
          enemy: group.enemy,
          lane: group.lane,
          spawnTime: group.startDelay + i * group.interval,
        });
      }
    }
    this.spawnQueue.sort((a, b) => a.spawnTime - b.spawnTime);

    audioEngine.playWaveHorn();
    if (this.currentLevelId !== LevelId.IronhornPass) {
      audioEngine.setActionWaveIntensity(this.waveNumber);
    }
    this.syncMusicStage();
    this.showBanner(`Wave ${wave.waveNumber}: ${wave.title}`);
    this.eventBus.emit('wave_started', { wave: wave.waveNumber, earlyBonus });
    this.emitHudSnapshot();
  }

  private spawnEnemy(
    archetype: EnemyArchetype,
    lane: LaneId,
    startDistance = 0,
  ): ActiveEnemy | null {
    const pool = this.enemyPools.get(archetype);
    const enemy = pool && pool.length > 0 ? pool.pop()! : this.createPooledEnemy(archetype);
    enemy.inPool = false;
    const cfg = ENEMY_CONFIGS[archetype];
    const wave = getWaveConfig(this.waveNumber, this.currentLevelId);

    enemy.id = this.nextEnemyId++;
    enemy.hitMesh.userData.enemyId = enemy.id;
    enemy.archetype = archetype;
    enemy.lane = lane;
    enemy.distance = startDistance;
    const laneData = this.lanes[lane];
    if (!laneData) {
      this.releaseEnemyToPool(enemy);
      return null;
    }
    enemy.progress = Math.min(1, startDistance / laneData.totalLength);
    enemy.defenseMultiplier = wave.defenseMultiplier;
    enemy.maxHp = Math.round(cfg.maxHp * wave.hpMultiplier);
    enemy.hp = enemy.maxHp;
    enemy.maxWard = Math.round(cfg.maxWard * wave.hpMultiplier * wave.defenseMultiplier);
    enemy.ward = enemy.maxWard;
    if (enemy.wardMesh) enemy.wardMesh.visible = enemy.maxWard > 0;
    enemy.flatArmor = Number((cfg.flatArmor * wave.defenseMultiplier).toFixed(1));
    enemy.percentArmor = Math.min(0.65, Number((cfg.percentArmor * wave.defenseMultiplier).toFixed(3)));
    enemy.baseSpeed = cfg.speed;
    enemy.bountyGold = cfg.bountyGold;
    enemy.livesDamage = cfg.livesDamage;
    enemy.isAir = cfg.isAir;
    enemy.isElite = cfg.isElite;
    enemy.isBoss = cfg.isBoss;
    enemy.bossPhase = 'Ironclad';
    enemy.bossPhaseTimer = 7.5;
    enemy.healTimer = 3.5;
    enemy.hitFlashTimer = 0;
    enemy.woundedKneelTimer = 0;
    enemy.lastHitZone = 'torso';
    enemy.locomotionState = 0;
    enemy.locomotionWeight = 1;
    enemy.bloodTrailTimer = 0;
    enemy.armorShed = false;
    enemy.armorShedTimer = 0;
    enemy.armorShedDebrisSpawned = false;
    enemy.flinchSpring = 0;
    enemy.flinchVel = 0;
    if (!enemy.rig || enemy.rig.archetype !== archetype) {
      if (enemy.rig) {
        enemy.meshRoot.remove(enemy.rig.mesh);
        enemy.rig.disposeInstance();
      }
      enemy.rig = createIntruderRig(archetype);
      enemy.meshRoot.add(enemy.rig.mesh);
    }
    enemy.locoState.phase = 0;
    enemy.locoState.speed = 0;
    enemy.locoState.isDying = false;
    enemy.locoState.deathProgress = 0;
    enemy.locoState.hitTimer = 0;
    enemy.locoState.attackTimer = 0;
    enemy.locoState.slowFactor = 1;
    enemy.lastHitTowerId = null;
    enemy.lastHitArchetype = null;
    enemy.lastHitPadId = null;
    enemy.lastHitTime = -99;
    enemy.alive = true;

    enemy.statuses = {
      chillTimer: 0,
      chillStrength: 0,
      brittleBonus: 0,
      burnTimer: 0,
      burnDps: 0,
      burnSourceTowerId: null,
      sunderStacks: 0,
      sunderTimer: 0,
      joltTimer: 0,
      stunTimer: 0,
    };

    this.sampleLanePosition(lane, enemy.distance, enemy.position);
    enemy.previousPosition.copy(enemy.position);
    this.sampleLaneHeading(lane, enemy.distance, enemy.heading);
    enemy.prevYaw = Math.atan2(enemy.heading.x, enemy.heading.z);
    enemy.turnLean = 0;
    enemy.animPhase = (enemy.id * 1.37) % (Math.PI * 2);
    enemy.meshRoot.position.copy(enemy.position);
    enemy.meshRoot.rotation.y = enemy.prevYaw;
    // Keep individual enemy rig hidden; EnemyInstancedRenderer draws all active enemies & knockouts
    enemy.locoState.isDying = true;
    enemy.meshRoot.visible = false;
    enemy.meshRoot.updateMatrixWorld(true);

    this.activeEnemies.push(enemy);
    this.eventBus.emit('enemy_spawned', {
      enemyId: enemy.id,
      archetype,
      wave: this.waveNumber,
    });
    return enemy;
  }

  private sampleLanePosition(lane: LaneId, dist: number, out: THREE.Vector3): THREE.Vector3 {
    const data = this.lanes[lane];
    if (!data) return out;
    if (dist <= 0) return out.copy(data.points[0]);
    if (dist >= data.totalLength) return out.copy(data.points[data.points.length - 1]);

    for (let i = 1; i < data.cumLengths.length; i++) {
      if (dist <= data.cumLengths[i]) {
        const segStart = data.cumLengths[i - 1];
        const segLen = data.cumLengths[i] - segStart;
        const t = segLen > 0 ? (dist - segStart) / segLen : 0;
        return out.lerpVectors(data.points[i - 1], data.points[i], t);
      }
    }
    return out.copy(data.points[data.points.length - 1]);
  }

  private sampleLaneHeading(lane: LaneId, dist: number, out: THREE.Vector3): THREE.Vector3 {
    const data = this.lanes[lane];
    if (!data) return out.set(1, 0, 0);
    this.sampleLanePosition(lane, Math.min(dist + 0.5, data.totalLength), _v3);
    return out.subVectors(_v3, this.sampleLanePosition(lane, dist, _v2)).normalize();
  }

  private getSpeedZoneMultiplier(e: ActiveEnemy): number {
    if (e.isAir) return 1.0;
    const zone = this.levelConfig.speedZone;
    if (!zone) return 1.0;
    if (
      e.position.x >= zone.minX &&
      e.position.x <= zone.maxX &&
      e.position.z >= zone.minZ &&
      e.position.z <= zone.maxZ
    ) {
      return zone.speedMultiplier;
    }
    return 1.0;
  }

  // ==================== COMBAT & SYNERGY ENGINE ====================

  private applyDamage(
    enemy: ActiveEnemy,
    rawDamage: number,
    sourceTower: ActiveTower | null,
    opts: {
      ignoreFlatArmor?: boolean;
      ignoreAllArmor?: boolean;
      wardMultiplier?: number;
      isCombo?: boolean;
      allowCrossfire?: boolean;
    } = {},
  ): void {
    if (!enemy.alive) return;

    let dmg = rawDamage;

    // Crossfire Proximity Link check (+15% bonus if different adjacent tower hit within 1.5s)
    if (opts.allowCrossfire !== false && sourceTower) {
      const prevTimeDelta = this.simTime - enemy.lastHitTime;
      if (
        enemy.lastHitTowerId &&
        enemy.lastHitTowerId !== sourceTower.state.id &&
        enemy.lastHitArchetype !== sourceTower.state.archetype &&
        enemy.lastHitPadId &&
        prevTimeDelta <= 1.5
      ) {
        const padA = this.levelConfig.padMap[sourceTower.state.padId];
        if (padA && padA.adjacentPadIds.includes(enemy.lastHitPadId)) {
          const padB = this.levelConfig.padMap[enemy.lastHitPadId];
          if (padB) {
            const crossBonus = dmg * 0.15;
            dmg += crossBonus;
            this.crossfireTriggers++;
            _v1.set(padA.position.x, padA.position.y + 2.2, padA.position.z);
            _v2.set(padB.position.x, padB.position.y + 2.2, padB.position.z);
            this.combatVfxPool?.emitCrossfireTether(_v1, _v2);
            this.eventBus.emit('crossfire_triggered', {
              towerAId: sourceTower.state.id,
              towerBId: enemy.lastHitTowerId,
              bonusDamage: crossBonus,
              posA: padA.position,
              posB: padB.position,
            });
          }
        }
      }
      enemy.lastHitTowerId = sourceTower.state.id;
      enemy.lastHitArchetype = sourceTower.state.archetype;
      enemy.lastHitPadId = sourceTower.state.padId;
      enemy.lastHitTime = this.simTime;
    }

    // Brittle Frost vulnerability (+25%)
    if (enemy.statuses.chillTimer > 0 && enemy.statuses.brittleBonus > 0) {
      dmg *= 1 + enemy.statuses.brittleBonus;
    }

    // Trueflight Marksmen (+50% crit vs any status effect)
    if (
      sourceTower &&
      sourceTower.state.archetype === TowerArchetype.ElvenWatchtower &&
      sourceTower.state.tier === 3 &&
      sourceTower.state.branch === TowerBranch.PathB
    ) {
      const hasStatus =
        enemy.statuses.chillTimer > 0 ||
        enemy.statuses.burnTimer > 0 ||
        enemy.statuses.sunderStacks > 0 ||
        enemy.statuses.joltTimer > 0;
      if (hasStatus) {
        dmg *= 1.5;
      }
    }

    // Giantslayer (+40% vs Elites/Bosses)
    if (
      sourceTower &&
      sourceTower.state.archetype === TowerArchetype.IronwoodBallista &&
      sourceTower.state.tier === 3 &&
      sourceTower.state.branch === TowerBranch.PathB &&
      (enemy.isElite || enemy.isBoss)
    ) {
      dmg *= 1.4;
    }

    // Dark Ward absorption (Wizard's Beacon deals 2x to Wards)
    let remainingDmg = dmg;
    if (enemy.ward > 0) {
      const wardMult = opts.wardMultiplier ?? 1.0;
      const wardDmg = remainingDmg * wardMult;
      const absorbed = Math.min(enemy.ward, wardDmg);
      enemy.ward -= absorbed;
      if (enemy.ward <= 0.1) {
        enemy.ward = 0;
        if (enemy.wardMesh) enemy.wardMesh.visible = false;
      }
      remainingDmg = Math.max(0, (wardDmg - absorbed) / wardMult);
    }

    // Armor mitigation (Flat Armor then Percentage Armor)
    let finalHpDmg = remainingDmg;
    if (finalHpDmg > 0 && !opts.ignoreAllArmor) {
      // Boss phase adjusts armor dynamically
      const phaseArmorMult =
        enemy.isBoss && enemy.bossPhase === 'Ironclad'
          ? 1.5
          : enemy.isBoss
            ? 0.5
            : 1.0;
      const effectiveFlat = opts.ignoreFlatArmor
        ? 0
        : Math.max(0, enemy.flatArmor * phaseArmorMult - enemy.statuses.sunderStacks * 3);
      const afterFlat = Math.max(1, finalHpDmg - effectiveFlat);
      const pct = Math.min(0.7, enemy.percentArmor * phaseArmorMult);
      finalHpDmg = afterFlat * (1 - pct);
    }

    // Track damage & overkill telemetry
    const effectiveApplied = Math.min(enemy.hp, finalHpDmg);
    const overkill = Math.max(0, finalHpDmg - enemy.hp);
    this.totalDamageDealt += effectiveApplied;
    this.totalOverkillDamage += overkill;
    if (sourceTower) {
      sourceTower.state.damageDealt += effectiveApplied;
      sourceTower.state.overkillDamage += overkill;
    }

    if (
      enemy.armorShed &&
      enemy.armorShedTimer <= 0 &&
      enemy.archetype === EnemyArchetype.IroncladOrc
    ) {
      finalHpDmg *= 1.25;
    }

    enemy.hp -= finalHpDmg;
    enemy.hitFlashTimer = 0.14;
    // Virtual hit zone resolution (head / torso / legs) & directional blood spray
    const scale = ENEMY_CONFIGS[enemy.archetype].scale;
    const hitRoll = Math.random();
    enemy.lastHitZone = hitRoll < 0.22 ? 'head' : hitRoll < 0.72 ? 'torso' : 'legs';
    const zoneKick = enemy.lastHitZone === 'head' ? 1.25 : enemy.lastHitZone === 'legs' ? 0.75 : 1.0;
    const massKick = enemy.archetype === EnemyArchetype.IroncladOrc && !enemy.armorShed ? 0.45 : 1.0;
    enemy.flinchVel = Math.min(12, enemy.flinchVel + 6.5 * zoneKick * massKick);
    const hitY =
      enemy.position.y +
      (enemy.lastHitZone === 'head' ? 1.35 : enemy.lastHitZone === 'torso' ? 0.85 : 0.3) * scale;
    let dirX = enemy.heading.x;
    let dirZ = enemy.heading.z;
    if (sourceTower) {
      const pad = this.levelConfig.padMap[sourceTower.state.padId];
      if (pad) {
        const dx = enemy.position.x - pad.position.x;
        const dz = enemy.position.z - pad.position.z;
        const len = Math.hypot(dx, dz) || 1;
        dirX = dx / len;
        dirZ = dz / len;
      }
    }
    this.emitBloodSpray(
      enemy.position.x,
      hitY,
      enemy.position.z,
      enemy.position.y,
      dirX,
      dirZ,
      opts.isCombo ? 8 : 4,
    );
    triggerHitFlinch(enemy.locoState, _v1.set(dirX, 0, dirZ), zoneKick * massKick);
    if (opts.isCombo || rawDamage >= enemy.maxHp * 0.25) {
      this.stampBloodDecal(enemy.position.x, enemy.position.z, enemy.position.y, 0.85);
    }

    if (
      enemy.archetype === EnemyArchetype.IroncladOrc &&
      !enemy.armorShed &&
      enemy.hp > 0 &&
      enemy.hp / enemy.maxHp <= 0.35
    ) {
      enemy.armorShed = true;
      enemy.armorShedTimer = 0.3;
      enemy.armorShedDebrisSpawned = false;
      enemy.flatArmor = 0;
    }

    if (enemy.hp <= 0) {
      const isMassive =
        !!opts.isCombo ||
        sourceTower?.state.archetype === TowerArchetype.DwarvenTrebuchet ||
        (sourceTower?.state.tier ?? 1) >= 3;
      if (
        enemy.archetype === EnemyArchetype.GoblinSkirmisher &&
        !isMassive &&
        enemy.woundedKneelTimer === 0
      ) {
        enemy.hp = Math.max(1, enemy.maxHp * 0.15);
        enemy.woundedKneelTimer = 0.75;
      } else {
        this.killEnemy(enemy, sourceTower, !!opts.isCombo);
      }
    }
  }

  private getComboMultiplier(enemy: ActiveEnemy, sourceTower: ActiveTower | null): number {
    let mult = 1.0;
    if (enemy.statuses.joltTimer > 0) mult += 0.2;
    if (sourceTower) {
      mult += sourceTower.state.auraComboBuff;
      if (sourceTower.state.socketedRunestone === RunestoneId.CatalystGem) {
        mult += 0.35;
      }
    }
    return mult;
  }

  private triggerCombo(
    combo: ComboType,
    enemy: ActiveEnemy,
    sourceTower: ActiveTower,
    baseHitDamage: number,
  ): void {
    const meta = COMBO_META[combo];
    const comboMult = this.getComboMultiplier(enemy, sourceTower);
    this.totalComboTriggers++;
    sourceTower.state.comboTriggers++;
    audioEngine.playCombo(combo, enemy.position.x);

    const pos = { x: enemy.position.x, y: enemy.position.y + 1.5, z: enemy.position.z };
    this.spawnFloater(meta.label, meta.color, pos, true);

    let bonusDamage = 0;

    if (combo === ComboType.Shatter) {
      enemy.statuses.chillTimer = 0;
      bonusDamage = baseHitDamage * 0.65 * comboMult;
      this.combatVfxPool?.emitShatter(enemy.position);
      this.applyDamage(enemy, bonusDamage, sourceTower, { isCombo: true, allowCrossfire: false });

      // Ice shards damage nearby enemies in 2.6 radius
      const shardDmg = baseHitDamage * 0.35 * comboMult;
      for (const other of this.activeEnemies) {
        if (!other.alive || other.id === enemy.id) continue;
        if (other.position.distanceTo(enemy.position) <= 2.6) {
          this.applyDamage(other, shardDmg, sourceTower, { isCombo: true, allowCrossfire: false });
        }
      }
    } else if (combo === ComboType.StormBreak) {
      // Strip 50% of current Dark Ward instantly & extend slow by 1s
      const wardStrip = enemy.ward * 0.5;
      enemy.ward = Math.max(0, enemy.ward - wardStrip);
      if (enemy.ward <= 0.1 && enemy.wardMesh) enemy.wardMesh.visible = false;
      enemy.statuses.chillTimer += 1.0;
      bonusDamage = baseHitDamage * 0.45 * comboMult + wardStrip;
      this.combatVfxPool?.emitStormBreak(enemy.position);
      this.applyDamage(enemy, baseHitDamage * 0.45 * comboMult, sourceTower, {
        isCombo: true,
        wardMultiplier: 2.0,
        allowCrossfire: false,
      });
    } else if (combo === ComboType.FrostfireBurst) {
      enemy.statuses.burnTimer = 0;
      enemy.statuses.stunTimer = Math.max(enemy.statuses.stunTimer, 0.75);
      const maxHpBlast = Math.min(enemy.maxHp * 0.12, enemy.isBoss ? 320 : 9999) * comboMult;
      bonusDamage = maxHpBlast;
      this.combatVfxPool?.emitFrostfireBurst(enemy.position);
      for (const other of this.activeEnemies) {
        if (!other.alive) continue;
        if (other.position.distanceTo(enemy.position) <= 2.5) {
          other.statuses.stunTimer = Math.max(other.statuses.stunTimer, 0.75);
          this.applyDamage(other, maxHpBlast, sourceTower, {
            ignoreFlatArmor: true,
            isCombo: true,
            allowCrossfire: false,
          });
        }
      }
    } else if (combo === ComboType.ArmorCrush) {
      // Bypass 100% armor + guaranteed 1.75x crit
      bonusDamage = baseHitDamage * 0.75 * comboMult;
      this.combatVfxPool?.emitArmorCrush(enemy.position);
      this.applyDamage(enemy, baseHitDamage * 1.75 * comboMult, sourceTower, {
        ignoreAllArmor: true,
        isCombo: true,
        allowCrossfire: false,
      });
    }

    this.eventBus.emit('combo_triggered', {
      combo,
      enemyId: enemy.id,
      bonusDamage,
      position: pos,
    });
  }

  private killEnemy(enemy: ActiveEnemy, killer: ActiveTower | null, byCombo: boolean): void {
    if (!enemy.alive) return;
    enemy.alive = false;

    let bounty = enemy.bountyGold;
    if (byCombo) {
      this.comboKills++;
      bounty = Math.round(bounty * 1.15);
    }
    if (killer) {
      killer.state.kills++;
      if (killer.state.socketedRunestone === RunestoneId.PlunderSigil) {
        bounty = Math.round(bounty * 1.2);
      }
    }

    this.gold += bounty;
    this.cumulativeGoldEarned += bounty;
    audioEngine.playKill(enemy.position.x);
    _tmpColor.set(ENEMY_CONFIGS[enemy.archetype].accentHex);
    _v1.set(enemy.position.x, enemy.position.y + 0.55, enemy.position.z);
    this.combatVfxPool?.emitBurst(_v1, _tmpColor.getHex(), 10, 4.2);

    if (byCombo) {
      this.spawnFloater(`+${bounty}G`, '#fde68a', { x: enemy.position.x, y: enemy.position.y + 1.1, z: enemy.position.z }, false);
    }

    // Brood Spider splits into 3 fast Broodlings on death!
    if (ENEMY_CONFIGS[enemy.archetype].splitsOnDeath) {
      for (let i = 0; i < 3; i++) {
        const offset = Math.max(0, enemy.distance - 0.6 + i * 0.45);
        this.spawnEnemy(EnemyArchetype.Broodling, enemy.lane, offset);
      }
    }

    this.eventBus.emit('enemy_killed', {
      enemyId: enemy.id,
      archetype: enemy.archetype,
      bountyGold: bounty,
      byCombo,
      position: { x: enemy.position.x, y: enemy.position.y, z: enemy.position.z },
    });

    if (this.enemyInstancedRenderer) {
      const killerPad = killer ? this.levelConfig.padMap[killer.state.padId] : undefined;
      if (killerPad) {
        _v1.set(
          enemy.position.x - killerPad.position.x,
          0,
          enemy.position.z - killerPad.position.z,
        );
      } else {
        _v1.copy(enemy.heading);
      }
      if (_v1.lengthSq() < 0.001) _v1.copy(enemy.heading);
      else _v1.normalize();
      const isMassiveHit =
        byCombo ||
        killer?.state.archetype === TowerArchetype.DwarvenTrebuchet ||
        (killer?.state.tier ?? 1) >= 3;
      const standardMult = enemy.archetype === EnemyArchetype.IroncladOrc ? 0.14 : 0.28;
      _v1.multiplyScalar(isMassiveHit ? 1.35 : standardMult);
      this.stampBloodDecal(
        enemy.position.x,
        enemy.position.z,
        enemy.position.y,
        isMassiveHit ? 1.35 : 0.95,
      );
      this.enemyInstancedRenderer.spawnKnockout(
        enemy.archetype,
        enemy.position,
        _v1,
        ENEMY_CONFIGS[enemy.archetype].scale,
      );
    }

    if (this.pinnedEnemyId === enemy.id) this.pinnedEnemyId = null;
    if (this.hoveredEnemyId === enemy.id) this.hoveredEnemyId = null;

    // Hide immediately; actual splice from activeEnemies + pool return happens in sweepDeadEnemies()
    // so the object reference can never be re-popped while still present in activeEnemies.
    enemy.locoState.isDying = true;
    enemy.meshRoot.visible = false;
  }

  // ==================== TOWER TARGETING (12 Hz) & FIRING ====================

  private acquireTarget(tower: ActiveTower): ActiveEnemy | null {
    const pad = this.levelConfig.padMap[tower.state.padId];
    if (!pad) return null;
    const cfg = TOWER_CONFIGS[tower.state.archetype];
    const rangeSq = tower.state.effectiveRange * tower.state.effectiveRange;
    const priority = tower.state.priority;

    let best: ActiveEnemy | null = null;
    let bestScore = -Infinity;

    for (const enemy of this.activeEnemies) {
      if (!enemy.alive) continue;
      if (enemy.isAir && !cfg.canHitAir) continue;
      if (!enemy.isAir && !cfg.canHitGround) continue;

      const dx = enemy.position.x - pad.position.x;
      const dz = enemy.position.z - pad.position.z;
      const distSq = dx * dx + dz * dz;
      if (distSq > rangeSq) continue;

      let score = 0;
      if (priority === TargetingPriority.First) score = enemy.progress;
      else if (priority === TargetingPriority.Last) score = -enemy.progress;
      else if (priority === TargetingPriority.Strongest) score = enemy.hp + enemy.ward;
      else if (priority === TargetingPriority.Weakest) score = -(enemy.hp + enemy.ward);
      else if (priority === TargetingPriority.Closest) score = -distSq;
      else if (priority === TargetingPriority.HighestArmor) score = enemy.flatArmor * 10 + enemy.hp * 0.01;
      else if (priority === TargetingPriority.SpecialWarded) {
        score =
          (enemy.ward > 0 ? 1000 : 0) +
          (ENEMY_CONFIGS[enemy.archetype].healsNearby ? 850 : 0) +
          (enemy.isBoss ? 500 : 0) +
          enemy.progress;
      }

      if (score > bestScore) {
        bestScore = score;
        best = enemy;
      }
    }
    return best;
  }

  private updateTowerMuzzlePosition(
    tower: ActiveTower,
    pad: { position: Vec3Data },
  ): void {
    const pose = tower.muzzlePose;
    _muzzleLocal.copy(pose.localOffset);
    if (tower.state.archetype === TowerArchetype.IronwoodBallista) {
      _muzzleLocal.x += tower.fireSide * 0.15;
    }

    const localPitch =
      pose.restPitch +
      tower.pitch +
      (pose.releasePitch - pose.restPitch) * tower.recoil;
    _muzzlePitchEuler.set(localPitch, 0, 0, 'XYZ');
    _muzzlePitchQuat.setFromEuler(_muzzlePitchEuler);
    _muzzleLocal.applyQuaternion(_muzzlePitchQuat).add(pose.pitchOffset);
    _muzzleLocal.z += (pose.recoilZ - pose.restZ) * tower.recoil;

    _muzzlePivot.set(0, pose.yawPivotY, 0);
    _muzzleYawQuat.setFromAxisAngle(_muzzleUp, tower.yaw);
    _muzzleLocal.applyQuaternion(_muzzleYawQuat).add(_muzzlePivot);
    tower.muzzlePos
      .copy(_muzzleLocal)
      .add(_muzzlePivot.set(pad.position.x, pad.position.y, pad.position.z));
  }

  private aimTowerAtTarget(tower: ActiveTower, target: ActiveEnemy, dt: number): void {
    const pad = this.levelConfig.padMap[tower.state.padId];
    if (!pad) return;
    if (
      tower.state.archetype === TowerArchetype.FrostRuneCairn ||
      tower.state.archetype === TowerArchetype.WizardsBeacon
    ) {
      return;
    }

    const dx = target.position.x - pad.position.x;
    const dz = target.position.z - pad.position.z;
    const targetYaw = Math.atan2(dx, dz);
    let yawDiff = targetYaw - tower.yaw;
    if (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    else if (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    tower.yaw += yawDiff * (1 - Math.exp(-dt * 12));

    if (
      tower.state.archetype === TowerArchetype.ElvenWatchtower ||
      tower.state.archetype === TowerArchetype.IronwoodBallista
    ) {
      const horizDist = Math.hypot(dx, dz);
      const dy = target.position.y + 0.8 - tower.muzzlePos.y;
      const targetPitch = THREE.MathUtils.clamp(
        -Math.atan2(dy, Math.max(0.5, horizDist)),
        -0.45,
        0.45,
      );
      tower.pitch = THREE.MathUtils.lerp(tower.pitch, targetPitch, 1 - Math.exp(-dt * 10));
    }

    tower.turret.rotation.y = tower.yaw;
    this.updateTowerMuzzlePosition(tower, pad);
  }

  private fireTower(tower: ActiveTower, target: ActiveEnemy): void {
    const tState = tower.state;
    const stats = this.getTowerTierStats(tState);
    tState.hitCounter++;

    const appliesChillRune =
      tState.socketedRunestone === RunestoneId.FrostEtchedRune && tState.hitCounter % 4 === 0;
    const appliesSunderRune = tState.socketedRunestone === RunestoneId.SunderRune;

    const pad = this.levelConfig.padMap[tState.padId];
    if (!pad) return;

    if (tState.archetype === TowerArchetype.IronwoodBallista) {
      tower.fireSide = -tower.fireSide;
    }
    this.updateTowerMuzzlePosition(tower, pad);
    audioEngine.playShot(tState.archetype, pad.position.x);

    tower.recoil = 1.0;

    if (tState.archetype === TowerArchetype.FrostRuneCairn) {
      // Base-centered frost pulse hitting all ground enemies in range
      _v1.set(pad.position.x, pad.position.y + 0.35, pad.position.z);
      this.combatVfxPool?.emitFrostPulse(_v1, tState.effectiveRange);

      const chillStrength = tState.tier >= 2 ? 0.4 : 0.35;
      const chillDur = tState.tier >= 2 ? 3.2 : 3.0;
      const isBrittle = tState.tier === 3 && tState.branch === TowerBranch.PathB;
      const isRimeWard = tState.tier === 3 && tState.branch === TowerBranch.PathA;

      for (const e of this.activeEnemies) {
        if (!e.alive || e.isAir) continue;
        const dist = Math.hypot(e.position.x - pad.position.x, e.position.z - pad.position.z);
        if (dist <= tState.effectiveRange) {
          // Check FROSTFIRE BURST combo if enemy is Burning!
          if (e.statuses.burnTimer > 0) {
            this.triggerCombo(ComboType.FrostfireBurst, e, tower, tState.effectiveDamage);
          }
          if (e.alive) {
            e.statuses.chillTimer = Math.max(e.statuses.chillTimer, chillDur);
            e.statuses.chillStrength = Math.max(e.statuses.chillStrength, chillStrength);
            if (isBrittle) e.statuses.brittleBonus = 0.25;
            if (appliesSunderRune) this.applySunder(e, 1);
            this.applyDamage(e, tState.effectiveDamage, tower);
          }
        }
      }

      if (isRimeWard) {
        _v1.set(pad.position.x, pad.position.y + 0.16, pad.position.z);
        this.spawnGroundRune(_v1, tState.effectiveRange * 0.92, tState.id);
      }
      return;
    }

    if (tState.archetype === TowerArchetype.WizardsBeacon) {
      // Chain lightning! Check STORM-BREAK if primary target is Chilled
      let maxChains = stats.chainCount;
      const stormBreakTriggered = target.statuses.chillTimer > 0;
      if (stormBreakTriggered) {
        maxChains += 3;
        this.triggerCombo(ComboType.StormBreak, target, tower, tState.effectiveDamage);
      }

      const isTempest = tState.tier === 3 && tState.branch === TowerBranch.PathA;
      this._beaconHitSet.clear();
      this._beaconChainPoints[0].copy(tower.muzzlePos);
      let chainCount = 1;
      let current: ActiveEnemy | null = target;

      for (let bounce = 0; bounce < maxChains && current; bounce++) {
        this._beaconHitSet.add(current.id);
        if (chainCount < this._beaconChainPoints.length) {
          this._beaconChainPoints[chainCount].set(
            current.position.x,
            current.position.y + 0.9,
            current.position.z,
          );
          chainCount++;
        }

        if (isTempest) {
          current.statuses.joltTimer = Math.max(current.statuses.joltTimer, 3.0);
        }
        if (appliesSunderRune) this.applySunder(current, 1);
        if (appliesChillRune) {
          current.statuses.chillTimer = Math.max(current.statuses.chillTimer, 2.5);
          current.statuses.chillStrength = Math.max(current.statuses.chillStrength, 0.35);
        }

        const bounceDmg = tState.effectiveDamage * Math.pow(0.88, bounce);
        this.applyDamage(current, bounceDmg, tower, { wardMultiplier: 2.0 });

        // Find next nearest unhit enemy within 4.6 units
        let next: ActiveEnemy | null = null;
        let minD = 4.6;
        for (const cand of this.activeEnemies) {
          if (!cand.alive || this._beaconHitSet.has(cand.id)) continue;
          const d = cand.position.distanceTo(current.position);
          if (d < minD) {
            minD = d;
            next = cand;
          }
        }
        current = next;
      }

      this.combatVfxPool?.emitLightningChain(
        this._beaconChainPoints,
        chainCount,
        stormBreakTriggered,
      );
      return;
    }

    // Projectile-based towers (Elven Watchtower, Dwarven Trebuchet, Ironwood Ballista)
    const proj = this.projectilePool.find((p) => !p.active);
    if (!proj) return;

    proj.active = true;
    proj.sourceTowerId = tState.id;
    proj.sourceArchetype = tState.archetype;
    proj.sourcePadId = tState.padId;
    proj.targetEnemyId = target.id;
    proj.startPos.copy(tower.muzzlePos);
    proj.pos.copy(tower.muzzlePos);
    proj.prevPos.copy(tower.muzzlePos);
    proj.targetPos.set(target.position.x, target.position.y + 0.8, target.position.z);
    proj.direction.subVectors(proj.targetPos, proj.startPos).normalize();
    proj.age = 0;
    proj.trailAccum = 0;
    proj.spinPhase = Math.random() * Math.PI * 2;
    proj.damage = tState.effectiveDamage;
    proj.splashRadius = tState.effectiveSplash;
    proj.hitEnemyIds.clear();
    proj.appliesBurn =
      tState.archetype === TowerArchetype.DwarvenTrebuchet &&
      tState.tier === 3 &&
      tState.branch === TowerBranch.PathA;
    proj.appliesStun =
      tState.archetype === TowerArchetype.DwarvenTrebuchet &&
      tState.tier === 3 &&
      tState.branch === TowerBranch.PathB;
    proj.appliesSunder =
      appliesSunderRune ||
      (tState.archetype === TowerArchetype.ElvenWatchtower &&
        tState.tier === 3 &&
        tState.branch === TowerBranch.PathA);
    proj.appliesChill = appliesChillRune;

    const dist = proj.startPos.distanceTo(proj.targetPos);

    if (tState.archetype === TowerArchetype.DwarvenTrebuchet) {
      proj.kind = 'boulder';
      proj.flightDuration = Math.max(0.35, dist / 14);
      proj.arcHeight = 3.8;
      proj.pierceLeft = 0;
      proj.visualScale = 1.45;
      proj.colorHex = proj.appliesBurn ? 0xff7a2f : proj.appliesStun ? 0xe2c799 : 0xffffff;
    } else if (tState.archetype === TowerArchetype.IronwoodBallista) {
      const isSkewer = tState.tier === 3 && tState.branch === TowerBranch.PathA;
      proj.kind = isSkewer ? 'pierce' : 'bolt';
      proj.flightDuration = isSkewer ? 0.52 : Math.max(0.14, dist / 34);
      proj.arcHeight = 0.2;
      proj.pierceLeft = isSkewer ? 4 : 0;
      proj.visualScale = isSkewer ? 1.32 : 1.15;
      proj.colorHex = isSkewer ? 0xfca5a5 : 0xfff3c4;
    } else {
      proj.kind = 'arrow';
      proj.flightDuration = Math.max(0.11, dist / 30);
      proj.arcHeight = 0.65;
      proj.pierceLeft = 0;
      proj.visualScale = 1.15;
      proj.colorHex = appliesChillRune ? 0x93c5fd : proj.appliesSunder ? 0xfef08a : 0xffffff;
    }
  }

  private applySunder(enemy: ActiveEnemy, stacks: number): void {
    enemy.statuses.sunderStacks = Math.min(5, enemy.statuses.sunderStacks + stacks);
    enemy.statuses.sunderTimer = 4.0;
  }

  private resolveProjectileImpact(proj: PooledProjectile): void {
    const tower = this.towerById.get(proj.sourceTowerId) ?? null;

    if (proj.kind === 'boulder' && proj.splashRadius > 0) {
      audioEngine.playBoulderImpact(proj.targetPos.x);
      this.combatVfxPool?.emitBoulderImpact(proj.targetPos, proj.splashRadius, proj.appliesBurn);
      for (const e of this.activeEnemies) {
        if (!e.alive || e.isAir) continue;
        const d = Math.hypot(e.position.x - proj.targetPos.x, e.position.z - proj.targetPos.z);
        if (d <= proj.splashRadius) {
          this.resolveHeavyHitOnEnemy(e, proj, tower);
        }
      }
    } else {
      if (proj.kind === 'arrow') {
        this.combatVfxPool?.emitArrowImpact(proj.pos, proj.appliesChill, proj.appliesSunder);
      } else {
        this.combatVfxPool?.emitBoltImpact(proj.pos, proj.kind === 'pierce');
      }
      const target = this.activeEnemies.find((e) => e.id === proj.targetEnemyId && e.alive);
      if (target) {
        this.resolveHeavyHitOnEnemy(target, proj, tower);
      }
    }
  }

  private resolveHeavyHitOnEnemy(
    enemy: ActiveEnemy,
    proj: PooledProjectile,
    tower: ActiveTower | null,
  ): void {
    if (!enemy.alive) return;

    const isDetonator =
      proj.sourceArchetype === TowerArchetype.DwarvenTrebuchet ||
      proj.sourceArchetype === TowerArchetype.IronwoodBallista;

    let armorCrushHandledDamage = false;

    if (isDetonator && tower) {
      // ARMOR CRUSH (Sundered >= 3 stacks + Ballista or Trebuchet)
      if (enemy.statuses.sunderStacks >= 3) {
        this.triggerCombo(ComboType.ArmorCrush, enemy, tower, proj.damage);
        armorCrushHandledDamage = true;
      }
      // SHATTER (Chilled + Trebuchet or Ballista)
      if (enemy.alive && enemy.statuses.chillTimer > 0) {
        this.triggerCombo(ComboType.Shatter, enemy, tower, proj.damage);
      }
    }

    if (enemy.alive && !armorCrushHandledDamage) {
      this.applyDamage(enemy, proj.damage, tower);
    }

    if (enemy.alive) {
      if (proj.appliesSunder) this.applySunder(enemy, 1);
      if (proj.appliesChill) {
        enemy.statuses.chillTimer = Math.max(enemy.statuses.chillTimer, 2.5);
        enemy.statuses.chillStrength = Math.max(enemy.statuses.chillStrength, 0.35);
      }
      if (proj.appliesBurn) {
        enemy.statuses.burnTimer = 4.0;
        enemy.statuses.burnDps = 18;
        enemy.statuses.burnSourceTowerId = proj.sourceTowerId;
      }
      if (proj.appliesStun) {
        enemy.statuses.stunTimer = Math.max(enemy.statuses.stunTimer, 0.6);
      }
    }
  }

  // ==================== VFX & FLOATING TEXT POOLING ====================

  private spawnGroundRune(pos: THREE.Vector3, radius: number, sourceTowerId: string): void {
    const rune = this.groundRunePool.find((r) => !r.active) ?? this.groundRunePool[0];
    rune.active = true;
    rune.position.copy(pos);
    rune.radius = radius;
    rune.age = 0;
    rune.duration = 4.0;
    rune.tickTimer = 0.4;
    rune.sourceTowerId = sourceTowerId;
    rune.mesh.position.copy(pos);
    rune.mesh.scale.setScalar(radius);
    rune.mesh.visible = true;
  }

  private spawnFloater(text: string, color: string, worldPos: Vec3Data, isCombo: boolean): void {
    if (this.floatingTexts.length > 26) this.floatingTexts.shift();
    this.floatingTexts.push({
      id: this.nextFloaterId++,
      text,
      color,
      worldPos: { ...worldPos },
      isCombo,
      age: 0,
      duration: isCombo ? 1.25 : 0.85,
    });
  }

  private showBanner(msg: string, duration = 3.2): void {
    this.bannerMessage = msg;
    this.bannerTimer = duration;
  }

  // ==================== MAIN SIMULATION & RENDER LOOP ====================

  private tick = (): void => {
    if (this.disposed) return;
    if (typeof document !== 'undefined' && document.hidden) {
      audioEngine.setPaused(true);
      this.syncMusicPaused(true);
      this.lastFrameTs = performance.now();
      this.frameId = requestAnimationFrame(this.tick);
      return;
    }
    audioEngine.setPaused(this.isPaused);
    this.syncMusicPaused(this.isPaused);

    const now = performance.now();
    const realDt = Math.min(0.05, (now - this.lastFrameTs) / 1000);
    this.lastFrameTs = now;
    if (realDt > 0.0001) {
      const instFps = 1 / realDt;
      this.smoothedFps = this.smoothedFps * 0.9 + instFps * 0.1;
      this.smoothedFrameMs = this.smoothedFrameMs * 0.9 + realDt * 1000 * 0.1;
    }

    this.updateCamera(realDt);
    this.updateAmbientAnimations(realDt);

    if (!this.isPaused && this.phase !== GamePhase.Victory && this.phase !== GamePhase.Defeat) {
      const simDt = realDt * this.timeScale;
      this.stepSimulation(simDt);
    }

    this.updateVfxAndFloaters(realDt);
    this.syncProjectilesToVfxPool();
    this.combatVfxPool?.update(realDt);
    this.syncEnemyInstancedRenderer(this.isPaused ? 0 : realDt * this.timeScale);
    this.syncTowerInstancedRenderer();
    this.renderer.info.reset();
    this.effectComposer.render();
    this.recordTelemetryCheckpoints();
    this.projectWorldOverlays();

    this.hudSyncAccumulator += realDt;
    if (this.hudSyncAccumulator >= 0.14) {
      this.hudSyncAccumulator = 0;
      this.emitHudSnapshot();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private updateCamera(dt: number): void {
    // WASD / Arrow camera pan relative to camera yaw
    const panSpeed = 16 * dt;
    let forward = 0;
    let right = 0;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) forward += 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) forward -= 1;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) right += 1;
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) right -= 1;

    if (forward !== 0 || right !== 0) {
      const sin = Math.sin(this.camYaw);
      const cos = Math.cos(this.camYaw);
      this.targetCamTarget.x += (right * cos - forward * sin) * panSpeed;
      this.targetCamTarget.z += (-right * sin - forward * cos) * panSpeed;
      const isBarrowBend = this.currentLevelId === LevelId.BarrowBendSwitchbacks;
      this.targetCamTarget.x = THREE.MathUtils.clamp(
        this.targetCamTarget.x,
        isBarrowBend ? -26 : -14,
        isBarrowBend ? 26 : 14,
      );
      this.targetCamTarget.z = THREE.MathUtils.clamp(
        this.targetCamTarget.z,
        isBarrowBend ? -18 : -10,
        isBarrowBend ? 18 : 10,
      );
    }

    const lambda = 10;
    this.camYaw = THREE.MathUtils.damp(this.camYaw, this.targetCamYaw, lambda, dt);
    this.camPitch = THREE.MathUtils.damp(this.camPitch, this.targetCamPitch, lambda, dt);
    this.camDistance = THREE.MathUtils.damp(this.camDistance, this.targetCamDistance, lambda, dt);
    this.camTarget.x = THREE.MathUtils.damp(this.camTarget.x, this.targetCamTarget.x, lambda, dt);
    this.camTarget.z = THREE.MathUtils.damp(this.camTarget.z, this.targetCamTarget.z, lambda, dt);

    this.updateCameraTransform();
  }

  private updateCameraTransform(): void {
    const horiz = Math.cos(this.camPitch) * this.camDistance;
    const y = Math.sin(this.camPitch) * this.camDistance;
    this.camera.position.set(
      this.camTarget.x + Math.sin(this.camYaw) * horiz,
      y,
      this.camTarget.z + Math.cos(this.camYaw) * horiz,
    );
    this.camera.lookAt(this.camTarget);
  }

  private readonly _critterQuat = new THREE.Quaternion();
  private readonly _critterUp = new THREE.Vector3(0, 1, 0);
  private readonly _critterMat = new THREE.Matrix4();

  private updateAmbientAnimations(dt: number): void {
    const t = performance.now() * 0.001;
    const lw = this.arena.arenaRoot.userData.livingWorld as
      | {
          critterMesh: THREE.InstancedMesh;
          critterHeadMesh: THREE.InstancedMesh;
          critters: Array<{ x: number; z: number; radius: number; speed: number; phase: number; scale: number; isHobbit: boolean }>;
        }
      | undefined;
    if (lw) {
      for (let i = 0; i < lw.critters.length; i++) {
        const c = lw.critters[i];
        const ang = t * c.speed + c.phase;
        const cx = c.x + Math.cos(ang) * c.radius;
        const cz = c.z + Math.sin(ang) * c.radius;
        const hop = Math.abs(Math.sin(t * 5.0 + c.phase)) * 0.12 * c.scale;
        _v1.set(cx, 0.28 * c.scale + hop, cz);
        _v2.set(c.scale, c.scale, c.scale);
        this._critterQuat.setFromAxisAngle(this._critterUp, -ang);
        this._critterMat.compose(_v1, this._critterQuat, _v2);
        lw.critterMesh.setMatrixAt(i, this._critterMat);

        _v1.set(cx, 0.65 * c.scale + hop, cz);
        this._critterMat.compose(_v1, this._critterQuat, _v2);
        lw.critterHeadMesh.setMatrixAt(i, this._critterMat);
      }
      lw.critterMesh.instanceMatrix.needsUpdate = true;
      lw.critterHeadMesh.instanceMatrix.needsUpdate = true;
    }
    // Flicker Citadel braziers gently
    for (let i = 0; i < this.arena.citadelBraziers.length; i++) {
      const b = this.arena.citadelBraziers[i];
      const s = 0.9 + Math.sin(t * 7 + i * 2) * 0.14;
      b.scale.set(s, s * 1.15, s);
    }

    // Spin Frost Cairn crystals & Wizard's Beacon orbs gently; decay firing recoil
    this.activeTowers.forEach((tower) => {
      if (
        tower.state.archetype === TowerArchetype.FrostRuneCairn ||
        tower.state.archetype === TowerArchetype.WizardsBeacon
      ) {
        tower.turret.rotation.y += dt * 1.3;
        tower.yaw += dt * 1.3;
      }
      if (tower.recoil > 0) {
        const decayRate = tower.state.archetype === TowerArchetype.DwarvenTrebuchet ? 4.0 : 8.0;
        tower.recoil *= Math.exp(-dt * decayRate);
        if (tower.recoil < 0.002) tower.recoil = 0;
      }
      const pad = this.levelConfig.padMap[tower.state.padId];
      if (pad) this.updateTowerMuzzlePosition(tower, pad);
    });

    this.arena?.arenaRoot?.userData?.updateLevelEnv?.(dt, performance.now() * 0.001);

    // Animate Pre-Wave Flow Arrows along lanes used in the upcoming wave
    const showArrows = this.phase === GamePhase.Planning;
    if (showArrows) {
      const nextWave = getWaveConfig(this.waveNumber, this.currentLevelId);
      this._activeLanesScratch.clear();
      for (const g of nextWave.groups) {
        this._activeLanesScratch.add(g.lane);
      }
    }

    for (const laneKey in this.arena.flowArrowGroups) {
      const lane = laneKey as LaneId;
      const group = this.arena.flowArrowGroups[lane];
      const laneData = this.lanes[lane];
      if (!group || !laneData) continue;
      group.visible = showArrows && this._activeLanesScratch.has(lane);
      if (!group.visible) continue;
      const curve = laneData.curve;
      const isAirLane =
        lane === LaneId.AerialCorridor ||
        lane === LaneId.CausewayAerial ||
        lane === LaneId.ChokeAerial ||
        lane === LaneId.BranchAerial ||
        lane === LaneId.BreachAerial ||
        lane === LaneId.BarrowBendAerial;
      for (const child of group.children) {
        child.userData.phase = (child.userData.phase + dt * 0.16) % 1;
        curve.getPointAt(child.userData.phase, _v2);
        curve.getTangentAt(child.userData.phase, _v3);
        child.position.set(_v2.x, _v2.y + (isAirLane ? 0.15 : 0.35), _v2.z);
        _v1.copy(child.position).add(_v3);
        child.lookAt(_v1);
      }
    }
  }

  private syncMusicPaused(paused: boolean): void {
    if (this.lastMusicPaused === paused) return;
    this.lastMusicPaused = paused;
    musicEngine.setPaused(paused);
  }

  private syncMusicStage(): void {
    if (this.phase === GamePhase.Victory || this.phase === GamePhase.Defeat) return;
    let hasBoss = false;
    for (let i = 0; i < this.activeEnemies.length; i++) {
      const e = this.activeEnemies[i];
      if (e.alive && e.isBoss) {
        hasBoss = true;
        break;
      }
    }
    let nextStage: MusicStage;
    if (
      hasBoss ||
      this.lives <= 5 ||
      (this.phase === GamePhase.Combat && this.waveNumber >= 8) ||
      this.waveNumber > 8
    ) {
      nextStage = 'warfare';
    } else if ((this.phase === GamePhase.Combat && this.waveNumber >= 3) || this.waveNumber > 3) {
      nextStage = 'skirmish';
    } else if (this.phase === GamePhase.Combat || this.waveNumber > 1) {
      nextStage = 'clash';
    } else {
      nextStage = 'pastoral';
    }
    if (nextStage !== this.lastMusicStage) {
      this.lastMusicStage = nextStage;
      musicEngine.setStage(nextStage);
    }
  }

  private stepSimulation(dt: number): void {
    this.simTime += dt;

    if (this.isRunestoneBannerActive && this.ownedRunestones.length === 0) {
      this.bannerMessage = null;
      this.bannerTimer = 0;
      this.isRunestoneBannerActive = false;
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) {
        this.bannerMessage = null;
        this.isRunestoneBannerActive = false;
      }
    }

    // Sweep any dead enemies before spawning so pooled instances are never aliased in activeEnemies
    this.sweepDeadEnemies();

    // 1. Wave Phase & Spawning
    if (this.phase === GamePhase.Planning) {
      if (this.autoWave || this.waveNumber > 1) {
        this.preWaveTimer -= dt;
        if (this.preWaveTimer <= 0) {
          this.startCurrentWave(0);
        }
      }
    } else if (this.phase === GamePhase.Combat) {
      this.waveElapsed += dt;
      while (this.spawnQueue.length > 0 && this.spawnQueue[0].spawnTime <= this.waveElapsed) {
        const next = this.spawnQueue.shift()!;
        this.spawnEnemy(next.enemy, next.lane, 0);
      }
    }

    // 2. Step Active Enemies (Movement, Status DoT, Ward Regen, Shaman Heal, Boss Phases)
    for (let i = this.activeEnemies.length - 1; i >= 0; i--) {
      const e = this.activeEnemies[i];
      if (!e.alive) {
        this.activeEnemies.splice(i, 1);
        this.releaseEnemyToPool(e);
        continue;
      }

      // Tick status timers
      if (e.statuses.chillTimer > 0) {
        e.statuses.chillTimer -= dt;
        if (e.statuses.chillTimer <= 0) {
          e.statuses.chillStrength = 0;
          e.statuses.brittleBonus = 0;
        }
      }
      if (e.statuses.sunderTimer > 0) {
        e.statuses.sunderTimer -= dt;
        if (e.statuses.sunderTimer <= 0) e.statuses.sunderStacks = 0;
      }
      if (e.statuses.joltTimer > 0) e.statuses.joltTimer -= dt;
      if (e.statuses.stunTimer > 0) e.statuses.stunTimer -= dt;

      // Burning DoT (bypasses flat armor!)
      if (e.statuses.burnTimer > 0) {
        e.statuses.burnTimer -= dt;
        const src = e.statuses.burnSourceTowerId
          ? this.towerById.get(e.statuses.burnSourceTowerId) ?? null
          : null;
        this.applyDamage(e, e.statuses.burnDps * dt, src, {
          ignoreFlatArmor: true,
          allowCrossfire: false,
        });
        if (!e.alive) {
          this.activeEnemies.splice(i, 1);
          this.releaseEnemyToPool(e);
          continue;
        }
      }

      // Boss alternating Ironclad & Dark-Warded phases (scaled with wave defenseMultiplier)
      if (e.isBoss) {
        e.bossPhaseTimer -= dt;
        if (e.bossPhaseTimer <= 0) {
          e.bossPhaseTimer = 7.5;
          if (e.bossPhase === 'Ironclad') {
            e.bossPhase = 'DarkWarded';
            e.ward = Math.min(e.maxWard, e.ward + e.maxWard * 0.45 * e.defenseMultiplier);
            if (e.wardMesh) e.wardMesh.visible = true;
            this.spawnFloater('DARK WARD PHASE!', '#c4b5fd', { x: e.position.x, y: e.position.y + 4.0, z: e.position.z }, true);
          } else {
            e.bossPhase = 'Ironclad';
            this.spawnFloater('IRONCLAD PHASE!', '#cbd5e1', { x: e.position.x, y: e.position.y + 4.0, z: e.position.z }, true);
          }
        }
      }

      // Dark Ward regeneration
      const cfg = ENEMY_CONFIGS[e.archetype];
      if (cfg.wardRegenPerSec > 0 && e.ward < e.maxWard) {
        if (!e.isBoss || e.bossPhase === 'DarkWarded') {
          e.ward = Math.min(e.maxWard, e.ward + cfg.wardRegenPerSec * e.defenseMultiplier * dt);
          if (e.wardMesh && e.ward > 1) e.wardMesh.visible = true;
        }
      }

      // Dark Shaman periodic AoE healing
      if (cfg.healsNearby) {
        e.healTimer -= dt;
        if (e.healTimer <= 0) {
          e.healTimer = 4.4;
          this.combatVfxPool?.emitRing(e.position, 0x14b8a6, 4.2, 0.4);
          for (const ally of this.activeEnemies) {
            if (!ally.alive) continue;
            if (ally.position.distanceTo(e.position) <= 4.5) {
              ally.hp = Math.min(ally.maxHp, ally.hp + ally.maxHp * 0.14);
            }
          }
        }
      }

      // Hit-flash visual feedback is sent separately from the articulated flinch pose.
      if (e.hitFlashTimer > 0) {
        e.hitFlashTimer = Math.max(0, e.hitFlashTimer - dt);
      }
      if (e.woundedKneelTimer > 0) {
        e.woundedKneelTimer = Math.max(0, e.woundedKneelTimer - dt);
      }
      if (e.armorShedTimer > 0) {
        e.armorShedTimer = Math.max(0, e.armorShedTimer - dt);
      }
      // Second-order ligament/tendon spring-damper for hit impulse recovery
      const springK = e.archetype === EnemyArchetype.IroncladOrc && !e.armorShed ? 100 : 150;
      const springC = e.archetype === EnemyArchetype.IroncladOrc && !e.armorShed ? 24 : 20;
      const springAcc = -springK * e.flinchSpring - springC * e.flinchVel;
      e.flinchVel += springAcc * dt;
      e.flinchSpring += e.flinchVel * dt;
      if (Math.abs(e.flinchSpring) < 0.002 && Math.abs(e.flinchVel) < 0.01) {
        e.flinchSpring = 0;
        e.flinchVel = 0;
      }

      // 4-state locomotion state machine (0: Healthy >60%, 1: Stagger 60-35%, 2: Kneel 35-10%, 3: Crawl <=10%)
      // Ironclad Orcs skip Kneel/Crawl and instead shed armor at <=35% HP into an exposed sprint.
      let stepDist = 0;
      const hpRatio = !e.isAir && e.maxHp > 0 ? e.hp / e.maxHp : 1;
      const isSkirmisher = e.archetype === EnemyArchetype.GoblinSkirmisher;
      const isIronclad = e.archetype === EnemyArchetype.IroncladOrc;
      const targetState = e.isAir
        ? 0
        : isIronclad
          ? hpRatio > 0.6 || e.armorShed
            ? 0
            : 1
          : hpRatio > 0.6
            ? 0
            : hpRatio > 0.35
              ? 1
              : hpRatio > 0.1 && e.woundedKneelTimer <= 0
                ? 2
                : 3;
      e.locomotionState = THREE.MathUtils.lerp(
        e.locomotionState,
        targetState,
        Math.min(1, dt / 0.3),
      );
      const hpSpeedMult =
        isIronclad && e.armorShedTimer > 0
          ? 0.15
          : e.locomotionState < 0.5
            ? 1.0
            : e.locomotionState < 1.5
              ? 0.75
              : e.locomotionState < 2.5
                ? isSkirmisher
                  ? 0.4
                  : 0.42
                : 0.21;
      const effectiveBaseSpeed =
        isIronclad && e.armorShed && e.armorShedTimer <= 0
          ? ENEMY_CONFIGS[EnemyArchetype.GoblinSkirmisher].speed
          : e.baseSpeed;
      const slowMult = e.statuses.chillTimer > 0 ? 1 - e.statuses.chillStrength : 1.0;
      const zoneMult = this.getSpeedZoneMultiplier(e);
      if (e.statuses.stunTimer <= 0) {
        stepDist = effectiveBaseSpeed * slowMult * zoneMult * hpSpeedMult * dt;
        e.distance += stepDist;
      }
      e.locomotionWeight =
        e.statuses.stunTimer > 0
          ? 0
          : Math.min(
              1.35,
              (effectiveBaseSpeed / Math.max(0.01, e.baseSpeed)) *
                slowMult *
                zoneMult *
                hpSpeedMult,
            );

      if (e.isAir) {
        e.animPhase += dt * (e.statuses.stunTimer > 0 ? 1.5 : 4.6);
      } else {
        const strideScale = isIronclad ? (e.armorShed ? 2.55 : 1.65) : 2.35;
        e.animPhase += stepDist * strideScale;
      }

      const laneData = this.lanes[e.lane];
      if (!laneData) continue;
      if (e.distance >= laneData.totalLength) {
        triggerAttackSwing(e.locoState);
        // Enemy breached the Citadel Gate!
        this.lives = Math.max(0, this.lives - e.livesDamage);
        const endPt = laneData.points[laneData.points.length - 1];
        audioEngine.playGateBreach(endPt.x);
        this.spawnFloater(
          `-${e.livesDamage} LIVES`,
          '#ef4444',
          { x: endPt.x, y: Math.max(3.4, endPt.y + 2.8), z: endPt.z },
          true,
        );
        this.eventBus.emit('gate_damaged', {
          damage: e.livesDamage,
          remainingLives: this.lives,
          archetype: e.archetype,
        });
        if (this.pinnedEnemyId === e.id) this.pinnedEnemyId = null;
        if (this.hoveredEnemyId === e.id) this.hoveredEnemyId = null;
        this.activeEnemies.splice(i, 1);
        this.releaseEnemyToPool(e);

        if (this.lives <= 0) {
          this.phase = GamePhase.Defeat;
          musicEngine.playCadence('defeat');
          this.emitHudSnapshot();
          return;
        }
        continue;
      }

      e.progress = e.distance / laneData.totalLength;
      e.previousPosition.copy(e.position);
      this.sampleLanePosition(e.lane, e.distance, e.position);
      if (!e.isAir && e.locomotionState > 0.5) {
        // Keep the path sample grounded; crouching is applied to articulated parts.
        const s = e.locomotionState;
        e.meshRoot.rotation.x = s <= 1 ? s * 0.14 : s <= 2 ? 0.14 + (s - 1) * 0.34 : 0.48 + (s - 2) * 0.96;
        // Coupled thoracic/pelvic weight-shift & alternating crawl sway
        const swayAmp = s >= 2 ? 0.11 : isIronclad ? 0.075 : 0.045;
        e.turnLean = Math.max(-0.5, Math.min(0.5, e.turnLean + Math.sin(e.animPhase) * swayAmp));
        if (s >= 1.5) {
          e.bloodTrailTimer += dt;
          if (e.bloodTrailTimer >= 0.35) {
            e.bloodTrailTimer = 0;
            this.stampBloodDecal(e.position.x, e.position.z, e.position.y, 0.55);
          }
        } else if (s >= 0.5) {
          const wobbleAmp = isIronclad ? 0.04 : 0.14;
          e.turnLean = Math.max(-0.5, Math.min(0.5, e.turnLean + Math.sin(e.animPhase * 1.8) * wobbleAmp));
        }
      } else {
        if (isIronclad && e.armorShed && e.armorShedTimer > 0) {
          // Dedicated 0.30s armor-ripping pose: rear back, twist torso, eject debris at rip beat (0.15s)
          const shedProgress = 1 - e.armorShedTimer / 0.3;
          e.meshRoot.rotation.x = -0.38 * Math.sin(shedProgress * Math.PI);
          e.turnLean = Math.sin(shedProgress * Math.PI * 3) * 0.42;
          if (!e.armorShedDebrisSpawned && e.armorShedTimer <= 0.16) {
            e.armorShedDebrisSpawned = true;
            this.spawnArmorDebris(e.position.x, e.position.y, e.position.z);
          }
        } else {
          e.meshRoot.rotation.x = isIronclad && e.armorShed && e.armorShedTimer <= 0 ? 0.26 : 0;
          if (!e.isAir) {
            const marchSway = isIronclad ? (e.armorShed ? 0.06 : 0.075) : 0.04;
            e.turnLean = Math.max(-0.5, Math.min(0.5, e.turnLean + Math.sin(e.animPhase) * marchSway));
          }
        }
      }
      e.meshRoot.position.copy(e.position);

      // Face along lane direction with damped heading slerp/lerp for smooth turns
      this.sampleLaneHeading(e.lane, e.distance, _v1);
      if (e.heading.lengthSq() < 0.001) {
        e.heading.copy(_v1);
      } else {
        const turnRate = isIronclad ? 7.5 : 13.0;
        e.heading.lerp(_v1, Math.min(1, dt * turnRate)).normalize();
      }
      const yaw = Math.atan2(e.heading.x, e.heading.z);
      e.meshRoot.rotation.y = yaw;

      let deltaYaw = yaw - e.prevYaw;
      if (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
      else if (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;
      const targetLean = THREE.MathUtils.clamp((deltaYaw / Math.max(dt, 0.001)) * 0.12, -0.34, 0.34);
      e.turnLean = THREE.MathUtils.lerp(e.turnLean, targetLean, Math.min(1, dt * 10));
      if (e.rig) {
        e.locoState.slowFactor = e.statuses.chillTimer > 0 ? 1 - e.statuses.chillStrength : 1.0;
        assignLocomotionLOD(
          e.locoState,
          this.camera.position.distanceTo(e.position),
          this.activeEnemies.length,
        );
        updateKinematicsFromTransform(
          e.locoState,
          e.previousPosition,
          e.position,
          e.prevYaw,
          yaw,
          dt,
        );
        updateProceduralGait(e.rig, e.locoState, dt);
        applyAdditiveDynamics(e.rig, e.locoState, dt);
      }
      e.prevYaw = yaw;
    }

    this.updateBloodPools(dt);

    // 3. Step Rime Ward Frozen Ground Runes
    for (const rune of this.groundRunePool) {
      if (!rune.active) continue;
      rune.age += dt;
      if (rune.age >= rune.duration) {
        rune.active = false;
        rune.mesh.visible = false;
        continue;
      }
      rune.tickTimer -= dt;
      if (rune.tickTimer <= 0) {
        rune.tickTimer = 0.5;
        const src = this.towerById.get(rune.sourceTowerId) ?? null;
        for (const e of this.activeEnemies) {
          if (!e.alive || e.isAir) continue;
          if (Math.hypot(e.position.x - rune.position.x, e.position.z - rune.position.z) <= rune.radius) {
            e.statuses.chillTimer = Math.max(e.statuses.chillTimer, 2.0);
            e.statuses.chillStrength = Math.max(e.statuses.chillStrength, 0.4);
            this.applyDamage(e, 5, src, { allowCrossfire: false });
          }
        }
      }
    }

    // 4. Tower Target Acquisition at 12 Hz & Firing
    this.targetingAccumulator += dt;
    const shouldReacquire = this.targetingAccumulator >= 1 / 12;
    if (shouldReacquire) this.targetingAccumulator = 0;

    this.activeTowers.forEach((tower) => {
      if (tower.cooldown > 0) tower.cooldown -= dt;
      if (shouldReacquire) {
        const target = this.acquireTarget(tower);
        tower.targetEnemyId = target ? target.id : null;
      }
      let target: ActiveEnemy | null = null;
      if (tower.targetEnemyId !== null) {
        for (let i = 0; i < this.activeEnemies.length; i++) {
          const enemy = this.activeEnemies[i];
          if (enemy.id === tower.targetEnemyId && enemy.alive) {
            target = enemy;
            break;
          }
        }
      }
      if (target) {
        this.aimTowerAtTarget(tower, target, dt);
      } else if (tower.targetEnemyId !== null) {
        tower.targetEnemyId = null;
      }
      if (tower.cooldown <= 0 && target) {
        this.fireTower(tower, target);
        tower.cooldown = 1 / Math.max(0.1, tower.state.effectiveAps);
      }
    });

    // 5. Step Pooled Projectiles (Zero per-frame allocations)
    for (const p of this.projectilePool) {
      if (!p.active) continue;
      p.age += dt;
      p.spinPhase += dt * 9.5;
      p.prevPos.copy(p.pos);

      if (p.kind === 'pierce') {
        // Straight-line piercing bolt (Skewering Bolt)
        const speed = 32;
        p.pos.addScaledVector(p.direction, speed * dt);
        p.trailAccum += dt;
        if (p.trailAccum >= 0.035) {
          p.trailAccum = 0;
          this.combatVfxPool?.emitProjectileTrail('pierce', p.pos, false, p.appliesChill);
        }
        const tower = this.towerById.get(p.sourceTowerId) ?? null;

        for (const e of this.activeEnemies) {
          if (!e.alive || p.hitEnemyIds.has(e.id)) continue;
          if (e.position.distanceTo(p.pos) <= 1.25) {
            p.hitEnemyIds.add(e.id);
            _v1.set(e.position.x, e.position.y + 0.8, e.position.z);
            this.combatVfxPool?.emitBoltImpact(_v1, true);
            this.resolveHeavyHitOnEnemy(e, p, tower);
            p.pierceLeft--;
            if (p.pierceLeft <= 0) {
              p.active = false;
              break;
            }
          }
        }
        if (p.age >= p.flightDuration) {
          p.active = false;
        }
        continue;
      }

      // Homing / arcing projectiles
      if (p.kind !== 'boulder') {
        const liveTarget = this.activeEnemies.find((e) => e.id === p.targetEnemyId && e.alive);
        if (liveTarget) {
          p.targetPos.set(liveTarget.position.x, liveTarget.position.y + 0.8, liveTarget.position.z);
        }
      }

      const t = Math.min(1, p.age / p.flightDuration);
      p.pos.lerpVectors(p.startPos, p.targetPos, t);
      p.pos.y += Math.sin(t * Math.PI) * p.arcHeight;

      _v1.subVectors(p.pos, p.prevPos);
      if (_v1.lengthSq() > 1e-6) {
        p.direction.copy(_v1).normalize();
      }

      p.trailAccum += dt;
      const trailInterval = p.kind === 'boulder' ? 0.045 : p.kind === 'bolt' ? 0.04 : 0.055;
      if (p.trailAccum >= trailInterval) {
        p.trailAccum = 0;
        this.combatVfxPool?.emitProjectileTrail(p.kind, p.pos, p.appliesBurn, p.appliesChill);
      }

      if (t >= 1) {
        this.resolveProjectileImpact(p);
        p.active = false;
      }
    }

    // Sweep enemies killed by towers, runes, or projectiles before wave-clear check & render
    this.sweepDeadEnemies();

    this.syncMusicStage();

    // 6. Check Wave Completion
    if (
      this.phase === GamePhase.Combat &&
      this.spawnQueue.length === 0 &&
      this.activeEnemies.length === 0
    ) {
      this.completeCurrentWave();
    }
  }

  private completeCurrentWave(): void {
    const wave = getWaveConfig(this.waveNumber, this.currentLevelId);
    this.gold += wave.clearBonusGold;
    this.cumulativeGoldEarned += wave.clearBonusGold;
    this.spawnFloater(
      `WAVE ${wave.waveNumber} CLEARED! +${wave.clearBonusGold}G`,
      '#fde68a',
      { x: 0, y: 4.5, z: 0 },
      true,
    );

    this.eventBus.emit('wave_cleared', {
      wave: wave.waveNumber,
      clearBonus: wave.clearBonusGold,
      dropsRunestone: wave.dropsRunestone,
    });

    // Elite Runestone Draft on Waves 4, 8, 10 (and every 3rd wave in Endless)
    if (wave.dropsRunestone) {
      const shuffled = [...ALL_RUNESTONES].sort(() => Math.random() - 0.5);
      this.pendingDraft = shuffled.slice(0, 3);
    }

    if (!this.isEndless && this.waveNumber >= TOTAL_CAMPAIGN_WAVES) {
      this.phase = GamePhase.Victory;
      musicEngine.playCadence('victory');
      this.emitHudSnapshot();
      return;
    }

    this.waveNumber++;
    this.phase = GamePhase.Planning;
    this.preWaveTimer = PRE_WAVE_DURATION;
    this.currentWaveTotalHp = computeWaveTotalHp(
      getWaveConfig(this.waveNumber, this.currentLevelId),
    );
    this.emitHudSnapshot();
  }

  private syncEnemyInstancedRenderer(animDt: number): void {
    if (!this.enemyInstancedRenderer) return;
    this.activeEnemySamples.length = 0;
    const maxSamples = this.enemyRenderSamplePool.length;
    for (let i = 0; i < this.activeEnemies.length && this.activeEnemySamples.length < maxSamples; i++) {
      const e = this.activeEnemies[i];
      if (!e.alive) continue;
      const sample = this.enemyRenderSamplePool[this.activeEnemySamples.length];
      sample.id = e.id;
      sample.archetype = e.archetype;
      sample.position.copy(e.position);
      sample.heading.copy(e.heading);
      sample.phase = e.animPhase;
      sample.scale = ENEMY_CONFIGS[e.archetype].scale;
      sample.movementWeight = e.locomotionWeight;
      sample.posture = e.locomotionState;
      sample.chillRatio = e.statuses.chillTimer > 0 ? Math.min(1, e.statuses.chillTimer / 1.5) : 0;
      sample.hasWard = e.ward > 0.5;
      sample.wardRatio = e.maxWard > 0 ? Math.min(1, e.ward / e.maxWard) : 0;
      const rawFlinch = e.hitFlashTimer > 0 ? Math.min(1, e.hitFlashTimer / 0.14) : 0;
      const zoneMult = e.lastHitZone === 'head' ? 1.25 : e.lastHitZone === 'legs' ? 0.75 : 1.0;
      const massFlinch =
        e.archetype === EnemyArchetype.IroncladOrc && !e.armorShed ? 0.45 : 1.0;
      const shedFlinch =
        e.archetype === EnemyArchetype.IroncladOrc && e.armorShedTimer > 0 ? 0.85 : 0;
      sample.hitFlinch = Math.max(
        shedFlinch,
        rawFlinch * zoneMult * massFlinch,
        Math.min(1, Math.abs(e.flinchSpring)),
      );
      sample.flash = rawFlinch;
      sample.hitZone = e.lastHitZone;
      sample.turnLean = e.turnLean;
      sample.stunned = e.statuses.stunTimer > 0;
      sample.armorShed = e.armorShed;
      this.activeEnemySamples.push(sample);
    }
    this.enemyInstancedRenderer.update(this.activeEnemySamples, animDt);
  }

  private syncTowerInstancedRenderer(): void {
    if (!this.towerInstancedRenderer) return;
    const maxSamples = this.towerRenderSamplePool.length;
    let count = 0;
    this.activeTowers.forEach((tower) => {
      if (count >= maxSamples) return;
      const sample = this.towerRenderSamplePool[count++];
      sample.archetype = tower.state.archetype;
      sample.tier = tower.state.tier;
      sample.branch = tower.state.branch;
      sample.position.copy(tower.meshRoot.position);
      sample.yaw = tower.yaw;
      sample.pitch = tower.pitch;
      sample.recoil = tower.recoil;
      sample.barrelSide = tower.fireSide;
    });
    this.towerInstancedRenderer.syncTowers(this.towerRenderSamplePool, count);
  }

  private syncProjectilesToVfxPool(): void {
    if (!this.combatVfxPool) return;
    this.combatVfxPool.beginProjectileFrame();
    for (let i = 0; i < this.projectilePool.length; i++) {
      const p = this.projectilePool[i];
      if (!p.active) continue;
      this.combatVfxPool.pushProjectile(
        p.kind,
        p.pos,
        p.direction,
        p.visualScale,
        p.colorHex,
        p.spinPhase,
      );
    }
    this.combatVfxPool.endProjectileFrame();
  }

  private updateVfxAndFloaters(dt: number): void {
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const f = this.floatingTexts[i];
      f.age += dt;
      f.worldPos.y += dt * (f.isCombo ? 1.5 : 1.0);
      if (f.age >= f.duration) {
        this.floatingTexts.splice(i, 1);
      }
    }
  }

  private buildEnemyInspectSnapshot(e: ActiveEnemy): EnemyInspectSnapshot {
    const cfg = ENEMY_CONFIGS[e.archetype];
    const phaseArmorMult =
      e.isBoss && e.bossPhase === 'Ironclad' ? 1.5 : e.isBoss ? 0.5 : 1.0;
    const effectiveFlatArmor = Math.max(
      0,
      Number((e.flatArmor * phaseArmorMult - e.statuses.sunderStacks * 3).toFixed(1)),
    );
    const effectivePercentArmor = Math.min(
      0.7,
      Number((e.percentArmor * phaseArmorMult).toFixed(2)),
    );
    const slowMult =
      e.statuses.stunTimer > 0
        ? 0
        : e.statuses.chillTimer > 0
          ? 1 - e.statuses.chillStrength
          : 1.0;
    const zoneMult = this.getSpeedZoneMultiplier(e);
    const effectiveSpeed = Number((e.baseSpeed * slowMult * zoneMult).toFixed(2));

    const statuses: ActiveStatusDetail[] = [];
    if (e.statuses.chillTimer > 0) {
      statuses.push({ type: 'Chill', remainingSec: Number(e.statuses.chillTimer.toFixed(1)) });
    }
    if (e.statuses.burnTimer > 0) {
      statuses.push({ type: 'Burn', remainingSec: Number(e.statuses.burnTimer.toFixed(1)) });
    }
    if (e.statuses.sunderStacks > 0 && e.statuses.sunderTimer > 0) {
      statuses.push({
        type: 'Sunder',
        remainingSec: Number(e.statuses.sunderTimer.toFixed(1)),
        stacks: e.statuses.sunderStacks,
      });
    }
    if (e.statuses.joltTimer > 0) {
      statuses.push({ type: 'Jolt', remainingSec: Number(e.statuses.joltTimer.toFixed(1)) });
    }
    if (e.statuses.stunTimer > 0) {
      statuses.push({ type: 'Stun', remainingSec: Number(e.statuses.stunTimer.toFixed(1)) });
    }

    return {
      id: e.id,
      archetype: e.archetype,
      displayName: cfg.displayName,
      archetypeTag: cfg.archetypeTag,
      accentHex: cfg.accentHex,
      hp: Math.max(0, Math.ceil(e.hp)),
      maxHp: e.maxHp,
      ward: Math.max(0, Math.ceil(e.ward)),
      maxWard: e.maxWard,
      flatArmor: Number((e.flatArmor * phaseArmorMult).toFixed(1)),
      effectiveFlatArmor,
      percentArmor: effectivePercentArmor,
      speed: e.baseSpeed,
      effectiveSpeed,
      bountyGold: e.bountyGold,
      livesDamage: e.livesDamage,
      isAir: e.isAir,
      isBoss: e.isBoss,
      bossPhase: e.isBoss ? e.bossPhase : undefined,
      traitSummary: cfg.traitSummary,
      statuses,
    };
  }

  private buildTowerHoverTooltip(tower: ActiveTower): HoveredTowerTooltip {
    const t = tower.state;
    const cfg = TOWER_CONFIGS[t.archetype];
    const stats = this.getTowerTierStats(t);
    const tierLabel =
      t.tier === 3
        ? `T3-${t.branch === TowerBranch.PathA ? 'A' : 'B'}`
        : `T${t.tier}`;

    let roleBadge: ComboRoleBadge = cfg.comboRole ?? 'DETONATOR';
    let secondaryRoleBadge: ComboRoleBadge | undefined;

    if (t.archetype === TowerArchetype.WizardsBeacon) {
      if (t.tier === 3 && t.branch === TowerBranch.PathB) {
        roleBadge = 'SUPPORT';
      } else if (t.tier === 3 && t.branch === TowerBranch.PathA) {
        roleBadge = 'PRIMER / DETONATOR';
        secondaryRoleBadge = 'SUPPORT';
      } else {
        roleBadge = 'DETONATOR';
        secondaryRoleBadge = 'SUPPORT';
      }
    } else if (
      t.archetype === TowerArchetype.DwarvenTrebuchet &&
      t.tier === 3 &&
      t.branch === TowerBranch.PathA
    ) {
      roleBadge = 'PRIMER / DETONATOR';
    } else if (
      t.archetype === TowerArchetype.ElvenWatchtower &&
      t.tier === 3 &&
      t.branch === TowerBranch.PathB
    ) {
      roleBadge = 'DETONATOR';
    }

    if (
      t.socketedRunestone &&
      RUNESTONE_CONFIGS[t.socketedRunestone].comboRole === 'PRIMER' &&
      roleBadge === 'DETONATOR'
    ) {
      roleBadge = 'PRIMER / DETONATOR';
    }

    const auraGrantedLabel =
      stats.auraRadius > 0
        ? stats.auraComboBonus > 0
          ? `Aura +${Math.round(stats.auraFireRateBonus * 100)}% APS · +${Math.round(stats.auraComboBonus * 100)}% Combo`
          : `Aura +${Math.round(stats.auraFireRateBonus * 100)}% APS`
        : undefined;

    const stoneCfg = t.socketedRunestone ? RUNESTONE_CONFIGS[t.socketedRunestone] : null;

    return {
      id: t.id,
      padId: t.padId,
      padLabel: this.levelConfig.padMap[t.padId]?.label ?? t.padId,
      displayName: stats.name,
      tierLabel,
      accentHex: cfg.accentHex,
      roleBadge,
      secondaryRoleBadge,
      effectiveDamage: t.effectiveDamage,
      effectiveAps: t.effectiveAps,
      effectiveRange: t.effectiveRange,
      effectiveDps: Number((t.effectiveDamage * t.effectiveAps).toFixed(1)),
      auraFireRateBuff: t.auraFireRateBuff,
      auraComboBuff: t.auraComboBuff,
      auraGrantedLabel,
      priorityLabel: PRIORITY_LABELS[t.priority],
      socketedRunestoneName: stoneCfg ? stoneCfg.name : null,
      socketedRunestoneSummary: stoneCfg ? stoneCfg.shortTag : null,
      socketedRunestoneColor: stoneCfg ? stoneCfg.colorHex : null,
      damageDealt: Math.round(t.damageDealt),
      kills: t.kills,
      comboTriggers: t.comboTriggers,
      isSelected: this.selectedPadId === t.padId,
      cursorX: this.cursorClientX,
      cursorY: this.cursorClientY,
    };
  }

  private projectWorldOverlays(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    const enemyOverlays: HudEnemyOverlay[] = [];
    this._seenEnemyIdsScratch.clear();
    let hoveredTarget: ActiveEnemy | null = null;

    for (const e of this.activeEnemies) {
      if (!e.alive || this._seenEnemyIdsScratch.has(e.id)) continue;
      this._seenEnemyIdsScratch.add(e.id);
      if (this.hoveredEnemyId === e.id) hoveredTarget = e;

      // Raise Boss overhead nameplate + bars well above the Siege Troll model and debuff badges
      _proj.set(e.position.x, e.position.y + (e.isBoss ? 4.35 : 1.75), e.position.z);
      _proj.project(this.camera);
      if (_proj.z > 1) continue;
      const sx = ((_proj.x + 1) * 0.5) * w;
      const sy = ((-_proj.y + 1) * 0.5) * h;

      const statuses: HudEnemyOverlay['statuses'] = [];
      if (e.statuses.chillTimer > 0) statuses.push('Chill');
      if (e.statuses.burnTimer > 0) statuses.push('Burn');
      if (e.statuses.sunderStacks > 0) statuses.push('Sunder');
      if (e.statuses.joltTimer > 0) statuses.push('Jolt');
      if (e.statuses.stunTimer > 0) statuses.push('Stun');

      enemyOverlays.push({
        id: e.id,
        screenX: sx,
        screenY: sy,
        hpRatio: Math.max(0, e.hp / e.maxHp),
        wardRatio: e.maxWard > 0 ? Math.max(0, e.ward / e.maxWard) : 0,
        hasWard: e.maxWard > 0,
        isBoss: e.isBoss,
        bossPhase: e.isBoss ? e.bossPhase : undefined,
        statuses,
        sunderStacks: e.statuses.sunderStacks,
      });
    }

    const floaters = this.floatingTexts.map((f) => {
      _proj.set(f.worldPos.x, f.worldPos.y, f.worldPos.z).project(this.camera);
      return {
        id: f.id,
        text: f.text,
        color: f.color,
        x: ((_proj.x + 1) * 0.5) * w,
        y: ((-_proj.y + 1) * 0.5) * h,
        isCombo: f.isCombo,
        opacity: Math.max(0, 1 - f.age / f.duration),
      };
    });

    const hoveredTooltip: HoveredEnemyTooltip | null = hoveredTarget
      ? {
          ...this.buildEnemyInspectSnapshot(hoveredTarget),
          cursorX: this.cursorClientX,
          cursorY: this.cursorClientY,
        }
      : null;

    const hoveredTowerObj =
      !hoveredTooltip && this.hoveredPadId
        ? this.activeTowers.get(this.hoveredPadId) ?? null
        : null;
    const hoveredTowerTooltip: HoveredTowerTooltip | null = hoveredTowerObj
      ? this.buildTowerHoverTooltip(hoveredTowerObj)
      : null;

    const hasContent =
      enemyOverlays.length > 0 ||
      floaters.length > 0 ||
      hoveredTooltip !== null ||
      hoveredTowerTooltip !== null;

    // Avoid firing redundant React state updates when the viewport overlay layer is idle & empty
    if (!hasContent && !this.lastOverlayHadContent) return;
    this.lastOverlayHadContent = hasContent;

    this.callbacks.onOverlaysUpdate(
      enemyOverlays,
      floaters,
      hoveredTooltip,
      hoveredTowerTooltip,
    );
  }

  private emitHudSnapshot(): void {
    const towersRecord: Record<string, TowerInstanceState> = {};
    const telemetryRows: TelemetryTowerRow[] = [];

    this.activeTowers.forEach((t, padId) => {
      towersRecord[padId] = { ...t.state };
      const stats = this.getTowerTierStats(t.state);
      const totalRaw = t.state.damageDealt + t.state.overkillDamage;
      telemetryRows.push({
        id: t.state.id,
        padLabel: this.levelConfig.padMap[padId]?.label ?? padId,
        name: stats.name,
        tierLabel:
          t.state.tier === 3
            ? `T3-${t.state.branch === TowerBranch.PathA ? 'A' : 'B'}`
            : `T${t.state.tier}`,
        investedGold: t.state.totalInvestedGold,
        damageDealt: Math.round(t.state.damageDealt),
        dpg: Number((t.state.damageDealt / Math.max(1, t.state.totalInvestedGold)).toFixed(2)),
        overkillPct: totalRaw > 0 ? Number(((t.state.overkillDamage / totalRaw) * 100).toFixed(1)) : 0,
        kills: t.state.kills,
        comboTriggers: t.state.comboTriggers,
      });
    });

    telemetryRows.sort((a, b) => b.damageDealt - a.damageDealt);

    const pinned =
      this.pinnedEnemyId !== null
        ? this.activeEnemies.find((e) => e.id === this.pinnedEnemyId && e.alive) ?? null
        : null;
    if (this.pinnedEnemyId !== null && !pinned) {
      this.pinnedEnemyId = null;
    }

    this.callbacks.onHudUpdate({
      levelId: this.currentLevelId,
      phase: this.phase,
      lives: this.lives,
      maxLives: STARTING_LIVES,
      gold: this.gold,
      waveNumber: this.waveNumber,
      totalWaves: TOTAL_CAMPAIGN_WAVES,
      isEndless: this.isEndless,
      isPaused: this.isPaused,
      timeScale: this.timeScale,
      autoWave: this.autoWave,
      preWaveTimer: Math.max(0, Math.ceil(this.preWaveTimer)),
      canCallEarly: this.phase === GamePhase.Planning,
      earlyCallBonus: this.computeEarlyCallBonus(),
      comboKills: this.comboKills,
      totalComboTriggers: this.totalComboTriggers,
      crossfireTriggers: this.crossfireTriggers,
      earlyCallBonusEarned: this.earlyCallBonusEarned,
      totalDamageDealt: Math.round(this.totalDamageDealt),
      totalOverkillDamage: Math.round(this.totalOverkillDamage),
      cumulativeGoldEarned: this.cumulativeGoldEarned,
      currentWaveTotalHp: this.currentWaveTotalHp,
      activeEnemiesCount: this.activeEnemies.length + this.spawnQueue.length,
      selectedPadId: this.selectedPadId,
      hoveredPadId: this.hoveredPadId,
      pinnedEnemy: pinned ? this.buildEnemyInspectSnapshot(pinned) : null,
      previewArchetype: this.previewArchetype,
      towers: towersRecord,
      ownedRunestones: [...this.ownedRunestones],
      pendingDraft: this.pendingDraft ? [...this.pendingDraft] : null,
      perf: {
        fps: this.smoothedFrameMs > 0 ? Math.round(1000 / this.smoothedFrameMs) : 60,
        frameTimeMs: Number(this.smoothedFrameMs.toFixed(1)),
        calls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        geometries: this.renderer.info.memory.geometries,
        textures: this.renderer.info.memory.textures,
        dpr: Number(this.renderer.getPixelRatio().toFixed(2)),
        preset: this.activePreset,
        skin: this.activeSkin,
      },
      telemetryRows,
      soundMuted: audioEngine.isMuted(),
      bannerMessage: this.bannerMessage,
    });
  }

  public setQualityPreset(preset: QualityPreset): void {
    this.activePreset = preset;
    const cfg = QUALITY_PRESETS[preset];
    const pixelRatio = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, cfg.maxDpr);
    this.renderer.setPixelRatio(pixelRatio);
    this.resizePostProcessing(
      this.container.clientWidth || window.innerWidth,
      this.container.clientHeight || window.innerHeight,
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && cfg.enableShadows;
    this.enemyInstancedRenderer?.setMaxRagdolls(cfg.maxActiveRagdolls);
    this.combatVfxPool?.setPoolLimit(preset === 'Ultra' ? 480 : preset === 'High' ? 320 : 140);
    this.emitHudSnapshot();
  }

  public setTolkienSkin(skinId: TolkienSkinId): void {
    this.activeSkin = skinId;
    applyTolkienSkin(
      skinId,
      this.scene,
      this.keyLightRef,
      this.hemiLightRef,
      this.renderer.capabilities.getMaxAnisotropy(),
    );
    this.towerInstancedRenderer?.refreshSkinTints();
    audioEngine.setAmbienceSkin(skinId);
    this.emitHudSnapshot();
  }

  public setShowRangeRings(show: boolean): void {
    this.tacticalOverlays?.setVisible(show);
  }

  private ensurePadHitLayers(): void {
    // Some arenas (e.g. Level 3/4) reuse visible pad meshes for raycasting; enable layer 1
    // without clearing layer 0 so pads remain both camera-visible and raycast-pickable.
    for (const hitMesh of this.arena.padHitMeshes) {
      hitMesh.layers.enable(1);
    }
  }

  private refreshSharedPbrRefs(maxAnisotropy: number): void {
    const pbr = getTolkienPbrMaterials(PBR_TEX_SIZE, maxAnisotropy);
    this.sharedPbrMaterials.clear();
    this.sharedPbrTextures.clear();
    for (const mat of Object.values(pbr) as THREE.MeshStandardMaterial[]) {
      this.sharedPbrMaterials.add(mat);
      if (mat.map) this.sharedPbrTextures.add(mat.map);
      if (mat.bumpMap) this.sharedPbrTextures.add(mat.bumpMap);
      if (mat.roughnessMap) this.sharedPbrTextures.add(mat.roughnessMap);
      if (mat.metalnessMap) this.sharedPbrTextures.add(mat.metalnessMap);
      if (mat.emissiveMap) this.sharedPbrTextures.add(mat.emissiveMap);
    }
  }

  /**
   * Disposes scene subtrees (arenas, tower hit/preview hierarchies) while preserving
   * globally cached PbrMaterialSet materials/textures until full engine shutdown.
   */
  private disposeOwnedObjectTree(root: THREE.Object3D): void {
    if (this.sharedPbrMaterials.size === 0) {
      this.refreshSharedPbrRefs(this.renderer.capabilities.getMaxAnisotropy());
    }

    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    const instancedMeshes: THREE.InstancedMesh[] = [];

    root.traverse((obj) => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        instancedMeshes.push(obj as THREE.InstancedMesh);
      }
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) {
        geometries.add(mesh.geometry);
      }
      if (mesh.material) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (this.sharedPbrMaterials.has(m)) continue;
          materials.add(m);
          const std = m as THREE.MeshStandardMaterial;
          const materialTextures = [
            std.map,
            std.lightMap,
            std.bumpMap,
            std.normalMap,
            std.displacementMap,
            std.roughnessMap,
            std.metalnessMap,
            std.alphaMap,
            std.aoMap,
            std.emissiveMap,
            std.envMap,
          ];
          for (const texture of materialTextures) {
            if (texture && !this.sharedPbrTextures.has(texture)) textures.add(texture);
          }
        }
      }
    });

    for (let i = 0; i < instancedMeshes.length; i++) {
      instancedMeshes[i].dispose();
    }
    geometries.forEach((g) => g.dispose());
    textures.forEach((t) => t.dispose());
    materials.forEach((m) => m.dispose());
  }

  private resetTelemetryCheckpoints(): void {
    this.consoleErrorCount = 0;
    this.hasIdleCheckpoint = false;
    this.hasW3Checkpoint = false;
    this.hasW6Checkpoint = false;
    this.hasW9Checkpoint = false;
    this.hasW12Checkpoint = false;
    this.hasPeakCheckpoint = false;
    this.checkpointPeak.calls = 0;
    this.checkpointPeak.maxFrameTimeMs = 0;
    this.checkpointPeak.minFps = 9999;
  }

  private fillCheckpoint(dst: TelemetryCheckpoint): void {
    const frameMs = Number(this.smoothedFrameMs.toFixed(1));
    const fps = this.smoothedFrameMs > 0 ? Math.round(1000 / this.smoothedFrameMs) : 60;
    const totalPads = this.levelConfig.pads.length;
    const occupiedPads = this.activeTowers.size;
    const rawDmg = this.totalDamageDealt + this.totalOverkillDamage;
    dst.wave = this.waveNumber;
    dst.fps = fps;
    dst.frameTimeMs = frameMs;
    dst.calls = this.renderer.info.render.calls;
    dst.triangles = this.renderer.info.render.triangles;
    dst.geometries = this.renderer.info.memory.geometries;
    dst.textures = this.renderer.info.memory.textures;
    dst.lives = this.lives;
    dst.gold = this.gold;
    dst.occupiedPads = occupiedPads;
    dst.totalPads = totalPads;
    dst.padFillPct = totalPads > 0 ? Number(((occupiedPads / totalPads) * 100).toFixed(1)) : 0;
    dst.overkillPct = rawDmg > 0 ? Number(((this.totalOverkillDamage / rawDmg) * 100).toFixed(1)) : 0;
    dst.comboKills = this.comboKills;
    dst.comboTriggers = this.totalComboTriggers;
    dst.activeEnemies = this.activeEnemies.length + this.spawnQueue.length;
    dst.towerCount = occupiedPads;
  }

  private recordTelemetryCheckpoints(): void {
    if (this.phase === GamePhase.Planning && this.waveNumber <= 1 && !this.hasIdleCheckpoint) {
      this.fillCheckpoint(this.checkpointIdle);
      this.hasIdleCheckpoint = true;
      return;
    }
    if (this.phase === GamePhase.Combat) {
      const calls = this.renderer.info.render.calls;
      const frameMs = Number(this.smoothedFrameMs.toFixed(1));
      const fps = this.smoothedFrameMs > 0 ? Math.round(1000 / this.smoothedFrameMs) : 60;
      if (!this.hasPeakCheckpoint || calls > this.checkpointPeak.calls) {
        this.fillCheckpoint(this.checkpointPeak);
        this.hasPeakCheckpoint = true;
      }
      this.checkpointPeak.maxFrameTimeMs = Math.max(this.checkpointPeak.maxFrameTimeMs ?? 0, frameMs);
      this.checkpointPeak.minFps = Math.min(this.checkpointPeak.minFps ?? 9999, fps);

      if (this.waveNumber === 3 && !this.hasW3Checkpoint) {
        this.fillCheckpoint(this.checkpointW3);
        this.hasW3Checkpoint = true;
      } else if (this.waveNumber === 6 && !this.hasW6Checkpoint) {
        this.fillCheckpoint(this.checkpointW6);
        this.hasW6Checkpoint = true;
      } else if (this.waveNumber === 9 && !this.hasW9Checkpoint) {
        this.fillCheckpoint(this.checkpointW9);
        this.hasW9Checkpoint = true;
      } else if (this.waveNumber === 12 && !this.hasW12Checkpoint) {
        this.fillCheckpoint(this.checkpointW12);
        this.hasW12Checkpoint = true;
      }
    }
  }

  public getTelemetryExportJson(): string {
    const current = IronhornGameEngine.makeEmptyCheckpoint();
    this.fillCheckpoint(current);
    const towers: Array<{
      name: string;
      tier: string;
      pad: string;
      goldSpent: number;
      damage: number;
      dpg: number;
      overkillPct: number;
      combos: number;
    }> = [];
    this.activeTowers.forEach((t, padId) => {
      const s = t.state;
      const stats = this.getTowerTierStats(s);
      const pad = this.levelConfig.padMap[padId];
      const raw = s.damageDealt + s.overkillDamage;
      towers.push({
        name: stats.name,
        tier: s.tier === 3 ? `T3-${s.branch === TowerBranch.PathA ? 'A' : 'B'}` : `T${s.tier}`,
        pad: pad ? pad.label : padId,
        goldSpent: s.totalInvestedGold,
        damage: Math.round(s.damageDealt),
        dpg: s.totalInvestedGold > 0 ? Number((s.damageDealt / s.totalInvestedGold).toFixed(1)) : 0,
        overkillPct: raw > 0 ? Number(((s.overkillDamage / raw) * 100).toFixed(1)) : 0,
        combos: s.comboTriggers,
      });
    });
    towers.sort((a, b) => b.damage - a.damage);
    const payload = {
      meta: {
        levelId: this.currentLevelId,
        levelName: this.levelConfig.name,
        preset: this.activePreset,
        dpr: Number(this.renderer.getPixelRatio().toFixed(2)),
        timestamp: new Date().toISOString(),
        consoleErrors: this.consoleErrorCount,
      },
      checkpoints: {
        idle: this.hasIdleCheckpoint ? this.checkpointIdle : null,
        wave3: this.hasW3Checkpoint ? this.checkpointW3 : null,
        wave6: this.hasW6Checkpoint ? this.checkpointW6 : null,
        wave9: this.hasW9Checkpoint ? this.checkpointW9 : null,
        wave12: this.hasW12Checkpoint ? this.checkpointW12 : null,
        current,
        peak: this.hasPeakCheckpoint
          ? this.checkpointPeak
          : { ...current, maxFrameTimeMs: current.frameTimeMs, minFps: current.fps },
      },
      towers,
    };
    return JSON.stringify(payload, null, 2);
  }

  // ---------------------------------------------------------------------------
  // Procedural Blood Spray (160) & Ground Decals (120) — Pooled InstancedMesh
  // ---------------------------------------------------------------------------
  private static readonly MAX_BLOOD_DROPLETS = 160;
  private static readonly MAX_BLOOD_DECALS = 120;
  private static readonly MAX_ARMOR_DEBRIS = 48;
  private bloodDropletMesh: THREE.InstancedMesh | null = null;
  private bloodDecalMesh: THREE.InstancedMesh | null = null;
  private armorDebrisMesh: THREE.InstancedMesh | null = null;
  private armorDebris: Array<{
    active: boolean;
    x: number;
    y: number;
    z: number;
    groundY: number;
    vx: number;
    vy: number;
    vz: number;
    rx: number;
    ry: number;
    life: number;
    maxLife: number;
  }> = [];
  private bloodDroplets: Array<{
    active: boolean;
    x: number;
    y: number;
    z: number;
    groundY: number;
    vx: number;
    vy: number;
    vz: number;
    life: number;
    maxLife: number;
  }> = [];
  private bloodDecalCount = 0;
  private bloodDecalCursor = 0;
  private readonly _bloodDummy = new THREE.Object3D();

  private initBloodPools(): void {
    if (this.bloodDropletMesh) return;
    const dropGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
    const dropMat = new THREE.MeshBasicMaterial({ color: 0x991111 });
    this.bloodDropletMesh = new THREE.InstancedMesh(
      dropGeo,
      dropMat,
      IronhornGameEngine.MAX_BLOOD_DROPLETS,
    );
    this.bloodDropletMesh.count = 0;
    this.bloodDropletMesh.frustumCulled = false;
    this.scene.add(this.bloodDropletMesh);

    for (let i = 0; i < IronhornGameEngine.MAX_BLOOD_DROPLETS; i++) {
      this.bloodDroplets.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        groundY: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.45,
      });
    }

    const decalGeo = new THREE.CircleGeometry(0.32, 8);
    decalGeo.rotateX(-Math.PI / 2);
    const decalMat = new THREE.MeshBasicMaterial({
      color: 0x6e0b0b,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.bloodDecalMesh = new THREE.InstancedMesh(
      decalGeo,
      decalMat,
      IronhornGameEngine.MAX_BLOOD_DECALS,
    );
    this.bloodDecalMesh.count = 0;
    this.bloodDecalMesh.frustumCulled = false;
    this.scene.add(this.bloodDecalMesh);

    const debrisGeo = new THREE.BoxGeometry(0.24, 0.16, 0.22);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: 0x3b3f46,
      roughness: 0.55,
      metalness: 0.75,
    });
    this.armorDebrisMesh = new THREE.InstancedMesh(
      debrisGeo,
      debrisMat,
      IronhornGameEngine.MAX_ARMOR_DEBRIS,
    );
    this.armorDebrisMesh.count = 0;
    this.armorDebrisMesh.frustumCulled = false;
    this.scene.add(this.armorDebrisMesh);
    for (let i = 0; i < IronhornGameEngine.MAX_ARMOR_DEBRIS; i++) {
      this.armorDebris.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        groundY: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        life: 0,
        maxLife: 1.4,
      });
    }
  }

  private spawnArmorDebris(x: number, y: number, z: number): void {
    if (!this.armorDebrisMesh) return;
    let spawned = 0;
    for (let i = 0; i < this.armorDebris.length && spawned < 4; i++) {
      const p = this.armorDebris[i];
      if (p.active) continue;
      p.active = true;
      p.x = x;
      p.y = y + 0.9;
      p.z = z;
      p.groundY = y;
      const angle = (spawned / 4) * Math.PI * 2 + Math.random() * 0.5;
      p.vx = Math.cos(angle) * (2.6 + Math.random() * 1.4);
      p.vy = 2.4 + Math.random() * 1.6;
      p.vz = Math.sin(angle) * (2.6 + Math.random() * 1.4);
      p.rx = Math.random() * Math.PI;
      p.ry = Math.random() * Math.PI;
      p.life = 0;
      p.maxLife = 1.4;
      spawned++;
    }
  }

  private emitBloodSpray(
    x: number,
    y: number,
    z: number,
    groundY: number,
    dirX: number,
    dirZ: number,
    count: number,
  ): void {
    if (!this.bloodDropletMesh) return;
    let spawned = 0;
    for (let i = 0; i < this.bloodDroplets.length && spawned < count; i++) {
      const d = this.bloodDroplets[i];
      if (d.active) continue;
      d.active = true;
      d.x = x;
      d.y = y;
      d.z = z;
      d.groundY = groundY;
      const spread = 1.8;
      d.vx = dirX * 3.2 + (Math.random() - 0.5) * spread;
      d.vy = 1.6 + Math.random() * 2.2;
      d.vz = dirZ * 3.2 + (Math.random() - 0.5) * spread;
      d.life = 0;
      d.maxLife = 0.35 + Math.random() * 0.25;
      spawned++;
    }
  }

  private stampBloodDecal(x: number, z: number, groundY: number, scale: number): void {
    if (!this.bloodDecalMesh) return;
    const idx = this.bloodDecalCursor;
    this.bloodDecalCursor = (this.bloodDecalCursor + 1) % IronhornGameEngine.MAX_BLOOD_DECALS;
    if (this.bloodDecalCount < IronhornGameEngine.MAX_BLOOD_DECALS) {
      this.bloodDecalCount++;
      this.bloodDecalMesh.count = this.bloodDecalCount;
    }
    this._bloodDummy.position.set(x, groundY + 0.03, z);
    this._bloodDummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
    this._bloodDummy.scale.set(scale, 1, scale * (0.75 + Math.random() * 0.4));
    this._bloodDummy.updateMatrix();
    this.bloodDecalMesh.setMatrixAt(idx, this._bloodDummy.matrix);
    this.bloodDecalMesh.instanceMatrix.needsUpdate = true;
  }

  private updateBloodPools(dt: number): void {
    if (!this.bloodDropletMesh) return;
    let visibleCount = 0;
    for (let i = 0; i < this.bloodDroplets.length; i++) {
      const d = this.bloodDroplets[i];
      if (!d.active) continue;
      d.life += dt;
      if (d.life >= d.maxLife) {
        d.active = false;
        continue;
      }
      d.vy -= 18.0 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.y < d.groundY + 0.02) {
        d.y = d.groundY + 0.02;
        d.vy = Math.abs(d.vy) * 0.2;
        d.vx *= 0.6;
        d.vz *= 0.6;
      }
      const s = 1.0 - d.life / d.maxLife;
      this._bloodDummy.position.set(d.x, d.y, d.z);
      this._bloodDummy.rotation.set(0, 0, 0);
      this._bloodDummy.scale.setScalar(Math.max(0.1, s));
      this._bloodDummy.updateMatrix();
      this.bloodDropletMesh.setMatrixAt(visibleCount++, this._bloodDummy.matrix);
    }
    this.bloodDropletMesh.count = visibleCount;
    if (visibleCount > 0) {
      this.bloodDropletMesh.instanceMatrix.needsUpdate = true;
    }

    if (this.armorDebrisMesh) {
      let debrisCount = 0;
      for (let i = 0; i < this.armorDebris.length; i++) {
        const p = this.armorDebris[i];
        if (!p.active) continue;
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.active = false;
          continue;
        }
        p.vy -= 18.0 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rx += dt * 7.5;
        p.ry += dt * 5.2;
        if (p.y < p.groundY + 0.08) {
          p.y = p.groundY + 0.08;
          p.vy = Math.abs(p.vy) * 0.25;
          p.vx *= 0.65;
          p.vz *= 0.65;
        }
        const fade = p.life > 1.0 ? 1.0 - (p.life - 1.0) / 0.4 : 1.0;
        this._bloodDummy.position.set(p.x, p.y, p.z);
        this._bloodDummy.rotation.set(p.rx, p.ry, 0);
        this._bloodDummy.scale.setScalar(Math.max(0.05, fade));
        this._bloodDummy.updateMatrix();
        this.armorDebrisMesh.setMatrixAt(debrisCount++, this._bloodDummy.matrix);
      }
      this.armorDebrisMesh.count = debrisCount;
      if (debrisCount > 0) {
        this.armorDebrisMesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  private clearBloodPools(): void {
    for (let i = 0; i < this.bloodDroplets.length; i++) {
      this.bloodDroplets[i].active = false;
    }
    for (let i = 0; i < this.armorDebris.length; i++) {
      this.armorDebris[i].active = false;
    }
    if (this.bloodDropletMesh) this.bloodDropletMesh.count = 0;
    if (this.armorDebrisMesh) this.armorDebrisMesh.count = 0;
    if (this.bloodDecalMesh) this.bloodDecalMesh.count = 0;
    this.bloodDecalCount = 0;
    this.bloodDecalCursor = 0;
  }

  private disposeBloodPools(): void {
    if (this.bloodDropletMesh) {
      this.scene.remove(this.bloodDropletMesh);
      this.bloodDropletMesh.geometry.dispose();
      (this.bloodDropletMesh.material as THREE.Material).dispose();
      this.bloodDropletMesh = null;
    }
    if (this.bloodDecalMesh) {
      this.scene.remove(this.bloodDecalMesh);
      this.bloodDecalMesh.geometry.dispose();
      (this.bloodDecalMesh.material as THREE.Material).dispose();
      this.bloodDecalMesh = null;
    }
    if (this.armorDebrisMesh) {
      this.scene.remove(this.armorDebrisMesh);
      this.armorDebrisMesh.geometry.dispose();
      (this.armorDebrisMesh.material as THREE.Material).dispose();
      this.armorDebrisMesh = null;
    }
    this.armorDebris.length = 0;
    this.bloodDroplets.length = 0;
    this.bloodDecalCount = 0;
    this.bloodDecalCursor = 0;
  }

  public dispose(): void {
    this.disposeBloodPools();
    for (const e of this.activeEnemies) {
      e.rig?.disposeInstance();
      e.rig = null;
    }
    for (const pool of Object.values(this.enemyPools)) {
      for (const e of pool) {
        e.rig?.disposeInstance();
        e.rig = null;
      }
    }
    disposeRigArchetypeCache();
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('pointermove', this.handlePointerMove);
    dom.removeEventListener('pointerleave', this.handlePointerLeave);
    window.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('wheel', this.handleWheel);
    dom.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('error', this.handleWindowError);
    window.removeEventListener('unhandledrejection', this.handleWindowError);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);

    this.hoverRangeRing?.geometry.dispose();
    (this.hoverRangeRing?.material as THREE.Material | undefined)?.dispose();
    this.hoverRangeDisc?.geometry.dispose();
    (this.hoverRangeDisc?.material as THREE.Material | undefined)?.dispose();
    this.rangePreviewRing?.geometry.dispose();
    (this.rangePreviewRing?.material as THREE.Material | undefined)?.dispose();
    this.splashPreviewRing?.geometry.dispose();
    (this.splashPreviewRing?.material as THREE.Material | undefined)?.dispose();
    for (const line of this.synergyPreviewLines) {
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    }
    for (let i = 0; i < this.groundRunePool.length; i++) {
      const r = this.groundRunePool[i];
      if (i === 0) r.mesh.geometry.dispose();
      (r.mesh.material as THREE.Material).dispose();
    }

    this.activeTowers.forEach((t) => {
      this.disposeOwnedObjectTree(t.meshRoot);
      if (t.auraRing) {
        t.auraRing.geometry.dispose();
        (t.auraRing.material as THREE.Material).dispose();
      }
    });
    if (this.arena?.arenaRoot) {
      this.arena.arenaRoot.userData?.disposeLevelEnv?.();
      this.disposeOwnedObjectTree(this.arena.arenaRoot);
    }

    this.eventBus.clear();
    audioEngine.dispose();
    musicEngine.dispose();
    this.enemyInstancedRenderer?.dispose();
    this.towerInstancedRenderer?.dispose();
    this.tacticalOverlays?.dispose();
    this.combatVfxPool?.dispose();
    this.scene.environment = null;
    this.environmentTarget?.dispose();
    this.environmentTarget = undefined;
    this.effectComposer.dispose();
    this.bloomPass.dispose();
    this.outputPass.dispose();
    disposePbrCache();
    this.sharedPbrMaterials.clear();
    this.sharedPbrTextures.clear();
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
