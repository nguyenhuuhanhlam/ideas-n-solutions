// Relay Edge-TTS cho ChineseRead — chạy trên Cloudflare Workers (gói miễn phí).
//
// App gửi POST { "text": "...", "voice": "zh-CN-XiaoxiaoNeural" }
// kèm header Authorization: Bearer <RELAY_TOKEN>.
// Worker gọi dịch vụ Read Aloud của Microsoft Edge qua WebSocket
// (giả lập header của Edge — trình duyệt thường không đặt được các header này)
// rồi trả MP3 về cho app.
//
// Cài đặt: xem README.md cùng thư mục. Biến môi trường cần đặt:
//   RELAY_TOKEN — chuỗi bí mật tự chọn, dán cùng giá trị vào app.
//
// Lưu ý bảo trì: đây là giao diện không chính thức của Microsoft.
// Nếu một ngày relay trả 403 hàng loạt, hãy đối chiếu CHROMIUM_FULL_VERSION
// và thuật toán token với bản mới nhất của thư viện rany2/edge-tts.

const TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const CHROMIUM_FULL_VERSION = "143.0.3650.75";
const SEC_MS_GEC_VERSION = `2-${CHROMIUM_FULL_VERSION}`;
const WSS_HOST = "speech.platform.bing.com";
const WSS_PATH = "/consumer/speech/synthesize/readaloud/edge/v1";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

/* ---------- Token Sec-MS-GEC v2 (port từ rany2/edge-tts drm.py) ---------- */

const CS64_COEFFICIENTS = [
  [0xe82e91b1, 0xb32700d0], [0x44de24c6, 0x88dff51d], [0x3beb65bc, 0x29514038],
  [0xc89c5933, 0xb328cbdf], [0x8d1ec211, 0xd405b4d5], [0x314ef5d5, 0x26e55f3c],
  [0xe92491b1, 0x607801c6], [0xf0a5b9d5, 0x82b2c1fb], [0x06064cf3, 0xfa51a3da],
  [0xda79fa60, 0x207cc464], [0xbed20560, 0x3c3c74f3], [0x89f9c9f8, 0xd2d14b61],
  [0x35fa38c6, 0xbb04a2c1], [0xcb49e3c6, 0xc5626167],
];
const rol16 = (x) => ((x << 16) | (x >>> 16)) >>> 0;
const mul = Math.imul;

function cs64Digest(data, digest) {
  const dv = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
  const keyA = (dv.getUint32(0, true) | 1) >>> 0;
  const keyB = (dv.getUint32(4, true) | 1) >>> 0;
  const factors = [mul(keyA, 0x82893933) >>> 0, mul(keyB, 0x82893933) >>> 0];
  const terms = CS64_COEFFICIENTS.map(([coef], i) => mul(coef, factors[i % 2]) >>> 0);
  const offsets = CS64_COEFFICIENTS.map(([, off]) => off >>> 0);

  // _words_le4_even(b"\x00" + data)
  const paddedLen = Math.ceil((data.length + 1) / 4) * 4;
  const padded = new Uint8Array(paddedLen);
  padded.set(data, 1);
  const pdv = new DataView(padded.buffer);
  let wordCount = paddedLen / 4;
  if (wordCount % 2) wordCount += 1;
  for (let i = 0; i < wordCount; i++) {
    const word = i * 4 < paddedLen ? pdv.getUint32(i * 4, true) : 0;
    let term = mul(word, i % 2 === 0 ? keyA : keyB);
    let offset = mul(rol16(word), i % 2 === 0 ? 0xef0569fb : 0xc31713db);
    if (i === 0) {
      term = (term + mul(0xf2f90b1a, factors[0])) >>> 0;
      offset = (offset + 0x0b1a0000) >>> 0;
    }
    terms.push(term >>> 0);
    offsets.push(offset >>> 0);
  }

  let swapAcc = 0, swapLast = 0, state = 0, acc = 0;
  for (let i = 0; i < terms.length; i += 2) {
    const x = terms[i], y = terms[i + 1];
    let t = rol16((offsets[i] + x) >>> 0);
    let q = mul(t, 0x76f50f34);
    swapAcc = (swapAcc + ((mul(rol16(q), 0xc3efeA97) + q) >>> 0)) >>> 0;
    t = rol16((offsets[i + 1] + y) >>> 0);
    q = mul(t, 0x1881ce3c);
    swapLast = (mul(rol16(q), 0x35bd1ec9) + q) >>> 0;
    swapAcc = (swapAcc + swapLast) >>> 0;

    state = (mul(state, keyA) + x) >>> 0;
    state = mul(rol16(state), 0xcf98b111) >>> 0;
    state = mul(rol16(state), 0x87085b9f) >>> 0;
    state = mul(rol16(state), 0x12ceb96d) >>> 0;
    state = mul(rol16(state), 0x257e1d83) >>> 0;
    acc = (acc + state) >>> 0;
    t = (mul(state, keyB) + y) >>> 0;
    t = mul(rol16(t), 0xa27416f5) >>> 0;
    t = mul(rol16(t), 0xd38396ff) >>> 0;
    state = mul(rol16(mul(rol16(t), 0x7c932b89) >>> 0), 0xbfa49f69) >>> 0;
    acc = (acc + state) >>> 0;
  }
  const out = new Uint8Array(8);
  const odv = new DataView(out.buffer);
  odv.setUint32(0, (swapLast ^ state) >>> 0, true);
  odv.setUint32(4, (swapAcc ^ acc) >>> 0, true);
  return out;
}

