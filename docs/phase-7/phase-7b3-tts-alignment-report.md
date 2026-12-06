# Phase 7B.3 Report — Vietnamese TTS & Speech Alignment

> **Trạng thái**: **PASS** (Mock TTS/Alignment + Real FFprobe/FFmpeg Audio Validation; Real Speech Alignment: `NOT VERIFIED`). Dừng lại chờ người dùng review trước khi chuyển sang Phase 7C.

---

## 1. Files đã tạo
* [audio-schemas.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/domain/audio-schemas.ts) — `LOCKED_VGN_VOICE` (`vi-VN-NamMinhNeural`, `rate=0%`, `INTERNAL_TEST`), `TtsRequestSchema`, `SpeechAlignmentResultSchema`.
* [tts-provider.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/adapters/tts-provider.ts) — `EdgeTtsAdapter` (bọc `uvx edge-tts` + lỗi `ConnectionClosedBeforeAudio 1006`) & `MockTestTtsProvider`.
* [speech-alignment-provider.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/adapters/speech-alignment-provider.ts) — `MockTestSpeechAlignmentProvider`.
* [narration-service.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/src/services/narration-service.ts) — `validateAudioFile` (`ffprobe` + `ffmpeg` decode + SHA-256), `generateNarration` (chỉ nhận `ScriptVersion` `APPROVED`, không ghi đè file cũ, deduplicate trên `audio_assets`), `alignNarration`.
* [phase7b3.test.ts](file:///e:/make%20videos/van-goc-nhin-antigravity-customizations/tests/phase7b3.test.ts) — Unit & SQLite integration tests.

---

## 2. Kết quả Build & Test thực tế
* `npm.cmd run build` (`tsc --noEmit`, `strict: true`): **PASS (0 lỗi)**.
* `npm.cmd test` (`vitest run`): **41/41 tests PASS** (`8` test files; `tests/phase7b3.test.ts`: **4/4 PASS** `2051ms`).
* **Real Provider PoC**: Đã kiểm chứng `EdgeTtsAdapter` / file `edge-tts__vi-VN-NamMinhNeural__default.mp3` (`16.01s`) bằng `validateAudioFile` (`ffprobe` + `ffmpeg` decode).

---

## 3. Phân loại Trạng thái Kiểm chứng & Bản quyền
* **`VERIFIED`**: `TtsRequestSchema`, `SpeechAlignmentResultSchema`, `validateAudioFile` (`ffprobe`/`ffmpeg`/SHA-256), `NarrationService` persistence & deduplication trên SQLite thật.
* **`PARTIALLY_VERIFIED`**: `EdgeTtsAdapter` (`vi-VN-NamMinhNeural`, `rate=0%`) — tạo được MP3 ở Phase 4 nhưng có thể gặp lỗi `1006`.
* **`NOT_VERIFIED`**: Real Speech Alignment (Forced Alignment tiếng Việt local chưa cài model).
* **License Status**: `INTERNAL_TEST` (Edge TTS chưa có quyền thương mại chính thức; không gắn `PRODUCTION_ELIGIBLE`).
