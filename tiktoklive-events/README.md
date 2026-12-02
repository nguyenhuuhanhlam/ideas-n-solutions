# TikTokLive Events — Bắt events TikTok LIVE + frontend giám sát & webhook quà tặng

Chương trình Python dùng thư viện **TikTokLive 7.0.1** để kết nối tới một kênh TikTok đang LIVE,
bắt các event (quà tặng, comment, like, follow, share, số người xem, kết thúc live),
chuẩn hoá thành JSON, in ra màn hình và ghi vào file `logs/events.jsonl`.

Có 3 cách chạy:
- **Dòng lệnh** (`python main.py`) — bản giai đoạn 1, xem các mục dưới.
- **Giao diện web** (`python app.py`) — giai đoạn 2: frontend giám sát + quản lý webhook, xem mục "Giao diện web".
- **Không qua Euler** (`python page_capture.py`) — nghe event bằng cách mở trang live trong Chrome, xem mục "Chế độ không qua Euler (page capture)".

## Giao diện web — giám sát & webhook quà tặng

```bat
python app.py
```

Rồi mở **http://127.0.0.1:8765** (cổng/host đổi trong `settings.yaml` mục `server`).
Giao diện chỉ nghe ở localhost, không mở ra mạng ngoài.

Bố cục giao diện là **khung ứng dụng 3 cột, mỗi cột cuộn độc lập** (trang không cuộn chung):
cột trái = điều khiển nghe/dừng + cài đặt + thống kê + phát event giả; cột giữa = luồng
sự kiện trực tiếp trong khung riêng chiếm trọn chiều cao; cột phải = webhook lọc + bảng
định tuyến theo quà + lịch sử gửi. **Hai cột bên thu gọn được** bằng nút trên thanh tiêu đề
(hoặc bấm vào thanh ray dọc khi đã thu), cột giữa tự giãn ra, trạng thái thu/mở được nhớ
lại cho lần mở sau. Màn hình hẹp (≤1200px) tự xếp lại thành 1 cột.

Tính năng:

- **Giám sát:** trạng thái kết nối theo thời gian thực (chờ live / đang nghe / lỗi — lỗi 401 của Euler
  được dịch thành hướng dẫn điền API key), nút Bắt đầu/Dừng nghe, luồng sự kiện trực tiếp,
  thống kê (lượt quà, tổng kim cương, bình luận, số người xem mới nhất) và top người tặng quà.
  Có nút **Kiểm tra kênh**: cho biết ngay kênh có tồn tại không, **đang live hay không** (kèm
  tiêu đề buổi live nếu có) và đã có API key Euler chưa — tự kiểm tra khi mở trang và sau khi
  lưu cài đặt, bấm lại lúc nào cũng được (đầu đọc `GET /api/channel/check?unique_id=@kenh`).
  Luồng sự kiện có **thanh lọc hiển thị**: bật/tắt từng loại (quà, chat, like, follow, chia sẻ,
  vào phòng, người xem, hệ thống) và nút nhanh **"Chỉ quà + chat"** — chỉ lọc cái đang xem,
  không ảnh hưởng việc lưu trữ, thống kê hay webhook; lựa chọn được nhớ cho lần mở sau.
- **Cài đặt ngay trên web:** đổi kênh `@unique_id`, điền API key Euler (lưu vào `.env`, không hiển thị lại).
  Bật/tắt từng loại event vẫn sửa trong `settings.yaml` mục `events`.
- **Webhook cho sự kiện tặng quà:** thêm/sửa/xoá/bật-tắt webhook với các bộ lọc:
  tổng kim cương tối thiểu, tên quà chứa chữ. Mỗi webhook chọn POST/PUT, thêm headers tuỳ ý,
  và secret để ký **HMAC-SHA256** (header `X-Signature: sha256=...`) nếu phía nhận cần kiểm chứng.
  Gửi qua hàng đợi riêng (không nghẽn luồng nghe live), **tự thử lại 3 lần** khi lỗi,
  mọi lần gửi đều ghi vào **lịch sử gửi** (thành công/thất bại, mã HTTP, số lần thử).
