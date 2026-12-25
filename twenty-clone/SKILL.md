---
name: twenty-ui
description: Quy chuẩn UI/UX của bản dựng lại Twenty CRM (twenty-clone) — token màu/chữ, số đo layout, grid, sidebar thu nhỏ, button, chuyển động, các bẫy kỹ thuật và quy trình sửa → push → kiểm chứng live. Đọc trước khi sửa bất kỳ giao diện nào trong dự án này.
---

# Twenty UI — skill ghi chú

Bản dựng lại UI/UX workspace CRM của Twenty (twentyhq/twenty) bằng vanilla JS,
không build step. Live: https://nguyenhuuhanhlam.github.io/ideas-n-solutions/twenty-clone/
Phân tích repo gốc: `docs/ANALYSIS.md`. Chạy local: `python3 -m http.server 4173`.

## Kiến trúc — sửa ở đâu

- Mỗi feature một cặp `src/features/<tên>.js` + `<tên>.css`; CSS nạp trong `index.html`.
- UI sinh từ metadata: thêm/sửa object, field, cột ở `src/data/schema.js` — bảng,
  board, side panel, tìm kiếm tự có theo. Dữ liệu mẫu: `src/data/seed.js`.
- Màu/spacing/radius/theme sáng-tối: `src/styles/tokens.css` (biến `--t-*`).
- Component dùng chung (button, chip, tag, menu, toast): `src/styles/components.css`.
- Khung app (sidebar + pane): `src/styles/base.css`, `src/app/app.js`.
- State + localStorage (`twenty-clone-v1`): `src/core/store.js`. App render lại
  toàn bộ DOM sau mỗi `emit()` — xem mục Chuyển động để không làm mất animation.

## Cảm giác tổng thể (theo DESIGN.md của Twenty)

- Yên tĩnh, dày đặc, ưu tiên bàn phím — gần Notion hơn Salesforce.
- Font Inter, cỡ gốc 13px; chữ phụ 12px; nhãn nhóm 11px semibold.
- Lưới spacing 4px. Header chung cao 48px. Icon 16px (14px ở dòng dày), nét 1.6.
- Xám trung tính + một màu nhấn xanh `#4762d5`. Xanh chỉ cho hành động chính,
  focus, trạng thái chọn, giá trị vừa đổi; hover luôn là xám.
- Nền khung/sidebar xám bậc ba `#f1f1f1`; pane trang và side panel trắng;
  header bảng `#fcfcfc`. Chữ: chính `#333`, phụ `#666`, bậc ba `#999`, mờ `#b3b3b3`.
- Viền: nhạt `#f1f1f1`, vừa `#ebebeb`. Phẳng: chiều sâu từ bề mặt + viền 1px,
  bóng chỉ cho menu/dialog/toast nổi. Bo góc 4 / 8 / 12px và pill.
- Avatar người tròn, avatar công ty vuông. Giá trị enum = tag màu; tên record và
  quan hệ = chip; URL/email = chip viền.
- Copy sentence case, ngắn, cụ thể: "Create company", không "Create new company".

## Dark mode / Appearance (như Twenty)

- Vị trí: Settings → Experience → section **Appearance**. Ba ô radio có xem
  trước **Light / Dark / System settings** (mặc định System, theo hệ điều hành,
  nghe `prefers-color-scheme` đổi trực tiếp), ô chọn có check tròn xanh góc
  dưới phải. Ô xem trước cao 80px: nền gray4, viền gray5, khối nội dung gray1
  góc dưới phải chữ "Aa" 20px (hover lớn lên 61px/22px); System chia nửa
  Light/Dark. Không dùng công tắc bật/tắt.
- State là `colorScheme` ('Light'|'Dark'|'System'); `state.theme` là bản đã
  resolve light/dark cho CSS. Menu workspace và ⌘K đổi nhanh thì đặt
  colorScheme tường minh ngược với theme hiện tại.
