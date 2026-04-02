/**
 * Background service worker (MV3)
 * - Uses chrome.tabCapture.getMediaStreamId() (works in service workers)
 * - Delegates actual getUserMedia + MediaRecorder to the offscreen document
 * - Relays TRANSCRIPT_CHUNK / SERVER_ERROR from offscreen back to popup
 */

const SERVER = "http://localhost:8765";
let isCapturing = false;
let activeTabId = null;
let chunkSeconds = 5;
let serverUrl = SERVER;

// ── Message bus from popup + offscreen ───────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "START_CAPTURE") {
    chunkSeconds = msg.chunkSeconds || 5;
    serverUrl = msg.serverUrl || SERVER;
    startCapture(msg.tabId)
      .then(sendResponse)
      .catch((e) => sendResponse({ error: e.message }));
    return true; // async
  }

  if (msg.type === "STOP_CAPTURE") {
    stopCapture().then(() => sendResponse({ ok: true }));
    return true;
  }

  if (msg.type === "GET_STATUS") {
    sendResponse({ isCapturing, activeTabId });
    return true;
  }

  if (msg.type === "CHECK_SERVER") {
    fetch(`${serverUrl}/health`)
      .then((r) => r.json())
      .then((data) => sendResponse({ ok: true, ...data }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  // Relay messages from offscreen → popup
  if (msg.type === "TRANSCRIPT_CHUNK" || msg.type === "SERVER_ERROR") {
    chrome.runtime.sendMessage(msg).catch(() => {});
    return false;
  }
});

// ── Capture logic ─────────────────────────────────────────────────────────────

async function startCapture(tabId) {
  if (isCapturing) await stopCapture();

  const streamId = await getStreamId(tabId);

  await ensureOffscreen();

  await new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(
      { target: "offscreen", type: "START_CAPTURE", streamId, chunkSeconds, serverUrl },
      (resp) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (resp?.error) return reject(new Error(resp.error));
        resolve();
      }
    );
  });

  isCapturing = true;
  activeTabId = tabId;

  chrome.tabs.sendMessage(tabId, { type: "CAPTURE_STARTED" }).catch(() => {});

  return { ok: true };
}

async function stopCapture() {
  isCapturing = false;

  await new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { target: "offscreen", type: "STOP_CAPTURE" },
      () => resolve()
    );
  });

  if (activeTabId) {
    chrome.tabs.sendMessage(activeTabId, { type: "CAPTURE_STOPPED" }).catch(() => {});
    activeTabId = null;
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function getStreamId(tabId) {
  return new Promise((resolve, reject) => {
    chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }, (streamId) => {
      if (chrome.runtime.lastError || !streamId) {
        return reject(new Error(chrome.runtime.lastError?.message || "getMediaStreamId failed"));
      }
      resolve(streamId);
    });
  });
}

async function ensureOffscreen() {
  const existing = await chrome.offscreen.hasDocument().catch(() => false);
  if (existing) return;
  await chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: ["USER_MEDIA"],
    justification: "Capture tab audio stream for Hinglish transcription",
  });
}

// Clean up if the captured tab is closed
chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === activeTabId) stopCapture();
});
