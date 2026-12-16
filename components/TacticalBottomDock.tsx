'use client';

import React from 'react';
import {
  ArrowUpCircle,
  ChevronDown,
  ChevronUp,
  Coins,
  Crosshair,
  Flame,
  Gauge,
  Gem,
  Heart,
  RotateCcw,
  Shield,
  ShieldAlert,
  Snowflake,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  COMBO_META,
  ENEMY_CONFIGS,
  RUNESTONE_CONFIGS,
  TOWER_CONFIGS,
  TOWER_ORDER,
  getLevelConfig,
  getWaveConfig,
} from '@/lib/game/configs';
import {
  ActiveStatusDetail,
  ComboRoleBadge,
  ComboType,
  GameHudSnapshot,
  GamePhase,
  PadCategory,
  RunestoneId,
  TargetingPriority,
  TowerArchetype,
  TowerBranch,
  TowerInstanceState,
} from '@/lib/game/types';

interface TacticalBottomDockProps {
  hud: GameHudSnapshot;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectPad: (padId: string | null) => void;
  onClearPinnedEnemy: () => void;
  onPreviewArchetype: (arch: TowerArchetype | null) => void;
  onBuildTower: (padId: string, arch: TowerArchetype) => void;
  onUpgradeTower: (padId: string, branch?: TowerBranch) => void;
  onSellTower: (padId: string) => void;
  onSetPriority: (padId: string, priority: TargetingPriority) => void;
  onSocketRunestone: (padId: string, stone: RunestoneId | null) => void;
  onResetCamera: () => void;
}

const PRIORITY_OPTIONS: Array<{ value: TargetingPriority; label: string }> = [
  { value: TargetingPriority.First, label: 'First' },
  { value: TargetingPriority.Last, label: 'Last' },
  { value: TargetingPriority.Strongest, label: 'Strongest' },
  { value: TargetingPriority.Weakest, label: 'Weakest' },
  { value: TargetingPriority.Closest, label: 'Closest' },
  { value: TargetingPriority.HighestArmor, label: 'Highest Armor' },
  { value: TargetingPriority.SpecialWarded, label: 'Special / Warded' },
];

const PAD_SHORT_LABEL: Record<PadCategory, string> = {
  [PadCategory.PrimeJunction]: 'Prime Junction',
  [PadCategory.Chokepoint]: 'Chokepoint',
  [PadCategory.ElevatedOverlook]: 'Overlook (+15% RNG)',
  [PadCategory.Standard]: 'Standard Pad',
};

function ComboRoleTag({ role }: { role: ComboRoleBadge }) {
  if (role === 'PRIMER') {
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider uppercase bg-sky-500/20 text-sky-200 border border-sky-400/45 shrink-0">
        PRIMER
      </span>
    );
  }
  if (role === 'DETONATOR') {
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider uppercase bg-amber-500/20 text-amber-200 border border-amber-400/45 shrink-0">
        DETONATOR
      </span>
    );
  }
  if (role === 'SUPPORT') {
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider uppercase bg-emerald-500/20 text-emerald-200 border border-emerald-400/45 shrink-0">
        SUPPORT
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider uppercase bg-violet-500/20 text-violet-200 border border-violet-400/45 shrink-0">
      PRIMER / DETONATOR
    </span>
  );
}

function getEffectiveTowerComboRole(tower: TowerInstanceState): ComboRoleBadge | undefined {
  // Wizard's Beacon T3-B (Starlight Conclave) is Master Aura SUPPORT; T3-A (Tempest Spire) primes Jolt & detonates
  if (tower.archetype === TowerArchetype.WizardsBeacon && tower.tier === 3) {
    return tower.branch === TowerBranch.PathB ? 'SUPPORT' : 'PRIMER / DETONATOR';
  }
  // Dwarven Trebuchet T3-A (Burning Pitch Pot) primes Burning AND detonates Shatter
  if (
    tower.archetype === TowerArchetype.DwarvenTrebuchet &&
    tower.tier === 3 &&
    tower.branch === TowerBranch.PathA
  ) {
    return 'PRIMER / DETONATOR';
  }
  // Elven Watchtower T3-B (Trueflight) capitalizes on primed statuses
  if (
    tower.archetype === TowerArchetype.ElvenWatchtower &&
    tower.tier === 3 &&
    tower.branch === TowerBranch.PathB
  ) {
    return 'DETONATOR';
  }
  // Socketed Frost/Sunder rune turns any Detonator into Primer / Detonator
  const baseRole = TOWER_CONFIGS[tower.archetype].comboRole;
  if (
    tower.socketedRunestone &&
    RUNESTONE_CONFIGS[tower.socketedRunestone].comboRole === 'PRIMER' &&
    baseRole === 'DETONATOR'
  ) {
    return 'PRIMER / DETONATOR';
  }
  return baseRole;
}

