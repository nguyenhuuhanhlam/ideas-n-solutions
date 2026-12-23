/* Terminal Whisper — chat P2P, không máy chủ lưu trữ.
   - Hai máy nối thẳng bằng WebRTC qua Trystero (vendor/trystero.mjs):
     relay Nostr công cộng chỉ làm khâu bắt tay, tin nhắn đi thẳng 2 máy.
   - Mạng chặn nối thẳng (NAT/tường lửa): tự chuyển sang relay Nostr —
     gói tin mã hóa AES-GCM bằng mật khẩu phòng, relay chỉ thấy bản mã,
     sự kiện ephemeral không lưu trữ. Chạy song song cả hai đường,
     trùng lặp tự loại theo mã tin nhắn.
   - Link phòng: ?room=<mã>#<mật khẩu> — mật khẩu sau dấu # không gửi
     lên máy chủ nào; ai có đủ link mới vào được.
   - Dữ liệu phiên nằm ở cả hai máy (RAM + sessionStorage): tải lại trang
     không mất, đóng tab là mất, nút Kết thúc phiên hủy ở cả hai máy.
   - ?demo=1: chat giữa các tab cùng trình duyệt (BroadcastChannel) để
     thử giao diện trên một máy.
   - Tóm tắt nhanh / AI Gemini, bảng quyết định, xuất JSON/Markdown. */

import { joinRoom } from "./vendor/trystero.mjs";

const STATUSES = ["Agreed", "Discussing", "Unresolved"];
const STATUS_ALIAS = { "Đã thống nhất": "Agreed", "Đang thảo luận": "Discussing",
  "Chưa thống nhất": "Unresolved" };
const normStatus = (v) => STATUS_ALIAS[v] || (STATUSES.includes(v) ? v : "Discussing");
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const params = new URLSearchParams(location.search);
const DEMO = params.get("demo") === "1";
let roomId = params.get("room") || "";
let roomPassword = "";
try { roomPassword = decodeURIComponent(location.hash.slice(1)); } catch { roomPassword = location.hash.slice(1); }

function newId(len) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const buf = new Uint8Array(len);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => chars[b % chars.length]).join("");
}
const clientId = (() => {
  let id = sessionStorage.getItem("chatnhanh:clientId");
  if (!id) { id = "c" + newId(12); sessionStorage.setItem("chatnhanh:clientId", id); }
  return id;
})();

const state = {
  me: { name: "", joinedAt: 0 },
  title: "", createdBy: "", createdById: "", createdAt: 0,
  messages: [],                 // {id, clientId, name, text, clientTs}
  fileCards: [],                // thẻ file trong khung chat (chỉ ở RAM, không đồng bộ/lưu)
  peers: new Map(),             // clientId -> {clientId, name, joinedAt, lastSeen, via}
  p2pPeerIds: new Map(),        // peerId WebRTC -> clientId
  decision: { summary: "", rows: [], openIssues: [], updatedBy: "", updatedAt: 0 },
  decisionDirty: false,
  transport: null,              // demo hoặc P2P (đường chính)
  relay: null,                  // relay Nostr mã hóa (đường dự phòng)
  timers: [],
  ended: false
};

/* ---------------- Lưu phiên trên máy này ---------------- */
const sessionKey = () => "chatnhanh:session:" + roomId;
function saveSession() {
  if (!roomId || state.ended) return;
  try {
    sessionStorage.setItem(sessionKey(), JSON.stringify({
      title: state.title, createdBy: state.createdBy, createdById: state.createdById,
      createdAt: state.createdAt, messages: state.messages, decision: state.decision,
      myName: state.me.name, joinedAt: state.me.joinedAt
    }));
  } catch { /* hết quota: phiên vẫn chạy trong RAM */ }
}
function loadSession() {
  try { return JSON.parse(sessionStorage.getItem(sessionKey())); } catch { return null; }
}
function restoreSession(s) {
  if (!s) return;
  state.title = s.title || ""; state.createdBy = s.createdBy || "";
  state.createdById = s.createdById || "";
  state.createdAt = s.createdAt || 0;
  state.messages = Array.isArray(s.messages) ? s.messages : [];
  if (s.decision) state.decision = s.decision;
  state.me.joinedAt = s.joinedAt || 0;
}

/* ---------------- Transport: P2P qua Trystero ---------------- */
class P2PTransport {
  constructor(id, password) {
    this.roomId = id; this.password = password;
    this.mode = "p2p"; this.peers = new Set();
  }
  start(h) {
    this.h = h;
    const cfg = { appId: "nguyenhuuhanhlam/chat-nhanh" };
    if (this.password) cfg.password = this.password;
    this.room = joinRoom(cfg, this.roomId);
    this.act = {
      hello: this.room.makeAction("hello"),
      msg: this.room.makeAction("msg"),
      decision: this.room.makeAction("decision"),
      sync: this.room.makeAction("sync"),
      end: this.room.makeAction("end"),
      file: this.room.makeAction("file")
    };
    this.act.hello.onMessage((d, ctx) => h.onHello(ctx.peerId, d));
    this.act.msg.onMessage((d) => h.onMsg(d));
    this.act.decision.onMessage((d) => h.onDecision(d));
    this.act.sync.onMessage((d) => h.onSync(d));
    this.act.end.onMessage((d) => h.onEnd(d?.by || "The other machine"));
    this.act.file.onMessage((d) => h.onFile(d));
    this.room.onPeerJoin((ctx) => { this.peers.add(ctx.peerId); h.onPeerJoin(ctx.peerId); });
    this.room.onPeerLeave((ctx) => { this.peers.delete(ctx.peerId); h.onPeerLeave(ctx.peerId); });
    this.room.onError((e) => h.onError(e));
  }
  send(kind, data, target) {
    try {
      const p = this.act[kind].send(data, target ? { target } : undefined);
      if (p && p.catch) p.catch(() => {});
      return p;
    } catch { return null; }
  }
  peerCount() { return this.peers.size; }
  async close() { try { await this.room?.leave(); } catch {} }
}

/* ---------------- Transport: demo giữa các tab ---------------- */
class DemoTransport {
  constructor(id) {
    this.mode = "demo"; this.peers = new Set();
    this.channel = "BroadcastChannel" in window
      ? new BroadcastChannel("chatnhanh-demo:" + id) : null;
  }
  start(h) {
    this.h = h;
    if (!this.channel) { h.onError({ code: "no-broadcast" }); return; }
    this.channel.onmessage = (e) => {
      const m = e.data || {};
      if (m.from === clientId) return;
      if (m.to && m.to !== clientId) return;
      if (m.kind === "hello") {
        const isNew = !this.peers.has(m.from);
        this.peers.add(m.from);
        h.onHello(m.from, m.data);
        if (isNew) h.onPeerJoin(m.from);
      } else if (m.kind === "bye") {
        this.peers.delete(m.from); h.onPeerLeave(m.from);
      } else if (m.kind === "msg") h.onMsg(m.data);
      else if (m.kind === "decision") h.onDecision(m.data);
      else if (m.kind === "sync") h.onSync(m.data);
      else if (m.kind === "end") h.onEnd(m.data?.by || "Tab kia");
      else if (m.kind === "file") h.onFile(m.data);
    };
    window.addEventListener("beforeunload", () => this.post("bye", {}));
  }
  post(kind, data, to) {
    this.channel?.postMessage({ kind, from: clientId, to: to || null, data });
  }
  send(kind, data, target) { this.post(kind, data, target); return Promise.resolve(); }
  peerCount() { return this.peers.size; }
  async close() { this.post("bye", {}); this.channel?.close(); }
}

/* ---------------- Relay dự phòng qua Nostr (mã hóa đầu-cuối) ----------------
   Khi NAT/tường lửa chặn WebRTC nối thẳng, gói tin đi qua relay Nostr
   công cộng dưới dạng sự kiện ephemeral (kind 20001, relay không lưu),
   nội dung mã hóa AES-GCM bằng khóa suy từ mật khẩu phòng. Relay chỉ
   thấy mã chủ đề đã băm, bản mã, IP và thời điểm — không đọc được nội dung.
   Ký sự kiện bằng Schnorr BIP340 tối thiểu (BigInt, tọa độ Jacobian). */
