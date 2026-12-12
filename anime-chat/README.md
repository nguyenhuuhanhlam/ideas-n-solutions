# Miu — Anime Chat (prototype)

Prototype giao diện app chat với nhân vật nữ anime **Miu** (22 tuổi, tóc nâu dài,
áo len kem, nơ trắng). Chưa nối API: câu trả lời là mẫu theo từ khóa trong
`app.js` (`mockReply`), kèm đổi biểu cảm nhân vật.

Live: https://nguyenhuuhanhlam.github.io/ideas-n-solutions/anime-chat/

## Biểu cảm (13) + chuyển động idle

Cắt từ các expression sheet để giữ cùng khuôn mặt/trang phục:

- Cảm xúc: `neutral` bình thường, `happy` vui, `shy` ngại ngùng,
  `surprised` ngạc nhiên, `sad` buồn, `pout` dỗi, `love` thích, `sleepy` buồn ngủ
- Trung gian (idle): `thinking` suy nghĩ, `reading` đọc sách,
  `skeptical` hoài nghi, `waiting` chờ đợi, `hair` vuốt tóc
- Chuyển động: thở/đung đưa nhẹ liên tục (CSS), chớp mắt ngẫu nhiên
  2,4–5 giây/lần qua lớp `miu-blink.webp` chỉ hiện dải quanh mắt

Ảnh: `assets/miu-<emotion>.webp`.

## Idle

Không có tương tác trong **15 giây**, Miu tự chuyển qua các biểu cảm trung gian
(suy nghĩ → đọc sách → hoài nghi → chờ đợi → đọc sách → buồn ngủ...), mỗi trạng
thái 9 giây, kèm bong bóng suy nghĩ. Người dùng gõ phím/gửi tin/bấm biểu cảm
thì thoát idle ngay. Demo nhanh: thêm `?idle=3` vào URL.

## Chạy thử

Mở `index.html` trực tiếp, hoặc phục vụ tĩnh:

```sh
python3 -m http.server 8000
# http://localhost:8000/anime-chat/
```

## Bước tiếp theo (nối API thật)

Thay `mockReply()` bằng lời gọi backend (giữ API key phía server, không để ở
frontend). Backend trả `{ text, emotion }` với `emotion` thuộc 13 trạng thái
trên; giao diện và cơ chế idle không cần sửa.
