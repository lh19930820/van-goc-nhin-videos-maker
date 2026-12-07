# Phase Report — Topic Input & Dynamic Content Generation

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Status:** Implemented & Verified — Awaiting User Review

---

## 1. Files Created & Modified

- **Created**:
  - `src/ui/topic-input-page.ts` — Topic Input & Job History HTML (`GET /`), featuring a required multiline `<textarea id="topicPrompt">` with example placeholder, no hardcoded default topic, empty-topic rejection, `sessionStorage` draft preservation on refresh, unlimited job submission, and Retry action for failed jobs.
  - `tests/topic-input-dynamic.test.ts` — Acceptance tests covering Topic A vs. Topic B independence, empty topic rejection, refresh draft preservation, retry retaining original topic, and `TopicMismatchError` protection.
- **Modified**:
  - `src/domain/schemas.ts` — Enforced `.trim().min(3)` on `CreateReelJobInputSchema.topic` and added optional `targetDurationSeconds`, `tone`, `targetAudience`, `preferredAngle`, `coreMessage`.
  - `src/services/job-service.ts` — Embedded immutable `topicSnapshot` in `reelJobs.configSnapshotJson` at creation time; added `getTopicSnapshot(jobId)` and `retryJob(jobId)` (transitions `FAILED → PENDING` while preserving `job.topic` and `configSnapshotJson`).
  - `src/services/production-pipeline-service.ts` — Added `topicSnapshot` to `PipelineCheckpoint`; enforced `TopicMismatchError` if `topicInput.topic` differs from the job's stored `reelJobs.topic` or checkpoint `topicSnapshot`.
  - `src/ui/review-server.ts` — Added `GET /`, `GET /api/jobs`, `POST /api/jobs`, and `POST /api/jobs/:jobId/retry` while preserving `/review/:id` and `/api/reviews/:id` unchanged.

## 2. Database Changes

- **No new database migrations required.** The existing `reel_jobs.topic`, `reel_jobs.reference_material`, and `reel_jobs.config_snapshot_json` columns store the immutable `topicSnapshot` per job.

## 3. Topic Data Flow

`Topic Prompt UI (GET / → POST /api/jobs)`  
→ `JobService.createReelJob()` (persists `reel_jobs.topic` + immutable `configSnapshotJson.topicSnapshot`)  
→ `ProductionPipelineService.runJob()` (verifies `TopicMismatchError` guard + saves `cp.topicSnapshot` in `pipeline-checkpoint.json`)  
→ `SCRIPT_GENERATION` (`ScriptService` + `buildVgnScriptPrompt`)  
→ `HOOK_TITLE_GENERATION` (`HookTitleService.generateCoverAndVideoHooksWithLlm`)  
→ `STORYBOARD_GENERATION` → `VISUAL_ASSET_GENERATION` → `CHARACTER_ANIMATION`  
→ `NARRATION_GENERATION` → `SPEECH_ALIGNMENT` → `ALIGNMENT_QUALITY_VALIDATION` → `SUBTITLE_GENERATION`  
→ `SCENE_ASSEMBLY` → `AUDIO_MIXING` → `FINAL_RENDER` → `FINAL_QC` → `COVER_GENERATION` → `PENDING_REVIEW`

## 4. Hardcoded Content Audit

- `src/services/hook-title-service.ts`: Already cleaned of hardcoded `"Im lặng..."` clichés; derives all hooks from the job's `LlmProvider` / approved `ScriptContent`.
- `src/ui/topic-input-page.ts`: No hardcoded default topic; empty/whitespace input is rejected on both client and server (`400 Bad Request`).
- `src/adapters/*`: Mock providers (`MockTestLlmProvider`, `MockTestImageProvider`, `MockTestTtsProvider`, `MockTestSpeechAlignmentProvider`) remain strictly isolated to tests/`MOCK` mode and are blocked in `PRODUCTION` mode.

## 5. Tests & Provider Verification

- `npm.cmd run build` (`tsc --noEmit`): **0 errors**.
- `npx.cmd vitest run tests/topic-input-dynamic.test.ts tests/phase7f.test.ts tests/cover-poster-preview.test.ts`: **3/3 test files passed, 8/8 tests passed**.
- **Real vs. Mock Provider Note**: Acceptance tests used `MockTest*` providers for deterministic offline verification; live `PRODUCTION` execution requires `LLM_API_KEY` and `IMAGE_API_KEY` environment variables (otherwise `OpenAiCompatibleLlmAdapter` / `OpenAiCompatibleImageAdapter` fail loudly with `AUTH_OR_CONFIG_ERROR`).

## 6. Remaining Issues

- Live AI generation in `PRODUCTION` mode has not been executed in this offline workspace because `LLM_API_KEY` and `IMAGE_API_KEY` are not set.
- `POST /api/jobs` enqueues the job in SQLite (`PENDING`); attaching an async background worker loop to automatically pick up `PENDING` jobs from the UI is left for worker orchestration wiring when live API keys are configured.
