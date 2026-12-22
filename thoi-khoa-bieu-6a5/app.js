"use strict";

/* Thời khóa biểu lớp 6A5 — THCS Lý Thường Kiệt (cột tô xanh trong bảng của trường).
   Mỗi tiết: [môn, giáo viên]. Tiết đặc biệt ghi label riêng. */
const SUBJECTS = {
  "Toán": { full: "Toán", chip: "#dbeafe", text: "#1e40af" },
  "Văn": { full: "Ngữ văn", chip: "#fce7f3", text: "#9d174d" },
  "Anh": { full: "Tiếng Anh", chip: "#ede9fe", text: "#5b21b6" },
  "KHTN": { full: "Khoa học tự nhiên", chip: "#d1fae5", text: "#065f46" },
  "Lý": { note: "KHTN", full: "Khoa học tự nhiên — Vật lí", chip: "#d1fae5", text: "#065f46" },
  "Sinh": { note: "KHTN", full: "Khoa học tự nhiên — Sinh học", chip: "#d1fae5", text: "#065f46" },
  "Hóa": { note: "KHTN", full: "Khoa học tự nhiên — Hóa học", chip: "#d1fae5", text: "#065f46" },
  "Sử": { full: "Lịch sử", chip: "#fef3c7", text: "#92400e" },
  "Địa": { full: "Địa lí", chip: "#ffedd5", text: "#9a3412" },
  "Tin": { full: "Tin học", chip: "#cffafe", text: "#155e75" },
  "CN": { full: "Công nghệ", chip: "#e0e7ff", text: "#3730a3" },
  "MT": { full: "Mĩ thuật", chip: "#fae8ff", text: "#86198f" },
  "Nhạc": { full: "Âm nhạc", chip: "#ffe4e6", text: "#9f1239" },
  "GD": { full: "Giáo dục công dân", chip: "#ecfccb", text: "#3f6212" }
};

const DAYS = [
  {
    name: "Thứ Hai", short: "T2",
    periods: [
      ["Văn", "Chi"], ["Sử", "Kiều"], ["Nhạc", "Trang"], ["Toán", "Hà"]
    ],
    special: { label: "HĐTN", full: "Hoạt động trải nghiệm", teacher: "Huyên" }
  },
  {
    name: "Thứ Ba", short: "T3",
    periods: [
      ["Tin", "Trang"], ["Anh", "Ngọc"], ["Hóa", "Thùy"], ["Toán", "Hà"], ["Toán", "Hà"]
    ]
  },
  {
    name: "Thứ Tư", short: "T4",
    periods: [
      ["Văn", "Chi"], ["Văn", "Chi"], ["Sinh", "Thảo"], ["Sinh", "Thảo"], ["CN", "Châu"]
    ]
  },
  {
    name: "Thứ Năm", short: "T5",
    periods: [
      ["Lý", "Tuyết"], ["Toán", "Hà"], ["Anh", "Ngọc"], ["Anh", "Ngọc"], ["Sử", "Kiều"]
    ]
  },
  {
    name: "Thứ Sáu", short: "T6",
    periods: [
      ["MT", "Phương"], ["GD", "Thoa"], ["Địa", "Huyên"], ["Văn", "Chi"]
    ],
    special: { label: "SHCN", full: "Sinh hoạt chủ nhiệm", teacher: "Huyên" }
  }
];

/* Lịch kiểm tra tập trung khối 6, buổi chiều (bảng của trường, 12/2026).
   Mỗi buổi: key = môn trong SUBJECTS (lấy màu), paper = giờ phát đề,
   start–end = giờ làm bài. Ngày đã qua sẽ mờ đi khi hiển thị. */
const EXAMS = [
  {
    date: "2026-12-28", label: "Thứ hai 28/12",
    sessions: [
      { key: "KHTN", name: "Khoa học tự nhiên", minutes: 60, paper: "13h30", start: "13h35", end: "14h35" },
      { key: "Sử", name: "Lịch sử và Địa lí", note: "Phân môn Lịch sử", minutes: 45, paper: "15h05", start: "15h10", end: "15h55" }
    ]
  },
  {
    date: "2026-12-29", label: "Thứ ba 29/12",
    sessions: [
      { key: "Văn", name: "Ngữ văn", minutes: 90, paper: "13h30", start: "13h35", end: "15h05" },
      { key: "Anh", name: "Tiếng Anh", minutes: 60, paper: "15h35", start: "15h40", end: "16h40" }
    ]
  },
  {
    date: "2026-12-30", label: "Thứ tư 30/12",
    sessions: [
      { key: "Tin", name: "Tin học", minutes: 45, paper: "13h30", start: "13h35", end: "14h20" },
      { key: "Địa", name: "Lịch sử và Địa lí", note: "Phân môn Địa lí", minutes: 45, paper: "14h50", start: "14h55", end: "15h40" }
    ]
  },
  {
    date: "2026-12-31", label: "Thứ năm 31/12",
    sessions: [
      { key: "Toán", name: "Toán", minutes: 90, paper: "13h30", start: "13h35", end: "15h05" }
    ]
  }
];