- **Định tuyến theo từng món quà:** bảng riêng, mỗi món quà một URL webhook của chính nó —
  khớp theo **Gift ID** (ổn định) hoặc **tên quà** (không phân biệt hoa thường). Quà chưa có
  dòng riêng rơi về dòng **Mặc định** (nếu đặt). Phía trên bảng có danh sách **"Quà đã thấy"**
  (từ các event đã lưu) để bấm chọn nhanh tên + ID khi tạo dòng. Lớp định tuyến chạy **song song**
  với webhook lọc ở trên; payload gửi đi có thêm khối `route` (id, gift_id, gift_name),
  và lịch sử gửi ghi rõ mỗi lần gửi thuộc lớp nào. Đã kiểm chứng (2026-11-30): Rose khớp dòng
  Rose theo cả tên lẫn ID 5655, Galaxy đi đúng URL Galaxy, quà lạ "Comet" rơi về Mặc định,
  webhook lọc vẫn nhận đủ mọi quà; DB `data.db` của bản trước được tự nâng cấp tại chỗ,
  dữ liệu cũ giữ nguyên.
- **Kiểm tra không cần live:** nút "Gửi thử" trên từng webhook và ô "Phát event quà giả"
  (tự đặt người gửi, tên quà, kim cương, số lượng) — event giả đi qua đúng đường ống thật:
  lọc → hàng đợi → gọi webhook → ghi lịch sử.

Payload webhook nhận được chính là JSON sự kiện đã chuẩn hoá, kèm khối `webhook`:

```json
{
  "event": "gift", "timestamp": "2026-11-30T10:31:16+07:00", "streamer": "@kenh",
  "user": {"unique_id": "fan123", "nickname": "Minh Anh"},
  "gift": {"id": 5655, "name": "Rose", "count": 5, "diamond_each": 1, "diamond_total": 5, "streaking": false},
  "webhook": {"id": 1, "name": "n8n xu ly qua"}
}
```

Dữ liệu web (webhook, lịch sử gửi, sự kiện đã lưu) nằm trong file SQLite `data.db`
cạnh chương trình — xoá file này là làm mới toàn bộ (trừ `settings.yaml` và `.env`).

Đã kiểm chứng đầu-cuối (2026-11-30, bằng receiver giả tại máy này): bộ lọc kim cương
hoạt động đúng (webhook ≥500💎 chỉ nhận Galaxy 1000💎, không nhận Rose 5💎), chữ ký HMAC
được gửi kèm khi có secret, webhook chết được thử lại đúng 3 lần và ghi lịch sử thất bại,
luồng trực tiếp SSE đẩy event lên giao diện ngay khi phát event giả.

### Tự động cảm ơn khi có quà (reply vào chat của phòng)

Thẻ **"Tự động cảm ơn khi có quà"** (cột trái): khi bật, mỗi event quà (đã chốt streak,
đủ ngưỡng kim cương) sẽ được bot đăng một tin nhắn cảm ơn **thẳng vào khung chat của
phòng** bằng hàm `send_room_chat` của TikTokLive.

- Cần **session của một tài khoản TikTok**: cookie `sessionid` + `tt-target-idc` lấy từ
  trình duyệt đang đăng nhập tài khoản đó (F12 → Application → Cookies → tiktok.com),
  nhập trong giao diện — chỉ lưu vào `.env` (`TIKTOK_SESSION_ID`, `TIKTOK_TT_TARGET_IDC`),
  API không bao giờ trả lại giá trị. Session tương đương khoá đăng nhập: không chia sẻ.
- **Nên dùng tài khoản phụ/bot riêng**, không dùng tài khoản chính của kênh. Tài khoản
  phải chat được trong phòng (phòng followers-only thì phải follow trước).
- Lưu session xong phải **Dừng → Bắt đầu nghe lại** (session nạp lúc tạo client).
- Chống spam có sẵn: hàng đợi tối đa 5 tin, **giãn cách giữa 2 tin** và **giãn cách theo
  từng người tặng** cấu hình được, tin tối đa 150 ký tự, lịch sử gửi (thành công/thất bại
  + phản hồi của TikTok) hiển thị ngay trong thẻ. Gửi quá dày có thể bị TikTok hạn chế
  hoặc khoá tài khoản — giữ giãn cách mặc định (15 giây / 60 giây mỗi người) cho an toàn.
