# Workflow Final Consistency Report

> **Trạng thái**: **`READY_FOR_USER_REVIEW`** *(Chỉ sửa `production-workflow.md`, không viết code hoặc tạo migration).*

---

## 1. Các lỗi đã sửa trong `production-workflow.md`
1. **Job State**: Bổ sung `EXPORTING` và `RELEASED`; định nghĩa transition `APPROVED -> kiểm tra PRODUCTION_ELIGIBLE -> EXPORTING -> RELEASED`.
2. **Bước 4 (Script Validation)**: Đổi Gate từ `Tùy chọn` sang **`Bắt buộc`**, chặn tạo Storyboard nếu chưa qua validation.
3. **Manual Review Enum**: Tách sạch `AUTOMATED_QC` (`MANUAL_REVIEW`) khỏi `AI_INDEPENDENT_REVIEW` (`PENDING_HUMAN_REVIEW`).
4. **Export Status**: Bổ sung `NOT_EXPORTED | EXPORTING | EXPORT_FAILED | RELEASED` và quy tắc retry không ghi đè bản đã `RELEASED`.

## 2. Điểm còn `PROPOSED` / `NOT VERIFIED`
* **`PROPOSED`**: `AI_INDEPENDENT_REVIEW`, `Quality Improvement Loop`, `Forced Alignment`, `Export` trên `video_versions` MVP.
* **`NOT VERIFIED`**: Chạy thực tế end-to-end 16 bước.
