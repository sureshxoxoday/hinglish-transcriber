"""
Transcription pipeline:
  1. mlx-whisper  →  raw text (Apple Silicon Neural Engine)
  2. Ollama gemma3:12b  →  Hinglish-cleaned text
"""

import time
import tempfile
import os
import httpx
import mlx_whisper

OLLAMA_URL = "http://localhost:11434/api/generate"
OLLAMA_MODEL = "gemma3:12b"
WHISPER_MODEL = "mlx-community/whisper-large-v3-mlx"

SYSTEM_PROMPT = """You are a Hinglish transcription cleaner. Input is raw speech-to-text from Indian speakers who naturally mix Hindi and English (called Hinglish).

Your tasks:
1. Fix obvious speech-to-text errors knowing the speaker is Indian
2. Keep Hindi words in Roman script exactly as spoken — do NOT translate to English
3. Correct common Indian English/Hinglish patterns:
   - "take hi" / "tech hi" → "theek hai"
   - "archer" / "acha" → "achha"
   - "ya" / "yar" → "yaar"
   - "bus" (when meaning enough) → "bas"
   - "abbey" → "abhi"
   - "nahi" / "nahin" → "nahi"
   - "basically" / "actually" / "matlab" / "kal" / "abhi" → keep as-is
4. Add natural punctuation (commas, periods, question marks)
5. Fix capitalization
6. Return ONLY the cleaned transcript — no explanation, no commentary, no quotes"""

_whisper_loaded = False

def ensure_whisper():
    global _whisper_loaded
    if not _whisper_loaded:
        # Warm up the model on first call
        print("[transcriber] Loading Whisper model (first-time download may take a moment)…")
        _whisper_loaded = True


async def transcribe_audio(audio_bytes: bytes, mime_type: str = "audio/webm") -> dict:
    """
    Full pipeline: raw audio bytes → {raw, cleaned, language, duration_ms}
    """
    start = time.time()
    ensure_whisper()

    # Write audio to a temp file (mlx-whisper needs a file path)
    ext = ".webm" if "webm" in mime_type else ".wav"
    with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as f:
        f.write(audio_bytes)
        tmp_path = f.name

    try:
        # ── Step 1: Whisper ────────────────────────────────────────────────
        result = mlx_whisper.transcribe(
            tmp_path,
            path_or_hf_repo=WHISPER_MODEL,
            language=None,          # auto-detect (handles Hindi + English)
            word_timestamps=False,
            verbose=False,
            condition_on_previous_text=False,  # prevents hallucination loops
            no_speech_threshold=0.6,           # skip likely-silent segments
            compression_ratio_threshold=2.4,
        )
        raw_text = result.get("text", "").strip()
        language = result.get("language", "unknown")
        whisper_ms = int((time.time() - start) * 1000)

        # Reject if all segments are likely silence
        segments = result.get("segments", [])
        if segments and all(s.get("no_speech_prob", 0) > 0.6 for s in segments):
            print(f"[transcriber] all segments silent — skipping")
            return {"raw": "", "cleaned": "", "language": language, "duration_ms": whisper_ms}

        # Filter known Whisper hallucinations on silence
        HALLUCINATIONS = {
            "thank you.", "thanks for watching.", "thanks for watching",
            "thank you for watching.", "thank you for watching",
            "you", ".", " ", "uh", "um", "hmm",
            "subtitles by the amara.org community",
        }
        if raw_text.lower() in HALLUCINATIONS:
            print(f"[transcriber] hallucination filtered: {raw_text!r}")
            return {"raw": "", "cleaned": "", "language": language, "duration_ms": whisper_ms}

        if not raw_text:
            return {"raw": "", "cleaned": "", "language": language, "duration_ms": whisper_ms}

        # ── Step 2: Ollama Hinglish cleanup ───────────────────────────────
        cleaned_text = await ollama_clean(raw_text)
        total_ms = int((time.time() - start) * 1000)

        print(f"[transcriber] whisper={whisper_ms}ms total={total_ms}ms lang={language}")
        return {
            "raw": raw_text,
            "cleaned": cleaned_text,
            "language": language,
            "duration_ms": total_ms,
        }
    finally:
        os.unlink(tmp_path)


async def ollama_clean(raw_text: str) -> str:
    """Send raw transcript to Ollama for Hinglish post-processing."""
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(OLLAMA_URL, json={
                "model": OLLAMA_MODEL,
                "prompt": raw_text,
                "system": SYSTEM_PROMPT,
                "stream": False,
                "options": {
                    "temperature": 0.1,   # low temp = consistent cleanup
                    "num_predict": 512,
                },
            })
            resp.raise_for_status()
            data = resp.json()
            cleaned = data.get("response", "").strip()
            return cleaned if cleaned else raw_text
    except Exception as e:
        print(f"[transcriber] Ollama unavailable ({e}) — using raw Whisper output")
        return raw_text


async def check_ollama() -> bool:
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            r = await client.get("http://localhost:11434/api/tags")
            return r.status_code == 200
    except Exception:
        return False
