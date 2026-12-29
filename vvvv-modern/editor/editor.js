// Editor Canvas tối thiểu cho VVVV Modern: kéo-thả node, nối dây, palette,
// inspector, preview drawList. Vanilla JS, không framework, góc vuông.

import { Patch, pinsOf } from "./dist/engine.js";
import { createRegistry } from "./dist/builtins.js";
import { importV4p } from "./dist/importer.js";
import { CanvasRenderer } from "./dist/renderer-canvas.js";
import { packageSelection, createSubpatchDef } from "./dist/subpatch.js";
import { WebGPURenderer, canUseWebGPU } from "./dist/renderer-webgpu.js";

const registry = createRegistry();
let patch = new Patch(registry);
let selectedId = null;
const selectedIds = new Set();

// ---------- Undo/redo (snapshot JSON) ----------
const undoStack = [];
const redoStack = [];
function snapshot() {
  const subpatches = {};
  for (const def of registry.list()) {
    if (def.innerJSON) subpatches[def.id] = { name: def.name, inner: def.innerJSON };
  }
  return JSON.stringify({ patch: patch.toJSON(), subpatches });
}
function restoreSnapshot(json) {
  const data = JSON.parse(json);
  const patchJSON = data.patch ?? data;
  for (const [id, sub] of Object.entries(data.subpatches ?? {})) {
    if (!registry.get(id)) {
      registry.register(createSubpatchDef(registry, id, sub.name, sub.inner));
    }
  }
  return Patch.fromJSON(registry, patchJSON);
}
function pushHistory() {
  undoStack.push(snapshot());
  if (undoStack.length > 100) undoStack.shift();
  redoStack.length = 0;
  updateHistoryButtons();
}
function restore(json) {
  patch = restoreSnapshot(json);
  selectedId = null;
  selectedIds.clear();
  refreshInspector();
  updateHistoryButtons();
}
function undo() {
  if (!undoStack.length) return;
  redoStack.push(snapshot());
  restore(undoStack.pop());
}
function redo() {
  if (!redoStack.length) return;
  undoStack.push(snapshot());
  restore(redoStack.pop());
}
function resetHistory() {
  undoStack.length = 0;
  redoStack.length = 0;
  updateHistoryButtons();
}
function updateHistoryButtons() {
  const u = document.getElementById("btn-undo");
  const r = document.getElementById("btn-redo");
  if (u) u.disabled = undoStack.length === 0;
  if (r) r.disabled = redoStack.length === 0;
}
function selectOnly(id) {
  selectedIds.clear();
  if (id) selectedIds.add(id);
  selectedId = id;
}
const camera = { x: 40, y: 40, zoom: 1 };

const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
const preview = document.getElementById("preview");
const pctx = preview.getContext("2d");
const statusEl = document.getElementById("status");

const NODE_W = 176;
const HEADER_H = 26;
const ROW_H = 18;
const PIN_COLORS = {
  Value: "#9fd08a", String: "#e8a2c0", Color: "#e8c547", Vector: "#7ab8e8",
  Transform: "#b48ae8", Enum: "#e8a27a", Generic: "#aeb4c0",
};

const inputPins = (node) => pinsOf(node).filter((p) => p.direction === "input");
const outputPins = (node) => pinsOf(node).filter((p) => p.direction === "output");
const nodeHeight = (node) =>
  HEADER_H + Math.max(inputPins(node).length, outputPins(node).length, 1) * ROW_H + 6;

function pinPos(node, pin) {
  if (pin.direction === "output") {
    const i = outputPins(node).indexOf(pin);
    return { x: node.x + NODE_W, y: node.y + HEADER_H + i * ROW_H + ROW_H / 2 };
  }
  const i = inputPins(node).indexOf(pin);
  return { x: node.x, y: node.y + HEADER_H + i * ROW_H + ROW_H / 2 };
}

const toWorld = (sx, sy) => ({
  x: (sx - camera.x) / camera.zoom,
  y: (sy - camera.y) / camera.zoom,
});

