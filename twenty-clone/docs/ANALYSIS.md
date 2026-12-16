# Phân tích Twenty (github.com/twentyhq/twenty)

Bản phân tích tại commit `55b8be0aa5b0` trên `main`, ngày 2026-12-15.
Nguồn kiểm chứng: clone sparse của repo, `DESIGN.md` ở root, `packages/twenty-ui/design-tokens`,
`package.json` của `twenty-front` / `twenty-server`, ảnh README chính thức, docs.twenty.com.

## 1. Twenty là gì

CRM mã nguồn mở ("The open alternative to Salesforce, designed for AI"), lõi AGPL-3.0,
một số file Enterprise theo giấy phép thương mại. Điểm khác CRM truyền thống:
**mô hình dữ liệu tự định nghĩa** — object/field/view là metadata, UI sinh từ metadata đó,
nên thêm object mới thì table, kanban, trang chi tiết, search tự có theo.

## 2. Kiến trúc repo (monorepo Nx + Yarn 4, 21 package)

| Package | Vai trò |
|---|---|
| `twenty-front` | Web app React 19 + Vite, Apollo Client (GraphQL), Jotai (state), Linaria (CSS-in-JS), Lingui (i18n), react-data-grid, @dnd-kit, TipTap, Monaco, xyflow (workflow) |
| `twenty-server` | NestJS + GraphQL (Yoga) + TypeORM + PostgreSQL, Redis + BullMQ (queue), JWT/passport |
| `twenty-ui` | Design system: component, icon Tabler, design token Display P3 → CSS variable `--t-*` |
| `twenty-shared` | Type/util dùng chung front–server |
| `twenty-sdk`, `twenty-cli`, `create-twenty-app` | Xây app mở rộng (object/field/view/agent bằng code) |
| `twenty-docs`, `twenty-website`, `twenty-emails`, `twenty-zapier`, … | Docs, marketing, email, tích hợp |

`twenty-front/src/modules` có **74 module** theo chức năng (navigation, command-menu, side-panel,
object-record, views, settings, workflow, ai-chat, inbox, dashboards, spreadsheet-import…).
Trong `object-record` lại chia nhỏ: record-table, record-board, record-calendar, record-list,
record-show, record-field, record-filter, record-sort, record-selection, record-aggregate…
Đây chính là kiểu chia code bản clone này học theo.

## 3. Design system (từ DESIGN.md + design-tokens)

- **Cảm giác:** "calm, dense, keyboard-first", gần Notion hơn Salesforce. Mọi action đều là command tới được từ ⌘K.
- **Chữ:** Inter, root 13px (`font.size.md` = 1rem), phụ 12px, nhãn nhóm 11px semibold; DM Mono cho code/ID.
  Thứ bậc bằng weight + bậc xám, không bằng cỡ chữ/màu.