const SECP = (() => {
  const p = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFC2Fn;
  const n = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141n;
  const G = [0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798n,
             0x483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8n, 1n];
  const mod = (a) => ((a % p) + p) % p;
  const pow = (a, e) => { let r = 1n; a = mod(a); while (e) { if (e & 1n) r = r * a % p; a = a * a % p; e >>= 1n; } return r; };
  const inv = (a) => pow(a, p - 2n);
  const dbl = ([X, Y, Z]) => {
    if (!Z || !Y) return [0n, 1n, 0n];
    const S = mod(4n * X * Y * Y), M = mod(3n * X * X);
    const X2 = mod(M * M - 2n * S);
    return [X2, mod(M * (S - X2) - 8n * Y ** 4n), mod(2n * Y * Z)];
  };
  const add = (P, Q) => {
    if (!P[2]) return Q;
    if (!Q[2]) return P;
    const Z1Z1 = mod(P[2] * P[2]), Z2Z2 = mod(Q[2] * Q[2]);
    const U1 = mod(P[0] * Z2Z2), U2 = mod(Q[0] * Z1Z1);
    const S1 = mod(P[1] * Q[2] * Z2Z2), S2 = mod(Q[1] * P[2] * Z1Z1);
    if (U1 === U2) return S1 === S2 ? dbl(P) : [0n, 1n, 0n];
    const H = mod(U2 - U1), I = mod(4n * H * H), J = mod(H * I);
    const r = mod(2n * (S2 - S1)), V = mod(U1 * I);
    const X3 = mod(r * r - J - 2n * V);
    return [X3, mod(r * (V - X3) - 2n * S1 * J),
            mod((mod((P[2] + Q[2]) ** 2n) - Z1Z1 - Z2Z2) * H)];
  };
  const mul = (k, P = G) => {
    let R = [0n, 1n, 0n], A = P;
    while (k) { if (k & 1n) R = add(R, A); A = dbl(A); k >>= 1n; }
    return R;
  };
  const affine = ([X, Y, Z]) => {
    if (!Z) return null;
    const zi = inv(Z), zi2 = mod(zi * zi);
    return [mod(X * zi2), mod(Y * zi2 * zi)];
  };
  const bytes32 = (x) => {
    const b = new Uint8Array(32);
    for (let i = 31; i >= 0; i--) { b[i] = Number(x & 0xffn); x >>= 8n; }
    return b;
  };
  const int = (b) => b.reduce((a, c) => (a << 8n) | BigInt(c), 0n);
  const sha256 = async (data) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  const tagged = async (tag, msg) => {
    const th = await sha256(new TextEncoder().encode(tag));
    const buf = new Uint8Array(64 + msg.length);
    buf.set(th); buf.set(th, 32); buf.set(msg, 64);
    return sha256(buf);
  };
  const concat = (...arrs) => {
    const out = new Uint8Array(arrs.reduce((s, a) => s + a.length, 0));
    let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; }
    return out;
  };
  return {
    async keypair() {
      let d;
      do { d = int(crypto.getRandomValues(new Uint8Array(32))); } while (!d || d >= n);
      const P = affine(mul(d));
      return { seckey: d, pubkey: bytes32(P[0]) };
    },
    async sign(msg32, seckey, pubkey) {
      const P = affine(mul(seckey));
      const d = P[1] % 2n === 0n ? seckey : n - seckey;
      const aux = crypto.getRandomValues(new Uint8Array(32));
      const th = await tagged("BIP0340/aux", aux);
      const t = bytes32(d).map((b, i) => b ^ th[i]);
      const rand = await tagged("BIP0340/nonce", concat(t, pubkey, msg32));
      let k = int(rand) % n;
      if (!k) throw new Error("schnorr nonce 0");
      const R = affine(mul(k));
      if (R[1] % 2n !== 0n) k = n - k;
      const e = int(await tagged("BIP0340/challenge",
        concat(bytes32(R[0]), pubkey, msg32))) % n;
      return concat(bytes32(R[0]), bytes32((k + e * d) % n));
    },
    async verify(sig, msg32, pubkey) {
      const r = int(sig.slice(0, 32)), s = int(sig.slice(32));
      if (r >= p || s >= n) return false;
      const x = int(pubkey);
      const ySq = mod(x ** 3n + 7n);
      let y = pow(ySq, (p + 1n) / 4n);
      if (mod(y * y) !== ySq) return false;
      if (y % 2n !== 0n) y = p - y;
      const e = int(await tagged("BIP0340/challenge",
        concat(sig.slice(0, 32), pubkey, msg32))) % n;
      const R = affine(add(mul(s), mul(n - e, [x, y, 1n])));
      return !!R && R[1] % 2n === 0n && R[0] === r;
    },
    sha256, concat
  };
})();
const hex = (b) => [...b].map((c) => c.toString(16).padStart(2, "0")).join("");
const b64 = (b) => btoa(String.fromCharCode(...b));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const RELAY_URLS = [
  "wss://relay.primal.net", "wss://relay.ditto.pub", "wss://relay.snort.social",
  "wss://nostr-pub.wellorder.net", "wss://relay.nostr.net",
  "wss://nostr.hifish.org", "wss://nostr.azzamo.net", "wss://relay.angor.io"
];

class RelayTransport {
  constructor(id, password) {
    this.roomId = id; this.password = password || "";
    this.mode = "relay";
    this.sockets = []; this.queue = []; this.seen = new Set();
    this.openCount = 0; this.closed = false;
    const override = params.get("relayws");
    this.urls = override ? override.split(",") : RELAY_URLS;
  }
  async start(h) {
    this.h = h;
    const enc = new TextEncoder();
    const topicHash = await SECP.sha256(enc.encode(
      `chat-nhanh-topic:${this.roomId}:${this.password}`));
    this.topic = hex(topicHash).slice(0, 32);
    const keyHash = await SECP.sha256(enc.encode(
      `chat-nhanh-key:${this.roomId}:${this.password}`));
    this.key = await crypto.subtle.importKey("raw", keyHash, "AES-GCM", false,
      ["encrypt", "decrypt"]);
    this.kp = await SECP.keypair();
    this.subId = "cn" + newId(8);
    for (const url of this.urls) this.connect(url);
  }
  connect(url) {
    if (this.closed) return;
    let ws;
    try { ws = new WebSocket(url); } catch { return; }
    this.sockets.push(ws);
    ws.onopen = () => {
      this.openCount++;
      ws.send(JSON.stringify(["REQ", this.subId,
        { kinds: [20001], "#t": [this.topic], since: Math.floor(Date.now() / 1000) - 120 }]));
      this.flush();
      this.h.onRelayOpen?.(this.openCount);
    };
    ws.onmessage = (e) => this.onMessage(e.data);
    ws.onclose = () => {
      this.openCount = Math.max(0, this.openCount - 1);
      this.sockets = this.sockets.filter((s) => s !== ws);
      if (!this.closed) setTimeout(() => this.connect(url), 8000);
    };
    ws.onerror = () => { try { ws.close(); } catch {} };
  }
  flush() {
    const q = this.queue; this.queue = [];
    for (const frame of q) this.publish(frame);
  }
  publish(frame) {
    let sent = 0;
    for (const ws of this.sockets) {
      if (ws.readyState === 1) { ws.send(frame); sent++; }
    }
    if (!sent && this.queue.length < 60) this.queue.push(frame);
    return sent;
  }
  async send(kind, data, target) {
    if (this.closed || !this.key) return;
    const payload = JSON.stringify(
      { kind, from: clientId, to: target || null, data, mid: newId(10) });
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = new Uint8Array(await crypto.subtle.encrypt(
      { name: "AES-GCM", iv }, this.key, new TextEncoder().encode(payload)));
    const content = b64(SECP.concat(iv, cipher));
    const created = Math.floor(Date.now() / 1000);
    const pubkey = hex(this.kp.pubkey);
    const tags = [["t", this.topic]];
    const idHash = await SECP.sha256(new TextEncoder().encode(
      JSON.stringify([0, pubkey, created, 20001, tags, content])));
    const sig = await SECP.sign(idHash, this.kp.seckey, this.kp.pubkey);
    const event = {
      id: hex(idHash), pubkey, created_at: created, kind: 20001,
      tags, content, sig: hex(sig)
    };
    this.seen.add(event.id);
    this.publish(JSON.stringify(["EVENT", event]));
  }
  async onMessage(raw) {
    let frame;
    try { frame = JSON.parse(raw); } catch { return; }
    if (!Array.isArray(frame) || frame[0] !== "EVENT") return;
    const event = frame[2];
    if (!event || event.kind !== 20001 || this.seen.has(event.id)) return;
    this.seen.add(event.id);
    if (this.seen.size > 800) this.seen = new Set([...this.seen].slice(-400));
    let payload;
    try {
      const raw2 = unb64(event.content);
      const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: raw2.slice(0, 12) }, this.key, raw2.slice(12));
      payload = JSON.parse(new TextDecoder().decode(plain));
    } catch { return; }  // khác mật khẩu phòng: bỏ qua
    if (!payload || payload.from === clientId) return;
    if (payload.to && payload.to !== clientId) return;
    const h = this.h, d = payload.data;
    if (payload.kind === "hello") h.onHello(payload.from, d, "relay");
    else if (payload.kind === "msg") h.onMsg(d);
    else if (payload.kind === "decision") h.onDecision(d);
    else if (payload.kind === "sync") h.onSync(d);
    else if (payload.kind === "end") h.onEnd(d?.by || "The other machine");
    else if (payload.kind === "file") h.onFile(d);
  }
  async close() {
    this.closed = true;
    for (const ws of this.sockets) { try { ws.close(); } catch {} }
    this.sockets = [];
  }
}

/* ---------------- Hiển thị chung ---------------- */
let toastTimer = 0;
function toast(msg) {
  const el = $("toast");
  el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3600);
}
function fmtTime(ts) {
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, "0");
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const t = new Date();
  const sameDay = d.getDate() === t.getDate() && d.getMonth() === t.getMonth() &&
    d.getFullYear() === t.getFullYear();
  return sameDay ? hm : `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${hm}`;
}
const iso = (ts) => ts ? new Date(ts).toISOString() : null;

const REDUCED_MOTION = matchMedia("(prefers-reduced-motion: reduce)").matches;
let statusTimer = 0, statusShown = "";
function setStatus(main, sub, led) {
  $("statusSub").textContent = sub;
  $("led").className = "led" + (led ? " on" + (led === "green" ? "" : " " + led) : "");
  if (main === statusShown) return;
  statusShown = main;
  clearInterval(statusTimer);
  const el = $("statusMain");
  if (REDUCED_MOTION) { el.textContent = main; return; }
  // Gõ từng ký tự kiểu terminal khi trạng thái đổi.
  let i = 0;
  el.textContent = "";
  statusTimer = setInterval(() => {
    el.textContent = main.slice(0, ++i);
    if (i >= main.length) clearInterval(statusTimer);
  }, 30);
}
function onlinePeers() {
  const now = Date.now();
  return [...state.peers.values()].filter((p) =>
    p.via === "p2p" || p.via === "demo" || now - (p.lastSeen || 0) < 50000);
}
function refreshCounts() {
  $("peerCount").textContent = onlinePeers().length;
  $("msgCount").textContent = state.messages.length;
}
function refreshStatus() {
  if (state.ended) return;
  const online = onlinePeers();
  const names = online.map((p) => p.name).filter(Boolean);
  const direct = state.transport && state.transport.mode === "p2p" &&
    state.transport.peerCount() > 0;
  if (direct || (DEMO && online.length)) {
    setStatus("DIRECT LINK", names.length
      ? `Connected to ${names.join(", ")} — data stays on the two machines`
      : "Connected — data stays on the two machines", "green");
  } else if (online.length) {
    setStatus("RELAY LINK", names.length
      ? `Connected to ${names.join(", ")} via encrypted relay — direct link blocked`
      : "Connected via encrypted relay — direct link blocked", "amber");
  } else {
    setStatus(DEMO ? "DEMO — WAITING FOR OTHER TAB" : "WAITING FOR PEER",
      DEMO ? "Open the demo link in a second tab of this browser"
           : "Send the link to the other machine and wait", "amber");
  }
  refreshCounts();
  updateTabTitle();
}
function show(view) {
  $("landing").hidden = view !== "landing";
  $("join").hidden = view !== "join";
  $("ended").hidden = view !== "ended";
  $("room").hidden = view !== "room";
  $("shareBtn").hidden = view !== "room";
  $("endBtn").hidden = view !== "room";
}
function renderTitle() {
  $("roomTitle").textContent = state.title || "Chat room";
  updateTabTitle();
}
/* Dấu hiệu trên tab trình duyệt: ● có người trong phòng, ○ đang chờ;
   người mới vào thì tab nhấp nháy "▶ TÊN JOINED" (tab ẩn thì nháy tới khi xem). */