const $ = (id) => document.getElementById(id);
const tabsEl = $("dayTabs");
const periodsEl = $("periods");
const weekBtn = $("weekBtn");
const weekView = $("weekView");

/* getDay(): 0=CN, 1=T2 ... 5=T6, 6=T7. Cuối tuần mở sẵn Thứ Hai. */
const todayIdx = (() => {
  const d = new Date().getDay();
  return d >= 1 && d <= 5 ? d - 1 : -1;
})();
let selected = todayIdx >= 0 ? todayIdx : 0;

function chipVars(subject) {
  const s = SUBJECTS[subject];
  return s ? `--chip:${s.chip};--chip-text:${s.text}` : "";
}

/* Gộp các tiết liên tiếp cùng môn + cùng giáo viên thành một thẻ. */
function grouped(day) {
  const out = [];
  day.periods.forEach(([subject, teacher], i) => {
    const last = out[out.length - 1];
    if (last && last.subject === subject && last.teacher === teacher) {
      last.to = i + 1;
    } else {
      out.push({ subject, teacher, from: i + 1, to: i + 1 });
    }
  });
  return out;
}

function renderTabs() {
  tabsEl.innerHTML = DAYS.map((d, i) => `
    <button type="button" role="tab" data-day="${i}"
      aria-selected="${i === selected}"${i === todayIdx ? ' aria-current="date"' : ""}
      class="${i === todayIdx ? "is-today" : ""}">
      <span>${d.short}</span>
      <small>${i === todayIdx ? "Hôm nay" : d.name.replace("Thứ ", "")}</small>
      <span class="dot"></span>
    </button>`).join("");
  tabsEl.querySelectorAll("button").forEach((b) => {
    b.addEventListener("click", () => selectDay(Number(b.dataset.day)));
  });
}

function renderDay() {
  const day = DAYS[selected];
  $("dayTitle").textContent = day.name + (selected === todayIdx ? " · hôm nay" : "");
  const total = day.periods.length + (day.special ? 1 : 0);
  $("daySub").textContent = `${total} tiết` +
    (day.special ? `, gồm ${day.special.label} cuối buổi` : "");

  const cards = grouped(day).map((g) => {
    const s = SUBJECTS[g.subject] || { full: g.subject };
    const range = g.from === g.to ? `${g.from}` : `${g.from}–${g.to}`;
    const full = s.full !== g.subject ? `<span class="full">${s.full}</span>` : "";
    const note = s.note ? `<span class="note">${s.note}</span>` : "";
    const tag = g.from !== g.to ? `<span class="double-tag">Tiết đôi</span>` : "";
    return `<li class="period" style="${chipVars(g.subject)}">
      <div class="no"><span>Tiết</span><b>${range}</b></div>
      <div class="what">
        <div class="subject">${g.subject}${note}${tag}${full}</div>
      </div>
      <div class="teacher">${g.teacher}</div>
    </li>`;
  });

  if (day.special) {
    const sp = day.special;
    cards.push(`<li class="period special">
      <div class="no"><span>Cuối</span><b>★</b></div>
      <div class="what">
        <div class="subject">${sp.label}<span class="full">${sp.full}</span></div>
      </div>
      <div class="teacher">${sp.teacher}</div>
    </li>`);
  }
  periodsEl.innerHTML = cards.join("");
  renderPrep();
}

function renderPrep() {
  /* Ngày học kế tiếp sau ngày đang xem (Thứ Sáu -> Thứ Hai tuần sau). */
  const nextIdx = (selected + 1) % DAYS.length;
  const next = DAYS[nextIdx];
  $("prepTitle").textContent =
    `Chuẩn bị cho ${next.name.toLowerCase()}${selected === 4 ? " tuần sau" : ""} — soạn cặp`;
  const seen = [];
  next.periods.forEach(([subject]) => { if (!seen.includes(subject)) seen.push(subject); });
  $("prepChips").innerHTML = seen.map((subject) =>
    `<span style="${chipVars(subject)}">${subject}</span>`).join("");
}

