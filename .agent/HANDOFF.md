# Tolkien Tower Defense — Project Bible & Rolling Handoff

## 1. Visual & Audio Thesis (Locked)
- **Art Direction:** Grounded, authentic J.R.R. Tolkien high-fantasy—austere Gondorian ashlar masonry, organic curving Elven architecture, geometric Dwarven stonework, and brutalist Orc iron. Naturalistic daylight/overcast skies, warm torch/brazier firelight, and cool mountain mist.
- **Strict Exclusions:** No neon glows, floating crystals, rotating arcade rune rings, glossy glassmorphism, or heavy bloom that washes out terrain/UI.
- **Zero External Assets:** All 3D geometry, PBR maps, sky domes, HUD accents, and Web Audio synthesis generated procedurally in code.

## 2. Non-Negotiable Technical Guardrails
- **Draw-Call Budget:** Strictly `< 120` draw calls (`renderer.info.render.calls`) during active combat waves via `THREE.InstancedMesh` and `BufferGeometryUtils.mergeGeometries`.
- **Zero Per-Frame Allocations:** Pre-allocate all scratch `Vector3`, `Matrix4`, `Quaternion`, `Euler`, and `Color` objects outside the render/update loop; pool projectiles, VFX particles, knockouts, dynamic lights, and floating DOM callouts.
- **Strict GPU Disposal:** Centralize `.dispose()` cleanup for geometries, materials, procedural `CanvasTexture`s, `PMREMGenerator` targets, and `EffectComposer` targets across level switches and preset rebuilds.
- **Quality Presets (`graphicsConfig.ts`):** `Ultra`, `High` (Default), and `Laptop-Safe` (`DPR = 1.0`, `512` PBR maps, direct render).

## 3. Completed Modules & Architecture
- **Pass 1 (Complete & QA-Verified):** `lib/game/graphicsConfig.ts`, `lib/game/pbrMaterialFactory.ts` (7 paired PBR material sets: `granite`, `valleyGrass`, `warRoad`, `ashlar`, `slateRoof`, `charredTimber`, `orcIron`), `lib/game/level1TerrainBuilder.ts` (128×128 continuous valley terrain + merged cobblestone/dirt road + stone pad plinths), `lib/game/level1LandmarkBuilder.ts` (Gondorian Keep with dark slate spires, Orc breach gates without cyan strips, 3 valley cottages, timber bridge — 8 merged draw calls), `lib/game/level1FoliageBuilder.ts` (8 `InstancedMesh`es for conifers, valley oaks, cliffs, crags, boulders, grass tufts), `lib/game/tacticalOverlayManager.ts`, WebGL2 renderer/IBL/lighting in `lib/game/engine.ts`, wired in `lib/game/meshFactory.ts`. Live Level 1 F1 Telemetry: `calls: 111–117` (`< 120`), `triangles: 252,980–253,828`, `geometries: 77`, `textures: 25`, `0` console errors.
- **Pass 2 (Complete & QA-Verified):** `lib/game/level1TerrainBuilder.ts` (96×96 terrain grid), `lib/game/level1FoliageBuilder.ts` (decimated instanced foliage/crags), `lib/game/meshFactory.ts` (merged `buildPadsForLevel` stonework), `lib/game/pbrMaterialFactory.ts` (`invaderHide`, `invaderArmor`, `invaderLeather`), `lib/game/enemyRigBuilder.ts` (6-part articulated Tolkien rigs for all 8 `EnemyArchetype`s), `lib/game/enemyInstancedRenderer.ts` (per-archetype `InstancedMesh` locomotion, chilled/ward cues, pooled knockouts), hooked into `lib/game/engine.ts`. Live Level 1 F1 Telemetry (`High · 1x`): Idle `calls: 61`, `triangles: 94,090`, `geometries: 73`, `textures: 34`; Active Wave 2 (4–5 towers firing, 10 foes): `calls: 79–102` (`< 120`), `triangles: 95,822–99,698`, `0` console errors.
- **Pass 3 (Complete):** `lib/game/tacticalOverlayManager.ts`, `lib/game/combatVfxPool.ts`, forged-iron/parchment HUD & tooltip reskin, `Visuals` popover in `components/IronhornViewport.tsx`, and complete `Telemetry (F1)` wiring in `components/TelemetryOverlay.tsx` (`FPS`, `frameTimeMs`, `calls`, `triangles`, `geometries`, `textures`).
- **Pass 4 (Complete):** `lib/game/audioEngine.ts` (zero-asset procedural Tolkien Web Audio with lazy `ensureContext()`, `SFX` + `Ambience` buses into `DynamicsCompressorNode`, `StereoPannerNode` clamped to `[-0.85, 0.85]`, polyphony cap, skin-aware ambience, and `localStorage` persistence).

## 4. Next Unblocked Step
- **Post-Pass 4:** Port verified visual/audio systems to Level 2 (`Shattered Causeway`) and complete Level 5.

## 5. Hard Scope Fence & Pocketed Items
- **Protected Gameplay:** Do not alter wave compositions, enemy HP/speed, tower DPS/costs, `SHATTER!`/`STORM-BREAK!` combo math, Level 1/Level 2 paths, or Level 3.
- **Pocketed / Off-Table (Do Not Implement Unless Explicitly Unpocketed):**
  - Villager economy, destructible houses/towers, repair priority queue, long-leash raiding orcs, and inter-wave repair/early-call loop.
  - Elevation movement scaling, 3D path height, cross-map resource carryover, Level 3 Siege & Runes tuning, and bulk agent level generation.