function formatValue(spread) {
  if (!spread || spread.isNil) return "Ø";
  const items = spread.items.slice(0, 6).map((v) => {
    if (typeof v === "number") return Math.round(v * 1000) / 1000;
    if (Array.isArray(v)) return "[" + v.map((n) => Math.round(n * 100) / 100).join(",") + "]";
    if (v && typeof v === "object") return v.kind ?? "…";
    return String(v);
  });
  return items.join(", ") + (spread.count > 6 ? ` … (${spread.count})` : "");
}

// ---------- Patch mẫu ----------
function demoPatch() {
  patch = new Patch(registry);
  const add = (def, id, x, y, values) => patch.addNode(def, { id, x, y, values });
  add("iobox-value", "count", 20, 20, { "Y Input Value": [14], "Descriptive Name": ["Count"] });
  add("linear-spread", "lin", 20, 120, { Width: [1.7], Phase: [0] });
  add("translate", "trans", 280, 120);
  add("lfo", "lfo", 20, 300, { Period: [9] });
  add("rotate", "rot", 280, 300);
  add("scale", "scale", 280, 430, { X: [0.11], Y: [0.11], Z: [1] });
  add("hsv-join", "hsv", 20, 470, { Saturation: [0.75], Value: [0.95] });
  add("quad-canvas", "quad", 540, 220);
  add("renderer-canvas", "renderer", 800, 220, { "Background Color": [[0.05, 0.05, 0.07, 1]] });
  patch.connect("count", "Y Output Value", "lin", "Spread Count");
  patch.connect("lin", "Output", "trans", "X");
  patch.connect("lfo", "Phase", "rot", "Z");
  patch.connect("scale", "Transform Out", "rot", "Transform In");
  patch.connect("rot", "Transform Out", "trans", "Transform In");
  patch.connect("trans", "Transform Out", "quad", "Transform");
  patch.connect("lin", "Output", "hsv", "Hue");
  patch.connect("hsv", "Output", "quad", "Color");
  patch.connect("quad", "Layer", "renderer", "Layers");
  selectOnly(null);
  resetHistory();
  camera.x = 30; camera.y = 30; camera.zoom = 0.85;
  refreshInspector();
}

async function loadExample(file) {
  const xml = await (await fetch("./examples/" + file)).text();
  const result = importV4p(xml, createRegistry());
  patch = result.patch;
  selectOnly(null);
  resetHistory();
  fitView();
  refreshInspector();
  statusEl.textContent =
    `${file}: ${result.report.nodeCount} node, ${result.report.linkCount} link` +
    (result.report.placeholders.length
      ? `, placeholder: ${result.report.placeholders.join(", ")}`
      : "");
}

function fitView() {
  const nodes = [...patch.nodes.values()];
  if (!nodes.length) return;
  const minX = Math.min(...nodes.map((n) => n.x));
  const minY = Math.min(...nodes.map((n) => n.y));
  const maxX = Math.max(...nodes.map((n) => n.x + NODE_W));
  const maxY = Math.max(...nodes.map((n) => n.y + nodeHeight(n)));
  const rect = canvas.getBoundingClientRect();
  camera.zoom = Math.min(
    1,
    (rect.width - 40) / Math.max(1, maxX - minX),
    (rect.height - 40) / Math.max(1, maxY - minY),
  );
  camera.x = 20 - minX * camera.zoom;
  camera.y = 20 - minY * camera.zoom;
}

