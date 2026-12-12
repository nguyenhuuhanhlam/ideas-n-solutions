# Miu — Anime Chat (prototype)

Prototype giao diện app chat với nhân vật nữ anime **Miu** (22 tuổi, tóc nâu dài,
áo len kem, nơ trắng). Chưa nối API: câu trả lời là mẫu theo từ khóa trong
`app.js` (`mockReply`), kèm đổi biểu cảm nhân vật.

Live: https://nguyenhuuhanhlam.github.io/ideas-n-solutions/anime-chat/

## Mini-rig (không đổi ảnh, không nháy hình)

Một nhân vật duy nhất tách part từ cùng một ảnh gốc, cảm xúc là parameter
nội suy liên tục trên Canvas (`miu-rig.js`, không thư viện, không license):

- Part trong `assets/rig/`: thân, đầu (mặt trống lấy da từ
  `../anime-chat-source/blank-face.webp`, tóc mai đã xóa khỏi base để không
  chồng hình), mắt (lòng trắng sạch + tròng riêng từng bên), tóc mai hai
  bên — cùng hệ tọa độ 640×640, sinh bằng
  `../anime-chat-source/build-rig-parts.py`. Mày/mũi/miệng vẽ nét trực tiếp
  trên Canvas theo parameter.
- Parameter: `eyeOpen, gazeX/Y, browY, browAngle, mouthForm, mouthOpen,
  cheek, headTilt, headY, hairPose, bookPose`. 13 preset cảm xúc nội suy
  mượt về đích; chớp mắt là mi thật khép (scaleY), tròng mắt nhìn theo
  chuột, tóc mai đung đưa bằng lò xo theo nghiêng đầu, thở liên tục.
- Toàn bộ thư mục deploy ~0,19MB.

## Idle

Không có tương tác trong **15 giây**, Miu tự chuyển qua các biểu cảm trung gian
(suy nghĩ → đọc sách → hoài nghi → chờ đợi → vuốt tóc → đọc sách → buồn ngủ...),
mỗi trạng thái 9 giây, kèm bong bóng suy nghĩ. Người dùng gõ phím/gửi tin/bấm
biểu cảm thì thoát idle ngay. Demo nhanh: thêm `?idle=3` vào URL.

## Chạy thử

Mở `index.html` trực tiếp, hoặc phục vụ tĩnh:

```sh
python3 -m http.server 8000
# http://localhost:8000/anime-chat/
```

## Bước tiếp theo (nối API thật)

Thay `mockReply()` bằng lời gọi backend (giữ API key phía server, không để ở
frontend). Backend trả `{ text, emotion }` với `emotion` thuộc 13 trạng thái;
giao diện, rig và cơ chế idle không cần sửa.
