"use strict";

/* Phòng chat quyết định
   - Tạo phòng, chia sẻ link: chỉ ai có link mới vào được.
   - Chat realtime qua Firestore (project dev-lab-vm dùng chung); nếu chưa mở
     quyền Rules hoặc mở ?demo=1 thì chạy chế độ demo trên cùng trình duyệt
     (localStorage + BroadcastChannel, chat giữa các tab).
   - Toàn bộ cuộc trao đổi xuất được thành JSON; từ JSON đó tạo tóm tắt và
     bảng quyết định thống nhất (tóm tắt nhanh theo từ khóa, hoặc AI Gemini). */

/* Cấu hình web công khai của Firebase dev-lab-vm (dùng chung với các app khác
   của user; quyền truy cập do Firestore Rules quyết định). */
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyBzQoJ3znj7X0tm1n4n7xZMjXxet5z8_qg",
  authDomain: "dev-lab-vm.firebaseapp.com",
  projectId: "dev-lab-vm",
  storageBucket: "dev-lab-vm.firebasestorage.app",
  messagingSenderId: "1044735325101",
  appId: "1:1044735325101:web:a3da8c2ddff52833dfe724"
};

const STATUSES = ["Đã thống nhất", "Đang thảo luận", "Chưa thống nhất"];
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const params = new URLSearchParams(location.search);
const DEMO = params.get("demo") === "1";
let roomId = params.get("room") || "";

const clientId = (() => {
  let id = localStorage.getItem("chatqd:clientId");
  if (!id) {
    id = "c" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    localStorage.setItem("chatqd:clientId", id);
  }
  return id;
})();

const state = {
  me: { name: "" },
  room: null,            // {title, createdAt, createdBy}
  messages: [],          // {id, clientId, name, text, clientTs}
  participants: [],      // {clientId, name, joinedAt, lastSeen}
  decision: { summary: "", rows: [], openIssues: [], updatedBy: "", updatedAt: 0 },
  decisionDirty: false,
  transport: null
};

let toastTimer = 0;
function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3400);
}

