# Sign server tự host (carcabot/tiktok-signature)

Sign server giữ các "identity" khách của TikTok và **ký URL WebSocket**
(X-Bogus / X-Gnarly / msToken) để app nghe event LIVE **không qua Euler
Stream, không cần API key, không cần tài khoản TikTok**. Một sign server
ký cho tối đa 20 kênh; mỗi kênh là một kết nối WebSocket nhẹ riêng
(xem `../signer_client.py`).

Bản đã kiểm chứng (2026-12-02): commit
`28f16b3ad9bbec42beee4d15e24046a4205cf2f3` của
https://github.com/carcabot/tiktok-signature — soak 120 giây trên kênh
live thật: 88 frame, event thật (có quà), socket sống khỏe.

## Cài đặt (một lần)

Yêu cầu: Node.js ≥ 18 và git.

Windows (PowerShell, tại thư mục `tiktoklive-events`):

```powershell
.\sign-server\setup.ps1
```

Linux/macOS:

```bash
bash sign-server/setup.sh
```

Script sẽ clone carcabot vào `sign-server/carcabot/` (đã gitignore),
checkout đúng commit đã kiểm chứng, chạy `npm install` (tải kèm Chromium
cho Puppeteer, ~150 MB) và vá endpoint `/fetch` (xem mục dưới).

## Chạy

App tự khởi động sign server khi cần (kênh signer bắt đầu nghe mà
`/health` chưa sẵn sàng) và để nó chạy nền, log ở `signer-server.log`
cạnh `app.py`. Muốn chạy tay:

```bash
cd sign-server/carcabot
PORT=8080 node server.mjs
```

Kiểm tra: `GET http://127.0.0.1:8080/health` → `ready: true` và
`readyIdentities ≥ 1`. Đổi cổng/URL trong giao diện web mục
**Cài đặt chung → URL sign server tự host**.

## Lưu ý

- **Hồ sơ trình duyệt phải khớp**: carcabot trình diện identity dạng
  Safari/macOS nên `signer_client.py` dựng query socket + User-Agent
  theo đúng hồ sơ đó. Nếu thay sign server khác (hồ sơ Chrome/Windows)
  phải sửa hằng số `SIGNER_UA`/`BROWSER_VERSION` tương ứng.
- **Vá `/fetch`**: bản gốc đọc response của TikTok dạng text làm hỏng
  dữ liệu protobuf nhị phân; setup vá `server.mjs` để trả thêm trường
  `data_b64` (base64). Đường nghe hiện tại chỉ dùng `/signature` nên vá
  này là dự phòng cho việc gỡ lỗi, không ảnh hưởng việc nghe.
- **Chỉ nghe, không gửi chat**: tự reply cảm ơn không chạy ở chế độ
  signer (giống page capture) — muốn tự reply dùng kênh Euler.
- Khi TikTok đổi SDK ký, cập nhật carcabot lên bản mới (đổi commit ghim
  trong `setup.ps1`/`setup.sh`) rồi cài lại.
