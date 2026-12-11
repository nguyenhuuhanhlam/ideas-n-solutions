"use strict";
/* ==========================================================================
   ChineseRead (web) — bản chuyển đổi Phase 1 từ app iOS Swift
   (ChineseReadDraft: SwiftUI + AVSpeechSynthesizer + SwiftData).
   Chỉ dùng Web Speech API với giọng trên máy. Không server, không Edge-TTS.
   Ánh xạ Swift -> web (chi tiết xem README.md):
   - SpeechManager   -> PlayerEngine   (từ vựng: xáo trộn, lặp 1/3/5 lần/từ)
   - DialogueManager -> DialogueEngine (hội thoại: thứ tự, 2 giọng lẻ/chẵn)
   - SwiftData       -> IndexedDB      (WordList / DialogueList)
   - AVSpeechSynthesizer -> speechSynthesis (Web Speech API)
   ========================================================================== */

const $ = (id) => document.getElementById(id);
const AV_TO_WEB_RATE = 1.6; // Tốc độ: thang AV 0.3-0.6 -> thang web = AV * 1.6 (0.5 -> 0.8, như demo doc-tieng-hoa.html).
const DEFAULT_GROUP = "Chưa phân loại";
const SETTINGS_KEY = "chinese-read.settings.v1";
const DB_NAME = "chinese-read";
const DB_VERSION = 1;
const STORE = "lists";

/* ---------------- Tiện ích chung ---------------- */

/** Y hệt TextImportHelper.parseLines bên Swift: tách theo mọi kiểu xuống
 *  dòng (\n, \r\n, \r), trim từng dòng, bỏ dòng trống. */
function parseLines(text) {
  return text
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function shuffle(array) {
  const a = array.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/* ---------------- Cài đặt (localStorage) ---------------- */

const defaultSettings = {
  playerRateAV: 0.5, // mỗi tab có tốc độ riêng, như mỗi manager bên Swift
  dialogueRateAV: 0.5,
  playerPause: 3, // mỗi tab có thời gian nghỉ riêng, như mỗi manager bên Swift
  dialoguePause: 3,
  playerRepeat: 1,
  dialogueRepeat: 1,
  showPinyin: true,
  voice: null, // { name, lang } — identifier của giọng KHÔNG mang được sang máy khác
  voiceA: null,
  voiceB: null,
  tab: "player",
  collapsedGroups: [],
};

let settings = { ...defaultSettings };
try {
  const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
  if (saved && typeof saved === "object") settings = { ...defaultSettings, ...saved };
} catch (e) { /* cài đặt hỏng thì dùng mặc định */ }

function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* đầy bộ nhớ: bỏ qua */ }
}

/* ---------------- Giao diện sáng/tối ----------------
 * Mặc định là DARK (theo yêu cầu user), không theo prefers-color-scheme.
 * Lựa chọn lưu riêng ở khóa "cr-theme", áp dụng bằng data-theme trên <html>. */
const THEME_KEY = "cr-theme";
const SUN_ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON_ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

function applyTheme(theme) {
  const t = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = t;
  const btn = $("themeToggle");
  if (btn) {
    // Đang tối thì hiện mặt trời (bấm để sang sáng), đang sáng thì hiện mặt trăng.
    btn.innerHTML = t === "dark" ? SUN_ICON : MOON_ICON;
    btn.setAttribute("aria-label", t === "dark" ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối");
  }
  try { localStorage.setItem(THEME_KEY, t); } catch (e) { /* không lưu được: bỏ qua */ }
}

function initTheme() {
  let stored = null;
  try { stored = localStorage.getItem(THEME_KEY); } catch (e) { /* không đọc được: dùng mặc định */ }
  applyTheme(stored === "light" ? "light" : "dark");
}

/* ---------------- IndexedDB: WordList / DialogueList ----------------
 * Một store duy nhất "lists", mỗi record:
 * { id, type: "word"|"dialogue", name, items: [String],
 *   groupName, isFavorite, createdAt (ms), sortOrder,
 *   voiceName, voiceLang, voiceAName, voiceALang, voiceBName, voiceBLang }
 * Trường items gộp chung words/lines của Swift (hai model chỉ khác tên).
 * sortOrder lúc tạo = createdAt, đúng như Swift; khi kéo-thả sắp xếp lại
 * thì sortOrder đổi thành vị trí trong nhóm (xem moveLibraryItem). */

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("type", "type", { unique: false });
        store.createIndex("groupName", "groupName", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dbTx(mode, run) {
  return openDB().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    let result;
    try { result = run(store); } catch (e) { db.close(); reject(e); return; }
    // Đóng kết nối khi xong: không giữ connection mở (nếu không, một tab
    // khác gọi indexedDB.deleteDatabase() sẽ bị kẹt ở sự kiện "blocked").
    const close = () => { try { db.close(); } catch (e) { /* bỏ qua */ } };
    tx.oncomplete = () => { close(); resolve(result); };
    tx.onerror = () => { close(); reject(tx.error); };
    tx.onabort = () => { close(); reject(tx.error || new Error("Transaction aborted")); };
    // run() trả về IDBRequest thì chờ request xong rồi mới resolve qua tx
    if (result && typeof result.onsuccess !== "undefined") {
      result.onsuccess = () => { result = result.result; };
      result.onerror = () => reject(result.error);
    }
  }));
}

function dbPut(record) {
  return dbTx("readwrite", (store) => store.put(record));
}
function dbDelete(id) {
  return dbTx("readwrite", (store) => store.delete(id));
}
function dbGetAll() {
  return dbTx("readonly", (store) => store.getAll()).then((rows) => rows || []);
}
function dbGet(id) {
  return dbTx("readonly", (store) => store.get(id));
}

