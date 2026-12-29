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

// Kiểu node VVVV gốc: thanh ngang mỏng, pin ô vuông mép trên/dưới, nền xám sáng.
const NODE_H = 18;
const IOBOX_H = 22;
const inputPins = (node) => pinsOf(node).filter((p) => p.direction === "input");
const outputPins = (node) => pinsOf(node).filter((p) => p.direction === "output");
const isIOBox = (node) => node.def.id.startsWith("iobox-");
const shortName = (node) => {
  const name = node.def.name.replace(/\s*\(.*\)\s*$/, "");
  return { Add: "+", Subtract: "-", Multiply: "*", Divide: "/", EQ: "=" }[name] ?? name;
};
function nodeWidth(node) {
  const pinCount = Math.max(inputPins(node).length, outputPins(node).length);
  // Công thức chiều rộng của vvvviewer gốc
  let w = node.width ?? Math.max(18, (shortName(node).length + 2) * 6);
  w = Math.max(w, (inputPins(node).length - 1) * 12 + 4);
  return w;
}
const nodeHeight = (node) => (isIOBox(node) ? IOBOX_H : NODE_H);

function pinPos(node, pin) {
  const pins = pin.direction === "output" ? outputPins(node) : inputPins(node);
  const i = Math.max(0, pins.indexOf(pin));
  const w = nodeWidth(node);
  const x = pins.length <= 1
    ? node.x + 8
    : node.x + 8 + (i * (w - 16)) / (pins.length - 1);
  const y = pin.direction === "output" ? node.y + nodeHeight(node) : node.y;
  return { x, y };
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
  add("linear-spread", "lin", 20, 90, { Width: [1.7], Phase: [0] });
  add("translate", "trans", 220, 90);
  add("lfo", "lfo", 20, 190, { Period: [9] });
  add("rotate", "rot", 220, 190);
  add("scale", "scale", 220, 280, { X: [0.11], Y: [0.11], Z: [1] });
  add("hsv-join", "hsv", 20, 300, { Saturation: [0.75], Value: [0.95] });
  add("quad-canvas", "quad", 420, 150);
  add("renderer-canvas", "renderer", 420, 260, { "Background Color": [[0.05, 0.05, 0.07, 1]] });
  patch.connect("count", "Y Output Value", "lin", "Spread Count");
  patch.connect("lin", "Output", "trans", "X");
  patch.connect("lfo", "Output", "rot", "Z");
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

let exampleDir = "./examples/";
async function loadExample(file) {
  exampleDir = "./examples/" + file.slice(0, file.lastIndexOf("/") + 1);
  const xml = await (await fetch("./examples/" + file)).text();
  const result = importV4p(xml, createRegistry());
  patch = result.patch;
  // Giãn tọa độ gốc cho dễ đọc (node gốc xếp rất sát)
  const nodes = [...patch.nodes.values()];
  if (nodes.length) {
    const minX = Math.min(...nodes.map((n) => n.x));
    const minY = Math.min(...nodes.map((n) => n.y));
    for (const n of nodes) {
      n.x = minX + (n.x - minX) * 1.7;
      n.y = minY + (n.y - minY) * 1.45;
    }
  }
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
  const maxX = Math.max(...nodes.map((n) => n.x + nodeWidth(n)));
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
  ctx.fillStyle = "#d6d2c9";
  ctx.fillRect(0, 0, rect.width, rect.height);

  ctx.translate(camera.x, camera.y);
  ctx.scale(camera.zoom, camera.zoom);

  // Dây nối thẳng đen kiểu VVVV gốc
  ctx.strokeStyle = "#222222";
  ctx.lineWidth = 1 / camera.zoom;
  for (const link of patch.links) {
    const src = patch.nodes.get(link.fromNode);
    const dst = patch.nodes.get(link.toNode);
    if (!src || !dst) continue;
    const srcPin = pinsOf(src).find((p) => p.name === link.fromPin);
    const dstPin = pinsOf(dst).find((p) => p.name === link.toPin);
    if (!srcPin || !dstPin) continue;
    const a = pinPos(src, srcPin);
    const b = pinPos(dst, dstPin);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  if (dragWire) {
    ctx.strokeStyle = "#8a2b2b";
    ctx.setLineDash([5 / camera.zoom, 4 / camera.zoom]);
    ctx.beginPath();
    ctx.moveTo(dragWire.from.x, dragWire.from.y);
    ctx.lineTo(dragWire.to.x, dragWire.to.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Node thanh ngang
  ctx.textBaseline = "middle";
  for (const node of patch.nodes.values()) {
    const w = nodeWidth(node);
    const h = nodeHeight(node);
    const selected = selectedIds.has(node.id);
    ctx.fillStyle = selected ? "#a9a294" : "#cdcdcd";
    ctx.fillRect(node.x, node.y, w, h);
    ctx.strokeStyle = selected ? "#8a2b2b" : "#6e6a5e";
    ctx.lineWidth = (selected ? 1.6 : 1) / camera.zoom;
    ctx.strokeRect(node.x, node.y, w, h);
    // Pinbar trên/dưới như vvvviewer gốc
    ctx.fillStyle = isIOBox(node) ? "#dddddd" : "#9a9a9a";
    const barH = isIOBox(node) ? 2 : 4;
    ctx.fillRect(node.x, node.y, w, barH);
    ctx.fillRect(node.x, node.y + h - barH, w, barH);

    ctx.fillStyle = "#111111";
    if (isIOBox(node)) {
      const firstOut = outputPins(node)[0];
      const value = firstOut ? formatValue(node.outputs.get(firstOut.name)) : "";
      ctx.font = "11px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(value.slice(0, 18), node.x + w / 2, node.y + h / 2);
      ctx.textAlign = "left";
    } else {
      ctx.font = "11px sans-serif";
      ctx.fillText(shortName(node), node.x + 6, node.y + h / 2);
    }

    // Pin ô vuông mép trên/dưới
    for (const pin of [...inputPins(node), ...outputPins(node)]) {
      const pos = pinPos(node, pin);
      const linked = pin.direction === "input"
        ? patch.links.some((l) => l.toNode === node.id && l.toPin === pin.name)
        : patch.links.some((l) => l.fromNode === node.id && l.fromPin === pin.name);
      const s = 5;
      ctx.fillStyle = linked ? "#222222" : "#d6d2c9";
      ctx.strokeStyle = "#222222";
      ctx.lineWidth = 1 / camera.zoom;
      ctx.fillRect(pos.x - s / 2, pos.y - s / 2, s, s);
      ctx.strokeRect(pos.x - s / 2, pos.y - s / 2, s, s);
    }

    const descriptive = node.pinValues.get("Descriptive Name")?.items[0];
    if (descriptive) {
      ctx.fillStyle = "#333333";
      ctx.font = "italic 11px sans-serif";
      ctx.fillText("#" + descriptive, node.x + 2, node.y + h + 10);
    }
  }

  // Nhãn pin khi rê chuột
  if (hoverPin) {
    const pos = hoverPin.pos;
    ctx.font = "11px sans-serif";
    const label = hoverPin.pin.name;
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = "#f4f1e8";
    ctx.strokeStyle = "#6e6a5e";
    ctx.lineWidth = 1 / camera.zoom;
    ctx.fillRect(pos.x + 8, pos.y - 9, tw + 10, 18);
    ctx.strokeRect(pos.x + 8, pos.y - 9, tw + 10, 18);
    ctx.fillStyle = "#111111";
    ctx.fillText(label, pos.x + 13, pos.y);
  }

  if (marquee) {
    ctx.strokeStyle = "#8a2b2b";
    ctx.fillStyle = "rgba(138,43,43,0.08)";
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
globalThis.__vvvvTextureInfo = new Map();
globalThis.__vvvvMouse = { x: 0, y: 0, wheel: 0, lb: 0, mb: 0, rb: 0 };
for (const el of [preview, document.getElementById("preview-gpu")]) {
  el.addEventListener("mousemove", (e) => {
    const rect = el.getBoundingClientRect();
    globalThis.__vvvvMouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    globalThis.__vvvvMouse.y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
  });
  el.addEventListener("mousedown", (e) => {
    if (e.button === 0) globalThis.__vvvvMouse.lb = 1;
    if (e.button === 1) globalThis.__vvvvMouse.mb = 1;
    if (e.button === 2) globalThis.__vvvvMouse.rb = 1;
  });
  el.addEventListener("mouseup", (e) => {
    if (e.button === 0) globalThis.__vvvvMouse.lb = 0;
    if (e.button === 1) globalThis.__vvvvMouse.mb = 0;
    if (e.button === 2) globalThis.__vvvvMouse.rb = 0;
  });
  el.addEventListener("wheel", (e) => {
    globalThis.__vvvvMouse.wheel += e.deltaY < 0 ? 1 : -1;
  }, { passive: true });
  el.addEventListener("contextmenu", (e) => e.preventDefault());
}
function resolveTexture(texture) {
  const filename = texture?.filename;
  if (!filename) return texture?.image ?? null;
  if (!textureCache.has(filename)) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => globalThis.__vvvvTextureInfo.set(filename, {
      width: img.naturalWidth, height: img.naturalHeight, loaded: true,
    });
    img.src = /^(https?:|data:|blob:|\/)/.test(filename) ? filename : exampleDir + filename;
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
  const bgPin = node ? pinsOf(node).find((p) => p.name === "Background Color") : null;
  const bg = node && bgPin ? patch.inputValue(node, bgPin).items[0] : undefined;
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
let hoverPin = null;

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
      world.x >= node.x && world.x <= node.x + nodeWidth(node) &&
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
  if (!drag) {
    const rect = canvas.getBoundingClientRect();
    hoverPin = hitPin(toWorld(e.clientX - rect.left, e.clientY - rect.top));
    canvas.style.cursor = hoverPin ? "crosshair" : "default";
    return;
  }
  hoverPin = null;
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
      if (n.x + nodeWidth(n) >= x0 && n.x <= x1 && n.y + nodeHeight(n) >= y0 && n.y <= y1) {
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
document.getElementById("example-select").addEventListener("change", (e) => {
  if (e.target.value) loadExample(e.target.value);
});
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
