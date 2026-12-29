// Test engine đồ thị. Dùng: node test/engine-tests.ts

import { Patch, Registry } from "../src/engine.ts";
import { createRegistry } from "../src/builtins.ts";
import { spreadFrom } from "../src/spread.ts";

let pass = 0;
let total = 0;
const failures: string[] = [];

function check(name: string, condition: boolean, detail = ""): void {
  total++;
  if (condition) pass++;
  else failures.push(`${name}${detail ? ": " + detail : ""}`);
}

function eq(name: string, got: unknown, expected: unknown): void {
  check(name, JSON.stringify(got) === JSON.stringify(expected),
    `got ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`);
}

const out = (patch: Patch, node: string, pin = "Output"): unknown[] =>
  patch.outputValue(node, pin).toArray();

// 1. Graph cơ bản + broadcast modulo qua link
{
  const patch = new Patch(createRegistry());
  patch.addNode("iobox-value", { id: "a", values: { "Y Input Value": [1, 2, 3] } });
  patch.addNode("iobox-value", { id: "b", values: { "Y Input Value": [10, 20] } });
  patch.addNode("add-value", { id: "add" });
  patch.connect("a", "Y Output Value", "add", "Input 1");
  patch.connect("b", "Y Output Value", "add", "Input 2");
  patch.evaluateFrame();
  eq("add qua graph, modulo", out(patch, "add"), [11, 22, 13]);
}

// 2. Dirty: frame 2 không đổi thì không evaluate lại; đổi một nhánh chỉ evaluate nhánh đó
{
  const patch = new Patch(createRegistry());
  patch.addNode("iobox-value", { id: "a", values: { "Y Input Value": [1] } });
  patch.addNode("iobox-value", { id: "b", values: { "Y Input Value": [2] } });
  patch.addNode("add-value", { id: "add" });
  patch.addNode("multiply-value", { id: "mul" });
  patch.connect("a", "Y Output Value", "add", "Input 1");
  patch.connect("b", "Y Output Value", "mul", "Input 1");
  const first = patch.evaluateFrame();
  eq("frame đầu evaluate tất cả", first.evaluated.sort(), ["a", "add", "b", "mul"]);
  const second = patch.evaluateFrame();
  eq("frame không đổi: không evaluate", second.evaluated, []);
  patch.setPinValue("a", "Y Input Value", [5]);
  const third = patch.evaluateFrame();
  eq("đổi a: chỉ a + add evaluate", third.evaluated.sort(), ["a", "add"]);
  eq("giá trị mới", out(patch, "add"), [5]);
}

// 3. Output không đổi thì downstream không evaluate (dù upstream evaluate)
{
  const patch = new Patch(createRegistry());
  patch.addNode("iobox-value", { id: "a", values: { "Y Input Value": [2] } });
  patch.addNode("multiply-value", { id: "mul", values: { "Input 2": [0] } });
  patch.addNode("add-value", { id: "add" });
  patch.connect("a", "Y Output Value", "mul", "Input 1");
  patch.connect("mul", "Output", "add", "Input 1");
  patch.evaluateFrame();
  patch.setPinValue("a", "Y Input Value", [99]); // mul vẫn ra 0
  const result = patch.evaluateFrame();
  check("downstream bỏ qua khi output không đổi", !result.evaluated.includes("add"),
    JSON.stringify(result.evaluated));
}

// 4. NIL lan truyền qua graph + AvoidNil cứu
{
  const patch = new Patch(createRegistry());
  patch.addNode("iobox-value", { id: "a", values: { "Y Input Value": [] } });
  patch.addNode("add-value", { id: "add", values: { "Input 2": [1] } });
  patch.addNode("avoid-nil", { id: "avoid", values: { Default: [7] } });
  patch.connect("a", "Y Output Value", "add", "Input 1");
  patch.connect("add", "Output", "avoid", "Input");
  patch.evaluateFrame();
  eq("NIL lan truyền", out(patch, "add"), []);
  eq("AvoidNil thay default", out(patch, "avoid"), [7]);
  patch.setPinValue("a", "Y Input Value", [10]);
  patch.evaluateFrame();
  eq("hết NIL thì chạy lại", out(patch, "add"), [11]);
  eq("AvoidNil qua nguyên vẹn", out(patch, "avoid"), [11]);
}

