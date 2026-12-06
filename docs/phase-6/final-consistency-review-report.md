# Final Consistency Review Report

> **Trạng thái**: **`READY_FOR_USER_REVIEW`** *(Chỉ cập nhật tài liệu, không viết code hoặc tạo migration).*

---

## 1. Cross-Document Validation Table

| Requirement | Workflow Step | Database Table | Roadmap Phase | Acceptance Test |
|---|---|---|---|---|
| Topic Input & Snapshot | 1. Topic Input | `reel_jobs`, `fanpage_configs` | 7A (`VERIFIED`) | Idempotency + `config_snapshot_json` |
| Script & Versioning | 2–4. Script & Validation | `script_versions`, `provider_usage_records` | 7B.1 (`VERIFIED` code / `NOT VERIFIED` real LLM) | `ScriptContentSchema` + `ScriptQualityValidator` |
| Storyboard & Visuals | 5–6. Storyboard & Assets | `scene_records`, `scene_attempts`, `asset_records` | 7B.2, 7C.3 (`PROPOSED`) | Segment mapping, Concept A, `16:9` |
| 2D Rig Animation | 7. Animation Gen | `scene_attempts`, `asset_records` | 7C.1–7C.2 (`PARTIALLY_VERIFIED`) | Geometry + joint/motion continuity (10 actions) |
| Voice & Subtitles | 8–9. Voice & Subtitles | `audio_assets`, `asset_records` | 7B.3 (`PARTIALLY_VERIFIED`) | Decode, LUFS, Forced Alignment, diacritics |
| Composition | 10–11. Music & Render | `video_versions`, `video_asset_usages` | 7C.4 (`VERIFIED` FFmpeg) | `ffprobe` `1080×1920` `30fps` H.264/AAC |
| QC, Reviewer, Loop | 12–14. QC, Review, Loop | `qc_reports`, `revision_attempts` | 7C.5–7C.7 (`PROPOSED`) | 10 QC checks, 100-pt rubric, `maxRevisionRounds=3` |
| Approval & Export | 15–16. Approval & Export | `approval_records`, `video_versions` | 7D (`PROPOSED`) | Transaction Gate + `PRODUCTION_ELIGIBLE` |

---

## 2. Phân loại Trạng thái
* **`VERIFIED`**: 9 bảng Phase 7A, `JobService` atomic claiming/fencing, `ScriptService` (7B.1), FFmpeg `1080×1920` composition.
* **`PARTIALLY_VERIFIED`**: 2D Rig (1 cảnh 4s), Edge TTS `vi-VN-NamMinhNeural` (`rate=0%`), Image Gen Concept A (5 cảnh).
* **`PROPOSED`**: 5 bảng Quality-First (`video_versions`, `revision_attempts`, `provider_usage_records`, `asset_records`, `video_asset_usages`), 100-point rubric, Independent Reviewer, Quality Improvement Loop, Budget Gate.
* **`NOT VERIFIED`**: Migration `0004`, Real LLM content quality, Forced Alignment PoC, và 10 hành động 2D Rig đầy đủ.
