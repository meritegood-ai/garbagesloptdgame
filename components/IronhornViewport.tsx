'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Code2,
  Coins,
  FastForward,
  Gem,
  Heart,
  Infinity as InfinityIcon,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Star,
  Swords,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  LEVEL_ORDER,
  RUNESTONE_CONFIGS,
  STARTING_GOLD,
  STARTING_LIVES,
  TOTAL_CAMPAIGN_WAVES,
  computeWaveTotalHp,
  getLevelConfig,
  getWaveConfig,
} from '@/lib/game/configs';
import { IronhornGameEngine } from '@/lib/game/engine';
import { audioEngine } from '@/lib/game/audioEngine';
import {
  GameHudSnapshot,
  GamePhase,
  HoveredEnemyTooltip,
  HoveredTowerTooltip,
  HudEnemyOverlay,
  LevelId,
} from '@/lib/game/types';
import { TacticalBottomDock } from './TacticalBottomDock';
import { TelemetryOverlay } from './TelemetryOverlay';
import { UnityPackageModal } from './UnityPackageModal';
import { ProjectedFloater, WorldOverlayLayer } from './WorldOverlayLayer';

const INITIAL_HUD: GameHudSnapshot = {
  levelId: LevelId.IronhornPass,
  phase: GamePhase.Planning,
  lives: STARTING_LIVES,
  maxLives: STARTING_LIVES,
  gold: STARTING_GOLD,
  waveNumber: 1,
  totalWaves: TOTAL_CAMPAIGN_WAVES,
  isEndless: false,
  isPaused: false,
  timeScale: 1,
  autoWave: false,
  preWaveTimer: 16,
  canCallEarly: true,
  earlyCallBonus: 0,
  comboKills: 0,
  totalComboTriggers: 0,
  crossfireTriggers: 0,
  earlyCallBonusEarned: 0,
  totalDamageDealt: 0,
  totalOverkillDamage: 0,
  cumulativeGoldEarned: STARTING_GOLD,
  currentWaveTotalHp: computeWaveTotalHp(getWaveConfig(1)),
  activeEnemiesCount: 0,
  selectedPadId: null,
  hoveredPadId: null,
  pinnedEnemy: null,
  previewArchetype: null,
  towers: {},
  ownedRunestones: [],
  pendingDraft: null,
  telemetryRows: [],
  soundMuted: false,
  bannerMessage: null,
};

