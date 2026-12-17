# OPERATING DIRECTIVE — STANDARDS, SCOPE & REPORTING CONTRACT

## 1. PROJECT IDENTITY & GUARDRAILS
- **Project:** Procedural 3D Tower Defense (Levels 1–5).
- **Zero External Assets:** No external audio, textures, or 3D models (`.mp3`, `.wav`, `.ogg`, `.png`, `.glb`). All geometry, PBR maps, and audio remain procedural.
- **Performance Ceiling:** Maintain `< 120` draw calls per level, zero per-frame heap allocations in hot loops, and flat GPU resource counts (`geometries`, `textures`) across all level transitions.
- **Audio Safety:** Always call `ensureContext()` before any `if (!ctx) return` guard. Enforce polyphony caps and disconnect/dispose scheduled nodes on level switch.
- **Handoff Rule:** Read `.agent/HANDOFF.md` before editing and update `.agent/HANDOFF.md` after every verified build.

## 2. EXECUTION PROTOCOL
- **Pre-Task Gate:** Run `git status --short` before starting. If unrelated modified files exist, stop and report them before proceeding unless the directive explicitly instructs you to leave them untouched.
- **Strict Scope:** Touch only the files required by the directive. Do not refactor unrelated code, alter HUD layout, or modify `lib/game/engine.ts` unless explicitly instructed.
- **Cleanliness:** Do not commit temporary logs, screenshots, or stray untracked files. Do not push to remote unless explicitly ordered.
- **Ambiguity:** If a requirement conflicts with existing architecture or cannot be verified, stop and report the exact blocker—do not guess or substitute a silent workaround.

## 3. MANDATORY VERIFICATION & REPORT CONTRACT
Every completed task must include all four items below with no omissions:
1. **Working Tree & Scope:** Output of `git status --short` and `git diff --stat`.
2. **Implementation Summary:** Concise, factual summary of the exact architectural changes (e.g., node graph, math/LUT layout, teardown path) and any known limitations headless QA cannot test.
3. **Build Check:** Confirmation that `npx tsc --noEmit && npm run build` passed with `0` errors.
4. **QA Telemetry:** Full JSON output from `node scripts/fast-qa.mjs` confirming `ok: true`, `consoleErrors: 0`, `pageErrors: 0`, `allCallsUnder120: true`, and `flatResources: true`.

## 4. COMMUNICATION STANDARD
- Keep reports terse, technical, and matter-of-fact. No filler, excuses, or restating the prompt.
- If a required check was skipped or failed, state it plainly at the top of the report.
