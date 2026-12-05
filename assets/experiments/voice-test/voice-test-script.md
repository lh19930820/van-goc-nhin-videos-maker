# Voice Test Script — Phase 4

* **Đoạn văn thử nghiệm cố định (giữ nguyên 100% giữa mọi lần thử)**:
  > *"Đôi khi, chúng ta nghĩ rằng im lặng là cách tốt nhất để giữ gìn một mối quan hệ. Nhưng có những điều, nếu cứ giữ mãi trong lòng, sẽ khiến khoảng cách giữa hai người ngày càng lớn. Một lời chia sẻ chân thành, đôi khi còn quý giá hơn hàng nghìn lời xin lỗi."*

* **Số lượng từ**: ~54 từ tiếng Việt.
* **Các file audio thực tế đã tạo thành công**:
  1. `edge-tts__vi-VN-HoaiMyNeural__rate-minus10.mp3` (`107,280` bytes, `17.88s`)
  2. `edge-tts__vi-VN-NamMinhNeural__default.mp3` (`96,048` bytes, `16.01s`)
* **Bản gặp lỗi**:
  * `edge-tts__vi-VN-HoaiMyNeural__default.mp3`: Gặp lỗi `ConnectionClosedBeforeAudio (close code 1006)` từ dịch vụ Edge TTS trong cả 2 lần thử nên đã xóa file 0-byte, không giữ file giả.
