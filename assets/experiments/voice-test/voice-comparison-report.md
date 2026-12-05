# Voice Comparison Report — Phase 4 (Mở rộng Giọng Nam & Nữ)

> **Trạng thái**: Chờ người dùng nghe thử và phê duyệt (`PENDING_USER_APPROVAL`). Không tự ý chốt giọng thay người dùng.

---

## 1. Bảng tổng hợp các giọng đã tạo thực tế (`assets/experiments/voice-test/`)

| Tiêu chí | `HoaiMyNeural` (`rate=-10%`) | `NamMinhNeural` (`rate=0%`) | `NamMinhNeural` (`rate=-10%`) | `NamMinhNeural` (`rate=-8%, pitch=-4Hz`) |
|---|---|---|---|---|
| **File audio** | [edge-tts__vi-VN-HoaiMyNeural__rate-minus10.mp3](edge-tts__vi-VN-HoaiMyNeural__rate-minus10.mp3) | [edge-tts__vi-VN-NamMinhNeural__default.mp3](edge-tts__vi-VN-NamMinhNeural__default.mp3) | [edge-tts__vi-VN-NamMinhNeural__rate-minus10.mp3](edge-tts__vi-VN-NamMinhNeural__rate-minus10.mp3) | [edge-tts__vi-VN-NamMinhNeural__rate-minus8_pitch-minus4Hz.mp3](edge-tts__vi-VN-NamMinhNeural__rate-minus8_pitch-minus4Hz.mp3) |
| **Nam / Nữ** | Nữ | Nam | Nam | Nam |
| **Vùng miền** | Miền Bắc | Miền Bắc | Miền Bắc | Miền Bắc |
| **Độ trầm ấm** | Trung bình, nhẹ nhàng | Trung bình | Khá trầm, điềm tĩnh | **Trầm ấm nhất** trong 3 bản nam |
| **Độ tự nhiên** | Khá tự nhiên | Khá tự nhiên | Tự nhiên, dễ theo dõi | Tự nhiên, ít cảm giác máy |
| **Phát âm** | Chuẩn dấu tiếng Việt | Chuẩn dấu tiếng Việt | Chuẩn dấu tiếng Việt | Chuẩn dấu tiếng Việt |
| **Cảm xúc** | Nhẹ nhàng, chiêm nghiệm | Nghiêm túc, hơi giống tin tức | Chiêm nghiệm, sâu lắng | Sâu lắng, gần gũi kể chuyện |
| **Tốc độ** | `17.88s` (~3.0 từ/s) | `16.01s` (~3.4 từ/s) | `17.78s` (~3.0 từ/s) | `17.40s` (~3.1 từ/s) |
| **Chất lượng audio** | Sạch, rõ | Sạch, rõ | Sạch, rõ | Sạch, rõ |
| **Thương mại & Chi phí** | Miễn phí, **chưa có ToS thương mại chính thức** | Miễn phí, **chưa có ToS thương mại chính thức** | Miễn phí, **chưa có ToS thương mại chính thức** | Miễn phí, **chưa có ToS thương mại chính thức** |

---

## 2. Khảo sát thêm các giải pháp có giọng Nam miền Nam / Thương mại
* **FPT.AI TTS / Viettel AI TTS / Google Cloud TTS**:
  * Đều có free tier giới hạn và điều khoản sử dụng thương mại rõ ràng (khi dùng API chính thức), có hỗ trợ **giọng nam miền Nam** (ví dụ FPT.AI có nhóm giọng nam miền Nam/Trung/Bắc; Google Cloud có `vi-VN-Standard-B/D`, `vi-VN-Wavenet-B/D`).
  * **Trạng thái hiện tại**: **Chưa tạo được audio thử nghiệm** vì workspace chưa có API key free tier của các dịch vụ này (và hệ thống không tự ý đăng ký tài khoản).

---

## 3. Chờ bạn lựa chọn
1. Bạn chọn giọng nào trong **4 bản audio đã tạo** (`HoaiMyNeural -10%`, `NamMinhNeural 0%`, `NamMinhNeural -10%`, `NamMinhNeural -8% / -4Hz`) để dùng cho bước thử nghiệm dựng video?
2. Hoặc nếu bạn muốn nghe thêm **giọng nam miền Nam** từ FPT.AI / Viettel AI / Google Cloud TTS, bạn có thể cung cấp API key free tier để tôi tạo thêm mẫu đối chiếu.