let titleFlash = null, titleFlashTimer = 0;
function baseTabTitle() {
  return (state.title || "Chat room") + " — Terminal Whisper";
}
function updateTabTitle() {
  if (titleFlash) { document.title = titleFlash; return; }
  if (!state.me.name) { document.title = "Terminal Whisper"; return; }
  document.title = (onlinePeers().length ? "● " : "○ ") + baseTabTitle();
}
function flashTabTitle(text) {
  clearInterval(titleFlashTimer);
  let on = true, ticks = 0;
  titleFlash = text;
  document.title = text;
  titleFlashTimer = setInterval(() => {
    ticks++;
    on = !on;
    titleFlash = on ? text : baseTabTitle();
    document.title = titleFlash;
    if (!document.hidden && ticks >= 6) {
      clearInterval(titleFlashTimer);
      titleFlash = null;
      updateTabTitle();
    }
  }, 700);
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && titleFlash) {
    clearInterval(titleFlashTimer);
    titleFlash = null;
    updateTabTitle();
  }
});
function renderParticipants() {
  const rows = [{
    name: state.me.name, mine: true, joinedAt: state.me.joinedAt,
    host: state.createdById ? state.createdById === clientId : state.createdBy === state.me.name
  }, ...onlinePeers().map((p) => ({
    name: p.name || "Connecting…", mine: false, joinedAt: p.joinedAt,
    host: state.createdById ? state.createdById === p.clientId : state.createdBy === p.name,
    relay: p.via === "relay"
  }))];
  $("participants").innerHTML = rows.map((p, i) => `
    <li class="${p.mine ? "cur" : ""}">
      <span class="p-num">[${String(i + 1).padStart(2, "0")}]</span>
      <span class="led on"></span>
      <span class="p-name">${esc(p.name)}${p.mine ? " (you)" : ""}</span>
      ${p.host ? '<span class="badge accent">HOST</span>' : ""}
      ${p.relay ? '<span class="badge">RELAY</span>' : ""}
      <span class="p-meta">${p.joinedAt ? fmtTime(p.joinedAt) : ""}</span>
    </li>`).join("");
}
function isHostMsg(m) {
  // Chủ phòng bên trái, người kia bên phải — giống nhau trên cả hai máy.
  return state.createdById ? m.clientId === state.createdById
    : !!state.createdBy && m.name === state.createdBy;
}
/* Gõ từng ký tự cho tin đến: ~17 ký tự/giây, tin dài tự tăng tốc để xong
   trong tối đa ~2 giây; bấm vào tin đang gõ để hiện hết ngay.
   Tin đồng bộ hàng loạt và tin của mình hiện ngay. */

/* Âm thanh gõ phím kiểu phim hacker, tổng hợp bằng WebAudio (không file):
   mình gõ = tiếng phím cơ, tin đến hiện từng ký tự = blip điện tử nhẹ. */
let audioCtx = null, noiseBuf = null;
let soundOn = localStorage.getItem("chatnhanh:sound") !== "0";
function ensureAudio() {
  if (!soundOn) return null;
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    audioCtx = new AC();
    noiseBuf = audioCtx.createBuffer(1, audioCtx.sampleRate * 0.08, audioCtx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  }
  if (audioCtx.state === "suspended") audioCtx.resume();
  return audioCtx;
}
function keyClick(kind) {
  const ctx = ensureAudio();
  if (!ctx) return;
  const t = ctx.currentTime;
  // Tiếng "clack": nhiễu ngắn qua lọc dải, cao độ dao động nhẹ mỗi phím.
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 1.1;
  bp.frequency.value = (kind === "enter" ? 900 : kind === "back" ? 1200 : 1900)
    * (0.9 + Math.random() * 0.25);
  const g = ctx.createGain();
  const vol = kind === "enter" ? 0.20 : 0.13;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
  src.connect(bp).connect(g).connect(ctx.destination);
  src.start(t); src.stop(t + 0.07);
  // Tiếng "thock" trầm của thân phím.
  const osc = ctx.createOscillator(); osc.type = "sine";
  osc.frequency.setValueAtTime(kind === "enter" ? 110 : 150, t);
  osc.frequency.exponentialRampToValueAtTime(70, t + 0.05);
  const og = ctx.createGain();
  og.gain.setValueAtTime(0.10, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
  osc.connect(og).connect(ctx.destination);
  osc.start(t); osc.stop(t + 0.07);
}
function blip() {
  const ctx = ensureAudio();
  if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator(); osc.type = "square";
  osc.frequency.value = 1250 + Math.random() * 750;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.018, t);
  g.gain.exponentialRampToValueAtTime(0.0005, t + 0.03);
  osc.connect(g).connect(ctx.destination);
  osc.start(t); osc.stop(t + 0.035);
}
function applySound(on) {
  soundOn = on;
  $("soundBtn").textContent = on ? "SOUND: ON" : "SOUND: OFF";
  localStorage.setItem("chatnhanh:sound", on ? "1" : "0");
  if (on) ensureAudio();
}

const typing = { queue: [], current: null, shown: new Map(), timer: 0 };
function queueTyping(m) {
  if (REDUCED_MOTION || m.clientId === clientId) return;
  typing.shown.set(m.id, 0);
  typing.queue.push(m.id);
  pumpTyping();
}
function pumpTyping() {
  if (typing.current || !typing.queue.length) return;
  const id = typing.queue.shift();
  const m = state.messages.find((x) => x.id === id);
  if (!m) { pumpTyping(); return; }
  typing.current = id;
  const cps = Math.min(300, Math.max(17, m.text.length / 2));
  let progress = typing.shown.get(id) || 0;
  let lastBlip = 0;
  typing.timer = setInterval(() => {
    progress += cps * 0.016; // cộng dồn phân số để tốc độ đúng ~17 ký tự/giây
    const n = Math.min(m.text.length, Math.floor(progress));
    typing.shown.set(id, n);
    if (n - lastBlip >= 2 && m.text[n - 1] !== " ") { lastBlip = n; blip(); }
    const el = document.querySelector(`.msg[data-id="${CSS.escape(id)}"] .bubble`);
    if (el) {
      el.innerHTML = esc(m.text.slice(0, n)) +
        (n < m.text.length ? '<span class="tcursor"></span>' : "");
      const box = $("messages");
      if (box.scrollHeight - box.scrollTop - box.clientHeight < 220) {
        box.scrollTop = box.scrollHeight;
      }
    }
    if (n >= m.text.length) finishTyping(id);
  }, 16);
}
function finishTyping(id) {
  clearInterval(typing.timer);
  typing.shown.delete(id);
  if (typing.current === id) typing.current = null;
  typing.queue = typing.queue.filter((x) => x !== id);
  renderMessages();
  pumpTyping();
}
function renderMessages() {
  const box = $("messages");
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
  const items = [...state.messages, ...state.fileCards]
    .sort((a, b) => (a.clientTs || 0) - (b.clientTs || 0));
  if (!items.length) {
    box.innerHTML = "";
  } else {
    box.innerHTML = items.map((m) => {
      if (m.isFile) return fileCardHtml(m);
      const n = typing.shown.get(m.id);
      const isTyping = n !== undefined && n < m.text.length;
      const text = isTyping ? m.text.slice(0, n) : m.text;
      return `
      <div class="msg ${isHostMsg(m) ? "host" : "guest"} ${m.clientId === clientId ? "mine" : ""}${isTyping ? " typing" : ""}" data-id="${esc(m.id)}">
        <div class="meta">[${fmtTime(m.clientTs)}] <b>${esc(m.name)}</b></div>
        <div class="bubble">${esc(text)}${isTyping ? '<span class="tcursor"></span>' : ""}</div>
      </div>`;
    }).join("");
    if (nearBottom || items[items.length - 1]?.clientId === clientId) {
      box.scrollTop = box.scrollHeight;
    }
  }
  refreshCounts();
}
function renderDecision() {
  const d = state.decision;
  if (document.activeElement !== $("summaryText")) $("summaryText").value = d.summary || "";
  if (document.activeElement !== $("openIssues")) {
    $("openIssues").value = (d.openIssues || []).join("\n");
  }
  $("decisionBody").innerHTML = d.rows.map((r, i) => `
    <tr data-i="${i}">
      <td><textarea class="input" rows="2" data-f="content" placeholder="Agreed decision…">${esc(r.content)}</textarea></td>
      <td><input class="input" data-f="parties" value="${esc(r.parties)}" placeholder="Parties"></td>
      <td><select class="select" data-f="status">${STATUSES.map((s) =>
        `<option ${s === normStatus(r.status) ? "selected" : ""}>${s}</option>`).join("")}</select></td>
      <td><input class="input" data-f="note" value="${esc(r.note)}" placeholder="Note"></td>
      <td><button class="del" type="button" data-del="${i}" title="Delete row">✕</button></td>
    </tr>`).join("");
  $("decisionMeta").textContent = d.updatedAt
    ? `Decision table last updated by ${d.updatedBy || "—"} at ${fmtTime(d.updatedAt)}.`
    : "No decision table saved in this session yet.";
}
function collectDecisionFromUI() {
  state.decision.summary = $("summaryText").value.trim();
  state.decision.openIssues = $("openIssues").value.split("\n").map((s) => s.trim()).filter(Boolean);
  return state.decision;
}
function renderAll() { renderTitle(); renderParticipants(); renderMessages(); renderDecision(); refreshStatus(); }

