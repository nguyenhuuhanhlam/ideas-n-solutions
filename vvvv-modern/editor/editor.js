// Editor Canvas tối thiểu cho VVVV Modern: kéo-thả node, nối dây, palette,
// inspector, preview drawList. Vanilla JS, không framework, góc vuông.

import { Patch } from "./dist/engine.js";
import { createRegistry } from "./dist/builtins.js";
import { importV4p } from "./dist/importer.js";

const registry = createRegistry();
let patch = new Patch(registry);
let selectedId = null;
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

const inputPins = (node) => node.def.pins.filter((p) => p.direction === "input");
const outputPins = (node) => node.def.pins.filter((p) => p.direction === "output");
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
  selectedId = null;
  camera.x = 30; camera.y = 30; camera.zoom = 0.85;
  refreshInspector();
}

async function loadExample(file) {
  const xml = await (await fetch("./examples/" + file)).text();
  const result = importV4p(xml, createRegistry());
  patch = result.patch;
  selectedId = null;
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
function draw(dragWire) {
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
    const srcPin = src.def.pins.find((p) => p.name === link.fromPin);
    const dstPin = dst.def.pins.find((p) => p.name === link.toPin);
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
    const selected = node.id === selectedId;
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
}

// ---------- Preview drawList ----------
function drawPreview() {
  const w = preview.width;
  const h = preview.height;
  pctx.fillStyle = "#0c0d10";
  pctx.fillRect(0, 0, w, h);
  const renderer = [...patch.nodes.values()].find((n) => n.def.id.startsWith("renderer-"));
  if (!renderer) return;
  const bg = renderer.pinValues.get("Background Color")?.items[0];
  if (Array.isArray(bg)) {
    pctx.fillStyle = `rgba(${bg[0] * 255},${bg[1] * 255},${bg[2] * 255},${bg[3] ?? 1})`;
    pctx.fillRect(0, 0, w, h);
  }
  const layers = renderer.state?.drawList ?? [];
  const scale = Math.min(w, h) / 2;
  const project = (m, x, y) => {
    // Ma trận column-major, trục Y hướng lên
    const px = m[0] * x + m[4] * y + m[12];
    const py = m[1] * x + m[5] * y + m[13];
    return [w / 2 + px * scale, h / 2 - py * scale];
  };
  const colorCss = (c, fallback) =>
    Array.isArray(c)
      ? `rgba(${c[0] * 255},${c[1] * 255},${c[2] * 255},${c[3] ?? 1})`
      : fallback;
  for (const layer of layers) {
    if (!layer || typeof layer !== "object") continue;
    const m = layer.transform ?? [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
    if (layer.kind === "quad") {
      const corners = [[-0.5,-0.5],[0.5,-0.5],[0.5,0.5],[-0.5,0.5]]
        .map(([x, y]) => project(m, x, y));
      pctx.fillStyle = colorCss(layer.Color, "#d7dae0");
      pctx.beginPath();
      corners.forEach(([x, y], i) => (i ? pctx.lineTo(x, y) : pctx.moveTo(x, y)));
      pctx.closePath();
      pctx.fill();
    } else if (layer.kind === "arc") {
      const [cx, cy] = project(m, layer.X ?? 0, 0);
      const r = (layer.Radius ?? 0.5) * scale * Math.abs(m[0] || 1);
      pctx.strokeStyle = colorCss(layer["Stroke Color"], "#d7dae0");
      pctx.fillStyle = colorCss(layer["Fill Color"], "transparent");
      pctx.lineWidth = Math.max(1, (layer["Line Width"] ?? 0.01) * scale);
      pctx.beginPath();
      pctx.arc(cx, cy, r,
        -(layer["End Angle"] ?? 1) * Math.PI * 2,
        -(layer["Start Angle"] ?? 0) * Math.PI * 2);
      if (layer["Fill Color"]) pctx.fill();
      pctx.stroke();
    } else if (layer.kind === "text") {
      const [x, y] = project(m, 0, 0);
      pctx.fillStyle = "#d7dae0";
      pctx.font = `${Math.max(10, Math.abs(m[5] || 1) * scale * 0.1)}px sans-serif`;
      pctx.textAlign = "center";
      pctx.fillText(String(layer.Text ?? ""), x, y);
    }
  }
}

// ---------- Tương tác ----------
let drag = null; // {kind: 'node'|'pan'|'wire', ...}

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
    selectedId = node.id;
    drag = { kind: "node", node, dx: world.x - node.x, dy: world.y - node.y };
    refreshInspector();
  } else {
    selectedId = null;
    drag = { kind: "pan", sx: e.clientX, sy: e.clientY, cx: camera.x, cy: camera.y };
    refreshInspector();
  }
});

canvas.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const rect = canvas.getBoundingClientRect();
  const world = toWorld(e.clientX - rect.left, e.clientY - rect.top);
  if (drag.kind === "node") {
    drag.node.x = world.x - drag.dx;
    drag.node.y = world.y - drag.dy;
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
      try {
        if (drag.from.pin.direction === "output" && target.pin.direction === "input") {
          patch.connect(drag.from.node.id, drag.from.pin.name, target.node.id, target.pin.name);
        } else if (drag.from.pin.direction === "input" && target.pin.direction === "output") {
          patch.connect(target.node.id, target.pin.name, drag.from.node.id, drag.from.pin.name);
        }
        statusEl.textContent = "";
      } catch (err) {
        statusEl.textContent = err.message;
      }
    }
  }
  drag = null;
});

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
  if ((e.key === "Delete" || e.key === "Backspace") && selectedId &&
      !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) {
    patch.removeNode(selectedId);
    selectedId = null;
    refreshInspector();
  }
  if (e.key === "Escape") hidePalette();
});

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
  const node = patch.addNode(def.id, { x: paletteWorld.x, y: paletteWorld.y });
  selectedId = node.id;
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
  inspectorTitle.textContent = node.def.name;
  inspectorId.textContent = `id ${node.id} · ${node.def.category} · ${node.def.family}`;
  inspectorPins.innerHTML = "";
  for (const pin of node.def.pins) {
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
  if (selectedId) {
    patch.removeNode(selectedId);
    selectedId = null;
    refreshInspector();
  }
});

// ---------- Toolbar ----------
document.getElementById("btn-demo").addEventListener("click", demoPatch);
document.getElementById("btn-example").addEventListener("click", () => loadExample("rotating_quads.v4p"));
document.getElementById("btn-arcs").addEventListener("click", () => loadExample("canvas_arcs.v4p"));
document.getElementById("btn-export").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(patch.toJSON(), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "patch.json";
  a.click();
  URL.revokeObjectURL(a.href);
});
document.getElementById("file-import").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  patch = Patch.fromJSON(registry, JSON.parse(await file.text()));
  selectedId = null;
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
  draw(drag?.kind === "wire" ? { from: drag.from.pos, to: drag.to } : null);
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
