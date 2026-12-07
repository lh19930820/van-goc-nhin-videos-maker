# Investigation Report — Production Jobs Stuck at `PENDING · TOPIC_INPUT`

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Investigated Jobs:**
- `84c13613-0396-4354-b676-71345d2376a1` — Topic: `"tesst"` (`PENDING · TOPIC_INPUT`, `latestVideoVersionId: null`)
- `13c41a68-901b-4444-9f98-87eee8b56795` — Topic: `"kỹ năng lắng nghe"` (`PENDING · TOPIC_INPUT`, `latestVideoVersionId: null`)

---

## 1. Root Cause

1. **Missing Queue Dispatch & Background Worker**:
   - `POST /api/jobs` in `src/ui/review-server.ts` previously only called `JobService.createReelJob(...)` and returned `201 Created` without dispatching `ProductionPipelineService.runJob(...)`.
   - No background worker (`PipelineWorker`) was instantiated or running in `ReviewDashboardServer` or `start-review-preview.mts` to claim `PENDING` jobs from `reel_jobs`.
2. **Missing Real AI Provider Credentials in Environment**:
   - Checked runtime environment: `LLM_API_KEY_SET=False`, `IMAGE_API_KEY_SET=False` (`edge-tts` CLI also not on PATH; `ffmpeg.exe` and `ffprobe.exe` are installed).
   - Once a worker runs in `PRODUCTION` mode, `OpenAiCompatibleLlmAdapter` fails honestly with `ProviderError('AUTH_OR_CONFIG_ERROR', ..., 'Missing LLM_API_KEY environment variable...')` rather than silently substituting mock/hardcoded content.

---

## 2. Exact Files Responsible & Changes Made

- **Created `src/services/pipeline-worker.ts`**:
  - Implements `PipelineWorker` (`start()`, `stop()`, `trigger()`, `drainPendingJobs()`) using `JobService.claimNextJob()`, `JobService.getTopicSnapshot()`, and `ProductionPipelineService.runJob()`.
  - Default `createDefaultProductionProviders()` wires `OpenAiCompatibleLlmAdapter`, `OpenAiCompatibleImageAdapter`, `EdgeTtsAdapter` (preserving `LOCKED_VGN_VOICE` and both approved voices), and `FasterWhisperAlignmentAdapter`.
  - Transitions failed jobs cleanly to `FAILED` with `error_message` and `job_event_logs` entry instead of swallowing errors or leaving jobs stuck at `PENDING`.
- **Modified `src/ui/review-server.ts`**:
  - Attached optional `PipelineWorker`; `POST /api/jobs` and `POST /api/jobs/:jobId/retry` now call `this.pipelineWorker?.trigger()`.
  - Exposed `errorMessage` in `GET /api/jobs`.
- **Modified `src/ui/topic-input-page.ts`**:
  - Displays `errorMessage` on failed jobs and polls `GET /api/jobs` every `2.5s` while any job is `PENDING`, `RUNNING`, or `QC_RUNNING`.
- **Created `tests/pipeline-worker-dispatch.test.ts`**:
  - Verifies `PRODUCTION` failure with missing `LLM_API_KEY` transitions cleanly to `FAILED` without faking completion or losing `topic`.
  - Verifies resuming existing `PENDING` jobs and auto-dispatching `POST /api/jobs` to `PENDING_APPROVAL` with rendered MP4 + Cover (using `MockTest*` providers in `MOCK` mode).

---

## 3. Direct Answers to Required Investigation Questions

1. **Are workers running?**  
   Previously **No** (no worker existed). Now `PipelineWorker` is implemented and started by `start-review-preview.mts`.
2. **Were real AI providers invoked?**  
   In `PRODUCTION` mode, `OpenAiCompatibleLlmAdapter` is invoked at `SCRIPT_GENERATION`, but **live API calls cannot succeed** until `LLM_API_KEY` and `IMAGE_API_KEY` are set in the environment (currently unset).
3. **Can either existing job (`84c13613-...`, `13c41a68-...`) resume?**  
   **Yes.** Both jobs have valid persisted `topic` and `config_snapshot_json.topicSnapshot` in SQLite (`vgn-browser-preview-YBjaLv/db.sqlite`), so `PipelineWorker` can safely claim and resume them without duplicating jobs or losing topic data (note: because `start-review-preview.mts` creates a fresh temp DB on each restart, those two rows live in `vgn-browser-preview-YBjaLv/db.sqlite`; in `PRODUCTION` without `LLM_API_KEY` they will transition to `FAILED` with the missing-key error and can be retried via `Retry` once keys are set).
4. **Was a real video rendered in `PRODUCTION` mode?**  
   **No.** No real `PRODUCTION` video was rendered because `LLM_API_KEY` and `IMAGE_API_KEY` are not configured. Only `MOCK`-mode integration tests rendered real FFmpeg MP4 + Cover files.

---

## 4. Test Results

- `npm.cmd run build` (`tsc --noEmit`): **0 errors**.
- `npx.cmd vitest run tests/pipeline-worker-dispatch.test.ts tests/topic-input-dynamic.test.ts tests/phase7f.test.ts tests/cover-poster-preview.test.ts`: **4/4 test files passed, 10/10 tests passed**.
