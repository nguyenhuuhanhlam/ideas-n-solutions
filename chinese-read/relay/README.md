# Relay Edge-TTS cho ChineseRead

Relay nhỏ chạy trên Cloudflare Workers (gói miễn phí, 100.000 request/ngày)
để app ChineseRead dùng giọng Edge-TTS và **vẫn đọc khi tắt màn hình**
trên iOS. App gửi chữ lên relay, relay gọi dịch vụ Read Aloud của
Microsoft Edge, nhận MP3 rồi trả về cho app phát bằng thẻ `<audio>`.

Vì sao cần relay: dịch vụ của Microsoft kiểm tra header kiểu trình duyệt
Edge, mà trang web thường không đặt được các header đó. Relay đứng giữa
làm việc này.

## Cách dựng (khoảng 5 phút, không cần thẻ)

1. Tạo tài khoản miễn phí tại https://dash.cloudflare.com (nếu chưa có).
2. Vào **Workers & Pages** → **Create** → **Create Worker** → đặt tên,
   ví dụ `chinese-read-tts` → **Deploy** (bản mặc định, sửa sau).
3. Bấm **Edit code**, xóa toàn bộ code mẫu, dán toàn bộ nội dung file
   `worker.js` cùng thư mục này vào → **Deploy**.
4. Vào **Settings** của Worker → **Variables and Secrets** → thêm biến:
   - Tên: `RELAY_TOKEN`
   - Giá trị: một chuỗi bí mật tự chọn (ví dụ một dãy ký tự dài ngẫu nhiên).
     Đây là mật khẩu để người lạ không dùng ké relay của bạn.
5. Copy địa chỉ Worker, dạng `https://chinese-read-tts.<tên>.workers.dev`.
6. Mở app ChineseRead → chọn nguồn giọng **Edge-TTS** → dán địa chỉ relay
   và token (cùng giá trị ở bước 4) → bấm **Kiểm tra relay**.
   Nghe được tiếng “你好” là xong.

## Giao thức

`POST /` với header `Authorization: Bearer <RELAY_TOKEN>` và body JSON:

```json
{ "text": "你好", "voice": "zh-CN-XiaoxiaoNeural" }
```

Trả về `audio/mpeg` (MP3 24kHz, 48kbps). Text tối đa 1.000 ký tự mỗi lần.

## Lưu ý

- Đây là giao diện **không chính thức** của Microsoft: miễn phí, không
  cần API key, nhưng không có cam kết ổn định. Microsoft đã vài lần đổi
  cách kiểm tra token; nếu relay bỗng trả lỗi 403 hàng loạt, đối chiếu
  hằng số `CHROMIUM_FULL_VERSION` và thuật toán token trong `worker.js`
  với bản mới nhất của thư viện https://github.com/rany2/edge-tts.
- App tự cache MP3 đã sinh vào máy, nên từ/câu đã đọc một lần sẽ đọc lại
  được cả khi mất mạng.
- Nếu relay lỗi hoặc mất mạng, app tự rơi về giọng trên máy.