function renderWeek() {
  const maxPeriods = Math.max(...DAYS.map((d) => d.periods.length));
  let html = "<thead><tr><th>Tiết</th>" +
    DAYS.map((d, i) => `<th class="${i === todayIdx ? "today-col" : ""}">${d.short}${i === todayIdx ? '<span class="today-dot" title="Hôm nay"></span>' : ""}</th>`).join("") +
    "</tr></thead><tbody>";
  for (let p = 0; p < maxPeriods; p++) {
    html += `<tr><th>${p + 1}</th>` + DAYS.map((d, i) => {
      const cell = d.periods[p];
      const cls = i === todayIdx ? ' class="today-col"' : "";
      return cell
        ? `<td${cls}><b>${cell[0]}</b><span>${cell[1]}</span></td>`
        : `<td${cls}><span>—</span></td>`;
    }).join("") + "</tr>";
  }
  html += `<tr><th>Cuối</th>` + DAYS.map((d, i) => {
    const cls = i === todayIdx ? ' class="today-col"' : "";
    return d.special
      ? `<td${cls}><b>${d.special.label}</b><span>${d.special.teacher}</span></td>`
      : `<td${cls}><span>—</span></td>`;
  }).join("") + "</tr></tbody>";
  $("weekTable").innerHTML = html;
}

/* Lịch thi: ngày đã qua mờ đi, ngày thi hôm nay có thẻ "Hôm nay". */
function renderExams() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  $("examDays").innerHTML = EXAMS.map((day) => {
    const state = day.date < today ? "is-past" : day.date === today ? "is-today" : "";
    const tag = day.date < today
      ? '<span class="exam-tag past">Đã qua</span>'
      : day.date === today ? '<span class="exam-tag today">Hôm nay</span>' : "";
    const rows = day.sessions.map((s) => `
      <div class="exam-row">
        <div class="exam-chip" style="${chipVars(s.key)}">${s.key}</div>
        <div class="exam-what">
          <div class="exam-name">${s.name}</div>
          ${s.note ? `<div class="exam-note">${s.note}</div>` : ""}
        </div>
        <div class="exam-time">
          <b>${s.start}–${s.end}</b>
          <span>Phát đề ${s.paper} · ${s.minutes} phút</span>
        </div>
      </div>`).join("");
    return `<article class="exam-day ${state}">
      <div class="exam-head"><h4>${day.label}</h4>${tag}</div>
      ${rows}
    </article>`;
  }).join("");
}


/* Lịch ôn ngược từ lịch thi 28–31/12: ôn tối theo phân môn vừa học trên lớp.
   Ngày đã qua mờ đi, ngày ôn hôm nay có thẻ "Hôm nay" như mục lịch thi. */
const REVIEWS = [
  { date: "2026-12-22", label: "Tối thứ ba 22/12", items: [["Hóa", "Vừa học tiết 3"], ["Tin", "Thi 30/12"]] },
  { date: "2026-12-23", label: "Tối thứ tư 23/12", items: [["Sinh", "Học 2 tiết"], ["Văn", "Ngữ văn"]] },
  { date: "2026-12-24", label: "Tối thứ năm 24/12", items: [["Lý", "Vừa học tiết 1"], ["Anh", "Học 2 tiết"]] },
  { date: "2026-12-25", label: "Tối thứ sáu 25/12", items: [["Địa", "Vừa học"], ["Sử", "Thi cùng ngày KHTN 28/12"]] },
  { date: "2026-12-26", label: "Thứ bảy 26/12", items: [["Toán", "Thi cuối 31/12"], ["Văn", "Lượt hai"], ["Anh", "Lượt hai"]] },
  { date: "2026-12-27", label: "Chủ nhật 27/12", items: [["KHTN", "Tổng 3 phân môn Lý · Sinh · Hóa"], ["Sử", "Lượt cuối, nhẹ, kết thúc sớm"]] },
  { date: "2026-12-28", label: "Thứ hai 28/12", items: [["KHTN", "Sáng: xem lại trước phát đề 13h30"], ["Văn", "Tối: ôn cho 29/12"], ["Anh", "Tối: ôn cho 29/12"]] },
  { date: "2026-12-29", label: "Tối thứ ba 29/12", items: [["Tin", "Ôn cho 30/12"], ["Địa", "Phân môn Địa lí"]] },
  { date: "2026-12-30", label: "Tối thứ tư 30/12", items: [["Toán", "Ôn cho 31/12"]] }
];

