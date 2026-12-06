# Phase 7C.3 — Scene Assembly Implementation Report

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Phase:** 7C.3 — Scene Assembly  
**Strategy:** Quality First + Balanced Budget  
**Status:** Implemented & Verified (Stopped for User Review)

---

## 1. Architecture & Implemented Files

- `src/config/reel-layout.ts` — `ReelLayoutSchema` and `VGN_REEL_LAYOUT_V1` (`1080×1920`, `30fps`, `#000000` canvas background, `mainPanel` `1080×608` at `y=656`, `imageFit: 'contain'`).
- `src/db/migrations/0004_video_versions.sql` — `video_versions` table with `UNIQUE(job_id, assembly_version)` and `idx_video_versions_input_hash`.
- `src/db/schema.ts` — `videoVersions` Drizzle table definition.
- `src/engine/timeline-builder.ts` — `TimelineBuilder` (ordered scenes, `startTime`/`endTime`, `totalDuration = sum(sceneDurations)`, gap/overlap/duration/transition validation).
- `src/engine/scene-renderer.ts` — `SceneRenderer` normalizing each scene to `1080×1920`, `30fps`, `h264`, `yuv420p` (`tv` range) with `#000000` padding and optional camera motion (`static`, `zoom_in`, `zoom_out`, `pan`) and fades.
- `src/engine/video-composer.ts` — `VideoComposer` concatenating ordered scene intermediates via `spawn('ffmpeg', ...)` with `-movflags +faststart` and safe temp cleanup.
- `src/engine/video-output-validator.ts` — `VideoOutputValidator` verifying MP4 via `ffprobe` (`1080×1920`, `30fps`, `h264`, `yuv420p`), `audioStatus = NOT_INTEGRATED`, SHA-256 checksum, and full decode (`ffmpeg -v error -i <file> -f null -`).
- `src/services/scene-assembly-service.ts` — `SceneAssemblyService` enforcing approved `ScriptVersion`, locked `OFFICIAL_CONCEPT_A_PROFILE` (`concept-a-official-v1`), `StaleWorkerFencingError` (`workerId` + `leaseGeneration`), asset existence & SHA-256 verification, `inputHash` deduplication, non-overwriting `assemblyVersion`, and `BEGIN IMMEDIATE ... COMMIT` persistence.
- `tests/phase7c3.test.ts` — Unit, integration, failure-path, fencing, and 5-scene MP4 PoC tests.

## 2. Timeline Design

- `TimelineBuilder.build(storyboard, sceneInputs)` enforces continuous `sceneIndex`, positive `duration`, `startTime`/`endTime` continuity, `transitionDurationS < duration / 2`, and `totalDuration = sum(sceneDurations)` (no hardcoded 24s).

## 3. FFmpeg Composition Details

- Per-scene normalization: `scale=...:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=0x000000`, `fps=30`, `scale=in_range=full:out_range=tv`, `format=yuv420p`, `libx264`.
- Final composition: `concat` demuxer with `-c:v libx264 -vf scale=in_range=full:out_range=tv,format=yuv420p -pix_fmt yuv420p -color_range tv -r 30 -movflags +faststart -an`.

## 4. Database Changes

- Added `src/db/migrations/0004_video_versions.sql` and `videoVersions` in `src/db/schema.ts`.

## 5. Build & Full Test Results

- `npm.cmd run build` (`tsc --noEmit`): **0 errors**.
- `npm.cmd test` (`vitest run`): **12/12 test files passed, 62/62 tests passed** (`tests/phase7c3.test.ts`: 4/4 passed).

## 6. Actual PoC Video Path & Validation

- **Video PoC Path**: `assets/experiments/assembly-poc/job-7c3-1-v1.mp4` (5 scenes from `assets/experiments/visual-consistency-test/scene-01.jpg` – `scene-05.jpg`, Stickman Concept A).
- **ffprobe Validation**:
  - `codec_name`: `h264` (`High`)
  - `width × height`: `1080 × 1920` (`9:16`)
  - `pix_fmt`: `yuv420p` (`color_range: tv`)
  - `r_frame_rate` / `avg_frame_rate`: `30/1`
  - `duration`: `10.000000`s (`300` frames)
  - `size`: `439,646` bytes
  - `audioStatus`: `NOT_INTEGRATED` (1 video stream, 0 audio streams)
- **SHA-256 Checksum**: `A79FF87E7836A621AAD762AD098266CD4EE5FD1A35CF2E01BE36A299E322E7C0`

## 7. Known Limitations & Remaining Backlog

- Audio narration, Vietnamese subtitles, background music, audio mixing, automated QC, AI independent reviewer, human approval UI, and Facebook publishing are out of scope for Phase 7C.3 and belong to Phase 7C.4+.
- `running`, `head_nod`, `head_turn`, and `bowing` in `AnimationActionIdSchema` do not yet have approved PNG sprites in `assets/characters/official/` and throw `UnsupportedActionSpriteError` if invoked via `AnimationRenderer`.
