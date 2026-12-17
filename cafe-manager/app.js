"use strict";

/* Cafe Manager — standalone static version.
   Canvas of coffee tables on a dot grid; state in localStorage. */

const STORAGE_KEY = "cafe-manager-v1";
const MENU_KEY = "cafe-manager-menu-v1";
const ORDERS_KEY = "cafe-manager-orders-v1";
const MODE_KEY = "cafe-manager-mode-v1";
const PANEL_KEY = "cafe-manager-panel-v1";

const SUGAR_LEVELS = [0, 30, 50, 70, 100];
const ICE_LEVELS = [0, 30, 50, 70, 100];
const TOPPINGS = [
  { name: "Pearl", price: 8000 },
  { name: "Jelly", price: 6000 },
  { name: "Pudding", price: 8000 },
  { name: "Cheese Foam", price: 10000 },
  { name: "Extra Shot", price: 10000 },
];

function seedMenu() {
  const cats = [
    { id: "cat-coffee", name: "Coffee" },
    { id: "cat-tea", name: "Tea" },
    { id: "cat-juice", name: "Juice & Smoothie" },
    { id: "cat-cake", name: "Cake & Snacks" },
  ];
  const item = (id, name, categoryId, price, sizes, sugar, ice, toppings) => ({
    id, name, categoryId, price,
    sizes: sizes ? { S: sizes[0], M: sizes[1], L: sizes[2] } : null,
    modifiers: { sugar: Boolean(sugar), ice: Boolean(ice), toppings: Boolean(toppings) },
  });
  const items = [
    item("m-iced-black", "Iced Black Coffee", "cat-coffee", 25000, [25000, 30000, 35000], 1, 1, 1),
    item("m-iced-milk", "Iced Milk Coffee", "cat-coffee", 29000, [29000, 34000, 39000], 1, 1, 1),
    item("m-bac-xiu", "Bac Xiu", "cat-coffee", 32000, [32000, 37000, 42000], 1, 1, 1),
    item("m-salt-coffee", "Salt Coffee", "cat-coffee", 35000, [35000, 40000, 45000], 1, 1, 1),
    item("m-espresso", "Espresso", "cat-coffee", 30000, null, 1, 0, 0),
    item("m-americano", "Americano", "cat-coffee", 35000, [35000, 40000, 45000], 1, 1, 1),
    item("m-latte", "Latte", "cat-coffee", 45000, [45000, 50000, 55000], 1, 1, 1),
    item("m-cappuccino", "Cappuccino", "cat-coffee", 45000, [45000, 50000, 55000], 1, 0, 0),
    item("m-cold-brew", "Cold Brew", "cat-coffee", 45000, [45000, 50000, 55000], 1, 1, 1),
    item("m-peach-tea", "Peach Tea", "cat-tea", 35000, [35000, 40000, 45000], 1, 1, 1),
    item("m-lychee-tea", "Lychee Tea", "cat-tea", 35000, [35000, 40000, 45000], 1, 1, 1),
    item("m-lemon-tea", "Lemon Tea", "cat-tea", 30000, [30000, 35000, 40000], 1, 1, 1),
    item("m-milk-tea", "Milk Tea", "cat-tea", 35000, [35000, 40000, 45000], 1, 1, 1),
    item("m-matcha", "Matcha Latte", "cat-tea", 45000, [45000, 50000, 55000], 1, 1, 1),
    item("m-orange-juice", "Orange Juice", "cat-juice", 40000, [40000, 45000, 50000], 1, 1, 0),
    item("m-avocado", "Avocado Smoothie", "cat-juice", 45000, [45000, 50000, 55000], 1, 1, 0),
    item("m-mango", "Mango Smoothie", "cat-juice", 45000, [45000, 50000, 55000], 1, 1, 0),
    item("m-croissant", "Croissant", "cat-cake", 30000, null, 0, 0, 0),
    item("m-tiramisu", "Tiramisu", "cat-cake", 45000, null, 0, 0, 0),
    item("m-cheesecake", "Cheesecake", "cat-cake", 45000, null, 0, 0, 0),
    item("m-seeds", "Roasted Seeds", "cat-cake", 20000, null, 0, 0, 0),
  ];
  return { categories: cats, items };
}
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
let menu = loadMenu();
let orders = loadOrders();
let mode = loadMode();
let selectedId = null;
let serviceTableId = null;
let orderView = "bill"; // bill | add | options
let activeCategoryId = menu.categories.length ? menu.categories[0].id : null;
let pendingItem = null;
let pendingOptions = null;
let editingItemId = null;
let tool = "select";
let layoutTool = "select";
let cellSize = CELL_DEFAULT;
let viewX = 0; // px offset of cell (0,0) from canvas top-left
let viewY = 0;
let spaceDown = false;
let panelCollapsed = loadPanelCollapsed();
let menuMinimized = false;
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
const layoutPanel = document.getElementById("layout-panel");
const orderPanel = document.getElementById("order-panel");
const orderEmptyEl = document.getElementById("order-empty");
const orderBodyEl = document.getElementById("order-body");
const menuModal = document.getElementById("menu-modal");
const menuManagerBody = document.getElementById("menu-manager-body");
const panelEl = document.getElementById("properties");
const panelTitleEl = document.getElementById("panel-title");
const panelCollapseBtn = document.getElementById("panel-collapse-btn");
const panelTab = document.getElementById("panel-tab");
const menuDialog = document.getElementById("menu-dialog");
const menuMinimizeBtn = document.getElementById("menu-minimize-btn");
const toolbarEl = document.getElementById("toolbar");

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

