"use strict";

/* Cafe Manager — standalone static version.
   Canvas of coffee tables on a dot grid; state in localStorage. */

const STORAGE_KEY = "cafe-manager-v1";
const CELL_MIN = 16;
const CELL_MAX = 40;
const CELL_DEFAULT = 24;

const COLORS = {
  teal: "#2a9d8f",
  terracotta: "#e07a5f",
  mustard: "#e9c46a",
  slate: "#64748b",
  plum: "#8e6cc8",
  sage: "#84a98c",
  rose: "#e5989b",
  blue: "#4a90d9",
};
const DARK_TEXT_COLORS = new Set(["mustard", "sage", "rose"]);

const SEED_TABLES = [
  { id: "t1", label: "Rectangle 1", x: 10, y: 8, w: 5, h: 2, color: "teal", locked: true },
  { id: "t2", label: "Rectangle 2", x: 4, y: 8, w: 6, h: 4, color: "terracotta", locked: true },
  { id: "t3", label: "Rectangle 3", x: 13, y: 14, w: 3, h: 3, color: "mustard", locked: false },
  { id: "t4", label: "Rectangle 4", x: 16, y: 6, w: 6, h: 4, color: "slate", locked: true },
  { id: "t5", label: "Rectangle 5", x: 4, y: 14, w: 8, h: 4, color: "plum", locked: false },
  { id: "t6", label: "Rectangle 1", x: 4, y: 19, w: 8, h: 3, color: "teal", locked: false },
];

const LOCK_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 1 1 6 0v3H9z"/></svg>';

const HINTS = {
  draw: "Drag to draw a table · click to place a 4×3 table",
  select: "Drag a table to move it · drag empty space to pan · right-click a table to lock it",
  pan: "Drag to pan · Ctrl+wheel zooms the grid",
};

/* ---------------- State ---------------- */
let tables = loadTables();
let selectedId = null;
let tool = "select";
let cellSize = CELL_DEFAULT;
let viewX = 0; // px offset of cell (0,0) from canvas top-left
let viewY = 0;
let spaceDown = false;
let idCounter = 0;

/* ---------------- DOM ---------------- */
const canvasWrap = document.getElementById("canvas-wrap");
const canvas = document.getElementById("canvas");
const tablesEl = document.getElementById("tables");
const previewEl = document.getElementById("draw-preview");
const centerBtn = document.getElementById("center-btn");
const contextMenu = document.getElementById("context-menu");
const zoomLabel = document.getElementById("zoom-label");
const statusCount = document.getElementById("status-count");
const statusView = document.getElementById("status-view");
const statusHint = document.getElementById("status-hint");
const noSelectionEl = document.getElementById("no-selection");
const propsBody = document.getElementById("props-body");
const nameInput = document.getElementById("prop-name");
const xInput = document.getElementById("prop-x");
const yInput = document.getElementById("prop-y");
const wInput = document.getElementById("prop-w");
const hInput = document.getElementById("prop-h");
const lockedChip = document.getElementById("locked-chip");
const lockBtn = document.getElementById("lock-btn");
const swatchesEl = document.getElementById("color-swatches");

/* ---------------- Persistence ---------------- */
function loadTables() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(normalizeTable).filter(Boolean);
    }
  } catch (e) { /* fall through to seed */ }
  const seed = SEED_TABLES.map((t) => ({ ...t }));
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(seed)); } catch (e) { /* ignore */ }
  return seed;
}

function normalizeTable(t) {
  if (!t || typeof t !== "object") return null;
  return {
    id: String(t.id || nextId()),
    label: String(t.label || "Table"),
    x: Math.round(Number(t.x) || 0),
    y: Math.round(Number(t.y) || 0),
    w: Math.max(1, Math.round(Number(t.w) || 1)),
    h: Math.max(1, Math.round(Number(t.h) || 1)),
    color: COLORS[t.color] ? t.color : "teal",
    locked: Boolean(t.locked),
  };
}

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(tables)); } catch (e) { /* ignore */ }
}

function nextId() {
  idCounter += 1;
  return "t" + Date.now().toString(36) + "-" + idCounter;
}

function selected() {
  return tables.find((t) => t.id === selectedId) || null;
}