// ---------- Vẽ editor ----------
function draw(dragWire, marquee) {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== rect.width * dpr || canvas.height !== rect.height * dpr) {
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#14161a";
  ctx.fillRect(0, 0, rect.width, rect.height);

  // Lưới chấm
  ctx.fillStyle = "#23262e";
  const step = 24 * camera.zoom;
  const ox = ((camera.x % step) + step) % step;
  const oy = ((camera.y % step) + step) % step;
  for (let x = ox; x < rect.width; x += step)
    for (let y = oy; y < rect.height; y += step) ctx.fillRect(x, y, 2, 2);

  ctx.translate(camera.x, camera.y);
  ctx.scale(camera.zoom, camera.zoom);

  // Dây nối
  for (const link of patch.links) {
    const src = patch.nodes.get(link.fromNode);
    const dst = patch.nodes.get(link.toNode);
    if (!src || !dst) continue;
    const srcPin = pinsOf(src).find((p) => p.name === link.fromPin);
    const dstPin = pinsOf(dst).find((p) => p.name === link.toPin);
    if (!srcPin || !dstPin) continue;
    const a = pinPos(src, srcPin);
    const b = pinPos(dst, dstPin);
    ctx.strokeStyle = PIN_COLORS[srcPin.type] ?? "#aeb4c0";
    ctx.lineWidth = 1.5 / camera.zoom;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    const dx = Math.max(40, Math.abs(b.x - a.x) / 2);
    ctx.bezierCurveTo(a.x + dx, a.y, b.x - dx, b.y, b.x, b.y);
    ctx.stroke();
  }
  if (dragWire) {
    ctx.strokeStyle = "#e8c547";
    ctx.lineWidth = 1.5 / camera.zoom;
    ctx.setLineDash([5 / camera.zoom, 4 / camera.zoom]);
    ctx.beginPath();
    ctx.moveTo(dragWire.from.x, dragWire.from.y);
    ctx.lineTo(dragWire.to.x, dragWire.to.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Node
  ctx.textBaseline = "middle";
  for (const node of patch.nodes.values()) {
    const h = nodeHeight(node);
    const selected = selectedIds.has(node.id);
    ctx.fillStyle = "#1e2128";
    ctx.fillRect(node.x, node.y, NODE_W, h);
    ctx.strokeStyle = selected ? "#e8c547" : "#3a3f4a";
    ctx.lineWidth = (selected ? 2 : 1) / camera.zoom;
    ctx.strokeRect(node.x, node.y, NODE_W, h);
    ctx.fillStyle = "#262a33";
    ctx.fillRect(node.x, node.y, NODE_W, HEADER_H);
    ctx.fillStyle = "#d7dae0";
    ctx.font = "600 12px sans-serif";
    const title = node.pinValues.get("Descriptive Name")?.items[0] || node.def.name;
    ctx.fillText(String(title).slice(0, 24), node.x + 8, node.y + HEADER_H / 2);

    ctx.font = "11px sans-serif";
    for (const pin of inputPins(node)) {
      const pos = pinPos(node, pin);
      const linked = patch.links.some((l) => l.toNode === node.id && l.toPin === pin.name);
      ctx.fillStyle = PIN_COLORS[pin.type] ?? "#aeb4c0";
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 4, 0, Math.PI * 2);
      linked ? ctx.fill() : ctx.stroke();
      ctx.fillStyle = "#aeb4c0";
      ctx.fillText(pin.name, pos.x + 9, pos.y);
    }
    for (const pin of outputPins(node)) {
      const pos = pinPos(node, pin);
      ctx.fillStyle = PIN_COLORS[pin.type] ?? "#aeb4c0";
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#aeb4c0";
      const label = pin.name;
      ctx.fillText(label, pos.x - 9 - ctx.measureText(label).width, pos.y);
    }
    // Giá trị output đầu tiên dưới header khi không có pin input
    const firstOut = outputPins(node)[0];
    if (firstOut && inputPins(node).length === 0) {
      ctx.fillStyle = "#9fd08a";
      ctx.font = "11px monospace";
      ctx.fillText(formatValue(node.outputs.get(firstOut.name)), node.x + 8, node.y + HEADER_H + 9);
    }
  }
  if (marquee) {
    ctx.strokeStyle = "#e8c547";
    ctx.fillStyle = "rgba(232,197,71,0.08)";
    ctx.lineWidth = 1 / camera.zoom;
    const x = Math.min(marquee.x0, marquee.x1);
    const y = Math.min(marquee.y0, marquee.y1);
    const w = Math.abs(marquee.x1 - marquee.x0);
    const h = Math.abs(marquee.y1 - marquee.y0);
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
  }
}

// ---------- Preview drawList (renderer Canvas2D) ----------
const renderer2d = new CanvasRenderer(pctx);
const textureCache = new Map();
function resolveTexture(texture) {
  const filename = texture?.filename;
  if (!filename) return texture?.image ?? null;
  if (!textureCache.has(filename)) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = filename;
    textureCache.set(filename, img);
  }
  const img = textureCache.get(filename);
  return img.complete && img.naturalWidth > 0 ? img : null;
}

