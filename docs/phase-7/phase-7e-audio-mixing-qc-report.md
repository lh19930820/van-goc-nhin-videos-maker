# Phase 7E — Background Music, Audio Mixing & Final Quality Control Report

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Phase:** 7E — Background Music, Audio Mixing & Final Quality Control  
**Status:** Implemented & Verified (Stopped for User Review)

---

## 1. Files Created / Modified

- `src/domain/music-schemas.ts` — `MusicMoodSchema` (`CALM`, `EMOTIONAL`, `INSPIRATIONAL`, `TENSE`, `REFLECTIVE`, `POSITIVE`), `MusicLicenseStatusSchema` (`LICENSED_COMMERCIAL`, `INTERNAL_TEST`, `UNVERIFIED`), `MusicAssetMetadataSchema`.
- `src/services/music-library-service.ts` — `MusicLibraryService` validating local audio files with `ffprobe`, full FFmpeg decode, SHA-256 integrity, and rejecting `UNVERIFIED` tracks.
- `src/services/music-selection-service.ts` — `MusicSelectionService` deterministically selecting mood-matched licensed music or falling back to `NARRATION_ONLY`.
- `src/engine/audio-mixing-engine.ts` — `AudioMixingEngine` mixing primary narration (`0 dB`) with background music (`-24 dB`, `fadeIn: 1.0s`, `fadeOut: 1.5s`, optional `sidechaincompress` ducking, `alimiter=limit=0.89` for `<= -1 dBTP` protection) into stereo `44100 Hz` AAC.
- `src/engine/final-video-quality-validator.ts` — `FinalVideoQualityValidator` validating video/audio streams, A/V duration sync, SHA-256, full decode, `volumedetect` (`meanVolumeDb`, `maxVolumeDb`), `ebur128` (`integratedLufs`, `truePeakDbTp`), and subtitle/hook-title presence, strictly separating `VALIDATION_ERROR`, `QUALITY_WARNING`, and `QUALITY_PASS`.
- `src/services/final-render-service.ts` — `FinalRenderService` orchestrating music selection, audio mixing, ASS burn-in, final QC, worker fencing (`StaleWorkerFencingError`), `inputHash` deduplication, and SQLite persistence (`audio_assets`, `qc_reports`, `video_versions`, `job_event_logs`) in `BEGIN IMMEDIATE ... COMMIT`.
- `tests/phase7e.test.ts` — Unit, integration, fencing, deduplication, and 2 diagnostic MP4 tests.

## 2. Music Licensing Status

- **Narration**: `edge-tts` `vi-VN-NamMinhNeural` (`INTERNAL_TEST`).
- **Diagnostic Music**: `test-ambient-reflective.wav` synthesized locally via FFmpeg `lavfi` (`INTERNAL_TEST` only — NOT commercial production music). Production commercial music tracks must be supplied by the user with `LICENSED_COMMERCIAL` provenance.

## 3. Diagnostic Videos, FFprobe & Loudness Measurements

- **Video 1 (Narration + Ducking + Test Music)**: `assets/experiments/phase7e-poc/job-7e-final-v2.mp4`
  - Video: `h264`, `1080×1920`, `yuv420p`, `30fps`, `16.0s`
  - Audio: `aac`, `44100 Hz`, `2ch`, `16.0s`
  - Loudness: `meanVolumeDb: -21.8 dB`, `maxVolumeDb: -5.4 dB`, `integratedLufs: -18.7 LUFS`, `truePeakDbTp: -5.4 dBTP`
  - QC Status: `QUALITY_PASS` (`issues: []`)
  - SHA-256: `b269d91969c48c3bba17555d4c17099b5fef3bc7af3e65d2b28215deb6caeca0`
- **Video 2 (Narration-Only Fallback)**: `assets/experiments/phase7e-poc/job-7e-final-v3.mp4`
  - Video: `h264`, `1080×1920`, `yuv420p`, `30fps`, `16.0s`
  - Audio: `aac`, `44100 Hz`, `2ch`, `16.0s`
  - Loudness: `meanVolumeDb: -21.8 dB`, `maxVolumeDb: -5.4 dB`, `integratedLufs: -18.6 LUFS`, `truePeakDbTp: -5.4 dBTP`
  - QC Status: `QUALITY_PASS` (`issues: []`)
  - SHA-256: `78d749004cffab2836734276f1b834e94d5eba161cff84185396e575ad374f20`
- **QC Summary JSON**: `assets/experiments/phase7e-poc/phase7e-qc-summary.json`

## 4. Build & Full Test Results

- `npm.cmd run build` (`tsc --noEmit`): **0 errors**.
- `npm.cmd test` (`vitest run`): **19/19 test files passed, 84/84 tests passed**.

## 5. Automated Validation vs Human Listening Review & Limitations

- **Automated Validation**: **VERIFIED** (`ffprobe`, full FFmpeg decode, `volumedetect`, `ebur128`, SHA-256, SQLite persistence).
- **Human Listening Review**: **NOT PERFORMED** by the agent — please listen to `job-7e-final-v2.mp4` and `job-7e-final-v3.mp4` to confirm subjective audio balance before proceeding to Phase 8.
- Commercial licensed background music catalog, AI Independent Reviewer, Human Approval UI, and Facebook publishing remain out of scope (Phase 8+).
