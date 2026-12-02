# Hairline UI — Ghi chú hệ ngôn ngữ giao diện

> Ghi chú về phong cách giao diện đang dùng trong File Watcher. Người
> dùng đặc biệt thích phong cách này và có ý định phát triển nó thành
> một hệ sinh thái riêng để dùng cho các ứng dụng khác. File này là
> bản ghi đầy đủ nhất của hệ ngôn ngữ đó: nguyên tắc, token, bố cục,
> component, hành vi — để sau này tách ra thành thư viện dùng chung
> mà không phải đoán lại từ đầu.
>
> Ghi ngày: 2026-11-13. Bản tham chiếu: File Watcher 0.11.4.

## Nguồn gốc

- Xuất phát từ một file demo do người dùng gửi
  (`~/workspace/user/files/hairline-ui-demo.html`), kèm bản mô tả
  phong cách "Hairline grid" (ruled / divided layout).
- Áp dụng lần đầu vào giao diện web của File Watcher ở **0.6.0**
  (2026-11-13), thay toàn bộ giao diện cũ.
- Tiến hóa sau đó: sidebar co dãn + thu gọn (**0.7.0**), sidebar
  mặc định 320px + ẩn thanh cuộn, vệt mờ báo cuộn (**0.8.0**).
- Bản triển khai tham chiếu duy nhất hiện nay:
  `file-watcher/src/ui.html` — **1 file duy nhất** (~1100 dòng:
  HTML + CSS + JS vanilla), nhúng vào binary Rust, không framework,
  không dependency frontend nào.

## Nguyên tắc cốt lõi

1. **Phân tách chỉ bằng line 1px.** Không card nổi, không shadow,
   không bo góc (radius 0 ở mọi nơi). Mọi ranh giới là một đường kẻ
   mảnh, hoặc là một ô trong lưới `gap: 1px`.
2. **Không khoảng hở giữa các ô.** Padding nằm BÊN TRONG ô
   (12–14px), không nằm giữa các ô. Các vùng dính sát nhau, chỉ
   cách nhau bằng line.
3. **Mật độ cao, nhưng vẫn đọc được.** Càng nhiều thông tin vừa
   màn hình càng tốt: chữ 13px, hàng log 5px padding dọc, tiêu đề
   mục chỉ 11px. Không phung phí pixel vào khoảng trắng trang trí.
4. **Tĩnh lặng.** Phản hồi tương tác bằng đổi nền nhẹ, vệt mờ,
   chớp sáng — không animation lớn, không hiệu ứng bay nhảy.
5. **Chữ là giao diện.** Hierarchy thể hiện bằng cỡ chữ, độ đậm,
   màu (fg/muted/accent) và chữ hoa giãn cách — không bằng khối,
   không bằng màu nền loè loẹt.
6. **Nội dung vừa 1 trang khi có thể.** Sidebar đủ rộng để không
   phải cuộn (mặc định 320px); thanh cuộn là phương án cuối, và
   khi phải cuộn thì thanh trượt cũng ẩn đi, chỉ còn vệt mờ báo
   hiệu.

## Token

### Màu

| Token | Sáng | Tối (`prefers-color-scheme: dark`) |
| --- | --- | --- |
| `--bg` (nền) | `#ffffff` | `#0b0b0c` |
| `--fg` (chữ chính) | `#0a0a0a` | `#ededed` |
| `--muted` (chữ phụ) | `#737373` | `#8a8a8f` |
| `--line` (đường kẻ) | `#e5e5e5` | `#26262a` |
| `--hover` (nền khi rê chuột) | `#fafafa` | `#131315` |
| `--accent` | `#2563eb` | `#60a5fa` |
| `--green` | `#16a34a` | `#4ade80` |
| `--blue` | `#2563eb` | `#60a5fa` |
| `--red` | `#dc2626` | `#f87171` |
| `--purple` | `#9333ea` | `#c084fc` |
| `--fade-from` (đầu vệt mờ) | `rgba(255,255,255,0)` | `rgba(11,11,12,0)` |

Chế độ tối theo hệ thống qua `prefers-color-scheme`, không có nút
đổi tay (chưa cần). Màu ngữ nghĩa (green/blue/red/purple) dùng cho
loại event/trạng thái, luôn đi kèm chữ — không dùng màu nền.
CSS khai `color-scheme: light` / `dark` theo scheme để các control
gốc của trình duyệt (popup dropdown, thanh cuộn, checkbox) vẽ khớp
tông — thiếu khai này, popup dropdown ở chế độ tối vẫn trắng trong
khi chữ đã chuyển trắng (xem mục Tương phản chữ/nền).

### Chữ

- **Chính:** sans hệ thống, `13px/1.4`
  (`ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto`).
