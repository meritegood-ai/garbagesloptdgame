# Antigravity Engineering & QA Governance (`garbagesloptdgame`)

## 1. Session Boot & Handoff Protocol
- **Always read `.agent/HANDOFF.md` first** before planning, auditing, or editing any file.
- **Always update `.agent/HANDOFF.md`** after every verified pass with modified files, verified telemetry/checks, and the next unblocked step.

## 2. Swarm Delegation Rules
- When running `/swarm` or multi-agent passes:
  - Pin high-reasoning orchestration, architecture review, and final verification to the lead architect.
  - Delegate **disjoint file slices** to fast parallel workers with explicit file ownership and `DO NOT TOUCH` boundaries so parallel edits never collide.

## 3. Zero External Assets & Hard Budgets
- **Zero External Assets:** 100% procedural WebGL/Three.js geometry, Canvas PBR textures, and Web Audio synthesis (`SFX`, `Ambience`, and Level-1-only `Music`). No `.mp3`/`.wav`/`.ogg`/`.glb`/`.png` external assets.
- **Draw-Call & Allocation Budget:** Strictly **`< 120` draw calls** (`renderer.info.render.calls`) during active/peak combat via `THREE.InstancedMesh` and `mergeGeometries`, zero per-frame JS/Three.js allocations in render/update loops, and flat `geometries` / `textures` counts across `Level 1 ↔ 2 ↔ 3 ↔ 4` switches and realm-skin toggles.
- **Protected Gameplay:** Never alter path coordinates, wave schedules, tower/enemy stats, `SHATTER!` / `STORM-BREAK!` combo math, or implement pocketed items listed in `.agent/HANDOFF.md`.

## 4. Fail-Fast QA Rule
- Never run unbounded manual browser wave playthroughs.
- Always verify via:
  1. `npx tsc --noEmit && npm run build` (must exit `0` with `0` errors).
  2. `node scripts/fast-qa.mjs` — executes live headless Chromium WebGL telemetry across Levels 1–4 (`calls < 120`, flat `geometries`/`textures`, `consoleErrors === 0`, `pageErrors === 0`, `contextLost === false`) with a hard `60s` process-tree watchdog.

## 5. Mandatory Proof Output
Every completed pass must report:
1. `git diff --stat`
2. Compile/build status (`tsc --noEmit` & `npm run build`)
3. The JSON summary output from `node scripts/fast-qa.mjs`