- Màu dark chép từ design-tokens (thang gray Display P3): nền pane `#171717`,
  nền phụ `#1b1b1b`, khung/sidebar `#1d1d1d`, bậc bốn `#222`; chữ `#ebebeb` /
  `#b3b3b3` / `#818181` / `#666`; viền `#1d1d1d` / `#222` / `#484848`;
  hover trắng 5,9%. Xanh nhấn giữ nguyên cả hai chế độ.

## Layout

- Khung tràn viền (Twenty mới nhất, bước 2 ngày 2026-12-25): không pane nổi,
  sidebar/nội dung/side panel nền liền mạch ngăn bằng kẻ dọc mảnh
  (`border-left` 1px). Thế hệ cũ pane bo 12px margin 8px đã bỏ.
- Sidebar: workspace + nút thu; ô "Search or ask… ⌘K"; Workspace
  (Companies/People/Opportunities/Tasks/Notes/Dashboards, không đếm số);
  cây gập Automations (Workflows/Workflow Runs/Agents), Campaigns
  (Campaigns/Lists) có đường nối dọc mờ; đáy hàng icon Home/Chat/Settings.
- Header object: icon màu + tên; phải nút "+ Create" xanh, chuông, ⋮
  (Import nằm trong ⋮). Thanh view: "By Stage · N" ở board, "All X · N" ở
  bảng; Filter/Sort/Options chữ trần không icon.
- Side panel rộng 400px (bản gốc co giãn 320–600), tràn viền phải; header
  avatar + tên + mở rộng + X; tab Home/Timeline/Tasks/+2 More; section gập
  Deal/Relations/System; widget quan hệ có bút chì; thanh đáy ⋮ / trái tim /
  Send Email; sửa trường tự lưu khi rời ô (bước 3, 2026-12-25).
- Trang settings: chồng section gồm tiêu đề + mô tả một dòng + card/bảng;
  nút thêm/sửa nằm dưới thân section.

## Button — nhỏ theo Twenty (user đã xác nhận)

- Button chính: cao **28px**, padding ngang 10px, chữ 12.5px.
- Button nhỏ: 22px. Filter/Sort/Options (view-tool): **24px**.
- Mục sidebar, New chat, menu item, view picker: 28px. Icon button vuông 24px,
  bản lớn 28px. Đừng quay lại cỡ 32px — user thấy to hơn Twenty.
- Nhấn xuống: `transform: scale(.96)`.

## Grid (bảng record)

- Hàng 32px, header xám dính trên, hover xám, hàng chọn nền xanh rất nhạt,
  footer aggregate dính dưới, hàng "New record" cuối bảng.
- Cột checkbox rộng 44px, thụt trái 12px cho thẳng hàng tiêu đề trang.
- **Không có đường kẻ dọc bên phải cột checkbox** (Twenty không có). Bẫy:
  rule `table.records td` có specificity cao hơn `td.check-cell`, nên phải viết
  `table.records td.check-cell{border-right:0!important}` — viết yếu hơn thì
  CSS trông đúng mà line vẫn hiện (đã dính một lần, user chụp hình bắt được).

## Sidebar thu nhỏ — căn giữa

- Rộng 48px, khung tràn viền nên trục icon ở tâm 48px (x=24). Thế hệ pane
  nổi cũ vùng xám nhìn thấy là 56px nên trục từng phải ở x≈27.5 — không còn
  áp dụng từ bước 2 (2026-12-25).
- Cách làm hiện tại: header/footer xếp cột `align-items:center`, mỗi mục
  rộng 32px, cây con bỏ đường nối khi thu nhỏ, icon đáy xếp dọc.
- Kiểm chứng bằng đo pixel tâm icon trên ảnh chụp, đừng ước lượng bằng mắt
  trên ảnh toàn trang.

## Chuyển động

- Easing chung `cubic-bezier(.32,.72,0,1)`. Tôn trọng `prefers-reduced-motion`.
- Sidebar mở/thu: transition width 240↔48px trong 0.3s; nhãn mờ + trượt -6px
  hiện dần (delay 0.06s) khi mở.
