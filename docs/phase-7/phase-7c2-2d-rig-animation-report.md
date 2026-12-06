# Phase 7C.2 — 2D Rig Animation Engine Report

**Status:** Implemented & Verified  
**Strategy:** Quality First — Balanced Budget  
**Target Character:** Stickman Concept A (`concept-a-rig`, `headRadius: 56`, `strokeWidth: 7`)

---

## 1. Files Created

- `src/domain/rig-schemas.ts` — Zod schemas for `EasingTypeSchema` (`linear`, `easeIn`, `easeOut`, `easeInOut`), `PartTransformSchema` (`dx`, `dy`, `angleDeg`), `RigPartSchema`, `RigDefinitionSchema` (with circular hierarchy and missing parent validation), `PoseKeyframeSchema`, `AnimationClipSchema` (with start=0, end=durationSeconds, and monotonic timestamp validation), and `CONCEPT_A_RIG_DEFINITION`.
- `src/domain/animation-clips.ts` — `CLIP_LIBRARY` and `getAnimationClip(actionId)` covering all 10 actions in `AnimationActionIdSchema`: `idle_breathing`, `walking`, `running`, `sitting`, `pointing`, `head_nod`, `head_turn`, `bowing`, `thinking`, `disappointed`.
- `src/engine/animation-engine.ts` — `applyEasing`, `evaluateClipAtTime`, and `AnimationEngine` (`loadRig`, `loadClip`, `evaluateFrames` at 30fps with looping/clamping support).
- `src/engine/animation-renderer.ts` — `AnimationRenderer` rendering evaluated poses to `9:16` (`540x960`) RGBA frames piped to `ffmpeg` for `.gif` (palettegen/paletteuse) and `.mp4` (`libx264`, `yuv420p`, `+faststart`) output with SHA-256 checksums.
- `src/services/rig-animation-service.ts` — `RigAnimationService` integrating `Storyboard` (`2D_RIG` scenes) with `scene_records`, `scene_attempts`, and `job_event_logs` inside `BEGIN IMMEDIATE ... COMMIT` transactions with canonical `inputHash` deduplication.
- `tests/phase7c2.test.ts` — 10 unit and integration tests covering schemas, easing curves, boundary clamping, 30fps frame evaluation, Visual PoC rendering, and SQLite persistence/deduplication.

## 2. Visual PoC Previews

Generated in `assets/experiments/rig-poc/`:
- `assets/experiments/rig-poc/idle_breathing.gif` (540x960, 30fps, 2.0s loop)
- `assets/experiments/rig-poc/walking.mp4` (540x960, 30fps, 2.0s H.264)

## 3. Verification Results

- `npm.cmd run build` (`tsc --noEmit`): **0 errors**
- `npm.cmd test` (`vitest run`): **10 test files passed, 54/54 tests passed** (`tests/phase7c2.test.ts`: 10/10 passed).

## 4. Known Gaps / Proposed Additions

- `talking` and `empathetic` are not currently in `AnimationActionIdSchema` (`src/domain/storyboard-schemas.ts`). They were not added to avoid mutating the approved schema without review.
- `AI_I2V` scenes are intentionally skipped by `RigAnimationService` (handled in Phase 7C.3).