const previewGpu = document.getElementById("preview-gpu");
const gpuRenderer = new WebGPURenderer(previewGpu);
const gpuLabel = document.getElementById("gpu-label");
let gpuReady = false;
gpuRenderer.init().then((ok) => {
  gpuReady = ok;
  gpuLabel.textContent = ok ? "WebGPU" : "Canvas2D (không có WebGPU)";
});

function drawPreview() {
  const node = [...patch.nodes.values()].find((n) => n.def.id.startsWith("renderer-"));
  const bg = node?.pinValues.get("Background Color")?.items[0];
  const drawList = node?.state?.drawList ?? [];
  const useGpu = gpuReady && document.getElementById("gpu-toggle").checked &&
    canUseWebGPU(drawList);
  previewGpu.style.display = useGpu ? "block" : "none";
  preview.style.visibility = useGpu ? "hidden" : "visible";
  if (gpuReady) {
    gpuLabel.textContent = useGpu
      ? `WebGPU · ${drawList.length} quad`
      : "Canvas2D";
  }
  if (useGpu) {
    gpuRenderer.render(drawList, {
      width: preview.width,
      height: preview.height,
      background: Array.isArray(bg) ? bg : undefined,
    });
    return;
  }
  renderer2d.render(drawList, {
    width: preview.width,
    height: preview.height,
    background: Array.isArray(bg) ? bg : null,
    resolveTexture,
  });
}

// ---------- Tương tác ----------
let drag = null; // {kind: 'node'|'pan'|'wire'|'marquee', ...}
let spaceDown = false;

function hitPin(world) {
  for (const node of patch.nodes.values()) {
    for (const pin of [...inputPins(node), ...outputPins(node)]) {
      const pos = pinPos(node, pin);
      if (Math.hypot(world.x - pos.x, world.y - pos.y) <= 8 / camera.zoom + 3) {
        return { node, pin, pos };
      }
    }
  }
  return null;
}

function hitNode(world) {
  const nodes = [...patch.nodes.values()].reverse();
  for (const node of nodes) {
    if (
      world.x >= node.x && world.x <= node.x + NODE_W &&
      world.y >= node.y && world.y <= node.y + nodeHeight(node)
    ) return node;
  }
  return null;
}

canvas.addEventListener("pointerdown", (e) => {
  canvas.setPointerCapture(e.pointerId);
  const rect = canvas.getBoundingClientRect();
  const world = toWorld(e.clientX - rect.left, e.clientY - rect.top);
  hidePalette();
  const pinHit = hitPin(world);
  if (pinHit) {
    drag = { kind: "wire", from: pinHit, to: world };
    return;
  }
  const node = hitNode(world);
  if (node) {
    if (e.shiftKey) {
      if (selectedIds.has(node.id)) selectedIds.delete(node.id);
      else selectedIds.add(node.id);
      selectedId = node.id;
    } else if (!selectedIds.has(node.id)) {
      selectOnly(node.id);
    } else {
      selectedId = node.id;
    }
    const starts = new Map(
      [...selectedIds].map((id) => {
        const n = patch.nodes.get(id);
        return [id, { x: n.x, y: n.y }];
      }),
    );
    drag = { kind: "node", node, dx: world.x - node.x, dy: world.y - node.y, starts, moved: false, before: snapshot() };
    refreshInspector();
  } else if (e.button === 1 || e.button === 2 || spaceDown) {
    drag = { kind: "pan", sx: e.clientX, sy: e.clientY, cx: camera.x, cy: camera.y };
  } else {
    if (!e.shiftKey) selectOnly(null);
    drag = { kind: "marquee", x0: world.x, y0: world.y, x1: world.x, y1: world.y, additive: e.shiftKey };
    refreshInspector();
  }
});

