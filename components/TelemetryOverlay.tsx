'use client';

import React, { useState } from 'react';
import { BarChart3, Check, Copy, X } from 'lucide-react';
import { GameHudSnapshot } from '@/lib/game/types';

interface TelemetryOverlayProps {
  hud: GameHudSnapshot;
  onClose: () => void;
  onCopyJson?: () => string;
}

export function TelemetryOverlay({ hud, onClose, onCopyJson }: TelemetryOverlayProps) {
  const [copied, setCopied] = useState(false);
  const globalRaw = hud.totalDamageDealt + hud.totalOverkillDamage;
  const globalOverkillPct =
    globalRaw > 0 ? ((hud.totalOverkillDamage / globalRaw) * 100).toFixed(1) : '0.0';

  const handleCopyJson = async () => {
    if (!onCopyJson) return;
    const json = onCopyJson();
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(json);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok && typeof document !== 'undefined') {
      try {
        const ta = document.createElement('textarea');
        ta.value = json;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <div
      id="balance-telemetry-overlay"
      className="fixed top-16 right-4 z-30 w-[560px] max-w-[94vw] bg-[#0e1219]/96 border border-white/15 rounded-lg shadow-2xl text-stone-100 overflow-hidden"
    >
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 bg-[#141a24]">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-amber-400" />
          <h2 className="text-xs font-semibold tracking-wide text-stone-100">
            Balance Telemetry Overlay (F1)
          </h2>
        </div>
        <div className="flex items-center gap-1.5">
          {onCopyJson && (
            <button
              onClick={handleCopyJson}
              className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-[#1d2432] hover:bg-[#283246] border border-[#4a4031] text-amber-200 transition-colors cursor-pointer"
              title="Copy F1 Telemetry JSON"
            >
              {copied ? (
                <>
                  <Check className="w-3 h-3 text-emerald-400" />
                  <span className="text-emerald-300">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3 text-amber-300" />
                  <span>Copy JSON</span>
                </>
              )}
            </button>
          )}
          <button
            onClick={onClose}
            className="p-1 text-stone-400 hover:text-white transition-colors"
            aria-label="Close telemetry"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Economy & Combat Summary Strip */}
      <div className="grid grid-cols-4 gap-3 px-4 py-3 border-b border-amber-500/20 text-xs bg-[#12161d]">
        <div>
          <div className="text-stone-400 text-[11px]">Wave Total HP</div>
          <div className="font-mono tabular-nums text-sm font-semibold text-stone-100">
            {hud.currentWaveTotalHp.toLocaleString()}
          </div>
        </div>
        <div>
          <div className="text-stone-400 text-[11px]">Cumulative Gold</div>
          <div className="font-mono tabular-nums text-sm font-semibold text-amber-300">
            {hud.cumulativeGoldEarned.toLocaleString()}G
          </div>
        </div>
        <div>
          <div className="text-stone-400 text-[11px]">Combos / Crossfire</div>
          <div className="font-mono tabular-nums text-sm font-semibold text-sky-300">
            {hud.totalComboTriggers} / {hud.crossfireTriggers}
          </div>
        </div>
        <div>
          <div className="text-stone-400 text-[11px]">Overkill Waste</div>
          <div className="font-mono tabular-nums text-sm font-semibold text-red-300">
            {globalOverkillPct}%
          </div>
        </div>
      </div>

      {/* Live WebGL2 Performance & Memory Strip */}
      {hud.perf && (
        <div className="grid grid-cols-4 gap-3 px-4 py-2.5 border-b border-amber-500/20 text-xs bg-[#0d1016]">
          <div>
            <div className="text-stone-400 text-[10px] uppercase tracking-wider">FPS / Frame</div>
            <div className="font-mono tabular-nums text-xs font-semibold text-emerald-300">
              {hud.perf.fps} FPS · {hud.perf.frameTimeMs}ms
            </div>
          </div>
          <div>
            <div className="text-stone-400 text-[10px] uppercase tracking-wider">Calls / Tris</div>
            <div className="font-mono tabular-nums text-xs font-semibold text-stone-200">
              {hud.perf.calls} · {hud.perf.triangles.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-stone-400 text-[10px] uppercase tracking-wider">Geos / Tex</div>
            <div className="font-mono tabular-nums text-xs font-semibold text-stone-200">
              {hud.perf.geometries} / {hud.perf.textures}
            </div>
          </div>
          <div>
            <div className="text-stone-400 text-[10px] uppercase tracking-wider">Preset / DPR</div>
            <div className="font-mono tabular-nums text-xs font-semibold text-amber-200">
              {hud.perf.preset} · {hud.perf.dpr}x
            </div>
          </div>
        </div>
      )}

      {/* Per-Tower DPG & Overkill Table */}
      <div className="max-h-64 overflow-y-auto px-4 py-2">
        {hud.telemetryRows.length === 0 ? (
          <div className="py-6 text-center text-xs text-stone-400">
            Place towers on the Ironhorn Pass build pads to inspect live DPG and overkill telemetry.
          </div>
        ) : (
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead>
              <tr className="text-stone-400 border-b border-white/10 text-[11px] font-sans">
                <th className="py-1.5 font-medium">Tower</th>
                <th className="py-1.5 font-medium">Tier</th>
                <th className="py-1.5 font-medium text-right">Gold</th>
                <th className="py-1.5 font-medium text-right">Damage</th>
                <th className="py-1.5 font-medium text-right">DPG</th>
                <th className="py-1.5 font-medium text-right">OVK%</th>
                <th className="py-1.5 font-medium text-right">Combos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {hud.telemetryRows.map((row) => (
                <tr key={row.id} className="hover:bg-white/[0.03]">
                  <td className="py-1.5 pr-2 font-sans text-stone-200 truncate max-w-[165px]">
                    {row.name}
                    <span className="block text-[10px] text-stone-500">{row.padLabel}</span>
                  </td>
                  <td className="py-1.5 text-amber-300">{row.tierLabel}</td>
                  <td className="py-1.5 text-right text-stone-300">{row.investedGold}G</td>
                  <td className="py-1.5 text-right text-stone-100">
                    {row.damageDealt.toLocaleString()}
                  </td>
                  <td className="py-1.5 text-right text-emerald-300">{row.dpg.toFixed(2)}</td>
                  <td className="py-1.5 text-right text-red-300">{row.overkillPct.toFixed(1)}%</td>
                  <td className="py-1.5 text-right text-sky-300">{row.comboTriggers}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
