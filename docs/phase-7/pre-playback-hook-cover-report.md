# Pre-Playback Hook Cover Report

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Scope:** Dedicated 1080×1920 Pre-Playback Hook Cover Image  
**Status:** Implemented, Visually Inspected & Verified (Stopped for User Review)

---

## 1. Files Created

- `src/engine/cover-generator.ts` — `CoverGenerator` rendering a dedicated static `1080×1920` `cover.png` and optimized `cover-preview.jpg` from the exact approved `HookTitle` (`HookTitleSchema`) and representative Stickman Concept A scene image (`scene-01.jpg`), plus `cover-metadata.json` linking `videoVersionId`, `sourceScriptVersionId`, and SHA-256 checksums.
- `tests/hook-cover.test.ts` — Regression tests verifying `1080×1920` dimensions, Hook Title consistency, SHA-256 metadata, and missing-image error handling.

## 2. Visual Verification

- Visually inspected `assets/experiments/phase7e-poc/cover/cover.png`:
  - Hook Title (`"Điều ít ai nhận ra về\nIm lặng trong mối quan hệ?"`) renders in bold, high-contrast `72px` white `Segoe UI` in the top safe zone (`y=480`), 2 lines, zero clipping.
  - Stickman Concept A (`scene-01.jpg`) sits cleanly in the `1080×608` center panel, completely unobstructed.
  - `"Vạn Góc Nhìn"` warm amber-gold brand label sits cleanly above the bottom `527px` Facebook Reels UI safe zone.

## 3. Exported Assets & Metadata

- **Cover PNG**: `assets/experiments/phase7e-poc/cover/cover.png` (`1080×1920`, `529,328` bytes, SHA-256: `3bb10660e0aeb7660462ae50df7b873cd20cb9e9bb638843da3dd78824e96ce8`)
- **Cover Preview JPG**: `assets/experiments/phase7e-poc/cover/cover-preview.jpg` (`1080×1920`, `81,708` bytes, SHA-256: `10ec7b94902fca100f7add0f2a3f4cdccf49f0e91d3f4834c73303ab59047abb`)
- **Metadata JSON**: `assets/experiments/phase7e-poc/cover/cover-metadata.json` (linked to `videoVersionId: vv-job-7e-final-v2`, `sourceScriptVersionId: sv-7e`)

## 4. Facebook Publishing Compatibility Requirements

- Embedding a thumbnail into an MP4 container does **not** guarantee Facebook Reels will display it before playback.
- When implementing the separate Facebook Publishing provider in a later phase, the publishing workflow must:
  1. Upload `cover.png` / `cover-preview.jpg` as a separate cover/thumbnail asset via the official Meta Graph API Reels/Video thumbnail parameter (`thumb` / `cover_url` as supported by the target Meta Graph API endpoint and permissions), **after** human approval.
  2. Never auto-publish or fall back to an unapproved frame.

## 5. Build & Full Test Results

- `npm.cmd run build` (`tsc --noEmit`): **0 errors**.
- `npm.cmd test` (`vitest run`): **20/20 test files passed, 86/86 tests passed**.
