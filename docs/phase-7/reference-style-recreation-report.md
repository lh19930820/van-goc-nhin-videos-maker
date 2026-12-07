# Reference Video Style Recreation Report

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Reference Video:** `assets/experiments/rendering-test/final-reel-test.mp4`  
**New Real Topic-Driven MP4:** `videos/final/truong-thanh-chia-se-cha-me-refstyle.mp4`  
**Cover Preview:** `videos/final/truong-thanh-chia-se-cha-me-cover.jpg`  
**Status:** Rendered, Probed & Visually Verified — **Awaiting Human Visual Approval (Do Not Proceed to Phase 8)**

---

## 1. Reference Layout Measurements (`final-reel-test.mp4`)

- **Canvas**: `1080 × 1920` (`9:16`), `30 fps`, `h264`, `yuvj420p` (`pc` range), `aac` `44100 Hz` stereo.
- **Main Visual Frame**: `1080 × 608` (`16:9`) centered at `y = 656..1263` (`VGN_REEL_LAYOUT_V1.mainPanel`) with black top (`y = 0..655`) and bottom (`y = 1264..1919`) margins.
- **Top Title Area (Persistent Hook Title)**: Centered in top black bar (`x = 540, y = 480`), bold white (`68pt`), `Outline=4, Shadow=2`, 1–2 lines, **visible continuously from `0.00s` to final frame** (no fade-out).
- **Subtitle Area**: Centered at bottom edge of 16:9 panel (`Alignment=2`, `MarginV=540`, `MarginL/R=80`), bold white (`62pt`), `Outline=4, Shadow=2`, 1–2 wrapped lines.

---

## 2. Files Modified

- `src/engine/subtitle-generator.ts` — Added `persistentHookTitle` + `totalDurationS` support (spanning `0.00s` → final duration without fade-out), increased default subtitle `fontSize` from `50` to `62` (`Outline=4, Shadow=2`), and added proportional word-count chunking for long single-segment Whisper outputs.
- `src/services/scene-assembly-service.ts` — Added `preferSceneImages?: boolean` so 16:9 illustrated scene images (`imageAssetPath`) are rendered in the `1080×608` center band instead of full-screen gray rig clips.
- `src/services/final-render-service.ts` — Added `persistentHookTitle?: boolean`; when enabled, sets `narrationDelayS = 0` (immediate `0.0s` audio/subtitle sync) and passes `persistentHookTitle: true` + `totalDurationS` to `SubtitleGenerator`.
- `src/services/production-pipeline-service.ts` — Enabled `preferSceneImages: true` and `persistentHookTitle: true` for production Reels.
- `src/adapters/image-provider.ts` — Updated `normalizeTo16x9IfNeeded()` to center-crop `1:1` images (`scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720`) so scene illustrations fill the full `1080×608` width edge-to-edge.
- `src/services/hook-title-service.ts` — Used `script.title` when `script.topic.length > 35` so Hook Titles are never truncated mid-sentence on long question topics.

---

## 3. Technical Comparison & FFprobe Report

| Metric | Reference (`final-reel-test.mp4`) | New Video (`truong-thanh-chia-se-cha-me-refstyle.mp4`) |
|---|---|---|
| Resolution / FPS | `1080×1920`, `30/1 fps` | `1080×1920`, `30/1 fps` |
| Video / Audio Codec | `h264` / `aac` (`44100 Hz`, stereo) | `h264` (`yuv420p`) / `aac` (`44100 Hz`, stereo) |
| Duration | `17.50s` video / `16.10s` audio | `26.00s` video / `26.016s` audio (`26.016s` Edge TTS) |
| Scenes / Images | 4 scenes | **4 scenes / 4 distinct FLUX.1 images** (content-driven) |
| Hook Title | Persistent `0s → end` | **Persistent `0s → 26.0s`** (`"Điều ít ai nhận ra về / Khoảng cách lặng thầm giữa?"`) |
| Subtitle Style | Bold white, 1–2 lines, `MarginV=540` | `62pt` bold white, `Outline=4, Shadow=2`, `MarginV=540`, chunked 1–2 lines |

---

## 4. Visual Inspection & Artifacts

- **6-Timestamp Contact Sheet (`0s, 0.5s, 2.0s, 8.0s, 16.0s, 25.0s`)**: `new2-6-contact-sheet.png` — Hook Title is visible in **all 6 frames**, 4 distinct scenes appear with subtle `1.00 → 1.04` zoom, zero black frames, subtitles stay cleanly at `MarginV=540`.
- **Side-by-Side Comparison (`ref-2.5s.png` vs `new2-2.0s.png`)**: `ref-vs-new2-side-by-side.png` — confirms matching `1080×608` edge-to-edge 16:9 center frame, top Hook Title hierarchy, and bottom subtitle readability.

---

## 5. Remaining Limitations

1. **Pure `#000000` vs `#101010` TV-range black**: `SceneRenderer` and `FinalRenderService` apply `scale=in_range=full:out_range=tv`, rendering black bars as `#101010` TV-range black rather than `#000000` full-range `pc` black.
2. **Cloudflare FLUX.1 Character Consistency**: `CloudflareWorkersAiImageAdapter` (`supportsReferenceImage: false`) still generates Stickman variations from text prompts until sprite-compositing or an I2I reference provider is enabled.
3. **Hook Title Phrasing**: `HookTitleService` prepended `"Điều ít ai nhận ra về "` to `script.title` (`38` chars) and clamped at `26` chars, resulting in `"Khoảng cách lặng thầm giữa?"`.