function nextTableNumber() {
  let max = 0;
  for (const t of tables) {
    const m = /^Table (\d+)$/.exec(t.label);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return Math.max(max, tables.length) + 1;
}

/* ---------------- Geometry helpers ---------------- */
function canvasSize() {
  const w = canvasWrap.clientWidth || 800;
  const h = canvasWrap.clientHeight || 600;
  return { w, h };
}

function cellToPx(cx, cy) {
  return { px: viewX + cx * cellSize, py: viewY + cy * cellSize };
}

function pxToCell(px, py) {
  return {
    cx: Math.floor((px - viewX) / cellSize),
    cy: Math.floor((py - viewY) / cellSize),
  };
}

function eventPos(e) {
  const rect = canvasWrap.getBoundingClientRect();
  return { px: e.clientX - rect.left, py: e.clientY - rect.top };
}

function tableAtCell(cx, cy) {
  for (let i = tables.length - 1; i >= 0; i--) {
    const t = tables[i];
    if (cx >= t.x && cx < t.x + t.w && cy >= t.y && cy < t.y + t.h) return t;
  }
  return null;
}

function boundingBox() {
  if (!tables.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const t of tables) {
    minX = Math.min(minX, t.x);
    minY = Math.min(minY, t.y);
    maxX = Math.max(maxX, t.x + t.w);
    maxY = Math.max(maxY, t.y + t.h);
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

function offscreenCount() {
  const { w, h } = canvasSize();
  let count = 0;
  for (const t of tables) {
    const { px, py } = cellToPx(t.x, t.y);
    const pw = t.w * cellSize;
    const ph = t.h * cellSize;
    if (px + pw <= 0 || py + ph <= 0 || px >= w || py >= h) count += 1;
  }
  return count;
}

/* ---------------- Rendering ---------------- */
const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

function render() {
  canvas.style.setProperty("--cell", cellSize + "px");
  canvas.style.setProperty("--ox", viewX + "px");
  canvas.style.setProperty("--oy", viewY + "px");
  canvas.className = "tool-" + tool + (drag && drag.kind === "pan" ? " panning" : "");
  zoomLabel.textContent = cellSize + "px/cell";

  tablesEl.innerHTML = "";
  for (const t of tables) {
    const { px, py } = cellToPx(t.x, t.y);
    const el = document.createElement("div");
    el.className = "table" + (t.id === selectedId ? " selected" : "");
    el.dataset.id = t.id;
    el.style.left = px + "px";
    el.style.top = py + "px";
    el.style.width = t.w * cellSize + "px";
    el.style.height = t.h * cellSize + "px";
    el.style.background = COLORS[t.color];
    el.style.color = DARK_TEXT_COLORS.has(t.color) ? "#26221d" : "#ffffff";
    const label = document.createElement("span");
    label.className = "table-label";
    label.textContent = t.label;
    el.appendChild(label);
    if (t.locked) {
      const badge = document.createElement("span");
      badge.className = "lock-badge";
      badge.title = "Position locked";
      badge.innerHTML = LOCK_SVG;
      el.appendChild(badge);
    }
    tablesEl.appendChild(el);

    if (t.id === selectedId && !t.locked) {
      const positions = {
        nw: [px, py], n: [px + (t.w * cellSize) / 2, py], ne: [px + t.w * cellSize, py],
        e: [px + t.w * cellSize, py + (t.h * cellSize) / 2],
        se: [px + t.w * cellSize, py + t.h * cellSize],
        s: [px + (t.w * cellSize) / 2, py + t.h * cellSize],
        sw: [px, py + t.h * cellSize], w: [px, py + (t.h * cellSize) / 2],
      };
      for (const name of HANDLES) {
        const handle = document.createElement("div");
        handle.className = "handle";
        handle.dataset.handle = name;
        handle.style.left = positions[name][0] + "px";
        handle.style.top = positions[name][1] + "px";
        tablesEl.appendChild(handle);
      }
    }
  }

  renderProperties();
  renderStatus();
}

function renderProperties() {
  const t = selected();
  noSelectionEl.hidden = Boolean(t);
  propsBody.hidden = !t;
  if (!t) return;
  if (document.activeElement !== nameInput) nameInput.value = t.label;
  xInput.value = t.x;
  yInput.value = t.y;
  wInput.value = t.w;
  hInput.value = t.h;
  for (const input of [xInput, yInput, wInput, hInput]) input.disabled = t.locked;
  lockedChip.hidden = !t.locked;
  lockBtn.textContent = t.locked ? "Unlock position" : "Lock position";
  for (const sw of swatchesEl.children) {
    sw.classList.toggle("active", sw.dataset.color === t.color);
  }
}

function renderStatus() {
  const locked = tables.filter((t) => t.locked).length;
  statusCount.textContent = tables.length + " tables · " + locked + " locked";
  const topLeft = pxToCell(0, 0);
  statusView.textContent = "View cell (" + topLeft.cx + ", " + topLeft.cy + ")";
  statusHint.textContent = HINTS[tool];
  const off = offscreenCount();
  centerBtn.classList.toggle("has-offscreen", off > 0);
  centerBtn.textContent = off > 0 ? "Center (" + off + " off-screen)" : "Center";
}

/* ---------------- View: pan / zoom / center ---------------- */
function setCellSize(next, anchorPx, anchorPy) {
  const clamped = Math.max(CELL_MIN, Math.min(CELL_MAX, Math.round(next)));
  if (clamped === cellSize) return;
  if (anchorPx != null) {
    // Keep the cell under the anchor point stationary.
    const cellX = (anchorPx - viewX) / cellSize;
    const cellY = (anchorPy - viewY) / cellSize;
    cellSize = clamped;
    viewX = anchorPx - cellX * cellSize;
    viewY = anchorPy - cellY * cellSize;
  } else {
    const { w, h } = canvasSize();
    const cellX = (w / 2 - viewX) / cellSize;
    const cellY = (h / 2 - viewY) / cellSize;
    cellSize = clamped;
    viewX = w / 2 - cellX * cellSize;
    viewY = h / 2 - cellY * cellSize;
  }
  render();
}

function centerView() {
  const { w, h } = canvasSize();
  const box = boundingBox();
  if (!box) {
    viewX = Math.round(w / 2);
    viewY = Math.round(h / 2);
    render();
    return;
  }
  // Zoom out if needed so the whole bounding box fits (with 1 cell padding).
  const fitCell = Math.floor(Math.min(w / (box.w + 2), h / (box.h + 2)));
  if (fitCell < cellSize) cellSize = Math.max(CELL_MIN, fitCell);
  viewX = Math.round((w - box.w * cellSize) / 2 - box.minX * cellSize);
  viewY = Math.round((h - box.h * cellSize) / 2 - box.minY * cellSize);
  render();
}

function anyTableOutsideFrame() {
  const { w, h } = canvasSize();
  return tables.some((t) => {
    const { px, py } = cellToPx(t.x, t.y);
    return px < 0 || py < 0 || px + t.w * cellSize > w || py + t.h * cellSize > h;
  });
}

/* ---------------- Table operations ---------------- */
function addTable(x, y, w, h) {
  const colorNames = Object.keys(COLORS);
  const t = {
    id: nextId(),
    label: "Table " + nextTableNumber(),
    x, y, w: w || 4, h: h || 3,
    color: colorNames[tables.length % colorNames.length],
    locked: false,
  };
  tables.push(t);
  selectedId = t.id;
  save();
  render();
  return t;
}

function addTableInView() {
  const { w, h } = canvasSize();
  const center = pxToCell(w / 2, h / 2);
  const cascade = (tables.length % 5) - 2;
  addTable(center.cx - 2 + cascade, center.cy - 1 + cascade, 4, 3);
}

function duplicateSelected() {
  const t = selected();
  if (!t) return;
  const copy = {
    ...t,
    id: nextId(),
    label: t.label + " (copy)",
    x: t.x + 1,
    y: t.y + 1,
    locked: false,
  };
  tables.push(copy);
  selectedId = copy.id;
  save();
  render();
}

function deleteSelected() {
  const t = selected();
  if (!t) return;
  tables = tables.filter((item) => item.id !== t.id);
  selectedId = null;
  save();
  render();
}

function toggleLock(t) {
  if (!t) return;
  t.locked = !t.locked;
  save();
  render();
}

/* ---------------- Pointer interaction ---------------- */
let drag = null;

canvasWrap.addEventListener("pointerdown", (e) => {
  if (e.target.closest && e.target.closest("#center-btn, #context-menu")) return;
  hideContextMenu();
  const { px, py } = eventPos(e);
  const { cx, cy } = pxToCell(px, py);

  if (e.button === 1 || tool === "pan" || spaceDown) {
    drag = { kind: "pan", startPx: px, startPy: py, startViewX: viewX, startViewY: viewY };
    e.preventDefault();
    render();
    return;
  }
  if (e.button !== 0) return;

  // Resize handle?
  const handleEl = e.target.closest ? e.target.closest(".handle") : null;
  const sel = selected();
  if (handleEl && sel && !sel.locked) {
    drag = {
      kind: "resize", handle: handleEl.dataset.handle,
      startCellX: cx, startCellY: cy,
      orig: { x: sel.x, y: sel.y, w: sel.w, h: sel.h },
    };
    e.preventDefault();
    return;
  }

  if (tool === "draw") {
    drag = { kind: "draw", startCellX: cx, startCellY: cy, curCellX: cx, curCellY: cy, moved: false };
    updatePreview();
    e.preventDefault();
    return;
  }

  // Select tool
  const hit = tableAtCell(cx, cy);
  if (hit) {
    selectedId = hit.id;
    if (!hit.locked) {
      drag = {
        kind: "move", startCellX: cx, startCellY: cy,
        origX: hit.x, origY: hit.y, moved: false,
      };
    }
    render();
  } else {
    selectedId = null;
    drag = { kind: "pan", startPx: px, startPy: py, startViewX: viewX, startViewY: viewY };
    render();
  }
});

window.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const { px, py } = eventPos(e);
  const { cx, cy } = pxToCell(px, py);
  const sel = selected();

  if (drag.kind === "pan") {
    viewX = drag.startViewX + (px - drag.startPx);
    viewY = drag.startViewY + (py - drag.startPy);
    render();
  } else if (drag.kind === "draw") {
    drag.curCellX = cx;
    drag.curCellY = cy;
    if (cx !== drag.startCellX || cy !== drag.startCellY) drag.moved = true;
    updatePreview();
  } else if (drag.kind === "move" && sel && !sel.locked) {
    sel.x = drag.origX + (cx - drag.startCellX);
    sel.y = drag.origY + (cy - drag.startCellY);
    drag.moved = true;
    render();
  } else if (drag.kind === "resize" && sel && !sel.locked) {
    const dx = cx - drag.startCellX;
    const dy = cy - drag.startCellY;
    const o = drag.orig;
    let { x, y, w, h } = o;
    if (drag.handle.includes("e")) w = Math.max(1, o.w + dx);
    if (drag.handle.includes("s")) h = Math.max(1, o.h + dy);
    if (drag.handle.includes("w")) {
      const newW = Math.max(1, o.w - dx);
      x = o.x + (o.w - newW);
      w = newW;
    }
    if (drag.handle.includes("n")) {
      const newH = Math.max(1, o.h - dy);
      y = o.y + (o.h - newH);
      h = newH;
    }
    sel.x = x; sel.y = y; sel.w = w; sel.h = h;
    render();
  }
});

window.addEventListener("pointerup", () => {
  if (!drag) return;
  if (drag.kind === "draw") {
    previewEl.hidden = true;
    if (!drag.moved) {
      addTable(drag.startCellX, drag.startCellY, 4, 3);
    } else {
      const x = Math.min(drag.startCellX, drag.curCellX);
      const y = Math.min(drag.startCellY, drag.curCellY);
      const w = Math.abs(drag.curCellX - drag.startCellX) + 1;
      const h = Math.abs(drag.curCellY - drag.startCellY) + 1;
      addTable(x, y, w, h);
    }
  } else if (drag.kind === "move" || drag.kind === "resize") {
    save();
    render();
  } else if (drag.kind === "pan") {
    render();
  }
  drag = null;
});

function updatePreview() {
  if (!drag || drag.kind !== "draw") return;
  const x = Math.min(drag.startCellX, drag.curCellX);
  const y = Math.min(drag.startCellY, drag.curCellY);
  const w = Math.abs(drag.curCellX - drag.startCellX) + 1;
  const h = Math.abs(drag.curCellY - drag.startCellY) + 1;
  const { px, py } = cellToPx(x, y);
  previewEl.hidden = false;
  previewEl.style.left = px + "px";
  previewEl.style.top = py + "px";
  previewEl.style.width = w * cellSize + "px";
  previewEl.style.height = h * cellSize + "px";
}

canvasWrap.addEventListener("wheel", (e) => {
  e.preventDefault();
  const { px, py } = eventPos(e);
  if (e.ctrlKey || e.metaKey) {
    setCellSize(cellSize + (e.deltaY < 0 ? 2 : -2), px, py);
  } else {
    viewX -= e.deltaX;
    viewY -= e.deltaY;
    render();
  }
}, { passive: false });

/* ---------------- Context menu (right-click) ---------------- */
canvasWrap.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  const { px, py } = eventPos(e);
  const { cx, cy } = pxToCell(px, py);
  const hit = tableAtCell(cx, cy);
  if (!hit) {
    hideContextMenu();
    return;
  }
  selectedId = hit.id;
  render();
  contextMenu.innerHTML = "";
  const title = document.createElement("div");
  title.className = "ctx-title";
  title.textContent = hit.label;
  const meta = document.createElement("div");
  meta.className = "ctx-meta";
  meta.textContent =
    hit.w + "×" + hit.h + " cells at (" + hit.x + ", " + hit.y + ") · " +
    (hit.locked ? "Position locked" : "Position unlocked");
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = hit.locked ? "Unlock position" : "Lock position";
  btn.addEventListener("click", () => {
    toggleLock(hit);
    hideContextMenu();
  });
  contextMenu.appendChild(title);
  contextMenu.appendChild(meta);
  contextMenu.appendChild(btn);
  contextMenu.hidden = false;
  const { w, h } = canvasSize();
  contextMenu.style.left = Math.min(px, Math.max(0, w - 230)) + "px";
  contextMenu.style.top = Math.min(py, Math.max(0, h - 140)) + "px";
});

