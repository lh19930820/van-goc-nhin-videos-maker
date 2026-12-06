# Phase 7D.1 — Real Vietnamese Speech Alignment Report

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Phase:** 7D.1 — Real Vietnamese Speech Alignment  
**Status:** Implemented & Verified (Stopped for User Review)

---

## 1. Local Solution Evaluation

- **Selected**: `faster-whisper` `1.2.1` (`Systran/faster-whisper-small`, CTranslate2 `int8` on CPU, MIT License).
  - **Pros**: Native `word_timestamps=True` + segment timestamps, `language="vi"` with full Vietnamese Unicode diacritics, ~80MB wheel install via `uv` (no 2GB PyTorch/CUDA requirement on Windows), fast CPU execution (~1.5–3s for 16s audio once cached).
  - **Alternatives compared**:
    - `WhisperX`: Requires PyTorch + `torchaudio` + `wav2vec2` Vietnamese model; heavy install and frequent Windows `torchaudio` conflicts.
    - `openai-whisper`: Requires full PyTorch (~2GB) and runs slower on CPU than `faster-whisper`.

## 2. Windows Installation & Model Details

- **Runtime**: `uv` (`0.13.5`) + `faster-whisper` (`1.2.1`)
- **Model**: `Systran/faster-whisper-small` (MIT License, cached locally in `%USERPROFILE%\.cache\huggingface\hub\`)
- **Execution command**:
  ```powershell
  uv run --with faster-whisper python scripts\align_vi_whisper.py "<audio_path>" small "<expected_text>"
  ```

## 3. Files Created / Modified

- `scripts/align_vi_whisper.py` — Local Python runner invoking `WhisperModel(model_size, device="cpu", compute_type="int8")` with `language="vi"`, `word_timestamps=True`, `vad_filter=True`.
- `src/adapters/speech-alignment-provider.ts` — Added `FasterWhisperAlignmentAdapter` implementing `SpeechAlignmentProvider` (`align()` and `alignDetailed()` -> `WORD_LEVEL` `SpeechAlignmentResultSchema`), preserving `MockTestSpeechAlignmentProvider` for unit tests. Throws `ProviderError` on missing/empty audio or 0 recognized segments (no silent fallback to fake timestamps).
- `tests/phase7d1.test.ts` — Integration test running `FasterWhisperAlignmentAdapter` on the real `vi-VN-NamMinhNeural` MP3 and rendering a synced diagnostic MP4.

## 4. Real Audio Test Results

- **Input Audio**: `assets/experiments/voice-test/edge-tts__vi-VN-NamMinhNeural__default.mp3` (`16.008s`)
- **Provider Output**:
  - `alignmentProvider`: `faster-whisper-local`
  - `modelVersion`: `faster-whisper-small`
  - `alignmentLevel`: `WORD_LEVEL`
  - `languageProbability`: `1.0`
  - 3 segments (`0.0s–4.4s`, `5.22s–10.04s`, `10.94s–15.02s`), all word timestamps strictly within `[0, 16.008s]` and monotonic.
- **Observed Limitation**: Without `initial_prompt`, `faster-whisper-small` transcribed `"giữ gìn"` as `"giữ gình"` (`confidence: 0.5023`). Passing `expectedText` as `initial_prompt` improves homophone spelling, though acoustic confidence should still be monitored in QC.

## 5. Diagnostic MP4 & Full Test Results

- **Diagnostic MP4**: `assets/experiments/phase7d1-poc/job-7d1-real-v2.mp4`
- **Alignment JSON**: `assets/experiments/phase7d1-poc/real-alignment-output.json`
- **ffprobe**: Video `h264`, `1080×1920`, `yuv420p`, `30/1` fps, `16.000000s`; Audio `aac`, `44100 Hz`, `2ch`, `16.000000s`.
- **SHA-256**: `9CD5E4710AEF5615B28599E78BB42D7E7DBE7F1D58ADD148B45E0CF98B764209`
- **Build & Full Suite**:
  - `npm.cmd run build` (`tsc --noEmit`): **0 errors**
  - `npm.cmd test` (`vitest run`): **16/16 test files passed, 75/75 tests passed**.

## 6. Remaining Limitations

- First run on a clean machine requires network access once to cache `faster-whisper` wheels and `Systran/faster-whisper-small` weights (~244MB); subsequent runs execute 100% locally.
- Background music, automated QC scoring, human approval, and Facebook publishing remain out of scope (Phase 7E+).
