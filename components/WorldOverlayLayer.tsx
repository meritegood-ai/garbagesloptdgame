'use client';

import React from 'react';
import {
  Crosshair,
  Flame,
  Gem,
  Shield,
  ShieldAlert,
  Snowflake,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  ActiveStatusDetail,
  ComboRoleBadge,
  HoveredEnemyTooltip,
  HoveredTowerTooltip,
  HudEnemyOverlay,
} from '@/lib/game/types';

export interface ProjectedFloater {
  id: number;
  text: string;
  color: string;
  x: number;
  y: number;
  isCombo: boolean;
  opacity: number;
}

interface WorldOverlayLayerProps {
  enemies: HudEnemyOverlay[];
  floaters: ProjectedFloater[];
  hoveredEnemy: HoveredEnemyTooltip | null;
  hoveredTower: HoveredTowerTooltip | null;
  showTelemetry?: boolean;
}

function TowerRoleBadgePill({ role }: { role: ComboRoleBadge }) {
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

function clampTooltipPos(
  cursorX: number,
  cursorY: number,
  tipW: number,
  tipH: number,
  avoidRightTelemetry = false,
) {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
  const f1El =
    avoidRightTelemetry && typeof document !== 'undefined'
      ? document.getElementById('balance-telemetry-overlay')
      : null;
  const f1Rect = f1El ? f1El.getBoundingClientRect() : null;

  let y =
    cursorY + 14 + tipH > vh - 76
      ? Math.max(58, cursorY - tipH - 10)
      : Math.max(58, cursorY + 14);

  let rightBound = vw - 8;
  if (f1Rect) {
    rightBound = f1Rect.left - 12;
  } else if (avoidRightTelemetry) {
    const telemetryWidth = Math.min(560, Math.round(vw * 0.94));
    rightBound = Math.max(tipW + 16, vw - telemetryWidth - 24);
  }

  let x =
    cursorX + 16 + tipW > rightBound
      ? Math.max(8, cursorX - tipW - 14)
      : cursorX + 16;

  if (f1Rect && x + tipW > f1Rect.left - 12 && y < f1Rect.bottom + 8 && y + tipH > f1Rect.top - 8) {
    if (f1Rect.left - 12 - tipW >= 8) {
      x = f1Rect.left - 12 - tipW;
    } else if (f1Rect.bottom + 12 + tipH <= vh - 76) {
      y = f1Rect.bottom + 12;
      x = Math.min(vw - tipW - 8, Math.max(8, cursorX - tipW * 0.5));
    } else {
      x = Math.max(8, f1Rect.left - 12 - tipW);
    }
  } else if (avoidRightTelemetry && x + tipW > rightBound) {
    x = Math.max(8, rightBound - tipW);
  }

  return { x, y };
}

function renderStatusChip(enemyId: number, st: ActiveStatusDetail, idx: number) {
  const chipKey = `${enemyId}-${st.type}-${idx}`;
  if (st.type === 'Chill') {
    return (
      <span
        key={chipKey}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-950/90 border border-sky-400/40 text-[10px] font-mono tabular-nums text-sky-200"
      >
        <Snowflake className="w-2.5 h-2.5 text-sky-300" />
        {st.remainingSec.toFixed(1)}s
      </span>
    );
  }
  if (st.type === 'Burn') {
    return (
      <span
        key={chipKey}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-orange-950/90 border border-orange-400/40 text-[10px] font-mono tabular-nums text-orange-200"
      >
        <Flame className="w-2.5 h-2.5 text-orange-400" />
        {st.remainingSec.toFixed(1)}s
      </span>
    );
  }
  if (st.type === 'Sunder') {
    return (
      <span
        key={chipKey}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-950/90 border border-red-400/40 text-[10px] font-mono tabular-nums text-red-200"
      >
        <ShieldAlert className="w-2.5 h-2.5 text-red-400" />
        ×{st.stacks ?? 1} {st.remainingSec.toFixed(1)}s
      </span>
    );
  }
  if (st.type === 'Jolt') {
    return (
      <span
        key={chipKey}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-violet-950/90 border border-violet-400/40 text-[10px] font-mono tabular-nums text-violet-200"
      >
        <Zap className="w-2.5 h-2.5 text-violet-300" />
        {st.remainingSec.toFixed(1)}s
      </span>
    );
  }
  return (
    <span
      key={chipKey}
      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-950/90 border border-amber-400/40 text-[10px] font-mono tabular-nums text-amber-200"
    >
      <Sparkles className="w-2.5 h-2.5 text-amber-300" />
      {st.remainingSec.toFixed(1)}s
    </span>
  );
}

export const WorldOverlayLayer = React.memo(function WorldOverlayLayer({
  enemies,
  floaters,
  hoveredEnemy,
  hoveredTower,
  showTelemetry = false,
}: WorldOverlayLayerProps) {
  // Clamp tooltips inside viewport so they never overflow edges, top/bottom HUD bars, or open TelemetryOverlay
  const enemyTooltipPos = hoveredEnemy
    ? clampTooltipPos(hoveredEnemy.cursorX, hoveredEnemy.cursorY, 248, 132, showTelemetry)
    : null;

  const towerTooltipPos =
    !hoveredEnemy && hoveredTower
      ? clampTooltipPos(hoveredTower.cursorX, hoveredTower.cursorY, 276, 204, showTelemetry)
      : null;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden select-none">
      {enemies.map((e) => (
        <div
          key={`enemy-ov-${e.id}`}
          style={{
            transform: `translate3d(${e.screenX}px, ${e.screenY}px, 0) translate(-50%, -100%)`,
          }}
          className="absolute left-0 top-0 flex flex-col items-center gap-1 will-change-transform"
        >
          {/* Boss Nameplate cleanly elevated above status icons & HP/Ward bars */}
          {e.isBoss && e.bossPhase && (
            <span className="mb-1 text-[10px] font-semibold tracking-wider text-amber-200 bg-[#0d1016]/95 px-2 py-0.5 rounded border border-amber-500/50 shadow whitespace-nowrap">
              SIEGE TROLL · {e.bossPhase === 'Ironclad' ? 'IRONCLAD' : 'DARK WARDED'}
            </span>
          )}

          {e.statuses.length > 0 && (
            <div className="flex items-center gap-1 min-h-3.5">
              {e.statuses.includes('Chill') && (
                <Snowflake className="w-3 h-3 text-sky-300 drop-shadow" />
              )}
              {e.statuses.includes('Burn') && (
                <Flame className="w-3 h-3 text-orange-400 drop-shadow" />
              )}
              {e.statuses.includes('Sunder') && (
                <span className="flex items-center text-[9px] font-mono font-bold text-red-400 bg-black/80 px-1 rounded">
                  <ShieldAlert className="w-2.5 h-2.5 mr-0.5" />
                  {e.sunderStacks}
                </span>
              )}
              {e.statuses.includes('Jolt') && (
                <Zap className="w-3 h-3 text-violet-300 drop-shadow" />
              )}
              {e.statuses.includes('Stun') && (
                <Sparkles className="w-3 h-3 text-amber-300 drop-shadow" />
              )}
            </div>
          )}

          {/* Ward Bar (if enemy has Dark Ward) */}
          {e.hasWard && e.wardRatio > 0 && (
            <div
              className={`${e.isBoss ? 'w-28 h-1.5' : 'w-11 h-1'} bg-slate-950/90 border border-violet-400/50 rounded-xs overflow-hidden`}
            >
              <div
                className="h-full bg-violet-400"
                style={{ width: `${Math.round(e.wardRatio * 100)}%` }}
              />
            </div>
          )}

          {/* HP Bar */}
          <div
            className={`${e.isBoss ? 'w-28 h-2' : 'w-11 h-1.5'} bg-slate-950/90 border border-white/25 rounded-xs overflow-hidden`}
          >
            <div
              className={`h-full ${e.isBoss ? 'bg-amber-500' : e.hpRatio > 0.5 ? 'bg-emerald-500' : e.hpRatio > 0.25 ? 'bg-amber-400' : 'bg-red-500'}`}
              style={{ width: `${Math.round(e.hpRatio * 100)}%` }}
            />
          </div>
        </div>
      ))}

      {floaters.map((f) => (
        <div
          key={`floater-${f.id}`}
          style={{
            transform: `translate3d(${f.x}px, ${f.y}px, 0) translate(-50%, -50%)`,
            opacity: f.opacity,
            color: f.color,
          }}
          className={`absolute left-0 top-0 whitespace-nowrap font-display font-bold tracking-wide drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)] will-change-transform ${
            f.isCombo ? 'text-sm' : 'text-xs font-mono'
          }`}
        >
          {f.text}
        </div>
      ))}

      {/* Lightweight Cursor-Anchored Enemy Hover Tooltip */}
      {hoveredEnemy && enemyTooltipPos && (
        <div
          style={{
            transform: `translate3d(${enemyTooltipPos.x}px, ${enemyTooltipPos.y}px, 0)`,
          }}
          className="fixed left-0 top-0 z-30 w-60 bg-[#0e1219]/96 border border-white/20 rounded-md shadow-2xl px-2.5 py-2 text-stone-100 will-change-transform"
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="font-display text-xs font-bold truncate"
              style={{ color: hoveredEnemy.accentHex }}
            >
              {hoveredEnemy.displayName}
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-white/10 text-stone-200 shrink-0">
              {hoveredEnemy.archetypeTag}
            </span>
          </div>

          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
            <span className="text-emerald-300 font-semibold">
              HP {hoveredEnemy.hp}/{hoveredEnemy.maxHp}
            </span>
            {hoveredEnemy.maxWard > 0 && (
              <span className="text-violet-300 font-semibold">
                Ward {hoveredEnemy.ward}/{hoveredEnemy.maxWard}
              </span>
            )}
          </div>

          <div className="mt-1 flex items-center gap-2 text-[10px] font-mono tabular-nums text-stone-300">
            <span className="inline-flex items-center gap-1">
              <Shield className="w-3 h-3 text-slate-300" />
              Armor {hoveredEnemy.effectiveFlatArmor}
              {hoveredEnemy.percentArmor > 0
                ? ` · ${Math.round(hoveredEnemy.percentArmor * 100)}%`
                : ''}
            </span>
            {hoveredEnemy.bossPhase && (
              <span className="text-amber-300 font-sans font-semibold">
                {hoveredEnemy.bossPhase === 'Ironclad' ? 'Ironclad' : 'Dark Warded'}
              </span>
            )}
          </div>

          {hoveredEnemy.statuses.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {hoveredEnemy.statuses.map((st, idx) =>
                renderStatusChip(hoveredEnemy.id, st, idx),
              )}
            </div>
          )}

          <div className="mt-1.5 pt-1 border-t border-white/10 text-[10px] text-stone-400">
            Click enemy to pin full stats
          </div>
        </div>
      )}

      {/* Cursor-Anchored Placed Tower Hover Tooltip (Exact Visual Parity with Enemy Tooltip) */}
      {!hoveredEnemy && hoveredTower && towerTooltipPos && (
        <div
          style={{
            transform: `translate3d(${towerTooltipPos.x}px, ${towerTooltipPos.y}px, 0)`,
          }}
          className="fixed left-0 top-0 z-30 w-[272px] bg-[#0e1219]/96 border border-white/20 rounded-md shadow-2xl px-2.5 py-2 text-stone-100 will-change-transform"
        >
          {/* Header: Tier Badge + Tower Name + Role Pill(s) */}
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="px-1 py-0.5 rounded bg-white/10 border border-white/15 font-mono text-[9px] font-bold text-stone-200 shrink-0">
                {hoveredTower.tierLabel}
              </span>
              <span
                className="font-display text-xs font-bold uppercase tracking-wide truncate"
                style={{ color: hoveredTower.accentHex }}
              >
                {hoveredTower.displayName}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <TowerRoleBadgePill role={hoveredTower.roleBadge} />
              {hoveredTower.secondaryRoleBadge && (
                <TowerRoleBadgePill role={hoveredTower.secondaryRoleBadge} />
              )}
            </div>
          </div>

          {/* Live Effective Stats Grid (DMG, APS, RNG, DPS) */}
          <div className="mt-1.5 grid grid-cols-4 gap-1 bg-white/[0.04] border border-white/10 rounded px-2 py-1 font-mono tabular-nums text-[10px]">
            <div>
              <div className="text-[9px] text-stone-400">DMG</div>
              <div className="text-stone-100 font-semibold">{hoveredTower.effectiveDamage}</div>
            </div>
            <div>
              <div className="text-[9px] text-stone-400">APS</div>
              <div className="text-stone-100 font-semibold">
                {hoveredTower.effectiveAps.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-[9px] text-stone-400">RNG</div>
              <div className="text-stone-100 font-semibold">
                {hoveredTower.effectiveRange.toFixed(1)}
              </div>
            </div>
            <div>
              <div className="text-[9px] text-stone-400">DPS</div>
              <div className="text-amber-300 font-semibold">
                {hoveredTower.effectiveDps.toFixed(1)}
              </div>
            </div>
          </div>

          {/* Active Aura Buffs / Runic Aura Emission */}
          {(hoveredTower.auraFireRateBuff > 0 ||
            hoveredTower.auraComboBuff > 0 ||
            hoveredTower.auraGrantedLabel) && (
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
              {hoveredTower.auraFireRateBuff > 0 && (
                <span className="text-violet-300 font-mono tabular-nums">
                  +{Math.round(hoveredTower.auraFireRateBuff * 100)}% APS Aura
                  {hoveredTower.auraComboBuff > 0
                    ? ` · +${Math.round(hoveredTower.auraComboBuff * 100)}% Combo`
                    : ''}
                </span>
              )}
              {hoveredTower.auraGrantedLabel && (
                <span className="text-emerald-300 font-mono tabular-nums">
                  {hoveredTower.auraGrantedLabel}
                </span>
              )}
            </div>
          )}

          {/* Targeting Priority + Socketed Runestone */}
          <div className="mt-1.5 space-y-1 text-[10px]">
            <div className="flex items-center justify-between gap-2 text-stone-300">
              <span className="inline-flex items-center gap-1 text-stone-400">
                <Crosshair className="w-3 h-3 text-amber-400 shrink-0" />
                Target
              </span>
              <span className="font-medium text-stone-100 truncate">
                {hoveredTower.priorityLabel}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-stone-400 shrink-0">
                <Gem className="w-3 h-3 text-sky-400 shrink-0" />
                Socket
              </span>
              {hoveredTower.socketedRunestoneName ? (
                <span className="truncate text-right">
                  <span
                    className="font-semibold"
                    style={{ color: hoveredTower.socketedRunestoneColor ?? '#bae6fd' }}
                  >
                    {hoveredTower.socketedRunestoneName}
                  </span>
                  {hoveredTower.socketedRunestoneSummary && (
                    <span className="text-stone-400">
                      {' '}
                      · {hoveredTower.socketedRunestoneSummary}
                    </span>
                  )}
                </span>
              ) : (
                <span className="text-stone-500">Empty Socket</span>
              )}
            </div>
          </div>

          {/* Lifetime Damage & Combo / Kill Contributions */}
          <div className="mt-1.5 pt-1.5 border-t border-white/10 flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
            <span className="text-stone-200 font-semibold">
              TOTAL DMG {hoveredTower.damageDealt.toLocaleString()}
            </span>
            <span className="text-sky-300">
              {hoveredTower.kills}K · {hoveredTower.comboTriggers}C
            </span>
          </div>

          <div className="mt-1 pt-1 border-t border-white/10 text-[10px] text-stone-400">
            {hoveredTower.isSelected
              ? 'Pinned in Command Dock'
              : 'Click tower to inspect & upgrade'}
          </div>
        </div>
      )}
    </div>
  );
});