/* ---------------- Đồng bộ dữ liệu phiên ---------------- */
function helloPayload() {
  return {
    clientId, name: state.me.name, joinedAt: state.me.joinedAt,
    title: state.title, createdBy: state.createdBy, createdById: state.createdById,
    createdAt: state.createdAt
  };
}
function syncPayload() {
  return {
    title: state.title, createdBy: state.createdBy, createdById: state.createdById,
    createdAt: state.createdAt, messages: state.messages, decision: state.decision
  };
}
function adoptRoomMeta(d) {
  if (!d) return;
  if (!state.title && d.title) state.title = d.title;
  if (!state.createdBy && d.createdBy) state.createdBy = d.createdBy;
  if (!state.createdById && d.createdById) state.createdById = d.createdById;
  if (!state.createdAt && d.createdAt) state.createdAt = d.createdAt;
}
function mergeMessages(incoming) {
  if (!Array.isArray(incoming)) return 0;
  const known = new Set(state.messages.map((m) => m.id));
  let added = 0;
  for (const m of incoming) {
    if (m && m.id && !known.has(m.id)) { state.messages.push(m); known.add(m.id); added++; }
  }
  if (added) state.messages.sort((a, b) => (a.clientTs || 0) - (b.clientTs || 0));
  return added;
}
function mergeDecision(d) {
  if (!d || !(d.updatedAt > (state.decision.updatedAt || 0))) return false;
  if (state.decisionDirty) {
    toast(`The decision table was just updated by ${d.updatedBy || "the other machine"}. You have unsaved edits — saving will overwrite it.`);
    return false;
  }
  state.decision = d;
  renderDecision();
  return true;
}

function sendAll(kind, data) {
  return Promise.allSettled([
    Promise.resolve(state.transport?.send(kind, data)),
    Promise.resolve(state.relay?.send(kind, data))
  ]);
}
function sendSyncRelay() {
  if (!state.relay) return;
  // Chia nhỏ để không vượt giới hạn kích thước sự kiện của relay.
  const chunks = [];
  let cur = [], size = 0;
  for (const m of state.messages) {
    const s = JSON.stringify(m).length;
    if (cur.length && size + s > 14000) { chunks.push(cur); cur = []; size = 0; }
    cur.push(m); size += s;
  }
  chunks.push(cur);
  chunks.forEach((messages, i) => {
    state.relay.send("sync", {
      title: state.title, createdBy: state.createdBy, createdById: state.createdById,
      createdAt: state.createdAt, messages, decision: i === chunks.length - 1 ? state.decision : null
    });
  });
}

const handlers = {
  onPeerJoin(peerKey) {
    // Máy kia vừa nối thẳng: giới thiệu mình + gửi toàn bộ dữ liệu phiên,
    // để cả hai máy luôn giữ bản đầy đủ như nhau.
    state.transport.send("hello", helloPayload(), peerKey);
    state.transport.send("sync", syncPayload(), peerKey);
    refreshStatus();
  },
  onPeerLeave(peerKey) {
    const cid = DEMO ? peerKey : state.p2pPeerIds.get(peerKey);
    state.p2pPeerIds.delete(peerKey);
    const p = cid ? state.peers.get(cid) : null;
    if (p && p.via === "p2p") {
      // Còn đường relay thì vẫn ở trong phiên, chỉ đổi đường.
      p.via = state.relay ? "relay" : "gone";
      p.lastSeen = Date.now();
      if (!state.relay && p.name) {
        toast(`${p.name} left the session. Data on this machine remains until the session ends.`);
      }
    }
    renderParticipants(); refreshStatus();
  },
  onHello(peerKey, d, source) {
    if (!d || !d.clientId) return;
    const via = source === "relay" ? "relay" : (DEMO ? "demo" : "p2p");
    if (via === "p2p") state.p2pPeerIds.set(peerKey, d.clientId);
    const old = state.peers.get(d.clientId);
    const isNew = !old || Date.now() - (old.lastSeen || 0) > 60000;
    state.peers.set(d.clientId, {
      clientId: d.clientId, name: d.name, joinedAt: d.joinedAt,
      lastSeen: Date.now(),
      via: old?.via === "p2p" && via === "relay" ? "p2p" : via
    });
    adoptRoomMeta(d);
    if (isNew && d.name && d.clientId !== clientId) {
      flashTabTitle(`▶ ${d.name} JOINED — Terminal Whisper`);
      toast(`${d.name} joined the room.`);
    }
    renderTitle(); renderParticipants(); renderMessages(); refreshStatus(); saveSession();
    if (via === "relay" && isNew) {
      // Máy kia mới thấy mình qua relay: giới thiệu lại + đồng bộ dữ liệu.
      state.relay?.send("hello", helloPayload());
      sendSyncRelay();
    }
  },
  onRelayOpen() {
    state.relay?.send("hello", helloPayload());
  },
  onMsg(m) {
    if (mergeMessages([m])) { queueTyping(m); renderMessages(); saveSession(); }
  },
  onDecision(d) {
    if (mergeDecision(d)) { saveSession(); toast("The decision table was updated by the other machine."); }
  },
  onSync(d) {
    if (!d) return;
    adoptRoomMeta(d);
    const added = mergeMessages(d.messages);
    mergeDecision(d.decision);
    renderTitle(); renderMessages(); saveSession();
    if (added) toast(`Synced ${added} message(s) from the other machine.`);
  },
  onFile(d) { handleFileFrame(d); },
  onEnd(by) {
    finishSession(`${by} ended the session. Session data has been destroyed on both machines.`);
  },
  onError(e) {
    if (state.ended || onlinePeers().length) { refreshStatus(); return; }
    if (e?.code === "peer-connect-failed") {
      // Nối thẳng bị chặn: đường relay mã hóa vẫn đang chạy song song.
      setStatus("CONNECTING VIA RELAY",
        "Direct link blocked (NAT/firewall) — switching to the encrypted relay, wait a few seconds.", "amber");
      state.relay?.send("hello", helloPayload());
    } else if (e?.code === "relay-failed") {
      setStatus("WAITING FOR PEER",
        "Cannot reach the signaling relay yet — check the network, the app retries automatically.", "amber");
    }
    refreshCounts();
  }
};

/* ---------------- Vào / kết thúc phiên ---------------- */
function enterRoom(name) {
  state.me.name = name;
  if (!state.me.joinedAt) state.me.joinedAt = Date.now();
  localStorage.setItem("chatnhanh:name", name);
  const relayOnly = params.get("transport") === "relay";
  state.transport = DEMO ? new DemoTransport(roomId)
    : relayOnly ? null : new P2PTransport(roomId, roomPassword);
  state.relay = DEMO ? null : new RelayTransport(roomId, roomPassword);
  $("modeBadge").textContent = DEMO ? "DEMO" : "P2P+RELAY";
  show("room");
  renderAll();
  saveSession();
  try {
    state.transport?.start(handlers);
    if (DEMO) state.transport.send("hello", helloPayload());
  } catch (err) {
    console.warn(err);
  }
  // Đường relay chạy song song ngay từ đầu: mạng chặn nối thẳng thì
  // vẫn chat được, không phải chờ báo lỗi rồi mới chuyển.
  state.relay?.start(handlers).catch((err) => console.warn("relay", err));
  if (state.relay) {
    state.timers.push(setInterval(() => {
      state.relay?.send("hello", helloPayload());
      renderParticipants(); refreshStatus();
    }, 20000));
  }
  refreshStatus();
  $("composerInput").focus();
}

async function finishSession(text) {
  if (state.ended) return;
  state.ended = true;
  state.timers.forEach(clearInterval); state.timers = [];
  try { await state.transport?.close(); } catch {}
  try { await state.relay?.close(); } catch {}
  sessionStorage.removeItem(sessionKey());
  state.messages = []; state.peers.clear();
  state.decision = { summary: "", rows: [], openIssues: [], updatedBy: "", updatedAt: 0 };
  show("ended");
  $("endedText").textContent = text;
  setStatus("SESSION ENDED", "Session data destroyed on this machine", "");
  refreshCounts();
}

/* ---------------- JSON / tóm tắt ---------------- */
function buildRecord() {
  collectDecisionFromUI();
  return {
    room: {
      id: roomId, title: state.title, createdBy: state.createdBy,
      createdAt: iso(state.createdAt),
      // Không ghi mật khẩu phòng (phần sau dấu #) vào bản xuất.
      link: location.origin + location.pathname + "?room=" + roomId
    },
    exportedAt: new Date().toISOString(),
    exportedBy: state.me.name,
    participants: [
      { name: state.me.name, clientId, joinedAt: iso(state.me.joinedAt) },
      ...[...state.peers.values()].map((p) => ({
        name: p.name, clientId: p.clientId, joinedAt: iso(p.joinedAt)
      }))
    ],
    messages: state.messages.map((m) => ({
      id: m.id, sender: m.name, clientId: m.clientId,
      text: m.text, time: iso(m.clientTs)
    })),
    decision: {
      summary: state.decision.summary, rows: state.decision.rows,
      openIssues: state.decision.openIssues,
      updatedBy: state.decision.updatedBy, updatedAt: iso(state.decision.updatedAt)
    }
  };
}
function refreshJsonView() {
  $("jsonView").textContent = JSON.stringify(buildRecord(), null, 2);
}

const STRONG = ["quyết định", "thống nhất", "nhất trí", "đồng ý", "xác nhận", "chốt"];
const WEAK = ["sẽ làm", "phân công", "chịu trách nhiệm", "giao cho", "hạn chót", "deadline", "trước ngày", "cần làm", "phải làm"];

function quickSummary() {
  const msgs = state.messages;
  if (!msgs.length) { toast("No messages to summarize yet."); return; }
  const names = [...new Set(msgs.map((m) => m.name))];
  const rows = [], openIssues = [];
  for (const m of msgs) {
    const t = m.text.toLowerCase();
    const strong = STRONG.some((k) => t.includes(k));
    const weak = WEAK.some((k) => t.includes(k));
    if (strong || weak) {
      rows.push({
        content: m.text, parties: names.join(", "),
        status: strong ? "Agreed" : "Discussing",
        note: `Raised by ${m.name} at ${fmtTime(m.clientTs)}`
      });
    } else if (m.text.includes("?") || t.includes("chưa rõ") || t.includes("chưa thống nhất")) {
      openIssues.push(`${m.name}: ${m.text}`);
    }
  }
  const span = `${fmtTime(msgs[0].clientTs)} – ${fmtTime(msgs[msgs.length - 1].clientTs)}`;
  state.decision = {
    summary: `The conversation "${state.title}" involved ${names.length} people (${names.join(", ")}), ` +
      `${msgs.length} messages between ${span}. ` +
      (rows.length
        ? `Found ${rows.length} item(s) related to decisions or assignments (see the table below, review before saving).`
        : "No clear decision items found in the chat yet."),
    rows, openIssues,
    updatedBy: state.decision.updatedBy, updatedAt: state.decision.updatedAt
  };
  state.decisionDirty = true;
  renderDecision(); saveSession();
  toast("Quick summary ready — review the table, then save to both machines.");
}