// 5. Chu trình không qua FrameDelay: báo lỗi, phần còn lại vẫn chạy
{
  const patch = new Patch(createRegistry());
  patch.addNode("add-value", { id: "x" });
  patch.addNode("add-value", { id: "y" });
  patch.addNode("iobox-value", { id: "ok", values: { "Y Input Value": [3] } });
  patch.connect("x", "Output", "y", "Input 1");
  patch.connect("y", "Output", "x", "Input 1");
  const result = patch.evaluateFrame();
  check("chu trình báo lỗi 2 node", result.errors.length === 2, JSON.stringify(result.errors));
  eq("node ngoài chu trình vẫn chạy", out(patch, "ok", "Y Output Value"), [3]);
}

// 6. Feedback qua FrameDelay: bộ đếm tích lũy 0,1,2,3
{
  const patch = new Patch(createRegistry());
  patch.addNode("frame-delay", { id: "delay", values: { Initial: [0] } });
  patch.addNode("add-value", { id: "add", values: { "Input 2": [1] } });
  patch.connect("delay", "Output", "add", "Input 1");
  patch.connect("add", "Output", "delay", "Input");
  const seen: unknown[] = [];
  for (let i = 0; i < 4; i++) {
    const result = patch.evaluateFrame();
    check(`feedback frame ${i + 1} không lỗi`, result.errors.length === 0);
    seen.push(out(patch, "delay")[0]);
  }
  eq("FrameDelay feedback đếm lên", seen, [0, 1, 2, 3]);
}

// 7. Nối sai kiểu / sai chiều bị chặn; nối lại thay link cũ; disconnect về default
{
  const patch = new Patch(createRegistry());
  patch.addNode("iobox-string", { id: "s", values: { "Input String": ["hi"] } });
  patch.addNode("iobox-value", { id: "a", values: { "Y Input Value": [1] } });
  patch.addNode("iobox-value", { id: "b", values: { "Y Input Value": [2] } });
  patch.addNode("add-value", { id: "add" });
  // Value <-> String tự chuyển như VVVV gốc; kiểu khác hẳn mới bị chặn
  patch.connect("s", "Output String", "add", "Input 1");
  patch.evaluateFrame();
  eq("String 'hi' -> Value thành NaN", String(out(patch, "add")[0]), "NaN");
  patch.disconnect("add", "Input 1");
  patch.connect("a", "Y Output Value", "add", "Input 1");
  patch.connect("b", "Y Output Value", "add", "Input 1");
  check("nối lại thay link cũ", patch.links.length === 1 && patch.links[0]?.fromNode === "b");
  patch.evaluateFrame();
  eq("giá trị từ link mới", out(patch, "add"), [2]);
  patch.disconnect("add", "Input 1");
  patch.evaluateFrame();
  eq("disconnect về default [0]", out(patch, "add"), [0]);
}

// 8. removeNode dọn link
{
  const patch = new Patch(createRegistry());
  patch.addNode("iobox-value", { id: "a", values: { "Y Input Value": [1] } });
  patch.addNode("add-value", { id: "add" });
  patch.connect("a", "Y Output Value", "add", "Input 1");
  patch.removeNode("a");
  check("removeNode dọn link", patch.links.length === 0);
  patch.evaluateFrame();
  eq("sau xóa nguồn, input về default", out(patch, "add"), [0]);
}

// 9. Diamond: mỗi node evaluate đúng một lần/frame
{
  const patch = new Patch(createRegistry());
  patch.addNode("iobox-value", { id: "a", values: { "Y Input Value": [3] } });
  patch.addNode("add-value", { id: "b", values: { "Input 2": [1] } });
  patch.addNode("multiply-value", { id: "c", values: { "Input 2": [2] } });
  patch.addNode("add-value", { id: "d" });
  patch.connect("a", "Y Output Value", "b", "Input 1");
  patch.connect("a", "Y Output Value", "c", "Input 1");
  patch.connect("b", "Output", "d", "Input 1");
  patch.connect("c", "Output", "d", "Input 2");
  const result = patch.evaluateFrame();
  eq("diamond mỗi node một lần", result.evaluated.sort(), ["a", "b", "c", "d"]);
  eq("diamond kết quả (3+1)+(3*2)", out(patch, "d"), [10]);
}

