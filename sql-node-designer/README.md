# SQL Node Designer

Demo thiết kế schema SQL dạng node trên canvas: mỗi bảng là một node, mỗi field là một hàng
có điểm nối ở hai mép; kéo từ field khoá ngoại sang field đích để tạo quan hệ.

## Chạy

```bash
npm install
npm run dev     # http://127.0.0.1:5185
npm test        # test parse + export 3 dialect
npm run build   # base './' cố định trong vite.config.js
```

## Tính năng demo

- Thêm/xoá bảng (nút + Bảng hoặc nhấp đúp nền trống), thêm/xoá field, sửa inline tên bảng,
  tên/kiểu field, PK / NOT NULL / UNIQUE / tự tăng.
- Kéo nối field tạo quan hệ: field bắt đầu kéo là FK, nhãn N–1 / 1–1 tự suy
  (FK UNIQUE thì 1–1); cột đích không phải PK/UNIQUE bị đánh dấu cảnh báo vàng.
- Panel phải: thuộc tính quan hệ (ON DELETE / ON UPDATE), Import SQL, Export SQL.
- Import DDL MySQL / PostgreSQL / SQLite (parser node-sql-parser): CREATE TABLE,
  PK inline + PK ghép, UNIQUE, DEFAULT, AUTO_INCREMENT / SERIAL / IDENTITY / AUTOINCREMENT,
  FK trong bảng, REFERENCES inline, ALTER TABLE ADD FOREIGN KEY.
  Câu lệnh không hỗ trợ liệt kê thành cảnh báo, không bỏ lặng.
- Export SQL trực tiếp theo mô hình, chọn dialect, copy hoặc tải file .sql;
  bảng được tham chiếu tạo trước, FK khai dạng constraint, PK ghép khai cuối bảng.
- Tự lưu localStorage, undo/redo (Ctrl+Z / Ctrl+Shift+Z), sắp xếp tự động theo phụ thuộc FK.

## Ngoài phạm vi demo

Kết nối database thật, migration diff, FK ghép nhiều cột, enum, schema/namespace,
tự sinh bảng trung gian nhiều–nhiều, kéo đổi thứ tự field.