- **Số liệu / dữ liệu:** monospace hệ thống
  (`ui-monospace, SFMono-Regular, Menlo, Consolas`) +
  `font-variant-numeric: tabular-nums` để số thẳng cột.
- **Tiêu đề mục/nhóm:** uppercase, `11px`, `letter-spacing: .06em`,
  màu muted, weight 500. Dùng cho `h6` của sidebar, label của form
  field, tiêu đề cột.
- **Số lớn (stat):** 22px, weight 600.
- **Chữ phụ (hint, footer, delta):** 12–12.5px, màu muted,
  line-height 1.5.

### Khoảng cách & đường kẻ

- Padding trong ô: **12–14px** ngang, 9–14px dọc (tùy mật độ).
- Mọi đường kẻ: `1px solid var(--line)`.
- Khung ngoài app: `border: 1px solid var(--line)`.
- Hàng liền kề: `border-bottom` 1px, bỏ ở phần tử cuối
  (`:last-child`).
- Lưới: container `gap: 1px` + `background: var(--line)`, các ô
  con `background: var(--bg)` — khe 1px lộ màu nền thành đường kẻ.
- Bo góc: **0 ở mọi nơi** (`border-radius: 0` tường minh ở
  button/input/badge/toast).

## Bố cục

### App shell

```
┌──────────────┬─────────────────────────────────┐
│ brand 320px  │ topbar                  44px    │
├──────────────┼─────────────────────────────────┤
│              │ stat strip (4 ô)                │
│   sidebar    ├─────────────────────────────────┤
│   (cuộn      │ toolbar                         │
│    riêng)    ├─────────────────────────────────┤
│              │ tabs                            │
│              ├─────────────────────────────────┤
│              │ log feed (cuộn riêng)           │
└──────────────┴─────────────────────────────────┘
```

- Grid: `sidebar | 1fr`, hàng `44px | 1fr`, cao `100vh`.
- Topbar cao **44px**. Brand và sidebar chung 1 cột.
- Vị trí 4 vùng đặt rõ bằng `grid-column`/`grid-row` (không dựa
  vào auto-placement) để khi thu gọn sidebar, topbar/main không
  bị xếp lại.

### Sidebar

- Mặc định **320px** — đủ rộng để nội dung (danh sách thư mục,
  form cài đặt, thông tin) vừa 1 trang, không phải cuộn.
- **Co dãn:** tay nắm là dải 6px ôm đúng đường line giữa 2 cột,
  bình thường vô hình; rê chuột/kéo thì hiện vạch accent 1px +
  nền xanh nhạt. Kéo trong khoảng **160–480px**, tối đa nửa màn
  hình. Bấm đúp tay nắm để về mặc định. Tay nắm focus được bằng
  bàn phím: phím mũi tên trái/phải nới/thu 10px (giữ Shift: 50px),
  có `role="separator"` + `aria-orientation="vertical"`.
- **Thu gọn:** nút `‹` ở đầu topbar thu gọn hẳn cột trái (cả brand
  lẫn sidebar), nội dung chiếm toàn bộ chiều ngang; bấm `›` để
  mở lại.
- Chiều rộng + trạng thái thu gọn lưu `localStorage` để mở lại
  vẫn giữ. Khi đổi mặc định (220px → 320px ở 0.8.0) thì đổi khóa
  lưu trữ (`file-watcher-side-w2`) để máy đã lưu giá trị cũ cũng
  nhận mặc định mới.
- Cửa sổ thu nhỏ: kẹp lại chiều rộng sidebar cho vừa (listener
  `resize`).

### Responsive (< 800px)

- Về 1 cột: brand / topbar / sidebar / nội dung xếp chồng dọc.
- Sidebar KHÔNG thành thanh ngang cuộn được (như demo gốc) vì
  nó là form cấu hình, không phải nav — xếp chồng lên trên là
  đúng bản chất hơn.
- Tay nắm kéo ẩn; nút thu gọn vẫn dùng được.
- Dải stat 4 ô thành lưới 2×2.
- Vệt mờ báo cuộn ẩn (không còn cuộn nội bộ, trang cuộn chung).

## Component

### Brand

Ô trái topbar: ô vuông đặc 10px (`background: var(--fg)`) +
tên app bằng monospace, weight 600. Không logo cầu kỳ — hình
vuông đặc chính là dấu nhận diện.

### Topbar

- Nút thu gọn sidebar (`‹`/`›`) ở mép trái.
- Identity: `user@pc`, monospace, muted.
- Trạng thái kết nối: ô vuông 8px (không phải chấm tròn) —
  đỏ khi mất kết nối, xanh lá khi đang live — kèm chữ muted.
- Số đếm đẩy sát phải (`margin-left: auto`), mono muted.

### Sidebar

- **Tiêu đề mục (`h6`):** uppercase 11px muted, padding
  `10px 14px`, ngăn dưới bằng line. Kèm số đếm trong ngoặc
  (vd: `Watched folders (3)`).