/* ---------------- Giọng đọc (Web Speech API) ---------------- */

let zhVoices = []; // [SpeechSynthesisVoice] có lang bắt đầu bằng "zh"

function voiceKey(v) { return v ? `${v.name}|${v.lang}` : null; }

/** Tìm giọng đã lưu theo tên + ngôn ngữ; không khớp thì giọng zh đầu tiên
 *  cùng lang, rồi giọng zh đầu tiên. Identifier của iOS không dùng được
 *  ở đây vì mỗi máy/trình duyệt có tập giọng khác nhau. */
function findVoice(saved) {
  if (!zhVoices.length) return null;
  if (saved) {
    const exact = zhVoices.find((v) => v.name === saved.name && v.lang === saved.lang);
    if (exact) return exact;
    const sameLang = zhVoices.find((v) => v.lang === saved.lang);
    if (sameLang) return sameLang;
  }
  return zhVoices[0];
}

function fillVoiceSelect(selectEl, saved) {
  selectEl.innerHTML = "";
  if (!zhVoices.length) {
    const o = document.createElement("option");
    o.textContent = "Không thấy giọng zh trên máy — trình duyệt sẽ tự chọn";
    selectEl.appendChild(o);
    selectEl.disabled = true;
    return;
  }
  selectEl.disabled = false;
  zhVoices.forEach((v) => {
    const o = document.createElement("option");
    o.value = voiceKey(v);
    o.textContent = `${v.name} (${v.lang})`;
    selectEl.appendChild(o);
  });
  const chosen = findVoice(saved);
  if (chosen) selectEl.value = voiceKey(chosen);
}

function voiceFromSelect(selectEl) {
  if (!zhVoices.length || selectEl.disabled) return null;
  return zhVoices.find((v) => voiceKey(v) === selectEl.value) || zhVoices[0];
}

function loadVoices() {
  const all = speechSynthesis.getVoices();
  zhVoices = all.filter((v) => v.lang && v.lang.toLowerCase().startsWith("zh"));
  fillVoiceSelect($("playerVoice"), settings.voice);
  fillVoiceSelect($("dialogueVoiceA"), settings.voiceA);
  fillVoiceSelect($("dialogueVoiceB"), settings.voiceB);
  const note = zhVoices.length
    ? ""
    : "Máy này chưa có giọng tiếng Hoa trong Web Speech API — vẫn bấm Phát được, trình duyệt sẽ tự chọn giọng mặc định. Muốn có giọng zh thì cài thêm giọng tiếng Trung trong cài đặt hệ điều hành.";
  for (const id of ["playerVoiceNote", "dialogueVoiceNote"]) {
    const el = $(id);
    el.textContent = note;
    el.hidden = !note;
  }
  // Giọng B mặc định là giọng zh thứ hai (nếu có), giống Swift: voiceB = dropFirst().first
  if (zhVoices.length > 1 && !settings.voiceB) {
    $("dialogueVoiceB").value = voiceKey(zhVoices[1]);
  }
}

/* ---------------- Pinyin (pinyin-pro qua CDN, có thì tốt, không thì thôi) ---------------- */

function pinyinOfWord(word) {
  if (!window.pinyinPro) return null;
  try {
    return window.pinyinPro.pinyin(word, { toneType: "symbol", type: "array" });
  } catch (e) { return null; }
}

/** Trả về HTML: từng từ tách bằng Intl.Segmenter("zh"), mỗi ký tự Hán
 *  bọc trong <ruby> với pinyin ở trên — đúng cách làm của demo
 *  doc-tieng-hoa.html. Không có pinyin-pro (mất mạng/CDN lỗi) thì vẫn
 *  trả chữ Hán trơn, app không hỏng. */
function pinyinHtml(text) {
  const isCJK = (s) => /[\u3400-\u9FFF]/.test(s);
  const seg = ("Segmenter" in Intl) ? new Intl.Segmenter("zh", { granularity: "word" }) : null;
  const parts = seg ? [...seg.segment(text)].map((s) => s.segment) : [...text];
  let html = "";
  for (const part of parts) {
    if (!isCJK(part)) { html += escapeHtml(part); continue; }
    const pys = pinyinOfWord(part);
    html += '<span class="w">';
    [...part].forEach((ch, i) => {
      html += `<ruby>${escapeHtml(ch)}<rt>${escapeHtml((pys && pys[i]) || "")}</rt></ruby>`;
    });
    html += "</span>";
  }
  return html;
}

function applyPinyinVisibility() {
  for (const id of ["playerCurrentText", "dialogueCurrentText"]) {
    $(id).classList.toggle("hide-py", !settings.showPinyin);
  }
  for (const id of ["playerPinyinBtn", "dialoguePinyinBtn"]) {
    $(id).textContent = settings.showPinyin ? "Ẩn pinyin" : "Hiện pinyin";
    $(id).setAttribute("aria-pressed", String(settings.showPinyin));
  }
}

/* ---------------- Giữ màn hình sáng + Media Session ---------------- */

let wakeLock = null;
async function acquireWakeLock() {
  if (!("wakeLock" in navigator)) return;
  try {
    wakeLock = await navigator.wakeLock.request("screen");
    wakeLock.addEventListener("release", () => { wakeLock = null; });
  } catch (e) { wakeLock = null; } // bị từ chối / không hỗ trợ: bỏ qua lặng lẽ
}
async function releaseWakeLock() {
  try { if (wakeLock) await wakeLock.release(); } catch (e) { /* bỏ qua */ }
  wakeLock = null;
}
document.addEventListener("visibilitychange", () => {
  // Màn hình mở lại mà vẫn đang phát thì xin Wake Lock lại.
  if (!document.hidden && (playerEngine.isPlaying || dialogueEngine.isPlaying)) acquireWakeLock();
});