- Click row: side panel trượt rộng 0→400px trong 0.32s; nội dung panel giữ
  `min-width: calc(var(--side-panel-width) - 2px)` để không bị bóp méo khi trượt.
  Đóng panel: thu hẹp dần rồi mới gỡ khỏi DOM. Đổi record khi panel đang mở:
  nội dung mờ/trượt 10px.
- Chuyển trang: nội dung mờ + nâng 8px, 0.26s — chỉ khi route thật sự đổi
  (so `routeKey`), không chạy lại khi render vì filter/gõ phím.
- Thẻ kanban hover nổi -2px + bóng; row khi nhấn đổi nền.
- Bẫy render lại toàn bộ: node mới không có trạng thái cũ nên transition không
  chạy, và thay node mỗi lần click gây **nháy chớp** (nhãn sidebar chạy lại
  animation mờ dần, bảng/panel vẽ lại, mất scroll). `src/app/app.js` vì vậy:
  (1) giữ kích thước cũ một frame rồi thả ra trong `requestAnimationFrame` kép
  để animation diễn ra; (2) **giữ nguyên node sidebar/main/panel khi khóa nội
  dung không đổi** (route, collapsed, theme, filter/sort/selected, hash dữ
  liệu) — click row chỉ panel đổi, sidebar và bảng không render lại;
  (3) animation nhãn sidebar chỉ chạy khi có class `expanding` (vừa mở rộng),
  không chạy mỗi lần render. Sửa `renderApp()` phải giữ cả ba cơ chế này.

## Bẫy kỹ thuật khi sửa và đẩy live

- **Cache Pages**: asset qua CDN `max-age=600`. `index.html` gắn `?v=YYYYMMDDx`
  cho mọi CSS/JS local — **mỗi lần sửa phải đổi version** (a→b→c…), không thì
  user vẫn thấy bản cũ và tưởng chưa sửa.
- **Workflow deploy ghép tay**: `.github/workflows/deploy-pages.yml` của
  ideas-n-solutions ghép `_site/` từ danh sách thư mục khai cứng. Thêm thư mục
  mới mà không thêm dòng `mkdir` + `cp -r` vào bước ghép thì live 404.
- **Đường push**: commit ở clone local → `git format-patch` → scp patch sang
  desktop-iua61p0 (`C:\Devs\`) → SSH chạy `git pull --ff-only; git am <patch>;
  git push` trong `C:\Devs\solo-repos\ideas-n-solutions` (khóa git riêng trên
  desktop; máy Muse không có credential GitHub). Helper:
  `~/workspace/ssh-run-ps-desktop.py`, scp kèm ProxyCommand
  `~/workspace/tailscale-ssh-proxy.py` và `UserKnownHostsFile=~/workspace/.ssh_known_hosts_desktop`.
  Desktop tắt SSH/Tailscale thì tunnel đóng kết nối — nhờ user bật, đừng đoán mò.
- File đang sửa dở trên desktop (`tiktoklive-events/settings.yaml`) để nguyên,
  chỉ commit đúng file của mình.
- Kiểm chứng live: chờ Actions xong hoặc curl trang live thấy `?v=` mới;
  kiểm chứng giao diện bằng screenshot headless Chromium, **cắt phóng to đúng
  vùng user chỉ** và đo pixel khi tranh cãi về căn lề/đường kẻ — ảnh toàn trang
  không nhìn ra vệt mờ 1px.
- Mắt user là tiêu chuẩn nghiệm thu; kiểm chứng kỹ thuật không thay thế.
  User chụp hình chỉ chỗ lệch thì tin hình, tìm gốc rễ (specificity, cache,
  trục căn) thay vì giải thích lại.

## Phạm vi hiện tại — chưa có, đừng hứa

Chưa có backend/auth thật, đồng bộ email/lịch, AI thật, workflow chạy thật,
Calendar view, import CSV thật (nút Import là demo toast), phân quyền.
Nút thuộc phần chưa làm hiện toast "(demo)".
