# Miu — Anime Chat (prototype)

Prototype giao diện app chat với nhân vật nữ anime **Miu** (22 tuổi, tóc nâu dài,
áo len kem, nơ trắng). Chưa nối API: câu trả lời là mẫu theo từ khóa trong
`app.js` (`mockReply`), kèm đổi biểu cảm nhân vật.

## Biểu cảm

4 trạng thái, cắt từ 1 expression sheet để giữ cùng khuôn mặt/trang phục:

- `assets/miu-neutral.webp` — bình thường
- `assets/miu-happy.webp` — vui
- `assets/miu-shy.webp` — ngại ngùng
- `assets/miu-surprised.webp` — ngạc nhiên

## Chạy thử

Mở `index.html` trực tiếp, hoặc phục vụ tĩnh:

```sh
python3 -m http.server 8000
# http://localhost:8000/anime-chat/
```

## Bước tiếp theo (nối API thật)

Thay `mockReply()` bằng lời gọi backend (giữ API key phía server, không để ở
frontend). Backend trả `{ text, emotion }` với `emotion` thuộc
`neutral | happy | shy | surprised`; giao diện không cần sửa.
