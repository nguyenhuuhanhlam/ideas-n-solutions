"use strict";

/* Thời khóa biểu lớp 6A5 — THCS Lý Thường Kiệt (cột tô xanh trong bảng của trường).
   Mỗi tiết: [môn, giáo viên]. Tiết đặc biệt ghi label riêng. */
const SUBJECTS = {
  "Toán": { full: "Toán", chip: "#dbeafe", text: "#1e40af" },
  "Văn": { full: "Ngữ văn", chip: "#fce7f3", text: "#9d174d" },
  "Anh": { full: "Tiếng Anh", chip: "#ede9fe", text: "#5b21b6" },
  "KHTN": { full: "Khoa học tự nhiên", chip: "#d1fae5", text: "#065f46" },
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
      ["Tin", "Trang"], ["Anh", "Ngọc"], ["KHTN", "Thùy"], ["Toán", "Hà"], ["Toán", "Hà"]
    ]
  },
  {
    name: "Thứ Tư", short: "T4",
    periods: [
      ["Văn", "Chi"], ["Văn", "Chi"], ["KHTN", "Thảo"], ["KHTN", "Thảo"], ["CN", "Châu"]
    ]
  },
  {
    name: "Thứ Năm", short: "T5",
    periods: [
      ["KHTN", "Tuyết"], ["Toán", "Hà"], ["Anh", "Ngọc"], ["Anh", "Ngọc"], ["Sử", "Kiều"]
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
      aria-selected="${i === selected}" class="${i === todayIdx ? "is-today" : ""}">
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
    const full = s.full !== g.subject ? ` <span class="full">· ${s.full}</span>` : "";
    const tag = g.from !== g.to ? `<span class="double-tag">Tiết đôi</span>` : "";
    return `<li class="period" style="${chipVars(g.subject)}">
      <div class="no"><span>Tiết</span><b>${range}</b></div>
      <div class="what">
        <div class="subject">${g.subject}${full}</div>
        <div class="teacher">Giáo viên: <b>${g.teacher}</b></div>
      </div>${tag}
    </li>`;
  });

  if (day.special) {
    const sp = day.special;
    cards.push(`<li class="period special">
      <div class="no"><span>Cuối</span><b>★</b></div>
      <div class="what">
        <div class="subject">${sp.label} <span class="full">· ${sp.full}</span></div>
        <div class="teacher">Giáo viên: <b>${sp.teacher}</b></div>
      </div>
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
    DAYS.map((d, i) => `<th class="${i === todayIdx ? "today-col" : ""}">${d.short}</th>`).join("") +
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

function selectDay(i) {
  selected = i;
  renderTabs();
  renderDay();
}

weekBtn.addEventListener("click", () => {
  const show = weekView.hidden;
  weekView.hidden = !show;
  weekBtn.setAttribute("aria-pressed", String(show));
  weekBtn.textContent = show ? "Thu gọn" : "Cả tuần";
  if (show && weekView.scrollIntoView) weekView.scrollIntoView({ behavior: "smooth", block: "nearest" });
});

/* Vuốt ngang để chuyển ngày trên điện thoại. */
let touchX = null;
document.querySelector("main").addEventListener("touchstart", (e) => {
  touchX = e.changedTouches[0].clientX;
}, { passive: true });
document.querySelector("main").addEventListener("touchend", (e) => {
  if (touchX === null) return;
  const dx = e.changedTouches[0].clientX - touchX;
  touchX = null;
  if (Math.abs(dx) < 60) return;
  const next = dx < 0 ? selected + 1 : selected - 1;
  if (next >= 0 && next < DAYS.length) selectDay(next);
}, { passive: true });

renderTabs();
renderDay();
renderWeek();
