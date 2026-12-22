// Miu nói qua Anam (avatar mẫu 3, 20 tuổi): chat text như cũ, câu trả lời
// được nhân vật đọc thành tiếng kèm khớp miệng. Không dùng micro
// (disableInputAudio) — app.js gọi window.miuSpeak(replyText) sau mỗi câu.
// API key Anam nằm ở Cloudflare Worker (secret ANAM_API_KEY); app chỉ xin
// session token ngắn hạn qua endpoint POST <worker>/anam-session, kèm
// RELAY_TOKEN như chat text. SDK Anam nạp lười từ esm.sh khi bấm gọi.

const SDK_URL = "https://esm.sh/@anam-ai/js-sdk@4.31.0";
const MAX_CALL_MS = 3 * 60 * 1000; // gói Free Anam tối đa 3 phút/phiên
const DEFAULT_WORKER_URL = "https://miu-chat.nguyenhuuhanhlam.workers.dev";

// Chuẩn hóa địa chỉ Worker: thêm https:// nếu thiếu, bỏ đuôi /anam-session,
// và nếu dán nhầm địa chỉ app GitHub Pages (POST vào đó trả 405) thì dùng
// địa chỉ Worker mặc định.
function normalizeWorkerUrl(raw) {
  let v = String(raw || "").trim();
  if (!v) return "";
  if (!/^https?:\/\//i.test(v)) v = "https://" + v;
  try {
    const u = new URL(v);
    if (u.hostname.endsWith(".github.io")) return DEFAULT_WORKER_URL;
    if (u.hostname.endsWith(".workers.dev")) u.protocol = "https:";
    u.pathname = u.pathname.replace(/\/anam-session\/?$/, "").replace(/\/+$/, "");
    u.search = "";
    u.hash = "";
    return u.pathname === "/" ? u.origin : u.origin + u.pathname;
  } catch (e) {
    return v.replace(/\/+$/, "");
  }
}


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
  const saved = readSettings();
  const url = normalizeWorkerUrl(saved.url) || DEFAULT_WORKER_URL;
  const token = saved.token;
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
    throw new Error((data && data.error) || `Worker trả HTTP ${resp.status} (địa chỉ đang dùng: ${url})`);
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
    setStatus("Đang tải SDK và mở phiên Miu nói…");
    const { createClient } = await import(SDK_URL);
    client = createClient(sessionToken, { disableInputAudio: true });
    videoEl.hidden = false;
    videoEl.muted = false;
    videoEl.volume = 1;
    characterWrap.classList.add("is-calling");
    await client.streamToVideoElement("anamVideo");
    // Một số trình duyệt chặn tự phát có tiếng: thử phát lại ngay trong
    // chuỗi thao tác bấm nút, và báo rõ nếu video vẫn đứng yên ở poster.
    try { await videoEl.play(); } catch (e) { /* SDK có thể đã phát */ }
    startedAt = Date.now();
    callBtnLabel.textContent = "Tắt Miu nói";
    callBtn.classList.add("is-live");
    setStatus(videoEl.paused
      ? "Phiên đã mở nhưng trình duyệt chưa cho phát video/tiếng — bấm vào khung hình Miu một lần."
      : "Miu đang sẵn sàng · 00:00 · gõ tin nhắn, Miu sẽ đọc câu trả lời");
    timerId = setInterval(() => {
      if (Date.now() - startedAt >= MAX_CALL_MS) {
        stopCall("Đã hết 3 phút của gói Free — bấm Bật Miu nói để mở phiên mới.");
        return;
      }
      setStatus(videoEl.paused
        ? "Phiên đã mở nhưng trình duyệt chưa cho phát video/tiếng — bấm vào khung hình Miu một lần."
        : `Miu đang sẵn sàng · ${fmtElapsed()} · gõ tin nhắn, Miu sẽ đọc câu trả lời`);
    }, 1000);
  } catch (e) {
    await cleanup();
    const msg = String((e && e.message) || e);
    setStatus(`Chưa bật được Miu nói: ${msg}`);
  } finally {
    calling = false;
    callBtn.disabled = false;
    if (!client) callBtnLabel.textContent = "Bật Miu nói";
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
  callBtnLabel.textContent = "Bật Miu nói";
  setStatus(note || "Đã tắt Miu nói. Chat text vẫn dùng bình thường.");
}

// app.js gọi sau mỗi câu trả lời: nhân vật đọc đúng văn bản đó.
window.miuSpeak = async (text) => {
  if (!client || !text) return false;
  try {
    if (client.interruptPersona) client.interruptPersona();
    await client.talk(String(text).slice(0, 600));
    return true;
  } catch (e) {
    setStatus(`Miu chưa đọc được câu này: ${String((e && e.message) || e)}`);
    return false;
  }
};

videoEl.addEventListener("click", () => { if (client && videoEl.paused) videoEl.play().catch(() => {}); });
callBtn.addEventListener("click", () => {
  if (calling) return;
  if (client) stopCall();
  else startCall();
});
window.addEventListener("pagehide", () => { if (client) cleanup(); });