- **Khối (`sideblock`):** padding `12px 14px`, ngăn dưới bằng
  line, khối cuối không line.
- **Danh sách thư mục:** mỗi dòng mono 12.5px, padding
  `9px 14px`, `word-break: break-all`, nút `×` màu đỏ ở cuối
  (nền trong suốt, không viền).
- **Form:** label uppercase 11px muted trên input; input nền
  trong suốt, viền 1px `--line`, padding `7px 9px`, mono 13px,
  focus thì `outline: 1px solid var(--accent)`; checkbox hàng
  ngang (`checkrow`, gap 8px).
- **Nút:** nền trong suốt, viền 1px `--line`, padding
  `6px 12px`, radius 0; hover đổi nền `--hover` + viền đậm lên
  `--muted`.
- **Hint:** muted 12.5px, line-height 1.5. **Error:** đỏ 13px.
  **OK:** xanh lá 13px. Cả hai giữ `min-height: 1.2em` để
  không nhảy layout khi xuất hiện.
- **Footer:** muted 12.5px, line-height 1.5; `code` trong
  footer dùng mono màu fg.

### Dải stat

4 ô đều nhau (grid `repeat(4, 1fr)`), ngăn bằng `border-right`
(ô cuối không viền). Mỗi ô: nhãn muted + số lớn 22px semibold
+ dòng phụ mono 12px muted (vd: "latest 20:42:00"). Tooltip giải
thích phạm vi số đếm (vd: "Counts within the latest 1000 log lines").

### Toolbar

Hàng ngang `flex-wrap`, gap 12px, padding `10px 14px`, ngăn
dưới bằng line. Checkbox lọc kèm label muted; ô tìm kiếm
`max-width: 260px`; `spacer` đẩy nhóm phải (tự cuộn, nút)
sang mép phải.

### Tabs

Nút tab nền trong suốt, không viền, ngăn nhau bằng
`border-right`; tab đang chọn: chữ fg + **gạch dưới accent
2px** (`box-shadow: inset 0 -2px 0 var(--accent)`). Số đếm
trong tab: mono 12px, opacity .75.

### Log feed (hàng dữ liệu)

- Hàng: flex, gap 10px, padding `5px 14px`, mono 13px,
  `white-space: pre-wrap`, `word-break: break-all`,
  `border-bottom` 1px (hàng cuối không viền), hover đổi nền
  `--hover`. Khung log (`.hl-log`) có `padding-top` 11px để
  hàng đầu cách thanh tabs 16px (11px padding + 5px padding
  trên của hàng).
- **Thời gian:** muted, không co. **Loại event:** rộng cố định
  82px, dạng tag — chữ 11px semibold, **viền 1px cùng màu chữ,
  không nền** (`border: 1px solid currentColor`, padding
  `1px 6px`), màu theo loại (xanh lá/xanh dương/đỏ/tím).
- **user@pc** và **kích thước:** muted, không co. Kích thước
  kèm delta (`+2,8 KB`, dấu phẩy thập phân, đơn vị 1024).
- **Badge đường dẫn:** nút viền 1px `--line`, chữ muted 12px,
  mono, padding `1px 7px`; hover chữ đậm lên fg + viền đậm.
  Hiện 2 đoạn cuối của thư mục cha (vd: `…/project/src`),
  tooltip là full path, bấm để copy full path + tên file.
- **Tên file:** màu fg. **Nút ghim (📌):** nền trong suốt,
  không viền, opacity .35, hover/full khi đã ghim → 1.
- **Nhóm thu gọn (group head):** caret (`▸`/`▾`), số đếm
  `×N` màu accent, đậm; tên file ellipsis 1 dòng; event mới
  nhất + kích thước và delta ròng màu muted. Bấm để bung/thu.
  Event mới vào nhóm đang thu gọn chỉ tăng số đếm + **chớp
  sáng nhẹ** (`@keyframes flash`: nền `rgba(accent, .12)` →
  trong suốt, 1.2s), không tự bung.
- **Trạng thái rỗng:** chữ muted, font sans (không mono),
  padding `20px 14px`, câu đầy đủ hướng dẫn người dùng.

### Quản lý ghim (pin manage)

Khối trên cùng của tab Pinned: `h6` + số lượng; danh sách
ghim mỗi dòng có badge + tên file + **trạng thái đẩy sát phải**
(muted, không xuống dòng: `outside watched folders` / `no events
yet` / `deleted` / `KIND time · N events`) + nút `×` đỏ bỏ ghim.
(Từ 0.9.4 bỏ ô nhập đường dẫn + nút Ghim bên dưới vì gây rối
UX — ghim chỉ bằng nút 📌 ở dòng log.)

### Toast