function StatusDurationTag({ st }: { st: ActiveStatusDetail }) {
  if (st.type === 'Chill') {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-950/90 border border-sky-400/40 text-[10px] font-mono tabular-nums text-sky-200 shrink-0">
        <Snowflake className="w-3 h-3 text-sky-300" />
        Chill {st.remainingSec.toFixed(1)}s
      </span>
    );
  }
  if (st.type === 'Burn') {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-orange-950/90 border border-orange-400/40 text-[10px] font-mono tabular-nums text-orange-200 shrink-0">
        <Flame className="w-3 h-3 text-orange-400" />
        Burn {st.remainingSec.toFixed(1)}s
      </span>
    );
  }
  if (st.type === 'Sunder') {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-950/90 border border-red-400/40 text-[10px] font-mono tabular-nums text-red-200 shrink-0">
        <ShieldAlert className="w-3 h-3 text-red-400" />
        Sunder ×{st.stacks ?? 1} ({st.remainingSec.toFixed(1)}s)
      </span>
    );
  }
  if (st.type === 'Jolt') {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-violet-950/90 border border-violet-400/40 text-[10px] font-mono tabular-nums text-violet-200 shrink-0">
        <Zap className="w-3 h-3 text-violet-300" />
        Jolt {st.remainingSec.toFixed(1)}s
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-950/90 border border-amber-400/40 text-[10px] font-mono tabular-nums text-amber-200 shrink-0">
      <Sparkles className="w-3 h-3 text-amber-300" />
      Stun {st.remainingSec.toFixed(1)}s
    </span>
  );
}

