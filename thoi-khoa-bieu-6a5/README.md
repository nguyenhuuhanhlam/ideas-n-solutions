# Thời khóa biểu 6A5

App tĩnh phong cách Material UI (màu sáng), tối ưu di động: thời khóa biểu lớp 6A5, Trường THCS Lý Thường Kiệt
(phường Long Xuyên), giáo viên chủ nhiệm Huyên. Dữ liệu lấy từ cột 6A5 tô xanh
trong bảng thời khóa biểu của trường.

- Tự mở đúng ngày hôm nay (cuối tuần mở Thứ Hai), tab Thứ 2–6, vuốt trượt chuyển ngày (nội dung theo ngón tay).
- Tiết đôi cùng môn + giáo viên gộp thành một thẻ.
- Mục "Chuẩn bị cho ngày mai" liệt kê môn cần soạn cặp.
- Tự động đọc khi mở app/chuyển ngày (công tắc Tự động đọc, lưu lựa chọn; đang đọc hiện nút Dừng; trình duyệt chặn tự phát lần đầu thì hiện nút Đọc). Đọc "Thứ X có các môn: ..., nhắc lại..." bằng file audio tạo sẵn audio/day-*.mp3 (giọng vi-VN-HoaiMyNeural, Edge-TTS).
- Nút "Cả tuần" xem bảng tổng; in được (Ctrl+P chỉ in bảng tuần).
- Thêm vào màn hình chính điện thoại qua manifest (icon 6A5).

| Ngày | Tiết 1 | Tiết 2 | Tiết 3 | Tiết 4 | Tiết 5 | Cuối buổi |
|---|---|---|---|---|---|---|
| Thứ Hai | Văn-Chi | Sử-Kiều | Nhạc-Trang | Toán-Hà | — | HĐTN-Huyên |
| Thứ Ba | Tin-Trang | Anh-Ngọc | KHTN-Thùy | Toán-Hà | Toán-Hà | — |
| Thứ Tư | Văn-Chi | Văn-Chi | KHTN-Thảo | KHTN-Thảo | CN-Châu | — |
| Thứ Năm | KHTN-Tuyết | Toán-Hà | Anh-Ngọc | Anh-Ngọc | Sử-Kiều | — |
| Thứ Sáu | MT-Phương | GD-Thoa | Địa-Huyên | Văn-Chi | — | SHCN-Huyên |

Sửa lịch: sửa mảng `DAYS` trong `app.js`, tăng `?v=` trong `index.html`.
