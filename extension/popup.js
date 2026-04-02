/**
 * Popup controller
 * - Manages UI state (idle / recording / processing)
 * - Communicates with background.js via chrome.runtime.sendMessage
 * - Renders transcript entries
 */

// ── DOM refs ──────────────────────────────────────────────────────────────────
const btnRecord    = document.getElementById("btnRecord");
const btnIcon      = document.getElementById("btnIcon");
const btnLabel     = document.getElementById("btnLabel");
const btnSettings  = document.getElementById("btnSettings");
const btnCopy      = document.getElementById("btnCopy");
const btnClear     = document.getElementById("btnClear");
const settingsPanel = document.getElementById("settingsPanel");
const statusDot    = document.getElementById("statusDot");
const statusText   = document.getElementById("statusText");
const statusPill   = document.getElementById("statusPill");
const transcriptWrap = document.getElementById("transcriptWrap");
const emptyState   = document.getElementById("emptyState");
const wordCountEl  = document.getElementById("wordCount");
const serverUrlInput = document.getElementById("serverUrl");
const chunkSizeSelect = document.getElementById("chunkSize");
const serverStatusEl = document.getElementById("serverStatus");
const errorToast   = document.getElementById("errorToast");

// ── State ─────────────────────────────────────────────────────────────────────
let isCapturing = false;
let entries = [];        // { id, timestamp, raw, cleaned, language, processing }
let wordCount = 0;
let errorTimer = null;

// ── Init ──────────────────────────────────────────────────────────────────────
(async function init() {
  // Load saved settings
  const saved = await chrome.storage.local.get(["serverUrl", "chunkSize"]);
  if (saved.serverUrl) serverUrlInput.value = saved.serverUrl;
  if (saved.chunkSize) chunkSizeSelect.value = saved.chunkSize;

  // Restore any transcript from storage (persists across popup open/close)
  const { transcript } = await chrome.storage.local.get("transcript");
  if (transcript?.length) {
    entries = transcript;
    entries.forEach(renderEntry);
    updateWordCount();
    hideEmpty();
  }

  // Check if already capturing (popup was closed and reopened)
  chrome.runtime.sendMessage({ type: "GET_STATUS" }, (res) => {
    if (res?.isCapturing) setRecordingState(true);
  });

  // Check server health
  checkServer();
})();

// ── Server health ─────────────────────────────────────────────────────────────
function checkServer() {
  const url = serverUrlInput.value || "http://localhost:8765";
  chrome.runtime.sendMessage({ type: "CHECK_SERVER", serverUrl: url }, (res) => {
    if (res?.ok) {
      const whisper = res.whisper_ready ? "✓ Whisper" : "⚠ Whisper";
      const ollama  = res.ollama_ready  ? "✓ Ollama"  : "⚠ Ollama (cleanup disabled)";
      serverStatusEl.textContent = `${whisper} · ${ollama}`;
      serverStatusEl.className = "server-status ok";
      setStatus("ready", "Ready");
    } else {
      serverStatusEl.textContent = "Server offline — run start.sh in the server folder";
      serverStatusEl.className = "server-status err";
      setStatus("idle", "Server offline");
    }
  });
}

// ── Settings panel toggle ─────────────────────────────────────────────────────
btnSettings.addEventListener("click", () => {
  const open = settingsPanel.classList.toggle("open");
  btnSettings.classList.toggle("active", open);
  if (open) checkServer();
});

serverUrlInput.addEventListener("change", () => {
  chrome.storage.local.set({ serverUrl: serverUrlInput.value });
  checkServer();
});

chunkSizeSelect.addEventListener("change", () => {
  chrome.storage.local.set({ chunkSize: chunkSizeSelect.value });
});

// ── Record button ─────────────────────────────────────────────────────────────
btnRecord.addEventListener("click", async () => {
  if (isCapturing) {
    stopCapture();
  } else {
    await startCapture();
  }
});

async function startCapture() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return showError("No active tab found.");

  btnRecord.disabled = true;
  btnLabel.textContent = "Starting…";

  chrome.runtime.sendMessage({
    type: "START_CAPTURE",
    tabId: tab.id,
    chunkSeconds: parseInt(chunkSizeSelect.value),
  }, (res) => {
    btnRecord.disabled = false;
    if (res?.error) {
      showError(res.error);
      setStatus("idle", "Error");
    } else {
      setRecordingState(true);
    }
  });
}