const toHexUpper = (bytes) =>
  [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();

async function generateSecMsGecV2(unixSeconds = Date.now() / 1000) {
  const epochSeconds = BigInt(Math.floor(unixSeconds)) + 11644473600n;
  const rounded = epochSeconds - (epochSeconds % 300n);
  const ticks = rounded * 10000000n;
  const data = new TextEncoder().encode(`${ticks}${TRUSTED_CLIENT_TOKEN}`);
  // SHA-256 của tiền tố cố định 57 byte + data (đúng như _sha256_digest bên Python).
  const prefix = new TextEncoder().encode(
    "Copyright (C) Microsoft Corporation. All rights reserved."
  );
  const buf = new Uint8Array(prefix.length + data.length);
  buf.set(prefix, 0);
  buf.set(data, prefix.length);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
  return `${toHexUpper(cs64Digest(data, digest))}-${toHexUpper(digest)}`;
}

/* ---------- Gọi dịch vụ Edge TTS ---------- */

function escapeXml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function dateToString() {
  const d = new Date();
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const p = (n) => String(n).padStart(2, "0");
  return `${days[d.getUTCDay()]} ${months[d.getUTCMonth()]} ${p(d.getUTCDate())} ${d.getUTCFullYear()} ` +
    `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} GMT+0000 (Coordinated Universal Time)`;
}

const uuidHex = () => crypto.randomUUID().replace(/-/g, "");
const muid = () =>
  [...crypto.getRandomValues(new Uint8Array(16))]
    .map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();

async function synthesize(text, voice) {
  const token = await generateSecMsGecV2();
  const url =
    `https://${WSS_HOST}${WSS_PATH}?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}` +
    `&ConnectionId=${uuidHex()}&Sec-MS-GEC=${token}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}`;
  const major = CHROMIUM_FULL_VERSION.split(".")[0];
  const resp = await fetch(url, {
    headers: {
      Upgrade: "websocket",
      Origin: "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold",
      "User-Agent":
        `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ` +
        `(KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36 Edg/${major}.0.0.0`,
      "Accept-Encoding": "gzip, deflate, br, zstd",
      "Accept-Language": "en-US,en;q=0.9",
      Pragma: "no-cache",
      "Cache-Control": "no-cache",
      Cookie: `muid=${muid()};`,
    },
  });
  const ws = resp.webSocket;
  if (!ws) throw new Error(`Microsoft từ chối kết nối (HTTP ${resp.status})`);
  ws.accept();
  ws.binaryType = "arraybuffer";

  const chunks = [];
  const done = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Hết thời gian chờ Microsoft")), 30000);
    ws.addEventListener("message", (event) => {
      if (typeof event.data === "string") {
        if (event.data.includes("Path:turn.end")) {
          clearTimeout(timer);
          resolve();
        }
        return;
      }
      const buf = new Uint8Array(event.data);
      if (buf.length < 2) return;
      const headerLen = (buf[0] << 8) | buf[1];
      const header = new TextDecoder().decode(buf.slice(2, 2 + headerLen));
      if (header.includes("Path:audio")) chunks.push(buf.slice(2 + headerLen));
    });
    ws.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error("Lỗi WebSocket tới Microsoft"));
    });
    ws.addEventListener("close", () => {
      clearTimeout(timer);
      resolve(); // đóng sau turn.end là bình thường; thiếu audio sẽ bị bắt ở dưới
    });
  });

  ws.send(
    `X-Timestamp:${dateToString()}\r\n` +
    "Content-Type:application/json; charset=utf-8\r\n" +
    "Path:speech.config\r\n\r\n" +
    '{"context":{"synthesis":{"audio":{"metadataoptions":{' +
    '"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"true"},' +
    '"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n'
  );
  const ssml =
    "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>" +
    `<voice name='${voice}'><prosody pitch='+0Hz' rate='+0%' volume='+0%'>` +
    `${escapeXml(text)}</prosody></voice></speak>`;
  ws.send(
    `X-RequestId:${uuidHex()}\r\n` +
    "Content-Type:application/ssml+xml\r\n" +
    `X-Timestamp:${dateToString()}Z\r\n` +
    `Path:ssml\r\n\r\n${ssml}`
  );

  await done;
  try { ws.close(); } catch (e) { /* đã đóng */ }
  const total = chunks.reduce((n, c) => n + c.length, 0);
  if (!total) throw new Error("Microsoft không trả audio nào");
  const mp3 = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) { mp3.set(c, offset); offset += c.length; }
  return mp3;
}

/* ---------- HTTP handler ---------- */

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
    if (request.method !== "POST") {
      return new Response("Relay Edge-TTS cho ChineseRead. Gửi POST {text, voice}.", {
        headers: { ...CORS, "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    if (env.RELAY_TOKEN) {
      const auth = request.headers.get("Authorization") || "";
      if (auth !== `Bearer ${env.RELAY_TOKEN}`) {
        return new Response("Sai token", { status: 401, headers: CORS });
      }
    }
    let body;
    try { body = await request.json(); } catch (e) {
      return new Response("Body không phải JSON", { status: 400, headers: CORS });
    }
    const text = String(body.text || "").trim().slice(0, 1000);
    const voice = String(body.voice || "zh-CN-XiaoxiaoNeural");
    if (!text) return new Response("Thiếu text", { status: 400, headers: CORS });
    if (!/^[a-z]{2}-[A-Z]{2}-[A-Za-z]+Neural$/.test(voice)) {
      return new Response("Tên giọng không hợp lệ", { status: 400, headers: CORS });
    }
    try {
      const mp3 = await synthesize(text, voice);
      return new Response(mp3, {
        headers: { ...CORS, "Content-Type": "audio/mpeg", "Cache-Control": "no-store" },
      });
    } catch (e) {
      return new Response(`Lỗi sinh tiếng: ${e.message}`, { status: 502, headers: CORS });
    }
  },
};
