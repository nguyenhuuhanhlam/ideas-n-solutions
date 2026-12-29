// Test renderer Canvas2D bằng ctx giả ghi lại lệnh vẽ.
// Dùng: node test/renderer-tests.ts

import { Patch } from "../src/engine.ts";
import { createRegistry } from "../src/builtins.ts";
import { CanvasRenderer, colorCss } from "../src/renderer-canvas.ts";
import { identity, translation, scaling, multiply } from "../src/transform.ts";
import { defaultRenderState } from "../src/builtins-extra.ts";

let pass = 0;
let total = 0;
const failures: string[] = [];
function check(name: string, condition: boolean, detail = ""): void {
  total++;
  if (condition) pass++;
  else failures.push(`${name}${detail ? ": " + detail : ""}`);
}

class FakeCtx {
  calls: { method: string; args: unknown[] }[] = [];
  props: Record<string, unknown> = {};
  constructor() {
    return new Proxy(this, {
      get(target, prop) {
        if (prop in target) return (target as Record<string, unknown>)[prop as string];
        return (...args: unknown[]) => {
          target.calls.push({ method: String(prop), args });
          if (prop === "createLinearGradient") {
            return {
              addColorStop: (offset: number, color: string) =>
                target.calls.push({ method: "addColorStop", args: [offset, color] }),
            };
          }
          return undefined;
        };
      },
      set(target, prop, value) {
        target.props[prop as string] = value;
        target.calls.push({ method: "set:" + String(prop), args: [value] });
        return true;
      },
    });
  }
  has(method: string): boolean {
    return this.calls.some((c) => c.method === method);
  }
  count(method: string): number {
    return this.calls.filter((c) => c.method === method).length;
  }
  lastSet(prop: string): unknown {
    const sets = this.calls.filter((c) => c.method === "set:" + prop);
    return sets[sets.length - 1]?.args[0];
  }
}

const render = (layers: unknown[], opts = {}) => {
  const fake = new FakeCtx();
  new CanvasRenderer(fake).render(layers, { width: 400, height: 300, ...opts });
  return fake;
};

// Quad màu + transform
{
  const fake = render([
    { kind: "quad", transform: multiply(translation(0.5, 0, 0), scaling(0.5, 0.5, 1)), Color: [1, 0, 0, 1] },
  ]);
  check("quad vẽ fillRect", fake.has("fillRect"));
  check("quad màu đỏ", fake.calls.some((c) => c.method === "set:fillStyle" && c.args[0] === "rgba(255,0,0,1)"));
  const scales = fake.calls.filter((c) => c.method === "scale");
  check("kéo giãn theo trục như gốc", JSON.stringify(scales[0]?.args) === "[200,-150]", JSON.stringify(scales[0]?.args));
}

// Texture: có ảnh thì drawImage, chưa có thì fill màu
{
  const layer = {
    kind: "quad", transform: identity(), Color: [1, 1, 1, 0.5],
    Texture: { kind: "texture", filename: "cat.png" },
  };
  const withImage = render([layer], { resolveTexture: () => ({ fake: "img" }) });
  check("texture drawImage", withImage.has("drawImage"));
  check("texture alpha từ Color", withImage.calls.some((c) => c.method === "set:globalAlpha" && c.args[0] === 0.5));
  const without = render([layer], { resolveTexture: () => null });
  check("texture chưa nạp thì không vẽ quad", !without.has("drawImage") &&
    without.calls.filter((c) => c.method === "fillRect").length === 1);
}

// Render state phẳng như gốc: fill/shadow pixel/blend/stroke/gradient
{
  const state = {
    ...defaultRenderState(),
    fillColor: [0, 1, 0, 1], strokeColor: [1, 1, 0, 1], lineWidth: 2,
    lineCap: "round", lineJoin: "bevel",
    shadowColor: [0, 0, 0, 0.5], shadowBlur: 4.22, shadowOffsetX: 3, shadowOffsetY: 5,
    blendMode: "lighter",
  };
  const fake = render([{ kind: "arc", transform: identity(), "Start Angle": 0, "End Angle": 0.5, renderState: state }]);
  check("fill render state", fake.calls.some((c) => c.method === "set:fillStyle" && c.args[0] === "rgba(0,255,0,1)"));
  check("shadow blur pixel nguyên giá trị", fake.calls.some((c) => c.method === "set:shadowBlur" && c.args[0] === 4.22));
  check("shadow offset Y dương xuống", fake.calls.some((c) => c.method === "set:shadowOffsetY" && c.args[0] === 5));
  check("blend lighter", fake.calls.some((c) => c.method === "set:globalCompositeOperation" && c.args[0] === "lighter"));
  check("stroke alpha>0 mới vẽ", fake.has("stroke"));
  check("lineCap round", fake.calls.some((c) => c.method === "set:lineCap" && c.args[0] === "round"));
  check("lineJoin bevel", fake.calls.some((c) => c.method === "set:lineJoin" && c.args[0] === "bevel"));
}
{
  const fake = render([{
    kind: "arc", transform: identity(), "Start Angle": 0, "End Angle": 0.5,
    renderState: {
      ...defaultRenderState(),
      gradient: {
        startX: -0.5, startY: 0, endX: 0.5, endY: 0,
        colors: [[1, 0, 0, 1], [0, 0, 1, 1]], positions: [0, 1],
      },
    },
  }]);
  check("gradient tạo + 2 stop", fake.has("createLinearGradient") && fake.count("addColorStop") === 2);
}