function stopCapture() {
  chrome.runtime.sendMessage({ type: "STOP_CAPTURE" });
  setRecordingState(false);
}

// ── Incoming transcript chunks from background ────────────────────────────────
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "TRANSCRIPT_CHUNK") {
    addEntry(msg.payload);
  }
  if (msg.type === "SERVER_ERROR") {
    showError(msg.message);
  }
});

// ── Entry management ──────────────────────────────────────────────────────────
function addEntry(payload) {
  const entry = {
    id: Date.now(),
    timestamp: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
    raw: payload.raw || "",
    cleaned: payload.cleaned || payload.raw || "",
    language: payload.language || "hi-en",
    processing: false,
  };

  entries.push(entry);
  renderEntry(entry);
  updateWordCount();
  hideEmpty();
  scrollToBottom();

  // Persist transcript
  chrome.storage.local.set({ transcript: entries.slice(-100) }); // keep last 100
}

function renderEntry(entry) {
  // Remove old element if re-rendering
  const existing = document.getElementById(`entry-${entry.id}`);
  if (existing) existing.remove();

  const el = document.createElement("div");
  el.className = `entry${entry.processing ? " processing" : ""}`;
  el.id = `entry-${entry.id}`;

  const langLabel = entry.processing
    ? `<span class="entry-lang processing"><span class="spinner"></span>processing</span>`
    : `<span class="entry-lang">${entry.language}</span>`;

  el.innerHTML = `
    <div class="entry-meta">
      <span class="entry-time">${entry.timestamp}</span>
      ${langLabel}
    </div>
    <div class="entry-cleaned">${escHtml(entry.cleaned)}</div>
    ${entry.raw && entry.raw !== entry.cleaned
      ? `<div class="entry-raw">→ ${escHtml(entry.raw)}</div>`
      : ""}
  `;

  transcriptWrap.appendChild(el);
}

function updateWordCount() {
  const allText = entries.map((e) => e.cleaned).join(" ");
  wordCount = allText.split(/\s+/).filter(Boolean).length;
  wordCountEl.textContent = `${wordCount} word${wordCount !== 1 ? "s" : ""}`;
}

function scrollToBottom() {
  transcriptWrap.scrollTop = transcriptWrap.scrollHeight;
}

function hideEmpty() {
  if (emptyState) emptyState.style.display = "none";
}

// ── Copy all ──────────────────────────────────────────────────────────────────
btnCopy.addEventListener("click", () => {
  const text = entries
    .map((e) => `[${e.timestamp}] ${e.cleaned}`)
    .join("\n\n");
  navigator.clipboard.writeText(text).then(() => {
    const orig = btnCopy.textContent;
    btnCopy.textContent = "Copied!";
    setTimeout(() => (btnCopy.textContent = orig), 1500);
  });
});

// ── Clear ─────────────────────────────────────────────────────────────────────
btnClear.addEventListener("click", () => {
  entries = [];
  wordCount = 0;
  wordCountEl.textContent = "0 words";
  transcriptWrap.innerHTML = "";
  transcriptWrap.appendChild(emptyState);
  emptyState.style.display = "";
  chrome.storage.local.remove("transcript");
});

// ── UI state helpers ──────────────────────────────────────────────────────────
function setRecordingState(recording) {
  isCapturing = recording;
  btnRecord.className = `btn-record${recording ? " recording" : ""}`;
  btnIcon.textContent = recording ? "⏹" : "▶";
  btnLabel.textContent = recording ? "Stop Transcribing" : "Start Transcribing";
  setStatus(recording ? "recording" : "ready", recording ? "Recording" : "Ready");
}

function setStatus(state, label) {
  statusDot.className = `status-dot ${state}`;
  statusText.textContent = label;
}

function showError(msg) {
  errorToast.textContent = msg;
  errorToast.style.display = "block";
  if (errorTimer) clearTimeout(errorTimer);
  errorTimer = setTimeout(() => { errorToast.style.display = "none"; }, 5000);
}

function escHtml(str) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
