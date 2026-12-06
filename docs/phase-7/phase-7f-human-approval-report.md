# Phase 7F — Human Approval Workflow Report

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Phase:** 7F — Human Approval Workflow  
**Status:** Implemented & Verified (Stopped for User Review)

---

## 1. Architecture & Workflow

1. Every newly rendered `video_versions` row starts with a `human_review_records` entry in `PENDING_REVIEW` (`HumanReviewService.createPendingReview()`).
2. Reviewers open the dark Vạn Góc Nhìn Review Dashboard (`GET /review/:videoVersionId` via `ReviewDashboardServer`) to watch the MP4, inspect the Pre-Playback Hook Cover, read the Hook Title, Script, Subtitles, Technical Metadata, and Final QC Report.
3. Reviewer submits an explicit decision (`APPROVE`, `REJECT`, or `REQUEST_REGENERATION`) via `POST /api/reviews/:videoVersionId/decision` inside a `BEGIN IMMEDIATE ... COMMIT` transaction.
4. `HumanReviewService.isPublishEligible(videoVersionId)` returns `true` **only** when `reviewStatus === 'APPROVED'`, `exportStatus !== 'FAILED'`, and automated QC has no `VALIDATION_ERROR`.

## 2. Files Created / Modified

- `src/db/migrations/0005_human_review_records.sql` — Created `human_review_records` table with `UNIQUE(video_version_id)` and `UNIQUE(idempotency_key)`.
- `src/db/schema.ts` — Added `humanReviewRecords` Drizzle table.
- `src/domain/review-state-machine.ts` — `ReviewStatusSchema` (`PENDING_REVIEW`, `APPROVED`, `REJECTED`, `REGENERATION_REQUESTED`), `ReviewActionSchema`, `assertReviewTransition()`.
- `src/services/human-review-service.ts` — `HumanReviewService` enforcing `QcBlockingError`, `StaleVideoVersionError`, `ConcurrentReviewConflict`, idempotency, mandatory reason for `REJECT` / `REQUEST_REGENERATION`, and `job_event_logs` audit trail.
- `src/ui/review-dashboard.ts` — Responsive dark UI (`#0e0e11` + `#f5b942`) with `<video controls>`, cover preview, QC badges, Hook Title/script/subtitle preview, confirmation dialogs, and version history.
- `src/ui/review-server.ts` — `ReviewDashboardServer` (`node:http` with in-process `dispatch()` support).
- `tests/phase7f.test.ts` — 5 unit & integration tests covering state transitions, QC blocking, regeneration, stale version protection, idempotency, publish eligibility, and dashboard HTTP routes.

## 3. State Transition Table

| From | Action | To | Side Effects |
| :--- | :--- | :--- | :--- |
| `PENDING_REVIEW` | `APPROVE` | `APPROVED` | Requires QC != `VALIDATION_ERROR`; updates `reel_jobs.status = 'APPROVED'` |
| `PENDING_REVIEW` | `REJECT` | `REJECTED` | Requires `reason >= 3 chars`; updates `reel_jobs.status = 'REJECTED'` |
| `PENDING_REVIEW` | `REQUEST_REGENERATION` | `REGENERATION_REQUESTED` | Requires `reason >= 3 chars`; resets `reel_jobs` to `PENDING` at `targetRegenerationStage` |
| `APPROVED` / `REJECTED` / `REGENERATION_REQUESTED` | Any | **Blocked** | Terminal per `videoVersionId`; new render creates a new `videoVersionId` at `PENDING_REVIEW` |

## 4. Build & Full Test Results

- `npm.cmd run build` (`tsc --noEmit`): **0 errors**.
- `npm.cmd test` (`vitest run`): **22/22 test files passed, 92/92 tests passed** (`tests/phase7f.test.ts`: 5/5 passed).

## 5. Review UI Verification & Known Limitations

- **HTML Snapshot**: `assets/experiments/phase7e-poc/review-dashboard-snapshot.html` (generated and verified in tests).
- **UI Screenshot Limitation**: Automated headless Edge screenshot capture returned `False` in this environment; manual browser inspection of `review-dashboard-snapshot.html` (or starting `ReviewDashboardServer.start(3000)` outside the sandbox) is required.
- Facebook publishing and commercial TTS/music licensing remain out of scope (Phase 7G+).
