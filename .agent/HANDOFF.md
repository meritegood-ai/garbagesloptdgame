# Tolkien Tower Defense — Project Bible & Rolling Handoff

## 1. Locked Visual & Audio Thesis
- **Art Direction:** Grounded, authentic J.R.R. Tolkien realism—weathered Gondorian ashlar masonry, dark slate spires, aged timber, jagged blackened Orc iron, naturalistic valley/chasm daylight, and warm brazier firelight.
- **Strict Exclusions:** No neon cyan strips, no bright-blue toy roofs, no floating arcade crystals, no rotating rune rings, no glossy glassmorphism, and no bloom washout.
- **Zero External Assets:** All 3D geometry, PBR maps, sky domes, UI accents, and Web Audio synthesis generated procedurally in code.
- **Level-1-Only Orchestral Score (Pass 7.5):** Purely instrumental 120 BPM Web Audio arc (`STAGE 0 Pastoral` → `STAGE 1 Jarring Clash` → `STAGE 2 Skirmish` → `STAGE 3 Warfare` + `Victory/Defeat` cadences) gated strictly to `LevelId.IronhornPass` (`'ironhorn-pass'`). Levels 2–5 remain silent on the Music bus.

## 2. Current Verified State
- **Level 1 (`Ironhorn Pass`):** Passes 1–4 & 5.5 complete and QA-verified (`calls: 46–61` idle, `109–112` peak combat, `textures: 34` flat). Pass 7.5 / 7.5b Level-1-only procedural score solidified (`musicSynth.ts` formant-filtered acoustic voices, `>= 5–6ms` zero-click envelopes, `18ms` anti-click `stopAllImmediate()` clash cut; `musicScoreLevel1.ts` minor-2nd/tritone clash stinger & de-cluttered `500–1200 Hz` Stage 3 warfare; `audioEngine.ts` `0.55x` music headroom + `-3.5 dB` `800 Hz` carve + `15ms` mute ramp; `musicEngine.ts` zero-leak `teardownPipeline()`).
- **Level 2 (`Shattered Causeway`):** Pass 5 & 5.5 complete and QA-verified (`calls: 31–34` idle, `44–78` peak Wave 10–12 combat, `textures: 34` flat).
- **Level 3 (`Split-to-Merge Choke`):** Pass 6 complete and QA-verified (`calls: 44–46` idle, `110–112` peak Wave 12 combat, `textures: 34` flat).
- **Level 4 (`Twin-Branch Rejoin`):** Pass 7 terrain, landmarks, and runtime hooks implemented and typechecked (`tsc --noEmit` exit `0`); live browser QA deferred to fast-qa harness.
- **Level 5:** Staged in reserve (next unblocked feature milestone).
- **Pass 6.5:** Shelved.

## 3. Real File & Export Map
- **Core Engine & Configs:**
  - `lib/game/engine.ts` — `IronhornGameEngine` (WebGL2 renderer, PMREM IBL, pooled combat/VFX/telemetry checkpoints, `getTelemetryExportJson()`, Level 1–4 routing)
  - `lib/game/types.ts` — `LevelId`, `LaneId`, `TowerArchetype`, `EnemyArchetype`, `TelemetryCheckpoint`, `GameHudSnapshot`
  - `lib/game/configs.ts` — `LEVEL_CONFIGS`, `TOWER_CONFIGS`, `ENEMY_CONFIGS`, `getLevelConfig`, `getWaveConfig`
  - `lib/game/graphicsConfig.ts` — `QUALITY_PRESETS`, `PBR_TEX_SIZE`, `MAX_ACTIVE_RAGDOLLS`
  - `lib/game/eventBus.ts` — `GameEventBus`
- **Procedural PBR, Skins & Geometry:**
  - `lib/game/pbrMaterialFactory.ts` — `getTolkienPbrMaterials`, `disposePbrCache` (cached `granite`, `valleyGrass`, `warRoad`, `ashlar`, `slateRoof`, `charredTimber`, `orcIron`, `burnishedBrass`, `invaderHide`, `invaderArmor`, `invaderLeather`)
  - `lib/game/skinRegistry.ts` — `applyTolkienSkin` (`ironhorn-watch`, `lothlorien-vale`, `khazad-hold`, `ashlands-front`)
  - `lib/game/meshFactory.ts` — `buildArenaForLevel`, `buildIronhornArena`, `buildShatteredCausewayArena`, `buildSplitMergeChokeArena`, `buildTwinBranchRejoinArena`, `createTowerMesh`, `disposeObjectTree`
  - `lib/game/level1TerrainBuilder.ts` — `sampleLevel1TerrainHeight`, `buildLevel1TerrainAndRoads`
  - `lib/game/level1LandmarkBuilder.ts` — `buildLevel1Landmarks`
  - `lib/game/level1FoliageBuilder.ts` — `buildLevel1FoliageAndCrags`
  - `lib/game/level2TerrainBuilder.ts` — `sampleLevel2TerrainHeight`, `buildLevel2ShatteredCauseway`
  - `lib/game/level3TerrainBuilder.ts` — `sampleLevel3TerrainHeight`, `buildLevel3SplitMergeChoke`
  - `lib/game/level4TerrainBuilder.ts` — `sampleLevel4TerrainHeight`, `buildLevel4TwinBranchRejoin`
