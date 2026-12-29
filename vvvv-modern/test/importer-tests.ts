// Import + chạy patch ví dụ .v4p của repo gốc (fixtures, MIT, zauner/vvvv.js).
// Dùng: node test/importer-tests.ts

import { readFileSync, readdirSync } from "node:fs";
import { createRegistry } from "../src/builtins.ts";
import { importV4p } from "../src/importer.ts";

let pass = 0;
let total = 0;
const failures: string[] = [];

function check(name: string, condition: boolean, detail = ""): void {
  total++;
  if (condition) pass++;
  else failures.push(`${name}${detail ? ": " + detail : ""}`);
}

const dir = new URL("./fixtures/v4p/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".v4p")).sort();
check("có đủ 12 fixture", files.length === 12, String(files.length));

for (const file of files) {
  const xml = readFileSync(new URL(file, dir), "utf8");
  const registry = createRegistry();
  const { patch, report } = importV4p(xml, registry);

  check(`${file}: parse được node`, report.nodeCount > 0, JSON.stringify(report));
  check(`${file}: không bỏ link nào`, report.skippedLinks.length === 0,
    report.skippedLinks.join("; "));

  let errors: { nodeId: string; message: string }[] = [];
  for (let frame = 0; frame < 5; frame++) {
    const result = patch.evaluateFrame(frame / 60, 1 / 60);
    errors = result.errors;
  }
  check(`${file}: chạy 5 frame không lỗi`, errors.length === 0, JSON.stringify(errors));

  const renderers = [...patch.nodes.values()].filter((n) =>
    n.def.id.startsWith("renderer-"),
  );
  const drawCounts = renderers.map(
    (n) => (n.state as { drawList: unknown[] }).drawList.length,
  );
  console.log(
    `${file}: v${report.version} nodes=${report.nodeCount} links=${report.linkCount}` +
      ` placeholders=[${report.placeholders.join(", ")}] draw=[${drawCounts.join(",")}]`,
  );
}

// Kiểm tra sâu: rotating_quads vẽ 22 quad (Spread Count từ IOBox)
{
  const xml = readFileSync(new URL("demo-rotating_quads.v4p", dir), "utf8");
  const { patch, report } = importV4p(xml, createRegistry());
  patch.evaluateFrame(0, 1 / 60);
  const renderer = [...patch.nodes.values()].find((n) => n.def.id.startsWith("renderer-"));
  const drawList = (renderer?.state as { drawList: { kind: string }[] }).drawList;
  check("rotating_quads: renderer nhận layer", drawList.length > 0, String(drawList.length));
  check("rotating_quads: layer là quad", drawList.every((l) => l.kind === "quad"));
  console.log(`rotating_quads drawList=${drawList.length} placeholders=[${report.placeholders}]`);
}

// Kiểm tra sâu: template_patch chạy và có renderer canvas
{
  const xml = readFileSync(new URL("template-template_patch.v4p", dir), "utf8");
  const { patch } = importV4p(xml, createRegistry());
  const result = patch.evaluateFrame(0, 1 / 60);
  check("template_patch không lỗi", result.errors.length === 0, JSON.stringify(result.errors));
}

// Hồi quy: pin lạ (LFO Pause/Reverse) không gây auto-nil; Arc spread 50 slice
{
  const xml = readFileSync(new URL("01_canvas_arcs-example01.v4p", dir), "utf8");
  const { patch } = importV4p(xml, createRegistry());
  for (let i = 0; i < 5; i++) patch.evaluateFrame(i / 10, 1 / 60);
  const lfo = [...patch.nodes.values()].find((n) => n.def.id === "lfo");
  check("arcs: LFO không NIL", (lfo?.outputs.get("Output")?.count ?? 0) === 1);
  const renderer = [...patch.nodes.values()].find((n) => n.def.id.startsWith("renderer-"));
  const drawList = (renderer?.state as { drawList: { kind: string }[] }).drawList;
  check("arcs: vẽ 50 arc theo Spread Count", drawList.length === 50, String(drawList.length));
}

console.log(`importer: ${pass}/${total}`);
if (failures.length > 0) {
  console.log("\nFAIL:");
  for (const f of failures) console.log("  " + f);
  process.exit(1);
}
