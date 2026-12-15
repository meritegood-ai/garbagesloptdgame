'use client';

import React, { useState } from 'react';
import JSZip from 'jszip';
import {
  BookOpen,
  Check,
  Code2,
  Copy,
  Download,
  FileCode,
  Scale,
  X,
} from 'lucide-react';
import {
  CAMPAIGN_WAVES,
  COMBO_META,
  TOWER_CONFIGS,
  TOWER_ORDER,
  computeWaveTotalBounty,
  computeWaveTotalHp,
} from '@/lib/game/configs';
import { ComboType } from '@/lib/game/types';
import { ALL_UNITY_SCRIPTS } from '@/lib/unity/unityScriptsGameplay';

interface UnityPackageModalProps {
  onClose: () => void;
}

export function UnityPackageModal({ onClose }: UnityPackageModalProps) {
  const [activeTab, setActiveTab] = useState<'scripts' | 'balance' | 'quickstart'>('scripts');
  const [selectedPath, setSelectedPath] = useState<string>('VerticalSliceBootstrapper.cs');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const selectedScript =
    ALL_UNITY_SCRIPTS.find((s) => s.path === selectedPath) ?? ALL_UNITY_SCRIPTS[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(selectedScript.code);
      setCopiedPath(selectedScript.path);
      setTimeout(() => setCopiedPath(null), 1800);
    } catch {
      // Fallback ignored in restricted clipboard contexts
    }
  };

  const handleDownloadZip = async () => {
    setDownloading(true);
    try {
      const zip = new JSZip();
      const root = zip.folder('IronhornPass_UnityURP/Assets/Scripts/IronhornPass')!;
      for (const file of ALL_UNITY_SCRIPTS) {
        root.file(file.path, file.code);
      }
      root.file(
        'README_QUICKSTART.md',
        `# Ironhorn Pass — Unity 3D (URP) Vertical Slice\n\n## 3-Step Quickstart\n1. Create a new Unity 2022.3 LTS or Unity 6 **3D (URP)** project.\n2. Copy the \`IronhornPass\` scripts folder into \`Assets/Scripts/IronhornPass/\`.\n3. Create an empty GameObject in any blank scene, attach \`VerticalSliceBootstrapper.cs\`, and press **Play**.\n\n### Controls\n- Left-Click Pad: Build / Upgrade / Target Priority\n- Right-Click Drag: Orbit Camera | Scroll: Zoom | WASD: Pan | R: Reset Camera\n- Space: Pause | 1 / 2 / 3: Game Speed | F1: Balance Telemetry Overlay\n`,
      );
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'IronhornPass_UnityURP_VerticalSlice.zip';
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-6xl h-[86vh] bg-[#0e1219] border border-white/15 rounded-xl shadow-2xl flex flex-col overflow-hidden text-stone-100">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-[#131923]">
          <div>
            <h2 className="font-display text-lg font-bold tracking-wide text-amber-200">
              Ironhorn Pass — Unity C# (3D URP) Vertical Slice
            </h2>
            <p className="text-xs text-stone-400 mt-0.5">
              {ALL_UNITY_SCRIPTS.length} complete, zero-stub C# scripts · Self-bootstrapping via VerticalSliceBootstrapper.cs
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={handleDownloadZip}
              disabled={downloading}
              className="flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {downloading ? 'Packaging ZIP...' : 'Download Unity C# ZIP'}
            </button>
            <button
              onClick={onClose}
              className="p-2 text-stone-400 hover:text-white rounded-lg hover:bg-white/5 transition-colors cursor-pointer"
              aria-label="Close Unity package modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 px-6 py-2.5 border-b border-white/10 bg-[#111620]">
          <button
            onClick={() => setActiveTab('scripts')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'scripts'
                ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                : 'text-stone-400 hover:text-stone-100'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            Complete C# Scripts ({ALL_UNITY_SCRIPTS.length})
          </button>
          <button
            onClick={() => setActiveTab('balance')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'balance'
                ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                : 'text-stone-400 hover:text-stone-100'
            }`}
          >
            <Scale className="w-3.5 h-3.5" />
            Balance Tables (DPG · Combos · Waves 1–12)
          </button>
          <button
            onClick={() => setActiveTab('quickstart')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'quickstart'
                ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                : 'text-stone-400 hover:text-stone-100'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Architecture & 3-Step Quickstart
          </button>
        </div>

        {/* Body */}
        {activeTab === 'scripts' && (
          <div className="flex-1 flex min-h-0">
            {/* Folder Tree Sidebar */}
            <div className="w-68 border-r border-white/10 overflow-y-auto p-3 bg-[#0c1017] shrink-0">
              <div className="text-[11px] font-medium text-stone-400 px-2 pb-2">
                Assets/Scripts/IronhornPass/
              </div>
              <div className="space-y-1">
                {ALL_UNITY_SCRIPTS.map((script) => (
                  <button
                    key={script.path}
                    onClick={() => setSelectedPath(script.path)}
                    className={`w-full text-left px-2.5 py-2 rounded-md text-xs flex items-center gap-2 transition-colors cursor-pointer ${
                      selectedPath === script.path
                        ? 'bg-amber-500/15 text-amber-200 border border-amber-500/30'
                        : 'text-stone-300 hover:bg-white/5'
                    }`}
                  >
                    <FileCode className="w-3.5 h-3.5 shrink-0 text-stone-400" />
                    <span className="truncate font-mono text-[11px]">{script.path}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Code Inspector */}
            <div className="flex-1 flex flex-col min-w-0 bg-[#0b0e14]">
              <div className="flex items-center justify-between px-5 py-3 border-b border-white/10 bg-[#10151e]">
                <div className="min-w-0">
                  <div className="font-mono text-xs font-semibold text-amber-200">
                    {selectedScript.path}
                  </div>
                  <div className="text-xs text-stone-400 truncate mt-0.5">
                    {selectedScript.summary}
                  </div>
                </div>
                <button
                  onClick={handleCopy}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white/10 hover:bg-white/15 text-stone-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedPath === selectedScript.path ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy C#
                    </>
                  )}
                </button>
              </div>
              <pre className="flex-1 overflow-auto p-5 text-xs font-mono leading-relaxed text-stone-200">
                <code>{selectedScript.code}</code>
              </pre>
            </div>
          </div>
        )}

        {activeTab === 'balance' && (
          <div className="flex-1 overflow-y-auto p-6 space-y-8">
            {/* Tower DPG Table */}
            <section>
              <h3 className="font-display text-sm font-bold text-amber-200 mb-3">
                01. Tower Roster & Normalized DPG Baseline
              </h3>
              <div className="overflow-x-auto border border-white/10 rounded-lg">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead className="bg-[#141a24] text-stone-400 font-sans">
                    <tr>
                      <th className="px-3 py-2 font-medium">Archetype</th>
                      <th className="px-3 py-2 font-medium text-right">T1 Cost</th>
                      <th className="px-3 py-2 font-medium text-right">T1 DMG / APS</th>
                      <th className="px-3 py-2 font-medium text-right">T1 DPS</th>
                      <th className="px-3 py-2 font-medium text-right">Base DPG</th>
                      <th className="px-3 py-2 font-medium">T3-A Branch</th>
                      <th className="px-3 py-2 font-medium">T3-B Branch</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {TOWER_ORDER.map((arch) => {
                      const c = TOWER_CONFIGS[arch];
                      const dps = c.tier1.damage * c.tier1.attacksPerSecond;
                      const dpg = dps / c.tier1.cost;
                      return (
                        <tr key={arch} className="hover:bg-white/[0.02]">
                          <td className="px-3 py-2 font-sans font-medium text-stone-100">
                            {c.displayName}
                            <span className="block text-[11px] text-stone-400 font-normal">
                              {c.roleTag}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right text-amber-300">{c.tier1.cost}G</td>
                          <td className="px-3 py-2 text-right">
                            {c.tier1.damage} / {c.tier1.attacksPerSecond.toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-right text-stone-100">{dps.toFixed(1)}</td>
                          <td className="px-3 py-2 text-right text-emerald-300">
                            {dpg.toFixed(2)}
                          </td>
                          <td className="px-3 py-2 font-sans text-stone-300">
                            {c.tier3A.name} ({c.tier3A.cost}G)
                          </td>
                          <td className="px-3 py-2 font-sans text-stone-300">
                            {c.tier3B.name} ({c.tier3B.cost}G)
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Combo Multipliers */}
            <section>
              <h3 className="font-display text-sm font-bold text-amber-200 mb-3">
                02. Status Primer → Detonator Combo Reactions (+15% Combo Bounty)
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(Object.keys(COMBO_META) as ComboType[]).map((combo) => (
                  <div
                    key={combo}
                    className="p-3.5 rounded-lg bg-[#141a24] border border-white/10"
                  >
                    <div
                      className="font-display text-xs font-bold tracking-wide"
                      style={{ color: COMBO_META[combo].color }}
                    >
                      {COMBO_META[combo].label}
                    </div>
                    <div className="text-xs text-stone-300 mt-1">{COMBO_META[combo].formula}</div>
                  </div>
                ))}
              </div>
            </section>

            {/* Wave 1-12 HP vs Gold Curve */}
            <section>
              <h3 className="font-display text-sm font-bold text-amber-200 mb-3">
                03. Wave 1–12 Effective HP & Economy Scaling Curve
              </h3>
              <div className="overflow-x-auto border border-white/10 rounded-lg">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead className="bg-[#141a24] text-stone-400 font-sans">
                    <tr>
                      <th className="px-3 py-2 font-medium">Wave</th>
                      <th className="px-3 py-2 font-medium">Title</th>
                      <th className="px-3 py-2 font-medium text-right">HP Scale</th>
                      <th className="px-3 py-2 font-medium text-right">Total EHP</th>
                      <th className="px-3 py-2 font-medium text-right">Wave Gold</th>
                      <th className="px-3 py-2 font-medium text-right">Cumul. Gold</th>
                      <th className="px-3 py-2 font-medium">Milestone</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {CAMPAIGN_WAVES.reduce<Array<{ wave: (typeof CAMPAIGN_WAVES)[number]; cumGold: number }>>(
                      (acc, w) => {
                        const prev = acc.length > 0 ? acc[acc.length - 1].cumGold : 180;
                        acc.push({ wave: w, cumGold: prev + computeWaveTotalBounty(w) });
                        return acc;
                      },
                      [],
                    ).map(({ wave, cumGold }) => (
                      <tr key={wave.waveNumber} className="hover:bg-white/[0.02]">
                        <td className="px-3 py-2 text-amber-300">W{wave.waveNumber}</td>
                        <td className="px-3 py-2 font-sans text-stone-100">{wave.title}</td>
                        <td className="px-3 py-2 text-right">{wave.hpMultiplier.toFixed(2)}x</td>
                        <td className="px-3 py-2 text-right text-stone-100">
                          {computeWaveTotalHp(wave).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-right text-amber-300">
                          +{computeWaveTotalBounty(wave)}G
                        </td>
                        <td className="px-3 py-2 text-right text-emerald-300">{cumGold}G</td>
                        <td className="px-3 py-2 font-sans text-stone-400">
                          {wave.dropsRunestone
                            ? 'Runestone Draft'
                            : wave.waveNumber === 5
                              ? 'Flank + Air Opens'
                              : wave.waveNumber === 12
                                ? 'Siege Troll Boss'
                                : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {activeTab === 'quickstart' && (
          <div className="flex-1 overflow-y-auto p-6 space-y-6 max-w-4xl">
            <section>
              <h3 className="font-display text-base font-bold text-amber-200 mb-2">
                3-Step Unity 3D (URP) Quickstart
              </h3>
              <ol className="space-y-3 text-sm text-stone-300 list-decimal list-inside">
                <li>
                  <strong className="text-stone-100">Download & Extract:</strong> Click{' '}
                  <span className="text-amber-300">Download Unity C# ZIP</span> above and copy the{' '}
                  <code className="font-mono text-xs bg-white/10 px-1.5 py-0.5 rounded">
                    IronhornPass/
                  </code>{' '}
                  folder into your Unity 3D (URP) project under{' '}
                  <code className="font-mono text-xs bg-white/10 px-1.5 py-0.5 rounded">
                    Assets/Scripts/
                  </code>
                  .
                </li>
                <li>
                  <strong className="text-stone-100">Attach Bootstrapper:</strong> Open any blank
                  Unity 3D scene, create an empty GameObject named{' '}
                  <code className="font-mono text-xs bg-white/10 px-1.5 py-0.5 rounded">
                    Bootstrap
                  </code>
                  , and attach{' '}
                  <code className="font-mono text-xs bg-white/10 px-1.5 py-0.5 rounded">
                    VerticalSliceBootstrapper.cs
                  </code>
                  .
                </li>
                <li>
                  <strong className="text-stone-100">Press Play:</strong> Lighting, elevated
                  tactical camera, Ironhorn Pass geometry, 16 strategic pads, Citadel Gate, object
                  pools, synthesized PCM AudioClips, HUD, and the F1 Balance Telemetry Overlay are
                  constructed automatically with zero external assets.
                </li>
              </ol>
            </section>

            <section className="pt-4 border-t border-white/10">
              <h3 className="font-display text-base font-bold text-amber-200 mb-2">
                Decoupled 5-System Architecture Summary
              </h3>
              <ul className="space-y-2 text-sm text-stone-300">
                <li>
                  <strong className="text-stone-100">Core/EventBus.cs:</strong> Strongly typed
                  publish/subscribe bus decoupling all 5 runtime systems with zero scene references.
                </li>
                <li>
                  <strong className="text-stone-100">Map/PathSystem.cs:</strong> Constant-speed
                  waypoint spline evaluator for West Ravine, North Crag Flank, and Aerial Corridor.
                </li>
                <li>
                  <strong className="text-stone-100">Towers/TowerTargetingSystem.cs:</strong> Runs
                  target acquisition on a 12 Hz fixed accumulator supporting all 7 targeting
                  priorities and Runic Aura recalculation.
                </li>
                <li>
                  <strong className="text-stone-100">Combat/ObjectPoolManager.cs:</strong> Pre-warms
                  enemies, projectiles, and VFX bursts on Awake so dense waves allocate zero heap
                  memory.
                </li>
                <li>
                  <strong className="text-stone-100">Synergy/EconomyAndSynergyManager.cs:</strong>{' '}
                  Centralizes Flat + Percentage Armor math, Dark Wards, all 4 Primer→Detonator
                  combos, Crossfire Proximity Links, and Combo Bounties.
                </li>
              </ul>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
