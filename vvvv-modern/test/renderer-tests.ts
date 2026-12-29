// Test renderer Canvas2D bằng ctx giả ghi lại lệnh vẽ.
// Dùng: node test/renderer-tests.ts

import { Patch } from "../src/engine.ts";
import { createRegistry } from "../src/builtins.ts";
import { CanvasRenderer, colorCss } from "../src/renderer-canvas.ts";
import { identity, translation, scaling, multiply } from "../src/transform.ts";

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
  check("quad vẽ fill", fake.has("fill"));
  check("quad màu đỏ", fake.lastSet("fillStyle") === "rgba(255,0,0,1)", String(fake.lastSet("fillStyle")));
  const transforms = fake.calls.filter((c) => c.method === "setTransform");
  const last = transforms[transforms.length - 1]?.args as number[];
  check("transform quad: tâm lệch phải", (last?.[4] ?? 0) > 200, JSON.stringify(last));
}

// Texture: có ảnh thì drawImage, chưa có thì fill màu
{
  const layer = {
    kind: "quad", transform: identity(), Color: [1, 1, 1, 0.5],
    Texture: { kind: "texture", filename: "cat.png" },
  };
  const withImage = render([layer], { resolveTexture: () => ({ fake: "img" }) });
  check("texture drawImage", withImage.has("drawImage"));
  check("texture alpha từ Color", withImage.lastSet("globalAlpha") === 0.5);
  const without = render([layer], { resolveTexture: () => null });
  check("texture chưa nạp thì fill", without.has("fill") && !without.has("drawImage"));
}

// Render state: fill/shadow/blend/stroke/gradient
{
  const fake = render([{
    kind: "quad", transform: identity(), Color: [0, 0, 0, 1],
    renderState: {
      "Fill (Canvas VVVVjs RenderState)": { Color: [[0, 1, 0, 1]] },
      "Shadow (Canvas VVVVjs RenderState)": { Color: [[0, 0, 0, 0.5]], Blur: [0.1], "Offset X": [0.05], "Offset Y": [0.05] },
      "Blend (Canvas VVVVjs RenderState)": { Mode: ["Lighter"] },
      "Stroke (Canvas VVVVjs RenderState)": { Color: [[1, 1, 0, 1]], Width: [0.02], "Cap Style": ["Round"], "Join Style": ["Bevel"] },
    },
  }]);
  check("fill render state thắng Color", fake.lastSet("fillStyle") === "rgba(0,255,0,1)");
  check("shadow blur theo scale", (fake.lastSet("shadowBlur") as number) > 0);
  check("blend lighter", fake.lastSet("globalCompositeOperation") === "lighter");
  check("stroke vẽ thêm", fake.has("stroke"));
  check("lineCap round", fake.lastSet("lineCap") === "round");
  check("lineJoin bevel", fake.lastSet("lineJoin") === "bevel");
}
{
  const fake = render([{
    kind: "quad", transform: identity(),
    renderState: {
      "LinearGradient (Canvas VVVVjs RenderState)": {
        "Start X": [-0.5], "Start Y": [0], "End X": [0.5], "End Y": [0],
        Colors: [[1, 0, 0, 1], [0, 0, 1, 1]], "Color Positions": [0, 1],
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
    { kind: "arc", transform: identity(), X: 0, Radius: 0.5, "Start Angle": 0, "End Angle": 0.5, "Draw Segment": 1, "Line Width": 0.02, "Fill Color": [0, 0, 1, 1], "Stroke Color": [1, 1, 1, 1] },
    { kind: "bezier", transform: identity(), spreads: { X: [-0.5, 0.5], Y: [0, 0], "Control 1 X": [-0.2], "Control 1 Y": [0.5], "Control 2 X": [0.2], "Control 2 Y": [-0.5] } },
    { kind: "quad", transform: identity(), Color: [1, 0, 0, 1], "Clipping Layer": { kind: "arc", transform: identity(), Radius: 0.4 } },
  ]);
  check("arc vẽ", fake.has("arc"));
  check("bezier vẽ", fake.has("bezierCurveTo"));
  check("clipping clip", fake.has("clip"));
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
  check("engine drawList render được", fake.has("fill") && fake.lastSet("fillStyle") === "rgba(0,255,0,1)");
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
  check("quad shadow fallback", !canUseWebGPU([{
    kind: "quad",
    renderState: { "Shadow (Canvas VVVVjs RenderState)": { Blur: [0.1] } },
  }]));
  const fill = buildQuadInstances([{
    kind: "quad",
    Color: [1, 1, 1, 1],
    renderState: { "Fill (Canvas VVVVjs RenderState)": { Color: [[0, 0, 1, 1]] } },
  }]);
  check("Fill thắng Color", fill.data[18] === 1 && fill.data[16] === 0);
}

console.log(`renderer: ${pass}/${total}`);
if (failures.length > 0) {
  console.log("\nFAIL:");
  for (const f of failures) console.log("  " + f);
  process.exit(1);
}