function loadMenu() {
  try {
    const raw = localStorage.getItem(MENU_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.categories) && Array.isArray(parsed.items)) return parsed;
    }
  } catch (e) { /* fall through to seed */ }
  const seed = seedMenu();
  try { localStorage.setItem(MENU_KEY, JSON.stringify(seed)); } catch (e) { /* ignore */ }
  return seed;
}

function saveMenu() {
  try { localStorage.setItem(MENU_KEY, JSON.stringify(menu)); } catch (e) { /* ignore */ }
}

function loadOrders() {
  try {
    const raw = localStorage.getItem(ORDERS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    }
  } catch (e) { /* ignore */ }
  return {};
}

function saveOrders() {
  try { localStorage.setItem(ORDERS_KEY, JSON.stringify(orders)); } catch (e) { /* ignore */ }
}

function loadMode() {
  try {
    return localStorage.getItem(MODE_KEY) === "service" ? "service" : "layout";
  } catch (e) { return "layout"; }
}

function saveMode() {
  try { localStorage.setItem(MODE_KEY, mode); } catch (e) { /* ignore */ }
}

function loadPanelCollapsed() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PANEL_KEY) || "null");
    return Boolean(parsed && parsed.collapsed);
  } catch (e) { return false; }
}

function savePanelCollapsed() {
  try { localStorage.setItem(PANEL_KEY, JSON.stringify({ collapsed: panelCollapsed })); } catch (e) { /* ignore */ }
}

function expandPanel() {
  if (!panelCollapsed) return;
  panelCollapsed = false;
  savePanelCollapsed();
}

function collapsePanel() {
  panelCollapsed = true;
  savePanelCollapsed();
  render();
}

/* Floating panel chrome: title, collapsed tab (table name + order total). */
function renderPanelChrome() {
  document.body.classList.toggle("panel-collapsed", panelCollapsed);
  document.body.classList.toggle("panel-expanded", !panelCollapsed);
  panelEl.hidden = panelCollapsed;
  panelTab.hidden = !panelCollapsed;
  const active = mode === "service" ? tableById(serviceTableId) : selected();
  panelTitleEl.textContent = mode === "service" ? "Order" : "Properties";
  let tabText = mode === "service" ? "‹ Order" : "‹ Properties";
  let occupied = false;
  if (active) {
    tabText = "‹ " + active.label;
    const order = orderFor(active.id);
    if (order) {
      occupied = true;
      tabText += " · " + formatCompact(orderTotal(order)) + " · " + elapsedMinutes(order) + "m";
    }
  }
  panelTab.textContent = tabText;
  panelTab.classList.toggle("occupied", occupied);
  if (toolbarEl) {
    document.documentElement.style.setProperty("--toolbar-h", toolbarEl.offsetHeight + "px");
  }
}

/* ---------------- Money / order helpers ---------------- */
function formatVND(n) {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " ₫";
}

function formatCompact(n) {
  if (n >= 1000) {
    const k = n / 1000;
    return (Number.isInteger(k) ? String(k) : k.toFixed(1).replace(/\.0$/, "")) + "k";
  }
  return String(n);
}

function orderFor(tableId) {
  return orders[tableId] || null;
}

function orderTotal(order) {
  if (!order) return 0;
  return order.items.reduce((sum, line) => sum + line.unitPrice * line.qty, 0);
}

function elapsedMinutes(order) {
  if (!order) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(order.openedAt).getTime()) / 60000));
}

