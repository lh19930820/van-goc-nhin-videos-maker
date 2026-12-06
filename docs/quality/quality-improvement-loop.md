# Quality Improvement Loop & Balanced Budget (Final Hardening)

> **Trạng thái**: **`READY_FOR_USER_REVIEW`** *(Không viết code, không gọi API, không chuyển Phase).*

---

## 1. Dependency Graph & Invalidation Rules
```text
Script -> Storyboard -> Scene Prompts -> Visual Assets -> Animation -> Render -> QC -> Reviewer -> Approval
Script -> Voice -> Subtitle -> Audio Mix -> Render
```
* **Quy tắc**: Chỉ regenerate thành phần bị ảnh hưởng; giữ nguyên asset có `inputHash` không đổi; mọi attempt/render mới tạo `videoVersion` mới; vô hiệu hóa `ApprovalRecord` cũ khi script hoặc video thay đổi.

| Loại thay đổi | Thành phần giữ nguyên (`Cache Hit`) | Thành phần phải tạo lại (`Invalidated`) |
|---|---|---|
| Sửa lỗi `Scene #3` (ảnh/animation) | `Scene #1,2,4,5`, `Voice`, `Subtitle`, `Music` | `Scene #3` (attempt mới) -> `Render` (`videoVersion` mới) -> `QC` -> `Reviewer` -> `Approval` |
| Sửa `Subtitle` thủ công | `Visual`, `Animation`, `Voice`, `Music` | `Subtitle` -> `Render` (`videoVersion` mới) -> `QC` -> `Reviewer` -> `Approval` |
| Sửa lời thoại `Script` | `FanpageConfig` snapshot | `ScriptVersion` mới -> `Storyboard` -> `Scenes` -> `Voice` -> `Subtitle` -> `Render` -> `QC` -> `Reviewer` -> `Approval` |

---

## 2. Stall Detection & Điều kiện kết thúc vòng lặp
Theo dõi đồng thời: `overallScore`, `categoryScores`, `criticalFailures`, `resolvedIssues`, `newIssues`, `repeatedIssues`.
* **Improvement**: `overallScore` tăng **và** không phát sinh `criticalFailures` mới / không tụt category dưới `Minimum`.
* **No improvement**: Điểm giữ nguyên hoặc tăng không đáng kể (`< 1` điểm) và `repeatedIssues` còn nguyên.
* **Regression**: `overallScore` giảm hoặc xuất hiện `newIssues` nghiêm trọng.
* **Repeated failure**: Cùng 1 lỗi lặp lại `>= 2` vòng liên tiếp.
* **Max revision rounds exceeded** (`maxRevisionRounds = 3`):
  * Có hard-fail -> **`HARD_REJECTED`** (không được duyệt).
  * Không có hard-fail nhưng chưa đạt chuẩn -> **`PENDING_HUMAN_REVIEW`**.
  * Đạt chuẩn (`PASS`) -> **`PENDING_HUMAN_APPROVAL`** (không tự động `APPROVED`).

---

## 3. Budget Enforcement & Cost Ledger
* **Cơ chế**: Mỗi `ReelJob` có `maxJobBudget` và `retryBudget`. Trước mỗi lần gọi provider trả phí, tính `estimatedCost`; sau khi gọi, ghi `actualCost` vào **Cost Ledger** theo `(provider, model, attempt)`. Nếu provider không trả `actualCost`, ghi **`UNKNOWN`** (không tự bịa).
* **Budget Exceeded Flow**:
  1. Phát hiện `currentCost + nextEstimatedCost > maxJobBudget` -> **dừng trước khi gọi API**.
  2. Ghi log lý do & chi phí ước tính.
  3. Chuyển trạng thái chờ **`EXPLICIT_USER_APPROVAL`** (không tự động chuyển sang provider đắt hơn).

---

## 4. Cache Integrity (`inputHash`)
`inputHash` (`SHA-256`) phải bao gồm: `inputContent`, `promptVersion`, `providerModelVersion`, `generationParams`, `characterReferenceChecksum`, `styleVersion`, `dependencyVersions`, và `relevantConfig`. Bất kỳ thành phần nào đổi -> `inputHash` đổi -> **không dùng cache cũ**.

---

## 5. Giới hạn của Local Deterministic QC
* `ffprobe`: Chỉ xác minh container/codec/resolution/FPS, không đánh giá thẩm mỹ.
* `volumedetect` / `ebur128`: Chỉ đo âm lượng/clipping, không chứng minh phát âm đúng hay truyền cảm.
* `blackdetect`: Chỉ phát hiện khung hình tối theo ngưỡng, không phân biệt được cảnh tối chủ đích nếu đặt ngưỡng sai.
* `SRT parser`: Chỉ kiểm tra cú pháp/timestamp/NFC, không tự nghe để xác nhận khớp khẩu hình/giọng đọc.
* `Motion difference`: Chỉ đo biến thiên pixel trong `characterBoundingBox`, không đánh giá chuyển động có tự nhiên hay không.
* `Safe area validation`: Chỉ kiểm tra giao cắt bounding box với `layoutConfig`, không thay thế kiểm tra trực quan trên UI Reels thật.
