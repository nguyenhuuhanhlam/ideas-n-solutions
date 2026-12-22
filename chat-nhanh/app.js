/* Chat nhanh — P2P, không máy chủ lưu trữ.
   - Hai máy nối thẳng bằng WebRTC qua Trystero (vendor/trystero.mjs):
     relay Nostr công cộng chỉ làm khâu bắt tay, tin nhắn đi thẳng 2 máy.
   - Link phòng: ?room=<mã>#<mật khẩu> — mật khẩu sau dấu # không gửi
     lên máy chủ nào; ai có đủ link mới vào được.
   - Dữ liệu phiên nằm ở cả hai máy (RAM + sessionStorage): tải lại trang
     không mất, đóng tab là mất, nút Kết thúc phiên hủy ở cả hai máy.
   - ?demo=1: chat giữa các tab cùng trình duyệt (BroadcastChannel) để
     thử giao diện trên một máy.
   - Tóm tắt nhanh / AI Gemini, bảng quyết định, xuất JSON/Markdown. */

import { joinRoom } from "./vendor/trystero.mjs";

const STATUSES = ["Đã thống nhất", "Đang thảo luận", "Chưa thống nhất"];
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
  title: "", createdBy: "", createdAt: 0,
  messages: [],                 // {id, clientId, name, text, clientTs}
  peers: new Map(),             // peerKey -> {clientId, name, joinedAt}
  decision: { summary: "", rows: [], openIssues: [], updatedBy: "", updatedAt: 0 },
  decisionDirty: false,
  transport: null,
  ended: false
};