function fmtTime(ts) {
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, "0");
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const today = new Date();
  const sameDay = d.getDate() === today.getDate() && d.getMonth() === today.getMonth() &&
    d.getFullYear() === today.getFullYear();
  return sameDay ? hm : `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${hm}`;
}
const iso = (ts) => ts ? new Date(ts).toISOString() : null;
function nameColor(name) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 65% 38%)`;
}
function newRoomId() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const buf = new Uint8Array(20);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => chars[b % chars.length]).join("");
}

/* ---------------- Transport: Firestore ---------------- */
class FirebaseTransport {
  constructor(id) {
    if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
    this.db = firebase.firestore();
    this.roomRef = this.db.collection("chatRooms").doc(id);
    this.mode = "online";
  }
  async createRoom(title, name) {
    await this.roomRef.set({
      title, createdBy: name,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
  }
  async getRoom() {
    const snap = await this.roomRef.get();
    if (!snap.exists) return null;
    const d = snap.data();
    return {
      title: d.title || "Phòng trao đổi",
      createdBy: d.createdBy || "",
      createdAt: d.createdAt && d.createdAt.toMillis ? d.createdAt.toMillis() : 0,
      decision: d.decision || null
    };
  }
  async join(name) {
    await this.roomRef.collection("participants").doc(clientId).set({
      name, joinedAt: Date.now(), lastSeen: Date.now()
    }, { merge: true });
  }
  heartbeat() {
    this.roomRef.collection("participants").doc(clientId)
      .set({ lastSeen: Date.now() }, { merge: true }).catch(() => {});
  }
  async send(text) {
    await this.roomRef.collection("messages").add({
      clientId, name: state.me.name, text,
      clientTs: Date.now(),
      ts: firebase.firestore.FieldValue.serverTimestamp()
    });
  }
  onMessages(cb) {
    return this.roomRef.collection("messages").orderBy("clientTs")
      .onSnapshot((snap) => cb(snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }))),
        (err) => console.warn("messages listener", err));
  }
  onParticipants(cb) {
    return this.roomRef.collection("participants")
      .onSnapshot((snap) => cb(snap.docs.map((doc) => ({ clientId: doc.id, ...doc.data() }))),
        (err) => console.warn("participants listener", err));
  }
  onRoom(cb) {
    return this.roomRef.onSnapshot((snap) => {
      if (!snap.exists) return;
      const d = snap.data();
      cb({
        title: d.title || "Phòng trao đổi",
        createdBy: d.createdBy || "",
        createdAt: d.createdAt && d.createdAt.toMillis ? d.createdAt.toMillis() : 0,
        decision: d.decision || null
      });
    }, (err) => console.warn("room listener", err));
  }
  async saveDecision(decision) {
    await this.roomRef.set({ decision }, { merge: true });
  }
}

/* ---------------- Transport: demo trên cùng trình duyệt ---------------- */
class LocalTransport {
  constructor(id) {
    this.key = "chatqd:room:" + id;
    this.mode = "demo";
    this.channel = "BroadcastChannel" in window ? new BroadcastChannel("chatqd:" + id) : null;
    this.listeners = { messages: [], participants: [], room: [] };
    const notify = () => this.emitAll();
    if (this.channel) this.channel.onmessage = notify;
    window.addEventListener("storage", (e) => { if (e.key === this.key) notify(); });
  }
  read() {
    try {
      return JSON.parse(localStorage.getItem(this.key)) ||
        { title: "", createdBy: "", createdAt: 0, messages: [], participants: {}, decision: null };
    } catch { return { title: "", createdBy: "", createdAt: 0, messages: [], participants: {}, decision: null }; }
  }
  write(data) {
    localStorage.setItem(this.key, JSON.stringify(data));
    if (this.channel) this.channel.postMessage("change");
    this.emitAll();
  }
  emitAll() {
    const d = this.read();
    this.listeners.messages.forEach((cb) => cb(d.messages));
    this.listeners.participants.forEach((cb) =>
      cb(Object.entries(d.participants).map(([cid, p]) => ({ clientId: cid, ...p }))));
    this.listeners.room.forEach((cb) => cb({
      title: d.title, createdBy: d.createdBy, createdAt: d.createdAt, decision: d.decision
    }));
  }
  async createRoom(title, name) {
    const d = this.read();
    d.title = title; d.createdBy = name; d.createdAt = Date.now();
    this.write(d);
  }
  async getRoom() {
    const d = this.read();
    if (!d.title && !d.createdAt) return null;
    return { title: d.title, createdBy: d.createdBy, createdAt: d.createdAt, decision: d.decision };
  }
  async join(name) {
    const d = this.read();
    const old = d.participants[clientId] || {};
    d.participants[clientId] = { name, joinedAt: old.joinedAt || Date.now(), lastSeen: Date.now() };
    this.write(d);
  }
  heartbeat() {
    const d = this.read();
    if (d.participants[clientId]) {
      d.participants[clientId].lastSeen = Date.now();
      localStorage.setItem(this.key, JSON.stringify(d));
    }
  }
  async send(text) {
    const d = this.read();
    d.messages.push({
      id: "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      clientId, name: state.me.name, text, clientTs: Date.now()
    });
    this.write(d);
  }
  onMessages(cb) { this.listeners.messages.push(cb); cb(this.read().messages); }
  onParticipants(cb) {
    this.listeners.participants.push(cb);
    cb(Object.entries(this.read().participants).map(([cid, p]) => ({ clientId: cid, ...p })));
  }
  onRoom(cb) {
    this.listeners.room.push(cb);
    const d = this.read();
    cb({ title: d.title, createdBy: d.createdBy, createdAt: d.createdAt, decision: d.decision });
  }
  async saveDecision(decision) {
    const d = this.read();
    d.decision = decision;
    this.write(d);
  }
}

/* ---------------- Hiển thị ---------------- */
function show(view) {
  $("landing").hidden = view !== "landing";
  $("join").hidden = view !== "join";
  $("room").hidden = view !== "room";
  $("topActions").hidden = view !== "room";
}

function renderParticipants() {
  const now = Date.now();
  const list = [...state.participants].sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
  $("participants").innerHTML = list.length
    ? list.map((p) => {
        const online = now - (p.lastSeen || 0) < 70000;
        return `<span class="participant ${online ? "online" : "offline"}">
          <span class="dot"></span>${esc(p.name)}${p.clientId === clientId ? " (bạn)" : ""}</span>`;
      }).join("")
    : '<span class="muted small">Chưa có ai trong phòng.</span>';
  $("roomSub").textContent =
    `${list.filter((p) => now - (p.lastSeen || 0) < 70000).length} người đang trực tuyến · ${list.length} người đã vào phòng`;
}

function renderMessages() {
  const box = $("messages");
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
  if (!state.messages.length) {
    box.innerHTML = '<div class="empty-note">Chưa có tin nhắn nào.<br>Gửi link phòng cho các bên rồi bắt đầu trao đổi.</div>';
    return;
  }
  box.innerHTML = state.messages.map((m) => {
    const mine = m.clientId === clientId;
    return `<div class="msg ${mine ? "mine" : ""}">
      <div class="meta"><b style="color:${mine ? "inherit" : nameColor(m.name || "")}">${esc(m.name)}</b> · ${fmtTime(m.clientTs)}</div>
      <div class="bubble">${esc(m.text)}</div>
    </div>`;
  }).join("");
  if (nearBottom || state.messages[state.messages.length - 1]?.clientId === clientId) {
    box.scrollTop = box.scrollHeight;
  }
}

function renderDecision() {
  const d = state.decision;
  if (document.activeElement !== $("summaryText")) $("summaryText").value = d.summary || "";
  if (document.activeElement !== $("openIssues")) {
    $("openIssues").value = (d.openIssues || []).join("\n");
  }
  $("decisionBody").innerHTML = d.rows.map((r, i) => `
    <tr data-i="${i}">
      <td><textarea rows="2" data-f="content" placeholder="Nội dung đã thống nhất…">${esc(r.content)}</textarea></td>
      <td><input data-f="parties" value="${esc(r.parties)}" placeholder="Các bên"></td>
      <td><select data-f="status">${STATUSES.map((s) =>
        `<option ${s === r.status ? "selected" : ""}>${s}</option>`).join("")}</select></td>
      <td><input data-f="note" value="${esc(r.note)}" placeholder="Ghi chú"></td>
      <td><button class="del" type="button" data-del="${i}" title="Xóa dòng">✕</button></td>
    </tr>`).join("");
  $("decisionMeta").textContent = d.updatedAt
    ? `Bảng quyết định cập nhật lần cuối bởi ${d.updatedBy || "—"} lúc ${fmtTime(d.updatedAt)}.`
    : "Chưa có bảng quyết định nào được lưu cho phòng.";
}

function collectDecisionFromUI() {
  state.decision.summary = $("summaryText").value.trim();
  state.decision.openIssues = $("openIssues").value.split("\n").map((s) => s.trim()).filter(Boolean);
  return state.decision;
}

/* ---------------- JSON bản ghi ---------------- */
function buildRecord() {
  collectDecisionFromUI();
  return {
    room: {
      id: roomId,
      title: state.room?.title || "",
      createdBy: state.room?.createdBy || "",
      createdAt: iso(state.room?.createdAt),
      link: location.href
    },
    exportedAt: new Date().toISOString(),
    exportedBy: state.me.name,
    participants: state.participants.map((p) => ({
      name: p.name, clientId: p.clientId,
      joinedAt: iso(p.joinedAt), lastSeen: iso(p.lastSeen)
    })),
    messages: state.messages.map((m) => ({
      id: m.id, sender: m.name, clientId: m.clientId,
      text: m.text, time: iso(m.clientTs)
    })),
    decision: {
      summary: state.decision.summary,
      rows: state.decision.rows,
      openIssues: state.decision.openIssues,
      updatedBy: state.decision.updatedBy,
      updatedAt: iso(state.decision.updatedAt)
    }
  };
}
function refreshJsonView() {
  $("jsonView").textContent = JSON.stringify(buildRecord(), null, 2);
}

/* ---------------- Tóm tắt ---------------- */
const STRONG = ["quyết định", "thống nhất", "nhất trí", "đồng ý", "xác nhận", "chốt"];
const WEAK = ["sẽ làm", "phân công", "chịu trách nhiệm", "giao cho", "hạn chót", "deadline", "trước ngày", "cần làm", "phải làm"];

function quickSummary() {
  const msgs = state.messages;
  if (!msgs.length) { toast("Chưa có tin nhắn nào để tóm tắt."); return; }
  const names = [...new Set(msgs.map((m) => m.name))];
  const rows = [];
  const openIssues = [];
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
    summary: `Cuộc trao đổi "${state.room?.title || ""}" gồm ${names.length} người (${names.join(", ")}), ` +
      `${msgs.length} tin nhắn trong khoảng ${span}. ` +
      (rows.length
        ? `Ghi nhận ${rows.length} ý liên quan đến quyết định/phân công (xem bảng dưới, cần rà soát lại trước khi lưu).`
        : "Chưa ghi nhận ý nào rõ ràng về quyết định trong nội dung chat."),
    rows, openIssues,
    updatedBy: state.decision.updatedBy, updatedAt: state.decision.updatedAt
  };
  state.decisionDirty = true;
  renderDecision();
  toast("Đã tạo tóm tắt nhanh — rà soát bảng rồi bấm “Lưu cho cả phòng”.");
}

async function aiSummary() {
  const key = $("geminiKey").value.trim();
  if (!key) { toast("Dán khóa Gemini API (miễn phí) vào ô bên dưới trước đã."); $("geminiKey").focus(); return; }
  if (!state.messages.length) { toast("Chưa có tin nhắn nào để tóm tắt."); return; }
  localStorage.setItem("chatqd:geminiKey", key);
  const btn = $("aiSummaryBtn");
  btn.disabled = true;
  btn.textContent = "Đang tóm tắt…";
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
    renderDecision();
    toast("AI đã tóm tắt xong — rà soát bảng rồi bấm “Lưu cho cả phòng”.");
  } catch (err) {
    console.warn(err);
    toast("Tóm tắt AI thất bại: " + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Tóm tắt bằng AI";
  }
}

/* ---------------- Vào phòng ---------------- */
function rememberRoom(title) {
  let recent = [];
  try { recent = JSON.parse(localStorage.getItem("chatqd:recent")) || []; } catch {}
  recent = recent.filter((r) => r.id !== roomId);
  recent.unshift({ id: roomId, title, ts: Date.now(), demo: DEMO });
  localStorage.setItem("chatqd:recent", JSON.stringify(recent.slice(0, 8)));
}

async function enterRoom(name) {
  state.me.name = name;
  localStorage.setItem("chatqd:name", name);
  localStorage.setItem("chatqd:name:" + roomId, name);
  const t = state.transport;
  await t.join(name);
  show("room");
  $("roomTitle").textContent = state.room?.title || "Phòng trao đổi";
  document.title = (state.room?.title || "Phòng chat") + " — Phòng chat quyết định";
  const badge = $("modeBadge");
  badge.textContent = t.mode === "demo" ? "Chế độ demo" : "Trực tuyến";
  badge.classList.toggle("demo", t.mode === "demo");
  rememberRoom(state.room?.title || "Phòng trao đổi");

  t.onMessages((msgs) => { state.messages = msgs; renderMessages(); });
  t.onParticipants((list) => { state.participants = list; renderParticipants(); });
  t.onRoom((room) => {
    state.room = room;
    $("roomTitle").textContent = room.title;
    if (room.decision && room.decision.updatedAt !== state.decision.updatedAt) {
      if (state.decisionDirty) {
        toast(`Bảng quyết định vừa được ${room.decision.updatedBy || "người khác"} cập nhật. Bạn đang sửa dở — bấm Lưu sẽ ghi đè bản đó.`);
      } else {
        state.decision = room.decision;
        renderDecision();
      }
    }
  });
  setInterval(() => { t.heartbeat(); renderParticipants(); }, 25000);
  renderDecision();
  $("composerInput").focus();
}

function setupError(err) {
  console.warn(err);
  $("setupBanner").hidden = false;
  toast("Chưa kết nối được máy chủ chat — xem hướng dẫn phía trên.");
}

async function boot() {
  state.transport = DEMO ? new LocalTransport(roomId || "demo") : new FirebaseTransport(roomId || "new");
  $("geminiKey").value = localStorage.getItem("chatqd:geminiKey") || "";

  if (!roomId) {
    show("landing");
    $("newRoomName").value = localStorage.getItem("chatqd:name") || "";
    let recent = [];
    try { recent = JSON.parse(localStorage.getItem("chatqd:recent")) || []; } catch {}
    if (recent.length) {
      $("recentCard").hidden = false;
      $("recentList").innerHTML = recent.map((r) =>
        `<li><a href="?room=${r.id}${r.demo ? "&demo=1" : ""}"><b>${esc(r.title)}</b>
         <span>${fmtTime(r.ts)}${r.demo ? " · demo" : ""}</span></a></li>`).join("");
    }
    return;
  }

  try {
    state.room = await state.transport.getRoom();
  } catch (err) {
    setupError(err);
    show("join");
    return;
  }
  if (!state.room) {
    show("landing");
    toast(DEMO
      ? "Phòng demo này chưa tồn tại trên máy này — tạo phòng mới ở dưới."
      : "Link phòng không tồn tại hoặc đã bị xóa.");
    return;
  }
  const savedName = localStorage.getItem("chatqd:name:" + roomId);
  if (savedName) {
    try { await enterRoom(savedName); } catch (err) { setupError(err); show("join"); }
  } else {
    $("joinTitle").textContent = state.room.title;
    $("joinName").value = localStorage.getItem("chatqd:name") || "";
    show("join");
    $("joinName").focus();
  }
}

/* ---------------- Sự kiện ---------------- */
$("createRoomBtn").addEventListener("click", async () => {
  const title = $("newRoomTitle").value.trim() || "Phòng trao đổi";
  const name = $("newRoomName").value.trim();
  if (!name) { toast("Nhập tên của bạn trước đã."); $("newRoomName").focus(); return; }
  roomId = newRoomId();
  state.transport = DEMO ? new LocalTransport(roomId) : new FirebaseTransport(roomId);
  const btn = $("createRoomBtn");
  btn.disabled = true;
  try {
    await state.transport.createRoom(title, name);
    history.replaceState(null, "", `?room=${roomId}${DEMO ? "&demo=1" : ""}`);
    state.room = await state.transport.getRoom();
    await enterRoom(name);
    toast("Đã tạo phòng — bấm “Chia sẻ link” để gửi cho các bên.");
  } catch (err) {
    setupError(err);
  } finally {
    btn.disabled = false;
  }
});

$("joinBtn").addEventListener("click", async () => {
  const name = $("joinName").value.trim();
  if (!name) { toast("Nhập tên của bạn trước đã."); $("joinName").focus(); return; }
  try {
    if (!state.room) state.room = await state.transport.getRoom();
    await enterRoom(name);
  } catch (err) { setupError(err); }
});
$("joinName").addEventListener("keydown", (e) => { if (e.key === "Enter") $("joinBtn").click(); });

$("useDemoBtn").addEventListener("click", () => {
  const q = new URLSearchParams(location.search);
  q.set("demo", "1");
  location.search = q.toString();
});
$("copyRulesBtn").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("rulesText").textContent.trim());
  toast("Đã sao chép đoạn Rules.");
});

$("shareBtn").addEventListener("click", async () => {
  const url = location.href;
  try {
    if (navigator.share) { await navigator.share({ title: state.room?.title || "Phòng chat", url }); return; }
    throw new Error("no share");
  } catch {
    await navigator.clipboard.writeText(url);
    toast(state.transport.mode === "demo"
      ? "Đã sao chép link demo — link này chỉ mở được trên trình duyệt này."
      : "Đã sao chép link phòng — gửi cho các bên cần tham gia.");
  }
});

/* Chuyển khung trên mobile + nút JSON trên desktop dùng chung seg */
$("seg").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-pane]");
  if (!btn) return;
  const pane = btn.dataset.pane;
  $("room").dataset.pane = pane;
  $("room").classList.toggle("show-json", pane === "json");
  $("seg").querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
  if (pane === "json") refreshJsonView();
});
$("room").dataset.pane = "chat";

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
$("composer").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = composerInput.value.trim();
  if (!text) return;
  composerInput.value = "";
  composerInput.style.height = "auto";
  try {
    await state.transport.send(text);
  } catch (err) {
    composerInput.value = text;
    toast("Gửi thất bại: " + err.message);
  }
  composerInput.focus();
});

/* Bảng quyết định: sửa trực tiếp */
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
  renderDecision();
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

$("saveDecisionBtn").addEventListener("click", async () => {
  collectDecisionFromUI();
  state.decision.rows = state.decision.rows.filter((r) => r.content.trim());
  state.decision.updatedBy = state.me.name;
  state.decision.updatedAt = Date.now();
  try {
    await state.transport.saveDecision(state.decision);
    state.decisionDirty = false;
    renderDecision();
    toast("Đã lưu bảng quyết định cho cả phòng.");
  } catch (err) {
    toast("Lưu thất bại: " + err.message);
  }
});

function download(filename, content, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
$("downloadJsonBtn").addEventListener("click", () => {
  download(`chat-${roomId}.json`, JSON.stringify(buildRecord(), null, 2), "application/json");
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
    `# ${state.room?.title || "Phòng trao đổi"} — Tóm tắt & bảng quyết định`,
    "",
    "## Tóm tắt",
    d.summary || "(chưa có)",
    "",
    "## Bảng quyết định thống nhất",
    "",
    "| Nội dung quyết định | Bên liên quan | Trạng thái | Ghi chú |",
    "|---|---|---|---|",
    ...d.rows.map((r) => `| ${r.content.replace(/\|/g, "\\|")} | ${r.parties} | ${r.status} | ${r.note} |`),
    "",
    "## Vấn đề còn mở",
    ...(d.openIssues.length ? d.openIssues.map((s) => `- ${s}`) : ["- (không có)"]),
    "",
    `Cập nhật bởi ${d.updatedBy || state.me.name} · ${new Date().toLocaleString("vi-VN")}`
  ];
  download(`quyet-dinh-${roomId}.md`, lines.join("\n"), "text/markdown");
  toast("Đã xuất bảng quyết định dạng Markdown.");
});

boot();
