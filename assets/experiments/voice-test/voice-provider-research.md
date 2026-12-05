# Voice Provider Research — Vietnamese TTS (Phase 4)

> Khảo sát các giải pháp TTS tiếng Việt (không tự ý đăng ký/gọi API trả phí).

---

## 1. Bảng đối chiếu theo 7 tiêu chí bắt buộc

| Tiêu chí | Microsoft Edge TTS (`edge-tts`) | Piper TTS (Open Source / Offline) | gTTS (Google Translate TTS - Unofficial) | Azure Speech / Google Cloud TTS / FPT.AI / Viettel AI (Cloud API) |
|---|---|---|---|---|
| **1. Có giọng nữ tiếng Việt?** | **Có** (`vi-VN-HoaiMyNeural`) | **Có** (mô hình cộng đồng `vi_VN-vais1000-medium`, `vi_VN-25hours_single-low`) | **Có** (1 giọng nữ mặc định `lang='vi'`) | **Có** (đầy đủ giọng nữ) |
| **2. Có giọng miền Nam?** | **Không** — cả `HoaiMyNeural` (nữ) và `NamMinhNeural` (nam) đều là **giọng miền Bắc** | **Hạn chế / Chưa kiểm chứng** — đa số model cộng đồng là giọng Bắc | **Không** (giọng Bắc) | **Có** (ví dụ FPT.AI / Viettel AI / Google Cloud Wavenet/Neural2 có giọng nữ miền Nam; cần audition thực tế) |
| **3. Xuất MP3 / WAV?** | **Có** (MP3) | **Có** (WAV) | **Có** (MP3) | **Có** (MP3 / WAV) |
| **4. Giới hạn / Chi phí?** | Miễn phí, nhưng **không chính thức**; dễ bị `ConnectionClosedBeforeAudio` (rate limit/IP block như đã gặp thực tế) | Miễn phí, không giới hạn request (chạy local) | Miễn phí, **không chính thức**, dễ bị chặn IP | Có **free tier giới hạn** theo tháng/ký tự, sau đó **tính phí** |
| **5. Điều khoản thương mại?** | **Không rõ ràng / Rủi ro** — đây là endpoint của trình duyệt Edge Read Aloud, Microsoft không cấp phép thương mại chính thức qua `edge-tts` | **Có** (mã nguồn mở MIT/GPL tùy model, nhưng cần kiểm tra license của từng dataset/voice checkpoint) | **Không** — endpoint không chính thức | **Có** — cấp phép sử dụng thương mại rõ ràng theo ToS trả phí |
| **6. Phụ thuộc Internet / API ngoài?** | **Có** (WebSocket tới Microsoft) | **Không** (chạy offline trên máy) | **Có** | **Có** (REST/SDK API) |
| **7. Tích hợp Node.js?** | **Có** (qua `msedge-tts` / CLI) | **Có** (chạy binary CLI / ONNX Runtime) | **Có** | **Có** (official Node.js SDK / REST) |

---

## 2. Kết luận khảo sát
* **Microsoft Edge TTS**: Tốt để **thử nghiệm nhanh (PoC/dev)** nhưng **không có giọng nữ miền Nam**, không ổn định tuyệt đối (đã gặp lỗi `ConnectionClosedBeforeAudio` khi gọi liên tiếp), và **không có cơ sở pháp lý cho sử dụng thương mại**.
* **Để đạt chuẩn thương mại & đúng giọng nữ miền Nam của Vạn Góc Nhìn**: Khi bước vào giai đoạn production, cần cân nhắc **Cloud TTS chính thức có giọng nữ miền Nam** (hoặc fine-tune/chọn model open-source có license thương mại rõ ràng) sau khi được người dùng phê duyệt chi phí.