async function aiSummary() {
  const key = $("geminiKey").value.trim();
  if (!key) { toast("Paste your Gemini API key below first."); $("geminiKey").focus(); return; }
  if (!state.messages.length) { toast("No messages to summarize yet."); return; }
  localStorage.setItem("chatnhanh:geminiKey", key);
  const btn = $("aiSummaryBtn");
  btn.disabled = true; btn.textContent = "Summarizing…";
  try {
    const record = buildRecord();
    const prompt = `You are a meeting secretary. Below is the JSON record of a conversation between the parties.
Summarize the key points and build the agreed decision table.
Write the summary and all text fields in the same language as the conversation.
Reply with JSON in exactly this structure, nothing else:
{"summary":"brief summary of key points, agreements and open debates",
 "decisions":[{"content":"decision content","parties":"parties involved/responsible","status":"Agreed|Discussing|Unresolved","note":"deadline or note if any"}],
 "openIssues":["open, unresolved issue"]}
JSON record:
${JSON.stringify(buildRecord(), null, 1)}`;
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json" }
        })
      });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
    const parsed = JSON.parse(text.replace(/^```json\s*|\s*```$/g, ""));
    state.decision = {
      summary: parsed.summary || "",
      rows: (parsed.decisions || []).map((r) => ({
        content: r.content || "", parties: r.parties || "",
        status: normStatus(r.status),
        note: r.note || ""
      })),
      openIssues: parsed.openIssues || [],
      updatedBy: state.decision.updatedBy, updatedAt: state.decision.updatedAt
    };
    state.decisionDirty = true;
    renderDecision(); saveSession();
    toast("AI summary ready — review the table, then save to both machines.");
  } catch (err) {
    console.warn(err);
    toast("AI summary failed: " + err.message);
  } finally {
    btn.disabled = false; btn.textContent = "[ AI SUMMARY ]";
  }
}

/* ---------------- Sự kiện giao diện ---------------- */
function applyCrt(on) {
  document.body.classList.toggle("crt-off", !on);
  $("themeBtn").textContent = on ? "CRT: ON" : "CRT: OFF";
  localStorage.setItem("chatnhanh:crt", on ? "1" : "0");
}
applyCrt(localStorage.getItem("chatnhanh:crt") !== "0");
function applyRain(on) {
  document.body.classList.toggle("rain-off", !on);
  $("rainBtn").textContent = on ? "RAIN: ON" : "RAIN: OFF";
  localStorage.setItem("chatnhanh:rain", on ? "1" : "0");
}
applyRain(localStorage.getItem("chatnhanh:rain") !== "0");
applySound(soundOn);
function applyCircuit(on) {
  document.body.classList.toggle("circuit-off", !on);
  $("circuitBtn").textContent = on ? "CIRCUIT: ON" : "CIRCUIT: OFF";
  localStorage.setItem("chatnhanh:circuit", on ? "1" : "0");
  if (on) drawCircuit();
}
applyCircuit(localStorage.getItem("chatnhanh:circuit") !== "0");
$("circuitBtn").addEventListener("click", () => {
  applyCircuit(document.body.classList.contains("circuit-off"));
  refocusComposer();
});
$("soundBtn").addEventListener("click", () => {
  applySound(!soundOn);
  if (soundOn) keyClick("key");
  refocusComposer();
});
$("rainBtn").addEventListener("click", () => {
  applyRain(document.body.classList.contains("rain-off"));
  refocusComposer();
});
$("themeBtn").addEventListener("click", () => {
  applyCrt(document.body.classList.contains("crt-off"));
});

$("createRoomBtn").addEventListener("click", () => {
  const title = $("newRoomTitle").value.trim() || "Chat room";
  const name = $("newRoomName").value.trim();
  if (!name) { toast("Enter your name first."); $("newRoomName").focus(); return; }
  roomId = newId(20);
  roomPassword = DEMO ? "" : newId(24);
  state.title = title; state.createdBy = name; state.createdById = clientId;
  state.createdAt = Date.now();
  state.messages = []; state.peers.clear();
  state.decision = { summary: "", rows: [], openIssues: [], updatedBy: "", updatedAt: 0 };
  const extra = ["transport", "relayws"]
    .filter((k) => params.get(k))
    .map((k) => `&${k}=${encodeURIComponent(params.get(k))}`).join("");
  history.replaceState(null, "",
    `?room=${roomId}${DEMO ? "&demo=1" : ""}${extra}${roomPassword ? "#" + roomPassword : ""}`);
  enterRoom(name);
  toast(DEMO
    ? "Demo room created — open this link in a second tab to try chatting."
    : "Room created — use Share link to send it to the other machine.");
});

$("joinBtn").addEventListener("click", () => {
  const name = $("joinName").value.trim();
  if (!name) { toast("Enter your name first."); $("joinName").focus(); return; }
  enterRoom(name);
});
$("joinName").addEventListener("keydown", (e) => { if (e.key === "Enter") $("joinBtn").click(); });

$("shareBtn").addEventListener("click", async () => {
  const url = location.href;
  try {
    if (navigator.share) { await navigator.share({ title: state.title || "Chat room", url }); return; }
    throw new Error("no share");
  } catch {
    await navigator.clipboard.writeText(url);
    toast(DEMO
      ? "Demo link copied — it only opens in this browser."
      : "Room link copied — send it to the other machine, keep the part after #.");
  }
});

$("endBtn").addEventListener("click", () => $("endDialog").classList.add("open"));
$("endCancelBtn").addEventListener("click", () => $("endDialog").classList.remove("open"));
$("endDialog").addEventListener("click", (e) => {
  if (e.target === $("endDialog")) $("endDialog").classList.remove("open");
});
$("endConfirmBtn").addEventListener("click", async () => {
  $("endDialog").classList.remove("open");
  // Báo máy kia hủy dữ liệu trước, chờ ngắn cho tin kịp đi rồi mới đóng.
  try {
    await Promise.race([
      Promise.resolve(sendAll("end", { by: state.me.name })),
      new Promise((r) => setTimeout(r, 900))
    ]);
  } catch {}
  finishSession("You ended the session. Session data has been destroyed on both machines.");
});
$("newSessionBtn").addEventListener("click", () => {
  location.href = location.pathname + (DEMO ? "?demo=1" : "");
});

$("messages").addEventListener("click", (e) => {
  const el = e.target.closest(".msg.typing");
  if (el) finishTyping(el.dataset.id);
});
$("tabs").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-pane]");
  if (!btn) return;
  $("tabs").querySelectorAll(".tab").forEach((b) =>
    b.classList.toggle("cur", b === btn));
  for (const p of ["chat", "decision", "json"]) {
    $("pane-" + p).hidden = p !== btn.dataset.pane;
  }
  if (btn.dataset.pane === "json") refreshJsonView();
  if (btn.dataset.pane === "chat") renderMessages();
});

/* --- Component ô gõ 1 dòng kiểu terminal ---
   Input thật (chữ trong suốt) giữ bàn phím, IME tiếng Việt, bôi đen, cuộn ngang.
   Lớp render vẽ lại chữ và đặt khối nhắc nhấp cứng đúng vị trí caret:
   đứng trên ký tự thì đảo màu ký tự, cuối dòng là khối đặc.
   Đang gõ khối đứng yên sáng, ngừng 0,6 giây mới nhấp lại (như terminal thật);
   mất focus thành khối rỗng. Dán nhiều dòng tự gộp thành 1 dòng. */
const composerInput = $("composerInput");
const termInput = (() => {
  const input = composerInput, render = $("termRender");
  const before = $("tiBefore"), comp = $("tiComp"), cursor = $("tiCursor"),
        after = $("tiAfter"), placeholder = $("tiPlaceholder");
  let composing = null; // {text, start} khi đang gõ dấu bằng IME
  let blinkTimer = 0;

  function view() {
    let value = input.value;
    let caret = input.selectionDirection === "backward"
      ? input.selectionStart : input.selectionEnd;
    if (caret == null) caret = value.length;
    // input.value đã chứa sẵn chữ đang composition (trình duyệt chèn vào),
    // không chèn thêm lần nữa — chèn thêm sẽ nhân đôi ký tự trước dấu nhắc.
    if (composing) {
      caret = Math.min(value.length, composing.start + composing.text.length);
    }
    return { value, caret };
  }
  function draw() {
    const { value, caret } = view();
    if (composing) {
      before.textContent = value.slice(0, composing.start);
      comp.textContent = value.slice(composing.start, caret);
    } else {
      before.textContent = value.slice(0, caret);
      comp.textContent = "";
    }
    cursor.textContent = value[caret] || " ";
    after.textContent = value.slice(caret + 1);
    placeholder.hidden = value.length > 0;
    syncScroll();
  }
  function syncScroll() {
    render.style.transform = `translateX(${-input.scrollLeft}px)`;
  }
  function holdBlink() {
    cursor.classList.remove("blink");
    clearTimeout(blinkTimer);
    blinkTimer = setTimeout(() => {
      if (document.activeElement === input) cursor.classList.add("blink");
    }, 600);
  }
  input.addEventListener("input", () => { draw(); holdBlink(); });
  input.addEventListener("select", draw);
  input.addEventListener("keyup", draw);
  input.addEventListener("click", draw);
  input.addEventListener("scroll", syncScroll);
  input.addEventListener("focus", () => {
    cursor.classList.remove("hollow");
    cursor.classList.add("blink");
    draw();
  });
  input.addEventListener("blur", () => {
    clearTimeout(blinkTimer);
    cursor.classList.remove("blink");
    cursor.classList.add("hollow");
  });
  input.addEventListener("compositionstart", () => {
    composing = { text: "", start: input.selectionStart ?? input.value.length };
  });
  input.addEventListener("compositionupdate", (e) => {
    if (composing) { composing.text = e.data || ""; draw(); holdBlink(); }
  });
  input.addEventListener("compositionend", () => { composing = null; draw(); });
  input.addEventListener("paste", (e) => {
    const text = (e.clipboardData?.getData("text") || "").replace(/\s*\n\s*/g, " ");
    if (!text.includes("\n") && text === e.clipboardData?.getData("text")) return;
    e.preventDefault();
    const a = input.selectionStart ?? input.value.length;
    const b = input.selectionEnd ?? a;
    input.value = (input.value.slice(0, a) + text + input.value.slice(b)).slice(0, 4000);
    input.selectionStart = input.selectionEnd = Math.min(4000, a + text.length);
    draw(); holdBlink();
  });
  draw();
  return { draw, focus: () => input.focus() };
})();
composerInput.addEventListener("keydown", (e) => {
  if (!e.metaKey && !e.ctrlKey && !e.altKey) {
    if (e.key === "Enter") keyClick("enter");
    else if (e.key === "Backspace" || e.key === "Delete") keyClick("back");
    else if (e.key.length === 1) keyClick("key");
  }
  if (e.key === "Enter" && !e.isComposing) {
    e.preventDefault();
    $("composer").requestSubmit();
  }
});
$("composer").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = composerInput.value.trim();
  if (!text) return;
  composerInput.value = "";
  termInput.draw();
  const msg = {
    id: "m" + Date.now().toString(36) + newId(6),
    clientId, name: state.me.name, text, clientTs: Date.now()
  };
  state.messages.push(msg);
  renderMessages(); saveSession();
  sendAll("msg", msg);
  composerInput.focus();
});

