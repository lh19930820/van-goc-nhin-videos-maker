# Phase 7D — Narration & Subtitle Synchronization Report

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Phase:** 7D — Narration & Subtitle Synchronization  
**Status:** Implemented & Verified (Stopped for User Review)

---

## 1. Files Created / Modified

- `src/engine/subtitle-generator.ts` — `SubtitleGenerator` (`buildCues`, `toAss`, `toSrt`, `wrapVietnameseLines`) building ASS & SRT subtitles strictly from `SpeechAlignmentResult` timestamps with Vietnamese Unicode (`NFC`) preservation and `MarginV >= 527` (`540` default on `1080×1920`).
- `src/engine/narration-sync.ts` — `NarrationSync` computing non-truncating audio/video synchronization plans (`EXTEND_VIDEO` with last-frame hold `tpad`, `apad` silence padding when audio is shorter, or `REJECT` via `NarrationOverflowError`).
- `src/services/narration-subtitle-service.ts` — `NarrationSubtitleService` validating audio via `ffprobe` + full FFmpeg decode, burning ASS subtitles, muxing AAC narration (no background music), validating with `VideoOutputValidator`, and persisting `video_versions` (`audioStatus = 'INTEGRATED'`) inside `BEGIN IMMEDIATE ... COMMIT` with `inputHash` deduplication.
- `tests/phase7d.test.ts` — Unit, integration, and real MP4 PoC tests.

## 2. Integration Architecture

- Reuses `LOCKED_VGN_VOICE` (`edge-tts`, `vi-VN-NamMinhNeural`, `rate: '0%'`, `vi-VN`), `SpeechAlignmentResultSchema`, and `VideoOutputValidator` (`audioStatus: 'INTEGRATED'`).
- Never estimates subtitle timestamps from character counts; never truncates narration mid-sentence.
- Background music, automated QC reviewer, human approval, and Facebook publishing are excluded.

## 3. Provider Classification (Mock vs Local vs Real)

- **Real TTS Audio Used in PoC**: `assets/experiments/voice-test/edge-tts__vi-VN-NamMinhNeural__default.mp3` (real `edge-tts` `vi-VN-NamMinhNeural`, `rate 0%`, `16.008s`).
- **Local FFmpeg / FFprobe**: Real local `ffmpeg` + `ffprobe` for audio decode verification, `ass` subtitle burn-in, `tpad`/`apad`, AAC muxing, and output validation.
- **Speech Alignment in PoC Test**: Segment-level timestamps (`test-segment-alignment` fixture) matching the `16.008s` audio; a live word-level alignment provider (e.g. WhisperX / forced aligner) is not yet connected in production.

## 4. Build & Test Results

- `npm.cmd run build` (`tsc --noEmit`): **0 errors**.
- `npm.cmd test` (`vitest run`): **14/14 test files passed, 70/70 tests passed** (`tests/phase7d.test.ts`: 4/4 passed).

## 5. Actual MP4 PoC Specs & SHA-256

- **MP4 PoC**: `assets/experiments/phase7d-poc/job-7d-poc-v1.mp4`
- **Subtitles**: `assets/experiments/phase7d-poc/job-7d-poc-v1.ass` & `job-7d-poc-v1.srt`
- **ffprobe**:
  - Video: `h264`, `1080×1920`, `yuv420p`, `30/1` fps, `16.000000s`
  - Audio: `aac`, `44100 Hz`, `2` channels, `16.008005s` (`audioStatus: INTEGRATED`)
- **SHA-256**: `D51838EB5EFC2CB825B9A9458C025B793647A945013FC46DDDD677E5B931F58C`

## 6. Known Limitations & Backlog

- Background music ducking/mixing, automated QC scoring, human approval workflow, and Facebook publishing belong to Phase 7E+.
- Live Vietnamese word-level forced alignment provider integration remains in backlog.