function renderReviews() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  $("reviewDays").innerHTML = REVIEWS.map((day) => {
    const state = day.date < today ? "is-past" : day.date === today ? "is-today" : "";
    const tag = day.date < today
      ? '<span class="exam-tag past">Đã qua</span>'
      : day.date === today ? '<span class="exam-tag today">Hôm nay</span>' : "";
    const rows = day.items.map(([subject, note]) => {
      const s = SUBJECTS[subject] || {};
      const name = s.note ? `${subject} <span class="review-note">${s.note}</span>` : subject;
      return `
      <div class="exam-row">
        <div class="exam-chip" style="${chipVars(subject)}">${subject}</div>
        <div class="exam-what">
          <div class="exam-name">${name}</div>
          <div class="exam-note">${note}</div>
        </div>
      </div>`;
    }).join("");
    return `<article class="exam-day ${state}">
      <div class="exam-head"><h4>${day.label}</h4>${tag}</div>
      ${rows}
    </article>`;
  }).join("");
}

const pane = $("dayPane");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function setPane(x, opacity, animate) {
  pane.style.transition = animate && !reducedMotion
    ? "transform .22s cubic-bezier(.2,.7,.3,1), opacity .22s ease" : "none";
  pane.style.transform = x ? `translateX(${x}px)` : "";
  pane.style.opacity = opacity == null ? "" : String(opacity);
}

/* Chuyển ngày kèm hiệu ứng trượt: dir = 1 (sang ngày sau), -1 (về ngày trước). */
function selectDay(i, dir) {
  if (i === selected || i < 0 || i >= DAYS.length) { setPane(0, null, true); return; }
  const direction = dir || (i > selected ? 1 : -1);
  if (reducedMotion) {
    selected = i; renderTabs(); renderDay(); setPane(0, null, false);
    document.dispatchEvent(new Event("dayshown"));
    return;
  }
  const w = Math.min(pane.offsetWidth || 360, 480);
  setPane(-direction * w * 0.35, 0, true);
  window.setTimeout(() => {
    selected = i; renderTabs(); renderDay();
    document.dispatchEvent(new Event("dayshown"));
    setPane(direction * w * 0.35, 0, false);
    requestAnimationFrame(() => requestAnimationFrame(() => setPane(0, null, true)));
  }, 170);
}

weekBtn.addEventListener("click", () => {
  const show = weekView.hidden;
  weekView.hidden = !show;
  weekBtn.setAttribute("aria-pressed", String(show));
  weekBtn.textContent = show ? "Thu gọn" : "Cả tuần";
  if (show && weekView.scrollIntoView) weekView.scrollIntoView({ behavior: "smooth", block: "nearest" });
});

/* Vuốt trượt chuyển ngày: nội dung đi theo ngón tay, thả ra trượt tiếp
   sang ngày kề hoặc bật về chỗ cũ. Ở ngày đầu/cuối kéo nặng tay hơn (lực cản). */
(() => {
  const main = document.querySelector("main");
  let startX = 0, startY = 0, dx = 0, dragging = false, locked = null, startT = 0;

  main.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.target.closest("button, a, .week-scroll")) return;
    startX = e.clientX; startY = e.clientY; dx = 0;
    dragging = true; locked = null; startT = performance.now();
  });

  main.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const mx = e.clientX - startX, my = e.clientY - startY;
    if (!locked) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      locked = Math.abs(mx) > Math.abs(my) ? "x" : "y";
      if (locked === "y") { dragging = false; return; } /* cuộn dọc bình thường */
    }
    dx = mx;
    const atEdge = (selected === 0 && dx > 0) || (selected === DAYS.length - 1 && dx < 0);
    const shown = atEdge ? dx * 0.35 : dx;
    setPane(shown, 1 - Math.min(Math.abs(shown) / 700, 0.35), false);
  });

  const finish = () => {
    if (!dragging) return;
    dragging = false;
    if (locked !== "x") return;
    const dt = Math.max(performance.now() - startT, 1);
    const velocity = Math.abs(dx) / dt; /* px/ms */
    const goNext = dx < 0 && selected < DAYS.length - 1;
    const goPrev = dx > 0 && selected > 0;
    if ((goNext || goPrev) && (Math.abs(dx) > 64 || (Math.abs(dx) > 40 && velocity > 0.5))) {
      selectDay(selected + (goNext ? 1 : -1), goNext ? 1 : -1);
    } else {
      setPane(0, null, true); /* bật về */
    }
  };
  main.addEventListener("pointerup", finish);
  main.addEventListener("pointercancel", finish);

  document.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") selectDay(selected + 1, 1);
    if (e.key === "ArrowLeft") selectDay(selected - 1, -1);
  });
})();