$("decisionBody").addEventListener("input", (e) => {
  const tr = e.target.closest("tr[data-i]");
  if (!tr) return;
  const row = state.decision.rows[Number(tr.dataset.i)];
  if (row) { row[e.target.dataset.f] = e.target.value; state.decisionDirty = true; }
});
$("decisionBody").addEventListener("click", (e) => {
  const del = e.target.closest("[data-del]");
  if (!del) return;
  state.decision.rows.splice(Number(del.dataset.del), 1);
  state.decisionDirty = true;
  renderDecision(); saveSession();
});
$("addRowBtn").addEventListener("click", () => {
  state.decision.rows.push({ content: "", parties: "", status: "Discussing", note: "" });
  state.decisionDirty = true;
  renderDecision();
  const rows = $("decisionBody").querySelectorAll("textarea[data-f='content']");
  rows[rows.length - 1]?.focus();
});
$("summaryText").addEventListener("input", () => { state.decisionDirty = true; });
$("openIssues").addEventListener("input", () => { state.decisionDirty = true; });
$("quickSummaryBtn").addEventListener("click", quickSummary);
$("aiSummaryBtn").addEventListener("click", aiSummary);

$("saveDecisionBtn").addEventListener("click", () => {
  collectDecisionFromUI();
  state.decision.rows = state.decision.rows.filter((r) => r.content.trim());
  state.decision.updatedBy = state.me.name;
  state.decision.updatedAt = Date.now();
  state.decisionDirty = false;
  renderDecision(); saveSession();
  sendAll("decision", state.decision);
  toast(onlinePeers().length
    ? "Decision table saved to both machines."
    : "Saved on this machine — it will sync when the other machine joins.");
});

function download(filename, content, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
$("downloadJsonBtn").addEventListener("click", () => {
  download(`chat-nhanh-${roomId}.json`, JSON.stringify(buildRecord(), null, 2), "application/json");
  toast("JSON record downloaded.");
});
$("copyJsonBtn").addEventListener("click", async () => {
  await navigator.clipboard.writeText(JSON.stringify(buildRecord(), null, 2));
  toast("JSON copied.");
});
$("refreshJsonBtn").addEventListener("click", refreshJsonView);
$("exportMdBtn").addEventListener("click", () => {
  collectDecisionFromUI();
  const d = state.decision;
  const lines = [
    `# ${state.title || "Chat room"} — Summary & decision table`,
    "", "## Summary", d.summary || "(none yet)",
    "", "## Agreed decisions", "",
    "| Decision | Parties | Status | Note |",
    "|---|---|---|---|",
    ...d.rows.map((r) => `| ${r.content.replace(/\|/g, "\\|")} | ${r.parties} | ${r.status} | ${r.note} |`),
    "", "## Open issues",
    ...(d.openIssues.length ? d.openIssues.map((s) => `- ${s}`) : ["- (none)"]),
    "",
    `Updated by ${d.updatedBy || state.me.name} · ${new Date().toLocaleString("en-GB")}`
  ];
  download(`quyet-dinh-${roomId}.md`, lines.join("\n"), "text/markdown");
  toast("Decision table exported as Markdown.");
});


/* ---------------- Gửi file: kéo thả vào cửa sổ chat ----------------
   Luồng: offer -> máy kia hiện dialog hỏi nhận -> accept -> gửi từng
   chunk base64 24KB qua cả hai đường (nối thẳng + relay mã hóa),
   trùng lặp tự loại theo chỉ số chunk. Nhận đủ thì tự tải xuống.
   File không lưu vào phiên, không đồng bộ lịch sử. */
const FILE_CHUNK = 24576;
const FILE_MAX = 100 * 1024 * 1024;
const outgoingFiles = new Map();  // fileId -> {file, card, started}
const incomingFiles = new Map();  // fileId -> {meta, chunks, received, card, accepted}
let pendingOffer = null;

function fmtSize(n) {
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  return (n / 1024 / 1024).toFixed(2) + " MB";
}
function fileCardHtml(c) {
  const pct = Math.round((c.progress || 0) * 100);
  const status = {
    waiting: "WAITING FOR ACCEPT…", declined: "DECLINED",
    sending: `SENDING ${pct}%`, receiving: `RECEIVING ${pct}%`,
    done: c.dir === "in" ? "DOWNLOADED" : "SENT", error: "FAILED"
  }[c.status] || c.status;
  const bar = (c.status === "sending" || c.status === "receiving")
    ? `<div class="file-bar"><i style="width:${pct}%"></i></div>` : "";
  const dl = c.url
    ? ` <a class="file-dl" href="${c.url}" download="${esc(c.fileName)}">[ DOWNLOAD AGAIN ]</a>` : "";
  return `
      <div class="msg ${isHostMsg(c) ? "host" : "guest"} ${c.clientId === clientId ? "mine" : ""}" data-file-id="${esc(c.id)}">
        <div class="meta">[${fmtTime(c.clientTs)}] <b>${esc(c.name)}</b></div>
        <div class="bubble file-card">▸ FILE ${esc(c.fileName)} (${fmtSize(c.size)})<div class="file-status">${status}${dl}</div>${bar}</div>
      </div>`;
}
function updateFileCard(c) {
  const el = document.querySelector(`[data-file-id="${CSS.escape(c.id)}"]`);
  if (!el) { renderMessages(); return; }
  const pct = Math.round((c.progress || 0) * 100);
  const st = el.querySelector(".file-status");
  if (st && !c.url) {
    st.textContent = {
      waiting: "WAITING FOR ACCEPT…", declined: "DECLINED",
      sending: `SENDING ${pct}%`, receiving: `RECEIVING ${pct}%`,
      done: c.dir === "in" ? "DOWNLOADED" : "SENT", error: "FAILED"
    }[c.status] || c.status;
  }
  const bar = el.querySelector(".file-bar i");
  if (bar) bar.style.width = pct + "%";
  if (c.status === "done" || c.status === "declined" || c.status === "error") renderMessages();
}

async function offerFile(file) {
  if (!file) return;
  if (state.ended || !state.me.name) return;
  if (!onlinePeers().length) { toast("No peer connected — wait for the other machine, then drop the file again."); return; }
  if (file.size > FILE_MAX) { toast(`File too large (${fmtSize(file.size)}). Limit is ${fmtSize(FILE_MAX)}.`); return; }
  const fileId = "f" + Date.now().toString(36) + newId(8);
  const card = {
    isFile: true, id: fileId, clientId, name: state.me.name,
    fileName: file.name, size: file.size, dir: "out",
    status: "waiting", progress: 0, clientTs: Date.now(), url: null
  };
  state.fileCards.push(card);
  outgoingFiles.set(fileId, { file, card, started: false });
  renderMessages();
  const sha = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer())));
  sendAll("file", {
    t: "offer", fileId, from: clientId, name: state.me.name,
    fileName: file.name, size: file.size, mime: file.type || "application/octet-stream",
    chunks: Math.max(1, Math.ceil(file.size / FILE_CHUNK)), sha
  });
}

async function streamFile(fileId) {
  const out = outgoingFiles.get(fileId);
  if (!out || out.started) return;
  out.started = true;
  const { file, card } = out;
  card.status = "sending"; updateFileCard(card);
  const buf = new Uint8Array(await file.arrayBuffer());
  const total = Math.max(1, Math.ceil(buf.length / FILE_CHUNK));
  try {
    for (let i = 0; i < total; i++) {
      // Chờ bộ đệm relay xả bớt để không dồn ứ bộ nhớ khi file lớn.
      while (state.relay?.sockets?.some((ws) => ws.bufferedAmount > 2 * 1024 * 1024)) {
        await new Promise((r) => setTimeout(r, 120));
      }
      const part = buf.subarray(i * FILE_CHUNK, (i + 1) * FILE_CHUNK);
      await sendAll("file", { t: "chunk", fileId, idx: i, data: b64(part) });
      card.progress = (i + 1) / total;
      updateFileCard(card);
    }
    card.status = "done"; card.progress = 1;
  } catch {
    card.status = "error";
  }
  updateFileCard(card);
  outgoingFiles.delete(fileId);
}