function setMediaSession(title) {
  if (!("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title, artist: "ChineseRead", album: "Đọc tiếng Hoa" });
  } catch (e) { /* trình duyệt cũ: bỏ qua */ }
}
function clearMediaSession() {
  if (!("mediaSession" in navigator)) return;
  try { navigator.mediaSession.metadata = null; } catch (e) { /* bỏ qua */ }
}

/* ---------------- Phát một câu (one-shot, dùng cho bấm nghe thử) ---------------- */

function speakOnce(text, voice, avRate, onend) {
  if (!text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "zh-CN";
  if (voice) u.voice = voice;
  u.rate = (avRate ?? 0.5) * AV_TO_WEB_RATE;
  if (onend) u.onend = onend;
  speechSynthesis.speak(u);
}

/* ==========================================================================
   ENGINE PHÁT — state machine, không phải vòng lặp speak() liên tục.
   Luồng chung (giống Swift): utterance.onend -> đợi pauseInterval giây
   (setTimeout, hủy được) -> đọc mục tiếp theo.
   Tạm dừng = cancel() + GIỮ NGUYÊN trạng thái (remaining/current/repeat)
   để Phát tiếp đọc lại đúng mục đang dở, không xáo lại từ đầu.
   ========================================================================== */

/* ---------------- PlayerEngine: từ vựng (SpeechManager) ---------------- */

const playerEngine = {
  words: [],
  remainingIndices: [],
  currentWord: "",
  currentRepeat: 0,
  isPlaying: false,
  isUtteranceActive: false,
  pauseTimer: null,

  load(words) {
    this.stop();
    this.words = words;
    this.remainingIndices = shuffle(words.map((_, i) => i));
    this.currentWord = "";
    this.currentRepeat = 0;
    this.isUtteranceActive = false;
    updatePlayerUI();
  },

  start() {
    if (!this.words.length) { setPlayerStatus("Chưa có từ nào để đọc — nhập từ hoặc import file .txt trước."); return; }
    this.isPlaying = true;
    acquireWakeLock();
    if (!this.remainingIndices.length && !this.currentWord) {
      this.remainingIndices = shuffle(this.words.map((_, i) => i));
      this.currentRepeat = 0;
    }
    if (this.currentWord && this.isUtteranceActive) {
      // Đang phát dở thì đọc lại lần lặp hiện tại (Swift: currentRepeat -= 1 rồi speakCurrent()).
      if (this.currentRepeat > 0) this.currentRepeat -= 1;
      this.speakCurrent();
    } else {
      // Đang nghỉ giữa các từ, hoặc chưa bắt đầu: chuyển từ mới.
      this.speakNext();
    }
    updatePlayerUI();
  },

  pause() {
    this.isPlaying = false;
    clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    speechSynthesis.cancel();
    releaseWakeLock();
    updatePlayerUI();
  },

  stop() {
    this.isPlaying = false;
    clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    speechSynthesis.cancel();
    releaseWakeLock();
    clearMediaSession();
    this.remainingIndices = this.words.length ? shuffle(this.words.map((_, i) => i)) : [];
    this.currentWord = "";
    this.currentRepeat = 0;
    this.isUtteranceActive = false;
    updatePlayerUI();
  },

  next() {
    if (!this.isPlaying) return; // Swift: next() cũng chỉ có tác dụng khi đang phát.
    clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    speechSynthesis.cancel();
    this.currentRepeat = 0;
    this.isUtteranceActive = false;
    this.speakNext();
    updatePlayerUI();
  },

  speakNext() {
    if (!this.isPlaying) { releaseWakeLock(); return; }
    // Từ hiện tại chưa đọc đủ số lần -> đọc lại, không lấy từ mới.
    if (this.currentRepeat > 0 && this.currentRepeat < settings.playerRepeat) {
      this.speakCurrent();
      return;
    }
    const index = this.remainingIndices.pop();
    if (index === undefined) {
      // Hết một vòng: dừng (Phase 1 chưa có lặp toàn bộ danh sách — backlog của Swift).
      this.isPlaying = false;
      releaseWakeLock();
      clearMediaSession();
      this.currentWord = "";
      setPlayerStatus("Đã đọc hết danh sách.");
      updatePlayerUI();
      return;
    }
    this.currentWord = this.words[index];
    this.currentRepeat = 0;
    this.speakCurrent();
  },

  speakCurrent() {
    this.currentRepeat += 1;
    this.isUtteranceActive = true;
    const text = this.currentWord;
    setMediaSession(text);
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "zh-CN";
    const voice = voiceFromSelect($("playerVoice"));
    if (voice) u.voice = voice;
    u.rate = settings.playerRateAV * AV_TO_WEB_RATE;
    u.onend = () => this.onUtteranceDone();
    u.onerror = (e) => this.onUtteranceDone(e);
    speechSynthesis.speak(u);
    updatePlayerUI();
  },

  /** Kết thúc một lần đọc: đợi pauseInterval rồi mới đọc tiếp.
   *  Lỗi "canceled/interrupted" do pause()/stop()/next() gọi cancel()
   *  thì bỏ qua vì isPlaying đã là false. */
  onUtteranceDone(event) {
    this.isUtteranceActive = false;
    if (!this.isPlaying) return;
    if (event && event.error && (event.error === "canceled" || event.error === "interrupted")) return;
    clearTimeout(this.pauseTimer);
    this.pauseTimer = setTimeout(() => {
      this.pauseTimer = null;
      if (!this.isPlaying) return;
      this.speakNext();
    }, settings.playerPause * 1000);
  },
};

/* ---------------- DialogueEngine: hội thoại (DialogueManager) ---------------- */

const dialogueEngine = {
  lines: [],
  currentIndex: -1,
  currentLine: "",
  completedRepeats: 0,
  isPlaying: false,
  isUtteranceActive: false,
  pauseTimer: null,

  load(lines) {
    this.stop();
    this.lines = lines;
    this.currentIndex = -1;
    this.currentLine = "";
    this.completedRepeats = 0;
    this.isUtteranceActive = false;
    updateDialogueUI();
  },

  /** Giọng của một dòng: index chẵn (câu 1, 3, 5…) = voiceA, lẻ = voiceB. */
  voiceFor(index) {
    return index % 2 === 0 ? voiceFromSelect($("dialogueVoiceA")) : voiceFromSelect($("dialogueVoiceB"));
  },

  start() {
    if (!this.lines.length) { setDialogueStatus("Chưa có câu nào để đọc — nhập hội thoại hoặc import file .txt trước."); return; }
    this.isPlaying = true;
    acquireWakeLock();
    if (this.currentIndex === -1 && this.completedRepeats === 0) {
      this.speakNext();
    } else if (this.currentIndex >= 0 && this.currentIndex < this.lines.length && this.isUtteranceActive) {
      this.speakCurrent(); // đang đọc dở câu thì đọc lại câu đó
    } else {
      this.speakNext(); // đang nghỉ giữa các câu thì sang câu tiếp theo
    }
    updateDialogueUI();
  },

  pause() {
    this.isPlaying = false;
    clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    speechSynthesis.cancel();
    releaseWakeLock();
    updateDialogueUI();
  },

  stop() {
    this.isPlaying = false;
    clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    speechSynthesis.cancel();
    releaseWakeLock();
    clearMediaSession();
    this.currentIndex = -1;
    this.completedRepeats = 0;
    this.currentLine = "";
    this.isUtteranceActive = false;
    updateDialogueUI();
  },

  next() {
    if (!this.isPlaying) return;
    clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    speechSynthesis.cancel();
    this.isUtteranceActive = false;
    this.speakNext();
    updateDialogueUI();
  },

  speakNext() {
    if (!this.isPlaying) { releaseWakeLock(); return; }
    this.currentIndex += 1;
    if (this.currentIndex >= this.lines.length) {
      this.completedRepeats += 1;
      if (this.completedRepeats < settings.dialogueRepeat) {
        this.currentIndex = -1;
        this.speakNext();
      } else {
        this.isPlaying = false;
        releaseWakeLock();
        clearMediaSession();
        this.currentIndex = -1;
        this.currentLine = "";
        setDialogueStatus("Đã đọc hết hội thoại.");
      }
      updateDialogueUI();
      return;
    }
    this.currentLine = this.lines[this.currentIndex];
    this.speakCurrent();
  },

  speakCurrent() {
    this.isUtteranceActive = true;
    const text = this.currentLine;
    setMediaSession(text);
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "zh-CN";
    const voice = this.voiceFor(this.currentIndex);
    if (voice) u.voice = voice;
    u.rate = settings.dialogueRateAV * AV_TO_WEB_RATE;
    u.onend = () => this.onUtteranceDone();
    u.onerror = (e) => this.onUtteranceDone(e);
    speechSynthesis.speak(u);
    updateDialogueUI();
  },

  onUtteranceDone(event) {
    this.isUtteranceActive = false;
    if (!this.isPlaying) return;
    if (event && event.error && (event.error === "canceled" || event.error === "interrupted")) return;
    clearTimeout(this.pauseTimer);
    this.pauseTimer = setTimeout(() => {
      this.pauseTimer = null;
      if (!this.isPlaying) return;
      this.speakNext();
    }, settings.dialoguePause * 1000);
  },
};

/* ---------------- Cập nhật giao diện tab Từ vựng / Hội thoại ---------------- */

function setPlayerStatus(msg) { $("playerStatus").textContent = msg || ""; }
function setDialogueStatus(msg) { $("dialogueStatus").textContent = msg || ""; }

/* Icon nút Phát/Tạm dừng (khớp bản xem trước theme Duolingo, SVG 36x36, không chữ). */
const ICON_PLAY = '<svg viewBox="0 0 24 24" width="36" height="36" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" width="36" height="36" fill="currentColor" aria-hidden="true"><path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z"/></svg>';
function setPlayButton(btn, isPlaying, hasCurrent) {
  btn.innerHTML = isPlaying ? ICON_PAUSE : ICON_PLAY;
  btn.setAttribute("aria-label", isPlaying ? "Tạm dừng" : (hasCurrent ? "Tiếp tục" : "Phát"));
}

function updatePlayerUI() {
  const e = playerEngine;
  const textEl = $("playerCurrentText");
  textEl.innerHTML = e.currentWord ? pinyinHtml(e.currentWord) : "—";
  const remaining = e.remainingIndices.length;
  const total = e.words.length;
  const done = total - remaining - (e.currentWord ? 1 : 0);
  $("playerCurrentMeta").textContent = e.currentWord
    ? `Từ ${done + 1} / ${total} · lần đọc ${Math.min(e.currentRepeat, settings.playerRepeat)} / ${settings.playerRepeat} · còn ${remaining} từ chưa đọc trong vòng này`
    : (total ? `Sẵn sàng: ${total} từ.` : "Chưa có từ nào.");
  setPlayButton($("playerPlayBtn"), e.isPlaying, !!e.currentWord);
  $("playerStopBtn").disabled = !e.isPlaying && !e.currentWord;
  $("playerNextBtn").disabled = !e.isPlaying;
  renderChips($("playerChips"), e.words, (word, chipEl) => {
    if (e.isPlaying) e.pause();
    chipEl.classList.add("speaking");
    speakOnce(word, voiceFromSelect($("playerVoice")), settings.playerRateAV, () => chipEl.classList.remove("speaking"));
  }, e.currentWord);
}

function updateDialogueUI() {
  const e = dialogueEngine;
  const textEl = $("dialogueCurrentText");
  textEl.innerHTML = e.currentLine ? pinyinHtml(e.currentLine) : "—";
  const speaker = e.currentLine && e.currentIndex >= 0
    ? `<span class="speaker">${e.currentIndex % 2 === 0 ? "Người A" : "Người B"}</span> · ` : "";
  $("dialogueCurrentMeta").innerHTML = e.currentLine
    ? `${speaker}Câu ${e.currentIndex + 1} / ${e.lines.length} · vòng lặp ${Math.min(e.completedRepeats + 1, settings.dialogueRepeat)} / ${settings.dialogueRepeat}`
    : (e.lines.length ? `Sẵn sàng: ${e.lines.length} câu.` : "Chưa có câu nào.");
  setPlayButton($("dialoguePlayBtn"), e.isPlaying, !!e.currentLine);
  $("dialogueStopBtn").disabled = !e.isPlaying && !e.currentLine;
  $("dialogueNextBtn").disabled = !e.isPlaying;
  renderChips($("dialogueChips"), e.lines, (line, chipEl, index) => {
    if (e.isPlaying) e.pause();
    chipEl.classList.add("speaking");
    speakOnce(line, dialogueEngine.voiceFor(index), settings.dialogueRateAV, () => chipEl.classList.remove("speaking"));
  }, e.currentLine);
}

/** Vẽ các chip (từ/câu) để bấm nghe thử. currentItem được tô sáng. */
function renderChips(container, items, onClick, currentItem) {
  container.innerHTML = "";
  items.forEach((item, index) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip" + (item === currentItem ? " speaking" : "");
    chip.textContent = item;
    chip.title = "Bấm để nghe thử";
    chip.addEventListener("click", () => onClick(item, chip, index));
    container.appendChild(chip);
  });
}

/* ---------------- Tabs ---------------- */

function switchTab(name) {
  settings.tab = name;
  saveSettings();
  document.querySelectorAll(".tab").forEach((b) => {
    const active = b.dataset.tab === name;
    b.classList.toggle("active", active);
    b.classList.toggle("on", active);
    b.setAttribute("aria-selected", String(active));
    if (active) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  document.querySelectorAll(".panel").forEach((p) => {
    p.classList.toggle("active", p.id === `tab-${name}`);
  });
  if (name === "library") renderLibrary();
}

/* ---------------- Hộp thoại lưu / đổi tên ---------------- */

let dialogContext = null; // { mode: "save-word"|"save-dialogue"|"rename-item"|"rename-group", recordId?, oldGroup? }

function openNameDialog(mode, opts = {}) {
  dialogContext = { mode, ...opts };
  const dlg = $("nameDialog");
  const isSave = mode.startsWith("save");
  $("nameDialogTitle").textContent =
    mode === "save-word" ? "Lưu danh sách từ vào thư viện" :
    mode === "save-dialogue" ? "Lưu hội thoại vào thư viện" :
    mode === "rename-item" ? "Đổi tên mục" : "Đổi tên nhóm";
  $("nameDialogName").value = opts.name || "";
  $("nameDialogGroup").value = opts.group || "";
  $("nameDialogGroupWrap").style.display = isSave ? "" : "none";
  $("nameDialogHint").textContent =
    mode === "rename-group"
      ? "Đổi tên sẽ áp dụng cho mọi mục trong nhóm này, cả Từ vựng và Hội thoại (như Swift: cập nhật toàn bộ item cùng groupName)."
      : isSave ? "Nhóm để trống sẽ dùng “Chưa phân loại”." : "";
  $("nameDialogOk").textContent = isSave ? "Lưu" : "Đổi tên";
  dlg.showModal();
  $("nameDialogName").focus();
  $("nameDialogName").select();
}

$("nameDialogOk").addEventListener("click", async (event) => {
  event.preventDefault();
  const name = $("nameDialogName").value.trim();
  if (!name) { $("nameDialogHint").textContent = "Chưa nhập tên."; $("nameDialogName").focus(); return; }
  const ctx = dialogContext;
  const dlg = $("nameDialog");
  dlg.close("ok");
  if (!ctx) return;
  if (ctx.mode === "save-word" || ctx.mode === "save-dialogue") {
    const isWord = ctx.mode === "save-word";
    const items = isWord ? parseLines($("playerInput").value) : parseLines($("dialogueInput").value);
    if (!items.length) { (isWord ? setPlayerStatus : setDialogueStatus)("Không có nội dung để lưu."); return; }
    const group = $("nameDialogGroup").value.trim() || DEFAULT_GROUP;
    const now = Date.now();
    const record = {
      id: `list-${now}-${Math.random().toString(36).slice(2, 8)}`,
      type: isWord ? "word" : "dialogue",
      name,
      items,
      groupName: group,
      isFavorite: false,
      createdAt: now,
      sortOrder: now, // Swift: sortOrder khởi tạo = createdAt
    };
    if (isWord) {
      const v = voiceFromSelect($("playerVoice"));
      record.voiceName = v ? v.name : null; record.voiceLang = v ? v.lang : null;
    } else {
      const va = voiceFromSelect($("dialogueVoiceA")), vb = voiceFromSelect($("dialogueVoiceB"));
      record.voiceAName = va ? va.name : null; record.voiceALang = va ? va.lang : null;
      record.voiceBName = vb ? vb.name : null; record.voiceBLang = vb ? vb.lang : null;
    }
    await dbPut(record);
    (isWord ? setPlayerStatus : setDialogueStatus)(`Đã lưu “${name}” vào thư viện (nhóm ${group}).`);
    renderLibrary();
  } else if (ctx.mode === "rename-item") {
    const rec = await dbGet(ctx.recordId);
    if (rec) { rec.name = name; await dbPut(rec); renderLibrary(); }
  } else if (ctx.mode === "rename-group") {
    const rows = await dbGetAll();
    for (const rec of rows) {
      if (rec.groupName === ctx.oldGroup) { rec.groupName = name; await dbPut(rec); }
    }
    renderLibrary();
  }
});

/* ---------------- Thư viện ---------------- */

let libraryFilter = "all";

async function renderLibrary() {
  const rows = await dbGetAll();
  const filtered = rows.filter((r) => libraryFilter === "all" || r.type === libraryFilter);
  filtered.sort((a, b) => (a.sortOrder ?? a.createdAt) - (b.sortOrder ?? b.createdAt));
  $("libraryCount").textContent = rows.length ? `(${rows.length})` : "";
  $("libraryEmpty").hidden = filtered.length > 0;

  // Nhóm theo groupName, giữ thứ tự xuất hiện đầu tiên.
  const groups = [];
  const byGroup = new Map();
  for (const rec of filtered) {
    if (!byGroup.has(rec.groupName)) { byGroup.set(rec.groupName, []); groups.push(rec.groupName); }
    byGroup.get(rec.groupName).push(rec);
  }
  const container = $("libraryGroups");
  container.innerHTML = "";
  for (const groupName of groups) {
    const items = byGroup.get(groupName);
    const section = document.createElement("div");
    section.className = "group";
    section.dataset.group = groupName;

    const header = document.createElement("div");
    header.className = "group-header";
    const collapsed = settings.collapsedGroups.includes(groupName);
    header.innerHTML = `<span class="toggle">${collapsed ? "▶" : "▼"}</span><h2></h2><span class="meta note">${items.length} mục</span>`;
    header.querySelector("h2").textContent = groupName;
    const renameBtn = document.createElement("button");
    renameBtn.type = "button";
    renameBtn.textContent = "Đổi tên nhóm";
    renameBtn.addEventListener("click", (e) => { e.stopPropagation(); openNameDialog("rename-group", { oldGroup: groupName, name: groupName }); });
    header.appendChild(renameBtn);
    header.addEventListener("click", () => {
      const i = settings.collapsedGroups.indexOf(groupName);
      if (i >= 0) settings.collapsedGroups.splice(i, 1); else settings.collapsedGroups.push(groupName);
      saveSettings();
      renderLibrary();
    });
    section.appendChild(header);

    const body = document.createElement("div");
    body.className = "group-body";
    body.style.display = collapsed ? "none" : "";
    body.addEventListener("dragover", (e) => { e.preventDefault(); });
    body.addEventListener("drop", (e) => {
      e.preventDefault();
      const id = e.dataTransfer.getData("text/plain");
      if (id) moveLibraryItem(id, groupName, items.length);
    });
    for (const rec of items) body.appendChild(libraryItemRow(rec));
    section.appendChild(body);
    container.appendChild(section);
  }
}

function libraryItemRow(rec) {
  const row = document.createElement("div");
  row.className = "lib-item";
  row.draggable = true;
  row.dataset.id = rec.id;
  row.dataset.group = rec.groupName;

  const grip = document.createElement("span");
  grip.className = "grip";
  grip.textContent = "⋮⋮";
  grip.title = "Kéo để sắp xếp";
  row.appendChild(grip);

  const body = document.createElement("div");
  body.className = "body";
  const nameEl = document.createElement("div");
  nameEl.className = "name";
  nameEl.textContent = rec.name;
  const metaEl = document.createElement("div");
  metaEl.className = "meta";
  metaEl.textContent = `${rec.type === "word" ? "Từ vựng" : "Hội thoại"} · ${rec.items.length} ${rec.type === "word" ? "từ" : "câu"} · ${new Date(rec.createdAt).toLocaleDateString("vi-VN")}`;
  body.append(nameEl, metaEl);
  row.appendChild(body);

  const badge = document.createElement("span");
  badge.className = "badge";
  badge.textContent = rec.type === "word" ? "Từ vựng" : "Hội thoại";
  row.appendChild(badge);

  const favBtn = document.createElement("button");
  favBtn.type = "button";
  favBtn.className = "icon" + (rec.isFavorite ? " fav" : "");
  favBtn.textContent = rec.isFavorite ? "★" : "☆";
  favBtn.title = rec.isFavorite ? "Bỏ yêu thích" : "Đánh dấu yêu thích";
  favBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    rec.isFavorite = !rec.isFavorite;
    await dbPut(rec);
    renderLibrary();
  });
  row.appendChild(favBtn);

  const renameBtn = document.createElement("button");
  renameBtn.type = "button";
  renameBtn.className = "icon";
  renameBtn.textContent = "✎";
  renameBtn.title = "Đổi tên";
  renameBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    openNameDialog("rename-item", { recordId: rec.id, name: rec.name });
  });
  row.appendChild(renameBtn);

  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "icon danger";
  delBtn.textContent = "✕";
  delBtn.title = "Xóa";
  delBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (confirm(`Xóa “${rec.name}” khỏi thư viện?`)) { await dbDelete(rec.id); renderLibrary(); }
  });
  row.appendChild(delBtn);

  row.addEventListener("click", () => openLibraryItem(rec));

  // Kéo-thả: thả trước/sau một hàng tùy vị trí chuột so với giữa hàng.
  row.addEventListener("dragstart", (e) => {
    e.dataTransfer.setData("text/plain", rec.id);
    e.dataTransfer.effectAllowed = "move";
    row.classList.add("dragging");
  });
  row.addEventListener("dragend", () => {
    document.querySelectorAll(".lib-item").forEach((el) => el.classList.remove("dragging", "drop-before", "drop-after"));
  });
  row.addEventListener("dragover", (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const rect = row.getBoundingClientRect();
    const before = (e.clientY - rect.top) < rect.height / 2;
    row.classList.toggle("drop-before", before);
    row.classList.toggle("drop-after", !before);
  });
  row.addEventListener("dragleave", () => row.classList.remove("drop-before", "drop-after"));
  row.addEventListener("drop", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const id = e.dataTransfer.getData("text/plain");
    if (!id || id === rec.id) return;
    const rect = row.getBoundingClientRect();
    const before = (e.clientY - rect.top) < rect.height / 2;
    moveLibraryItem(id, rec.groupName, rec, before);
  });
  return row;
}

