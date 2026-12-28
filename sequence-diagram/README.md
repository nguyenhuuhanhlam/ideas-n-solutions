# Sequence Diagram Prototype

Prototype editor biểu đồ tuần tự UML bằng React, TypeScript và SVG tự dựng.

## Chạy local

```powershell
npm install
npm run dev
```

Mở `http://127.0.0.1:5184`.

## Build

```powershell
npm run build
npm run preview
```

## Tính năng prototype

- Participant: actor, boundary, control, entity, database, external.
- Message: đồng bộ, bất đồng bộ, trả về, tạo/hủy đối tượng, self-message.
- Fragment: `alt`, `opt`, `loop`, `par`, `break`, nhánh `else`.
- Kéo participant theo chiều ngang và message theo chiều dọc để đổi thứ tự.
- Pan, zoom theo con trỏ, vừa khung, đánh số message.
- Inspector sửa participant/message/fragment.
- Undo/redo, nhân bản message, xóa bằng phím Delete.
- Tự lưu vào `localStorage`.
- Xuất SVG, PNG, JSON; mở lại JSON.

## Mô hình dữ liệu

`src/model.ts` chứa ba danh sách độc lập:

- `participants[]`
- `messages[]` — thứ tự trong mảng là thứ tự thời gian
- `fragments[]` — tham chiếu message bắt đầu/kết thúc

Layout không lưu tọa độ từng phần tử. Tọa độ được suy ra từ thứ tự participant và message, nên việc sắp xếp lại luôn cho bố cục nhất quán.
