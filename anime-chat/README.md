# Miu — Anime Chat (prototype)

Prototype giao diện app chat với nhân vật nữ anime **Miu** (20 tuổi, tóc nâu dài,
áo len kem, nơ trắng). Nối model thật qua **Cloudflare Worker + Gemini free
tier** (0 đồng, xem `worker/README.md`): nhập địa chỉ Worker + token ở mục
**Kết nối AI** dưới khung chat, Miu trả lời kèm biểu cảm thuộc 17 giá trị và
nhớ 10 lượt gần nhất. Chưa nhập Worker, hoặc Worker lỗi/hết hạn mức miễn phí,
thì tự rơi về câu mẫu theo từ khóa (`mockReply` trong `app.js`).

Live: https://nguyenhuuhanhlam.github.io/ideas-n-solutions/anime-chat/

## Miu đọc câu trả lời (Anam, không cần micro)

Ảnh chính trên sân khấu là người mẫu Miu 20 tuổi (mẫu 3). Nút
**Bật Miu nói** mở phiên WebRTC với avatar Anam ở chế độ tắt micro
(`disableInputAudio`): người dùng vẫn chat text như cũ, mỗi câu trả lời
(Gemini hoặc câu mẫu) được gửi qua `client.talk()` để nhân vật đọc
thành tiếng kèm khớp miệng/biểu cảm tạo sinh theo thời gian thực. API key Anam giữ ở
Worker (secret `ANAM_API_KEY`), app chỉ xin session token qua
`POST <worker>/anam-session` (xem `worker/README.md`). Gói Free Anam:
30 phút/tháng, 1 phiên đồng thời; app tự ngắt sau 10 phút/cuộc gọi.
Chat text vẫn qua Gemini như cũ.

## Biểu cảm (17, trưởng thành, thêm chút tinh nghịch)

- Gốc: `neutral` bình thường, `happy` vui, `shy` ngại ngùng, `surprised` ngạc nhiên
- Thêm: `thinking` suy nghĩ, `reading` đọc sách, `skeptical` hoài nghi,
  `waiting` chờ đợi, `sad` buồn, `pout` không hài lòng, `love` ấm áp,
  `sleepy` mệt, `hair` vuốt tóc
- Tinh nghịch: `tongue` thè lưỡi trêu, `wink` nháy mắt, `smirk` cười mỉm,
  `laugh` cười tươi
- Ảnh `assets/miu-<emotion>.webp` (640px). Sheet gốc ở `../anime-chat-source/`
  (`expression-sheet-1.webp`, `emotions-mature-sheet.webp`,
  `emotions-playful-sheet.webp`) — không deploy.

## Chớp mắt (mẫu: neutral)

Lớp `assets/miu-neutral-blink.webp` là vùng mắt nhắm cắt từ bản sửa của chính
ảnh neutral (căn khớp scale/offset, chỉ giữ 2 vùng mắt, mép feather), phủ lên
khi chớp: ngẫu nhiên mỗi 2,4–5,2 giây, khép 140ms, 15% chớp đôi. Hiện chỉ gắn
cho `neutral` làm mẫu; các biểu cảm khác làm tương tự sau khi duyệt.

## Idle

Không tương tác trong **15 giây**, Miu chuyển trạng thái trung gian điềm tĩnh
(suy nghĩ → đọc sách → chờ đợi → vuốt tóc → đọc sách → mệt), mỗi trạng thái
9 giây, kèm bong bóng suy nghĩ. Gõ phím/gửi tin/bấm biểu cảm thì thoát idle.
Demo nhanh: thêm `?idle=3` vào URL.

## Chạy thử

Mở `index.html` trực tiếp, hoặc phục vụ tĩnh:

```sh
python3 -m http.server 8000
# http://localhost:8000/anime-chat/
```

## Bước tiếp theo (nối API thật)

Thay `mockReply()` bằng lời gọi backend (giữ API key phía server, không để ở
frontend). Backend trả `{ text, emotion }` với `emotion` thuộc 17 trạng thái
trên; giao diện không cần sửa.
