# Phase 7B.1 — Additional Tests Report

> **Trạng thái**: **PASS** — Không thay đổi kiến trúc, chưa tích hợp TTS hay chuyển Phase 7B.2.

---

## 1. Quy tắc đếm từ & Ước lượng thời lượng
* `countVietnameseWords(text)` đếm số token tách bởi khoảng trắng (`trim().split(/\s+/)`), dùng để ước lượng độ dài kịch bản; **không** tương đương bộ tách từ ngôn ngữ học tiếng Việt (từ ghép/láy).
* Khi chưa có audio thật từ TTS, mọi giá trị thời lượng chỉ là **estimated duration**.

---

## 2. Kết quả Kiểm chứng (`VERIFIED` vs `NOT VERIFIED`)
* **`VERIFIED`**:
  * `npm.cmd run build` (`tsc --noEmit`, `strict: true`): **PASS (0 lỗi)**.
  * `npm.cmd test` (`vitest run`): **29/29 tests PASS** (`5` test files):
    * `tests/phase7b1-additional.test.ts`: **4/4 PASS** (`132ms`) — word count (dấu câu, khoảng trắng, `\n`, `\t`, gạch nối, số/ký hiệu, rỗng), quality validator (duration mismatch, quá ngắn, câu > 28 từ, sai thứ tự segment), provider retry (`AUTH_OR_CONFIG_ERROR` không retry, `RETRYABLE_TRANSIENT` retry đúng giới hạn, không tạo version khi lỗi), và concurrent versioning trên SQLite file thật.
    * `tests/phase7b1.test.ts`: **5/5 PASS**.
    * `tests/phase7a*.test.ts`: **20/20 PASS**.
* **`NOT VERIFIED`**:
  * Gọi API LLM thật (chưa có `LLM_API_KEY`).
  * Thời lượng audio thực tế từ TTS (thuộc Phase 7B.2).
