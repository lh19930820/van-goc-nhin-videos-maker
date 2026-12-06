# Production Pipeline Architecture — Vạn Góc Nhìn (Final Hardened)

> **Trạng thái**: **`READY_FOR_USER_REVIEW`** *(Đồng bộ 100% với `database-design.md`, `production-workflow.md`, `vgn-quality-standard-v2.md`, `implementation-roadmap.md`. Không viết code ở bước này).*

---

## 1. Kiến trúc Ports & Adapters & Budget Gate
* Tách biệt **Domain/Orchestrator** khỏi **Provider Adapters** (TypeScript `strict: true`, Zod validation tại biên, Error Taxonomy).
* **Budget Gate (Bắt buộc trước & sau mọi provider call trả phí)**:
  * *Trước khi gọi*: Kiểm tra `remainingBudget`, ước tính `estimatedCost`, xác minh quyền provider & chính sách retry/fallback (cấm fallback âm thầm sang provider đắt hơn). Vượt `maxJobBudget` -> dừng chờ `EXPLICIT_USER_APPROVAL`.
  * *Sau khi gọi*: Ghi `actualCost` vào **CostLedger** (logical component lưu trong bảng **`provider_usage_records`**, không phải bảng riêng; ghi **`UNKNOWN`** nếu provider không trả về).

---

## 2. Dependency Graph & Quy tắc Invalidation

```mermaid
flowchart LR
    SV["ScriptVersion"] --> SB["Storyboard"]
    SB --> SP["ScenePrompts"]
    SP --> SR["SceneRecords"]
    SR --> SA_ATT["SceneAttempts"]
    SA_ATT --> AR["AssetRecords"]
    SV --> VO["AudioAssets (Voice)"]
    VO --> SUB["SubtitleAlignment"]
    AR --> VAU["VideoAssetUsages"]
    VAU --> VV["VideoVersions"]
    SUB --> VV
    VV --> DQC["QcReports (AUTOMATED_QC)"]
    DQC --> IR["QcReports (AI_INDEPENDENT_REVIEW)"]
    IR --> RA["RevisionAttempts"]
    IR --> HR["QcReports (HUMAN_REVIEW)"]
    HR --> HA["ApprovalRecords"]
    DQC -.-> PUR["ProviderUsageRecords (CostLedger)"]
    IR -.-> PUR
```

* Mỗi `VideoVersion` liên kết chính xác với `AssetRecords` và snapshot `license_evidence` qua **`video_asset_usages`**.

---

## 3. Content Identity (`inputHash`) vs Execution Identity (`idempotencyKey`)
* **`idempotencyKey`**: Execution identity cho `reel_jobs` (`UNIQUE(fanpage_id, idempotency_key)`).
* **`inputHash`**: `SHA-256` trên **Canonical JSON** (Unicode NFC normalization, stable key ordering) gồm: `contentHash`, `dependencyHashes`, `promptTemplateVersion`, `providerModelVersion`, `characterRigVersion`, `styleVersion`, `generationParams`, `outputFormat`, `relevantConfig`.
* **Điều kiện Reuse Asset**: Chỉ tái sử dụng khi `inputHash` khớp, file tồn tại, checksum hợp lệ, và `license_status` đáp ứng mục đích sử dụng.

---

## 4. State Machine, Quality Mapping & Release Gate

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> RUNNING: Claimed (lease_generation + 1)
    RUNNING --> QC_RUNNING: Render Done
    QC_RUNNING --> REVIEWING: AUTOMATED_PASS
    QC_RUNNING --> PENDING_HUMAN_REVIEW: MANUAL_REVIEW / Missing Evidence
    QC_RUNNING --> HARD_REJECTED: AUTOMATED_FAIL
    REVIEWING --> NEEDS_IMPROVEMENT: 80-89 or Cat < Min
    NEEDS_IMPROVEMENT --> RUNNING: Targeted Revision
    REVIEWING --> HARD_REJECTED: Critical Hard-Fail or <80 final
    REVIEWING --> PENDING_HUMAN_REVIEW: UNVERIFIABLE / Low Confidence
    REVIEWING --> PENDING_HUMAN_APPROVAL: 90-100 (All Min Met)
    PENDING_HUMAN_REVIEW --> PENDING_HUMAN_APPROVAL: Human Review PASS
    PENDING_HUMAN_APPROVAL --> APPROVED: Human Approval
    APPROVED --> EXPORTING: License == PRODUCTION_ELIGIBLE
    EXPORTING --> RELEASED: File + Checksum Valid
    EXPORTING --> APPROVED: EXPORT_FAILED (Retryable)
```

* **Tách Human Review vs Human Approval**: `HUMAN_REVIEW` lưu trong `qc_reports` (không tự tạo `APPROVED`); `APPROVED | REJECTED` lưu trong `approval_records`.
* **License & Export Gate**: `APPROVED` không đồng nghĩa `PRODUCTION_ELIGIBLE` (`INTERNAL_TEST | PRODUCTION_ELIGIBLE | BLOCKED`); không ghi đè `VideoVersion` đã `RELEASED`.

---

## 5. Worker Fencing (`lease_generation`)
* `claimNextJob` tăng `lease_generation + 1`; mọi thao tác ghi (`heartbeatJob`, `updateJobStageWithLease`, commit kết quả) đều kiểm tra `workerId + lease_generation` trong transaction.
* **Acceptance Tests**: Worker A (`gen=1`) -> stale recovery sau `120s` -> Worker B (`gen=2`) -> Worker A commit muộn bị từ chối, Worker B commit thành công (`VERIFIED` ở Phase 7A).
