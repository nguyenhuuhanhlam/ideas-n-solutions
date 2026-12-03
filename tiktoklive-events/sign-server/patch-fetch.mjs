// Va endpoint /fetch cua carcabot: ban goc doc response cua TikTok dang
// text lam hong du lieu protobuf nhi phan. Va nay (chay trong ngu canh
// TRANG cua browser nen dung btoa, khong dung Buffer) tra them truong
// data_b64. Idempotent: da va roi thi bo qua.
// Dung: node patch-fetch.mjs [thu-muc-carcabot]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2] || ".";
const file = join(dir, "server.mjs");
let s = readFileSync(file, "utf8");
if (s.includes("dataB64")) {
  console.log("/fetch da co data_b64 - bo qua");
  process.exit(0);
}
const oldLine = 'const text = await response.text();';
if (!s.includes(oldLine)) {
  console.error("Khong tim thay dong can va trong server.mjs - ban carcabot da doi, kiem tra tay");
  process.exit(1);
}
const newBlock = [
  "const buf = await response.arrayBuffer();",
  "const u8 = new Uint8Array(buf);",
  'let bin = "";',
  "for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));",
  "const dataB64 = btoa(bin);",
  'const text = new TextDecoder("utf-8").decode(u8);',
].join("\n          ");
s = s.replace(oldLine, newBlock);
s = s.replace("text: raw,", "text: raw,\n            dataB64,");
s = s.replace(
  "...(fetchResult.text != null && { text: fetchResult.text }),",
  "...(fetchResult.text != null && { text: fetchResult.text }),\n          ...(fetchResult.dataB64 != null && { data_b64: fetchResult.dataB64 }),",
);
if (!s.includes("dataB64")) {
  console.error("Va khong ap dung duoc - kiem tra tay");
  process.exit(1);
}
writeFileSync(file, s);
console.log("Da va /fetch: them data_b64");