/* ---------------- Lưu phiên trên máy này ---------------- */
const sessionKey = () => "chatnhanh:session:" + roomId;
function saveSession() {
  if (!roomId || state.ended) return;
  try {
    sessionStorage.setItem(sessionKey(), JSON.stringify({
      title: state.title, createdBy: state.createdBy, createdAt: state.createdAt,
      messages: state.messages, decision: state.decision,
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
      end: this.room.makeAction("end")
    };
    this.act.hello.onMessage((d, ctx) => h.onHello(ctx.peerId, d));
    this.act.msg.onMessage((d) => h.onMsg(d));
    this.act.decision.onMessage((d) => h.onDecision(d));
    this.act.sync.onMessage((d) => h.onSync(d));
    this.act.end.onMessage((d) => h.onEnd(d?.by || "Máy kia"));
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
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const t = new Date();
  const sameDay = d.getDate() === t.getDate() && d.getMonth() === t.getMonth() &&
    d.getFullYear() === t.getFullYear();
  return sameDay ? hm : `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${hm}`;
}
const iso = (ts) => ts ? new Date(ts).toISOString() : null;

function setStatus(main, sub, led) {
  $("statusMain").textContent = main;
  $("statusSub").textContent = sub;
  $("led").className = "ft-led" + (led ? " ft-on" + (led === "green" ? "" : " ft-" + led) : "");
}
function refreshCounts() {
  $("peerCount").textContent = state.transport ? state.transport.peerCount() : 0;
  $("msgCount").textContent = state.messages.length;
}
function refreshStatus() {
  if (state.ended) return;
  const n = state.transport ? state.transport.peerCount() : 0;
  if (n > 0) {
    const names = [...state.peers.values()].map((p) => p.name).filter(Boolean);
    setStatus("ĐÃ NỐI THẲNG", names.length
      ? `Đang nối với ${names.join(", ")} — dữ liệu chỉ ở hai máy`
      : "Đã nối với máy kia — dữ liệu chỉ ở hai máy", "green");
  } else {
    setStatus(DEMO ? "DEMO — CHỜ TAB KIA" : "ĐANG CHỜ MÁY KIA",
      DEMO ? "Mở link demo ở tab thứ hai trên trình duyệt này"
           : "Gửi link cho máy kia, chờ nối thẳng", "amber");
  }
  refreshCounts();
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
  $("roomTitle").textContent = state.title || "Phòng trao đổi";
  document.title = (state.title || "Phòng chat") + " — Chat nhanh";
}
function renderParticipants() {
  const rows = [{
    name: state.me.name, mine: true, joinedAt: state.me.joinedAt,
    host: state.createdBy && state.createdBy === state.me.name
  }, ...[...state.peers.values()].map((p) => ({
    name: p.name || "Đang nối…", mine: false, joinedAt: p.joinedAt,
    host: state.createdBy && state.createdBy === p.name
  }))];
  $("participants").innerHTML = rows.map((p, i) => `
    <li class="${p.mine ? "ft-cur" : ""}">
      <span class="ft-num">${String(i + 1).padStart(2, "0")}</span>
      <span class="ft-led ft-on"></span>
      <span class="ft-nm">${esc(p.name)}${p.mine ? " (bạn)" : ""}</span>
      ${p.host ? '<span class="ft-badge ft-accent">Chủ phòng</span>' : ""}
      <span class="ft-meta">${p.joinedAt ? fmtTime(p.joinedAt) : ""}</span>
    </li>`).join("");
}
function renderMessages() {
  const box = $("messages");
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
  if (!state.messages.length) {
    box.innerHTML = '<div class="empty-note">Chưa có tin nhắn nào.<br>Gửi link phòng cho máy kia rồi bắt đầu trao đổi.</div>';
  } else {
    box.innerHTML = state.messages.map((m) => `
      <div class="msg ${m.clientId === clientId ? "mine" : ""}">
        <div class="meta">[${fmtTime(m.clientTs)}] <b>${esc(m.name)}</b></div>
        <div class="bubble">${esc(m.text)}</div>
      </div>`).join("");
    if (nearBottom || state.messages[state.messages.length - 1]?.clientId === clientId) {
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
      <td><textarea class="ft-input" rows="2" data-f="content" placeholder="Nội dung đã thống nhất…">${esc(r.content)}</textarea></td>
      <td><input class="ft-input" data-f="parties" value="${esc(r.parties)}" placeholder="Các bên"></td>
      <td><select class="ft-select" data-f="status">${STATUSES.map((s) =>
        `<option ${s === r.status ? "selected" : ""}>${s}</option>`).join("")}</select></td>
      <td><input class="ft-input" data-f="note" value="${esc(r.note)}" placeholder="Ghi chú"></td>
      <td><button class="del" type="button" data-del="${i}" title="Xóa dòng">✕</button></td>
    </tr>`).join("");
  $("decisionMeta").textContent = d.updatedAt
    ? `Bảng quyết định cập nhật lần cuối bởi ${d.updatedBy || "—"} lúc ${fmtTime(d.updatedAt)}.`
    : "Chưa có bảng quyết định nào được lưu trong phiên này.";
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
    title: state.title, createdBy: state.createdBy, createdAt: state.createdAt
  };
}
function syncPayload() {
  return {
    title: state.title, createdBy: state.createdBy, createdAt: state.createdAt,
    messages: state.messages, decision: state.decision
  };
}
function adoptRoomMeta(d) {
  if (!d) return;
  if (!state.title && d.title) state.title = d.title;
  if (!state.createdBy && d.createdBy) state.createdBy = d.createdBy;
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
    toast(`Bảng quyết định vừa được ${d.updatedBy || "máy kia"} cập nhật. Bạn đang sửa dở — bấm Lưu sẽ ghi đè bản đó.`);
    return false;
  }
  state.decision = d;
  renderDecision();
  return true;
}

const handlers = {
  onPeerJoin(peerKey) {
    // Máy kia vừa nối: giới thiệu mình + gửi toàn bộ dữ liệu phiên hiện có,
    // để cả hai máy luôn giữ bản đầy đủ như nhau.
    state.transport.send("hello", helloPayload(), peerKey);
    state.transport.send("sync", syncPayload(), peerKey);
    refreshStatus();
  },
  onPeerLeave(peerKey) {
    const p = state.peers.get(peerKey);
    state.peers.delete(peerKey);
    if (p?.name) toast(`${p.name} đã rời phiên. Dữ liệu trên máy này vẫn còn đến khi kết thúc phiên.`);
    renderParticipants(); refreshStatus();
  },
  onHello(peerKey, d) {
    if (!d) return;
    state.peers.set(peerKey, { clientId: d.clientId, name: d.name, joinedAt: d.joinedAt });
    adoptRoomMeta(d);
    renderTitle(); renderParticipants(); refreshStatus(); saveSession();
  },
  onMsg(m) {
    if (mergeMessages([m])) { renderMessages(); saveSession(); }
  },
  onDecision(d) {
    if (mergeDecision(d)) { saveSession(); toast("Bảng quyết định đã được máy kia cập nhật."); }
  },
  onSync(d) {
    if (!d) return;
    adoptRoomMeta(d);
    const added = mergeMessages(d.messages);
    mergeDecision(d.decision);
    renderTitle(); renderMessages(); saveSession();
    if (added) toast(`Đã đồng bộ ${added} tin nhắn từ máy kia.`);
  },
  onEnd(by) {
    finishSession(`${by} đã kết thúc phiên. Dữ liệu phiên đã bị hủy trên cả hai máy.`);
  },
  onError(e) {
    if (state.ended || (state.transport && state.transport.peerCount() > 0)) return;
    if (e?.code === "peer-connect-failed") {
      setStatus("CHƯA NỐI ĐƯỢC",
        "Hai máy thấy nhau nhưng mạng chặn nối thẳng (NAT/tường lửa). Thử đổi mạng Wi-Fi/4G ở một trong hai máy.", "red");
    } else if (e?.code === "relay-failed") {
      setStatus("CHƯA NỐI ĐƯỢC",
        "Chưa tới được relay bắt tay — kiểm tra mạng rồi chờ, app tự thử lại.", "red");
    }
    refreshCounts();
  }
};

/* ---------------- Vào / kết thúc phiên ---------------- */
function enterRoom(name) {
  state.me.name = name;
  if (!state.me.joinedAt) state.me.joinedAt = Date.now();
  localStorage.setItem("chatnhanh:name", name);
  state.transport = DEMO ? new DemoTransport(roomId) : new P2PTransport(roomId, roomPassword);
  $("modeBadge").textContent = DEMO ? "DEMO" : "P2P";
  show("room");
  renderAll();
  saveSession();
  try {
    state.transport.start(handlers);
    // Demo: tự giới thiệu để tab kia biết; P2P giới thiệu khi có peer nối vào.
    if (DEMO) state.transport.send("hello", helloPayload());
  } catch (err) {
    console.warn(err);
    setStatus("CHƯA NỐI ĐƯỢC", "Không khởi tạo được kết nối ngang hàng trên trình duyệt này.", "red");
  }
  refreshStatus();
  $("composerInput").focus();
}

async function finishSession(text) {
  if (state.ended) return;
  state.ended = true;
  try { await state.transport?.close(); } catch {}
  sessionStorage.removeItem(sessionKey());
  state.messages = []; state.peers.clear();
  state.decision = { summary: "", rows: [], openIssues: [], updatedBy: "", updatedAt: 0 };
  show("ended");
  $("endedText").textContent = text;
  setStatus("PHIÊN ĐÃ KẾT THÚC", "Dữ liệu phiên đã hủy trên máy này", "");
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
  if (!msgs.length) { toast("Chưa có tin nhắn nào để tóm tắt."); return; }
  const names = [...new Set(msgs.map((m) => m.name))];
  const rows = [], openIssues = [];
  for (const m of msgs) {
    const t = m.text.toLowerCase();
    const strong = STRONG.some((k) => t.includes(k));
    const weak = WEAK.some((k) => t.includes(k));
    if (strong || weak) {
      rows.push({
        content: m.text, parties: names.join(", "),
        status: strong ? "Đã thống nhất" : "Đang thảo luận",
        note: `${m.name} nêu lúc ${fmtTime(m.clientTs)}`
      });
    } else if (m.text.includes("?") || t.includes("chưa rõ") || t.includes("chưa thống nhất")) {
      openIssues.push(`${m.name}: ${m.text}`);
    }
  }
  const span = `${fmtTime(msgs[0].clientTs)} – ${fmtTime(msgs[msgs.length - 1].clientTs)}`;
  state.decision = {
    summary: `Cuộc trao đổi "${state.title}" gồm ${names.length} người (${names.join(", ")}), ` +
      `${msgs.length} tin nhắn trong khoảng ${span}. ` +
      (rows.length
        ? `Ghi nhận ${rows.length} ý liên quan đến quyết định/phân công (xem bảng dưới, cần rà soát lại trước khi lưu).`
        : "Chưa ghi nhận ý nào rõ ràng về quyết định trong nội dung chat."),
    rows, openIssues,
    updatedBy: state.decision.updatedBy, updatedAt: state.decision.updatedAt
  };
  state.decisionDirty = true;
  renderDecision(); saveSession();
  toast("Đã tạo tóm tắt nhanh — rà soát bảng rồi bấm “Lưu cho cả hai máy”.");
}

async function aiSummary() {
  const key = $("geminiKey").value.trim();
  if (!key) { toast("Dán khóa Gemini API vào ô bên dưới trước đã."); $("geminiKey").focus(); return; }
  if (!state.messages.length) { toast("Chưa có tin nhắn nào để tóm tắt."); return; }
  localStorage.setItem("chatnhanh:geminiKey", key);
  const btn = $("aiSummaryBtn");
  btn.disabled = true; btn.textContent = "Đang tóm tắt…";
  try {
    const record = buildRecord();
    const prompt = `Bạn là thư ký cuộc họp. Dưới đây là bản ghi JSON của một cuộc trao đổi giữa các bên.
Hãy tóm tắt ý chính và lập bảng quyết định thống nhất giữa các bên.
Chỉ trả về JSON đúng cấu trúc sau, không thêm chữ nào khác:
{"summary":"tóm tắt ngắn gọn ý chính, các điểm đã thống nhất và điểm còn tranh luận",
 "decisions":[{"content":"nội dung quyết định","parties":"các bên liên quan/chịu trách nhiệm","status":"Đã thống nhất|Đang thảo luận|Chưa thống nhất","note":"thời hạn hoặc ghi chú nếu có"}],
 "openIssues":["vấn đề còn mở, chưa thống nhất"]}
Bản ghi JSON:
${JSON.stringify({ room: record.room, participants: record.participants, messages: record.messages })}`;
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
        status: STATUSES.includes(r.status) ? r.status : "Đang thảo luận",
        note: r.note || ""
      })),
      openIssues: parsed.openIssues || [],
      updatedBy: state.decision.updatedBy, updatedAt: state.decision.updatedAt
    };
    state.decisionDirty = true;
    renderDecision(); saveSession();
    toast("AI đã tóm tắt xong — rà soát bảng rồi bấm “Lưu cho cả hai máy”.");
  } catch (err) {
    console.warn(err);
    toast("Tóm tắt AI thất bại: " + err.message);
  } finally {
    btn.disabled = false; btn.textContent = "Tóm tắt bằng AI";
  }
}

/* ---------------- Sự kiện giao diện ---------------- */
const THEMES = ["", "amber", "terminal"];
function applyTheme(t) {
  if (t) document.documentElement.dataset.ftTheme = t;
  else delete document.documentElement.dataset.ftTheme;
  localStorage.setItem("chatnhanh:theme", t);
}
applyTheme(localStorage.getItem("chatnhanh:theme") || "");
$("themeBtn").addEventListener("click", () => {
  const cur = document.documentElement.dataset.ftTheme || "";
  applyTheme(THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length]);
});

$("createRoomBtn").addEventListener("click", () => {
  const title = $("newRoomTitle").value.trim() || "Phòng trao đổi";
  const name = $("newRoomName").value.trim();
  if (!name) { toast("Nhập tên của bạn trước đã."); $("newRoomName").focus(); return; }
  roomId = newId(20);
  roomPassword = DEMO ? "" : newId(24);
  state.title = title; state.createdBy = name; state.createdAt = Date.now();
  state.messages = []; state.peers.clear();
  state.decision = { summary: "", rows: [], openIssues: [], updatedBy: "", updatedAt: 0 };
  history.replaceState(null, "",
    `?room=${roomId}${DEMO ? "&demo=1" : ""}${roomPassword ? "#" + roomPassword : ""}`);
  enterRoom(name);
  toast(DEMO
    ? "Đã tạo phòng demo — mở link này ở tab thứ hai để chat thử."
    : "Đã tạo phòng — bấm “Chia sẻ link” để gửi cho máy kia.");
});

$("joinBtn").addEventListener("click", () => {
  const name = $("joinName").value.trim();
  if (!name) { toast("Nhập tên của bạn trước đã."); $("joinName").focus(); return; }
  enterRoom(name);
});
$("joinName").addEventListener("keydown", (e) => { if (e.key === "Enter") $("joinBtn").click(); });

$("shareBtn").addEventListener("click", async () => {
  const url = location.href;
  try {
    if (navigator.share) { await navigator.share({ title: state.title || "Phòng chat", url }); return; }
    throw new Error("no share");
  } catch {
    await navigator.clipboard.writeText(url);
    toast(DEMO
      ? "Đã sao chép link demo — chỉ mở được trên trình duyệt này."
      : "Đã sao chép link phòng — gửi cho máy kia, giữ nguyên phần sau dấu #.");
  }
});

$("endBtn").addEventListener("click", () => $("endDialog").classList.add("ft-open"));
$("endCancelBtn").addEventListener("click", () => $("endDialog").classList.remove("ft-open"));
$("endDialog").addEventListener("click", (e) => {
  if (e.target === $("endDialog")) $("endDialog").classList.remove("ft-open");
});
$("endConfirmBtn").addEventListener("click", async () => {
  $("endDialog").classList.remove("ft-open");
  // Báo máy kia hủy dữ liệu trước, chờ ngắn cho tin kịp đi rồi mới đóng.
  try {
    await Promise.race([
      Promise.resolve(state.transport?.send("end", { by: state.me.name })),
      new Promise((r) => setTimeout(r, 700))
    ]);
  } catch {}
  finishSession("Bạn đã kết thúc phiên. Dữ liệu phiên đã bị hủy trên cả hai máy.");
});
$("newSessionBtn").addEventListener("click", () => {
  location.href = location.pathname + (DEMO ? "?demo=1" : "");
});

$("tabs").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-pane]");
  if (!btn) return;
  $("tabs").querySelectorAll(".ft-tab").forEach((b) =>
    b.classList.toggle("ft-cur", b === btn));
  for (const p of ["chat", "decision", "json"]) {
    $("pane-" + p).hidden = p !== btn.dataset.pane;
  }
  if (btn.dataset.pane === "json") refreshJsonView();
  if (btn.dataset.pane === "chat") renderMessages();
});

const composerInput = $("composerInput");
composerInput.addEventListener("input", () => {
  composerInput.style.height = "auto";
  composerInput.style.height = Math.min(composerInput.scrollHeight, 130) + "px";
});
composerInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("composer").requestSubmit();
  }
});
$("composer").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = composerInput.value.trim();
  if (!text) return;
  composerInput.value = "";
  composerInput.style.height = "auto";
  const msg = {
    id: "m" + Date.now().toString(36) + newId(6),
    clientId, name: state.me.name, text, clientTs: Date.now()
  };
  state.messages.push(msg);
  renderMessages(); saveSession();
  state.transport?.send("msg", msg);
  if (!state.transport || state.transport.peerCount() === 0) {
    toast("Đã ghi tin trên máy này — máy kia vào phòng sẽ tự đồng bộ.");
  }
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
  state.decision.rows.push({ content: "", parties: "", status: "Đang thảo luận", note: "" });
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
  state.transport?.send("decision", state.decision);
  toast(state.transport && state.transport.peerCount() > 0
    ? "Đã lưu bảng quyết định cho cả hai máy."
    : "Đã lưu trên máy này — máy kia vào phòng sẽ tự đồng bộ.");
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
  toast("Đã tải bản ghi JSON.");
});
$("copyJsonBtn").addEventListener("click", async () => {
  await navigator.clipboard.writeText(JSON.stringify(buildRecord(), null, 2));
  toast("Đã sao chép JSON.");
});
$("refreshJsonBtn").addEventListener("click", refreshJsonView);
$("exportMdBtn").addEventListener("click", () => {
  collectDecisionFromUI();
  const d = state.decision;
  const lines = [
    `# ${state.title || "Phòng trao đổi"} — Tóm tắt & bảng quyết định`,
    "", "## Tóm tắt", d.summary || "(chưa có)",
    "", "## Bảng quyết định thống nhất", "",
    "| Nội dung quyết định | Bên liên quan | Trạng thái | Ghi chú |",
    "|---|---|---|---|",
    ...d.rows.map((r) => `| ${r.content.replace(/\|/g, "\\|")} | ${r.parties} | ${r.status} | ${r.note} |`),
    "", "## Vấn đề còn mở",
    ...(d.openIssues.length ? d.openIssues.map((s) => `- ${s}`) : ["- (không có)"]),
    "",
    `Cập nhật bởi ${d.updatedBy || state.me.name} · ${new Date().toLocaleString("vi-VN")}`
  ];
  download(`quyet-dinh-${roomId}.md`, lines.join("\n"), "text/markdown");
  toast("Đã xuất bảng quyết định dạng Markdown.");
});

/* ---------------- Khởi động ---------------- */
$("geminiKey").value = localStorage.getItem("chatnhanh:geminiKey") || "";
if (!roomId) {
  show("landing");
  $("newRoomName").value = localStorage.getItem("chatnhanh:name") || "";
  setStatus("SẴN SÀNG", DEMO
    ? "Chế độ demo: tạo phòng rồi mở link ở tab thứ hai"
    : "Tạo phòng, gửi link cho máy kia", "");
  if (DEMO) $("demoLink").parentElement.hidden = true;
} else {
  const saved = loadSession();
  restoreSession(saved);
  if (saved?.myName) {
    enterRoom(saved.myName);   // tải lại trang giữa phiên: vào thẳng, dữ liệu còn nguyên
  } else {
    show("join");
    $("joinTitle").textContent = state.title || "Vào phòng";
    $("joinName").value = localStorage.getItem("chatnhanh:name") || "";
    setStatus("CHỜ VÀO PHÒNG", DEMO
      ? "Nhập tên để vào phòng demo"
      : "Nhập tên để nối thẳng tới máy kia", "amber");
    if (!DEMO && !roomPassword) {
      document.querySelector("#join .note").textContent =
        "Link này thiếu phần mật khẩu sau dấu #. Hãy xin lại link đầy đủ từ người tạo phòng, nếu không hai máy sẽ không tìm thấy nhau.";
    }
    $("joinName").focus();
  }
}
refreshCounts();
