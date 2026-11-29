# TikTokLive Events — Giai đoạn 1: Lấy events từ TikTok LIVE

Chương trình Python dùng thư viện **TikTokLive 7.0.1** để kết nối tới một kênh TikTok đang LIVE,
bắt các event (quà tặng, comment, like, follow, share, số người xem, kết thúc live),
chuẩn hoá thành JSON, in ra màn hình và ghi vào file `logs/events.jsonl`.

Giai đoạn này **chưa** gọi sang API/ứng dụng khác — đó là giai đoạn 2, sẽ gắn thêm tại `EventSink` trong `main.py`.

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

## Đã kiểm chứng (2026-11-29)

- ✅ Cài đặt TikTokLive 7.0.1, nạp `settings.yaml`, kiểm tra trạng thái live (`@tv_asahi_news` → đang live, `@tiktok` → không live)
- ✅ Chế độ `--simulate`: streak Rose x5 chỉ tính **một lần** với tổng đúng 5 kim cương (không đếm trùng 2+4+5), tổng kết top người tặng đúng
- ✅ Kết nối thật đi tới được bước ký của Euler và nhận diện đúng lỗi 401 khi thiếu API key, chương trình dừng và hướng dẫn thay vì lặp vô hạn
- ⏳ Bắt event thật từ một buổi live: **chưa kiểm chứng** — cần API key Euler của bạn và một kênh đang live để thử trên máy của bạn

## Giới hạn cần biết

- Chỉ nhận event **trong lúc chương trình đang chạy và đã kết nối**; quà gửi trước đó không lấy lại được.
- Đây là thư viện không chính thức (reverse-engineering) — TikTok đổi giao thức thì phải cập nhật thư viện.
- Số kim cương là giá niêm yết của quà, **không** phải số tiền host thực nhận.