function hideContextMenu() {
  contextMenu.hidden = true;
}
document.addEventListener("pointerdown", (e) => {
  if (!contextMenu.hidden && !contextMenu.contains(e.target)) hideContextMenu();
});

/* ---------------- Toolbar / panel wiring ---------------- */
for (const btn of document.querySelectorAll(".tool-btn")) {
  btn.addEventListener("click", () => setTool(btn.dataset.tool));
}
function setTool(next) {
  tool = next;
  for (const btn of document.querySelectorAll(".tool-btn")) {
    const active = btn.dataset.tool === tool;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  }
  render();
}

document.getElementById("add-table-btn").addEventListener("click", addTableInView);
document.getElementById("zoom-in-btn").addEventListener("click", () => setCellSize(cellSize + 2));
document.getElementById("zoom-out-btn").addEventListener("click", () => setCellSize(cellSize - 2));
centerBtn.addEventListener("click", centerView);
document.getElementById("clear-btn").addEventListener("click", () => {
  if (!tables.length) return;
  if (window.confirm("Delete all " + tables.length + " tables?")) {
    tables = [];
    selectedId = null;
    save();
    render();
  }
});

for (const [name, hex] of Object.entries(COLORS)) {
  const sw = document.createElement("button");
  sw.type = "button";
  sw.className = "swatch";
  sw.dataset.color = name;
  sw.title = name;
  sw.setAttribute("aria-label", "Color " + name);
  sw.style.background = hex;
  sw.addEventListener("click", () => {
    const t = selected();
    if (!t) return;
    t.color = name;
    save();
    render();
  });
  swatchesEl.appendChild(sw);
}