/* Đọc thời khóa biểu ngày đang xem bằng file audio tạo sẵn
   (giọng vi-VN-HoaiMyNeural, audio/day-0.mp3 ... day-4.mp3):
   "Thứ Hai có các môn: Ngữ văn, Lịch sử... Nhắc lại, thứ Hai có các môn: ..."
   Tự động đọc khi mở app / chuyển ngày (công tắc Tự động đọc, lưu localStorage).
   Trình duyệt chặn tự phát khi chưa có tương tác đầu tiên thì hiện nút Đọc;
   đang đọc chỉ hiện nút Dừng. File lỗi rơi về giọng máy (Web Speech). */
(() => {
  const btn = $("speakBtn");
  const label = btn.querySelector("span");
  const toggle = $("autoReadToggle");
  const audio = new Audio();
  audio.preload = "auto";
  let speaking = false;
  let autoRead = true;
  try { autoRead = localStorage.getItem("tkb-auto-read") !== "off"; } catch (e) {}
  toggle.checked = autoRead;

  function daySentence(day) {
    const seen = [];
    day.periods.forEach(([subject]) => {
      const full = (SUBJECTS[subject] || {}).full || subject;
      if (!seen.includes(full)) seen.push(full);
    });
    return `${day.name} có các môn: ${seen.join(", ")}.`;
  }

  /* Trạng thái nút: đang đọc -> Dừng; tắt tự động / bị chặn tự phát -> Đọc;
     tự động bật và không đọc -> ẩn. */
  function refreshBtn(blocked) {
    btn.classList.toggle("speaking", speaking);
    label.textContent = speaking ? "Dừng" : "Đọc";
    btn.hidden = speaking ? false : (autoRead && !blocked);
  }

  function stop() {
    audio.pause();
    audio.currentTime = 0;
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    speaking = false;
    refreshBtn(false);
  }

  function speakFallback(day) {
    if (!("speechSynthesis" in window)) { speaking = false; refreshBtn(true); return; }
    const first = daySentence(day);
    const repeat = "Nhắc lại, " + first.charAt(0).toLowerCase() + first.slice(1);
    const utter = new SpeechSynthesisUtterance(`${first} ${repeat}`);
    utter.lang = "vi-VN";
    utter.rate = 0.95;
    const viVoice = speechSynthesis.getVoices().find((v) => /^vi/i.test(v.lang));
    if (viVoice) utter.voice = viVoice;
    utter.onend = utter.onerror = () => { speaking = false; refreshBtn(false); };
    speechSynthesis.cancel();
    speechSynthesis.speak(utter);
  }

  function playDay() {
    speaking = true;
    refreshBtn(false);
    audio.src = `audio/day-${selected}.mp3`;
    const p = audio.play();
    if (p && p.catch) p.catch((err) => {
      if (!speaking) return;
      if (err && err.name === "NotAllowedError") {
        /* Chưa có tương tác đầu tiên: chờ người dùng bấm Đọc. */
        speaking = false;
        refreshBtn(true);
      } else if (err && err.name !== "AbortError") {
        speakFallback(DAYS[selected]);
      }
    });
  }

  audio.addEventListener("ended", () => { speaking = false; refreshBtn(false); });
  audio.addEventListener("error", () => { if (speaking) speakFallback(DAYS[selected]); });

  btn.addEventListener("click", () => {
    if (speaking) stop(); else playDay();
  });

  toggle.addEventListener("change", () => {
    autoRead = toggle.checked;
    try { localStorage.setItem("tkb-auto-read", autoRead ? "on" : "off"); } catch (e) {}
    if (autoRead) playDay(); else stop();
  });

  /* Chuyển ngày xong: tự đọc ngày mới, hoặc dừng nếu tắt tự động. */
  document.addEventListener("dayshown", () => {
    if (autoRead) playDay(); else if (speaking) stop();
  });

  refreshBtn(false);
  /* Mở app: tự đọc ngày đang xem (thường là hôm nay). */
  if (autoRead) playDay();
})();

renderTabs();
renderDay();
renderReviews();
renderExams();
renderWeek();