Cố định giữa dưới màn hình (`bottom: 18px`, `translateX(-50%)`),
nền `--bg`, viền 1px `--line`, radius 0, padding `9px 16px`,
`z-index: 10`, `pointer-events: none`. Hiện/ẩn bằng opacity +
`translateY` (transition .2s). Chỉ dùng cho xác nhận ngắn
(vd: "File pinned.").

### Background color (tint) — từ File Watcher 0.9.0

Các vùng xung quanh (brand, topbar, sidebar, dải stat, toolbar,
tabs) có thể nhuộm 1 trong 6 màu cơ bản (xám, xanh dương, xanh
lá, vàng, đỏ, tím) với độ đậm 0–50% (mặc định 10%). Khu vực log
luôn giữ nền gốc để dễ đọc.

- Cơ chế: JS đặt biến `--tint` (rgba) lên `.app`; các vùng trong
  danh sách dùng `background: var(--tint, transparent)`. Màu +
  độ đậm đã chọn lưu `localStorage`.
- Chọn màu bằng ô vuông 22px (màu nằm trong biến `--sw` của từng
  ô; ô mặc định là đường chéo = không màu); ô đang chọn có viền
  accent 2px. Thanh trượt độ đậm dùng `accent-color`, tắt khi
  chưa chọn màu.
- Vệt mờ của sidebar dùng màu đã pha (tint trên nền, tính theo
  theme sáng/tối hiện tại) để không lộ vệt trắng trên nền đã
  nhuộm; vệt của log giữ nguyên.
- Line trong vùng nhuộm (từ 0.9.3): JS tính màu nền hiệu dụng
  (tint pha trên nền theme), đổi sang HSL, lệch độ sáng cố định
  14 điểm (giữ sắc/bão hòa) — đậm hơn ở theme sáng, sáng hơn ở
  theme tối — rồi ghi đè `--line` riêng trên 6 vùng đã nhuộm.
  Log và viền ngoài app giữ `--line` gốc; không chọn màu thì gỡ
  ghi đè.
- Hover trong vùng nhuộm (từ File Watcher 0.9.8): JS ghi đè
  `--hover` riêng trên cùng 6 vùng — màu hover lấy gam màu của
  tint, lệch độ sáng theo tham số Hover lift (0–12 điểm, mặc
  định 5; tối đi ở theme sáng, sáng lên ở theme tối, cùng
  hướng với line), giữ sắc/bão hòa. Thanh trượt Hover lift
  nằm trong khối chọn tint, lưu localStorage
  (`hairline-hover-lift`, ở File Watcher là
  `file-watcher-hover-lift`), vô hiệu khi không chọn tint.
  Bản đầu dùng đúng độ lệch của token `--hover` gốc (sáng
  −1.96, tối +3.33 điểm) nhưng nhìn quá mờ trên nền tint
  nên đổi thành tham số chỉnh được. Nút/tab trong vùng nhuộm
  hover ra màu tint; dòng log (không nhuộm) hover vẫn xám
  trung tính; không chọn tint thì gỡ ghi đè.

### Collapsible sidebar sections — từ File Watcher 0.9.9

Component dùng lại cho mọi ứng dụng Hairline: mỗi section
trong sidebar thu gọn/mở ra bằng chính tiêu đề của nó.

- Markup: `<h6 data-section="id">` trong `.side`; body của
  section là mọi sibling sau nó tới `<h6>` tiếp theo (nên
  một section có thể gồm cả danh sách lẫn khối nội dung,
  như Watched folders). Không cần thêm thẻ bọc.
- JS: `Hairline.initCollapsibleSections(sideEl, opts)` —
  tự gắn icon chevron Lucide vào tiêu đề (right = đóng,
  down = mở), click hoặc Enter/Space để đổi trạng thái,
  `aria-expanded` + `tabindex` + `role="button"` cho bàn
  phím, `:focus-visible` viền accent. CSS: `.section-head`
  (flex, con trỏ pointer, hover đổi sang màu chữ chính).
- Trạng thái lưu `localStorage` (`hairline-section-<id>`,
  `"1"` mở / `"0"` đóng) nên mở lại vẫn giữ; mặc định
  đóng, thêm `data-default="open"` để mở sẵn.
- `opts.spriteBase` là đường dẫn tới file sprite Lucide
  (mặc định `icons/lucide-sprite.svg`); truyền `""` khi
  sprite đã nhúng thẳng trong trang (File Watcher).
  `opts.storagePrefix` đổi tiền tố khóa lưu trữ;
  `opts.onToggle(id, open)` chạy sau mỗi lần đổi trạng
  thái. Sau mỗi lần toggle (và lúc init) component phát
  sự kiện `resize` để vệt mờ báo cuộn tính lại.
- Demo: section Components mở sẵn (giới thiệu trang), 4
  section còn lại đóng mặc định.