// 10. alwaysEvaluate: Time + LFO cập nhật mỗi frame, downstream theo
{
  const patch = new Patch(createRegistry());
  patch.addNode("lfo", { id: "lfo", values: { Period: [2] } });
  patch.addNode("add-value", { id: "add", values: { "Input 2": [0] } });
  patch.connect("lfo", "Output", "add", "Input 1");
  patch.evaluateFrame(0, 0);
  eq("LFO output t=0", out(patch, "add"), [0]);
  const result = patch.evaluateFrame(1, 1);
  eq("LFO output sau 1s, period 2", out(patch, "add"), [0.5]);
  check("downstream của alwaysEvaluate chạy theo", result.evaluated.includes("add"));
}

// 11. Bang tự reset sau frame
{
  const registry = createRegistry();
  registry.register({
    id: "bang-test",
    name: "BangTest",
    category: "Test",
    family: "source",
    alwaysEvaluate: true,
    pins: [
      { name: "Fire", type: "Value", direction: "input", cardinality: "single", default: [0] },
      { name: "Bang", type: "Value", direction: "output", bang: true },
    ],
    evaluate: (ctx) => ({
      Bang: spreadFrom([(ctx.inputs["Fire"]?.items[0] as number) >= 0.5 ? 1 : 0]),
    }),
  });
  const patch = new Patch(registry);
  patch.addNode("bang-test", { id: "bang", values: { Fire: [1] } });
  patch.addNode("add-value", { id: "add" });
  patch.connect("bang", "Bang", "add", "Input 1");
  patch.evaluateFrame();
  eq("bang phát trong frame", out(patch, "add"), [1]);
  eq("bang reset sau frame", out(patch, "bang", "Bang"), [0]);
  patch.setPinValue("bang", "Fire", [0]);
  patch.evaluateFrame();
  eq("frame sau downstream nhận 0", out(patch, "add"), [0]);
}

// 12. Node lỗi: output NIL, lỗi ghi lại, patch không chết
{
  const registry = createRegistry();
  registry.register({
    id: "boom",
    name: "Boom",
    category: "Test",
    family: "map",
    pins: [
      { name: "Input", type: "Value", direction: "input", default: [0] },
      { name: "Output", type: "Value", direction: "output" },
    ],
    evaluate: () => {
      throw new Error("bùm");
    },
  });
  const patch = new Patch(registry);
  patch.addNode("boom", { id: "boom" });
  patch.addNode("avoid-nil", { id: "avoid", values: { Default: [42] } });
  patch.connect("boom", "Output", "avoid", "Input");
  const result = patch.evaluateFrame();
  check("lỗi node được ghi lại", result.errors.length === 1 && result.errors[0]?.message === "bùm");
  eq("downstream nhận NIL rồi AvoidNil cứu", out(patch, "avoid"), [42]);
}

// 13. JSON roundtrip
{
  const registry = createRegistry();
  const patch = new Patch(registry);
  patch.addNode("iobox-value", { id: "a", x: 10, y: 20, values: { "Y Input Value": [4, 5] } });
  patch.addNode("multiply-value", { id: "mul", values: { "Input 2": [3] } });
  patch.connect("a", "Y Output Value", "mul", "Input 1");
  const restored = Patch.fromJSON(registry, JSON.parse(JSON.stringify(patch.toJSON())));
  restored.evaluateFrame();
  eq("JSON roundtrip giữ graph + giá trị", out(restored, "mul"), [12, 15]);
  eq("JSON roundtrip giữ vị trí", restored.nodes.get("a")?.x, 10);
}

// 14. Alias tên VVVV gốc
{
  const patch = new Patch(createRegistry());
  const node = patch.addNode("Add (Value)");
  eq("alias Add (Value) tra được", node.def.id, "add-value");
}

// 15. Spectral + GetSlice qua graph
{
  const patch = new Patch(createRegistry());
  patch.addNode("linear-spread", {
    id: "lin",
    values: { Width: [2], Phase: [0], "Spread Count": [4] },
  });
  patch.addNode("sum-spectral", { id: "sum", values: { "Bin Size": [2] } });
  patch.connect("lin", "Output", "sum", "Input");
  patch.evaluateFrame();
  eq("LinearSpread rồi Sum bin 2", out(patch, "sum"), [-1, 1]);
}

console.log(`engine: ${pass}/${total}`);
if (failures.length > 0) {
  console.log("\nFAIL:");
  for (const f of failures) console.log("  " + f);
  process.exit(1);
}
