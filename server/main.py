"""
Hinglish Transcriber — local FastAPI server
Runs on http://localhost:8765
"""

from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import uvicorn
import mlx_whisper

from transcriber import transcribe_audio, check_ollama, WHISPER_MODEL

app = FastAPI(title="Hinglish Transcriber", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],          # chrome-extension://* + localhost dev
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Health check ──────────────────────────────────────────────────────────────

@app.get("/health")
async def health():
    ollama_ok = await check_ollama()
    return {
        "status": "ok",
        "whisper_model": WHISPER_MODEL,
        "whisper_ready": True,
        "ollama_ready": ollama_ok,
        "ollama_model": "gemma3:12b",
    }


# ── Transcribe a full audio blob ──────────────────────────────────────────────

@app.post("/transcribe")
async def transcribe(file: UploadFile = File(...)):
    audio_bytes = await file.read()
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Empty audio file")

    result = await transcribe_audio(audio_bytes, mime_type=file.content_type or "audio/webm")
    return JSONResponse(result)


# ── Transcribe a streaming chunk (same endpoint, aliased for clarity) ─────────

@app.post("/transcribe/chunk")
async def transcribe_chunk(file: UploadFile = File(...)):
    return await transcribe(file)


if __name__ == "__main__":
    print("🎙  Hinglish Transcriber server starting on http://localhost:8765")
    print("    Make sure Ollama is running: ollama serve")
    print()
    uvicorn.run("main:app", host="127.0.0.1", port=8765, reload=False, log_level="warning")
