# AI Production Roles, Independent Reviewer & Human Approval Contract (Revised)

> **Trạng thái**: `READY_FOR_USER_REVIEW`

---

## 1. Quy trình 6 bước của Independent Quality Reviewer
1. **Tiếp cận video thực tế & evidence gốc**: Đọc trực tiếp file `temp-reel.mp4`, `subtitles.srt`, `ScriptVersion` đã duyệt, `ffprobe`/`volumedetect` logs, và frame samples (tuyệt đối **không** tuyên bố đã kiểm tra video nếu chỉ nhận metadata hoặc đường dẫn không truy cập được).
2. **Đánh giá độc lập**: Chấm điểm theo `vgn-quality-standard-v2.md` mà **không** nhận điểm tự chấm của Producer.
3. **Ghi nhận đầy đủ**: Mọi điểm số phải kèm `score`, `reason`, và `evidenceReferences`.
4. **Đối chiếu Deterministic QC**: So sánh nhận định AI với kết quả đo lường FFmpeg/SRT parser.
5. **Phát hiện Disagreement**: Nếu AI Reviewer và Deterministic QC mâu thuẫn -> đánh dấu `DISAGREEMENT` và chuyển `PENDING_HUMAN_REVIEW`.
6. **Fallback `MANUAL_REVIEW`**: Khi thiếu bằng chứng hoặc bất kỳ tiêu chí hard-fail nào ở trạng thái `UNVERIFIABLE` -> bắt buộc chuyển `PENDING_HUMAN_REVIEW`.

---

## 2. Cấu trúc `QualityReviewReport`
* `decisionState`: `PASS` | `NEEDS_IMPROVEMENT` | `HARD_REJECTED` | `PENDING_HUMAN_REVIEW`
* `overallScore` (`0–100`), `categoryScores` (kèm `minimum` & `reason`), `subcriteriaScores`
* `criticalFailures` (kèm trạng thái `FAILED` | `UNVERIFIABLE`), `warnings`
* `evidenceReferences`, `confidence`, `uncertaintyNotes`, `suggestedCorrections`
* `reviewerProvider`, `reviewerModel`, `reviewerVersion`, `rubricVersion`, `jobId`, `videoVersion`, `scriptVersion`

---

## 3. Human Approval Input Contract
Trước khi người dùng bấm `APPROVED` hoặc `REJECTED`, hệ thống phải cung cấp đầy đủ:
1. **Actual video** (`temp-reel.mp4` xem trước được).
2. **Script version** (`id`, `version`, nội dung đã duyệt).
3. **Video version** (`videoId` / render version).
4. **Quality report** (`QualityReviewReport` + `QcReport`).
5. **Category scores** (7 nhóm kèm lý do & ngưỡng minimum).
6. **Critical failures** (nếu có).
7. **Unresolved warnings** (kèm các mục `UNVERIFIABLE` / `MANUAL_REVIEW`).
8. **Asset provenance / license status** (ảnh, giọng đọc, nhạc nền, font).
9. **Revision history** (điểm số & lỗi qua từng vòng cải thiện).
