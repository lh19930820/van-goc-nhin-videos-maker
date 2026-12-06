# Phase 7D.3 — Curiosity Hook Title System Report

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Phase:** 7D.3 — Curiosity Hook Title System  
**Status:** Implemented, Visually Inspected & Verified (Stopped for User Review)

---

## 1. Files Created / Modified

- `src/domain/hook-title-schemas.ts` — `HookTitleStyleSchema` (`CURIOSITY`, `SHOCK`, `CONTRAST`, `EMOTIONAL`, `CONTROVERSIAL`), `HookTitleAnimationPresetSchema` (`fade_in_subtle`, `pop_scale_subtle`, `slide_up_subtle`, `static`), `HookTitlePositionSchema` (`x` `[120, 960]`, `y` `[360, 600]` strictly above `mainPanel.y = 656`), `HookTitleSchema` (`displayDuration` `[1.0, 3.0]`, `lineCount` `1 | 2`), `HookTitleGenerationResultSchema`.
- `src/services/hook-title-service.ts` — `HookTitleService.generateCandidates()` generating 5 truthful, script-grounded Vietnamese hook title candidates across all 5 styles and selecting one `recommended` candidate.
- `src/engine/subtitle-generator.ts` — Added independent `HookTitle` ASS layer (`Style: HookTitle`, `Layer: 2`, `68px` bold white `Segoe UI` with `4px` outline & drop shadow, subtle entrance only, no continuous scroll) kept completely separate from `Default` narration subtitles (`Layer: 0`) and `Emphasis` overlays (`Layer: 1`).
- `src/adapters/speech-alignment-provider.ts` — Added `--offline` + `HF_HUB_OFFLINE=1` so local cached `faster-whisper` runs cleanly without network access.
- `tests/phase7d3.test.ts` — Unit tests for schema bounds, layer separation, safe layout non-overlap, and 3-style MP4 PoC + contact sheet generation.

## 2. Layer Separation & Layout Safety

- **Hook Title (`Layer: 2`)**: `y = 480` (within `360–600px` top zone), `0.0s -> displayDuration` (`2.6s`).
- **Main Visual / Stickman Concept A (`mainPanel`)**: `y = 656–1263px`.
- **Narration Subtitles (`Layer: 0`)**: `MarginV = 540` (`y ≈ 1286–1380px`).
- **Emphasis Text (`Layer: 1`)**: Independent `Emphasis` style.

## 3. Diagnostic Outputs & Visual Inspection

- **3-Style Contact Sheet**: `assets/experiments/phase7d3-poc/hook-styles-contact-sheet.png` (inspected visually: `CURIOSITY`, `CONTRAST`, `EMOTIONAL` titles render clearly in 2 lines in the top zone without obscuring Stickman Concept A or overlapping narration subtitles).
- **Diagnostic MP4 (`CURIOSITY` sample)**: `assets/experiments/phase7d3-poc/job-7d3-v2.mp4`
  - `ffprobe`: Video `h264`, `1080×1920`, `yuv420p`, `30/1` fps, `16.000000s`; Audio `aac`, `44100 Hz`, `2ch`, `16.000000s`.
  - **SHA-256**: `DA267E16B59231D85C9CB23377E73785ECD3C096519004815B787E8F3A3D63C3`

## 4. Build & Full Test Results

- `npm.cmd run build` (`tsc --noEmit`): **0 errors**.
- `npm.cmd test` (`vitest run`): **18/18 test files passed, 81/81 tests passed**.

## 5. Remaining Limitations

- `HookTitleService` currently uses deterministic script-grounded templates (zero paid API calls); optional LLM-backed candidate generation can be wired in later behind a port if desired.
- Background music, automated QC scoring, human approval workflow, and Facebook publishing remain out of scope (Phase 7E+).