canvas.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const rect = canvas.getBoundingClientRect();
  const world = toWorld(e.clientX - rect.left, e.clientY - rect.top);
  if (drag.kind === "node") {
    const nx = world.x - drag.dx;
    const ny = world.y - drag.dy;
    const ddx = nx - drag.node.x;
    const ddy = ny - drag.node.y;
    if (ddx !== 0 || ddy !== 0) drag.moved = true;
    for (const id of selectedIds) {
      const n = patch.nodes.get(id);
      if (n) { n.x += ddx; n.y += ddy; }
    }
  } else if (drag.kind === "marquee") {
    drag.x1 = world.x;
    drag.y1 = world.y;
    const x0 = Math.min(drag.x0, drag.x1), x1 = Math.max(drag.x0, drag.x1);
    const y0 = Math.min(drag.y0, drag.y1), y1 = Math.max(drag.y0, drag.y1);
    if (!drag.additive) selectedIds.clear();
    for (const n of patch.nodes.values()) {
      if (n.x + NODE_W >= x0 && n.x <= x1 && n.y + nodeHeight(n) >= y0 && n.y <= y1) {
        selectedIds.add(n.id);
      }
    }
    selectedId = [...selectedIds].pop() ?? null;
  } else if (drag.kind === "pan") {
    camera.x = drag.cx + (e.clientX - drag.sx);
    camera.y = drag.cy + (e.clientY - drag.sy);
  } else if (drag.kind === "wire") {
    drag.to = world;
  }
});

canvas.addEventListener("pointerup", (e) => {
  if (drag?.kind === "wire") {
    const rect = canvas.getBoundingClientRect();
    const world = toWorld(e.clientX - rect.left, e.clientY - rect.top);
    const target = hitPin(world);
    if (target && target.node.id !== drag.from.node.id) {
      const before = snapshot();
      try {
        if (drag.from.pin.direction === "output" && target.pin.direction === "input") {
          patch.connect(drag.from.node.id, drag.from.pin.name, target.node.id, target.pin.name);
        } else if (drag.from.pin.direction === "input" && target.pin.direction === "output") {
          patch.connect(target.node.id, target.pin.name, drag.from.node.id, drag.from.pin.name);
        }
        undoStack.push(before);
        redoStack.length = 0;
        updateHistoryButtons();
        statusEl.textContent = "";
      } catch (err) {
        statusEl.textContent = err.message;
      }
    }
  }
  if (drag?.kind === "node" && drag.moved) {
    undoStack.push(drag.before);
    redoStack.length = 0;
    updateHistoryButtons();
  }
  if (drag?.kind === "marquee") refreshInspector();
  drag = null;
});

canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const before = toWorld(sx, sy);
  camera.zoom = Math.min(2.5, Math.max(0.2, camera.zoom * Math.exp(-e.deltaY * 0.001)));
  camera.x = sx - before.x * camera.zoom;
  camera.y = sy - before.y * camera.zoom;
}, { passive: false });

canvas.addEventListener("dblclick", (e) => {
  const rect = canvas.getBoundingClientRect();
  const world = toWorld(e.clientX - rect.left, e.clientY - rect.top);
  if (!hitNode(world)) showPalette(e.clientX - rect.left, e.clientY - rect.top, world);
});

window.addEventListener("keydown", (e) => {
  const inField = /INPUT|TEXTAREA/.test(document.activeElement.tagName);
  if (e.code === "Space" && !inField) { spaceDown = true; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !inField) {
    e.preventDefault();
    e.shiftKey ? redo() : undo();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y" && !inField) {
    e.preventDefault();
    redo();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && !inField) {
    e.preventDefault();
    selectedIds.clear();
    for (const id of patch.nodes.keys()) selectedIds.add(id);
    selectedId = [...selectedIds].pop() ?? null;
    refreshInspector();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "g" && !inField) {
    e.preventDefault();
    packageSelected();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d" && !inField && selectedIds.size) {
    e.preventDefault();
    duplicateSelected();
    return;
  }
  if ((e.key === "Delete" || e.key === "Backspace") && selectedIds.size && !inField) {
    pushHistory();
    for (const id of [...selectedIds]) patch.removeNode(id);
    selectOnly(null);
    refreshInspector();
  }
  if (e.key === "Escape") hidePalette();
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space") spaceDown = false;
});

