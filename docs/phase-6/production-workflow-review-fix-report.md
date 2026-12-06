# Production Workflow Review Fix Report

> **Trạng thái**: **`READY_FOR_USER_REVIEW`** *(Chỉ cập nhật tài liệu, không viết code).*

---

## 1. Các nội dung đã sửa trong `production-workflow.md`
1. **Phân tách trạng thái 6 tầng**: Job, Automated QC, AI Reviewer, Revision, Human Approval, và License Eligibility.
2. **Sửa trạng thái Hybrid AI + 2D**: Hạ 2D Rig xuống `PARTIALLY_VERIFIED`, bỏ cam kết 0% biến dạng khi chưa test, tách rõ FFmpeg composition khỏi character animation.
3. **Sửa Subtitle Alignment**: Tách ASR, Forced Alignment, Subtitle Generation, và Manual Subtitle Adjustment; không dùng `silencedetect` để tuyên bố căn chỉnh lời thoại.
4. **Viết lại thành 16 bước**: Bổ sung bước `12. Automated QC`, `13. Independent Quality Review`, `14. Quality Improvement Loop` (`maxRevisionRounds = 3`), `15. Human Approval`, `16. Export` (Release Gate kiểm tra `PRODUCTION_ELIGIBLE`).
