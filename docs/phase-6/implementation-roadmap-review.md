# Implementation Roadmap Review (Phase 6)

> **Tài liệu đã cập nhật**: [implementation-roadmap.md](implementation-roadmap.md)

---

## 1. Các nội dung đã đồng bộ & bổ sung
1. **Phase 7A (Core Foundation)**: Đồng bộ đủ **9 bảng** trong `database-design.md`, bổ sung `inputHash`, `config_snapshot_json`, atomic claiming, heartbeat `15s`, stale lock `120s`, scene retry invalidation, và `job_event_logs`.
2. **Phase 7B (Content & Audio)**: Bổ sung `script versioning`, `Edge TTS NamMinhNeural rate 0%`, `AudioValidator`, `Subtitle phrase alignment`, và `Manual subtitle adjustment`.
3. **Phase 7C (Chia nhỏ 5 sub-phase)**: Tách rõ `7C.1 SVG Rig Concept A`, `7C.2 Animation Engine (10 hành động MVP)`, `7C.3 AI Image Generation Adapter`, `7C.4 FFmpeg Composer`, và `7C.5 Automated QC (10 nhóm)` — mỗi sub-phase đều có Goal, Deliverables, Dependencies, Test Cases, Acceptance Criteria và Exit Gate.
4. **Phase 7D (Dashboard)** & **Phase 7E (Facebook Publishing Optional)**: Đảm bảo Approval gắn đúng `video_version` (không tái sử dụng Approval cũ) và Facebook Publishing chỉ bật khi người dùng xác nhận tường minh.
