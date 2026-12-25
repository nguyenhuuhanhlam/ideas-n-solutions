# Twenty UI Platform — dựng lại UI/UX, code chia nhỏ theo chức năng

Phân tích repo gốc: [docs/ANALYSIS.md](docs/ANALYSIS.md). Quy chuẩn UI khi sửa giao diện: [SKILL.md](SKILL.md).
Bản này dựng lại workspace CRM cốt lõi của Twenty (commit main 2026-12-15) đúng design token,
layout và UX, chạy thật với dữ liệu mẫu, không cần build.

## Chạy

```bash
cd twenty-clone
python3 -m http.server 4173
# mở http://localhost:4173
```

Deep-link mở thẳng từng màn (tiện kiểm chứng):
`?object=opportunities` · `?object=companies&panel=companies:c5` · `?record=companies:c5` ·
`?page=settings&settings=data-model` · `?page=dashboards` · `?page=workflows` · `?cmd=1` · `?theme=dark`

Phím tắt: `Ctrl/⌘+K` command menu · `/` search · `Esc` đóng panel/menu · `⌘+Enter` lưu trong side panel.

## Cấu trúc code — sửa phần nào, mở file đó

```
index.html                  khung + nạp CSS theo từng feature
src/
  main.js                   điểm vào (3 dòng)
  app/app.js                ghép sidebar + main + side panel + command menu, phím tắt
  styles/
    tokens.css              màu/khoảng cách/bo góc — đổi theme toàn app ở đây
    base.css                app frame (sidebar + pane trắng)
    components.css          button, chip, tag, avatar, menu, toast, switch
  core/
    store.js                state + localStorage + actions (upsert/delete/navigate)
    dom.js                  helper DOM, menu thả xuống, toast
    icons.js                icon Tabler-style, stroke 1.6
    format.js               tiền/ngày/avatar/tag
  data/
    schema.js               ★ metadata object/field — thêm object/cột ở đây, UI tự sinh
    seed.js                 dữ liệu mẫu
  features/                 mỗi chức năng 1 cặp .js + .css
    sidebar.js/.css         workspace, Favorites, Workspace, Settings, user
    record-index.js/.css    page header + view bar + filter/sort/options
    record-table.js/.css    bảng, checkbox, aggregate footer, bulk bar, export CSV
    record-board.js/.css    kanban kéo-thả đổi stage
    cell.js                 render cell theo type của field
    side-panel.js/.css      xem/sửa/tạo record, related, timeline
    record-page.js/.css     trang chi tiết + tabs + widgets
    command-menu.js/.css    ⌘K + search record
    settings.js/.css        General/Profile/Members/Data model/Experience/Developers
    extras.js/.css          Dashboards + Workflows
```

## Cách sửa thường gặp

- **Thêm object mới** (vd Projects): thêm 1 entry vào `OBJECTS` trong `src/data/schema.js`
  + dữ liệu mẫu trong `src/data/seed.js`. Sidebar, table, filter, side panel, command menu tự có.
- **Thêm/đổi cột:** sửa `columns` của object trong `schema.js` (key, label, icon, type, width).
  Type có sẵn: `name, url, email, tag, relation, person, money, date, number, text`.
- **Đổi màu/font/bo góc:** `src/styles/tokens.css` (cả light + dark).
- **Đổi dữ liệu mẫu:** `src/data/seed.js`. Dữ liệu đã sửa trong app nằm ở localStorage
  (khóa `twenty-clone-v1`); xóa khóa đó hoặc bấm Settings → General → Reset để về seed.
- **Thêm màn mới:** tạo `src/features/<tên>.js` + `.css`, nạp CSS trong `index.html`,
  thêm 1 nhánh route trong `src/app/app.js` (`renderMain`).

## Phạm vi

Đã dựng: table/kanban/filter/sort/cột/export, chọn nhiều, side panel CRUD, record page,
command menu, settings, dashboards, workflows, dark mode — đều thao tác thật trên dữ liệu mẫu.
Chưa có backend/auth/email sync/AI thật (nút thuộc phần này báo "(demo)").
Chi tiết đối chiếu với bản gốc: [docs/ANALYSIS.md](docs/ANALYSIS.md) mục 5.