- **Màu:** xám trung tính + 1 accent xanh (`color.blue9` ≈ #4762d5). Blue chỉ nghĩa: action chính, focus,
  đang chọn, giá trị vừa đổi. Hover luôn xám. Nền: `background.tertiary` #f1f1f1 (khung app),
  `primary` trắng (pane), `secondary` #fcfcfc (header bảng). Chữ: primary #333, secondary #666,
  tertiary #999, light #b3b3b3. Viền light #f1f1f1 / medium #ebebeb.
- **Lưới 4px:** spacing = n×4. Header app 48px dùng chung cho sidebar/page/side-panel.
  Control cao 32px (input, button, menu row), nút nhỏ 24px, icon 16px (14px trong hàng dày), stroke 1.6.
- **Hình:** bo góc 4/8/12/16, squircle trên Chromium mới; avatar người tròn, công ty vuông; tag/chip pill.
  Phẳng: chiều sâu từ bề mặt + viền 1px, shadow chỉ cho lớp nổi (menu, dialog, toast).
- **Motion:** 0.075/0.15/0.3s, nhanh và êm, không bounce/flash; tôn trọng prefers-reduced-motion.
- **Copy:** sentence case, ngắn, đúng tên đối tượng ("Create company", không "Create new company").

## 4. Layout & UX cốt lõi

Bốn "landmark": **record index** (danh sách), **record page** (chi tiết), **settings**, trang độc lập.

- **Sidebar trái** trên nền xám: workspace switcher + search + nút thu gọn (48px khi thu),
  tab Home/Chat + New chat, Favorites, Workspace (object có icon màu riêng), Settings + user ở đáy.
  Kéo-thả sắp xếp, tạo folder, ẩn object, ghim favorite.
- **Page header 48px:** breadcrumb (icon tile + tên object) bên trái; command ghim + nút ⋮ (⌘K) bên phải.
  Một nút accent duy nhất cho action chính.
- **View bar:** chọn view ("All Companies · 12"), Filter / Sort / Options (cột), đổi kiểu view.
  Filter đang áp hiện thành chip xanh + nút "Update view".
- **Table kiểu spreadsheet:** checkbox 32px, header có icon field + nút +, cell tên là chip avatar,
  URL/email là chip viền, enum là tag màu, relation là chip, hàng hover xám, chọn = nền xanh nhạt,
  footer aggregate (Count/Sum), sửa inline, chọn nhiều → bulk action.
- **Kanban:** cột theo field select (stage) với tag màu + đếm + tổng tiền, card trắng viền,
  field hiện dạng dòng icon, kéo-thả đổi stage, "+ New" cuối cột. Opportunities mặc định là kanban.
- **Side panel phải 400px** (kéo 320–600): xem nhanh record không rời danh sách, field sửa tại chỗ,
  related records, timeline; đóng bằng nút collapse/Esc (không có nút X); "Open" sang trang đầy đủ.
  Tạo record, form, picker đều ở side panel — modal chỉ cho hỏi yes/no ngắn.
- **Record page:** identifier bar tách khỏi tabs; tabs + widget (fields, related, email, timeline,
  tasks, notes, files) cấu hình được theo từng object.
- **Command menu ⌘K / Ctrl+K, phím `/` để search:** mọi lệnh + tìm record xuyên object,
  điều hướng ↑↓, Enter chạy; thứ tự section: pinned → selection → object hiện tại → ask/find →
  create → workspace → go to → Ask AI.
- **Settings:** stack section (tiêu đề + mô tả 1 dòng + card/table), 16px trong section, 32px giữa section,
  nút thêm/sửa nằm dưới thân section. Nhóm: General, Members, Data model, Developers, Profile, Experience…
- **Object mặc định:** Companies, People, Opportunities, Tasks, Notes (+ Dashboards, Workflows, custom object).
  People thuộc Company; Opportunity gắn Company + point of contact + owner + stage + amount + close date.
- **View types:** Table, Kanban, Calendar, List — không giới hạn số view mỗi object.

## 5. Bản clone này dựng lại phần nào

Dựng lại **workspace CRM cốt lõi** đúng token/layout/UX ở trên, chạy thật (không phải ảnh tĩnh):
Companies/People/Tasks/Notes dạng table, Opportunities kanban kéo-thả (+ đổi sang table),
filter/sort/bật-tắt cột/export CSV, chọn nhiều + xóa hàng loạt, side panel xem/sửa/tạo record,
record page với tabs, command menu ⌘K + search record, settings 6 trang, dashboards, workflows,
dark mode, thu gọn sidebar, lưu thay đổi vào localStorage.

Chưa dựng (ngoài phạm vi 1 bản clone UI): backend NestJS/PostgreSQL, auth/workspace thật,
email/calendar sync, AI agent/chat thật, workflow engine, import CSV thật, phân quyền,
custom object editor đầy đủ. Các nút thuộc phần này hiện báo "(demo)" qua toast.

## 6. Vì sao không dùng React như bản gốc

Bản gốc là monorepo Nx 21 package, cần Node 26 + Yarn 4 + PostgreSQL + Redis để chạy.
Bản clone chọn **vanilla JS ES module, không build step**: mở là chạy, mỗi chức năng 1 file
JS + 1 file CSS, sửa đâu mở đúng file đó. Kiến trúc vẫn giữ nguyên tinh thần Twenty:
UI sinh từ schema metadata (`src/data/schema.js`) nên thêm object/field không phải viết màn mới.