function handleFileFrame(d) {
  if (!d || !d.t || d.from === clientId) return;
  if (d.t === "offer") {
    if (incomingFiles.has(d.fileId)) return;  // trùng qua hai đường
    const card = {
      isFile: true, id: d.fileId, clientId: d.from, name: d.name,
      fileName: d.fileName, size: d.size, dir: "in",
      status: "waiting", progress: 0, clientTs: Date.now(), url: null
    };
    incomingFiles.set(d.fileId, {
      meta: d, chunks: new Array(d.chunks), received: 0, card, accepted: false
    });
    state.fileCards.push(card);
    renderMessages();
    pendingOffer = d;
    $("fileDialogText").innerHTML =
      `<b>${esc(d.name)}</b> wants to send you a file:<br><br>` +
      `▸ ${esc(d.fileName)} (${fmtSize(d.size)})<br><br>Accept and download it?`;
    $("fileDialog").classList.add("open");
  } else if (d.t === "accept") {
    streamFile(d.fileId);
  } else if (d.t === "decline") {
    const out = outgoingFiles.get(d.fileId);
    if (out && !out.started) {
      out.card.status = "declined"; updateFileCard(out.card);
      outgoingFiles.delete(d.fileId);
      toast("The other machine declined the file.");
    }
  } else if (d.t === "chunk") {
    const inc = incomingFiles.get(d.fileId);
    if (!inc || !inc.accepted || inc.chunks[d.idx]) return;
    inc.chunks[d.idx] = unb64(d.data);
    inc.received++;
    inc.card.status = "receiving";
    inc.card.progress = inc.received / inc.meta.chunks;
    updateFileCard(inc.card);
    if (inc.received >= inc.meta.chunks) finishIncoming(d.fileId);
  }
}

async function finishIncoming(fileId) {
  const inc = incomingFiles.get(fileId);
  if (!inc) return;
  incomingFiles.delete(fileId);
  const blob = new Blob(inc.chunks, { type: inc.meta.mime });
  const sha = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer())));
  if (inc.meta.sha && sha !== inc.meta.sha) {
    inc.card.status = "error"; updateFileCard(inc.card);
    toast("File checksum mismatch — transfer corrupted, ask them to send again.");
    return;
  }
  inc.card.url = URL.createObjectURL(blob);
  inc.card.status = "done"; inc.card.progress = 1;
  updateFileCard(inc.card);
  const a = document.createElement("a");
  a.href = inc.card.url; a.download = inc.meta.fileName;
  document.body.appendChild(a); a.click(); a.remove();
  toast(`Downloaded ${inc.meta.fileName}.`);
}

$("fileAcceptBtn").addEventListener("click", () => {
  $("fileDialog").classList.remove("open"); refocusComposer();
  if (!pendingOffer) return;
  const inc = incomingFiles.get(pendingOffer.fileId);
  if (inc) { inc.accepted = true; inc.card.status = "receiving"; updateFileCard(inc.card); }
  sendAll("file", { t: "accept", fileId: pendingOffer.fileId, from: clientId });
  pendingOffer = null;
});
$("fileDeclineBtn").addEventListener("click", () => {
  $("fileDialog").classList.remove("open"); refocusComposer();
  if (!pendingOffer) return;
  const inc = incomingFiles.get(pendingOffer.fileId);
  if (inc) { inc.card.status = "declined"; updateFileCard(inc.card); incomingFiles.delete(pendingOffer.fileId); }
  sendAll("file", { t: "decline", fileId: pendingOffer.fileId, from: clientId });
  pendingOffer = null;
});

/* Kéo file vào cửa sổ chat + nút FILE (cho điện thoại) */
let dragDepth = 0;
window.addEventListener("dragenter", (e) => {
  if (![...(e.dataTransfer?.types || [])].includes("Files")) return;
  e.preventDefault();
  if (++dragDepth === 1) $("dropOverlay").classList.add("open");
});
window.addEventListener("dragover", (e) => {
  if ([...(e.dataTransfer?.types || [])].includes("Files")) e.preventDefault();
});
window.addEventListener("dragleave", () => {
  if (--dragDepth <= 0) { dragDepth = 0; $("dropOverlay").classList.remove("open"); }
});
window.addEventListener("drop", (e) => {
  e.preventDefault();
  dragDepth = 0; $("dropOverlay").classList.remove("open");
  const files = [...(e.dataTransfer?.files || [])];
  files.forEach((f, i) => setTimeout(() => offerFile(f), i * 400));
});
$("fileBtn").addEventListener("click", () => $("fileInput").click());
$("fileInput").addEventListener("change", (e) => {
  [...e.target.files].forEach((f, i) => setTimeout(() => offerFile(f), i * 400));
  e.target.value = "";
});


/* Luôn giữ focus ở ô gõ chat (trừ khi đang dùng ô nhập/nút/dialog khác) */
function refocusComposer() {
  if (state.ended || $("room").hidden || $("pane-chat").hidden) return;
  if (document.querySelector(".dialog-backdrop.open")) return;
  const ae = document.activeElement;
  if (ae && ae !== $("composerInput") && ae.matches("input, textarea, select")) return;
  $("composerInput").focus({ preventScroll: true });
}
document.addEventListener("click", (e) => {
  if (e.target.closest("input, textarea, select, button, a, .dialog-backdrop")) return;
  if (window.getSelection()?.toString()) return;  // đang bôi đen chữ thì để yên
  refocusComposer();
});
window.addEventListener("focus", refocusComposer);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refocusComposer(); });
$("composerInput").addEventListener("blur", () => setTimeout(refocusComposer, 0));


/* Mưa chữ Matrix quanh màn hình; khi truyền file thì chữ sáng và dày hơn,
   giả lập dữ liệu rơi xuống. Tắt theo nút CRT / prefers-reduced-motion. */
(() => {
  const canvas = $("matrixRain");
  const ctx = canvas.getContext("2d");
  const CHARS = "アィウェオカキクケコサシスセソタチツテトナニヌネノ0123456789ABCDEF<>/\\|+=*";
  const FONT = 16, COLW = 20;
  let cols = [], W = 0, H = 0, intensity = 0, last = 0;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function resize() {
    W = canvas.width = innerWidth; H = canvas.height = innerHeight;
    const n = Math.ceil(W / COLW);
    cols = Array.from({ length: n }, (_, i) => cols[i] || {
      y: Math.random() * H * 1.4 - H * 0.4, speed: 40 + Math.random() * 90,
      len: 8 + Math.random() * 18
    });
  }
  resize();
  addEventListener("resize", resize);
  function transferring() {
    return state.fileCards.some((c) => c.status === "sending" || c.status === "receiving");
  }
  function frame(t) {
    requestAnimationFrame(frame);
    if (reduced || document.hidden || document.body.classList.contains("rain-off")) return;
    if (t - last < 50) return;  // ~20fps, ưu tiên nhẹ máy
    const dt = Math.min(50, t - last); last = t;
    intensity += ((transferring() ? 1 : 0) - intensity) * 0.04;
    ctx.fillStyle = `rgba(2,6,4,${0.16 - intensity * 0.07})`;
    ctx.fillRect(0, 0, W, H);
    ctx.font = FONT + "px 'JetBrains Mono', monospace";
    const activeRatio = 0.55 + intensity * 0.45;
    cols.forEach((col, i) => {
      if ((i % 20) / 20 > activeRatio && intensity < 0.95) return;
      const x = i * COLW;
      const speed = col.speed * (1 + intensity * 1.6);
      col.y += speed * dt / 1000;
      if (col.y - col.len * FONT > H) {
        col.y = Math.random() * -160;
        col.speed = 40 + Math.random() * 90;
        col.len = 8 + Math.random() * 18;
      }
      const headRow = Math.floor(col.y / FONT);
      for (let j = 0; j < col.len; j++) {
        const y = (headRow - j) * FONT;
        if (y < -FONT || y > H + FONT) continue;
        const ch = CHARS[(Math.random() * CHARS.length) | 0];
        if (j === 0) {
          ctx.fillStyle = intensity > 0.3 ? "#eaffef" : "#b9ffd0";
        } else {
          const fade = 1 - j / col.len;
          const a = (0.10 + fade * 0.30) * (1 + intensity * 1.1);
          ctx.fillStyle = `rgba(51,255,102,${Math.min(0.85, a)})`;
        }
        ctx.fillText(ch, x, y);
      }
    });
  }
  requestAnimationFrame(frame);
})();


/* Nền mạch PCB tĩnh sau màn hình CRT: vẽ một lần (và khi đổi kích thước),
   không vòng lặp nên gần như không tốn CPU. Hạt giống cố định để mạch
   không đổi hình mỗi lần vẽ lại. */
