// Cuộc gọi video trực tiếp với Miu qua Anam (avatar mẫu 3, 20 tuổi).
// API key Anam nằm ở Cloudflare Worker (secret ANAM_API_KEY); app chỉ xin
// session token ngắn hạn qua endpoint POST <worker>/anam-session, kèm
// RELAY_TOKEN như chat text. SDK Anam nạp lười từ esm.sh khi bấm gọi.

const SDK_URL = "https://esm.sh/@anam-ai/js-sdk@4.31.0";
const MAX_CALL_MS = 10 * 60 * 1000; // tự ngắt sau 10 phút để giữ hạn mức Free

const callBtn = document.getElementById("callBtn");
const callBtnLabel = document.getElementById("callBtnLabel");
const callStatus = document.getElementById("callStatus");
const videoEl = document.getElementById("anamVideo");
const characterWrap = document.getElementById("characterWrap");

let client = null;
let calling = false;
let startedAt = 0;
let timerId = null;

function setStatus(text) {
  callStatus.textContent = text;
}

function readSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem("miu-ai-settings") || "null");
    if (saved && typeof saved === "object") return saved;
  } catch (e) { /* cài đặt hỏng */ }
  return {};
}

function fmtElapsed() {
  const s = Math.floor((Date.now() - startedAt) / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

async function fetchSessionToken() {
  const { url, token } = readSettings();
  if (!url) {
    const details = document.querySelector(".ai-settings");
    if (details) details.open = true;
    throw new Error("Chưa nhập địa chỉ Worker ở mục Kết nối AI bên dưới khung chat.");
  }
  const resp = await fetch(`${url.replace(/\/+$/, "")}/anam-session`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: "{}",
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data || !data.sessionToken) {
    throw new Error((data && data.error) || `Worker trả HTTP ${resp.status}`);
  }
  return data.sessionToken;
}

async function startCall() {
  calling = true;
  callBtn.disabled = true;
  callBtnLabel.textContent = "Đang kết nối…";
  setStatus("Đang xin phiên Anam qua Worker…");
  try {
    const sessionToken = await fetchSessionToken();
    setStatus("Đang tải SDK và mở camera/micro…");
    const { createClient } = await import(SDK_URL);
    client = createClient(sessionToken);
    videoEl.hidden = false;
    characterWrap.classList.add("is-calling");
    await client.streamToVideoElement("anamVideo");
    startedAt = Date.now();
    callBtnLabel.textContent = "Kết thúc cuộc gọi";
    callBtn.classList.add("is-live");
    setStatus("Đang gọi · 00:00 · nói tiếng Việt với Miu nhé");
    timerId = setInterval(() => {
      if (Date.now() - startedAt >= MAX_CALL_MS) {
        stopCall("Đã tự ngắt sau 10 phút để giữ hạn mức Free.");
        return;
      }
      setStatus(`Đang gọi · ${fmtElapsed()} · nói tiếng Việt với Miu nhé`);
    }, 1000);
  } catch (e) {
    await cleanup();
    const msg = String((e && e.message) || e);
    setStatus(/permission|denied|NotAllowed/i.test(msg)
      ? "Trình duyệt chưa cấp quyền micro. Cho phép micro rồi bấm gọi lại."
      : `Chưa gọi được: ${msg}`);
  } finally {
    calling = false;
    callBtn.disabled = false;
    if (!client) callBtnLabel.textContent = "Gọi video với Miu";
  }
}

async function cleanup() {
  if (timerId) { clearInterval(timerId); timerId = null; }
  if (client) {
    try { await client.stopStreaming(); } catch (e) { /* đã ngắt */ }
    client = null;
  }
  videoEl.hidden = true;
  videoEl.srcObject = null;
  characterWrap.classList.remove("is-calling");
  callBtn.classList.remove("is-live");
}

async function stopCall(note) {
  callBtn.disabled = true;
  await cleanup();
  callBtn.disabled = false;
  callBtnLabel.textContent = "Gọi video với Miu";
  setStatus(note || "Đã kết thúc cuộc gọi.");
}

callBtn.addEventListener("click", () => {
  if (calling) return;
  if (client) stopCall();
  else startCall();
});
window.addEventListener("pagehide", () => { if (client) cleanup(); });
