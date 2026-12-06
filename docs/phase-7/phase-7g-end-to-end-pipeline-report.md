# Phase 7G — End-to-End Production Pipeline Report

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Phase:** 7G — End-to-End Production Pipeline  
**Status:** Implemented, Visually Inspected & Verified (Stopped for User Review)

---

## 1. Architecture & Pipeline State Machine

```text
TOPIC_INPUT → SCRIPT_GENERATION → SCRIPT_QUALITY_VALIDATION → HOOK_TITLE_GENERATION
→ STORYBOARD_GENERATION → VISUAL_ASSET_GENERATION → CHARACTER_ANIMATION
→ NARRATION_GENERATION → SPEECH_ALIGNMENT → ALIGNMENT_QUALITY_VALIDATION
→ SUBTITLE_GENERATION → SCENE_ASSEMBLY → AUDIO_MIXING → FINAL_RENDER
→ FINAL_QC → COVER_GENERATION → PENDING_REVIEW (Phase 7F Human Approval)
```

- Orchestrated by `ProductionPipelineService` (`src/services/production-pipeline-service.ts`).
- Every stage enforces worker lease fencing (`StaleWorkerFencingError`), cancellation (`JobCancelledError`), durable checkpointing (`pipeline-checkpoint.json` + `reel_jobs.current_stage`), stage duration logging (`job_event_logs`), and quality gates before advancing.
- Connects directly to `HumanReviewService.createPendingReview()` at `PENDING_REVIEW` (`reel_jobs.status = 'PENDING_APPROVAL'`), never auto-approving or auto-publishing.

## 2. Files Created

- `src/domain/pipeline-stages.ts` — `PipelineStageSchema` (17 stages), `ExecutionModeSchema` (`MOCK`, `INTERNAL_TEST`, `PRODUCTION`), `assertProductionReadiness()`.
- `src/services/production-pipeline-service.ts` — `ProductionPipelineService` integrating Phase 7A–7F services with resume-from-checkpoint and fencing.
- `tests/phase7g.test.ts` — E2E integration tests (production readiness gate, full 17-stage E2E render + cover + human approval gate, worker restart/resume, stale worker fencing, non-duplication of `video_versions`).

## 3. Provider Readiness Matrix

| Role | Current Adapter | Tier | Commercial Licensed | Production Ready? |
| :--- | :--- | :--- | :--- | :--- |
| LLM | `OpenAiCompatibleLlmAdapter` / `MockTestLlmProvider` | `INTERNAL_TEST` / `MOCK` | Depends on API key/plan | Requires live API key |
| Image Gen | `MockTestImageProvider` + `visual-consistency-test` assets | `MOCK` / `INTERNAL_TEST` | No (test assets) | Requires live Imagen/Gemini adapter |
| TTS | `EdgeTtsAdapter` (`vi-VN-NamMinhNeural`, `0%`) | `INTERNAL_TEST` | No (Edge TTS internal test) | Requires commercial Vietnamese TTS |
| Speech Alignment | `FasterWhisperAlignmentAdapter` (`faster-whisper-small`) | `INTERNAL_TEST` (Local MIT) | Yes (MIT local) | Ready locally |
| Background Music | `MusicLibraryService` (`INTERNAL_TEST` synth / `NARRATION_ONLY`) | `INTERNAL_TEST` | No (test synth) | Requires `LICENSED_COMMERCIAL` tracks |

`assertProductionReadiness('PRODUCTION', ...)` blocks execution with `ProductionReadinessError` whenever non-production or unlicensed providers/tracks are supplied.

## 4. End-to-End Diagnostic MP4 & Visual Evidence

- **Final E2E MP4**: `assets/experiments/phase7g-e2e-poc/final/` (`1080×1920`, `30fps`, `h264`, `yuv420p`, `aac 44100Hz 2ch`, `QUALITY_PASS`)
- **Pre-Playback Hook Cover**: `assets/experiments/phase7g-e2e-poc/cover/cover.png` & `cover-preview.jpg`
- **Inspected Visual Frames**:
  - `assets/experiments/phase7g-e2e-poc/cover/cover.png`: Hook Title + Stickman Concept A + `"Vạn Góc Nhìn"`.
  - `assets/experiments/phase7g-e2e-poc/e2e-0.5s-hook.png`: Opening Hook Title only (`0–1.2s`), zero subtitles.
  - `assets/experiments/phase7g-e2e-poc/e2e-1.8s-sub1.png`: Hook Title hidden, first Vietnamese narration subtitle visible.
  - `assets/experiments/phase7g-e2e-poc/e2e-7.0s-mid.png`: Mid-video scene (`scene-03.jpg`) + synchronized subtitle.
  - `assets/experiments/phase7g-e2e-poc/e2e-14.5s-final.png`: Final scene (`scene-05.jpg`) + closing subtitle.

## 5. Build & Full Test Results

- `npm.cmd run build` (`tsc --noEmit`): **0 errors**.
- `npm.cmd test` (`vitest run`): **23/23 test files passed, 95/95 tests passed**.

## 6. Known Limitations & Next Steps

- Facebook Publishing (Phase 8) is intentionally not implemented.
- Commercial TTS and licensed commercial background music tracks are required before running `mode: 'PRODUCTION'`.
- Human listening review of `assets/experiments/phase7g-e2e-poc/final/` MP4 is recommended before approving Phase 8.