### Show/hide toggles — ẩn/hiện vùng nội dung

Component dùng lại: một checkbox điều khiển việc ẩn/hiện
một vùng (dải stats, toolbar, tabs...) — bỏ chọn thì vùng
đó ẩn hẳn khỏi layout (thuộc tính `hidden`, nội dung còn
lại dãn ra), chọn lại thì hiện.

- JS: `Hairline.initVisibilityToggles(items, opts)` với
  `items` là mảng `{ id, checkbox, target }` (mỗi item một
  checkbox + vùng đích). Không cần thêm CSS: checkbox dùng
  `.checkrow` sẵn có, vùng đích ẩn bằng `[hidden]`.
- Trạng thái lưu `localStorage` (`hairline-strip-<id>`,
  `"1"` hiện / `"0"` ẩn) nên mở lại vẫn giữ; mặc định
  hiện, thêm `defaultVisible: false` vào item để ẩn sẵn.
  `opts.storagePrefix` đổi tiền tố khóa;
  `opts.onToggle(id, visible)` chạy sau mỗi lần đổi.
- Demo: section Layout trong sidebar có 3 checkbox Stats /
  Toolbar / Tabs.

### Vệt mờ báo cuộn (thay thanh trượt)

- Thanh cuộn **ẩn hẳn** ở sidebar và log:
  `scrollbar-width: none` + `::-webkit-scrollbar { display: none; }`.
- Thay vào đó, mỗi mép (trên/dưới) có một vệt mờ cao **28px**:
  gradient từ `--bg` (đậm ở mép) tới `--fade-from` (trong suốt
  vào trong). `pointer-events: none`, `opacity` chuyển .25s.
- Logic (JS): vệt trên hiện khi đã cuộn xuống (còn nội dung
  phía trên), vệt dưới hiện khi còn nội dung phía dưới; không
  cuộn được thì cả hai đều ẩn. Cập nhật khi cuộn, khi nội dung
  đổi, khi đổi cỡ cửa sổ.
- Vệt mờ nằm trong khung bọc (`.sidewrap` / `.logwrap`,
  `position: relative`) — KHÔNG nằm trong phần tử cuộn — để
  không bị cuốn theo nội dung khi cuộn.

### Icons — Lucide (thêm 2026-11-14)

Bộ icon duy nhất của hệ là **Lucide** (lưới 24×24, SVG stroke,
giấy phép ISC), dùng dưới dạng sprite rút gọn
`icons/lucide-sprite.svg` — 22 icon, ghim bản `lucide-static`
**1.73.0**, build bằng `node icons/build-sprite.mjs`. Không
dùng emoji làm icon (📌, ×, ▸/▾ đều có icon thay thế trong
sprite); ký tự `×`/`‹` chỉ còn là fallback khi không có sprite.

- **Quy tắc nét:** nét icon luôn hiển thị đúng **1px vật lý**
  như mọi line khác của hệ: `stroke-width = 24 / cỡ hiển thị`.
  Class `.hl-icon` (mặc định 16px → 1.5), `.hl-icon--20`
  (→ 1.2), `.hl-icon--24` (→ 1). Sprite KHÔNG chứa
  `stroke-width` (script build sẽ fail nếu SVG gốc có) — độ
  dày nét chỉ đến từ CSS, kế thừa qua `<use>`.
- **Cách dùng:** `<svg class="hl-icon"><use
  href="icons/lucide-sprite.svg#hl-pin"/></svg>`; nút có cả
  icon + chữ dùng thêm class `.btn-icon`. Màu icon ăn theo
  `currentColor` như chữ.
- **Thêm icon:** thêm tên Lucide vào mảng `ICONS` trong
  `icons/build-sprite.mjs` rồi chạy lại script; sprite cập
  nhật theo.
- **Lưu ý:** sprite ngoài cần phục vụ qua http(s) — mở file
  HTML trực tiếp (`file://`) có trình duyệt sẽ chặn `<use>`
  trỏ file ngoài. App một file (như File Watcher) thì nhúng
  thẳng nội dung sprite vào trong HTML thay vì trỏ file ngoài.

### Tương phản chữ/nền — thuật toán bảo đảm (thêm 2026-12-02, từ TikTokLive Events)

Sự cố gốc: ở chế độ tối, chữ form đã là trắng xám (`--fg` `#ededed`)
nhưng danh sách xổ xuống của `<select>` là popup do hệ điều hành vẽ,
mặc định nền trắng → chữ trắng trên nền trắng, không đọc được. Ba lớp
xử lý, theo thứ tự ưu tiên:

1. **`color-scheme`** (trong `hairline.css`): khai `light`/`dark`
   theo scheme để trình duyệt vẽ popup và control gốc khớp tông.
