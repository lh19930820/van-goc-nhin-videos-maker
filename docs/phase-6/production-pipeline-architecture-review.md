# Production Pipeline Architecture Review (Phase 6)

> **Tài liệu đã cập nhật**: [production-pipeline-architecture.md](production-pipeline-architecture.md)

---

## 1. Các nội dung đã hoàn thiện
1. **Dependency & Invalidation**: Đã vẽ sơ đồ `flowchart LR` và quy định rõ retry 1 scene giữ nguyên voice/subtitle/scene khác, nhưng bắt buộc re-render, re-QC và vô hiệu hóa `ApprovalRecord` cũ; sửa lời thoại tạo `ScriptVersion` mới.
2. **Idempotency & `inputHash`**: Định nghĩa công thức `SHA-256` trên 7 trường đầu vào và phạm vi khóa trùng lặp trên `reel_jobs` & `scene_attempts`.
3. **Provider Contract**: Bổ sung Zod schema, `capabilities`, Error Taxonomy và giới hạn retry `<= 3` lần cho lỗi `ConnectionClosedBeforeAudio (1006)` của Edge TTS.
4. **Worker Recovery (Local MVP)**: Bổ sung `stateDiagram-v2`, cơ chế atomic SQLite claiming, heartbeat `15s`, stale lock `120s` khi restart, và trạng thái `CANCELLED`.
5. **Đồng bộ liên tài liệu**: Khớp 100% với `database-design.md`, `production-workflow.md`, `quality-control-spec.md`, và `provider-comparison.md`.
