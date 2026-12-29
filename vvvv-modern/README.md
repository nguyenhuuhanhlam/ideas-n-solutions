# vvvv-modern

Viết lại hiện đại của [VVVV.js](https://github.com/zauner/vvvv.js): giữ semantics
Patch/Node/Pin/Spread/subpatch, bỏ stack AMD/jQuery/WebGL1.

## Hiện trạng

- `spec/SPREAD-SPEC.md` — spec Spread v0.1: 5 họ node
  (map/generate/reduce-bin/select/sink) + stateful, NIL lan truyền phân tầng,
  `normalizeBinSizes()` dùng chung, index âm, câu hỏi mở đánh dấu rõ.
- `spec/spread-test-cases.json` — 77 test case chuẩn, id ổn định.
- `src/spread.ts` — core: `Spread<T>` bất biến, `mapSpread` (max + modulo +
  auto-nil), `normalizeBinSizes`, `binsOf`, `singleValue`, `spreadEquals`.
- `src/nodes.ts` — node chuẩn tối thiểu: số học, GetSlice, spectral,
  LinearSpread/I, Cons/Count/AvoidNil/Sort/Zip/SwapDim/SetSlice,
  FrameDelay/Queue/S+H/Differential, `parsePinValues` cho .v4p.
- `src/engine.ts` — engine đồ thị headless: `Registry`/`defineNode` qua
  `NodeDef`, `Patch` pin/link (kiểm tra kiểu, mỗi input một link),
  topological, dirty theo frame (so snapshot input), auto-nil, bang reset,
  chu trình chỉ qua FrameDelay, lỗi node không giết patch, JSON roundtrip.
- `src/builtins.ts` — node chuẩn đăng ký vào engine (Add/Multiply/IOBox/
  GetSlice/Sum Spectral/LinearSpread/Cons/Count/AvoidNil/FrameDelay/Queue/
  S+H/Differential/Time/LFO) + alias tên VVVV gốc.
- `test/run-tests.ts` — runner đối chiếu core với 77 case.
- `test/engine-tests.ts` — 37 kiểm tra engine: dirty từng nhánh, NIL qua
  graph, feedback FrameDelay đếm lên, diamond, bang, JSON roundtrip…
- `src/importer.ts` — importer .v4p: parse XML beta25–28, pin values hai
  định dạng, tọa độ BOUNDS/15, alias tên node, pin lạ gộp vào def,
  node lạ thành placeholder giữ link (output NIL) + report.
- `src/builtins-extra.ts` + `src/transform.ts` — node để chạy patch ví dụ:
  Select/Switch/GT/EQ/Map, RandomSpread/CircularSpread, LinearFilter/
  TogEdge/Change/Delay/ADSR, Vector Join/Split (spread Value xen kẽ),
  RGB/HSV, Translate/Scale/Rotate/Perspective (ma trận 4×4),
  Quad/Arc/Text/Bezier/Group layer, render state, Renderer sink ghi
  drawList, texture/media/system placeholder an toàn (ShellExecute/Writer
  không thực thi). Value↔String tự chuyển khi nối dây như VVVV gốc.
- `test/importer-tests.ts` + `test/fixtures/v4p/` — 12 patch ví dụ của
  repo gốc (MIT): import không bỏ link, chạy 5 frame không lỗi,
  renderer nhận drawList (rotating_quads 22 quad, flowers 40 layer…).
  Placeholder còn lại: shader DefineEffect/HeightMap/Fill EX9 và
  VVVVJsConnector.

## Chạy test

Node >= 22 (type stripping có sẵn, không cần cài gì):

```
npm test
```

Kết quả 2026-12-29: core 77/77, engine 37/37, importer 40/40
(12/12 patch ví dụ import + chạy 5 frame không lỗi, không bỏ link).

## Editor

`editor/` — editor Canvas vanilla JS: kéo-thả node, kéo pin nối dây,
pan/zoom, nhấp đúp mở palette tìm node, inspector sửa pin, preview
drawList (quad/arc/text), nạp patch ví dụ .v4p, xuất/nhập JSON.
Build: `npm run build:editor` (strip type TS trong `src/` thành
`editor/dist/`, Node ≥ 22.13, không dependency), rồi mở `editor/`
qua HTTP server tĩnh. Live trong repo ideas-n-solutions tại
`vvvv-modern/` trên GitHub Pages.

## Renderer Canvas2D

`src/renderer-canvas.ts` — vẽ drawList: quad (màu/texture qua
`resolveTexture`, alpha từ Color), arc (fill/stroke/segment), text
(font/align/baseline, không lật ngược), bezier, clipping layer,
render state Fill/Stroke (cap/join)/Shadow/Blend/LinearGradient.
Editor preview dùng renderer này, có cache ảnh texture; nạp thêm
shadow_text/canvas_cloud/canvas_flowers .v4p. Test ctx giả ghi lệnh
vẽ: `test/renderer-tests.ts` 22/22.

## Pin động + subpatch

- Pin động: `NodeDef.dynamicInputs` + `pinsOf(node)` sinh pin theo
  config Input Count; Add/Subtract/Multiply/Group dùng, thu count thì
  link pin thừa tự gỡ; importer suy count từ chỉ số pin lớn nhất
  trong file .v4p. Editor vẽ/inspector theo `pinsOf`.
- Subpatch: `src/subpatch.ts` đóng gói Patch thành NodeDef, giao diện
  suy ra từ IOBox có Descriptive Name (không link vào = input, có
  link vào = output), state riêng từng instance, lồng nhau được.
  Importer nhận `resolveSubpatch(filename)` để nạp subpatch .v4p
  đệ quy. Registry có subpatch mẫu Pulse (Phase/Amount -> Scale).
  Test: `test/subpatch-tests.ts` 18/18.

## Bước tiếp theo (chưa làm)

Shader .fx.

Editor có undo/redo (snapshot JSON, Ctrl+Z/Ctrl+Shift+Z/Ctrl+Y,
nút toolbar) cho thêm/xóa/nối dây/sửa pin/kéo node/nhân bản;
chọn nhiều node bằng kéo marquee, Shift+click, Ctrl+A, kéo nhóm,
Ctrl+D nhân bản kèm link nội bộ, pan bằng Space+kéo hoặc chuột giữa/phải.
Quyết định còn mở: mục đích creative coding hay nền tảng tổng quát,
6 câu hỏi kiểm chứng trong spec §10.

Đóng gói subpatch trong editor: chọn node rồi Ctrl+G hoặc nút
"Đóng gói subpatch", đặt tên; link cắt qua biên thành pin của
subpatch (IOBox Value/String/Generic bên trong, `packageSelection`
trong `src/subpatch.ts`). Snapshot undo/redo và file JSON xuất ra
kèm định nghĩa subpatch đã đóng gói nên nạp lại vẫn chạy.

Renderer WebGPU (`src/renderer-webgpu.ts`): quad instancing một
draw call, instance buffer mat4 + màu, WGSL tự viết, alpha blend.
Editor preview tự dùng WebGPU khi drawList toàn quad màu (nhãn
"WebGPU · N quad", có ô tắt/bật); text/arc/texture/shadow/gradient/
clipping hoặc trình duyệt không có WebGPU thì fallback Canvas2D.

Node thư viện IO (`src/nodes-io.ts`, test `test/io-tests.ts` 19/19):
WebSocket Client (gửi/nhận text, Connected, đếm message), OSC Send/
Receive qua WebSocket binary (codec OSC tự viết: i/f/s/T/F/N, trình
duyệt không có UDP nên cần cầu nối WS<->UDP phía server nếu nói với
app OSC gốc), MIDI In/Out qua Web MIDI (note/velocity/gate/CC/kênh,
lọc thiết bị theo tên; trình duyệt không hỗ trợ thì Connected = 0).

Style node editor theo VVVV gốc (29-12, theo ảnh chụp bản gốc của
user): thanh ngang mỏng xám trên nền xám sáng, pin ô vuông mép
trên/dưới, dây thẳng đen, IOBox hiện giá trị, Descriptive Name
dạng #tên dưới node, rê chuột lên pin hiện nhãn pin.
