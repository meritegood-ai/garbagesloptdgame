# Tolkien Tower Defense — Project Bible & Rolling Handoff

## 1. Locked Visual & Audio Thesis
- **Art Direction:** Grounded, authentic J.R.R. Tolkien realism—weathered Gondorian ashlar masonry, dark slate spires, aged timber, jagged blackened Orc iron, naturalistic valley/chasm daylight, and warm brazier firelight.
- **Strict Exclusions:** No neon cyan strips, no bright-blue toy roofs, no floating arcade crystals, no rotating rune rings, no glossy glassmorphism, and no bloom washout.
- **Zero External Assets:** All 3D geometry, PBR maps, sky domes, UI accents, and Web Audio synthesis generated procedurally in code.
- **Level-1-Only Orchestral Score (Pass 7.5):** Superseded on Level 1 (`LevelId.IronhornPass`) by `/assets/audio/Black_Iron_Engine.mp3` via `audioEngine.ts` (**PASSED live playtest**; `musicEngine.unlockAndStartIfLevel1()` gated off in `lib/game/musicEngine.ts`). Level 5 (`LevelId.ThreefoldBreach`) `/assets/audio/Calculated_Siege.mp3` (**PASSED live playtest**).

## 2. Current Verified State
- **Levels 1–5 Environmental Animations (Offline Overhaul):** Wired `arenaRoot.userData.updateLevelEnv(dt, elapsed)` and `disposeLevelEnv()` in `lib/game/engine.ts` across all 5 levels (L1 wind-driven banners + instanced ember/brazier flicker; left-lane `addTimberBridge` prop removed to prevent intruder clipping; L2 chasm mist wisps + 24 flame tongues + 36 sparks; L3 corridor/gatehouse banners + 20 flames + 30 sparks; L4 bastion torches + central-ruin/rejoin banners + flames/sparks; L5 30 siege flames + 30 sparks + wind-whipped war banners) with zero per-frame allocations and `< 120` draw calls. `app/layout.tsx` uses local/system font stacks for offline `npm run build`, and `lib/game/assetLoader.ts` scaffolds future `.glb`/PBR drop-ins.
- **Levels 1–5 Soundtrack Mapping (`lib/game/audioEngine.ts`):** **PASSED live playtest.** All 5 levels use lazy `<audio>` playback with zero procedural overlap, clean teardown on level switch, and HUD mute/volume/pause sync: L1 (`ironhorn-pass`) → `/assets/audio/Black_Iron_Engine.mp3`, L2 (`shattered-causeway`) → `/assets/audio/The_Causeway_Grind.mp3`, L3 (`split-merge-choke`) → `/assets/audio/The_Great_Machine_Falls.mp3`, L4 (`twin-branch-rejoin`) → `/assets/audio/Calculated_Siege.mp3`, L5 (`threefold-breach`) → `/assets/audio/Iron_Pulse.mp3`.
- **Level 3 (`Split-to-Merge Choke`):** Pass 6 complete and QA-verified (`calls: 44–46` idle, `110–112` peak Wave 12 combat, `textures: 34` flat).
- **Level 4 (`Twin-Branch Rejoin`):** **CERTIFIED (Pass 7 + Final Certification).** Continuous `96×96` terrain, non-overlapping `BranchNorth`/`BranchSouth`/entry/rejoin roads, cleared kerbstones, ashlar retaining walls, Gondorian East Gatehouse, West Orc breach gate, tapered pad plinths (`<= 1.08`), `ensurePadHitLayers()`, `BranchAerial` early-call floater, pre-warmed `DarkShaman`/`ArmoredSiegeTroll` pools, zero-leak `musicEngine.setActiveLevel(TwinBranchRejoin)` isolation, and `fast-qa.mjs` headless WebGL verified (`calls: 36 < 120`, `flatResources: true`, `consoleErrors: 0`, `pageErrors: 0`, `contextLost: false`).
- **Lighting & Shadow Parity (Levels 1–5):** Unified `keyLight` shadow frustum (`[-28, 28] × [-22, 22]`, `near: 4, far: 80`), `bias: -0.0005`, `normalBias: 0.035`, warmer `HemisphereLight` ground bounce (`0x4e473c`), balanced `rimLight` (`0.68`), and `applyTolkienSkin` re-sync on `loadLevel()` in `lib/game/engine.ts`. Fixed `ElevatedOverlook` pedestal Z-fighting/black wedges in `lib/game/meshFactory.ts`, compact 5-tab top HUD fit in `components/IronhornViewport.tsx`, and fortress banner Z-fighting across Levels 1–5 (`bannerX = tx - 1.76/1.78` + `polygonOffset` on `bannerMat`).
- **Pass 6.5:** Shelved.

