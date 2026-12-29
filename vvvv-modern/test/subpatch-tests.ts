// Test pin động + subpatch. Dùng: node test/subpatch-tests.ts

import { Patch, pinsOf } from "../src/engine.ts";
import { createRegistry } from "../src/builtins.ts";
import { createSubpatchDef, packageSelection, subpatchInterface } from "../src/subpatch.ts";
import { importV4p } from "../src/importer.ts";

let pass = 0;
let total = 0;
const failures: string[] = [];
function check(name: string, condition: boolean, detail = ""): void {
  total++;
  if (condition) pass++;
  else failures.push(`${name}${detail ? ": " + detail : ""}`);
}
const eq = (name: string, got: unknown, expected: unknown) =>
  check(name, JSON.stringify(got) === JSON.stringify(expected),
    `got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
const out = (patch: Patch, node: string, pin = "Output") =>
  patch.outputValue(node, pin).toArray();

// Pin động: Add 4 input
{
  const patch = new Patch(createRegistry());
  patch.addNode("add-value", {
    id: "add",
    values: { "Input Count": [4], "Input 1": [1], "Input 2": [2], "Input 3": [3], "Input 4": [4] },
  });
  const node = patch.nodes.get("add");
  eq("pinsOf sinh 4 input", pinsOf(node!).filter((p) => p.direction === "input").length, 4);
  patch.evaluateFrame();
  eq("Add 4 input = 10", out(patch, "add"), [10]);

  patch.addNode("iobox-value", { id: "src", values: { "Y Input Value": [100] } });
  patch.connect("src", "Y Output Value", "add", "Input 4");
  patch.evaluateFrame();
  eq("nối vào Input 4", out(patch, "add"), [106]);

  patch.setPinValue("add", "Input Count", [2]);
  check("thu Input Count thì link Input 4 bị gỡ",
    !patch.links.some((l) => l.toPin === "Input 4"));
  patch.evaluateFrame();
  eq("Add còn 2 input", out(patch, "add"), [3]);
}

// Pin động: Multiply + Group 3 layer
{
  const patch = new Patch(createRegistry());
  patch.addNode("multiply-value", {
    id: "mul", values: { "Input Count": [3], "Input 1": [2], "Input 2": [3], "Input 3": [4] },
  });
  patch.addNode("quad-canvas", { id: "q1" });
  patch.addNode("quad-canvas", { id: "q2" });
  patch.addNode("arc-canvas", { id: "a1" });
  patch.addNode("group-canvas", { id: "group", values: { "Input Count": [3] } });
  patch.connect("q1", "Layer", "group", "Layer 1");
  patch.connect("q2", "Layer", "group", "Layer 2");
  patch.connect("a1", "Layer", "group", "Layer 3");
  patch.evaluateFrame();
  eq("Multiply 3 input = 24", out(patch, "mul"), [24]);
  eq("Group 3 layer", patch.outputValue("group", "Layer").count, 3);
}

// Subpatch: giao diện từ IOBox + chạy
function innerPatchJSON() {
  const inner = new Patch(createRegistry());
  inner.addNode("iobox-value", { id: "in", values: { "Descriptive Name": ["Value"], "Y Input Value": [0] } });
  inner.addNode("multiply-value", { id: "mul", values: { "Input 2": [3] } });
  inner.addNode("iobox-value", { id: "out", values: { "Descriptive Name": ["Result"] } });
  inner.connect("in", "Y Output Value", "mul", "Input 1");
  inner.connect("mul", "Output", "out", "Y Input Value");
  return inner.toJSON();
}
{
  const registry = createRegistry();
  const probe = Patch.fromJSON(registry, innerPatchJSON());
  const iface = subpatchInterface(probe);
  eq("giao diện input", iface.inputs.map((i) => i.pinName), ["Value"]);
  eq("giao diện output", iface.outputs.map((o) => o.pinName), ["Result"]);

  registry.register(createSubpatchDef(registry, "triple", "Triple (Subpatch)", innerPatchJSON()));
  const patch = new Patch(registry);
  patch.addNode("iobox-value", { id: "src", values: { "Y Input Value": [7] } });
  patch.addNode("triple", { id: "sub" });
  patch.connect("src", "Y Output Value", "sub", "Value");
  patch.evaluateFrame();
  eq("subpatch nhân 3", out(patch, "sub", "Result"), [21]);
  patch.setPinValue("src", "Y Input Value", [1, 2]);
  patch.evaluateFrame();
  eq("subpatch spread qua", out(patch, "sub", "Result"), [3, 6]);
}

// Subpatch lồng nhau + state riêng từng instance (FrameDelay trong)
{
  const registry = createRegistry();
  const counterInner = {
    version: 1,
    nodes: [
      { id: "step", def: "iobox-value", x: 0, y: 0, values: { "Descriptive Name": ["Step"], "Y Input Value": [1] } },
      { id: "delay", def: "frame-delay", x: 200, y: 0, values: { Initial: [0] } },
      { id: "add", def: "add-value", x: 400, y: 0, values: {} },
      { id: "out", def: "iobox-value", x: 600, y: 0, values: { "Descriptive Name": ["Count"] } },
    ],
    links: [
      { fromNode: "delay", fromPin: "Output", toNode: "add", toPin: "Input 1" },
      { fromNode: "step", fromPin: "Y Output Value", toNode: "add", toPin: "Input 2" },
      { fromNode: "add", fromPin: "Output", toNode: "delay", toPin: "Input" },
      { fromNode: "delay", fromPin: "Output", toNode: "out", toPin: "Y Input Value" },
    ],
  };
  registry.register(createSubpatchDef(registry, "counter", "Counter (Subpatch)", counterInner));
  const patch = new Patch(registry);
  patch.addNode("counter", { id: "c1", values: { Step: [1] } });
  patch.addNode("counter", { id: "c2", values: { Step: [10] } });
  for (let i = 0; i < 3; i++) patch.evaluateFrame(i / 60, 1 / 60);
  eq("instance 1 đếm riêng", out(patch, "c1", "Count"), [2]);
  eq("instance 2 đếm riêng", out(patch, "c2", "Count"), [20]);
}

// Subpatch mẫu Pulse trong registry
{
  const patch = new Patch(createRegistry());
  patch.addNode("pulse-subpatch", { id: "pulse", values: { Phase: [0.25], Amount: [0.5] } });
  patch.evaluateFrame();
  const value = out(patch, "pulse", "Scale")[0] as number;
  check("Pulse Phase .25 Amount .5 -> 1.5", Math.abs(value - 1.5) < 1e-9, String(value));
}

// Importer resolveSubpatch
{
  const subXml = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE PATCH SYSTEM "http://vvvv.org/versions/vvvv45beta28.1.dtd">
<PATCH>
<NODE id="0" systemname="IOBox (Value Advanced)" componentmode="InABox">
<BOUNDS type="Box" left="0" top="0" width="100" height="100"/>
<PIN pinname="Descriptive Name" visible="0" values="|Value|"/>
<PIN pinname="Y Input Value" visible="1" values="|0|"/>
</NODE>
<NODE id="1" systemname="Multiply (Value)" componentmode="Hidden">
<BOUNDS type="Node" left="3000" top="0" width="1500" height="300"/>
<PIN pinname="Input 2" visible="1" values="|5|"/>
</NODE>
<NODE id="2" systemname="IOBox (Value Advanced)" componentmode="InABox">
<BOUNDS type="Box" left="6000" top="0" width="100" height="100"/>
<PIN pinname="Descriptive Name" visible="0" values="|Result|"/>
</NODE>
<LINK srcnodeid="0" srcpinname="Y Output Value" dstnodeid="1" dstpinname="Input 1"/>
<LINK srcnodeid="1" srcpinname="Output" dstnodeid="2" dstpinname="Y Input Value"/>
</PATCH>`;
  const parentXml = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE PATCH SYSTEM "http://vvvv.org/versions/vvvv45beta28.1.dtd">
<PATCH>
<NODE id="0" systemname="IOBox (Value Advanced)" componentmode="InABox">
<BOUNDS type="Box" left="0" top="0" width="100" height="100"/>
<PIN pinname="Y Input Value" visible="1" values="|4|"/>
</NODE>
<NODE id="1" filename="quintuple.v4p" componentmode="Hidden">
<BOUNDS type="Node" left="3000" top="0" width="1500" height="300"/>
</NODE>
<LINK srcnodeid="0" srcpinname="Y Output Value" dstnodeid="1" dstpinname="Value"/>
</PATCH>`;
  const { patch, report } = importV4p(parentXml, createRegistry(), {
    resolveSubpatch: (filename) => (filename === "quintuple.v4p" ? subXml : null),
  });
  eq("import subpatch không placeholder", report.placeholders, []);
  eq("import subpatch không bỏ link", report.skippedLinks, []);
  patch.evaluateFrame();
  eq("subpatch import nhân 5", out(patch, "1", "Result"), [20]);

  const unresolved = importV4p(parentXml, createRegistry());
  check("không resolver thì placeholder", unresolved.report.placeholders.length > 0);
}

// Đóng gói vùng chọn thành subpatch
{
  const registry = createRegistry();
  const patch = new Patch(registry);
  patch.addNode("iobox-value", { id: "src", values: { "Y Input Value": [3] } });
  patch.addNode("multiply-value", { id: "mul", values: { "Input 2": [4] } });
  patch.addNode("add-value", { id: "add", values: { "Input 2": [1] } });
  patch.addNode("iobox-value", { id: "dst" });
  patch.connect("src", "Y Output Value", "mul", "Input 1");
  patch.connect("mul", "Output", "add", "Input 1");
  patch.connect("add", "Output", "dst", "Y Input Value");
  patch.evaluateFrame();
  eq("trước đóng gói", out(patch, "dst", "Y Output Value"), [13]);

  const sub = packageSelection(patch, registry, ["mul", "add"], "Calc");
  eq("sau đóng gói còn 3 node", patch.nodes.size, 3);
  check("pin biên input", sub.def.pins.some((p) => p.direction === "input"));
  check("pin biên output", sub.def.pins.some((p) => p.direction === "output"));
  patch.evaluateFrame();
  eq("sau đóng gói kết quả giữ nguyên", out(patch, "dst", "Y Output Value"), [13]);
  patch.setPinValue("src", "Y Input Value", [10]);
  patch.evaluateFrame();
  eq("đổi input qua subpatch", out(patch, "dst", "Y Output Value"), [41]);
  check("def có innerJSON để lưu", Boolean((sub.def as { innerJSON?: unknown }).innerJSON));
}

// Đóng gói với link Layer (Generic)
{
  const registry = createRegistry();
  const patch = new Patch(registry);
  patch.addNode("quad-canvas", { id: "quad" });
  patch.addNode("group-canvas", { id: "group", values: { "Input Count": [1] } });
  patch.addNode("renderer-canvas", { id: "renderer" });
  patch.connect("quad", "Layer", "group", "Layer 1");
  patch.connect("group", "Layer", "renderer", "Layers");
  const sub = packageSelection(patch, registry, ["quad", "group"], "Shape");
  patch.evaluateFrame();
  const state = patch.nodes.get("renderer")?.state as { drawList: unknown[] };
  eq("layer qua subpatch đóng gói", state.drawList.length, 1);
  check("pin Layer kiểu Generic", sub.def.pins.some((p) => p.type === "Generic"));
}

console.log(`subpatch: ${pass}/${total}`);
if (failures.length > 0) {
  console.log("\nFAIL:");
  for (const f of failures) console.log("  " + f);
  process.exit(1);
}