/** Di chuyển một mục tới (nhóm đích, vị trí đích) rồi cập nhật sortOrder
 *  bằng thứ tự phân số (midpoint) — giữ nguyên thang timestamp của các
 *  mục không động tới; nếu khoảng trống quá nhỏ thì đánh số lại cả nhóm. */
async function moveLibraryItem(id, targetGroup, anchorRec, before = true) {
  const rows = await dbGetAll();
  const item = rows.find((r) => r.id === id);
  if (!item) return;
  let siblings = rows
    .filter((r) => r.groupName === targetGroup && r.id !== id)
    .sort((a, b) => (a.sortOrder ?? a.createdAt) - (b.sortOrder ?? b.createdAt));
  let index;
  if (anchorRec && typeof anchorRec === "object") {
    const anchorIndex = siblings.findIndex((r) => r.id === anchorRec.id);
    index = anchorIndex < 0 ? siblings.length : (before ? anchorIndex : anchorIndex + 1);
  } else {
    index = typeof anchorRec === "number" ? anchorRec : siblings.length; // anchorRec là số: vị trí cuối nhóm
  }
  index = clamp(index, 0, siblings.length);
  const prev = siblings[index - 1];
  const next = siblings[index];
  const prevOrder = prev ? (prev.sortOrder ?? prev.createdAt) : null;
  const nextOrder = next ? (next.sortOrder ?? next.createdAt) : null;
  if (prevOrder !== null && nextOrder !== null && nextOrder - prevOrder < 0.001) {
    // Khoảng trống quá nhỏ: đánh số lại cả nhóm theo vị trí 1..n.
    siblings.splice(index, 0, item);
    for (let i = 0; i < siblings.length; i++) {
      siblings[i].sortOrder = i + 1;
      siblings[i].groupName = targetGroup;
      await dbPut(siblings[i]);
    }
  } else {
    item.sortOrder = prevOrder === null && nextOrder === null ? item.sortOrder
      : prevOrder === null ? nextOrder - 1
      : nextOrder === null ? prevOrder + 1
      : (prevOrder + nextOrder) / 2;
    item.groupName = targetGroup;
    await dbPut(item);
  }
  renderLibrary();
}