2. **Ghép cặp option** (trong `hairline.css`): `option` luôn dùng
   cặp `--bg`/`--fg`; dòng đang chọn dùng cặp `--accent`/`--bg` —
   cặp này đạt ≥ 4.5:1 ở cả hai scheme (đo thực tế trên TikTokLive
   Events: sáng 5.17:1, tối 7.74:1; dòng thường 16.8–19.8:1).
3. **Thuật toán chạy lúc runtime** — `Hairline.ensureContrast(root?)`
   trong `hairline.js`: quét mọi `input`/`select`/`textarea`, tính
   tỉ lệ tương phản WCAG (độ sáng tương đối) giữa màu chữ và màu nền
   thực tế — nền bán trong suốt được ghép lên nền trang trước khi
   tính. Ô nào dưới **4.5:1** (mức AA cho chữ thường) thì lật màu chữ
   sang đen hoặc trắng, phía nào tương phản cao hơn; khi cặp màu đạt
   lại chuẩn thì trả màu chữ về CSS. Lớp này bắt các trường hợp CSS
   không lường trước: app tự đặt nền ô nhập riêng (vd nền xanh nhạt),
   tint đậm, theme đổi giữa chừng.

`Hairline.initContrastGuard(root?)` chạy thuật toán một lần và tự
chạy lại mỗi khi hệ thống đổi sáng/tối. `Hairline.contrastRatio(c1, c2)`
phơi hàm tính tỉ lệ (đầu vào `{r, g, b}`) cho app tự kiểm tra cặp màu
riêng. Kiểm chứng trên demo: gán chữ `#f2f2f2` lên nền xanh nhạt →
thuật toán tự lật thành đen, tỉ lệ sau sửa 19:1.

## Hành vi & chuyển động

- **Hover:** chỉ đổi nền (`--hover`) hoặc đậm viền/chữ. Không
  nâng khối, không shadow, không scale.
- **Focus:** outline 1px accent (input, tay nắm kéo). Mọi điều
  khiển tương tác đều là `<button>`/input thật, bấm được bằng
  bàn phím.
- **Chớp sáng (flash):** chỉ dùng cho "có thứ mới vào nhóm đang
  thu gọn" — 1.2s, nền accent 12% mờ dần về trong suốt.
- **Vệt mờ:** opacity transition .25s — đủ để nhận ra, không
  đủ để gây chú ý.
- **Toast:** opacity + translateY .2s.
- **Không có** animation vào trang, không skeleton loading,
  không spinner trang trí. Trạng thái kết nối thể hiện bằng ô
  vuông màu + chữ, không bằng animation.

## Những gì cố ý KHÔNG làm

- Không áp dụng 2 khối của demo gốc: **lưới 2 cột** (bảng dữ
  liệu + feed hoạt động) vì log đã là feed; **dải tiến độ**
  (progress bar 4px) vì không có dữ liệu tiến độ để hiện.
- Không biến sidebar thành thanh ngang ở mobile (nó là form,
  không phải nav).
- Không card, không shadow (trừ `inset box-shadow` 1–2px dùng
  làm vạch accent), không bo góc, không gradient trang trí
  (trừ vệt mờ báo cuộn — gradient đó là tín hiệu, không phải
  trang trí).
- Không icon font, không ảnh trang trí. Icon duy nhất là ký tự
  unicode (`‹` `›` `×` `📌` `▸` `▾`) và ô vuông đặc.
- Không framework CSS/JS. Toàn bộ hệ thống sống trong 1 file
  HTML + CSS variables + JS vanilla tối thiểu.

## Kỹ thuật triển khai (bản tham chiếu)

- **1 file duy nhất:** `file-watcher/src/ui.html` — HTML, CSS
  (trong `<style>`), JS (trong `<script>`). Nhúng vào binary
  Rust bằng `include_str!`, serve qua HTTP server viết tay.
- **CSS variables** làm token duy nhất (`:root` + media query
  `prefers-color-scheme: dark`). Mọi màu sắc trong file đều
  qua biến — không mã màu rời rạc.
- **JS tối thiểu:** chỉ xử lý trạng thái (tab, nhóm, ghim, tìm
  kiếm), kéo sidebar, vệt mờ, SSE realtime. Không build step,
  không bundler.
- **Kiểm tra:** harness jsdom (`/tmp/fw-ui-test/test.js`, cần
  viết lại nếu `/tmp` bị xóa) tải ui.html thật, giả lập
  fetch/EventSource/clipboard, bấm các nút và kiểm tra DOM —
  46 kiểm tra ở 0.8.0 (stat, badge, nhóm, tab, ghim, tìm kiếm,
  sidebar, vệt mờ).

## Hướng phát triển thành hệ sinh thái riêng

Ý định của người dùng: tách phong cách này ra khỏi File Watcher
để dùng cho các ứng dụng khác. Các bước gợi ý:

