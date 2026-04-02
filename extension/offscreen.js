/**
 * Offscreen document — runs in a hidden page context (not a service worker).
 * Can use getUserMedia + MediaRecorder, which service workers cannot.
 *
 * Flow:
 *   background  →  START_CAPTURE  →  offscreen  (stream ID + server URL + chunk size)
 *   offscreen   →  getUserMedia   →  MediaRecorder  →  POST /transcribe/chunk
 *   offscreen   →  TRANSCRIPT_CHUNK  →  background  →  popup
 */

let mediaRecorder = null;
let stream = null;
let chunkIntervalMs = 5000;
let serverUrl = "http://localhost:8765";
let capturing = false;

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target !== "offscreen") return;

  if (msg.type === "START_CAPTURE") {
    serverUrl = msg.serverUrl || "http://localhost:8765";
    chunkIntervalMs = (msg.chunkSeconds || 5) * 1000;
    startCapture(msg.streamId)
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ error: e.message }));
    return true;
  }

  if (msg.type === "STOP_CAPTURE") {
    stopCapture();
    sendResponse({ ok: true });
  }
});

async function startCapture(streamId) {
  if (capturing) stopCapture();

  // Use the stream ID provided by tabCapture.getMediaStreamId
  stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: streamId,
      },
    },
    video: false,
  });

  capturing = true;
  setupRecorder(stream);
}

function setupRecorder(audioStream) {
  const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
    ? "audio/webm;codecs=opus"
    : "audio/webm";

  mediaRecorder = new MediaRecorder(audioStream, { mimeType });
  let chunks = [];

  mediaRecorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  mediaRecorder.onstop = () => {
    if (!chunks.length) return;
    const blob = new Blob(chunks, { type: mimeType });
    chunks = [];
    sendChunk(blob, mimeType);
  };

  const tick = () => {
    if (!capturing) return;
    if (mediaRecorder.state === "recording") mediaRecorder.stop();
    mediaRecorder.start();
    setTimeout(tick, chunkIntervalMs);
  };

  mediaRecorder.start();
  setTimeout(tick, chunkIntervalMs);
}

async function sendChunk(blob, mimeType) {
  try {
    const ext = mimeType.includes("webm") ? "webm" : "wav";
    const form = new FormData();
    form.append("file", blob, `chunk.${ext}`);

    const res = await fetch(`${serverUrl}/transcribe/chunk`, {
      method: "POST",
      body: form,
    });

    if (!res.ok) throw new Error(`Server ${res.status}`);
    const data = await res.json();

    if (data.raw?.trim()) {
      chrome.runtime.sendMessage({ type: "TRANSCRIPT_CHUNK", payload: data });
    }
  } catch (err) {
    chrome.runtime.sendMessage({ type: "SERVER_ERROR", message: `Server unreachable: ${err.message}` });
  }
}

function stopCapture() {
  capturing = false;
  if (mediaRecorder && mediaRecorder.state !== "inactive") mediaRecorder.stop();
  mediaRecorder = null;
  if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
}
