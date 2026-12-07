# Critical Image Provider Migration Report — Imagen 3 to Gemini Image Generation

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Status:** Adapter Migrated & Verified — **Blocked on Real Image Generation Until Billing/Quota-Enabled Rotated Key Is Provided**

---

## 1. Root Cause of HTTP 404

- `OpenAiCompatibleImageAdapter` (`src/adapters/image-provider.ts`) sent `POST https://generativelanguage.googleapis.com/v1beta/openai/images/generations` with `model: "imagen-3.0-generate-002"`.
- `imagen-3.0-generate-002` has reached shutdown, and Google's Gemini image models (`gemini-3.1-flash-image`, `gemini-3.1-flash-image-preview`, `gemini-2.5-flash-image`) use the **Gemini Native `:generateContent` REST API** (`POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` with `responseModalities: ["TEXT", "IMAGE"]` and `imageConfig: { aspectRatio: "16:9" }`), not `/openai/images/generations`.

## 2. New Provider, Model & API Protocol

- **Adapter**: `GeminiNativeImageAdapter` (`src/adapters/image-provider.ts`), implementing `ImageGenerationProvider`.
- **Default Model**: `gemini-3.1-flash-image` (configurable via `IMAGE_MODEL`).
- **Protocol**: Gemini Native REST API (`POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` with `x-goog-api-key` header).
- **Character Reference Preservation**: Reads `referenceImagePath` (Stickman Concept A) as base64 `inlineData` alongside the scene prompt, decodes `candidates[0].content.parts[].inlineData.data` to disk, and probes actual dimensions via `ffprobe`.
- **Auto-Selection**: `createDefaultProductionProviders()` in `src/services/pipeline-worker.ts` selects `GeminiNativeImageAdapter` when `IMAGE_PROVIDER=gemini`, `IMAGE_MODEL` starts with `gemini-`, or `IMAGE_BASE_URL` targets `generativelanguage.googleapis.com`.
- **Preserved Unchanged**: LLM (`gemini-3.5-flash-lite`), approved voices (`LOCKED_VGN_VOICE`), Stickman Concept A assets, scene planning, subtitle sync, audio mixing, video rendering, and DB schemas.

## 3. Files Modified

- `src/adapters/image-provider.ts` — Added `GeminiNativeImageAdapter` with `ffprobe` dimension probing and error mapping (`429 → RATE_LIMITED_429`, `401/403 → AUTH_OR_CONFIG_ERROR`, `5xx → RETRYABLE_TRANSIENT`).
- `src/services/pipeline-worker.ts` — Wired `GeminiNativeImageAdapter` into `createDefaultProductionProviders()`.
- `.env.example` & `.env` — Updated `IMAGE_MODEL=gemini-3.1-flash-image` and `IMAGE_GEMINI_BASE_URL=https://generativelanguage.googleapis.com/v1beta`.
- `tests/gemini-image-adapter.test.ts` — Added contract & error-mapping tests for `GeminiNativeImageAdapter`.

## 4. Real API Test Evidence & Security Note

- **Real API Call Executed**: Invoked `GeminiNativeImageAdapter.generateSceneImage(...)` against `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image:generateContent` with `official-character-reference.jpg`.
- **Observed Result**: HTTP `404` is **resolved**; the live endpoint returned:  
  `[gemini-native-image][RATE_LIMITED_429] Gemini image quota/rate limit exceeded (429): "You exceeded your current quota, please check your plan and billing details..."`
- **Honesty & Security**: Because the current free-tier Google AI Studio key has zero image-generation quota, **no real Gemini image file was returned yet**, and **the previously exposed key in chat must be rotated** in Google AI Studio with billing/image quota enabled in `.env`.

## 5. Existing Failed Jobs Recovery Status

- `ProductionPipelineService.runJob()` persists `pipeline-checkpoint.json` after each stage (`SCRIPT_GENERATION`, `SCRIPT_QUALITY_VALIDATION`, `HOOK_TITLE_GENERATION`, `STORYBOARD_GENERATION`).
- Retrying failed jobs via `JobService.retryJob(jobId)` (`FAILED → PENDING`) preserves the original `topicSnapshot` and skips already-completed stages in `cp.completedStages`, resuming directly at `VISUAL_ASSET_GENERATION` without duplicating jobs.
