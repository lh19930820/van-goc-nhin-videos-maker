# Phase 7D.2 — Alignment Quality & Subtitle Accuracy Hardening Report

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Phase:** 7D.2 — Alignment Quality & Subtitle Accuracy Hardening  
**Status:** Implemented & Verified (Stopped for User Review)

---

## 1. Files Created

- `src/engine/alignment-quality-validator.ts` — `AlignmentQualityValidator` separating `approvedScript`, `rawAsrTranscript`, `correctedTranscript`, and untouched acoustic `wordTimestamps`; performs DP word-level comparison, detects missing/extra words, flags low-confidence words (`< 0.70`), validates word-level timestamps (`OUT_OF_AUDIO_BOUNDS`, `NON_MONOTONIC`, `NEGATIVE_OR_ZERO_DURATION`, `SUSPICIOUSLY_SHORT`, `SUSPICIOUSLY_LONG`, `UNEXPECTED_LARGE_GAP`), and records script-grounded spelling/diacritic corrections with provenance.
- `tests/phase7d2.test.ts` — Unit tests for spelling correction & timestamp bounds, plus a real Vietnamese audio regression test on `edge-tts__vi-VN-NamMinhNeural__default.mp3`.

## 2. Before / After Comparison (Real `vi-VN-NamMinhNeural` MP3)

- **Raw ASR (`faster-whisper-small`, no prompt)**:  
  `"...để giữ gình một mối quan hệ..."` (`"gình"`, `confidence: 0.5023`)
- **Low-Confidence Words Flagged (`< 0.70`)**:
  - `"gình"` (`0.5023`, segment 0)
  - `"sẽ"` (`0.6399`, segment 1)
  - `"hai"` (`0.6923`, segment 1)
- **Script-Grounded Correction Applied**:
  - `segmentIndex: 0, wordIndex: 14`: `"gình"` → `"gìn"` (`reason: DIACRITIC_OR_SPELLING_MATCH`)
  - `rawAsrTranscript` remains preserved in `alignment-quality-report.json`.
  - Word timestamps remained untouched (`timestampIssues: []`, `timestampValid: true`).
  - `totalRawWords: 56`, `totalScriptWords: 56`, `matchedWordCount: 56`, `missingFromAsr: []`, `extraInAsr: []`.

## 3. Generated Outputs & Verification

- **Diagnostic MP4**: `assets/experiments/phase7d2-poc/job-7d2-hardened-v2.mp4`
  - `ffprobe`: Video `h264`, `1080×1920`, `yuv420p`, `30/1` fps, `16.000000s`; Audio `aac`, `44100 Hz`, `2ch`, `16.000000s`.
  - **SHA-256**: `13BC745527A3A38AE92BAF5CF5ECFD23E5870B4D71DF3AAA02E14FBA012DD86F`
- **Alignment Quality JSON**: `assets/experiments/phase7d2-poc/alignment-quality-report.json`
- **Corrected Subtitles**: `assets/experiments/phase7d2-poc/corrected-subtitles.ass` & `corrected-subtitles.srt`
- **Visual Frame Inspected**: `assets/experiments/phase7d2-poc/preview-frame-1.png` (confirmed `"để giữ gìn một mối quan hệ."` renders cleanly with full Vietnamese diacritics).

## 4. Build & Full Test Results

- `npm.cmd run build` (`tsc --noEmit`): **0 errors**.
- `npm.cmd test` (`vitest run`): **17/17 test files passed, 78/78 tests passed**.

## 5. Verification Honesty & Remaining Limitations

- **Human Listening Verification**: **NOT PERFORMED** by the agent (automated FFprobe, FFmpeg decode, timestamp bounds, and visual frame inspection were performed; human listening review of `job-7d2-hardened-v2.mp4` is required before Phase 7E).
- Background music, automated QC scoring, human approval workflow, and Facebook publishing remain out of scope (Phase 7E+).