/** Mở một mục thư viện: nạp nội dung vào đúng tab (kèm giọng đã lưu)
 *  rồi chuyển sang tab đó — như LibraryView.onSelectWord/onSelectDialogue. */
function openLibraryItem(rec) {
  if (rec.type === "word") {
    $("playerInput").value = rec.items.join("\n");
    playerEngine.load(rec.items);
    if (rec.voiceName) setSelectToVoice($("playerVoice"), { name: rec.voiceName, lang: rec.voiceLang });
    setPlayerStatus(`Đã nạp “${rec.name}” (${rec.items.length} từ).`);
    switchTab("player");
  } else {
    $("dialogueInput").value = rec.items.join("\n");
    dialogueEngine.load(rec.items);
    if (rec.voiceAName) setSelectToVoice($("dialogueVoiceA"), { name: rec.voiceAName, lang: rec.voiceALang });
    if (rec.voiceBName) setSelectToVoice($("dialogueVoiceB"), { name: rec.voiceBName, lang: rec.voiceBLang });
    setDialogueStatus(`Đã nạp “${rec.name}” (${rec.items.length} câu).`);
    switchTab("dialogue");
  }
}

function setSelectToVoice(selectEl, saved) {
  if (!saved || !saved.name) return;
  const match = zhVoices.find((v) => v.name === saved.name && v.lang === saved.lang);
  if (match) {
    selectEl.value = voiceKey(match);
    selectEl.dispatchEvent(new Event("change"));
  }
}

