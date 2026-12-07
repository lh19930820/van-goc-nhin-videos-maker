# Critical Architecture Correction Report — Fully Dynamic AI Reels Factory

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Scope:** Data-Driven Multi-Topic Production Architecture & Demo Data Elimination  
**Status:** Implemented & Verified — Awaiting User Review

---

## 1. Audit Findings — Static / Demo Data Leaks & Coupling Fixed

1. **Hardcoded Topic Clichés in `src/services/hook-title-service.ts`**:
   - Previously contained hardcoded static strings (`"Im lặng là giữ bình yên hay đang trốn tránh?"`, `"Nghĩ là tốt cho nhau, nhưng lại gây xa cách"`, `"Đừng để sự vô tình làm đau người thương"`).
   - **Fix**: Removed all hardcoded topic/relationship strings. Added `generateCoverAndVideoHooks()` and `generateCoverAndVideoHooksWithLlm()` so both Cover Hook Title (5–8 words target) and In-Video Hook Title (`0–1.2s`) are generated dynamically from the current job's `LlmProvider` / approved `ScriptContent` (`topic`, `coreMessage`, `segments`).
2. **Cover vs. In-Video Hook Coupling in `src/services/final-render-service.ts` & `src/services/production-pipeline-service.ts`**:
   - Previously `FinalRenderService` threw `CoverHookMismatchError` if `coverMetadata.hookTitleText !== hookTitle.text`, forcing the pre-playback cover and in-video opening hook to be identical.
   - **Fix**: `FinalRenderService` now enforces `coverMetadata.sourceScriptVersionId === input.scriptVersionId` (and optional `coverHookTitle.text` match), allowing `coverHookTitle` and in-video `hookTitle` to be independent while remaining bound to the same `scriptVersionId` and `videoVersionId`.
3. **Missing Production Image Provider in `src/adapters/image-provider.ts` & Production Guard in `src/domain/pipeline-stages.ts`**:
   - Previously only `MockTestImageProvider` existed. Added `OpenAiCompatibleImageAdapter` (`IMAGE_API_KEY`, `IMAGE_BASE_URL`, `IMAGE_MODEL`), which throws `ProviderError('AUTH_OR_CONFIG_ERROR', ...)` if `IMAGE_API_KEY` is missing rather than falling back to demo assets.
   - Hardened `assertProductionReadiness()` and `ProductionPipelineService.runJob()` so any `mock-*` / `mock_*` provider instance is rejected in `PRODUCTION` mode.
4. **Dynamic `TopicInputSchema` (`src/domain/script-schemas.ts` & `src/prompts/vgn-script-prompt.ts`)**:
   - Added optional `targetAudience` alongside `topic`, `targetDurationSeconds`, `tone`, and `preferredAngle`, forwarded directly to `buildVgnScriptPrompt()`.

---

## 2. Separation of Concerns: Production vs. Test Fixtures vs. Mock Providers

| Category | Components | Behavior & Rules |
|---|---|---|
| **Dynamic Production Behavior** | `ProductionPipelineService`, `ScriptService`, `HookTitleService`, `StoryboardService`, `ImageGenerationService`, `RigAnimationService`, `NarrationService`, `NarrationSubtitleService`, `SceneAssemblyService`, `FinalRenderService`, `CoverGenerator`, `ReviewDashboardServer` | Every job runs `TopicInput → ScriptVersion → Cover/In-Video HookTitles → Storyboard → VisualAssets → Animation → Narration → SpeechAlignment → Subtitles → SceneAssembly → AudioMixing → FinalRender → CoverGeneration → HumanReview` using its own SQLite records, checksums, and output directory. |
| **Production Provider Adapters** | `OpenAiCompatibleLlmAdapter`, `OpenAiCompatibleImageAdapter`, `EdgeTtsProvider`, `FasterWhisperAlignmentProvider` | Driven by environment variables (`LLM_API_KEY`, `IMAGE_API_KEY`, etc.) and fail loudly with `ProviderError` when credentials or binaries are missing. |
| **Mock Providers (Test/MOCK Mode Only)** | `MockTestLlmProvider`, `MockTestImageProvider`, `MockTestTtsProvider`, `MockTestSpeechAlignmentProvider` | Explicitly blocked in `PRODUCTION` mode by `assertProductionReadiness()` and runtime provider-name checks in `ProductionPipelineService.runJob()`. |
| **Test Fixtures** | `assets/experiments/visual-consistency-test/scene-01..05.jpg`, `assets/experiments/voice-test/*.mp3`, `assets/characters/official/reference/official-character-reference.jpg`, `tests/*.test.ts` | Used only inside `tests/` (and Stickman Concept A character reference sheet). Never substituted into production jobs when a provider fails. |

---

## 3. Verification Results

- **5-Topic Dynamic Acceptance Test** (`tests/dynamic-multi-topic.test.ts`): **2/2 tests passed** across 5 unrelated topics (*Áp lực điểm số của học sinh*, *Thói quen trì hoãn công việc*, *So sánh bản thân trên mạng xã hội*, *Sự cô đơn giữa thành phố đông đúc*, *Học cách nói lời từ chối khéo léo*):
  - Verified 5 distinct scripts, 5 distinct `coverHookTitle`s, 5 distinct `inVideoHookTitle`s (`coverHookTitle.text !== inVideoHookTitle.text`), 5 distinct `coverPngSha256` checksums, exact `videoVersionId` / `scriptVersionId` linkage, and `<video poster="/media/cover/...">` in `ReviewDashboardServer`.
  - Verified `PRODUCTION` mode rejects `mock-*` providers and missing `LLM_API_KEY` / `IMAGE_API_KEY` without falling back to demo content.
- **TypeScript Build** (`npm.cmd run build`): **0 errors**.
- **Full Regression Suite** (`npm.cmd test`): **26/26 test files passed, 99/99 tests passed**.

---

## 4. Remaining Production Blockers (Before Live Unattended Production)

1. **API Credentials**: Set `LLM_API_KEY` (and optional `LLM_BASE_URL`, `LLM_MODEL`) plus `IMAGE_API_KEY` (and optional `IMAGE_BASE_URL`, `IMAGE_MODEL`) in the runtime environment.
2. **Commercial Licensing**: Supply `LICENSED_COMMERCIAL` background music tracks in `availableMusicTracks` and commercially licensed TTS/LLM/Image provider descriptors when invoking `mode: 'PRODUCTION'`.
3. **Facebook Publishing (Phase 8)**: Meta Graph API publishing remains intentionally unimplemented until Phase 8 is approved.
