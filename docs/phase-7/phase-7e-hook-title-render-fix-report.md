# Phase 7E Critical Fix Report — Hook Title in Final Render

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Status:** Fixed, Visually Inspected & Verified (Stopped for User Review)

---

## 1. Root Cause

- In `src/services/final-render-service.ts`, `FinalRenderInput.hookTitle` was previously **optional** (`hookTitle?: HookTitle`), and `FinalVideoQualityValidator` only checked `expectHookTitle` when `hookTitle` was passed. Any caller omitting `hookTitle` silently rendered a final MP4 without the Hook Title.
- Additionally, `FinalRenderService` did not validate consistency against `CoverMetadata` when a pre-playback cover existed.
- Note: When `hookTitle` *was* passed (e.g., `job-7e-final-v2.mp4`), inspecting `job-7e-final-v2.ass` and frames at `0.5s`, `1.5s`, `2.8s`, and `4.0s` confirmed the ASS `HookTitle` layer (`Layer: 2`, `0:00:00.00 -> 0:00:02.60`) rendered properly.

## 2. Modified Files & Fix Details

- `src/services/final-render-service.ts`:
  - Made `hookTitle: HookTitle` **required** (`HookTitleSchema.parse(input.hookTitle)`), preventing silent fallback to an empty Hook Title.
  - Added optional `coverMetadata?: CoverMetadata` consistency check (`CoverHookMismatchError` if `hookTitleText` or `sourceScriptVersionId` differs from the final render's `hookTitle` / `scriptVersionId`).
  - Always passes `expectHookTitle: true` to `FinalVideoQualityValidator.validate()`.
- `tests/phase7e.test.ts` — Updated stale-worker fencing test call to include `hookTitle`.
- `tests/phase7e-hook-title-fix.test.ts` — Added regression tests verifying required `HookTitle`, `CoverHookMismatchError`, coexistence of all 3 text layers (`HookTitle`, `Default` subtitles, `Emphasis` overlay), pixel-level presence at `0.5s`/`1.5s` and disappearance at `2.8s`/`4.0s`, and 4-timestamp contact sheet generation.

## 3. FFmpeg Filter Graph

```text
-vf [tpad=stop_mode=clone:stop_duration=... ,] ass='<escaped.ass>', scale=in_range=full:out_range=tv, format=yuv420p
```
`ass` burns all 3 independent ASS layers (`Layer: 0` `Default`, `Layer: 1` `Emphasis`, `Layer: 2` `HookTitle`) before AAC audio muxing.

## 4. Inspected Frames & Diagnostic Outputs

- **Diagnostic MP4**: `assets/experiments/phase7e-hook-fix/job-7e-hook-fix-v2.mp4`
- **4-Timestamp Contact Sheet**: `assets/experiments/phase7e-hook-fix/hook-timing-contact-sheet.png`
  - `0.5s`: Hook Title visible (`y=480`), Stickman Concept A (`scene-01.jpg`), Narration Subtitle visible (`MarginV=540`).
  - `1.5s`: Hook Title visible, Stickman Concept A (`scene-01.jpg`), Narration Subtitle visible.
  - `2.8s`: Hook Title cleanly disappeared (`0` bright pixels in top zone), Narration Subtitle visible.
  - `4.0s`: Scene transitioned to `scene-02.jpg`, Hook Title absent, Narration Subtitle visible.

## 5. Build & Full Test Results

- `npm.cmd run build` (`tsc --noEmit`): **0 errors**.
- `npm.cmd test` (`vitest run`): **21/21 test files passed, 87/87 tests passed**.