/* ---------------- Import file .txt ---------------- */

function bindFileInput(inputEl, textareaEl, loadFn, setStatus) {
  inputEl.addEventListener("change", () => {
    const file = inputEl.files && inputEl.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      textareaEl.value = String(reader.result || "");
      loadFn(parseLines(textareaEl.value));
      setStatus(`Đã import “${file.name}” (${parseLines(textareaEl.value).length} dòng).`);
    };
    reader.onerror = () => setStatus("Không đọc được file — thử lại với file .txt mã UTF-8.");
    reader.readAsText(file, "UTF-8");
    inputEl.value = ""; // cho phép import lại cùng một file
  });
}

/* ---------------- Gắn sự kiện + khởi động ---------------- */

function bindSegmented(containerEl, get, set) {
  containerEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-value]");
    if (!btn) return;
    set(Number(btn.dataset.value));
    containerEl.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
    saveSettings();
  });
  containerEl.querySelectorAll("button").forEach((b) => b.classList.toggle("active", Number(b.dataset.value) === get()));
}

function bindRateSlider(sliderEl, labelEl, get, set) {
  sliderEl.value = String(get());
  labelEl.textContent = Number(get()).toFixed(2);
  sliderEl.addEventListener("input", () => {
    set(Number(sliderEl.value));
    labelEl.textContent = Number(sliderEl.value).toFixed(2);
    saveSettings();
  });
}

