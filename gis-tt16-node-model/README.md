# GIS TT16 Node Model

Mô hình node tương tác diễn tả cấu trúc hồ sơ và cơ sở dữ liệu GIS quy hoạch
đô thị, nông thôn theo **Phụ lục II, Thông tư 16/2025/TT-BXD**.

## Nội dung mô hình

- Hồ sơ giấy pháp lý và hồ sơ điện tử `CSDL_<Tên đồ án>`.
- Ba thành phần `HoSoBASIC`, `HoSoScan`, `HoSoGIS`.
- Bốn CSDL địa lý: `NenDiaHinh`, `HienTrang`, `QuyHoach`, `MocGioi`.
- 29 nhóm dữ liệu chuyên đề và **149 lớp thực tế** trích từ bảng trong
  Phụ lục II: Hiện trạng 67, Quy hoạch 79, Mốc giới 3.
- Sáu trường thuộc tính tối thiểu, cấu trúc mã hồ sơ, mã đối tượng,
  nguyên tắc đặt tên, định dạng tệp và tệp trình bày tổng hợp.
- Giao diện sáng/tối: lần đầu theo hệ thống, sau đó nhớ lựa chọn của người dùng.
- Đường phụ thuộc có mũi tên chỉ hướng; canvas không vẽ node/mũi tên tham
  chiếu chéo màu vàng để tránh gây khó hiểu, quan hệ liên kết vẫn xem được
  trong panel chi tiết. Nút **Tách riêng node này** chỉ giữ node đang chọn và
  node con. Node cha không hiện nội dung, chỉ còn một node rỗng đại diện ở
  phía trái để biết vẫn có cấp trên. Nếu node đang chọn có hơn 5 node con,
  nhóm node con đóng mặc định thành một node đại diện và chỉ mở khi người
  dùng bấm vào.
- Khi bấm các tab trên header, mọi node cha có hơn 3 node con đều ở trạng
  thái đóng (trừ node gốc để còn đường vào mô hình); người dùng vẫn bấm nút
  `+N` để mở thủ công.
- **Ctrl+click trái** vào một node để vào ngay chế độ xem riêng node đó
  (trên macOS dùng Cmd+click).
- Nút **Toàn màn hình** ở góc trên phải mở riêng phần canvas toàn màn hình;
  bấm **Thu nhỏ** hoặc phím `Esc` để trở lại.
- Các node **Lớp dữ liệu** có nền màu vàng mờ 30% ở cả giao diện sáng và tối.
- Dot trạng thái trên node tạm để màu đen; sau này khi đọc cấu trúc thật,
  node đạt sẽ chuyển dot sang màu xanh.
- Các điểm mâu thuẫn hoặc chưa chốt được đánh dấu riêng, không tự sửa:
  154 lớp công bố so với 149 lớp đếm được; mã điều chỉnh tổng thể `0/1`;
  sheet `HoSo` ghi 19 cột nhưng liệt kê 20 tên cột; tiền tố mã hồ sơ trong
  tên tệp theo tài liệu minh họa.

Phần 3 của Phụ lục II ghi bảng lớp chi tiết là nội dung tham khảo cho địa
phương. `NenDiaHinh` không có danh sách lớp quy định trong bảng này;
`NenDiaHinh_L` trong mô hình được ghi rõ là lớp thực hành của app, không
phải lớp chuẩn trích từ thông tư.

## Dữ liệu

Danh mục lớp, nhóm và trường thuộc tính nằm ở `src/data/catalog.json`, trích
từ bảng tra cứu đã đối chiếu với Phụ lục II. Mô hình cấu trúc, quan hệ và
ghi chú nguồn nằm ở `src/model.js`.

## Chạy local

```bash
npm ci
npm run dev
```

Build production:

```bash
npm run build
```
