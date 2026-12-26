# App Shell (Twenty UI)

App khung trống dựng trên UI của Twenty UI Platform: chỉ giữ đăng nhập và những gì
một bộ khung app cần có. Vanilla JS, không build step. Chưa có nghiệp vụ.

Live: https://nguyenhuuhanhlam.github.io/ideas-n-solutions/twenty-app-shell/

## Chạy local

```bash
cd twenty-app-shell
python3 -m http.server 4174
# mở http://localhost:4174
```

Tài khoản demo: `demo@app.local` / `demo1234` (có nút Fill in trên màn đăng nhập).

> Auth hiện tại là **demo local**: tài khoản cố định trong `src/core/auth.js`,
> phiên lưu trong storage trình duyệt. Không bảo mật, không dùng cho dữ liệu thật.

## Có sẵn trong khung

- **Đăng nhập**: validation, hiện/ẩn mật khẩu, Remember me (localStorage/sessionStorage),
  chặn vào app khi chưa đăng nhập, đăng xuất từ menu workspace hoặc ⌘K.
- **Sidebar** đúng Twenty: workspace + menu, ô "Search or ask… ⌘K", menu sinh từ
  `src/config.js` (kể cả cây gập), thu nhỏ 48px icon căn tâm, đáy Home/Settings.
  Màn hình nhỏ: sidebar thành drawer trượt + scrim.
- **Header trang** 48px, chuông, menu ⋮; **Home** trống và **Blank page** mẫu.
- **Side panel** generic 400px trượt như Twenty: `actions.openPanel({ title, bodyHtml })`.
- **Command menu** ⌘K (hoặc phím `/`): đi tới trang/Settings/Profile, mở panel,
  thu sidebar, đổi theme, log out. ⌘, mở Settings, Esc đóng panel/drawer.
- **Settings**: General (tên workspace, reset tùy chọn), Profile (tên, email),
  Experience (Appearance Light/Dark/System đúng ô xem trước của Twenty).
- **Routing** bằng hash (`#/home`, `#/blank`, `#/settings/profile`): refresh và
  nút Back hoạt động.
- Token/component/số đo chép nguyên từ Twenty UI Platform: Inter 13px, button 28px,
  xanh nhấn `#4762d5`, khung tràn viền, chuyển động chống nháy khi render.

## Đặt dữ liệu đặc thù lên khung

Khung sinh UI từ metadata như Twenty — nghiệp vụ sau này chỉ khai báo dữ liệu:

1. Khai báo object trong `src/data/schema.js` (có ví dụ mẫu trong file):
   tên, icon, màu và các trường (`name/text/number/money/date/tag/email/url/person/relation`).
2. Xong: sidebar tự có mục của object, trang bảng record (`#/object/<id>`) tự có
   header + Create + thanh view + bảng đúng kiểu Twenty, bấm hàng mở side panel
   sửa trường tự lưu, xóa record, command menu tự có Go to / Create.
3. Dữ liệu qua `src/core/repository.js` (CRUD generic, hiện lưu localStorage,
   record tự có `id/createdAt/updatedAt`). Có backend thật thì thay ruột file này,
   giữ nguyên chữ ký hàm — UI và schema không đổi.

Trang nghiệp vụ không theo dạng record (dashboard, biểu đồ, quy trình riêng)
thì thêm như module thường ở mục dưới, vẫn dùng chung sidebar/header/panel/token.

## Thêm module mới

1. Khai báo mục menu trong `src/config.js` (`NAV`), ví dụ
   `{ id: 'orders', label: 'Orders', icon: 'list', color: '#0091ff' }`.
2. Viết hàm render trang (copy `renderBlank` trong `src/features/pages.js`
   hoặc tạo file feature riêng kèm CSS, nạp CSS trong `index.html`).
3. Thêm một nhánh trong `renderMain()` của `src/app/app.js`.

Sidebar, command menu và routing tự có theo cấu hình.

## Nối auth thật

UI chỉ gọi `signIn / signOut / getSession` trong `src/core/auth.js`.
Thay ruột ba hàm này bằng Firebase Auth hoặc API riêng, giữ nguyên chữ ký hàm —
không phải sửa màn đăng nhập hay khung.

## Cấu trúc

```
index.html
src/config.js            tên app/workspace + khai báo menu
src/main.js              điểm vào
src/app/app.js           ghép khung, guard đăng nhập, phím tắt
src/core/auth.js         auth adapter (demo local)
src/core/store.js        state + tùy chọn + routing hash
src/core/dom.js, icons.js
src/data/schema.js       khai báo object/trường dữ liệu đặc thù (đang rỗng)
src/core/repository.js   CRUD generic cho record (localStorage, thay bằng API sau)
src/features/login.js, sidebar.js, pages.js, settings.js, record-page.js,
             side-panel.js, command-menu.js (+ CSS từng phần)
src/styles/tokens.css    màu/spacing/theme — đổi giao diện toàn app ở đây
src/styles/base.css, components.css
tests/shell-test.js      kiểm thử jsdom (NODE_PATH trỏ tới hl-test/node_modules)
```
