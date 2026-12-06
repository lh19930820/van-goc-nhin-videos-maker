# Architecture Final Hardening Report

> **Trạng thái**: **`READY_FOR_USER_REVIEW`** *(Chỉ cập nhật `production-pipeline-architecture.md`, không viết code hoặc tạo migration).*

---

## 1. Các điểm đã sửa & đồng bộ
1. **Tách Human Review vs Human Approval**: `HUMAN_REVIEW` lưu trong `qc_reports`, chỉ `approval_records` lưu `APPROVED | REJECTED`.
2. **License Gate & Export Gate**: Bổ sung `PRODUCTION_ELIGIBLE`, `INTERNAL_TEST`, `BLOCKED`, `EXPORTING`, `EXPORT_FAILED`, `RELEASED` vào State Machine.
3. **Quality State Mapping**: Đồng bộ ngưỡng `95–100 EXCELLENT`, `90–94 GOOD`, `80–89 NEEDS_IMPROVEMENT`, `<80` / Critical Hard-Fail `HARD_REJECTED`, thiếu evidence `PENDING_HUMAN_REVIEW`.
4. **Dependency Graph & CostLedger**: Đủ `AssetRecords`, `VideoAssetUsages`, `QcReports`, `RevisionAttempts`, `ProviderUsageRecords` (làm rõ CostLedger lưu trong `provider_usage_records`), `ApprovalRecords`.
5. **`inputHash` & Worker Fencing**: Bổ sung Unicode NFC + stable key ordering + điều kiện reuse asset; giữ nguyên cơ chế `lease_generation` đã test ở Phase 7A.

## 2. Trạng thái Kiểm chứng
* **`VERIFIED` (Phase 7A)**: `idempotencyKey`, `inputHash`, và `lease_generation` worker fencing.
* **`PROPOSED` / `NOT VERIFIED`**: Budget Gate, `VideoAssetUsages`, Independent Reviewer, và Export Gate (chưa triển khai code).
