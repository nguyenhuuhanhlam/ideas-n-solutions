# Worker nối Miu với Gemini — 0 đồng

Miu trả lời bằng model thật qua một Cloudflare Worker nhỏ giữ API key
ở phía server. Cả hai đầu đều gói miễn phí, không cần thẻ:

- **Cloudflare Workers**: 100.000 request/ngày.
- **Gemini Developer API free tier**: lấy key ở Google AI Studio,
  không cần billing. Hạn mức theo ngày tùy model/project (xem trong
  AI Studio > Rate limits); hết hạn mức thì app tự rơi về câu mẫu.

## Cách dựng

1. Lấy **Gemini API key**: vào https://aistudio.google.com/apikey
   → **Create API key** (dùng tài khoản Google sẵn có). Không bật billing.
2. Tạo **Cloudflare Worker**: https://dash.cloudflare.com →
   **Workers & Pages** → **Create** → **Create Worker** → đặt tên
   ví dụ `miu-chat` → **Deploy**.
3. **Edit code**: xóa code mẫu, dán toàn bộ `worker.js` cùng thư mục
   này vào → **Deploy**.
4. **Settings → Variables and Secrets**, thêm:
   - `GEMINI_API_KEY` (Secret): key ở bước 1.
   - `RELAY_TOKEN` (Secret): chuỗi bí mật tự chọn — mật khẩu để người
     lạ không dùng ké hạn mức của bạn.
   - `ANAM_API_KEY` (Secret): key tạo trong Anam Lab (mục API keys) —
     cho nút **Gọi video với Miu**. Chỉ dán vào secret ở Cloudflare,
     không gửi qua chat, không để trong code frontend.
   - `ANAM_PERSONA_ID` (tùy chọn): mặc định persona Miu
     `36c3d701-31d5-4efd-9c21-a59a6f183f19` (avatar mẫu 3, 20 tuổi).
   - `GEMINI_MODEL` (tùy chọn): mặc định `gemini-3.5-flash-lite`.
     Nếu AI Studio của bạn không còn model này, đổi sang model Flash
     / Flash-Lite đang hiện trong danh sách của bạn.
5. Copy địa chỉ Worker (`https://miu-chat.<tên>.workers.dev`), mở app
   Miu → mục **Kết nối AI** ở dưới khung chat → dán địa chỉ + token.

Cùng tài khoản Cloudflare này dùng luôn cho relay Edge-TTS của
ChineseRead (một Worker riêng, xem `chinese-read/relay/`).

## Giao thức

`POST /` + `Authorization: Bearer <RELAY_TOKEN>`:

```json
{ "message": "Chào Miu", "history": [{ "role": "user", "text": "..." }, { "role": "miu", "text": "..." }] }
```

Trả về `{ "text": "...", "emotion": "happy" }` với emotion thuộc
17 biểu cảm của app. Worker chỉ nhận Origin của trang GitHub Pages
(đổi bằng biến `ALLOWED_ORIGIN`), giới hạn 20 tin/phút/IP và
500 ký tự/tin để bảo vệ hạn mức free.

`POST /anam-session` + cùng `Authorization: Bearer <RELAY_TOKEN>`:
Worker đổi `ANAM_API_KEY` lấy session token Anam (hạn 1 giờ) cho persona
Miu và trả `{ "sessionToken": "..." }`; giới hạn 12 phiên/giờ/IP.
App dùng token đó với `@anam-ai/js-sdk` để stream video cuộc gọi.

Lưu ý: nội dung gửi lên free tier có thể được Google dùng để cải thiện
model theo điều khoản của họ — đừng nhắn thông tin nhạy cảm cho Miu.