export function TacticalBottomDock({
  hud,
  collapsed,
  onToggleCollapse,
  onSelectPad,
  onClearPinnedEnemy,
  onPreviewArchetype,
  onBuildTower,
  onUpgradeTower,
  onSellTower,
  onSetPriority,
  onSocketRunestone,
  onResetCamera,
}: TacticalBottomDockProps) {
  const levelCfg = getLevelConfig(hud.levelId);
  const pinnedEnemy = hud.pinnedEnemy;
  const selectedPad =
    !pinnedEnemy && hud.selectedPadId ? levelCfg.padMap[hud.selectedPadId] ?? null : null;
  const selectedTower =
    !pinnedEnemy && hud.selectedPadId ? hud.towers[hud.selectedPadId] ?? null : null;
  const nextWave = getWaveConfig(hud.waveNumber, hud.levelId);

  // Aggregate enemy counts in upcoming wave
  const waveRoster = Array.from(
    nextWave.groups.reduce((map, g) => {
      map.set(g.enemy, (map.get(g.enemy) ?? 0) + g.count);
      return map;
    }, new Map<string, number>()),
  );
  const activeLanes = Array.from(new Set(nextWave.groups.map((g) => g.lane)));
  const laneSummary = activeLanes.map((l) => levelCfg.laneLabels[l] ?? l).join(' + ');
  const rosterSummary = waveRoster
    .map(([archKey, count]) => {
      const eCfg = ENEMY_CONFIGS[archKey as keyof typeof ENEMY_CONFIGS];
      return `${count}× ${eCfg.displayName}`;
    })
    .join(' · ');
  const waveFullTitle = `W${nextWave.waveNumber}: ${nextWave.title} [${laneSummary}]${
    levelCfg.mechanicTag ? ` · ${levelCfg.mechanicTag}` : ''
  } | ${rosterSummary}`;

  return (
    <div className="fixed bottom-0 left-0 right-0 mb-0 z-20 w-full flex flex-col items-center pointer-events-none">
      {/* Collapse / Expand Handle cleanly attached to top lip of the docked bar */}
      <button
        onClick={onToggleCollapse}
        className="pointer-events-auto flex items-center gap-1.5 px-3 py-0.5 text-[11px] font-medium text-[#d8ceb8] hover:text-[#f2d68b] bg-[#0e1219]/96 border border-b-0 border-[#4a4031] rounded-t-md transition-colors cursor-pointer"
      >
        {collapsed ? (
          <>
            <ChevronUp className="w-3.5 h-3.5" />
            Show Controls (H)
          </>
        ) : (
          <>
            <ChevronDown className="w-3.5 h-3.5" />
            Hide Controls (H)
          </>
        )}
      </button>

      {!collapsed && (
        <div className="pointer-events-auto w-full bg-[#0e1219]/96 border-t border-[#4a4031] rounded-none pl-16 pr-4 py-2 text-stone-100">
          {/* MODE 0: PINNED ENEMY INSPECTOR (SINGLE-ROW HORIZONTAL BAR) */}
          {pinnedEnemy && (
            <div className="flex items-center justify-between gap-3 overflow-x-auto">
              {/* Identity + Archetype + Boss Phase */}
              <div className="flex items-center gap-2 shrink-0 pr-3 border-r border-[#4a4031]">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span
                      className="font-display font-bold text-sm whitespace-nowrap"
                      style={{ color: pinnedEnemy.accentHex }}
                    >
                      {pinnedEnemy.displayName}
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-white/10 text-stone-200">
                      {pinnedEnemy.archetypeTag}
                    </span>
                    {pinnedEnemy.bossPhase && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-amber-500/20 text-amber-200 border border-amber-400/40">
                        {pinnedEnemy.bossPhase === 'Ironclad' ? 'Ironclad' : 'Dark Warded'}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-stone-400 max-w-64 truncate" title={pinnedEnemy.traitSummary}>
                    {pinnedEnemy.traitSummary}
                  </div>
                </div>
              </div>

              {/* Core Combat Stats */}
              <div className="flex items-center gap-3.5 font-mono tabular-nums text-xs shrink-0">
                <div className="flex flex-col gap-0.5 min-w-28">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-emerald-300 font-semibold">
                      HP {pinnedEnemy.hp}/{pinnedEnemy.maxHp}
                    </span>
                  </div>
                  <div className="w-28 h-1.5 bg-slate-950 border border-white/15 rounded-xs overflow-hidden">
                    <div
                      className="h-full bg-emerald-500"
                      style={{
                        width: `${Math.round((pinnedEnemy.hp / Math.max(1, pinnedEnemy.maxHp)) * 100)}%`,
                      }}
                    />
                  </div>
                </div>

                {pinnedEnemy.maxWard > 0 && (
                  <div className="flex flex-col gap-0.5 min-w-24">
                    <span className="text-[11px] text-violet-300 font-semibold">
                      Ward {pinnedEnemy.ward}/{pinnedEnemy.maxWard}
                    </span>
                    <div className="w-24 h-1.5 bg-slate-950 border border-violet-400/35 rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-violet-400"
                        style={{
                          width: `${Math.round((pinnedEnemy.ward / Math.max(1, pinnedEnemy.maxWard)) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                <span className="inline-flex items-center gap-1 text-slate-200 whitespace-nowrap">
                  <Shield className="w-3.5 h-3.5 text-slate-400" />
                  Armor {pinnedEnemy.effectiveFlatArmor}
                  {pinnedEnemy.effectiveFlatArmor < pinnedEnemy.flatArmor && (
                    <span className="text-red-300 text-[10px]">
                      (base {pinnedEnemy.flatArmor})
                    </span>
                  )}
                  {pinnedEnemy.percentArmor > 0 && (
                    <span className="text-slate-400">
                      · {Math.round(pinnedEnemy.percentArmor * 100)}%
                    </span>
                  )}
                </span>

                <span className="inline-flex items-center gap-1 text-sky-200 whitespace-nowrap">
                  <Gauge className="w-3.5 h-3.5 text-sky-400" />
                  Spd {pinnedEnemy.effectiveSpeed.toFixed(1)}
                  {pinnedEnemy.effectiveSpeed < pinnedEnemy.speed && (
                    <span className="text-stone-400 text-[10px]">/{pinnedEnemy.speed.toFixed(1)}</span>
                  )}
                  {pinnedEnemy.effectiveSpeed > pinnedEnemy.speed + 0.05 && (
                    <span className="text-amber-300 text-[10px]">(+15%)</span>
                  )}
                </span>

                <span className="inline-flex items-center gap-1 text-amber-300 whitespace-nowrap">
                  <Coins className="w-3.5 h-3.5 text-amber-400" />
                  {pinnedEnemy.bountyGold}G
                </span>

                <span className="inline-flex items-center gap-1 text-red-300 whitespace-nowrap">
                  <Heart className="w-3.5 h-3.5 text-red-400" />
                  -{pinnedEnemy.livesDamage}
                </span>
              </div>

              {/* Active Debuffs */}
              <div className="flex items-center gap-1.5 min-w-0 shrink-0">
                {pinnedEnemy.statuses.length > 0 ? (
                  pinnedEnemy.statuses.map((st, idx) => (
                    <StatusDurationTag key={`${pinnedEnemy.id}-${st.type}-${idx}`} st={st} />
                  ))
                ) : (
                  <span className="text-[11px] text-stone-500 whitespace-nowrap">No active debuffs</span>
                )}
              </div>

              {/* Dismiss */}
              <button
                onClick={onClearPinnedEnemy}
                className="p-1.5 text-stone-400 hover:text-white bg-[#161b24] hover:bg-[#1f2633] border border-[#4a4031] rounded transition-colors shrink-0 cursor-pointer"
                aria-label="Dismiss enemy stats"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* MODE 1: EMPTY BUILD PAD SELECTED -> SINGLE-ROW COMPACT 5-TOWER BUILD BAR */}
          {!pinnedEnemy && selectedPad && !selectedTower && (
            <div className="flex items-center justify-between gap-3 overflow-x-auto">
              <div className="shrink-0 pr-3 border-r border-[#4a4031]">
                <div className="font-display font-bold text-[#f2d68b] text-xs whitespace-nowrap">
                  {selectedPad.label}
                </div>
                <div className="text-[10px] text-stone-400 whitespace-nowrap">
                  {PAD_SHORT_LABEL[selectedPad.category]} · {selectedPad.adjacentPadIds.length} links
                </div>
              </div>

              <div className="flex-1 grid grid-cols-5 gap-1.5 min-w-[680px]">
                {TOWER_ORDER.map((arch) => {
                  const cfg = TOWER_CONFIGS[arch];
                  const affordable = hud.gold >= cfg.tier1.cost;
                  const rng = (cfg.tier1.range * selectedPad.rangeBonusMultiplier).toFixed(1);
                  return (
                    <button
                      key={`build-${selectedPad.id}-${arch}`}
                      disabled={!affordable}
                      onMouseEnter={() => onPreviewArchetype(arch)}
                      onMouseLeave={() => onPreviewArchetype(null)}
                      onClick={() => onBuildTower(selectedPad.id, arch)}
                      className={`text-left px-2.5 py-1.5 rounded border transition-colors cursor-pointer ${
                        affordable
                          ? 'bg-[#161b24] hover:bg-[#1f2633] border-[#4a4031] hover:border-[#d4af37]/75'
                          : 'bg-[#11151d] border-[#4a4031]/35 opacity-50 cursor-not-allowed'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className="font-semibold text-[11px] truncate"
                          style={{ color: cfg.accentHex }}
                        >
                          {cfg.displayName}
                        </span>
                        <span className="font-mono tabular-nums text-[11px] font-semibold text-[#f2d68b] shrink-0">
                          {cfg.tier1.cost}G
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-1">
                        {cfg.comboRole && <ComboRoleTag role={cfg.comboRole} />}
                        <span className="font-mono tabular-nums text-[10px] text-stone-300 truncate">
                          {cfg.tier1.damage}d · {cfg.tier1.attacksPerSecond.toFixed(1)}/s · {rng}r
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              <button
                onClick={() => onSelectPad(null)}
                className="p-1.5 text-stone-400 hover:text-white bg-[#161b24] hover:bg-[#1f2633] border border-[#4a4031] rounded transition-colors shrink-0 cursor-pointer"
                aria-label="Close pad menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* MODE 2: PLACED TOWER SELECTED -> SINGLE-ROW COMPACT INSPECTOR */}
          {!pinnedEnemy && selectedPad && selectedTower && (() => {
            const cfg = TOWER_CONFIGS[selectedTower.archetype];
            const currStats =
              selectedTower.tier === 1
                ? cfg.tier1
                : selectedTower.tier === 2
                  ? cfg.tier2
                  : selectedTower.branch === TowerBranch.PathA
                    ? cfg.tier3A
                    : cfg.tier3B;
            const refundRate =
              hud.phase === GamePhase.Planning && selectedTower.builtDuringPreWave ? 1.0 : 0.75;
            const refundGold = Math.round(selectedTower.totalInvestedGold * refundRate);
            const towerRole = getEffectiveTowerComboRole(selectedTower);

            return (
              <div className="flex items-center justify-between gap-3 overflow-x-auto">
                {/* Tower Identity + Role Badge + Live Stats */}
                <div className="shrink-0 pr-3 border-r border-[#4a4031]">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="font-display font-bold text-xs whitespace-nowrap"
                      style={{ color: cfg.accentHex }}
                    >
                      {currStats.name}
                    </span>
                    <span className="text-[10px] text-stone-400 font-mono">
                      T{selectedTower.tier}
                      {selectedTower.tier === 3
                        ? selectedTower.branch === TowerBranch.PathA
                          ? '-A'
                          : '-B'
                        : ''}
                    </span>
                    {towerRole && <ComboRoleTag role={towerRole} />}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 font-mono tabular-nums text-[10px] text-stone-300 whitespace-nowrap">
                    <span>
                      DMG {selectedTower.effectiveDamage} · APS {selectedTower.effectiveAps.toFixed(2)} · RNG{' '}
                      {selectedTower.effectiveRange.toFixed(1)}
                    </span>
                    {selectedTower.auraFireRateBuff > 0 && (
                      <span className="text-violet-300 font-sans">
                        (+{Math.round(selectedTower.auraFireRateBuff * 100)}% Aura)
                      </span>
                    )}
                  </div>
                </div>

                {/* Upgrade Controls (Compact Inline) */}
                <div className="flex items-center gap-1.5 shrink-0">
                  {selectedTower.tier === 1 && (
                    <button
                      disabled={hud.gold < cfg.tier2.cost}
                      onClick={() => onUpgradeTower(selectedPad.id)}
                      title={cfg.tier2.description}
                      className={`text-left px-2.5 py-1 rounded border transition-colors cursor-pointer ${
                        hud.gold >= cfg.tier2.cost
                          ? 'bg-[#161b24] hover:bg-[#1f2633] border-[#c8a45c]/55 hover:border-[#d4af37]'
                          : 'bg-[#11151d] border-[#4a4031]/35 opacity-50 cursor-not-allowed'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="flex items-center gap-1 font-semibold text-[#f2d68b] whitespace-nowrap">
                          <ArrowUpCircle className="w-3.5 h-3.5" />
                          T2: {cfg.tier2.name}
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-[#d4af37]">
                          {cfg.tier2.cost}G
                        </span>
                      </div>
                      <div className="font-mono tabular-nums text-[10px] text-emerald-300 whitespace-nowrap">
                        +{cfg.tier2.damage - cfg.tier1.damage} DMG · +
                        {(cfg.tier2.attacksPerSecond - cfg.tier1.attacksPerSecond).toFixed(2)} APS · +
                        {(cfg.tier2.range - cfg.tier1.range).toFixed(1)} RNG
                      </div>
                    </button>
                  )}

                  {selectedTower.tier === 2 &&
                    [
                      { branch: TowerBranch.PathA, stats: cfg.tier3A, tag: 'T3-A' },
                      { branch: TowerBranch.PathB, stats: cfg.tier3B, tag: 'T3-B' },
                    ].map(({ branch, stats, tag }) => {
                      const canAfford = hud.gold >= stats.cost;
                      return (
                        <button
                          key={`${selectedTower.id}-${tag}`}
                          disabled={!canAfford}
                          onClick={() => onUpgradeTower(selectedPad.id, branch)}
                          title={stats.description}
                          className={`text-left px-2.5 py-1 rounded border transition-colors cursor-pointer ${
                            canAfford
                              ? 'bg-[#161b24] hover:bg-[#1f2633] border-[#c8a45c]/55 hover:border-[#d4af37]'
                              : 'bg-[#11151d] border-[#4a4031]/35 opacity-50 cursor-not-allowed'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-[#f2d68b] whitespace-nowrap">
                              {tag}: {stats.name}
                            </span>
                            <span className="font-mono tabular-nums text-[#d4af37] shrink-0">
                              {stats.cost}G
                            </span>
                          </div>
                          <div className="font-mono tabular-nums text-[10px] text-emerald-300 whitespace-nowrap">
                            +{stats.damage - cfg.tier2.damage} DMG · {stats.effectTag}
                          </div>
                        </button>
                      );
                    })}

                  {selectedTower.tier === 3 && (
                    <div
                      className="px-2.5 py-1 rounded bg-[#141922] border border-[#4a4031] text-[10px] whitespace-nowrap"
                      title={currStats.description}
                    >
                      <span className="text-[#f2d68b] font-semibold">{currStats.effectTag}</span>
                      <span className="text-stone-500 mx-1.5">·</span>
                      <span className="font-mono tabular-nums text-stone-300">
                        {Math.round(selectedTower.damageDealt).toLocaleString()} DMG · {selectedTower.kills}K ·{' '}
                        {selectedTower.comboTriggers}C
                      </span>
                    </div>
                  )}
                </div>

                {/* Compact Targeting Selector */}
                <div className="flex items-center gap-1.5 shrink-0 pl-2 border-l border-[#4a4031]">
                  <Crosshair className="w-3.5 h-3.5 text-[#d4af37] shrink-0" />
                  <select
                    aria-label="Targeting priority"
                    value={selectedTower.priority}
                    onChange={(e) =>
                      onSetPriority(selectedPad.id, e.target.value as TargetingPriority)
                    }
                    className="bg-[#161b24] text-stone-100 text-[11px] font-medium border border-[#4a4031] rounded px-2 py-1 focus:outline-none focus:border-[#d4af37] cursor-pointer"
                  >
                    {PRIORITY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value} className="bg-[#0e1219] text-stone-100">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Compact Runestone Socket Control */}
                <div className="flex items-center gap-1.5 shrink-0 pl-2 border-l border-[#4a4031]">
                  <Gem className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  {selectedTower.socketedRunestone ? (
                    <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-[#141a24] border border-sky-400/35 text-[11px] whitespace-nowrap">
                      <span
                        className="font-semibold"
                        style={{
                          color: RUNESTONE_CONFIGS[selectedTower.socketedRunestone].colorHex,
                        }}
                      >
                        {RUNESTONE_CONFIGS[selectedTower.socketedRunestone].name}
                      </span>
                      {RUNESTONE_CONFIGS[selectedTower.socketedRunestone].comboRole && (
                        <ComboRoleTag
                          role={RUNESTONE_CONFIGS[selectedTower.socketedRunestone].comboRole!}
                        />
                      )}
                      {hud.phase === GamePhase.Planning && (
                        <button
                          onClick={() => onSocketRunestone(selectedPad.id, null)}
                          className="ml-1 text-[10px] text-stone-300 hover:text-white underline cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  ) : hud.ownedRunestones.length > 0 ? (
                    <div className="flex items-center gap-1">
                      {hud.ownedRunestones.map((stoneId, idx) => {
                        const rCfg = RUNESTONE_CONFIGS[stoneId];
                        return (
                          <button
                            key={`socket-${selectedTower.id}-${stoneId}-${idx}`}
                            onClick={() => onSocketRunestone(selectedPad.id, stoneId)}
                            title={rCfg.description}
                            className="flex items-center gap-1.5 px-2 py-1 rounded bg-[#141a24] hover:bg-[#1d2738] border border-sky-400/40 text-[11px] whitespace-nowrap cursor-pointer"
                          >
                            <span className="font-semibold" style={{ color: rCfg.colorHex }}>
                              +{rCfg.name}
                            </span>
                            {rCfg.comboRole && <ComboRoleTag role={rCfg.comboRole} />}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <span className="text-[10px] text-stone-500 whitespace-nowrap">
                      Empty Socket
                    </span>
                  )}
                </div>

                {/* Sell + Close */}
                <div className="flex items-center gap-1.5 shrink-0 pl-2 border-l border-[#4a4031]">
                  <button
                    onClick={() => onSellTower(selectedPad.id)}
                    className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-red-200 bg-red-950/60 hover:bg-red-900/70 border border-red-500/35 rounded transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    +{refundGold}G
                  </button>
                  <button
                    onClick={() => onSelectPad(null)}
                    className="p-1.5 text-stone-400 hover:text-white bg-[#161b24] hover:bg-[#1f2633] border border-[#4a4031] rounded transition-colors cursor-pointer"
                    aria-label="Close inspector"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })()}

          {/* MODE 3: DEFAULT SINGLE-ROW WAVE INTEL & COMBO STRIP */}
          {!pinnedEnemy && !selectedPad && (
            <div className="flex items-center justify-between gap-4 min-w-0 text-xs">
              {/* Next Wave Roster (constrained & truncated with full-composition tooltip) */}
              <div
                className="flex-1 min-w-0 truncate"
                title={waveFullTitle}
              >
                <span className="font-display font-bold text-[#f2d68b] mr-2.5">
                  W{nextWave.waveNumber}: {nextWave.title}
                </span>
                <span className="text-[11px] text-stone-400 mr-2.5">
                  [{laneSummary}]
                </span>
                {levelCfg.mechanicTag && (
                  <span className="inline-block px-1.5 py-0.5 rounded bg-[#d4af37]/15 border border-[#c8a45c]/45 text-[10px] font-semibold text-[#f2d68b] mr-2.5">
                    {levelCfg.mechanicTag}
                  </span>
                )}
                <span className="text-[#4a4031] mr-2.5">|</span>
                {waveRoster.map(([archKey, count], idx) => {
                  const eCfg = ENEMY_CONFIGS[archKey as keyof typeof ENEMY_CONFIGS];
                  return (
                    <span
                      key={`wave-${nextWave.waveNumber}-${archKey}`}
                      className={`text-[11px] text-stone-200 font-mono tabular-nums ${
                        idx < waveRoster.length - 1 ? 'mr-2.5' : ''
                      }`}
                    >
                      <span className="font-semibold" style={{ color: eCfg.accentHex }}>
                        {count}×
                      </span>{' '}
                      <span className="font-sans">{eCfg.displayName}</span>
                    </span>
                  );
                })}
              </div>

              {/* Compact Combo Formula Reference + Unsocketed Runestones */}
              <div className="hidden xl:flex items-center gap-3 pl-3 border-l border-[#4a4031] text-[11px] whitespace-nowrap shrink-0">
                {hud.ownedRunestones.length > 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-sky-200">
                    <Gem className="w-3.5 h-3.5 text-sky-400" />
                    Unsocketed:{' '}
                    <span className="text-[#f2d68b] font-semibold">
                      {hud.ownedRunestones.map((id) => RUNESTONE_CONFIGS[id].name).join(', ')}
                    </span>
                    <span className="text-stone-400">(select tower)</span>
                  </span>
                ) : (
                  (Object.keys(COMBO_META) as ComboType[]).slice(0, 2).map((c) => (
                    <span key={`combo-ref-${c}`}>
                      <span className="font-semibold" style={{ color: COMBO_META[c].color }}>
                        {COMBO_META[c].label}
                      </span>{' '}
                      <span className="text-stone-400">{COMBO_META[c].formula}</span>
                    </span>
                  ))
                )}
              </div>

              {/* Right Quick Hint + Reset View */}
              <div className="flex items-center gap-2.5 shrink-0 pl-2 border-l border-[#4a4031]">
                <span className="hidden md:inline text-[11px] text-stone-400 whitespace-nowrap">
                  Click pad to build · Click foe to inspect
                </span>
                <button
                  onClick={onResetCamera}
                  className="flex items-center gap-1 px-2.5 py-1 text-[11px] text-stone-200 bg-[#161b24] hover:bg-[#1f2633] border border-[#4a4031] rounded transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset (R)
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