> Đã làm (2026-11-13–14): bước 1, 2, 3, 5 — starter kit
> `hairline.css` + `hairline.js` + `demo.html` trong thư mục này,
> đồng bộ tới File Watcher 0.11.4 (kể cả bộ icon Lucide 22 icon
> với `loader-circle` cho trạng thái đang chạy, hover nhuộm tint
> có Hover lift, section thu gọn trong sidebar, padding trên
> của khung log và checkbox ẩn/hiện dải Stats/Toolbar/Tabs,
> File Watcher nhúng sprite của kit vào `ui.html`). Còn lại:
> bước 4 (quy ước đặt
> tên, quyết sau khi có ứng dụng thứ hai), bước 6 (repo/package
> riêng khi có từ 2 ứng dụng dùng trở lên).

1. **Tách token + base thành `hairline.css`:** `:root` variables
   (sáng/tối), reset, typography, button, input, hint/error,
   `.fade`, `.toast` — phần không phụ thuộc ứng dụng nào.
2. **Tách component thành các class dùng chung:** `.app` shell,
   `.brand`, `.topbar`, `.sidewrap`/`.side`, `.stats`, `.toolbar`,
   `.tabs`, `.row` (+ `.kind i`, `.pathbadge`, `.pinbtn`,
   `.grouphead`), `.pinmanage`, `.empty`.
3. **Tách JS helper nhỏ, không phụ thuộc DOM cụ thể:**
   `initFades(scroller, topEl, bottomEl)`,
   `initResizableSidebar(...)`, `initTabs(...)` — mỗi hàm nhận
   element và tự gắn listener.
4. **Quy ước đặt tên:** giữ tiền tố rõ ràng khi dùng chung
   (vd: class `.hl-*` hoặc giữ nguyên tên hiện tại nếu chỉ dùng
   nội bộ). Quyết sau khi có ứng dụng thứ hai.
5. **Trang demo/gallery:** một trang HTML tĩnh demo toàn bộ
   component với dữ liệu giả (như file demo gốc) — vừa là tài
   liệu sống, vừa là nơi thử token mới.
6. **Repo/package riêng** khi có từ 2 ứng dụng dùng trở lên
   (vd: repo `hairline-ui` với `hairline.css` +
   `hairline.js` + demo). Trước đó cứ để note này + bản tham
   chiếu trong File Watcher làm nguồn sự thật duy nhất.
7. **Nguyên tắc khi mở rộng:** component mới phải qua được bài
   kiểm tra "có cần card/shadow/radius không?" — nếu có thì
   thiết kế lại bằng line + chữ. Mọi token màu mới phải có cả
   bản sáng và tối.

## Lịch sử