nameInput.addEventListener("input", () => {
  const t = selected();
  if (!t) return;
  t.label = nameInput.value;
  save();
  render();
});

function bindNumberInput(input, field, min) {
  input.addEventListener("change", () => {
    const t = selected();
    if (!t || t.locked) return;
    const value = Math.round(Number(input.value));
    if (!Number.isFinite(value)) { render(); return; }
    t[field] = min != null ? Math.max(min, value) : value;
    save();
    render();
  });
}
bindNumberInput(xInput, "x");
bindNumberInput(yInput, "y");
bindNumberInput(wInput, "w", 1);
bindNumberInput(hInput, "h", 1);

lockBtn.addEventListener("click", () => toggleLock(selected()));
document.getElementById("duplicate-btn").addEventListener("click", duplicateSelected);
document.getElementById("delete-btn").addEventListener("click", deleteSelected);

/* ---------------- Keyboard ---------------- */
window.addEventListener("keydown", (e) => {
  const tag = (e.target && e.target.tagName) || "";
  const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  if (e.code === "Space" && !typing) {
    spaceDown = true;
    e.preventDefault();
    return;
  }
  if (typing) return;

  const sel = selected();
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
    e.preventDefault();
    duplicateSelected();
  } else if (e.key === "Delete") {
    if (sel) { e.preventDefault(); deleteSelected(); }
  } else if (e.key.startsWith("Arrow")) {
    if (sel && !sel.locked) {
      e.preventDefault();
      if (e.key === "ArrowLeft") sel.x -= 1;
      if (e.key === "ArrowRight") sel.x += 1;
      if (e.key === "ArrowUp") sel.y -= 1;
      if (e.key === "ArrowDown") sel.y += 1;
      save();
      render();
    }
  } else if (e.key.toLowerCase() === "l") {
    if (sel) toggleLock(sel);
  } else if (e.key.toLowerCase() === "c" || e.key === "Home") {
    e.preventDefault();
    centerView();
  } else if (e.key === "Escape") {
    hideContextMenu();
    selectedId = null;
    render();
  }
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space") spaceDown = false;
});
window.addEventListener("resize", render);

/* ---------------- Init ---------------- */
render();
if (anyTableOutsideFrame()) centerView();

/* Small API for smoke tests / debugging. */
window.CafeManager = {
  getTables: () => tables.map((t) => ({ ...t })),
  selectTable: (id) => { selectedId = id; render(); },
  addTableInView,
  centerView,
  getView: () => ({ viewX, viewY, cellSize }),
};
