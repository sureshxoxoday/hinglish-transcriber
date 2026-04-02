#!/bin/bash
set -e

DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

echo ""
echo "🎙  Hinglish Transcriber — Local Setup"
echo "────────────────────────────────────────"

# ── Python venv ───────────────────────────────────────────────────────────────
if [ ! -d ".venv" ]; then
  echo "▸ Creating Python virtual environment…"
  python3 -m venv .venv
fi

source .venv/bin/activate
echo "▸ Installing Python dependencies…"
pip install -q -r requirements.txt

# ── Ollama model ──────────────────────────────────────────────────────────────
if ! command -v ollama &>/dev/null; then
  echo ""
  echo "⚠️  Ollama not found. Install it first:"
  echo "   brew install ollama"
  echo "   Then run: ollama serve  (in a separate terminal)"
  echo ""
else
  echo "▸ Checking Ollama is running…"
  if ! curl -s http://localhost:11434/api/tags >/dev/null 2>&1; then
    echo "  Starting Ollama in background…"
    ollama serve &>/tmp/ollama.log &
    sleep 3
  fi

  echo "▸ Pulling gemma3:12b (skip if already downloaded)…"
  ollama pull gemma3:12b
fi

# ── Start server ──────────────────────────────────────────────────────────────
echo ""
echo "✅  Starting server on http://localhost:8765"
echo "   Keep this terminal open while using the extension."
echo ""
python main.py