function duplicateSelected() {
  pushHistory();
  const idMap = new Map();
  for (const id of selectedIds) {
    const node = patch.nodes.get(id);
    if (!node) continue;
    const values = Object.fromEntries(
      [...node.pinValues.entries()].map(([k, v]) => [k, v.toArray()]),
    );
    const copy = patch.addNode(node.def.id, { x: node.x + 24, y: node.y + 24, values });
    idMap.set(id, copy.id);
  }
  for (const link of [...patch.links]) {
    if (idMap.has(link.fromNode) && idMap.has(link.toNode)) {
      try {
        patch.connect(idMap.get(link.fromNode), link.fromPin, idMap.get(link.toNode), link.toPin);
      } catch { /* pin động chưa đủ count */ }
    }
  }
  selectedIds.clear();
  for (const id of idMap.values()) selectedIds.add(id);
  selectedId = [...selectedIds].pop() ?? null;
  refreshInspector();
}

// ---------- Palette ----------
const palette = document.getElementById("palette");
const paletteInput = document.getElementById("palette-input");
const paletteList = document.getElementById("palette-list");
let paletteWorld = { x: 0, y: 0 };
let paletteActive = 0;

function showPalette(sx, sy, world) {
  paletteWorld = world;
  palette.hidden = false;
  palette.style.left = sx + "px";
  palette.style.top = sy + "px";
  paletteInput.value = "";
  renderPalette();
  paletteInput.focus();
}
function hidePalette() { palette.hidden = true; }

function paletteItems() {
  const q = paletteInput.value.trim().toLowerCase();
  return registry.list()
    .filter((d) => !q || d.name.toLowerCase().includes(q) || d.category.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 40);
}

function renderPalette() {
  const items = paletteItems();
  paletteActive = Math.min(paletteActive, Math.max(0, items.length - 1));
  paletteList.innerHTML = "";
  items.forEach((def, i) => {
    const li = document.createElement("li");
    if (i === paletteActive) li.className = "active";
    li.innerHTML = `<span>${def.name}</span><span class="cat">${def.category}</span>`;
    li.addEventListener("click", () => addFromPalette(def));
    paletteList.appendChild(li);
  });
}

function addFromPalette(def) {
  pushHistory();
  const node = patch.addNode(def.id, { x: paletteWorld.x, y: paletteWorld.y });
  selectOnly(node.id);
  hidePalette();
  refreshInspector();
}

paletteInput.addEventListener("input", () => { paletteActive = 0; renderPalette(); });
paletteInput.addEventListener("keydown", (e) => {
  const items = paletteItems();
  if (e.key === "ArrowDown") { paletteActive = Math.min(items.length - 1, paletteActive + 1); renderPalette(); e.preventDefault(); }
  else if (e.key === "ArrowUp") { paletteActive = Math.max(0, paletteActive - 1); renderPalette(); e.preventDefault(); }
  else if (e.key === "Enter" && items[paletteActive]) addFromPalette(items[paletteActive]);
});

// ---------- Inspector ----------
const inspectorEmpty = document.getElementById("inspector-empty");
const inspectorBody = document.getElementById("inspector-body");
const inspectorTitle = document.getElementById("inspector-title");
const inspectorId = document.getElementById("inspector-id");
const inspectorPins = document.getElementById("inspector-pins");

function parseField(text, pin) {
  const parts = text.split(",").map((s) => s.trim()).filter((s) => s !== "");
  if (pin.type === "Value") return parts.map((s) => parseFloat(s));
  return parts;
}