export function IronhornViewport() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<IronhornGameEngine | null>(null);

  const [hud, setHud] = useState<GameHudSnapshot>(INITIAL_HUD);
  const [enemyOverlays, setEnemyOverlays] = useState<HudEnemyOverlay[]>([]);
  const [floaters, setFloaters] = useState<ProjectedFloater[]>([]);
  const [hoveredEnemy, setHoveredEnemy] = useState<HoveredEnemyTooltip | null>(null);
  const [hoveredTower, setHoveredTower] = useState<HoveredTowerTooltip | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [showTelemetry, setShowTelemetry] = useState(false);
  const [showVisuals, setShowVisuals] = useState(false);
  const [showRangeRings, setShowRangeRings] = useState(true);
  const [showUnityModal, setShowUnityModal] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new IronhornGameEngine(container, {
      onHudUpdate: (snapshot) => setHud(snapshot),
      onOverlaysUpdate: (enemies, projFloaters, hovered, hoveredTwr) => {
        setEnemyOverlays(enemies);
        setFloaters(projFloaters);
        setHoveredEnemy(hovered);
        setHoveredTower(hoveredTwr);
      },
    });
    engineRef.current = engine;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'F1') {
        e.preventDefault();
        setShowTelemetry((v) => !v);
      } else if (e.code === 'KeyH') {
        setDockCollapsed((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const currentLevel = getLevelConfig(hud.levelId);
  const nextLevel = currentLevel.nextLevelId ? getLevelConfig(currentLevel.nextLevelId) : null;

  const globalRawDmg = hud.totalDamageDealt + hud.totalOverkillDamage;
  const overkillWastePct =
    globalRawDmg > 0 ? ((hud.totalOverkillDamage / globalRawDmg) * 100).toFixed(1) : '0.0';
  const starRating = hud.lives >= 18 ? 3 : hud.lives >= 10 ? 2 : 1;

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#0d1016] select-none">
      {/* Isolated WebGL Mount Container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Projected 3D World Overlays (HP/Ward bars, Status Icons, Floating Combos, Enemy & Tower Hover Tooltips) */}
      <WorldOverlayLayer
        enemies={enemyOverlays}
        floaters={floaters}
        hoveredEnemy={hoveredEnemy}
        hoveredTower={hoveredTower}
      />

      {/* Top Tactical Command Bar (Single-Row, High-Readability, No Blur Over WebGL) */}
      <header className="fixed top-0 inset-x-0 z-20 h-13 bg-[#0e1219]/95 border-b border-white/12 px-4 flex items-center justify-between gap-3">
        {/* Zone 1: Level Selector + Core Battlefield Resources */}
        <div className="flex items-center gap-3.5 min-w-0">
          <nav
            aria-label="Level Selector"
            className="flex items-center bg-[#151c27] border border-white/12 rounded-md p-0.5 shrink-0"
          >
            {LEVEL_ORDER.map((lvlId, idx) => {
              const cfg = getLevelConfig(lvlId);
              const active = hud.levelId === lvlId;
              return (
                <button
                  key={lvlId}
                  onClick={() => engineRef.current?.loadLevel(lvlId)}
                  title={`${cfg.shortLabel}${cfg.mechanicTag ? ` · ${cfg.mechanicTag}` : ''}`}
                  className={`px-2 py-1 text-[11px] font-display tracking-wide rounded transition-colors whitespace-nowrap cursor-pointer border ${
                    active
                      ? 'bg-amber-500/20 text-amber-200 border-amber-400/45 font-bold'
                      : 'text-stone-400 hover:text-stone-100 border-transparent font-medium'
                  }`}
                >
                  <span className="hidden 2xl:inline">{cfg.shortLabel}</span>
                  <span className="hidden md:inline 2xl:hidden">
                    L{idx + 1}: {cfg.name}
                  </span>
                  <span className="md:hidden">L{idx + 1}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-3.5 text-xs font-mono tabular-nums">
            <span className="flex items-center gap-1.5 text-red-300 font-semibold whitespace-nowrap">
              <Heart className="w-3.5 h-3.5 text-red-400" />
              {hud.lives}/{hud.maxLives}
            </span>
            <span className="flex items-center gap-1.5 text-amber-300 font-semibold whitespace-nowrap">
              <Coins className="w-3.5 h-3.5 text-amber-400" />
              {hud.gold}G
            </span>
            <span className="flex items-center gap-1.5 text-stone-100 font-semibold whitespace-nowrap">
              <Swords className="w-3.5 h-3.5 text-stone-400" />
              {hud.isEndless
                ? `Endless #${hud.waveNumber}`
                : `Wave ${hud.waveNumber}/${hud.totalWaves}`}
            </span>
            <span className="hidden md:flex items-center gap-1.5 text-sky-300 whitespace-nowrap">
              <Sparkles className="w-3.5 h-3.5 text-sky-400" />
              {hud.comboKills} Combo Kills
            </span>
          </div>
        </div>

        {/* Zone 2: Time Controls & Call Wave Early */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => engineRef.current?.togglePause()}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              hud.isPaused
                ? 'bg-amber-500 text-slate-950 border-amber-400'
                : 'bg-[#151c27] text-stone-200 border-white/12 hover:bg-[#1c2534]'
            }`}
            title="Pause / Resume (Space)"
          >
            {hud.isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{hud.isPaused ? 'Resume' : 'Pause'}</span>
          </button>

          <div className="flex items-center bg-[#151c27] border border-white/12 rounded-md p-0.5">
            {([1, 2, 3] as const).map((spd) => (
              <button
                key={spd}
                onClick={() => engineRef.current?.setTimeScale(spd)}
                className={`px-2 py-1 text-xs font-mono rounded transition-colors cursor-pointer ${
                  hud.timeScale === spd
                    ? 'bg-amber-500/25 text-amber-200 font-semibold'
                    : 'text-stone-400 hover:text-stone-100'
                }`}
                title={`Speed ${spd}x (Key ${spd})`}
              >
                {spd}x
              </button>
            ))}
          </div>

          <button
            onClick={() => engineRef.current?.toggleAutoWave()}
            className={`hidden lg:flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              hud.autoWave
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/40'
                : 'bg-[#151c27] text-stone-300 border-white/12 hover:bg-[#1c2534]'
            }`}
          >
            <FastForward className="w-3.5 h-3.5" />
            Auto-Wave
          </button>

          {hud.canCallEarly && (
            <button
              onClick={() => engineRef.current?.callWaveEarly()}
              className="px-3.5 py-1.5 rounded-md text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {hud.waveNumber === 1 && Object.keys(hud.towers).length === 0
                ? 'Start Wave 1'
                : hud.earlyCallBonus > 0
                  ? `Call Wave Early (+${hud.earlyCallBonus}G)`
                  : `Send Wave ${hud.waveNumber}`}
            </button>
          )}

          {hud.phase === GamePhase.Combat && (
            <span className="px-2.5 py-1 text-xs font-mono tabular-nums text-stone-300 whitespace-nowrap">
              Foes: {hud.activeEnemiesCount}
            </span>
          )}
        </div>

        {/* Zone 3: Audio, F1 Telemetry, Unity C# Package */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => engineRef.current?.toggleMute()}
            className="p-2 text-stone-300 hover:text-white bg-[#151c27] hover:bg-[#1c2534] border border-white/12 rounded-md transition-colors cursor-pointer"
            title="Toggle Procedural Audio"
            aria-label="Toggle sound"
          >
            {hud.soundMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={() => setShowVisuals((v) => !v)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showVisuals
                ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                : 'bg-[#151c27] text-stone-200 border-white/12 hover:bg-[#1c2534]'
            }`}
            title="Visuals: Quality Preset & Realm Skin"
          >
            <span>Visuals</span>
          </button>
          <button
            onClick={() => setShowTelemetry((v) => !v)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showTelemetry
                ? 'bg-sky-500/20 text-sky-200 border-sky-400/45'
                : 'bg-[#151c27] text-stone-200 border-white/12 hover:bg-[#1c2534]'
            }`}
            title="Toggle Balance Telemetry Overlay (F1)"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Telemetry (F1)</span>
          </button>
          <button
            onClick={() => setShowUnityModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-200 bg-[#1a2230] hover:bg-[#232d40] border border-amber-500/40 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Code2 className="w-3.5 h-3.5" />
            Unity C# Package
          </button>
        </div>
      </header>

      {/* Subtle Wave / Event Announcement Banner */}
      {hud.bannerMessage && (
        <div className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-20 px-5 py-2 bg-[#0e1219]/92 border border-amber-500/40 rounded-lg shadow-xl text-center">
          <div className="font-display text-sm font-bold tracking-wide text-amber-200">
            {hud.bannerMessage}
          </div>
        </div>
      )}

      {/* Non-Blocking Elite Runestone Draft Strip (Waves 4, 8, 10) */}
      {hud.pendingDraft && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-30 w-[min(680px,94vw)] bg-[#0e1219]/98 border border-sky-400/50 rounded-xl shadow-2xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Gem className="w-4 h-4 text-sky-400" />
              <span className="font-display text-sm font-bold text-amber-200">
                Elite Loot Drop — Draft 1 Tactical Runestone
              </span>
            </div>
            <span className="text-[11px] text-stone-400">
              Socket into any placed tower
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {hud.pendingDraft.map((stoneId, idx) => {
              const cfg = RUNESTONE_CONFIGS[stoneId];
              return (
                <button
                  key={`draft-${hud.waveNumber}-${stoneId}-${idx}`}
                  onClick={() => engineRef.current?.selectRunestoneDraft(stoneId)}
                  className="text-left p-3 rounded-lg bg-[#151c27] hover:bg-[#1c2636] border border-white/12 hover:border-sky-400/60 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="text-xs font-semibold truncate" style={{ color: cfg.colorHex }}>
                      {cfg.name}
                    </div>
                    {cfg.comboRole && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider uppercase shrink-0 border ${
                          cfg.comboRole === 'PRIMER'
                            ? 'bg-sky-500/20 text-sky-200 border-sky-400/45'
                            : 'bg-amber-500/20 text-amber-200 border-amber-400/45'
                        }`}
                      >
                        {cfg.comboRole}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-amber-200 mt-0.5">{cfg.shortTag}</div>
                  <div className="text-[11px] text-stone-300 mt-1 leading-snug">
                    {cfg.description}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Toggleable F1 Balance Telemetry Overlay */}
      {showTelemetry && (
        <TelemetryOverlay hud={hud} onClose={() => setShowTelemetry(false)} />
      )}

      {/* Compact Visuals Popover */}
      {showVisuals && (
        <div className="fixed top-16 right-4 z-30 w-64 bg-[#12161d]/96 border border-amber-500/35 rounded-lg shadow-2xl p-3 text-xs text-stone-200 space-y-3">
          <div className="font-semibold text-amber-200 border-b border-amber-500/20 pb-1.5">
            Realm Visuals
          </div>
          <div className="space-y-1">
            <div className="text-[11px] text-stone-400">Quality Preset</div>
            <div className="grid grid-cols-3 gap-1">
              {(['Ultra', 'High', 'Laptop-Safe'] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => engineRef.current?.setQualityPreset(p)}
                  className={`px-1.5 py-1 rounded border text-[11px] cursor-pointer ${
                    hud.perf?.preset === p
                      ? 'bg-amber-500/25 border-amber-400 text-amber-100'
                      : 'bg-[#19202b] border-white/10 text-stone-300 hover:bg-[#222b3a]'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1">
            <div className="text-[11px] text-stone-400">Realm Skin</div>
            <div className="grid grid-cols-2 gap-1">
              {(
                [
                  ['ironhorn-watch', 'Ironhorn Watch'],
                  ['lothlorien-vale', 'Lothlórien Vale'],
                  ['khazad-hold', 'Khazad Hold'],
                  ['ashlands-front', 'Ashlands Front'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => engineRef.current?.setTolkienSkin(id)}
                  className={`px-2 py-1 rounded border text-[11px] text-left cursor-pointer ${
                    hud.perf?.skin === id
                      ? 'bg-amber-500/25 border-amber-400 text-amber-100'
                      : 'bg-[#19202b] border-white/10 text-stone-300 hover:bg-[#222b3a]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <label className="flex items-center justify-between pt-1 border-t border-white/10 cursor-pointer">
            <span className="text-stone-300">Show Range Rings</span>
            <input
              type="checkbox"
              checked={showRangeRings}
              onChange={(e) => {
                setShowRangeRings(e.target.checked);
                engineRef.current?.setShowRangeRings(e.target.checked);
              }}
            />
          </label>
          <div className="space-y-1 pt-1 border-t border-white/10">
            <div className="flex justify-between text-[11px] text-stone-400">
              <span>Master Volume</span>
              <span className="font-mono tabular-nums text-amber-200">
                {Math.round(audioEngine.getMasterVolume() * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              defaultValue={Math.round(audioEngine.getMasterVolume() * 100)}
              onChange={(e) => audioEngine.setMasterVolume(Number(e.target.value) / 100)}
              className="w-full accent-amber-500 cursor-pointer"
            />
          </div>
        </div>
      )}

      {/* Collapsible Flattened Bottom Tactical Dock */}
      <TacticalBottomDock
        hud={hud}
        collapsed={dockCollapsed}
        onToggleCollapse={() => setDockCollapsed((v) => !v)}
        onSelectPad={(padId) => engineRef.current?.selectPad(padId)}
        onClearPinnedEnemy={() => engineRef.current?.clearPinnedEnemy()}
        onPreviewArchetype={(arch) => engineRef.current?.setPreviewArchetype(arch)}
        onBuildTower={(padId, arch) => engineRef.current?.buildTower(padId, arch)}
        onUpgradeTower={(padId, branch) => engineRef.current?.upgradeTower(padId, branch)}
        onSellTower={(padId) => engineRef.current?.sellTower(padId)}
        onSetPriority={(padId, p) => engineRef.current?.setTowerPriority(padId, p)}
        onSocketRunestone={(padId, stone) => engineRef.current?.socketRunestone(padId, stone)}
        onResetCamera={() => engineRef.current?.resetCamera()}
      />

      {/* Victory / Defeat Post-Match Scorecard */}
      {(hud.phase === GamePhase.Victory || hud.phase === GamePhase.Defeat) && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-lg bg-[#0e1219] border border-amber-500/40 rounded-xl shadow-2xl p-6 text-stone-100">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <h2 className="font-display text-2xl font-bold text-amber-200">
                  {hud.phase === GamePhase.Victory
                    ? 'Citadel Stands Victorious'
                    : `${currentLevel.name} Breached`}
                </h2>
                <p className="text-xs text-stone-400 mt-1">
                  {hud.phase === GamePhase.Victory
                    ? currentLevel.victoryMessage
                    : `Defense overwhelmed on Wave ${hud.waveNumber}. Inspect Telemetry (F1) to refine synergy placement.`}
                </p>
              </div>
              {hud.phase === GamePhase.Victory && (
                <div className="flex items-center gap-1">
                  {[1, 2, 3].map((s) => (
                    <Star
                      key={s}
                      className={`w-6 h-6 ${
                        s <= starRating
                          ? 'text-amber-400 fill-amber-400'
                          : 'text-stone-600'
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4 py-5 font-mono tabular-nums text-sm">
              <div className="p-3 rounded-lg bg-[#141a24] border border-white/10">
                <div className="font-sans text-[11px] text-stone-400">Citadel Lives Remaining</div>
                <div className="text-lg font-bold text-stone-100 mt-0.5">
                  {hud.lives} / {hud.maxLives}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#141a24] border border-white/10">
                <div className="font-sans text-[11px] text-stone-400">Combo Kills / Triggers</div>
                <div className="text-lg font-bold text-sky-300 mt-0.5">
                  {hud.comboKills} / {hud.totalComboTriggers}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#141a24] border border-white/10">
                <div className="font-sans text-[11px] text-stone-400">Overkill Waste %</div>
                <div className="text-lg font-bold text-red-300 mt-0.5">{overkillWastePct}%</div>
              </div>
              <div className="p-3 rounded-lg bg-[#141a24] border border-white/10">
                <div className="font-sans text-[11px] text-stone-400">Early-Call Rush Gold</div>
                <div className="text-lg font-bold text-amber-300 mt-0.5">
                  +{hud.earlyCallBonusEarned}G
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-white/10">
              <button
                onClick={() => engineRef.current?.restartGame()}
                className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-white/10 hover:bg-white/15 text-stone-100 rounded-lg transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Instant Retry
              </button>
              {hud.phase === GamePhase.Victory && (
                <button
                  onClick={() => engineRef.current?.continueEndless()}
                  className={`flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    nextLevel
                      ? 'bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/45'
                      : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                  }`}
                >
                  <InfinityIcon className="w-4 h-4" />
                  Continue to Endless Mode
                </button>
              )}
              {hud.phase === GamePhase.Victory && nextLevel && (
                <button
                  onClick={() => engineRef.current?.loadLevel(nextLevel.id)}
                  className="flex items-center gap-2 px-4 py-2 text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg transition-colors cursor-pointer"
                >
                  Next Level: {nextLevel.name}
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Unity C# (3D URP) Package Explorer & ZIP Downloader */}
      {showUnityModal && (
        <UnityPackageModal onClose={() => setShowUnityModal(false)} />
      )}
    </main>
  );
}
