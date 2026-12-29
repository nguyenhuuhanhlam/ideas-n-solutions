// Build editor: strip type TypeScript trong src/ thành JS cho trình duyệt.
// Không dependency: dùng node:module stripTypeScriptTypes (Node >= 22.13).
import { stripTypeScriptTypes } from "node:module";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "editor", "dist");
mkdirSync(outDir, { recursive: true });

for (const file of readdirSync(join(root, "src"))) {
  if (!file.endsWith(".ts")) continue;
  const source = readFileSync(join(root, "src", file), "utf8");
  const js = stripTypeScriptTypes(source).replace(/\.ts"/g, '.js"');
  writeFileSync(join(outDir, file.replace(/\.ts$/, ".js")), js);
  console.log("dist/" + file.replace(/\.ts$/, ".js"));
}
