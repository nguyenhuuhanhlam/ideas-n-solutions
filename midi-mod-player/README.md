# MIDI & MOD Player

Ứng dụng web chơi file MIDI (.mid/.midi), MOD (ProTracker), MP3 và WAV
ngay trong
trình duyệt. Một file `index.html` duy nhất, vanilla JS + WebAudio,
không thư viện ngoài — mở trực tiếp bằng trình duyệt là dùng được,
file nhạc không rời khỏi máy.

## Giao diện

Phong cách FastTracker II: panel xám xanh viền bevel, màn hình LCD xanh lá,
scope từng kênh, pattern editor tô màu note/sample/effect như tracker xưa.

## Tính năng

- **Lazy load**: thêm file/thư mục Drive chỉ ghi tên vào playlist
  (thời lượng hiện `--:--`), bấm play bài nào mới tải + parse/decode
  bài đó; MP3/WAV chỉ giữ 1 bài đã decode trong RAM, bài cũ tự
  giải phóng buffer (play lại sẽ tải/decode lại).
- Kéo & thả / chọn nhiều file (.mid/.mod/.mp3/.wav) → playlist có tabs
  phân loại ALL / MIDI / MOD / MP3 / WAV kèm số lượng, phát liên tục,
  lặp playlist / lặp 1 bài;
  file trùng tên (không phân biệt hoa/thường) tự bỏ qua và báo số lượng
- **Playlist có sẵn cho khách**: phần Google Drive API tạm disable
  (`DRIVE_API_ENABLED=false`, ẩn nút GOOGLE DRIVE). App nạp sẵn 10 bài
  (8 MIDI + 2 MP3 nén 192k từ WAV) đóng gói trong `music/` cùng domain
  (không cần API key/đăng nhập), lazy theo bài. Thêm nhạc vào folder
  Drive thì cập nhật manifest `BUILTIN_TRACKS` + thư mục `music/`. Bật lại Drive API bằng cách đặt cờ thành `true`.
- **Google Drive** (đang disable): app tự nạp danh sách từ 2 thư mục mặc định
  **Midis** (`1syQiPzI9TTWwgPpH0DIeP7mNPyDaegyd`) + **Wavs**
  (`18PKlCdOYpnKKLVy4s3PtuHiGhLygT8xd`) mỗi lần mở trang, sau khi người
  dùng nhập API key lần đầu (key lưu localStorage). Nút GOOGLE DRIVE
  nạp thư mục khác nếu điền link, để trống = 2 thư mục mặc định.
  thư mục chia sẻ "Anyone with the link" + API key của người dùng
  (Drive API v3 `files.list` đệ quy thư mục con + `alt=media`, key lưu
  localStorage). Tạo key miễn phí ở Google Cloud Console: bật Drive API →
  Credentials → API key, nên giới hạn HTTP referrer theo domain của app.
  Thư mục riêng tư không dùng được cách này (cần OAuth/Google Picker).
- Tua (seek), bài trước/tiếp, âm lượng, phím tắt (Space, ←/→, N/P, L)
- Visualizer phổ tần số + scope từng kênh

## Engine

- **MIDI**: tự parse SMF format 0/1 (running status, tempo map, SMPTE),
  synth oscillator theo 16 họ nhạc cụ GM, trống kênh 10 (kick/snare/hat/tom…),
  pitch bend, sustain pedal, volume/pan/expression. Tua khôi phục trạng thái
  program/CC tại điểm tua.
- **MP3/WAV**: giải mã bằng WebAudio `decodeAudioData`, tua/pause/loop như
  MIDI/MOD, scope stereo L/R riêng; MP3 đọc tiêu đề + nghệ sĩ từ ID3.
- **MOD**: tự parse ProTracker 31 sample (kể cả MOD cổ 15 sample),
  4–32 kênh (M.K., 6CHN, 8CHN, xxCH…), phát sample 8-bit + loop,
  effects 0–F và E mở rộng (arpeggio, portamento, vibrato, tremolo,
  volume slide, jump/break, pattern loop/delay, retrigger, note cut/delay,
  sample offset, finetune…). Hiển thị pattern đang phát, highlight dòng hiện tại.
  Thời lượng tính bằng mô phỏng toàn bài (phát hiện điểm lặp B-jump).

Chưa hỗ trợ XM/S3M/IT (cần libopenmpt) — hiện chỉ MOD thuần.
