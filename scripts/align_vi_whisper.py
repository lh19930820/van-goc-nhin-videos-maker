import json
import sys
from faster_whisper import WhisperModel


def main() -> None:
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Usage: align_vi_whisper.py <audio_path> [model_size] [initial_prompt]"}))
        sys.exit(2)

    audio_path = sys.argv[1]
    model_size = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] else "small"
    initial_prompt = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] else None

    model = WhisperModel(model_size, device="cpu", compute_type="int8")
    segments_iter, info = model.transcribe(
        audio_path,
        language="vi",
        word_timestamps=True,
        vad_filter=False,
        condition_on_previous_text=False,
        no_speech_threshold=0.95,
        initial_prompt=initial_prompt,
    )

    segments = []
    for idx, seg in enumerate(segments_iter):
        words = []
        if seg.words:
            for w in seg.words:
                word_text = w.word.strip()
                if not word_text:
                    continue
                start_t = max(0.0, float(w.start))
                end_t = max(start_t + 0.01, float(w.end))
                words.append(
                    {
                        "word": word_text,
                        "startTime": round(start_t, 3),
                        "endTime": round(end_t, 3),
                        "confidence": round(float(w.probability), 4),
                    }
                )

        seg_start = max(0.0, float(seg.start))
        seg_end = max(seg_start + 0.02, float(seg.end))
        segments.append(
            {
                "segmentIndex": idx,
                "text": seg.text.strip(),
                "startTime": round(seg_start, 3),
                "endTime": round(seg_end, 3),
                "words": words,
            }
        )

    print(
        json.dumps(
            {
                "model": f"faster-whisper-{model_size}",
                "language": info.language,
                "languageProbability": round(float(info.language_probability), 4),
                "duration": round(float(info.duration), 3),
                "segments": segments,
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