| Phiên bản | Ngày | Thay đổi về UI |
| --- | --- | --- |
| 0.6.0 | 2026-11-13 | Viết lại giao diện theo Hairline grid từ file demo; thêm dải stat 4 ô. |
| 0.7.0 | 2026-11-13 | Sidebar co dãn (kéo tay nắm 160–480px, bấm đúp reset, phím mũi tên) + thu gọn (nút ‹/›), lưu localStorage. |
| 0.8.0 | 2026-11-13 | Sidebar mặc định 320px (từ 220px); ẩn thanh cuộn, vệt mờ 28px báo cuộn ở sidebar + log. |
| 0.9.0 | 2026-11-13 | Chọn màu nền cho các vùng xung quanh (trừ log): 6 màu cơ bản + chỉnh độ đậm 0–50%, lưu localStorage; vệt mờ sidebar pha theo màu nền. |
| 0.9.1 | 2026-11-13 | Sửa lỗi hiển thị đường dẫn Windows: bỏ tiền tố verbatim `\\?\` ở mọi nơi (sidebar, log, file cấu hình) — danh sách thư mục theo dõi hiện dạng thường `C:\...`. |
| 0.9.2 | 2026-11-13 | Tab Đã xóa không hiện nút ghim (dòng thường lẫn tiêu đề nhóm): file đã xóa thì ghim không có tác dụng; bỏ ghim file đã xóa vẫn làm được ở tab Đã ghim. |
| 0.9.3 | 2026-11-13 | Line trong vùng nhuộm tự đổi màu theo tint: giữ sắc, lệch độ sáng cố định 14 điểm (đậm hơn ở theme sáng, sáng hơn ở theme tối); log và viền ngoài app giữ line gốc. |
| 0.9.4 | 2026-11-13 | Tab Đã ghim bỏ ô nhập đường dẫn ghim tay (gây rối UX): chỉ còn danh sách file đã ghim + nút × bỏ ghim; ghim chỉ bằng nút 📌 ở dòng log. |
| 0.9.5 | 2026-11-13 | Toàn bộ app chuyển sang tiếng Anh (UI web + CLI): nhãn, tab, hint, toast, help text, thông báo lỗi, banner; kích thước đổi sang dấu chấm thập phân (`1.5 KB`, `net +1.0 KB`). Comment trong code và tài liệu vẫn tiếng Việt. |
| 0.9.6 | 2026-11-14 | Giao diện web luôn bật (`--serve` không còn cần; `--no-serve` để tắt). Cổng chỉnh được trong Settings (mục Settings thêm ô Port): đổi là server bind lại ngay, trình duyệt tự chuyển sang cổng mới; cổng lưu vào `watch.json`, `--port` thắng file lúc khởi động, cổng bị chiếm thì tự lấy cổng trống tiếp theo. |
| 0.9.7 | 2026-11-14 | Icon Lucide thay emoji/ký tự trang trí: nút ghim (📌 → icon pin), caret nhóm (▸/▾ → chevron), nút bỏ theo dõi/bỏ ghim (× → icon x), nút thu gọn sidebar (‹/› → chevron); tab và nút toolbar có icon kèm nhãn; nút Pause đổi cả icon (pause/play). Sprite 21 icon nhúng thẳng vào `ui.html` (lấy từ kit `hairline-ui/icons/`, nét 1px vật lý). |
| 0.9.8 | 2026-11-14 | Hover trong vùng nhuộm ăn theo màu tint: ghi đè `--hover` riêng trên 6 vùng đã nhuộm, lệch độ sáng theo tham số Hover lift (0–12 điểm, mặc định 5; tối đi ở theme sáng, sáng lên ở theme tối, cùng hướng với line); thanh trượt Hover lift trong khối chọn tint, lưu `file-watcher-hover-lift`; hover dòng log vẫn xám trung tính. Mặc định mới: độ đậm tint 10% (trước 8%). |
| 0.9.9 | 2026-11-14 | Section thu gọn trong sidebar (component dùng lại từ kit `Hairline.initCollapsibleSections`): bấm tiêu đề để thu gọn/mở ra (chevron Lucide right/down, Enter/Space khi focus, `aria-expanded`); mặc định đóng trừ Watched folders; trạng thái từng section lưu `file-watcher-section-<id>`; body của section là mọi sibling tới `<h6>` tiếp theo nên Watched folders gồm cả danh sách lẫn khối thêm thư mục. |
| 0.10.0 | 2026-11-14 | Webhook n8n khi đổi tên file: thêm ô `n8n webhook URL` (field + hint chuẩn trong section Settings, không thêm component mới); đổi tên file thành `tên--ACTION.ext` thì app POST JSON event (+ `"action"`) tới webhook, gửi bằng `curl` ở thread nền. |
| 0.11.0 | 2026-11-15 | Trạng thái webhook trên dòng event (sending/sent/failed + nút Re-send khi lỗi, tiêu đề nhóm gom trạng thái tệ nhất): icon `loader-circle` mới trong sprite (22 icon) cho trạng thái đang gửi (xoay bằng CSS), `circle-check`/`circle-alert` cho sent/failed, `refresh-cw` cho nút Re-send; trạng thái đi qua cùng kênh log/SSE dưới dạng entry riêng, không tính vào số đếm event. |
| 0.11.1 | 2026-11-15 | Sửa rename bị double trên macOS: FSEvents báo 1 lần đổi tên thành 2 event Any kề nhau (tên cũ + tên mới) — app ghép thành 1 dòng `cũ -> mới` khi cùng thư mục và đúng 1 tên còn tồn tại (tên còn tồn tại là tên mới); webhook chỉ gửi 1 lần theo tên mới. Không đủ chắc chắn thì giữ 2 dòng. |
| 0.11.2 | 2026-11-23 | Khung log (`#log`) có padding trên 8px để hàng log đầu tiên không sát thanh tabs (port từ kit, đã kiểm chứng trên demo). |
| 0.11.3 | 2026-11-23 | Padding trên của khung log tăng từ 8px lên 11px để hàng đầu cách thanh tabs 16px (user ngắm thấy 13px chưa đủ thoáng). |
| 0.11.4 | 2026-11-23 | Section Layout mới trong sidebar: 3 checkbox ẩn/hiện dải Stats, Toolbar, Tabs trên log (component dùng lại từ kit `Hairline.initVisibilityToggles`); bỏ chọn thì dải ẩn hẳn, log dãn ra, trạng thái từng dải lưu `file-watcher-strip-<id>`. Không có nút chevron trên các dải. |

## Tham chiếu

- Bản triển khai: `file-watcher/src/ui.html`
- File demo gốc: `~/workspace/user/files/hairline-ui-demo.html`
- Tài liệu File Watcher: `file-watcher/README.md` (mục Giao diện web)
- Harness kiểm tra UI: `/tmp/fw-ui-test/test.js` (tạm, viết lại khi mất)