// Text: font/align/baseline + fillText
{
  const fake = render([{
    kind: "text", transform: scaling(0.2, 0.2, 1), Text: "Xin chào",
    Font: "Georgia", Align: "center", Baseline: "middle", Color: [1, 1, 1, 1],
  }]);
  check("text fillText đúng nội dung",
    fake.calls.some((c) => c.method === "fillText" && c.args[0] === "Xin chào"));
  check("text font Georgia", String(fake.lastSet("font")).includes("Georgia"));
  check("text align center", fake.lastSet("textAlign") === "center");
  check("text baseline middle", fake.lastSet("textBaseline") === "middle");
}

// Arc + bezier + clipping
{
  const fake = render([
    { kind: "arc", transform: identity(), "Start Angle": 0, "End Angle": 0.5 },
    { kind: "bezier", transform: identity(), spreads: { X: [-0.5, 0.5], Y: [0, 0], "Control 1 X": [-0.2], "Control 1 Y": [0.5], "Control 2 X": [0.2], "Control 2 Y": [-0.5] } },
  ]);
  check("arc vẽ", fake.has("arc"));
  check("bezier vẽ", fake.has("bezierCurveTo"));
  check("mặc định fill trắng, không stroke", fake.has("fill") && !fake.has("stroke"));
}

// Qua engine thật: patch mẫu -> drawList -> renderer
{
  const patch = new Patch(createRegistry());
  patch.addNode("quad-canvas", { id: "quad", values: { Color: [[0, 1, 0, 1]] } });
  patch.addNode("renderer-canvas", { id: "renderer" });
  patch.connect("quad", "Layer", "renderer", "Layers");
  patch.evaluateFrame(0, 1 / 60);
  const drawList = (patch.nodes.get("renderer")?.state as { drawList: unknown[] }).drawList;
  const fake = render(drawList);
  check("engine drawList render được", fake.has("fillRect") && fake.calls.some((c) => c.method === "set:fillStyle" && c.args[0] === "rgba(0,255,0,1)"));
}

check("colorCss fallback", colorCss(undefined, "red") === "red");

// WebGPU quad instancing (phần thuần, không cần GPU)
{
  const { buildQuadInstances, canUseWebGPU, INSTANCE_STRIDE, QUAD_WGSL } =
    await import("../src/renderer-webgpu.ts");
  const patch = new Patch(createRegistry());
  patch.addNode("iobox-value", { id: "count", values: { "Y Input Value": [22] } });
  patch.addNode("linear-spread", { id: "spread" });
  patch.addNode("translate", { id: "translate" });
  patch.addNode("quad-canvas", { id: "quad", values: { Color: [[1, 0, 0, 0.5]] } });
  patch.addNode("renderer-canvas", { id: "renderer" });
  patch.connect("count", "Y Output Value", "spread", "Spread Count");
  patch.connect("spread", "Output", "translate", "X");
  patch.connect("translate", "Transform Out", "quad", "Transform");
  patch.connect("quad", "Layer", "renderer", "Layers");
  patch.evaluateFrame(0, 1 / 60);
  const drawList = (patch.nodes.get("renderer")?.state as { drawList: unknown[] }).drawList;
  check("22 quad dùng WebGPU được", canUseWebGPU(drawList));
  const { data, count } = buildQuadInstances(drawList);
  check("instance count 22", count === 22, String(count));
  check("buffer đúng stride", data.length === 22 * INSTANCE_STRIDE);
  check("màu instance đầu", data[16] === 1 && data[17] === 0 && data[19] === 0.5);
  check("transform khác nhau giữa instance", data[12] !== data[INSTANCE_STRIDE + 12]);
  check("WGSL có vertex/fragment", QUAD_WGSL.includes("@vertex") && QUAD_WGSL.includes("@fragment"));

  check("text fallback Canvas2D", !canUseWebGPU([{ kind: "text" }]));
  check("quad texture fallback", !canUseWebGPU([{ kind: "quad", Texture: { filename: "a.png" } }]));
  const fill = buildQuadInstances([{ kind: "quad", Color: [0, 0, 1, 1] }]);
  check("màu quad từ Color", fill.data[18] === 1 && fill.data[16] === 0);
}

console.log(`renderer: ${pass}/${total}`);
if (failures.length > 0) {
  console.log("\nFAIL:");
  for (const f of failures) console.log("  " + f);
  process.exit(1);
}