- **Instanced Rendering & VFX:**
  - `lib/game/towerMeshBuilder.ts` — `buildArticulatedTolkienTower`
  - `lib/game/towerInstancedRenderer.ts` — `TowerInstancedRenderer`
- `lib/game/enemyRigBuilder.ts` — `buildAllEnemyPartRigs`, `disposeEnemyPartRigs` (exact endpoint limb segments, hip/shoulder/neck joint sockets, 199–282 tris/rig across all 8 archetypes)
  - `lib/game/enemyInstancedRenderer.ts` — `EnemyInstancedRenderer` (asymmetric 2nd-harmonic strides, pelvic counter-twist, turn-banking, hit-flinch/chill/stun/ward reactions, directional tumbling knockouts with bounce/friction/fade, zero per-frame allocations)
  - `lib/game/combatVfxPool.ts` — `CombatVfxPool` (instanced arrows, bolts, boulders, frost shards, storm bolts, rings, particles, 2 pooled flash `PointLight`s)
  - `lib/game/tacticalOverlayManager.ts` — `TacticalOverlayManager`
- **Procedural Audio & Music:**
  - `lib/game/audioEngine.ts` — `audioEngine` (`TolkienAudioEngine`: `SFX`, `Ambience`, `Music` buses, `DynamicsCompressorNode`, `StereoPannerNode`, `duckMusic`, `localStorage` prefs)
  - `lib/game/musicSynth.ts` — `MusicSynth` (mandolin, wood flute, clarinet, violin, war horn, drums, metallic clang, `stopAllImmediate`)
  - `lib/game/musicScoreLevel1.ts` — `Level1ScoreSequencer` (120 BPM lookahead sequencer, `triggerClashStinger`, `playCadence`)
  - `lib/game/musicEngine.ts` — `musicEngine` (`Level1MusicRouter` gated strictly to `LevelId.IronhornPass`)
- **UI & Telemetry Components:**
  - `components/IronhornViewport.tsx` — viewport host, top HUD bar, `Audio Controls` & `Visuals` popovers
  - `components/TacticalBottomDock.tsx` — command dock, build/upgrade controls, truncated wave bar
  - `components/WorldOverlayLayer.tsx` — floating enemy/tower inspection popovers (`#balance-telemetry-overlay` avoidance)
  - `components/TelemetryOverlay.tsx` — `Balance Telemetry Overlay (F1)` with 1-click `Copy JSON`

## 4. Hard Performance & Isolation Invariants
- **Draw Calls:** Strictly `< 120` (`renderer.info.render.calls`) during peak combat across Levels 1–4.
- **Zero Per-Frame Allocations:** Pre-allocated scratch math objects, sample pools, VFX pools, and in-place telemetry checkpoints (`JSON.stringify` only on `Copy JSON` click).
- **Zero Leaks:** Shared `PbrMaterialSet` preserved across `loadLevel` / `restartGame` via `disposeOwnedObjectTree`; `musicEngine` stops and disconnects all Level 1 voices immediately on leaving `LevelId.IronhornPass`, pause, or `dispose()`.
- **Mandatory QA Gate (`scripts/fast-qa.mjs`):** Runs `tsc --noEmit` + live headless Chromium WebGL (`--use-angle=swiftshader`) across Levels 1–4 (`L1 → L2 → L3 → L4 → L1`) with a hard `60s` process-tree watchdog, verifying `calls < 120`, flat `geometries`/`textures`, `consoleErrors === 0`, `pageErrors === 0`, and `contextLost === false`.

## 5. Hard Scope Fence & Pocketed Items (Do Not Implement Unless Explicitly Unpocketed)
- Villager economy, destructible houses/towers, repair priority queue, long-leash raiding orcs, inter-wave repair/early-call loop.
- Elevation movement scaling, 3D path height, cross-map resource carryover, Level 3 Siege & Runes tuning, bulk agent level generation.