function refreshInspector() {
  const node = selectedId ? patch.nodes.get(selectedId) : null;
  inspectorEmpty.hidden = !!node;
  inspectorBody.hidden = !node;
  if (!node) return;
  inspectorTitle.textContent =
    selectedIds.size > 1 ? `${node.def.name} (+${selectedIds.size - 1} node)` : node.def.name;
  inspectorId.textContent = `id ${node.id} · ${node.def.category} · ${node.def.family}`;
  inspectorPins.innerHTML = "";
  for (const pin of pinsOf(node)) {
    const row = document.createElement("div");
    row.className = "pin-row";
    const label = document.createElement("label");
    label.innerHTML = `${pin.name} <span class="type">${pin.type} ${pin.direction}</span>`;
    row.appendChild(label);
    if (pin.direction === "output") {
      const out = document.createElement("div");
      out.className = "pin-out";
      out.dataset.pin = pin.name;
      out.textContent = formatValue(node.outputs.get(pin.name));
      row.appendChild(out);
    } else {
      const input = document.createElement("input");
      const linked = patch.links.some((l) => l.toNode === node.id && l.toPin === pin.name);
      const value = patch.inputValue(node, pin);
      input.value = value.items.map((v) => (Array.isArray(v) ? v.join("/") : v)).join(", ");
      input.disabled = linked;
      if (linked) input.title = "Đang nối dây";
      input.addEventListener("change", () => {
        try {
          pushHistory();
          patch.setPinValue(node.id, pin.name, parseField(input.value, pin));
          statusEl.textContent = "";
        } catch (err) {
          statusEl.textContent = err.message;
        }
      });
      row.appendChild(input);
    }
    inspectorPins.appendChild(row);
  }
}

document.getElementById("btn-delete-node").addEventListener("click", () => {
  if (selectedIds.size) {
    pushHistory();
    for (const id of [...selectedIds]) patch.removeNode(id);
    selectOnly(null);
    refreshInspector();
  }
});
document.getElementById("btn-undo").addEventListener("click", undo);
function packageSelected() {
  if (!selectedIds.size) {
    statusEl.textContent = "Chọn node trước (kéo marquee hoặc Shift+click) rồi đóng gói";
    return;
  }
  const name = window.prompt("Tên subpatch:", "MyPatch");
  if (!name) return;
  pushHistory();
  try {
    const node = packageSelection(patch, registry, selectedIds, name.trim() || "MyPatch");
    selectOnly(node.id);
    statusEl.textContent = `Đã đóng gói thành ${node.def.name}`;
  } catch (err) {
    statusEl.textContent = err.message;
  }
  refreshInspector();
}
document.getElementById("btn-package").addEventListener("click", packageSelected);
document.getElementById("btn-redo").addEventListener("click", redo);

// ---------- Toolbar ----------
document.getElementById("btn-demo").addEventListener("click", demoPatch);
document.getElementById("btn-example").addEventListener("click", () => loadExample("rotating_quads.v4p"));
document.getElementById("btn-arcs").addEventListener("click", () => loadExample("canvas_arcs.v4p"));
document.getElementById("btn-shadow").addEventListener("click", () => loadExample("shadow_text.v4p"));
document.getElementById("btn-cloud").addEventListener("click", () => loadExample("canvas_cloud.v4p"));
document.getElementById("btn-flowers").addEventListener("click", () => loadExample("canvas_flowers.v4p"));
document.getElementById("btn-export").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(JSON.parse(snapshot()), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "patch.json";
  a.click();
  URL.revokeObjectURL(a.href);
});
document.getElementById("file-import").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  patch = restoreSnapshot(await file.text());
  selectOnly(null);
  resetHistory();
  fitView();
  refreshInspector();
});

// ---------- Vòng lặp ----------
let lastTime = performance.now();
let inspectorTick = 0;
function frame(now) {
  const delta = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;
  const result = patch.evaluateFrame(now / 1000, delta);
  draw(
    drag?.kind === "wire" ? { from: drag.from.pos, to: drag.to } : null,
    drag?.kind === "marquee" ? drag : null,
  );
  drawPreview();
  if (result.errors.length) {
    statusEl.textContent = "Lỗi: " + result.errors.map((e) => `${e.nodeId}: ${e.message}`).join("; ");
  }
  if (++inspectorTick % 15 === 0 && selectedId) {
    const node = patch.nodes.get(selectedId);
    if (node) {
      for (const el of inspectorPins.querySelectorAll(".pin-out")) {
        el.textContent = formatValue(node.outputs.get(el.dataset.pin));
      }
    }
  }
  requestAnimationFrame(frame);
}

demoPatch();
requestAnimationFrame(frame);