- Mẫu câu mặc định: `Cảm ơn @{unique_id} ({nickname}) đã tặng {count}x {gift} — {diamonds} kim cương!`
  Các biến: `{unique_id}`, `{nickname}`, `{gift}`, `{count}`, `{diamonds}`.
- Tin nhắn đi qua endpoint chat của Euler bằng API key của bạn — nếu gửi thử báo lỗi từ
  phía Euler thì có thể gói key hiện tại không gồm quyền gửi chat.
- Đã kiểm chứng bằng client giả (2026-11-30): render mẫu câu đúng, giãn cách 2 giây giữa
  2 tin được tôn trọng, người tặng 2 lần trong 60 giây chỉ được cảm ơn 1 lần, chưa có
  session thì bỏ qua lặng lẽ, tin >150 ký tự bị chặn trước khi gửi. Gửi thật vào phòng
  live cần session tài khoản thật của bạn nên chưa kiểm chứng tại máy này.

## Yêu cầu

- Python **3.10 trở lên** (đã kiểm chứng với 3.12)
- **API key Euler Stream (miễn phí)** — xem mục dưới, gần như bắt buộc

## Về API key Euler Stream (quan trọng)

TikTokLive cần Euler Stream "ký" kết nối WebSocket. Trên lý thuyết kết nối ẩn danh vẫn chạy được,
nhưng khi kiểm chứng thực tế ngày 2026-11-29, Euler **từ chối kết nối ẩn danh từ mạng máy chủ (lỗi 401:
"Anonymous access is not available from your network")**. Mạng nhà ở có thể khác, nhưng để chắc chắn chạy được:

1. Đăng ký tài khoản miễn phí tại https://www.eulerstream.com
2. Tạo API key trong Dashboard
3. Copy file `.env.example` thành `.env` và điền: `SIGN_API_KEY=<key của bạn>`

## Cài đặt (Windows)

```bat
cd tiktoklive-events
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
```

## Cấu hình

Sửa `settings.yaml`:

- `tiktok.unique_id`: kênh cần theo dõi, dạng `@username`
- `events.*`: bật/tắt từng loại event; riêng quà có `only_final_streak` (chống đếm trùng quà gửi liên tiếp)
  và `min_diamonds` (chỉ nhận quà từ mức kim cương nào)
- `output.file`: nơi ghi JSONL; `output.include_raw`: kèm dữ liệu thô của TikTok hay không
- `runtime`: chờ kênh live, tự kết nối lại

## Chạy

```bat
python main.py --simulate   :: phát event giả, kiểm tra pipeline mà không cần kênh live
python main.py --check      :: kiểm tra kênh trong settings có đang live không
python main.py              :: chạy thật — chờ kênh live rồi bắt event, Ctrl+C để dừng và xem tổng kết
```

Kết quả mẫu khi có quà:

```text
[23:20:01] 🎁 @fan123 (Minh Anh) gui 5x "Rose" — 5 💎 (tong cua nguoi nay: 5 💎)
```

Mỗi event cũng được ghi 1 dòng JSON vào `logs/events.jsonl`, ví dụ:

```json
{"event": "gift", "timestamp": "2026-11-29T23:20:01+07:00", "streamer": "@kenh", "user": {"unique_id": "fan123", "nickname": "Minh Anh"}, "gift": {"id": 5655, "name": "Rose", "count": 5, "diamond_each": 1, "diamond_total": 5, "streaking": false}}
```

## Chế độ không qua Euler (page capture)

```bat
python page_capture.py @kenh        :: nghe den khi phong tat live (hoac Ctrl+C)
python page_capture.py @kenh 120    :: nghe 120 giay roi tong ket
```

Cách hoạt động: chương trình mở trang live bằng **Chrome headless** — trang tự ký và tự
kết nối WebSocket như một khách xem bình thường — rồi nghe frame WebSocket của chính trang
qua giao thức CDP và giải mã protobuf bằng bộ proto của TikTokLive. Event đầu ra dùng chung
định dạng với `main.py` (cùng `EventSink`, cùng file `logs/events.jsonl`, cùng cấu hình
`events.*` và bộ lọc quà trong `settings.yaml`).

