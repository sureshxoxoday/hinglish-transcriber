/**
 * Content script — runs on Teams/Meet/Zoom pages.
 * Shows a small non-intrusive banner when capture is active.
 */

let banner = null;

function createBanner() {
  if (banner) return;
  banner = document.createElement("div");
  banner.id = "baat-karo-banner";
  banner.innerHTML = `
    <span style="width:8px;height:8px;border-radius:50%;background:#FF3B5C;
      box-shadow:0 0 8px #FF3B5C;animation:bk-pulse 1.2s infinite;flex-shrink:0;"></span>
    <span style="font-family:-apple-system,sans-serif;font-size:12px;font-weight:600;
      color:#fff;letter-spacing:0.2px;">Baat Karo — transcribing</span>
  `;
  Object.assign(banner.style, {
    position: "fixed",
    bottom: "20px",
    right: "20px",
    zIndex: "999999",
    background: "rgba(10,10,20,0.92)",
    border: "1px solid rgba(255,59,92,0.4)",
    borderRadius: "20px",
    padding: "6px 14px 6px 10px",
    display: "flex",
    alignItems: "center",
    gap: "8px",
    backdropFilter: "blur(8px)",
    boxShadow: "0 4px 20px rgba(0,0,0,0.4)",
  });

  const style = document.createElement("style");
  style.textContent = `
    @keyframes bk-pulse {
      0%,100%{opacity:1;transform:scale(1)}
      50%{opacity:0.4;transform:scale(0.8)}
    }
  `;
  document.head.appendChild(style);
  document.body.appendChild(banner);
}

function removeBanner() {
  if (banner) {
    banner.remove();
    banner = null;
  }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "CAPTURE_STARTED") createBanner();
  if (msg.type === "CAPTURE_STOPPED") removeBanner();
});
