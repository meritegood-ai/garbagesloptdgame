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
  const [showAudio, setShowAudio] = useState(false);
  const [showVisuals, setShowVisuals] = useState(false);
  const [showRangeRings, setShowRangeRings] = useState(true);
  const [showUnityModal, setShowUnityModal] = useState(false);
  const [audioMuted, setAudioMuted] = useState(false);
  const [sfxVolume, setSfxVolume] = useState(0.85);
  const [ambienceVolume, setAmbienceVolume] = useState(0.45);
  const [musicMuted, setMusicMuted] = useState(false);
  const [musicVolume, setMusicVolume] = useState(0.5);

  useEffect(() => {
    setAudioMuted(audioEngine.isMuted());
    setSfxVolume(audioEngine.getSfxVolume());
    setAmbienceVolume(audioEngine.getAmbienceVolume());
    setMusicMuted(audioEngine.isMusicMuted());
    setMusicVolume(audioEngine.getMusicVolume());
  }, []);

  useEffect(() => {
    setAudioMuted(hud.soundMuted);
  }, [hud.soundMuted]);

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
        setShowTelemetry((v) => {
          const next = !v;
          if (next) setShowAudio(false);
          return next;
        });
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
        showTelemetry={showTelemetry}
      />

      {/* Top Tactical Command Bar (Single-Row, Forged-Iron & Burnished Gold, 1280px Safe) */}
      <header className="fixed top-0 inset-x-0 z-20 h-11 bg-[#0e1219]/96 border-b border-[#4a4031] px-2.5 flex items-center justify-between gap-2">
        {/* Left: Level Selector Tabs */}
        <nav
          aria-label="Level Selector"
          className="flex items-center gap-0.5 bg-[#151a23] border border-[#4a4031] rounded-md p-0.5 min-w-0 overflow-x-auto"
        >
          {LEVEL_ORDER.map((lvlId, idx) => {
            const cfg = getLevelConfig(lvlId);
            const active = hud.levelId === lvlId;
            const compactName = cfg.name.split(' ').pop() ?? cfg.name;
            return (
              <button
                key={lvlId}
                onClick={() => engineRef.current?.loadLevel(lvlId)}
                title={`${cfg.shortLabel}${cfg.mechanicTag ? ` · ${cfg.mechanicTag}` : ''}`}
                className={`px-1.5 py-1 text-[11px] font-sans tracking-tight 2xl:px-2 2xl:font-display 2xl:tracking-wide rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                  active
                    ? 'bg-[#d4af37]/18 text-[#f2d68b] border-[#d4af37]/65 font-semibold'
                    : 'text-stone-400 hover:text-stone-100 border-transparent font-medium'
                }`}
              >
                <span className="hidden 2xl:inline">{cfg.shortLabel}</span>
                <span className="hidden lg:inline 2xl:hidden">
                  L{idx + 1}: {compactName}
                </span>
                <span className="lg:hidden">L{idx + 1}</span>
              </button>
            );
          })}
        </nav>

        {/* Right: Time Controls, Wave Trigger, Audio, Visuals, Telemetry, Unity C# Package */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => engineRef.current?.togglePause()}
            className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              hud.isPaused
                ? 'bg-[#d4af37] text-[#0d1016] border-[#f2d68b]/60 font-semibold'
                : 'bg-[#161b24] text-stone-200 border-[#4a4031] hover:bg-[#1f2633]'
            }`}
            title="Pause / Resume (Space)"
          >
            {hud.isPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
            <span className="hidden sm:inline">{hud.isPaused ? 'Resume' : 'Pause'}</span>
          </button>

          <div className="flex items-center bg-[#151a23] border border-[#4a4031] rounded p-0.5 shrink-0">
            {([1, 2, 3] as const).map((spd) => (
              <button
                key={spd}
                onClick={() => engineRef.current?.setTimeScale(spd)}
                className={`px-1.5 py-0.5 text-[11px] font-mono rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                  hud.timeScale === spd
                    ? 'bg-[#d4af37]/20 text-[#f2d68b] border-[#c8a45c]/50 font-semibold'
                    : 'text-stone-400 hover:text-stone-100 border-transparent'
                }`}
                title={`Speed ${spd}x (Key ${spd})`}
              >
                {spd}x
              </button>
            ))}
          </div>

          <button
            onClick={() => engineRef.current?.toggleAutoWave()}
            className={`hidden lg:flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              hud.autoWave
                ? 'bg-emerald-500/18 text-emerald-200 border-emerald-500/45'
                : 'bg-[#161b24] text-stone-300 border-[#4a4031] hover:bg-[#1f2633]'
            }`}
          >
            <FastForward className="w-3 h-3" />
            Auto-Wave
          </button>

          {hud.canCallEarly && (
            <button
              onClick={() => engineRef.current?.callWaveEarly()}
              className="px-2.5 py-1 rounded text-[11px] font-semibold bg-[#d4af37] hover:bg-[#e0be52] text-[#0d1016] border border-[#f2d68b]/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {hud.waveNumber === 1 && Object.keys(hud.towers).length === 0
                ? 'Start Wave 1'
                : hud.earlyCallBonus > 0
                  ? `Call Wave Early (+${hud.earlyCallBonus}G)`
                  : `Send Wave ${hud.waveNumber}`}
            </button>
          )}

          <div className="w-px h-4 bg-[#4a4031] mx-0.5 shrink-0" />

          <button
            onClick={() => {
              setShowAudio((v) => {
                const next = !v;
                if (next) {
                  setShowVisuals(false);
                  setShowTelemetry(false);
                }
                return next;
              });
            }}
            className={`p-1.5 rounded border transition-colors shrink-0 cursor-pointer ${
              showAudio
                ? 'bg-[#d4af37]/20 text-[#f2d68b] border-[#d4af37]/65'
                : audioMuted
                  ? 'bg-[#161b24] text-red-300 border-[#4a4031] hover:bg-[#1f2633]'
                  : 'bg-[#161b24] text-stone-300 hover:text-white border-[#4a4031] hover:bg-[#1f2633]'
            }`}
            title="Audio Controls (Mute, Music, SFX & Ambience)"
            aria-label="Audio controls"
            aria-expanded={showAudio}
          >
            {audioMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={() => {
              setShowVisuals((v) => {
                const next = !v;
                if (next) setShowAudio(false);
                return next;
              });
            }}
            className={`flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showVisuals
                ? 'bg-[#d4af37]/20 text-[#f2d68b] border-[#d4af37]/65'
                : 'bg-[#161b24] text-stone-200 border-[#4a4031] hover:bg-[#1f2633]'
            }`}
            title="Visuals: Quality Preset & Realm Skin"
          >
            <span>Visuals</span>
          </button>
          <button
            onClick={() => {
              setShowTelemetry((v) => {
                const next = !v;
                if (next) setShowAudio(false);
                return next;
              });
            }}
            className={`flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showTelemetry
                ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                : 'bg-[#161b24] text-stone-200 border-[#4a4031] hover:bg-[#1f2633]'
            }`}
            title="Toggle Balance Telemetry Overlay (F1)"
          >
            <BarChart3 className="w-3 h-3 shrink-0" />
            <span className="hidden xl:inline">Telemetry (F1)</span>
          </button>
          <button
            onClick={() => setShowUnityModal(true)}
            className="flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#ecd082] bg-[#181d27] hover:bg-[#212836] border border-[#c8a45c]/55 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Code2 className="w-3 h-3 shrink-0" />
            Unity C# Package
          </button>
        </div>
      </header>

      {/* Compact Live Run Stats Sub-Strip directly underneath Level Selector Tabs */}
      <div className="pointer-events-none fixed top-11 left-2.5 z-20 inline-flex items-center gap-3 px-3 py-1 bg-[#0e1219]/92 border border-t-0 border-[#4a4031] rounded-b-md text-[11px] font-mono tabular-nums shadow-md">
        <span className="flex items-center gap-1.5 text-red-300 font-semibold whitespace-nowrap">
          <Heart className="w-3.5 h-3.5 text-red-400" />
          {hud.lives}/{hud.maxLives}
        </span>
        <span className="w-px h-3 bg-[#4a4031]" />
        <span className="flex items-center gap-1.5 text-[#f2d68b] font-semibold whitespace-nowrap">
          <Coins className="w-3.5 h-3.5 text-[#d4af37]" />
          {hud.gold}G
        </span>
        <span className="w-px h-3 bg-[#4a4031]" />
        <span className="flex items-center gap-1.5 text-[#e6dcc6] font-semibold whitespace-nowrap">
          <Swords className="w-3.5 h-3.5 text-[#c8a45c]" />
          {hud.isEndless
            ? `Endless #${hud.waveNumber}`
            : `Wave ${hud.waveNumber}/${hud.totalWaves}`}
        </span>
        {hud.phase === GamePhase.Combat && (
          <>
            <span className="w-px h-3 bg-[#4a4031]" />
            <span className="text-stone-200 font-semibold whitespace-nowrap">
              Foes: {hud.activeEnemiesCount}
            </span>
          </>
        )}
        <span className="w-px h-3 bg-[#4a4031]" />
        <span className="flex items-center gap-1.5 text-sky-300 whitespace-nowrap">
          <Sparkles className="w-3.5 h-3.5 text-sky-400" />
          {hud.comboKills} Combo Kills
        </span>
      </div>

      {/* Subtle Wave / Event Announcement Banner */}
      {hud.bannerMessage && (
        <div className="pointer-events-none fixed top-20 left-1/2 -translate-x-1/2 z-20 px-5 py-2 bg-[#0e1219]/94 border border-[#c8a45c]/55 rounded-lg shadow-xl text-center">
          <div className="font-display text-sm font-bold tracking-wide text-[#f2d68b]">
            {hud.bannerMessage}
          </div>
        </div>
      )}

      {/* Non-Blocking Elite Runestone Draft Strip (Waves 4, 8, 10) */}
      {hud.pendingDraft && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-30 w-[min(680px,94vw)] bg-[#0e1219]/98 border border-[#c8a45c]/60 rounded-xl shadow-2xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Gem className="w-4 h-4 text-sky-400" />
              <span className="font-display text-sm font-bold text-[#f2d68b]">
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
                  className="text-left p-3 rounded-lg bg-[#161b24] hover:bg-[#1f2633] border border-[#4a4031] hover:border-[#d4af37]/75 transition-colors cursor-pointer"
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
        <TelemetryOverlay
          hud={hud}
          onClose={() => setShowTelemetry(false)}
          onCopyJson={() => engineRef.current?.getTelemetryExportJson() ?? '{}'}
        />
      )}

      {/* Compact Forged-Iron Audio Popover */}
      {showAudio && (
        <div className="fixed top-14 right-3 z-30 w-64 max-h-[calc(100vh-14rem)] overflow-y-auto bg-[#11151d]/96 border border-[#4a4031] rounded-lg shadow-2xl p-3 text-xs text-stone-200 space-y-2.5">
          <div className="flex items-center justify-between border-b border-[#4a4031] pb-1.5">
            <span className="font-semibold text-[#f2d68b]">Audio Controls</span>
            <button
              onClick={() => setShowAudio(false)}
              className="text-[11px] text-stone-400 hover:text-stone-100 cursor-pointer"
              aria-label="Close audio controls"
            >
              Done
            </button>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-stone-300">Mute</span>
            <button
              type="button"
              role="switch"
              aria-checked={audioMuted}
              onClick={() => {
                const nextMuted = !audioMuted;
                audioEngine.setMuted(nextMuted);
                setAudioMuted(nextMuted);
                if (!nextMuted) audioEngine.playUiClick();
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-semibold transition-colors cursor-pointer ${
                audioMuted
                  ? 'bg-red-950/65 border-red-500/45 text-red-200 hover:bg-red-900/65'
                  : 'bg-[#d4af37]/20 border-[#d4af37]/65 text-[#f2d68b] hover:bg-[#d4af37]/30'
              }`}
            >
              {audioMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
              {audioMuted ? 'Muted' : 'Active'}
            </button>
          </div>
          <div className="space-y-1.5 pt-1 border-t border-[#4a4031]">
            <div className="flex items-center justify-between text-[11px] text-stone-400">
              <span>Music</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={musicMuted}
                  aria-label="Mute music"
                  onClick={() => {
                    const nextMuted = !musicMuted;
                    audioEngine.setMusicMuted(nextMuted);
                    setMusicMuted(nextMuted);
                    if (!nextMuted && !audioMuted) audioEngine.playUiClick();
                  }}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold transition-colors cursor-pointer ${
                    musicMuted
                      ? 'bg-red-950/65 border-red-500/45 text-red-200 hover:bg-red-900/65'
                      : 'bg-[#d4af37]/20 border-[#d4af37]/65 text-[#f2d68b] hover:bg-[#d4af37]/30'
                  }`}
                >
                  {musicMuted ? <VolumeX className="w-2.5 h-2.5" /> : <Volume2 className="w-2.5 h-2.5" />}
                  {musicMuted ? 'Muted' : 'On'}
                </button>
                <span className="font-mono tabular-nums text-[#f2d68b] w-8 text-right">
                  {Math.round(musicVolume * 100)}%
                </span>
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(musicVolume * 100)}
              onChange={(e) => {
                const v = Number(e.target.value) / 100;
                audioEngine.setMusicVolume(v);
                setMusicVolume(v);
              }}
              aria-label="Music volume"
              className="w-full accent-amber-500 cursor-pointer"
            />
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-stone-400">
              <span>SFX</span>
              <span className="font-mono tabular-nums text-[#f2d68b]">
                {Math.round(sfxVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(sfxVolume * 100)}
              onChange={(e) => {
                const v = Number(e.target.value) / 100;
                audioEngine.setSfxVolume(v);
                setSfxVolume(v);
              }}
              aria-label="SFX volume"
              className="w-full accent-amber-500 cursor-pointer"
            />
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-stone-400">
              <span>Ambience</span>
              <span className="font-mono tabular-nums text-[#f2d68b]">
                {Math.round(ambienceVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(ambienceVolume * 100)}
              onChange={(e) => {
                const v = Number(e.target.value) / 100;
                audioEngine.setAmbienceVolume(v);
                setAmbienceVolume(v);
              }}
              aria-label="Ambience volume"
              className="w-full accent-amber-500 cursor-pointer"
            />
          </div>
        </div>
      )}

      {/* Compact Visuals Popover */}
      {showVisuals && (
        <div className="fixed top-14 right-3 z-30 w-64 bg-[#11151d]/96 border border-[#4a4031] rounded-lg shadow-2xl p-3 text-xs text-stone-200 space-y-3">
          <div className="font-semibold text-[#f2d68b] border-b border-[#4a4031] pb-1.5">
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
                      ? 'bg-[#d4af37]/20 border-[#d4af37] text-[#f2d68b]'
                      : 'bg-[#161b24] border-[#4a4031] text-stone-300 hover:bg-[#1f2633]'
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
                      ? 'bg-[#d4af37]/20 border-[#d4af37] text-[#f2d68b]'
                      : 'bg-[#161b24] border-[#4a4031] text-stone-300 hover:bg-[#1f2633]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <label className="flex items-center justify-between pt-1 border-t border-[#4a4031] cursor-pointer">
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
          <div className="space-y-1 pt-1 border-t border-[#4a4031]">
            <div className="flex justify-between text-[11px] text-stone-400">
              <span>Master Volume</span>
              <span className="font-mono tabular-nums text-[#f2d68b]">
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
          <div className="w-full max-w-lg bg-[#0e1219] border border-[#c8a45c]/60 rounded-xl shadow-2xl p-6 text-stone-100">
            <div className="flex items-center justify-between border-b border-[#4a4031] pb-4">
              <div>
                <h2 className="font-display text-2xl font-bold text-[#f2d68b]">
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
                          ? 'text-[#d4af37] fill-[#d4af37]'
                          : 'text-stone-600'
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4 py-5 font-mono tabular-nums text-sm">
              <div className="p-3 rounded-lg bg-[#141922] border border-[#4a4031]">
                <div className="font-sans text-[11px] text-stone-400">Citadel Lives Remaining</div>
                <div className="text-lg font-bold text-stone-100 mt-0.5">
                  {hud.lives} / {hud.maxLives}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#141922] border border-[#4a4031]">
                <div className="font-sans text-[11px] text-stone-400">Combo Kills / Triggers</div>
                <div className="text-lg font-bold text-sky-300 mt-0.5">
                  {hud.comboKills} / {hud.totalComboTriggers}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#141922] border border-[#4a4031]">
                <div className="font-sans text-[11px] text-stone-400">Overkill Waste %</div>
                <div className="text-lg font-bold text-red-300 mt-0.5">{overkillWastePct}%</div>
              </div>
              <div className="p-3 rounded-lg bg-[#141922] border border-[#4a4031]">
                <div className="font-sans text-[11px] text-stone-400">Early-Call Rush Gold</div>
                <div className="text-lg font-bold text-[#f2d68b] mt-0.5">
                  +{hud.earlyCallBonusEarned}G
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-[#4a4031]">
              <button
                onClick={() => engineRef.current?.restartGame()}
                className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-[#161b24] hover:bg-[#1f2633] border border-[#4a4031] text-stone-100 rounded-lg transition-colors cursor-pointer"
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
                      : 'bg-[#d4af37] hover:bg-[#e0be52] text-[#0d1016]'
                  }`}
                >
                  <InfinityIcon className="w-4 h-4" />
                  Continue to Endless Mode
                </button>
              )}
              {hud.phase === GamePhase.Victory && nextLevel && (
                <button
                  onClick={() => engineRef.current?.loadLevel(nextLevel.id)}
                  className="flex items-center gap-2 px-4 py-2 text-xs font-bold bg-[#d4af37] hover:bg-[#e0be52] text-[#0d1016] rounded-lg transition-colors cursor-pointer"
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