function drawCircuit() {
  const canvas = $("circuitBg");
  if (!canvas || document.body.classList.contains("circuit-off")) return;
  const W = canvas.width = innerWidth, H = canvas.height = innerHeight;
  const ctx = canvas.getContext("2d");
  let seed = 1984;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const G = 24;

  /* Lớp nền bo mạch: xanh sẫm có chiều sâu, sáng nhẹ quanh khung chat */
  const substrate = ctx.createRadialGradient(W / 2, H * 0.42, 80, W / 2, H * 0.42, Math.max(W, H) * 0.75);
  substrate.addColorStop(0, "#071a0d");
  substrate.addColorStop(0.55, "#04120a");
  substrate.addColorStop(1, "#010503");
  ctx.fillStyle = substrate;
  ctx.fillRect(0, 0, W, H);
  // Vân sợi thủy tinh rất mờ của phíp đồng.
  ctx.strokeStyle = "rgba(90,200,130,.035)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = -H; x < W; x += 7) { ctx.moveTo(x, 0); ctx.lineTo(x + H, H); }
  for (let x = 0; x < W + H; x += 7) { ctx.moveTo(x, 0); ctx.lineTo(x - H, H); }
  ctx.stroke();
  // Vùng đồng phủ mát (ground plane) gạch chéo thưa ở vài góc.
  for (let i = 0; i < 5; i++) {
    const gx = rnd() * W, gy = rnd() * H, gw = 140 + rnd() * 260, gh = 90 + rnd() * 180;
    ctx.save();
    ctx.beginPath(); ctx.rect(gx, gy, gw, gh); ctx.clip();
    ctx.strokeStyle = "rgba(51,255,102,.05)";
    ctx.beginPath();
    for (let x = gx - gh; x < gx + gw; x += 9) { ctx.moveTo(x, gy + gh); ctx.lineTo(x + gh, gy); }
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = "rgba(51,255,102,.10)";
    ctx.strokeRect(gx, gy, gw, gh);
  }

  /* Đường mạch có chiều sâu: bóng đổ dưới, thân mạch, vệt sáng trên */
  const traces = Math.round(W * H / 24000);
  const pads = [];
  for (let i = 0; i < traces; i++) {
    let x = Math.round(rnd() * W / G) * G, y = Math.round(rnd() * H / G) * G;
    const bright = rnd() < 0.16;
    const pts = [[x, y]];
    const segs = 2 + (rnd() * 4 | 0);
    let dir = (rnd() * 4 | 0);
    for (let j = 0; j < segs; j++) {
      const len = (2 + (rnd() * 9 | 0)) * G;
      const dx = [1, 0, -1, 0][dir], dy = [0, 1, 0, -1][dir];
      if (rnd() < 0.3) { x += dx * len * 0.7 + (dy ? len * 0.7 : 0); y += dy * len * 0.7 + (dx ? len * 0.7 : 0); }
      else { x += dx * len; y += dy * len; }
      pts.push([x, y]);
      dir = (dir + (rnd() < 0.5 ? 1 : 3)) % 4;
    }
    const path = (ox, oy) => {
      ctx.beginPath();
      pts.forEach(([px, py], k) => k ? ctx.lineTo(px + ox, py + oy) : ctx.moveTo(px + ox, py + oy));
      ctx.stroke();
    };
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(0,0,0,.55)"; ctx.lineWidth = 3.4; path(1.5, 2);
    ctx.strokeStyle = bright ? "rgba(46,160,84,.55)" : "rgba(30,110,60,.42)";
    ctx.lineWidth = 2.6; path(0, 0);
    ctx.strokeStyle = bright ? "rgba(150,255,190,.38)" : "rgba(110,230,160,.20)";
    ctx.lineWidth = 0.9; path(-0.6, -0.8);
    pads.push([x, y, bright]);
    if (rnd() < 0.5) pads.push([pts[0][0], pts[0][1], false]);
  }
  // Pad/via kim loại: vòng sáng, lỗ tối có bóng trong.
  for (const [x, y, bright] of pads) {
    const r = bright ? 4 : 3.2;
    const g = ctx.createRadialGradient(x - 1, y - 1, 0.5, x, y, r);
    g.addColorStop(0, bright ? "rgba(210,255,225,.85)" : "rgba(150,230,180,.55)");
    g.addColorStop(0.7, "rgba(60,160,95,.45)");
    g.addColorStop(1, "rgba(20,70,40,.25)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    ctx.fillStyle = "#010503";
    ctx.beginPath(); ctx.arc(x, y, 1.4, 0, 7); ctx.fill();
  }

  /* Linh kiện ở rìa: IC, tụ, điện trở — có bóng và nhãn silkscreen */
  ctx.font = "9px 'JetBrains Mono', monospace";
  const silk = (t, x, y) => { ctx.fillStyle = "rgba(190,255,215,.34)"; ctx.fillText(t, x, y); };
  const chips = Math.max(3, Math.round(W / 340));
  const chipNames = ["TW-84", "74HC595", "MAX232", "NE555", "AT28C64", "LM7805"];
  for (let i = 0; i < chips; i++) {
    const cw = 72 + rnd() * 76, ch = 28 + rnd() * 24;
    const x = rnd() < 0.5 ? 20 + rnd() * 56 : W - cw - 20 - rnd() * 56;
    const y = rnd() * (H - ch - 48) + 24;
    // Chân IC kim loại.
    const pins = Math.floor(cw / 12);
    for (let p = 0; p < pins; p++) {
      const px = x + 8 + p * 12;
      const pg = ctx.createLinearGradient(px, y - 9, px, y + ch + 9);
      pg.addColorStop(0, "rgba(170,220,190,.55)");
      pg.addColorStop(0.5, "rgba(90,150,115,.35)");
      pg.addColorStop(1, "rgba(170,220,190,.55)");
      ctx.fillStyle = pg;
      ctx.fillRect(px - 1.6, y - 9, 3.2, 9);
      ctx.fillRect(px - 1.6, y + ch, 3.2, 9);
    }
    // Thân IC: bóng đổ, mặt trên sáng dần, vát cạnh.
    ctx.fillStyle = "rgba(0,0,0,.6)";
    ctx.fillRect(x + 4, y + 6, cw, ch);
    const body = ctx.createLinearGradient(x, y, x, y + ch);
    body.addColorStop(0, "#16281b");
    body.addColorStop(0.45, "#0b1a10");
    body.addColorStop(1, "#050d07");
    ctx.fillStyle = body;
    ctx.fillRect(x, y, cw, ch);
    ctx.strokeStyle = "rgba(140,255,190,.30)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
    ctx.fillStyle = "rgba(200,255,220,.16)";
    ctx.fillRect(x + 2, y + 2, cw - 4, 2);
    ctx.fillStyle = "rgba(190,255,215,.5)";
    ctx.beginPath(); ctx.arc(x + 9, y + 9, 2.4, 0, 7); ctx.fill();
    ctx.fillStyle = "rgba(190,255,215,.42)";
    ctx.font = "10px 'JetBrains Mono', monospace";
    ctx.fillText(chipNames[i % chipNames.length], x + 16, y + ch / 2 + 3);
    ctx.font = "9px 'JetBrains Mono', monospace";
    silk("U" + (i + 1), x + 2, y - 13);
  }
  // Tụ điện tròn: vỏ gradient, rãnh chữ thập trên đầu.
  const caps = Math.max(4, Math.round(W / 260));
  for (let i = 0; i < caps; i++) {
    const r = 9 + rnd() * 8;
    const x = rnd() < 0.5 ? 26 + rnd() * 90 : W - 26 - rnd() * 90;
    const y = rnd() * (H - 60) + 30;
    ctx.fillStyle = "rgba(0,0,0,.55)";
    ctx.beginPath(); ctx.arc(x + 3, y + 4, r, 0, 7); ctx.fill();
    const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.15, x, y, r);
    g.addColorStop(0, "#2c4a34");
    g.addColorStop(0.65, "#12271a");
    g.addColorStop(1, "#060f09");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    ctx.strokeStyle = "rgba(150,255,195,.35)";
    ctx.stroke();
    ctx.strokeStyle = "rgba(190,255,215,.30)";
    ctx.beginPath();
    ctx.moveTo(x - r * 0.55, y); ctx.lineTo(x + r * 0.55, y);
    ctx.moveTo(x, y - r * 0.55); ctx.lineTo(x, y + r * 0.55);
    ctx.stroke();
    silk("C" + (i + 3), x - r, y - r - 5);
  }
  // Điện trở: thân bo tròn, vạch màu mờ, chân dây hai đầu.
  const res = Math.max(4, Math.round(W / 300));
  const bands = ["rgba(200,90,70,.55)", "rgba(210,170,80,.55)", "rgba(120,90,200,.5)", "rgba(90,190,120,.55)"];
  for (let i = 0; i < res; i++) {
    const x = rnd() < 0.5 ? 30 + rnd() * 80 : W - 84 - rnd() * 80;
    const y = rnd() * (H - 60) + 30;
    ctx.strokeStyle = "rgba(170,220,190,.45)";
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(x - 16, y); ctx.lineTo(x + 54, y); ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,.55)";
    ctx.beginPath(); ctx.roundRect(x + 3, y - 4, 38, 12, 6); ctx.fill();
    const g = ctx.createLinearGradient(x, y - 7, x, y + 7);
    g.addColorStop(0, "#3a3226"); g.addColorStop(0.5, "#241e14"); g.addColorStop(1, "#120e08");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.roundRect(x, y - 7, 38, 14, 7); ctx.fill();
    bands.forEach((b, k) => { ctx.fillStyle = b; ctx.fillRect(x + 7 + k * 8, y - 6, 3.4, 12); });
    silk("R" + (i + 7), x + 2, y - 12);
  }
  // Chữ silkscreen của bo mạch ở góc dưới.
  ctx.fillStyle = "rgba(190,255,215,.30)";
  ctx.font = "11px 'JetBrains Mono', monospace";
  ctx.fillText("TERMINAL WHISPER  REV 1.0", 22, H - 20);
  ctx.fillText("J1  PWR", W - 92, 30);

  /* Gắn kết với khung chat: quầng sáng mờ ôm quanh cột nội dung,
     mạch chìm dần ra xa để mắt tập trung vào màn hình. */
  const crt = document.querySelector(".crt");
  if (crt) {
    const r = crt.getBoundingClientRect();
    const glow = ctx.createRadialGradient(
      W / 2, H / 2, Math.min(r.width, r.height) * 0.32,
      W / 2, H / 2, Math.max(W, H) * 0.72);
    glow.addColorStop(0, "rgba(51,255,102,.055)");
    glow.addColorStop(0.6, "rgba(51,255,102,.015)");
    glow.addColorStop(1, "rgba(0,0,0,.42)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "rgba(51,255,102,.10)";
    ctx.lineWidth = 1;
    ctx.strokeRect(r.left - 6.5, r.top - 6.5, r.width + 13, r.height + 13);
  }
}
let circuitResizeTimer = 0;
addEventListener("resize", () => {
  clearTimeout(circuitResizeTimer);
  circuitResizeTimer = setTimeout(drawCircuit, 200);
});

/* ---------------- Khởi động ---------------- */
$("geminiKey").value = localStorage.getItem("chatnhanh:geminiKey") || "";
if (!roomId) {
  show("landing");
  $("newRoomName").value = localStorage.getItem("chatnhanh:name") || "";
  setStatus("READY", DEMO
    ? "Demo mode: create a room, then open the link in a second tab"
    : "Create a room, send the link to the other machine", "");
} else {
  const saved = loadSession();
  restoreSession(saved);
  if (saved?.myName) {
    enterRoom(saved.myName);   // tải lại trang giữa phiên: vào thẳng, dữ liệu còn nguyên
  } else {
    show("join");
    $("joinTitle").textContent = state.title || "Join room";
    $("joinName").value = localStorage.getItem("chatnhanh:name") || "";
    setStatus("WAITING TO JOIN", DEMO
      ? "Enter your name to join the demo room"
      : "Enter your name to connect to the other machine", "amber");
    if (!DEMO && !roomPassword) {
      document.querySelector("#join .note").textContent =
        "This link is missing the password after #. Ask the room creator for the full link, otherwise the two machines cannot find each other.";
    }
    $("joinName").focus();
  }
}
refreshCounts();

if (params.get("test") === "1") window.__secp = SECP;
