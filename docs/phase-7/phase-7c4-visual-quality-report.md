# Phase 7C.4 — Visual Motion & Scene Quality Hardening Report

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Phase:** 7C.4 — Visual Motion & Scene Quality Hardening  
**Status:** Implemented & Verified (Stopped for User Review)

---

## 1. Implemented Changes

- `src/domain/asset-coverage.ts` — `auditAnimationAssetCoverage()` auditing all 10 `AnimationActionIdSchema` actions against `assets/characters/official/` without inventing sprites.
- `src/engine/scene-quality-validator.ts` — `SceneQualityValidator` validating `CHARACTER_PROFILE_MISMATCH`, `MISSING_VISUAL_ASSET`, `UNSUPPORTED_ANIMATION_ACTION`, `INVALID_SCENE_DURATION` (`[1.0s, 20.0s]`), `BROKEN_TRANSITION`, and `INVALID_LAYOUT`.
- `src/engine/scene-renderer.ts` — Hardened camera motion (`zoom_in` max `1.12`, `zoom_out` `1.12 -> 1.0`, `pan` `1.08x` crop) to avoid excessive zoom and preserve character proportions & safe margins on `#000000` canvas.
- `src/engine/video-output-validator.ts` — Added `checkBlackFrames` (`ffmpeg -vf blackdetect=d=0.5:pix_th=0.10`) to detect unexpected sustained black segments (`>= 0.5s`).
- `tests/phase7c4.test.ts` — Added regression tests for asset coverage, `SceneQualityValidator`, `blackdetect`, and a real 5-scene MP4 PoC with extracted preview frames.

## 2. Asset Coverage (`AnimationActionIdSchema` — 10 Actions)

- **Supported (6/10, verified on disk)**:
  - `idle_breathing` → `assets/characters/official/poses/01-standing-front.png`
  - `walking` → `assets/characters/official/poses/04-walking.png`
  - `sitting` → `assets/characters/official/poses/05-sitting-thinking.png`
  - `thinking` → `assets/characters/official/poses/05-sitting-thinking.png`
  - `disappointed` → `assets/characters/official/expressions/03-sad.png`
  - `pointing` → `assets/characters/official/poses/06-explaining.png`
- **Unsupported (4/10, no sprites invented)**:
  - `running` (High priority if dynamic urgency scenes are planned; otherwise use `walking` or `AI_I2V`)
  - `head_nod` (Medium priority; can use `01-standing-front.png` with subtle vertical bob)
  - `head_turn` (Low priority; can use `02-side-profile.png` when approved)
  - `bowing` (Low priority; only needed for apology/gratitude scripts)

## 3. Visual Validation

- `SceneQualityValidator` enforces locked `concept-a-official-v1` character profile, existing assets, supported `2D_RIG` actions, `[1.0s, 20.0s]` scene pacing, valid transitions, and `VGN_REEL_LAYOUT_V1` bounds.
- `VideoOutputValidator` with `checkBlackFrames: true` confirmed `unexpectedBlackSegments === 0` on the PoC MP4.

## 4. Actual MP4 PoC & Preview Frames

- **PoC Video**: `assets/experiments/phase7c4-poc/job-7c4-poc-v1.mp4` (5 scenes from `assets/experiments/visual-consistency-test/scene-01.jpg` – `scene-05.jpg`, Stickman Concept A).
- **ffprobe**: `codec_name: h264`, `1080×1920`, `pix_fmt: yuv420p`, `r_frame_rate: 30/1`, `duration: 12.000000s`, `nb_frames: 360`, `audioStatus: NOT_INTEGRATED`.
- **SHA-256**: `AFCB15FAB365564F946F217DFE1DBC176F6E406760A3CA31C526045EEA43F161`
- **Preview Frames**:
  - `assets/experiments/phase7c4-poc/preview-scene-1.png`
  - `assets/experiments/phase7c4-poc/preview-scene-3.png`
  - `assets/experiments/phase7c4-poc/preview-scene-5.png`

## 5. Build & Full Test Results

- `npm.cmd run build` (`tsc --noEmit`): **0 errors**.
- `npm.cmd test` (`vitest run`): **13/13 test files passed, 66/66 tests passed**.

## 6. Remaining Limitations

- Audio narration, Vietnamese subtitles, background music, and audio mixing are intentionally excluded (next phase).
- `running`, `head_nod`, `head_turn`, and `bowing` remain unsupported for `2D_RIG` until approved sprites are added.