## 3. Real File & Export Map
- **Procedural Locomotion System (`lib/game/locomotion/*`):** Wired into `lib/game/engine.ts` (`createIntruderRig`, `createInitialLocomotionState`, `disposeRigArchetypeCache`, `updateProceduralGait`, `assignLocomotionLOD`, `updateKinematicsFromTransform`, `applyAdditiveDynamics`, `triggerHitFlinch`, `triggerAttackSwing`). Zero per-frame allocations; clean disposal on teardown. Saved as working baseline (`lib/game/locomotion/`), but visual quality is still unsatisfactory and flagged for a future animation rework pass.
  - `lib/game/engine.ts` — `IronhornGameEngine` (WebGL2 renderer, PMREM IBL, pooled combat/VFX/telemetry checkpoints, `getTelemetryExportJson()`, Level 1–5 routing, virtual `head`/`torso`/`legs` hitboxes + 2nd-order spring-damper `k=95/140, c=22/18`, pooled `160` blood droplets + `120` ring-buffer ground decals + `48` armor debris plates, 4-state locomotion machine `>60%`/`60–35%`/`35–10%`/`<=10%` HP with `0.30s` blend, `0.24`/`0.36` kneel/crawl dip, `0.48`/`1.44` rad pitch & `y >= 0.02` clamp, coupled thoracic weight-shift, Ironclad `<= 35% HP` `0.30s` rear-back/twist armor-rip (`-0.38` rad pitch, `0.42` twist, `0.85` arm-sweep, debris at `0.15s` beat) → exposed Skirmisher-speed sprint + `1.25x` incoming damage)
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
  - `lib/game/level5TerrainBuilder.ts` — `sampleLevel5TerrainHeight`, `buildLevel5ThreefoldBreach`
- **Instanced Rendering & VFX:**
  - `lib/game/towerMeshBuilder.ts` — `buildArticulatedTolkienTower`
  - `lib/game/towerInstancedRenderer.ts` — `TowerInstancedRenderer`
- `lib/game/enemyRigBuilder.ts` — `buildAllEnemyPartRigs`, `disposeEnemyPartRigs` (exact endpoint limb segments, hip/shoulder/neck joint sockets, 199–282 tris/rig across all 8 archetypes)
  - `lib/game/enemyInstancedRenderer.ts` — `EnemyInstancedRenderer` (asymmetric 2nd-harmonic strides, pelvic counter-twist, turn-banking, hit-flinch with `0xff2b2b` red flash/chill/stun/ward reactions, directional tumbling knockouts with bounce/friction/fade, zero per-frame allocations)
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
- **Mandatory QA Gate (`scripts/fast-qa.mjs`):** Runs `tsc --noEmit` + live headless Chromium WebGL (`--use-angle=swiftshader`) across Levels 1–5 (`L1 → L2 → L3 → L4 → L5 → L1`) with a hard `60s` process-tree watchdog, verifying `calls < 120`, flat `geometries`/`textures` (`82 / 32` on Level 1), `consoleErrors === 0`, `pageErrors === 0`, and `contextLost === false`. Frame-Time Creep & Teardown Audit closed: zero GPU/scene leaks; `this.smoothedFrameMs = 16.7` reset in `loadLevel()` so `perf.fps`/`frameTimeMs` reflect the newly loaded level immediately.

## 5. Hard Scope Fence & Pocketed Items (Do Not Implement Unless Explicitly Unpocketed)
- Villager economy, destructible houses/towers, repair priority queue, long-leash raiding orcs, inter-wave repair/early-call loop.
- Elevation movement scaling, 3D path height, cross-map resource carryover, Level 3 Siege & Runes tuning, bulk agent level generation.
- Levels 2–5 Balance Pass (L2 currently leaks enemies; defer L3–L5 tuning until post-rework).
