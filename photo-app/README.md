# Ảnh nhóm (photo-app)

Web app mobile-first: chụp ảnh up thẳng lên Cloudinary, cả nhóm cùng xem
trên mọi máy. Không backend — app tĩnh hoàn toàn.

UI dựng trên design system Astryx (`@astryxdesign/core` 0.7.16 + theme
Neutral) với icon Lucide: đăng nhập dùng Card + TextInput + Button,
thư viện dùng Heading/Text/IconButton, trạng thái rỗng dùng EmptyState,
lỗi dùng Banner, tải dùng Spinner, tiến trình up dùng ProgressBar,
trình xem ảnh dùng Lightbox (vuốt chuyển ảnh, pinch/double-tap zoom,
vuốt xuống để đóng). Lightbox được tách chunk riêng (lazy + tải trước
khi trình duyệt rảnh) để bundle ban đầu nhẹ cho mobile. Nền trình xem
giữ màu đen bằng cách ghi đè token `--color-overlay` trên dialog
(theme mặc định chỉ phủ đen 50%, nhìn xám). CSS riêng trong
`src/index.css` chỉ còn khung app, lưới ảnh, thanh nút dưới, khay
upload và chỉ báo kéo-làm-mới.

## Cách hoạt động

- **Up ảnh:** trực tiếp từ trình duyệt bằng upload preset unsigned
  (`photo_app`), gắn tag `photo_app`, vào folder `photo-app`.
- **Xem mọi máy:** đọc danh sách ảnh qua endpoint list JSON theo tag
  (`image/list/photo_app.json`, public — cần bật Resource list trong
  Console → Settings → Security).
- **Tiết kiệm credit bản free:** nén ảnh trước khi up (cạnh dài tối đa
  1600px, JPEG 82%), lưới dùng thumbnail 400px, ảnh xem tối đa 1600px,
  `f_auto,q_auto`.
- **Ảnh vừa up hiện ngay** dù list JSON còn cache ~60s (gộp tạm ở client).

## Tính năng

- Chụp bằng camera sau (`capture="environment"`) hoặc chọn nhiều ảnh.
- Tiến trình up từng ảnh (tối đa 3 ảnh song song), up lỗi có nút thử lại.
- Lưới ảnh mới nhất trước; kéo xuống để làm mới; quay lại app tự tải lại.
- Trình xem (Astryx Lightbox): vuốt trái/phải chuyển ảnh, vuốt xuống để
  đóng, pinch 2 ngón hoặc double-tap để phóng to, chú thích hiện ngày
  chụp + link "Mở ảnh gốc" + nút "Ẩn ảnh". Desktop: phím mũi tên, Esc,
  phím 0 thu nhỏ.
- Ẩn ảnh cho mọi máy (xem "Ẩn ảnh" dưới đây).
- PWA: thêm vào màn hình chính dùng như app (`manifest.webmanifest`).

## Ẩn ảnh

App tĩnh không xóa được ảnh trên Cloudinary (xóa cần chữ ký bằng API
secret, không được để trong code trình duyệt), nên danh sách ảnh ẩn lưu
ở Firestore (project `dev-lab-vm` dùng chung với TuTi), tài liệu
`photo_app_hidden/hidden` dạng `{ hidden: [public_id...] }`, đọc ghi qua
REST API thuần (`src/hidden.js`, không cần Firebase SDK). App lọc ảnh
ẩn khỏi lưới trên mọi máy; đọc Firestore lỗi (mất mạng) thì dùng cache
localStorage gần nhất. Ảnh gốc vẫn nằm trên Cloudinary, không sinh thêm
asset nào. Cần rule Firestore mở đọc/ghi cho collection
`photo_app_hidden` (nội dung chỉ là public_id của ảnh vốn đã public).

- **Ẩn:** trong trình xem, bấm "Ẩn ảnh" trong chú thích rồi xác nhận.
  Ảnh biến khỏi album trên mọi máy nhưng vẫn còn trên Cloudinary.
- **Xem ảnh đã ẩn:** nút "Ảnh đã ẩn (n)" dưới lưới — liệt kê ảnh đã ẩn
  kèm public_id của từng ảnh.
- **Bỏ ẩn:** bấm "Bỏ ẩn" ngay trong danh sách đó.
- **Xóa hẳn theo danh sách:** nút "Copy danh sách public_id" trong
  danh sách ảnh đã ẩn; việc xóa thật chạy bằng script Admin API
  `delete_resources` (tối đa 100 ID/lần gọi) với API secret giữ ngoài
  app — hoặc xóa từng ảnh trong Cloudinary Console theo public_id.
  Mục ẩn trỏ tới ảnh không còn trên Cloudinary thì tự vô hiệu.

## Đăng nhập tạm thời

App có màn hình đăng nhập trước khi vào xem/up ảnh, để chặn người lạ
tình cờ mở link trong thời gian kiểm tra. Tài khoản duy nhất cấu hình
trong `src/auth.js` (tên đăng nhập + hash SHA-256 của mật khẩu, không lưu
mật khẩu dạng text trong code); đăng nhập xong thì nhớ trong
localStorage, bấm nút đăng xuất ở header để thoát.

Lưu ý: đây không phải bảo mật thật — app là trang tĩnh, ai đọc code cũng
có thể qua được cổng này và gọi thẳng API Cloudinary. Khi cần bảo mật
thật thì phải có backend + đăng nhập phía server và chuyển sang upload
có chữ ký.

## Cấu hình

Đổi tài khoản Cloudinary trong `src/config.js` (`CLOUD_NAME`,
`UPLOAD_PRESET`, `TAG`). Không có secret trong code — preset unsigned và
cloud name đều là thông tin public.

## Chạy local / build

```sh
npm install
npm run dev      # http://localhost:5173
npm run build
```

Base `/ideas-n-solutions/photo-app/` nằm cố định trong `vite.config.js`
(không dựa vào flag `--base` khi build — flag qua `npm run` đã từng bị
rớt khiến build ra base `/` và app trắng trang). Deploy lên GitHub Pages
qua workflow ở root repo.

Kiểm chứng local: `~/workspace/photo-app-check/check.mjs` (Playwright +
Chromium headless shell, mock Cloudinary qua route interception) +
server tĩnh phục vụ `photo-app-check/site/` ở cổng 8901.
