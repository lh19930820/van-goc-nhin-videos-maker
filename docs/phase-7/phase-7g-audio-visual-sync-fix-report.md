# Phase 7G Critical Synchronization Fix Report

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Scope:** Audio / Visual / Subtitle Synchronization (`1.2s` Opening Hook Title)  
**Status:** Fixed, Verified via FFmpeg & Contact Sheet — Awaiting User Manual Video Check

---

## 1. Root Cause Investigation

1. **`NarrationSubtitleService` (`src/services/narration-subtitle-service.ts`)**: Did not apply `narrationDelayS = hookTitle.displayDuration` (`adelay`) or presentation offset (`+1.2s`) when `hookTitle` was provided, causing narration to play at `0.0s` during the opening Hook Title in Phase 7D.3 renders.
2. **Video Scene Alignment (`src/services/final-render-service.ts` & `narration-subtitle-service.ts`)**: Previously extended the video at the **end** (`tpad=stop_mode=clone:stop_duration=1.2`) rather than holding the **opening** scene (`tpad=start_duration=1.2:start_mode=clone`), which shifted scene transitions `1.2s` ahead of the delayed narration.

## 2. Exact Timing Changes & FFmpeg Filter Graph

- **Audio**: Narration is delayed by `1.2s` (`adelay=1200|1200`) at **1.0× original playback speed** (no speed change, no truncation). Background music (when present) starts at `0.0s` with `fadeIn: 1.0s` at `-24 dB` independent of narration.
- **Video**: `tpad=start_duration=1.2:start_mode=clone` holds the opening frame during `0–1.2s` Hook Title so Scene 1–5 play in exact 1:1 alignment with narration starting at `1.2s`.
- **Subtitles**: Raw speech alignment timestamps remain unchanged; `presentationOffsetS = 1.2s` is applied to ASS/SRT events and persisted in `qc_reports.checksJson`.

```text
Video: -vf tpad=start_duration=1.2:start_mode=clone,ass='<escaped.ass>',scale=in_range=full:out_range=tv,format=yuv420p
Audio (Narration-Only): -af aformat=...,adelay=1200|1200,apad=whole_dur=17.208,atrim=0:17.208,alimiter=limit=0.89
Audio (With Music): [0:a]...adelay=1200|1200... [nar]; [1:a]...volume=-24dB,afade=in:0:1,afade=out:... [mus]; [nar][mus]amix=...
```

## 3. Measurements & Diagnostic Outputs

- **Diagnostic MP4 (Narration-Only)**: `assets/experiments/phase7g-sync-fix/job-sync-fix-v2.mp4`
  - `ffprobe`: Video `h264`, `1080×1920`, `yuv420p`, `30/1` fps, `start_time: 0.000000`, `duration: 17.200000s`; Audio `aac`, `start_time: 0.000000`, `duration: 17.208005s`.
  - **SHA-256**: `755BDAFF22E79C1EB3B53F661ECDE19470869740920A7D7162B47E2FBBAB2624`
- **Diagnostic MP4 (With Music)**: `assets/experiments/phase7g-sync-fix/job-sync-fix-v3.mp4`
- **Audio Window Measurements (`job-sync-fix-v2.mp4`)**:
  - `0.00–1.15s`: `mean_volume < -60 dB` (silent during Hook Title)
  - `1.30–5.00s`: `mean_volume > -35 dB` (narration active)
- **6-Timestamp Contact Sheet**: `assets/experiments/phase7g-sync-fix/sync-6-timestamp-contact-sheet.png`
  - `0.5s` & `1.0s`: Hook Title visible, narration silent, no subtitles.
  - `1.3s` & `2.0s`: Hook Title hidden, narration active, first subtitle visible.
  - `8.0s` (mid-video) & `16.0s` (final): Scene visuals and subtitles remain synchronized with zero drift or truncation.

## 4. Build & Full Test Results

- `npm.cmd run build` (`tsc --noEmit`): **0 errors**.
- `npm.cmd test` (`vitest run`): **24/24 test files passed, 96/96 tests passed**.

## 5. Manual Review Gate

Please watch and listen to `assets/experiments/phase7g-sync-fix/job-sync-fix-v2.mp4` and `job-sync-fix-v3.mp4` to manually confirm A/V/subtitle synchronization before marking Phase 7G complete.