function tableById(id) {
  return tables.find((t) => t.id === id) || null;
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
    const order = orderFor(t.id);
    const isActive = mode === "service" ? t.id === serviceTableId : t.id === selectedId;
    const el = document.createElement("div");
    el.className = "table" + (isActive ? " selected" : "") + (order ? " occupied" : "");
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
    if (order) {
      const badge = document.createElement("span");
      badge.className = "order-badge";
      badge.textContent = formatCompact(orderTotal(order)) + " · " + elapsedMinutes(order) + "m";
      badge.title = "Open order: " + formatVND(orderTotal(order)) +
        ", opened " + elapsedMinutes(order) + " min ago";
      el.appendChild(badge);
    }
    tablesEl.appendChild(el);

    if (mode === "layout" && t.id === selectedId && !t.locked) {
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

  layoutPanel.hidden = mode !== "layout";
  orderPanel.hidden = mode !== "service";
  for (const el of document.querySelectorAll(".layout-only")) {
    el.hidden = mode !== "layout";
  }
  for (const btn of document.querySelectorAll(".mode-btn")) {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  }
  if (mode === "layout") renderProperties();
  else renderOrderPanel();
  renderStatus();
  renderPanelChrome();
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
  if (mode === "service") {
    const occupied = tables.filter((t) => orderFor(t.id)).length;
    statusCount.textContent = tables.length + " tables · " + occupied + " occupied";
  } else {
    const locked = tables.filter((t) => t.locked).length;
    statusCount.textContent = tables.length + " tables · " + locked + " locked";
  }
  const topLeft = pxToCell(0, 0);
  statusView.textContent = "View cell (" + topLeft.cx + ", " + topLeft.cy + ")";
  statusHint.textContent = mode === "service"
    ? "Click a table to open its order · drag empty space to pan"
    : HINTS[tool];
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
  expandPanel();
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
  expandPanel();
  save();
  render();
}

function deleteSelected() {
  const t = selected();
  if (!t) return;
  if (orderFor(t.id)) {
    const ok = window.confirm(
      t.label + " has an open order (" + formatVND(orderTotal(orderFor(t.id))) +
      "). Delete the table and discard its order?"
    );
    if (!ok) return;
    delete orders[t.id];
    saveOrders();
  }
  tables = tables.filter((item) => item.id !== t.id);
  selectedId = null;
  if (serviceTableId === t.id) serviceTableId = null;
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

  if (mode === "service") {
    const hit = tableAtCell(cx, cy);
    if (hit) {
      openTableOrder(hit.id);
    } else {
      drag = { kind: "pan", startPx: px, startPy: py, startViewX: viewX, startViewY: viewY };
      render();
    }
    return;
  }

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
    expandPanel();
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
  if (mode !== "layout") { hideContextMenu(); return; }
  const { px, py } = eventPos(e);
  const { cx, cy } = pxToCell(px, py);
  const hit = tableAtCell(cx, cy);
  if (!hit) {
    hideContextMenu();
    return;
  }
  selectedId = hit.id;
  expandPanel();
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
for (const btn of document.querySelectorAll(".mode-btn")) {
  btn.addEventListener("click", () => setMode(btn.dataset.mode));
}
function setMode(next) {
  if (next === mode) return;
  if (mode === "layout") layoutTool = tool;
  mode = next;
  saveMode();
  hideContextMenu();
  if (mode === "service") {
    setTool("select"); // click table = open order; Pan button toggles pan
  } else {
    setTool(layoutTool || "select");
  }
  render();
}

document.getElementById("menu-btn").addEventListener("click", openMenuManager);
document.getElementById("menu-close-btn").addEventListener("click", closeMenuManager);
menuModal.addEventListener("pointerdown", (e) => {
  if (e.target === menuModal) closeMenuManager();
});
panelCollapseBtn.addEventListener("click", collapsePanel);
panelTab.addEventListener("click", () => { expandPanel(); render(); });
menuMinimizeBtn.addEventListener("click", () => setMenuMinimized(!menuMinimized));
function setMenuMinimized(next) {
  menuMinimized = next;
  menuDialog.classList.toggle("minimized", menuMinimized);
  menuMinimizeBtn.textContent = menuMinimized ? "+" : "−";
  menuMinimizeBtn.setAttribute("aria-label", menuMinimized ? "Expand menu manager" : "Minimize menu manager");
  menuMinimizeBtn.title = menuMinimized ? "Expand" : "Minimize";
}

for (const btn of document.querySelectorAll(".tool-btn")) {
  btn.addEventListener("click", () => {
    // In Service mode the Pan button toggles pan on/off (back to click-to-order).
    if (mode === "service" && btn.dataset.tool === "pan" && tool === "pan") setTool("select");
    else setTool(btn.dataset.tool);
  });
}
function setTool(next) {
  tool = next;
  if (mode === "layout") layoutTool = next;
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
  const openOrders = Object.keys(orders).length;
  const msg = "Delete all " + tables.length + " tables?" +
    (openOrders ? " This also discards " + openOrders + " open order(s)." : "");
  if (window.confirm(msg)) {
    tables = [];
    orders = {};
    selectedId = null;
    serviceTableId = null;
    save();
    saveOrders();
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
  if (e.key === "Escape" && !menuModal.hidden) {
    closeMenuManager();
    return;
  }
  if (typing) return;

  if (mode === "service") {
    if (e.key.toLowerCase() === "c" || e.key === "Home") {
      e.preventDefault();
      centerView();
    } else if (e.key === "Escape") {
      serviceTableId = null;
      orderView = "bill";
      render();
    }
    return;
  }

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

/* ---------------- Orders (Service mode) ---------------- */
function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function openTableOrder(tableId) {
  serviceTableId = tableId;
  expandPanel();
  orderView = "bill";
  pendingItem = null;
  pendingOptions = null;
  render();
}

function ensureOrder(tableId) {
  if (!orders[tableId]) {
    orders[tableId] = {
      id: "o" + Date.now().toString(36),
      openedAt: new Date().toISOString(),
      items: [],
    };
  }
  return orders[tableId];
}

function lineKey(line) {
  return [
    line.itemId, line.size || "", line.sugar == null ? "" : line.sugar,
    line.ice == null ? "" : line.ice,
    line.toppings.map((t) => t.name).sort().join("+"),
    line.note || "",
  ].join("|");
}

function addOrderLine(tableId, line) {
  const order = ensureOrder(tableId);
  const existing = order.items.find((l) => lineKey(l) === lineKey(line));
  if (existing) existing.qty += line.qty;
  else order.items.push(line);
  saveOrders();
}

function pruneOrder(tableId) {
  const order = orders[tableId];
  if (order && order.items.length === 0) delete orders[tableId];
  saveOrders();
}

function lineOptionsSummary(line) {
  const parts = [];
  if (line.size) parts.push("Size " + line.size);
  if (line.sugar != null) parts.push("Sugar " + line.sugar + "%");
  if (line.ice != null) parts.push("Ice " + line.ice + "%");
  for (const t of line.toppings) parts.push("+ " + t.name);
  if (line.note) parts.push("“" + line.note + "”");
  return parts.join(" · ");
}

function renderOrderPanel() {
  const table = tableById(serviceTableId);
  orderEmptyEl.hidden = Boolean(table);
  orderBodyEl.hidden = !table;
  if (!table) return;
  orderBodyEl.innerHTML = "";

  const order = orderFor(table.id);
  const head = makeEl("div", "order-head");
  head.appendChild(makeEl("h2", null, table.label));
  const status = makeEl("span", "order-status " + (order ? "occupied" : "available"),
    order ? "Occupied" : "Available");
  head.appendChild(status);
  orderBodyEl.appendChild(head);

  if (order) {
    const opened = new Date(order.openedAt);
    const hh = String(opened.getHours()).padStart(2, "0");
    const mm = String(opened.getMinutes()).padStart(2, "0");
    orderBodyEl.appendChild(makeEl("p", "panel-note order-opened",
      "Opened " + hh + ":" + mm + " · " + elapsedMinutes(order) + " min"));
  }

  if (orderView === "add") { renderAddItems(table); return; }
  if (orderView === "options" && pendingItem) { renderOptionsSheet(table); return; }

  // Bill view
  if (!order || order.items.length === 0) {
    orderBodyEl.appendChild(makeEl("p", "panel-note", "No items yet."));
  } else {
    const list = makeEl("div", "order-lines");
    for (const line of order.items) {
      const row = makeEl("div", "order-line");
      row.dataset.lineId = line.lineId;
      const info = makeEl("div", "order-line-info");
      info.appendChild(makeEl("div", "order-line-name clamp-2", line.name));
      const summary = lineOptionsSummary(line);
      if (summary) info.appendChild(makeEl("div", "order-line-opts", summary));
      info.appendChild(makeEl("div", "order-line-unit", formatVND(line.unitPrice) + " each"));
      row.appendChild(info);

      const qtyBox = makeEl("div", "qty-box");
      const minus = makeEl("button", "qty-btn qty-minus", "−");
      minus.type = "button";
      minus.setAttribute("aria-label", "Decrease quantity");
      minus.addEventListener("click", () => {
        line.qty -= 1;
        if (line.qty <= 0) order.items = order.items.filter((l) => l.lineId !== line.lineId);
        pruneOrder(table.id);
        render();
      });
      const qty = makeEl("span", "qty-value", String(line.qty));
      const plus = makeEl("button", "qty-btn qty-plus", "+");
      plus.type = "button";
      plus.setAttribute("aria-label", "Increase quantity");
      plus.addEventListener("click", () => { line.qty += 1; saveOrders(); render(); });
      qtyBox.appendChild(minus);
      qtyBox.appendChild(qty);
      qtyBox.appendChild(plus);

      const controls = makeEl("div", "order-line-controls");
      controls.appendChild(qtyBox);
      const remove = makeEl("button", "line-remove", "✕");
      remove.type = "button";
      remove.setAttribute("aria-label", "Remove line");
      remove.addEventListener("click", () => {
        order.items = order.items.filter((l) => l.lineId !== line.lineId);
        pruneOrder(table.id);
        render();
      });
      controls.appendChild(remove);
      controls.appendChild(makeEl("div", "order-line-total", formatVND(line.unitPrice * line.qty)));
      row.appendChild(controls);
      list.appendChild(row);
    }
    orderBodyEl.appendChild(list);

    const totalRow = makeEl("div", "order-total-row");
    totalRow.appendChild(makeEl("span", null, "Total"));
    const totalEl = makeEl("span", null, formatVND(orderTotal(order)));
    totalEl.id = "order-total";
    totalRow.appendChild(totalEl);
    orderBodyEl.appendChild(totalRow);
  }

  const actions = makeEl("div", "order-actions");
  const addBtn = makeEl("button", "primary-btn", "Add items");
  addBtn.type = "button";
  addBtn.id = "add-items-btn";
  addBtn.addEventListener("click", () => { orderView = "add"; render(); });
  actions.appendChild(addBtn);
  if (order && order.items.length) {
    const closeBtn = makeEl("button", null, "Close bill");
    closeBtn.type = "button";
    closeBtn.id = "close-bill-btn";
    closeBtn.addEventListener("click", () => {
      if (window.confirm("Close bill for " + table.label + " — " + formatVND(orderTotal(order)) + "?")) {
        delete orders[table.id];
        saveOrders();
        render();
      }
    });
    actions.appendChild(closeBtn);
    const cancelBtn = makeEl("button", "danger-btn", "Cancel order");
    cancelBtn.type = "button";
    cancelBtn.id = "cancel-order-btn";
    cancelBtn.addEventListener("click", () => {
      if (window.confirm("Cancel the order for " + table.label + " without payment?")) {
        delete orders[table.id];
        saveOrders();
        render();
      }
    });
    actions.appendChild(cancelBtn);
  }
  orderBodyEl.appendChild(actions);
}

function itemDisplayPrice(item) {
  return item.sizes ? item.sizes.M : item.price;
}

function itemNeedsOptions(item) {
  return Boolean(item.sizes || item.modifiers.sugar || item.modifiers.ice || item.modifiers.toppings);
}

function renderAddItems(table) {
  const back = makeEl("button", "back-btn", "← Back to bill");
  back.type = "button";
  back.addEventListener("click", () => { orderView = "bill"; render(); });
  orderBodyEl.appendChild(back);

  if (!menu.categories.some((c) => c.id === activeCategoryId)) {
    activeCategoryId = menu.categories.length ? menu.categories[0].id : null;
  }
  const tabs = makeEl("div", "category-tabs");
  for (const cat of menu.categories) {
    const tab = makeEl("button", "category-tab" + (cat.id === activeCategoryId ? " active" : ""), cat.name);
    tab.type = "button";
    tab.dataset.categoryId = cat.id;
    tab.addEventListener("click", () => { activeCategoryId = cat.id; render(); });
    tabs.appendChild(tab);
  }
  orderBodyEl.appendChild(tabs);

  const grid = makeEl("div", "menu-item-list");
  const items = menu.items.filter((i) => i.categoryId === activeCategoryId);
  if (!items.length) grid.appendChild(makeEl("p", "panel-note", "No items in this category."));
  for (const item of items) {
    const btn = makeEl("button", "menu-item-row");
    btn.type = "button";
    btn.dataset.itemId = item.id;
    const main = makeEl("span", "menu-item-main");
    main.appendChild(makeEl("span", "menu-item-name clamp-2", item.name));
    const hintParts = [];
    if (item.sizes) hintParts.push("Size S/M/L");
    if (item.modifiers.sugar) hintParts.push("Sugar");
    if (item.modifiers.ice) hintParts.push("Ice");
    if (item.modifiers.toppings) hintParts.push("Toppings");
    main.appendChild(makeEl("span", "menu-item-hint",
      hintParts.length ? hintParts.join(" · ") : "Tap to add"));
    btn.appendChild(main);
    btn.appendChild(makeEl("span", "menu-item-price", formatVND(itemDisplayPrice(item))));
    btn.appendChild(makeEl("span", "menu-item-plus", "+"));
    btn.addEventListener("click", () => {
      if (itemNeedsOptions(item)) {
        pendingItem = item;
        pendingOptions = {
          size: item.sizes ? "M" : null,
          sugar: item.modifiers.sugar ? 70 : null,
          ice: item.modifiers.ice ? 100 : null,
          toppings: [],
          note: "",
          qty: 1,
        };
        orderView = "options";
        render();
      } else {
        addOrderLine(table.id, {
          lineId: "l" + Date.now().toString(36) + "-" + (++idCounter),
          itemId: item.id, name: item.name, size: null, sugar: null, ice: null,
          toppings: [], note: "", qty: 1, unitPrice: item.price,
        });
        orderView = "bill";
        render();
      }
    });
    grid.appendChild(btn);
  }
  orderBodyEl.appendChild(grid);
}

function pendingUnitPrice() {
  const item = pendingItem;
  const opts = pendingOptions;
  let price = item.sizes ? item.sizes[opts.size] : item.price;
  for (const name of opts.toppings) {
    const topping = TOPPINGS.find((t) => t.name === name);
    if (topping) price += topping.price;
  }
  return price;
}

function renderOptionsSheet(table) {
  const item = pendingItem;
  const opts = pendingOptions;

  const back = makeEl("button", "back-btn", "← Back to menu");
  back.type = "button";
  back.addEventListener("click", () => { orderView = "add"; pendingItem = null; render(); });
  orderBodyEl.appendChild(back);
  orderBodyEl.appendChild(makeEl("h3", "options-title clamp-2", item.name));

  if (item.sizes) {
    orderBodyEl.appendChild(makeEl("div", "options-label", "Size"));
    const group = makeEl("div", "segmented");
    for (const size of ["S", "M", "L"]) {
      const label = makeEl("label", "segment" + (opts.size === size ? " active" : ""));
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "opt-size";
      radio.value = size;
      radio.checked = opts.size === size;
      radio.addEventListener("change", () => { opts.size = size; render(); });
      label.appendChild(radio);
      label.appendChild(makeEl("span", null, size + " · " + formatVND(item.sizes[size])));
      group.appendChild(label);
    }
    orderBodyEl.appendChild(group);
  }

  function levelGroup(title, levels, key) {
    orderBodyEl.appendChild(makeEl("div", "options-label", title));
    const group = makeEl("div", "segmented");
    for (const level of levels) {
      const btn = makeEl("button", "segment-btn" + (opts[key] === level ? " active" : ""), level + "%");
      btn.type = "button";
      btn.dataset[key] = String(level);
      btn.addEventListener("click", () => { opts[key] = level; render(); });
      group.appendChild(btn);
    }
    orderBodyEl.appendChild(group);
  }
  if (item.modifiers.sugar) levelGroup("Sugar level", SUGAR_LEVELS, "sugar");
  if (item.modifiers.ice) levelGroup("Ice level", ICE_LEVELS, "ice");

  if (item.modifiers.toppings) {
    orderBodyEl.appendChild(makeEl("div", "options-label", "Toppings"));
    const group = makeEl("div", "topping-list");
    for (const topping of TOPPINGS) {
      const label = makeEl("label", "topping-row");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.dataset.topping = topping.name;
      box.checked = opts.toppings.includes(topping.name);
      box.addEventListener("change", () => {
        if (box.checked) opts.toppings.push(topping.name);
        else opts.toppings = opts.toppings.filter((n) => n !== topping.name);
        render();
      });
      label.appendChild(box);
      label.appendChild(makeEl("span", null, topping.name));
      label.appendChild(makeEl("span", "topping-price", "+" + formatVND(topping.price)));
      group.appendChild(label);
    }
    orderBodyEl.appendChild(group);
  }

  orderBodyEl.appendChild(makeEl("div", "options-label", "Note"));
  const note = document.createElement("input");
  note.type = "text";
  note.id = "opt-note";
  note.placeholder = "e.g. less sweet, no straw";
  note.value = opts.note;
  note.addEventListener("input", () => { opts.note = note.value; });
  orderBodyEl.appendChild(note);

  const qtyRow = makeEl("div", "options-qty-row");
  qtyRow.appendChild(makeEl("span", "options-label inline", "Quantity"));
  const qtyBox = makeEl("div", "qty-box");
  const minus = makeEl("button", "qty-btn", "−");
  minus.type = "button";
  minus.id = "opt-qty-minus";
  minus.addEventListener("click", () => { opts.qty = Math.max(1, opts.qty - 1); render(); });
  const qtyValue = makeEl("span", "qty-value", String(opts.qty));
  qtyValue.id = "opt-qty-value";
  const plus = makeEl("button", "qty-btn", "+");
  plus.type = "button";
  plus.id = "opt-qty-plus";
  plus.addEventListener("click", () => { opts.qty += 1; render(); });
  qtyBox.appendChild(minus);
  qtyBox.appendChild(qtyValue);
  qtyBox.appendChild(plus);
  qtyRow.appendChild(qtyBox);
  orderBodyEl.appendChild(qtyRow);

  const addBtn = makeEl("button", "primary-btn options-add",
    "Add to order · " + formatVND(pendingUnitPrice() * opts.qty));
  addBtn.type = "button";
  addBtn.id = "opt-add-btn";
  addBtn.addEventListener("click", () => {
    addOrderLine(table.id, {
      lineId: "l" + Date.now().toString(36) + "-" + (++idCounter),
      itemId: item.id,
      name: item.name,
      size: opts.size,
      sugar: opts.sugar,
      ice: opts.ice,
      toppings: opts.toppings.map((name) => {
        const topping = TOPPINGS.find((t) => t.name === name);
        return { name, price: topping ? topping.price : 0 };
      }),
      note: opts.note.trim(),
      qty: opts.qty,
      unitPrice: pendingUnitPrice(),
    });
    pendingItem = null;
    pendingOptions = null;
    orderView = "bill";
    render();
  });
  orderBodyEl.appendChild(addBtn);
}

/* ---------------- Menu manager ---------------- */
function openMenuManager() {
  menuModal.hidden = false;
  setMenuMinimized(false);
  renderMenuManager();
}

function closeMenuManager() {
  menuModal.hidden = true;
  setMenuMinimized(false);
  editingItemId = null;
  render();
}

function renderMenuManager() {
  menuManagerBody.innerHTML = "";

  for (const cat of menu.categories) {
    const section = makeEl("div", "menu-cat");
    const head = makeEl("div", "menu-cat-head");
    head.appendChild(makeEl("h3", null, cat.name));
    const delCat = makeEl("button", "danger-btn small-btn", "Delete category");
    delCat.type = "button";
    delCat.dataset.deleteCategory = cat.id;
    delCat.addEventListener("click", () => {
      if (menu.items.some((i) => i.categoryId === cat.id)) {
        window.alert("Category “" + cat.name + "” still has items. Move or delete them first.");
        return;
      }
      if (window.confirm("Delete category “" + cat.name + "”?")) {
        menu.categories = menu.categories.filter((c) => c.id !== cat.id);
        saveMenu();
        renderMenuManager();
        render();
      }
    });
    head.appendChild(delCat);
    section.appendChild(head);

    const items = menu.items.filter((i) => i.categoryId === cat.id);
    if (!items.length) section.appendChild(makeEl("p", "panel-note", "No items."));
    for (const item of items) {
      const row = makeEl("div", "menu-manager-item");
      row.dataset.itemId = item.id;
      const info = makeEl("div", "menu-manager-info");
      info.appendChild(makeEl("span", "menu-manager-name clamp-2", item.name));
      const priceText = item.sizes
        ? "S " + formatVND(item.sizes.S) + " · M " + formatVND(item.sizes.M) + " · L " + formatVND(item.sizes.L)
        : formatVND(item.price);
      const mods = [
        item.modifiers.sugar ? "Sugar" : null,
        item.modifiers.ice ? "Ice" : null,
        item.modifiers.toppings ? "Toppings" : null,
      ].filter(Boolean).join(", ");
      info.appendChild(makeEl("span", "menu-manager-meta", priceText + (mods ? " · " + mods : "")));
      row.appendChild(info);
      const edit = makeEl("button", "small-btn", "Edit");
      edit.type = "button";
      edit.dataset.editItem = item.id;
      edit.addEventListener("click", () => { editingItemId = item.id; renderMenuManager(); });
      row.appendChild(edit);
      const del = makeEl("button", "danger-btn small-btn", "Delete");
      del.type = "button";
      del.dataset.deleteItem = item.id;
      del.addEventListener("click", () => {
        if (window.confirm("Delete “" + item.name + "” from the menu?")) {
          menu.items = menu.items.filter((i) => i.id !== item.id);
          if (editingItemId === item.id) editingItemId = null;
          saveMenu();
          renderMenuManager();
          render();
        }
      });
      row.appendChild(del);
      section.appendChild(row);
    }
    menuManagerBody.appendChild(section);
  }

  // Add category
  const addCatRow = makeEl("div", "menu-add-row");
  const newCatInput = document.createElement("input");
  newCatInput.type = "text";
  newCatInput.id = "new-category-name";
  newCatInput.placeholder = "New category name";
  const addCatBtn = makeEl("button", null, "Add category");
  addCatBtn.type = "button";
  addCatBtn.id = "add-category-btn";
  addCatBtn.addEventListener("click", () => {
    const name = newCatInput.value.trim();
    if (!name) return;
    menu.categories.push({ id: "cat-" + Date.now().toString(36) + "-" + (++idCounter), name });
    saveMenu();
    renderMenuManager();
    render();
  });
  addCatRow.appendChild(newCatInput);
  addCatRow.appendChild(addCatBtn);
  menuManagerBody.appendChild(addCatRow);

  // Add / edit item form
  const editing = editingItemId ? menu.items.find((i) => i.id === editingItemId) : null;
  const form = makeEl("div", "menu-form");
  form.appendChild(makeEl("h3", null, editing ? "Edit item" : "Add item"));

  function field(labelText, input) {
    const wrap = makeEl("label", "menu-field");
    wrap.appendChild(makeEl("span", null, labelText));
    wrap.appendChild(input);
    form.appendChild(wrap);
    return input;
  }
  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.id = "menu-item-name";
  nameInput.value = editing ? editing.name : "";
  field("Name", nameInput);

  const catSelect = document.createElement("select");
  catSelect.id = "menu-item-category";
  for (const cat of menu.categories) {
    const opt = document.createElement("option");
    opt.value = cat.id;
    opt.textContent = cat.name;
    if (editing && editing.categoryId === cat.id) opt.selected = true;
    catSelect.appendChild(opt);
  }
  field("Category", catSelect);

  const priceInput = document.createElement("input");
  priceInput.type = "number";
  priceInput.id = "menu-item-price";
  priceInput.min = "0";
  priceInput.step = "1000";
  priceInput.value = editing ? editing.price : "";
  field("Base price (VND)", priceInput);

  const sizesToggleWrap = makeEl("label", "menu-check");
  const sizesToggle = document.createElement("input");
  sizesToggle.type = "checkbox";
  sizesToggle.id = "menu-item-has-sizes";
  sizesToggle.checked = Boolean(editing && editing.sizes);
  sizesToggleWrap.appendChild(sizesToggle);
  sizesToggleWrap.appendChild(makeEl("span", null, "Has S / M / L sizes"));
  form.appendChild(sizesToggleWrap);

  const sizeInputs = {};
  const sizesRow = makeEl("div", "menu-sizes-row");
  for (const size of ["S", "M", "L"]) {
    const wrap = makeEl("label", "menu-field");
    wrap.appendChild(makeEl("span", null, "Size " + size));
    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.step = "1000";
    input.id = "menu-item-size-" + size.toLowerCase();
    input.value = editing && editing.sizes ? editing.sizes[size] : "";
    input.disabled = !sizesToggle.checked;
    wrap.appendChild(input);
    sizesRow.appendChild(wrap);
    sizeInputs[size] = input;
  }
  form.appendChild(sizesRow);
  sizesToggle.addEventListener("change", () => {
    for (const size of ["S", "M", "L"]) sizeInputs[size].disabled = !sizesToggle.checked;
  });

  const modChecks = {};
  const modsRow = makeEl("div", "menu-mods-row");
  for (const [key, label] of [["sugar", "Sugar"], ["ice", "Ice"], ["toppings", "Toppings"]]) {
    const wrap = makeEl("label", "menu-check");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.id = "menu-item-mod-" + key;
    box.checked = Boolean(editing && editing.modifiers[key]);
    wrap.appendChild(box);
    wrap.appendChild(makeEl("span", null, label));
    modsRow.appendChild(wrap);
    modChecks[key] = box;
  }
  form.appendChild(modsRow);

  const formActions = makeEl("div", "menu-form-actions");
  const saveBtn = makeEl("button", "primary-btn", editing ? "Save item" : "Add item");
  saveBtn.type = "button";
  saveBtn.id = "menu-item-save";
  saveBtn.addEventListener("click", () => {
    const name = nameInput.value.trim();
    const price = Math.round(Number(priceInput.value));
    if (!name) { window.alert("Item name is required."); return; }
    if (!Number.isFinite(price) || price < 0) { window.alert("Enter a valid base price."); return; }
    let sizes = null;
    if (sizesToggle.checked) {
      sizes = {};
      for (const size of ["S", "M", "L"]) {
        const value = Math.round(Number(sizeInputs[size].value));
        if (!Number.isFinite(value) || value < 0) {
          window.alert("Enter a valid price for size " + size + ".");
          return;
        }
        sizes[size] = value;
      }
    }
    const data = {
      name,
      categoryId: catSelect.value,
      price,
      sizes,
      modifiers: {
        sugar: modChecks.sugar.checked,
        ice: modChecks.ice.checked,
        toppings: modChecks.toppings.checked,
      },
    };
    if (editing) Object.assign(editing, data);
    else menu.items.push({ id: "m-" + Date.now().toString(36) + "-" + (++idCounter), ...data });
    editingItemId = null;
    saveMenu();
    renderMenuManager();
    render();
  });
  formActions.appendChild(saveBtn);
  if (editing) {
    const cancelEdit = makeEl("button", null, "Cancel edit");
    cancelEdit.type = "button";
    cancelEdit.addEventListener("click", () => { editingItemId = null; renderMenuManager(); });
    formActions.appendChild(cancelEdit);
  }
  form.appendChild(formActions);
  menuManagerBody.appendChild(form);
}

/* ---------------- Init ---------------- */
setTool(tool);
render();
if (anyTableOutsideFrame()) centerView();
/* Refresh elapsed minutes/badges in place only — a full render here would
   steal focus from a note / table-name input being typed in. */
function minuteTick() {
  for (const el of tablesEl.querySelectorAll(".table.occupied")) {
    const order = orderFor(el.dataset.id);
    const badge = el.querySelector(".order-badge");
    if (!order || !badge) continue;
    badge.textContent = formatCompact(orderTotal(order)) + " · " + elapsedMinutes(order) + "m";
    badge.title = "Open order: " + formatVND(orderTotal(order)) +
      ", opened " + elapsedMinutes(order) + " min ago";
  }
  const openedEl = orderBodyEl.querySelector(".order-opened");
  const serviceOrder = serviceTableId ? orderFor(serviceTableId) : null;
  if (openedEl && serviceOrder) {
    const opened = new Date(serviceOrder.openedAt);
    const hh = String(opened.getHours()).padStart(2, "0");
    const mm = String(opened.getMinutes()).padStart(2, "0");
    openedEl.textContent = "Opened " + hh + ":" + mm + " · " + elapsedMinutes(serviceOrder) + " min";
  }
  renderPanelChrome();
}
setInterval(minuteTick, 60000); // refresh elapsed minutes / badges

/* Small API for smoke tests / debugging. */
window.CafeManager = {
  getTables: () => tables.map((t) => ({ ...t })),
  selectTable: (id) => { selectedId = id; expandPanel(); render(); },
  minuteTick,
  isPanelCollapsed: () => panelCollapsed,
  addTableInView,
  centerView,
  getView: () => ({ viewX, viewY, cellSize }),
  getMode: () => mode,
  setMode,
  openTableOrder,
  getMenu: () => JSON.parse(JSON.stringify(menu)),
  getOrders: () => JSON.parse(JSON.stringify(orders)),
};
