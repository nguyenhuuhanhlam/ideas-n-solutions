# Đọc tiếng Hoa — ChineseRead (web)

Bản web Phase 1 của app iOS **ChineseReadDraft** (SwiftUI + AVSpeechSynthesizer +
SwiftData, `C:\Devs\solo-repos\ChineseReadDraft` trên desktop). Hai nguồn
giọng đọc, chọn ở đầu trang: **Web Speech API với giọng trên máy** (mặc
định, không cần server) hoặc **Edge-TTS qua relay** tự dựng trên Cloudflare
Workers (sinh MP3, phát bằng thẻ `<audio>` nên khóa màn hình vẫn đọc tiếp
trên iOS; xem `relay/README.md`).

## Chạy thử

Mở `index.html` trực tiếp, hoặc chạy server tĩnh trong thư mục này:

```sh
python3 -m http.server 8902
# mở http://127.0.0.1:8902/
```

Không cần build, không cần cài gì thêm. Dữ liệu thư viện lưu trong IndexedDB
của trình duyệt; cài đặt lưu trong localStorage.

## File

- `index.html` — khung 3 tab, hộp thoại lưu/đổi tên.
- `styles.css` — giao diện nhẹ kiểu Hairline, mobile-first, rộng tối đa 720px.
- `app.js` — toàn bộ logic (xem ánh xạ bên dưới).

## Ánh xạ Swift → web

| Swift (iOS) | Web (file này) |
|---|---|
| `ContentView` TabView 3 tab | 3 tab HTML: Từ vựng / Hội thoại / Thư viện |
| `SpeechManager` (Player) | `playerEngine` trong `app.js` |
| `DialogueManager` | `dialogueEngine` trong `app.js` |
| `AVSpeechSynthesizer` | `speechSynthesis` (Web Speech API) |
| SwiftData `WordList` / `DialogueList` | IndexedDB, store `lists` (một store, trường `type: "word" \| "dialogue"`) |
| `TextImportHelper.parseLines` | `parseLines()` — tách `\n`/`\r\n`/`\r`, trim, bỏ dòng trống |
| Font nhúng STKaiti/SIMKAI | **Không mang sang** (bản quyền + mỗi file ~12 MB); dùng Noto Sans SC qua Google Fonts |
| `AudioSessionManager` + `SilentAudioPlayer` | Không có tương đương trên web → dùng Wake Lock + Media Session (xem giới hạn) |

## Hành vi giữ nguyên từ Swift

- **Từ vựng:** xáo trộn không lặp trong một vòng, lặp mỗi từ 1/3/5 lần,
  tốc độ 0.3–0.6, nghỉ 2–15 giây, 1 giọng zh, Tạm dừng/Phát tiếp giữ đúng
  từ đang đọc dở và thứ tự đã xáo, Dừng, Tiếp.
- **Hội thoại:** giữ đúng thứ tự câu, 2 giọng xen kẽ câu lẻ/chẵn
  (voiceA = câu 1, 3, 5…; voiceB = câu 2, 4, 6…), lặp toàn bộ 1/3/5 lần,
  nhãn Người A / Người B theo câu đang đọc.
- **Thư viện:** nhóm theo `groupName` (mặc định “Chưa phân loại”), thu gọn/mở
  nhóm, lọc Tất cả / Từ vựng / Hội thoại, sao yêu thích, xóa, đổi tên mục,
  đổi tên nhóm hàng loạt, kéo-thả sắp xếp trong/nhóm khác (cập nhật
  `sortOrder` + `groupName`), bấm mục → sang đúng tab và nạp sẵn nội dung
  kèm giọng đã lưu.
- **Tốc độ:** thanh trượt hiển thị theo thang AV 0.3–0.6 như bản iOS,
  khi phát thì đổi sang thang web: `webRate = avRate × 1.6`
  (0.5 → 0.8, đúng như demo `doc-tieng-hoa.html` trước đó).
- **Giọng đọc:** lưu theo tên + ngôn ngữ (identifier của iOS không mang
  được sang máy khác). Khi mở lại, khớp đúng tên thì dùng, không thì giọng
  zh cùng ngôn ngữ, rồi giọng zh đầu tiên. Không có giọng zh trên máy thì
  vẫn phát được bằng giọng mặc định của trình duyệt, kèm ghi chú.
- **Pinyin (thêm mới so với bản Swift):** pinyin-pro 3.18.2 qua CDN +
  `Intl.Segmenter("zh")`, hiển thị pinyin trên từng ký tự (ruby), có nút
  ẩn/hiện. Mất mạng/CDN lỗi thì app vẫn chạy, chỉ thiếu chú thích pinyin.

## Khác biệt đã biết (so với bản iOS)

1. **Không đọc nền khi khóa màn hình.** Web không làm được trò
   `SilentAudioPlayer` của iOS. App xin Wake Lock trong lúc phát để màn hình
   không tắt, và đặt Media Session để hiện từ/câu đang đọc; nhưng khóa màn
   hình thì Web Speech vẫn dừng (đây là giới hạn của trình duyệt, đã chốt
   ở kế hoạch là chấp nhận ở Phase 1).
2. **Giọng theo máy.** Chất lượng giọng zh khác nhau từng máy/trình duyệt;
   trên Windows có thể không có sẵn giọng zh — cài thêm giọng tiếng Trung
   trong cài đặt hệ điều hành.
3. **Thứ tự trong nhóm thư viện:** bản Swift sắp mới nhất lên đầu; bản web
   sắp theo thứ tự tạo (cũ → mới) để kéo-thả sắp xếp được trực quan.
   `sortOrder` lúc tạo vẫn = `createdAt` như Swift; sau khi kéo-thả thì
   đổi thành vị trí trong nhóm.
4. **Không có trong Phase 1** (backlog của Swift, để giai đoạn sau):
   lặp toàn bộ danh sách, double-tap = next, import `.docx`, hiển thị nét chữ.

## Deploy (khi cần)

App là file tĩnh, thêm thư mục `chinese-read` vào bước ghép `_site/` trong
`.github/workflows/deploy-pages.yml` của repo `ideas-n-solutions` rồi thêm
link ở `index.html` gốc, giống các app tĩnh khác trong repo.

## Kiểm chứng

- `node --check app.js` đạt.
- Kiểm chứng bằng Playwright + Chromium headless shell
  (`/tmp/chinese-read-check.mjs`): **22/22 PASS** — 3 tab, `parseLines`,
  pinyin (ruby), chuyển tab, lưu/mở/đổi tên nhóm/yêu thích/xóa trong thư viện,
  kéo-thả đổi nhóm (`moveLibraryItem`), Phát/Tạm dừng giữ từ/Dừng, ánh xạ
  tốc độ 0.5 → 0.8. Pinyin thật kiểm chứng riêng bằng curl + node với
  pinyin-pro 3.18.2 ghim sẵn: `pinyin("你好") = ["nǐ", "hǎo"]`.
- **Chưa kiểm chứng được:** nghe giọng zh thật trên thiết bị (VM này không
  có giọng zh; headless shell cũng không phát tiếng), và tải CDN pinyin-pro /
  Google Fonts trong headless shell (VM chặn tunnel — trên máy thật có mạng
  thì tải được, đã kiểm chứng URL trả về 200 bằng curl).
