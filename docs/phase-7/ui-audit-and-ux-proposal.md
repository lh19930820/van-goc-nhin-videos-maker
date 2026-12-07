# UI Audit & UX Correction Proposal — AI-First Video Creation Workflow

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Mode:** Strict Logic Freeze (Zero Backend / Pipeline / Voice / DB / API Contract Changes)  
**Status:** Audit Complete — **Awaiting User Approval Before Modifying Any Source Code**

---

## 1. Existing UI Audit (`src/ui/topic-input-page.ts` & `src/ui/review-dashboard.ts`)

1. **Topic Input Screen (`GET /`, `src/ui/topic-input-page.ts`)**:
   - **Incorrect/Confusing Labels & Controls**:
     - `targetDurationSeconds` is a raw `<input type="number">` instead of clear target-duration presets (`15s`, `24s (Khuyến nghị)`, `30s`, `45s`) framed as an AI production constraint.
     - `tone` is a raw `<input type="text" placeholder="thoughtful-empathetic">` with an English identifier instead of clear Vietnamese tone options.
     - Action links/buttons mix English and Vietnamese (`Review`, `Retry`, `Tạo Job Sản Xuất Video`).
   - **Missing AI-First Framing**:
     - Does not clearly communicate that AI handles research/angle, script writing, Hook Title, scene breakdown, image prompts, narration, and timing automatically from the user's topic.
     - Lacks a live **Settings Review** summary before submission and lacks automatic progress polling (`GET /api/jobs`) after submission (currently forces `location.reload()`).
   - **Job History Status Exposure**:
     - Displays raw internal DB status + internal pipeline stage (`${j.status} · ${j.currentStage}`, e.g. `RUNNING · ALIGNMENT_QUALITY_VALIDATION`) as the primary user-facing metadata instead of clean user-facing statuses: `PENDING`, `PROCESSING`, `PENDING_APPROVAL`, `COMPLETED`, `FAILED`.
2. **Human Review Screen (`GET /review/:videoVersionId`, `src/ui/review-dashboard.ts`)**:
   - Verified visually via `media_1796527628701_cc63570a.png` (Cover poster displays before Play; Video + Cover + Script + QC + Approval actions work).
   - **Minor Navigation/Export Gaps**: Lacks a `"← Quay lại Tạo Video"` link to `/` and a direct `"Tải video MP4"` (`download`) link below `#reelPlayer`.

---

## 2. Field-to-Backend Mapping

| UI Field (`GET /`) | Backend Schema / Column | Actual Backend Purpose |
|---|---|---|
| **Topic / Main Idea** (`#topicPrompt`, required) | `CreateReelJobInputSchema.topic` → `reel_jobs.topic` & `config_snapshot_json.topicSnapshot.topic` | Primary immutable source of truth driving `ScriptService`, `HookTitleService`, `StoryboardService`, `ImageGenerationService`, `NarrationService`, `CoverGenerator`. |
| **Target Video Duration** (`#targetDurationSeconds`, `15–45s`, default `24`) | `topicSnapshot.targetDurationSeconds` → `TopicInputSchema.targetDurationSeconds` | Production duration constraint used by `ScriptQualityValidator` and AI scene/duration allocation. |
| **Content Tone** (`#tone`, default `thoughtful-empathetic`) | `topicSnapshot.tone` → `buildVgnScriptPrompt()` | Editorial tone guidance for AI script generation. |
| **Target Audience** (`#targetAudience`, optional) | `topicSnapshot.targetAudience` → `buildVgnScriptPrompt()` | Optional audience context for AI script framing. |
| **Preferred Perspective** (`#preferredAngle`, optional) | `topicSnapshot.preferredAngle` → `buildVgnScriptPrompt()` | Optional editorial angle hint for AI. |

---

## 3. Verified Voice Configuration (Already Approved — No UI Voice Picker)

- Inspected `src/domain/audio-schemas.ts`, `src/services/narration-service.ts`, `src/services/narration-subtitle-service.ts`, `src/adapters/tts-provider.ts`, and `src/db/schema.ts`:
  - **`LOCKED_VGN_VOICE`**: `provider: 'edge-tts'`, `voiceId: 'vi-VN-NamMinhNeural'`, `language: 'vi-VN'`, `rate: '0%'`, `licenseStatus: 'INTERNAL_TEST'`.
  - **Second approved Vietnamese voice in existing Edge TTS / test configs**: `vi-VN-HoaiMyNeural` (`edge-tts`, `vi-VN`).
- **UI Rule**: Per the approved voice policy, **no voice selection field will be added to the Topic Input UI**, and users will not be asked to pick a voice per video. The backend continues using the existing `fanpageConfigs.voiceId` / `LOCKED_VGN_VOICE` configuration unchanged.

---

## 4. Proposed Complete UI Structure & Logic Connection

### Screen 1: `GET /` — AI-First Video Creation Studio (2-Column Desktop / 1-Column Mobile)
- **Left Column — Create Video from Topic**:
  1. **Topic / Main Idea (Required)**: Prominent multiline `<textarea id="topicPrompt">` (no hardcoded default, `sessionStorage` draft preserved on refresh, inline validation rejecting empty/whitespace input).
  2. **Content Preferences**: Vietnamese Tone selector (`thoughtful-empathetic` / `calm-reflective` / `practical-empathetic` / `multi-perspective`), optional `targetAudience`, optional `preferredAngle`. *(No manual script/scene/hook inputs.)*
  3. **Target Duration**: Preset buttons (`15s`, `24s (Mặc định)`, `30s`, `45s`) synced to `#targetDurationSeconds`.
  4. **Settings Summary + Primary Action**: Compact summary strip + `"Create Video Production Job"` (`Tạo Job Sản Xuất Video`) button with loading/error/success states calling existing `POST /api/jobs`.
- **Right Column — Production Queue & Job History**:
  - Polls existing `GET /api/jobs` automatically when active jobs exist.
  - Maps internal DB statuses cleanly to user-facing badges:
    - `PENDING` → **PENDING** (Đang chờ)
    - `RUNNING` / `QC_RUNNING` → **PROCESSING** (Đang xử lý)
    - `PENDING_APPROVAL` → **PENDING_APPROVAL** (Chờ duyệt)
    - `APPROVED` → **COMPLETED** (Hoàn tất)
    - `FAILED` → **FAILED** (Thất bại) + **"Thử lại"** (`POST /api/jobs/:id/retry` retaining original topic)
  - Shows user-provided `topic`, `Job ID`, mapped status, creation date, and **"Xem trước / Duyệt"** (`/review/:latestVideoVersionId`) + **"Tải MP4"** (`/media/video/:latestVideoVersionId` `download`) when ready.

### Screen 2: `GET /review/:videoVersionId` — Minimal Polish Only
- Keep existing Human Review layout, Cover `poster`, QC report, and `APPROVE` / `REQUEST_REGENERATION` / `REJECT` unchanged.
- Add `"← Quay lại Tạo Video"` link to `/` and `"Tải video MP4"` (`download`) link below `#reelPlayer`.

---

## 5. Strict Constraints Confirmed

- **Zero** modifications to backend business logic, pipeline orchestration, AI providers, rendering engine, voice providers/logic, approved character assets, or database/API contracts.
- **STOPPED** — awaiting user approval before modifying `src/ui/topic-input-page.ts` or `src/ui/review-dashboard.ts`.
