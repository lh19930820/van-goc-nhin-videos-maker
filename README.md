# Vạn Góc Nhìn AI Reels Factory

> *"Một thế giới, muôn cách nhìn."*

Hệ thống sản xuất **Facebook Reels tiếng Việt hoàn chỉnh** cho thương hiệu **Vạn Góc Nhìn** — từ chủ đề đầu vào đến kịch bản 5 nhịp, storyboard nhất quán nhân vật, giọng đọc tiếng Việt (nữ, ưu tiên miền Nam), phụ đề đồng bộ thời gian thực, dựng video FFmpeg và kiểm tra chất lượng (QC) trước khi duyệt xuất bản.

---

## Thông số đầu ra mục tiêu
* **Định dạng**: MP4 (`H.264`, `AAC`), tỷ lệ `9:16`, `1080 × 1920`, `30 fps`.
* **Thời lượng**: Linh hoạt `20–34 giây` (mục tiêu tham khảo `~24 giây`, không cắt ngang lời thoại).
* **Nhân vật chính thức**: **Concept A** (Stickman đầu tròn tối giản, thuần đen trắng `#000000` / `#FFFFFF`).
* **Công thức kịch bản 5 nhịp**: `0–3s` (Mở đầu tò mò) -> `3–8s` (Tình huống thực tế) -> `8–15s` (Diễn biến) -> `15–21s` (Bài học/góc nhìn) -> `21–24s` (Câu kết suy ngẫm).

---

## Cấu trúc thư mục
* `.agents/rules/` — Quy tắc sản phẩm & kỹ thuật ([van-goc-nhin-product-rules.md](.agents/rules/van-goc-nhin-product-rules.md))
* `.agents/skills/` — 6 Agent Skills chuyên biệt (`reference-video-analysis`, `vietnamese-reels-script`, `consistent-cartoon-storyboard`, `vietnamese-voiceover-subtitles`, `reels-rendering-quality-control`, `create-vgn-reel`)
* `docs/` — Bộ tài liệu thiết kế & đặc tả hệ thống:
  * [01-product-requirements.md](docs/01-product-requirements.md)
  * [02-system-architecture.md](docs/02-system-architecture.md)
  * [03-content-engine.md](docs/03-content-engine.md)
  * [04-storyboard-engine.md](docs/04-storyboard-engine.md)
  * [05-image-engine.md](docs/05-image-engine.md)
  * [06-voice-engine.md](docs/06-voice-engine.md)
  * [07-video-rendering-engine.md](docs/07-video-rendering-engine.md)
  * [08-testing-strategy.md](docs/08-testing-strategy.md)
  * [09-implementation-roadmap.md](docs/09-implementation-roadmap.md)
  * [13-reference-video-analysis.md](docs/13-reference-video-analysis.md)
* `assets/characters/concepts/` — Hồ sơ & Character Design Sheet của nhân vật chính thức **Concept A** ([character-profile.md](assets/characters/concepts/character-profile.md), [character-consistency-rules.md](assets/characters/concepts/character-consistency-rules.md))
* `videos/` — Video mẫu tham chiếu (`video-example.mp4`)

---

## Trạng thái hiện tại
* **Phase 0**: Đã hoàn tất phân tích video mẫu, bộ tài liệu kiến trúc `docs/` và chốt nhân vật **Concept A**. Chưa viết mã nguồn triển khai.

---

## Cài đặt & Chạy (Phase 7A+)
* **Yêu cầu**: Node.js `>= 22.5` (đã kiểm chứng trên Node `24.22.1`), `ffmpeg` & `ffprobe`.
* **Cài đặt**: `npm install`
* **Kiểm tra TypeScript (`strict: true`)**: `npm run build`
* **Chạy migration SQLite**: `npm run db:migrate` (mặc định `data/vgn-reels.db`)
* **Chạy automated tests**: `npm test`

### Cấu hình LLM Provider (Phase 7B.1)
* Tạo biến môi trường trong `.env` (không commit secret):
  * `LLM_API_KEY`: API key của provider tương thích OpenAI Chat Completions.
  * `LLM_BASE_URL`: URL endpoint (mặc định `https://api.openai.com/v1`).
  * `LLM_MODEL`: Tên model (mặc định `gpt-4o-mini`).
* Khi chưa có credentials, hệ thống không giả lập thành công ở production (trả `AUTH_OR_CONFIG_ERROR`); chỉ dùng `MockTestLlmProvider` trong automated tests.