- **Không cần:** API key Euler, tài khoản TikTok, cookie/session.
- **Cần:** máy có Google Chrome (hoặc Chromium/Edge; chỉ đường dẫn khác thì đặt biến môi trường `CHROME_BIN`).
- Mỗi lần chạy dùng một profile Chrome tạm riêng, không đụng profile cá nhân.
- Payload event có thể bị nén gzip — bộ giải mã đã xử lý (bản spike đầu tiên mất event lặng lẽ vì điểm này).
- Độ ổn định phụ thuộc trang live phía TikTok: thỉnh thoảng trang headless không nối được
  WebSocket webcast ngay lần tải đầu, chương trình tự tải lại trang 1 lần sau 20 giây nếu chưa thấy frame nào.
- Chế độ này chỉ **nghe** — không gửi được tin chat (không có kết nối gửi như Euler).
- **Dùng trong giao diện web:** ở thẻ Điều khiển, chọn *Chế độ nghe = "Qua trang live (Chrome)"*
  rồi bấm Lưu cài đặt; sau đó Bắt đầu nghe như bình thường. Toàn bộ pipeline của `app.py`
  (lưu event, SSE, webhook theo bộ lọc, định tuyến theo quà, thống kê) chạy như chế độ Euler;
  riêng **tự động cảm ơn không hoạt động** ở chế độ này (giao diện có hiện cảnh báo ở thẻ reply).
  Nên bấm Bắt đầu nghe khi kênh đang live — chế độ trang không có cơ chế chờ live/kết nối lại
  như Euler. Đã kiểm chứng trên Windows 2026-12-02: app ở chế độ trang nối vào phòng đang live
  trong ~10 giây, event like thật + số người xem chảy vào đúng pipeline và cơ sở dữ liệu.

## Đã kiểm chứng (2026-11-29)

- ✅ Cài đặt TikTokLive 7.0.1, nạp `settings.yaml`, kiểm tra trạng thái live (`@tv_asahi_news` → đang live, `@tiktok` → không live)
- ✅ Chế độ `--simulate`: streak Rose x5 chỉ tính **một lần** với tổng đúng 5 kim cương (không đếm trùng 2+4+5), tổng kết top người tặng đúng
- ✅ Kết nối thật đi tới được bước ký của Euler và nhận diện đúng lỗi 401 khi thiếu API key, chương trình dừng và hướng dẫn thay vì lặp vô hạn
- ⏳ Bắt event thật từ một buổi live qua đường Euler: **chưa kiểm chứng** — cần API key Euler của bạn và một kênh đang live để thử trên máy của bạn

## Đã kiểm chứng (2026-12-02) — chế độ không qua Euler

Chạy `page_capture.py` trên máy Windows (IP dân cư), 3 phòng live công khai, mỗi phòng 75 giây:

- ✅ Phòng @kieuhoalatham.01: 86 frame `msg`, **0 lỗi giải mã** — nhận 38 like, 34 lượt cập nhật số người xem, 2 comment thật có nội dung; 2 event quà ở giữa combo bị bộ lọc `only_final_streak` bỏ qua đúng thiết kế.
- ✅ Phòng @hi.duyn08: 184 comment, 51 like, **1 event quà thật ghi xuống `logs/events.jsonl`** (`You're awesome`, 1 💎, người gửi @thanhdatt510), 36 lượt cập nhật người xem.
- ⚠️ 1 trong 3 phòng trang headless không nối được WebSocket webcast (chỉ nhận 1 frame) — đã thêm cơ chế tự tải lại trang sau 20 giây khi chưa có frame webcast.
- ✅ Hai sửa lỗi quan trọng rút ra từ đợt này: payload bị nén gzip phải giải nén trước khi parse, và trên Windows phải ép stdout sang UTF-8 (mặc định cp1252 làm chương trình chết ngay event đầu tiên có emoji).

## Giới hạn cần biết

- Chỉ nhận event **trong lúc chương trình đang chạy và đã kết nối**; quà gửi trước đó không lấy lại được.
- Đây là thư viện không chính thức (reverse-engineering) — TikTok đổi giao thức thì phải cập nhật thư viện.
- Số kim cương là giá niêm yết của quà, **không** phải số tiền host thực nhận.