function bindPauseSlider(sliderEl, labelEl, get, set) {
  sliderEl.value = String(get());
  labelEl.textContent = `${get()} giây`;
  sliderEl.addEventListener("input", () => {
    set(Number(sliderEl.value));
    labelEl.textContent = `${sliderEl.value} giây`;
    saveSettings();
  });
}

function init() {
  // Giao diện sáng/tối: mặc định tối, lựa chọn đã lưu thắng.
  initTheme();
  $("themeToggle").addEventListener("click", () => {
    applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light");
  });

  // Tabs
  document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));

  // Điều khiển tab Từ vựng
  bindRateSlider($("playerRate"), $("playerRateVal"), () => settings.playerRateAV, (v) => { settings.playerRateAV = v; });
  bindPauseSlider($("playerPause"), $("playerPauseVal"), () => settings.playerPause, (v) => { settings.playerPause = v; });
  bindSegmented($("playerRepeat"), () => settings.playerRepeat, (v) => { settings.playerRepeat = v; });
  $("playerVoice").addEventListener("change", () => {
    const v = voiceFromSelect($("playerVoice"));
    settings.voice = v ? { name: v.name, lang: v.lang } : null;
    saveSettings();
  });
  $("playerPlayBtn").addEventListener("click", () => { playerEngine.isPlaying ? playerEngine.pause() : playerEngine.start(); });
  $("playerStopBtn").addEventListener("click", () => playerEngine.stop());
  $("playerNextBtn").addEventListener("click", () => playerEngine.next());
  $("playerPinyinBtn").addEventListener("click", () => { settings.showPinyin = !settings.showPinyin; saveSettings(); applyPinyinVisibility(); });
  $("playerImportBtn").addEventListener("click", () => $("playerFile").click());
  $("playerSaveBtn").addEventListener("click", () => openNameDialog("save-word"));
  $("playerInput").addEventListener("input", () => {
    playerEngine.load(parseLines($("playerInput").value));
    setPlayerStatus("");
  });
  bindFileInput($("playerFile"), $("playerInput"), (items) => playerEngine.load(items), setPlayerStatus);

  // Điều khiển tab Hội thoại
  bindRateSlider($("dialogueRate"), $("dialogueRateVal"), () => settings.dialogueRateAV, (v) => { settings.dialogueRateAV = v; });
  bindPauseSlider($("dialoguePause"), $("dialoguePauseVal"), () => settings.dialoguePause, (v) => { settings.dialoguePause = v; });
  bindSegmented($("dialogueRepeat"), () => settings.dialogueRepeat, (v) => { settings.dialogueRepeat = v; });
  $("dialogueVoiceA").addEventListener("change", () => {
    const v = voiceFromSelect($("dialogueVoiceA"));
    settings.voiceA = v ? { name: v.name, lang: v.lang } : null;
    saveSettings();
  });
  $("dialogueVoiceB").addEventListener("change", () => {
    const v = voiceFromSelect($("dialogueVoiceB"));
    settings.voiceB = v ? { name: v.name, lang: v.lang } : null;
    saveSettings();
  });
  $("dialoguePlayBtn").addEventListener("click", () => { dialogueEngine.isPlaying ? dialogueEngine.pause() : dialogueEngine.start(); });
  $("dialogueStopBtn").addEventListener("click", () => dialogueEngine.stop());
  $("dialogueNextBtn").addEventListener("click", () => dialogueEngine.next());
  $("dialoguePinyinBtn").addEventListener("click", () => { settings.showPinyin = !settings.showPinyin; saveSettings(); applyPinyinVisibility(); });
  $("dialogueImportBtn").addEventListener("click", () => $("dialogueFile").click());
  $("dialogueSaveBtn").addEventListener("click", () => openNameDialog("save-dialogue"));
  $("dialogueInput").addEventListener("input", () => {
    dialogueEngine.load(parseLines($("dialogueInput").value));
    setDialogueStatus("");
  });
  bindFileInput($("dialogueFile"), $("dialogueInput"), (items) => dialogueEngine.load(items), setDialogueStatus);

  // Lọc thư viện
  $("libraryFilter").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-filter]");
    if (!btn) return;
    libraryFilter = btn.dataset.filter;
    $("libraryFilter").querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
    renderLibrary();
  });

  // Giọng đọc: nạp ngay + nạp lại khi trình duyệt báo có giọng mới.
  loadVoices();
  speechSynthesis.addEventListener("voiceschanged", loadVoices);

  // Nạp dữ liệu mẫu (chỉ trong ô nhập, KHÔNG ghi gì vào thư viện).
  playerEngine.load(parseLines($("playerInput").value));
  dialogueEngine.load(parseLines($("dialogueInput").value));
  applyPinyinVisibility();
  switchTab(settings.tab === "dialogue" || settings.tab === "library" ? settings.tab : "player");

  // Pinyin cần CDN: nếu không tải được thì báo một dòng, app vẫn chạy.
  if (!window.pinyinPro) {
    setPlayerStatus("Không tải được pinyin-pro từ CDN (cần mạng) — vẫn đọc thành tiếng bình thường, chỉ thiếu chú thích pinyin.");
  }
}

init();
