import os
import subprocess
import sys
import tempfile

# Suppress HF symlink warnings on Windows
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")


def main() -> int:
    if len(sys.argv) < 4:
        print(
            "Usage: synthesize_vieneu.py <voice_name> <text> <output_mp3> [rate]",
            file=sys.stderr,
        )
        return 2

    voice_name = sys.argv[1].strip()
    text = sys.argv[2].strip()
    output_path = sys.argv[3].strip()
    rate_str = sys.argv[4].strip() if len(sys.argv) >= 5 else "+0%"

    if not voice_name or not text or not output_path:
        print("voice_name, text, and output_path must be non-empty", file=sys.stderr)
        return 2

    # Convert percentage rate (e.g. "+10%", "-5%") into ffmpeg atempo factor
    tempo = 1.0
    if rate_str.endswith("%"):
        try:
            pct = float(rate_str[:-1])
            tempo = max(0.5, min(2.0, 1.0 + pct / 100.0))
        except ValueError:
            tempo = 1.0

    from vieneu import Vieneu

    tts = Vieneu()
    audio = tts.infer(text=text, voice=voice_name)

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        tmp_wav = tmp.name

    try:
        tts.save(audio, tmp_wav)
        cmd = ["ffmpeg", "-y", "-i", tmp_wav]
        if abs(tempo - 1.0) > 0.01:
            cmd.extend(["-filter:a", f"atempo={tempo:.3f}"])
        cmd.extend(["-codec:a", "libmp3lame", "-q:a", "2", output_path])
        proc = subprocess.run(cmd, capture_output=True, text=True)
        if proc.returncode != 0:
            print(f"ffmpeg failed: {proc.stderr[-500:]}", file=sys.stderr)
            return 1
    finally:
        if os.path.exists(tmp_wav):
            try:
                os.remove(tmp_wav)
            except OSError:
                pass

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

