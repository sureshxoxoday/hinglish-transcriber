# 🎙️ Baat Karo — Hinglish Live Transcriber

Real-time meeting transcription for Indian teams. Handles natural Hinglish (Hindi+English code-switching). Runs 100% on your machine — no cloud APIs, no data leaves your device.

![Chrome Extension](https://img.shields.io/badge/Chrome-Extension%20MV3-4285F4?style=flat&logo=googlechrome&logoColor=white)
![Python](https://img.shields.io/badge/Python-3776AB?style=flat&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat&logo=fastapi&logoColor=white)
![Apple Silicon](https://img.shields.io/badge/Apple%20Silicon-optimised-000000?style=flat&logo=apple&logoColor=white)

---

## Architecture

```
┌─────────────────────────────────────────────────────┐
│              Chrome Extension (MV3)                  │
│                                                      │
│  ┌──────────────┐      ┌─────────────────────────┐  │
│  │  background  │      │    offscreen.js          │  │
│  │  service     │─────▶│  getUserMedia()          │  │
│  │  worker      │      │  MediaRecorder           │  │
│  │              │      │  → POST /transcribe      │  │
│  └──────────────┘      └─────────────────────────┘  │
│         │ getMediaStreamId()                         │
│         ▼                                            │
│  ┌──────────────┐                                    │
│  │   popup.js   │  ← TRANSCRIPT_CHUNK events         │
│  └──────────────┘                                    │
└─────────────────────────────────────────────────────┘
                    │ HTTP chunked audio (webm/opus)
        ┌───────────▼────────────┐
        │   FastAPI Server       │
        │   localhost:8765       │
        ├────────────────────────┤
        │  mlx-whisper           │  ← Apple Silicon Neural Engine
        │  (whisper-large-v3)    │     sub-2s transcription
        ├────────────────────────┤
        │  Ollama gemma3:12b     │  ← Local LLM, Hinglish cleanup
        └────────────────────────┘
```

### Key Technical Decisions

**MV3 offscreen document pattern** — Chrome MV3 service workers cannot call `getUserMedia()` or use `MediaRecorder`. Solution: `chrome.tabCapture.getMediaStreamId()` in the background worker passes a stream ID to an offscreen document, which calls `getUserMedia({ chromeMediaSource: 'tab', chromeMediaSourceId: streamId })` and handles recording/chunking entirely within the offscreen context.

**Local-first ML** — mlx-whisper runs on Apple Silicon's Neural Engine (not CPU/GPU), achieving near-realtime ASR with minimal battery impact. Ollama runs gemma3:12b fully locally for Hinglish post-processing.

**Hinglish post-processing** — Raw Whisper output frequently misrecognises Indian English phonetics. A system-prompted LLM pass corrects these while preserving Hindi words in Roman script as-spoken (not translated to English).

**Hallucination filtering** — Whisper hallucinates "Thank you." on silent audio. Fixed via `condition_on_previous_text=False`, `no_speech_threshold=0.6`, segment-level `no_speech_prob` check, and a blocklist of known silent-audio hallucinations.

---

## Tech Stack

| Component | Technology |
|---|---|
| Browser Extension | Chrome MV3, Offscreen Document API |
| Audio Capture | `chrome.tabCapture.getMediaStreamId` + MediaRecorder |
| Transcription | mlx-whisper (whisper-large-v3-mlx, Apple Silicon) |
| LLM Post-processing | Ollama gemma3:12b |
| Server | FastAPI (Python) |

---

## Requirements

- macOS with Apple Silicon (M1/M2/M3/M4/M5)
- Python 3.9+
- [Ollama](https://ollama.com) with `gemma3:12b` pulled
- ffmpeg (`brew install ffmpeg`)

---

## Setup

### 1. Start the local server

```bash
cd server
python -m venv .venv
source .venv/bin/activate
pip install fastapi uvicorn mlx-whisper httpx python-multipart
uvicorn main:app --host 0.0.0.0 --port 8765
```

### 2. Pull the Ollama model (one-time, ~8GB)

```bash
ollama pull gemma3:12b
```

### 3. Load the Chrome extension

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked** → select the `extension/` folder
4. Pin **Baat Karo** to your toolbar

---

## Usage

1. Join your Teams / Meet / Zoom meeting in a browser tab
2. Click the 🎙 Baat Karo icon
3. Click **Start Transcribing**
4. Transcript appears live — white text (cleaned Hinglish) + grey text (raw Whisper)
5. Click **Copy all** to export

---

## Settings

| Setting | Default | Notes |
|---|---|---|
| Server URL | http://localhost:8765 | Change if running server remotely |
| Chunk size | 5 seconds | Larger = more accurate, smaller = faster |

---

## Project Structure

```
hinglish-transcriber/
├── extension/
│   ├── manifest.json       # MV3, offscreen permission
│   ├── background.js       # getMediaStreamId + offscreen orchestration
│   ├── offscreen.html      # Offscreen document host
│   ├── offscreen.js        # getUserMedia + MediaRecorder + POST chunks
│   └── popup.js            # UI + transcript display
└── server/
    ├── main.py             # FastAPI endpoints (/transcribe, /health)
    └── transcriber.py      # mlx-whisper + Ollama pipeline
```
