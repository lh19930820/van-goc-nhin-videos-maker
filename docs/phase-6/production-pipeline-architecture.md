# Production Pipeline Architecture — Vạn Góc Nhìn (Phase 6 — Upgraded)

> **Trạng thái**: Kiến trúc MVP (`PROPOSED` cho codebase TypeScript `strict: true` + SQLite + Local Worker; tái sử dụng các thành phần `VERIFIED` / `PARTIALLY VERIFIED` từ Phase 3–5). Không viết code ở bước này.

---

## 1. Kiến trúc Ports & Adapters & Provider Contract
Hệ thống tách biệt **Domain/Orchestrator** khỏi **Provider Adapters**. Mọi adapter phải khai báo:
* **Input/Output Schema**: Validate bằng Zod tại biên.
* **Capabilities**: Ví dụ `supportsReferenceImage`, `supportsWordTimestamps`, `supportsSeed` (không giả định mọi provider giống nhau).
* **Error Taxonomy**:
  * `RETRYABLE_TRANSIENT` (timeout, network, Edge TTS `ConnectionClosedBeforeAudio 1006`) -> bounded retry (tối đa `3` lần, exponential backoff), **không retry vô hạn**.
  * `RATE_LIMITED_429` -> dừng scene/job ở trạng thái chờ, không spam API.
  * `AUTH_OR_CONFIG_ERROR` / `VALIDATION_ERROR` -> fail ngay, không retry.
* **Thành phần đã khóa**: Nhân vật **Stickman Concept A** (`official-character-reference.jpg`), **Edge TTS `vi-VN-NamMinhNeural` (`rate=0%`)**, **FFmpeg `1080×1920` 30fps**, **Hybrid AI + 2D Rig**.

---

## 2. Dependency Graph & Quy tắc Invalidation

```mermaid
flowchart LR
    SV["ScriptVersion"] --> SR["SceneRecords"]
    SV --> VA["VoiceAudio"]
    VA --> SA["SubtitleAlignment"]
    SR --> ATT["SceneAttempts / Assets"]
    ATT --> FR["FinalRender (temp-reel.mp4)"]
    SA --> FR
    MU["MusicAsset"] --> FR
    FR --> QC["QcReport"]
    QC --> AP["ApprovalRecord"]
```

* **Khi Retry 1 Scene (`Scene #N`)**:
  * Giữ nguyên các Scene khác, `VoiceAudio`, `SubtitleAlignment`, `MusicAsset`.
  * Tạo `scene_attempt` mới (không ghi đè lịch sử attempt/asset cũ).
  * Bắt buộc chạy lại `FinalRender` -> `QcReport` -> tạo `ApprovalRecord` mới (**không tái sử dụng Approval cũ**).
* **Khi Lời thoại thay đổi**:
  * Tạo `ScriptVersion` mới (`version + 1`), giữ nguyên version cũ để kiểm toán.
  * Phải tạo lại `SceneRecords`, `VoiceAudio`, `SubtitleAlignment`, `FinalRender`, `QcReport`, và `ApprovalRecord`.

---

## 3. Idempotency & `inputHash`
* **`inputHash`** = `SHA-256` của canonical JSON gồm: `prompt`, `referenceAssetChecksum`, `scriptVersion`, `styleProfileVersion`, `providerModelVersion`, `generationParams`, `sceneConfig`.
* **Phạm vi Idempotency**:
  * Tạo Job: `UNIQUE(fanpage_id, idempotency_key)` trong `reel_jobs` — request trùng trả về Job hiện có.
  * Sinh Asset: Kiểm tra `inputHash` trước khi gọi provider để tái sử dụng asset hợp lệ nếu không ép buộc tạo mới.

---

## 4. Job & Scene State Machine + Worker Recovery (Local MVP)

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> RUNNING: Claimed by Worker
    RUNNING --> QC_RUNNING: Render Done
    QC_RUNNING --> PENDING_APPROVAL: QC PASS/WARN
    QC_RUNNING --> FAILED: QC FAIL
    RUNNING --> FAILED: Bounded Retry Exhausted
    RUNNING --> CANCELLED: User Cancel
    PENDING_APPROVAL --> APPROVED: Human Approve
    PENDING_APPROVAL --> REJECTED: Human Reject (Scene Retry)
    REJECTED --> RUNNING: Retry Affected Scene
```

* **Claiming & Chống trùng lặp**: Worker local claim job/scene bằng câu lệnh SQLite nguyên tử (`UPDATE ... WHERE status IN ('PENDING','RETRYABLE') AND locked_by IS NULL`).
* **Heartbeat & Stale Lock**: Worker cập nhật `heartbeat_at` mỗi `15s`. Khi app khởi động lại sau crash, các tác vụ `RUNNING` có `heartbeat_at` quá `120s` được giải phóng lock để resume an toàn.
* **Fanpage Config Snapshot**: Mỗi Job đọc `config_snapshot_json` của chính nó; sửa `fanpage_configs` không ảnh hưởng Job cũ.
