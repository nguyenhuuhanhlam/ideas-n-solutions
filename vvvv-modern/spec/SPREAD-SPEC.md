# Spread Specification

Phiên bản: 0.1 — 2026-12-29
Trạng thái: bản thảo để implement. Mục đánh dấu **[QUYẾT ĐỊNH]** là lựa chọn của bản viết lại khi VVVV gốc/vvvv.js không rõ hoặc không nhất quán; mục **[CẦN KIỂM CHỨNG]** phải đối chiếu với VVVV beta thật trước khi khóa.
Bộ test đi kèm: `spread-test-cases.json` (mỗi case có `id` ổn định, không đổi id khi sửa kỳ vọng).

Ký hiệu: spread viết `[1, 2, 3]`, spread rỗng (NIL) viết `Ø`, số slice viết `count(s)`.

---

## 1. Mô hình dữ liệu

### 1.1 Spread

- Spread là dãy 1 chiều, có thứ tự, độ dài `count >= 0`. Phần tử gọi là **slice**.
- Spread **bất biến** từ góc nhìn của node: node không sửa spread của pin input, không giữ tham chiếu rồi sửa sau. Engine được phép dùng chung bộ nhớ (copy-on-write) nhưng không được để lộ aliasing như vvvv.js (pin nối nhau dùng chung một mảng).
- `Ø` (count = 0) khác `[0]`, khác `[""]`, khác `[false]`. Mọi tầng (engine, editor, serialize) phải giữ phân biệt này.
- Slice không có danh tính xuyên frame: slice `i` của frame này không phải thực thể của slice `i` frame trước (xem §7 về state).

### 1.2 Kiểu slice

| Kiểu | Biểu diễn | Ghi chú |
|---|---|---|
| `Value` | số thực 64-bit | boolean là Value: đúng khi `>= 0.5` |
| `String` | chuỗi Unicode | |
| `Color` | RGBA, mỗi kênh 0..1 | ngoài khoảng được phép, chỉ clamp khi hiển thị |
| `Vector2/3/4` | tuple số thực | |
| `Transform` | ma trận 4×4 | thứ tự nhân theo §9.3 |
| `Enum` | chuỗi thuộc tập khai báo | giá trị lạ giữ nguyên, node tự xử lý |
| Đối tượng (Texture, Geometry, Layer, …) | tham chiếu bất biến theo frame | so sánh theo danh tính |

Pin khai báo một kiểu slice. Không có pin `Generic` không kiểm tra như vvvv.js; node đa kiểu (vd GetSlice) khai báo **type parameter** và engine suy ra kiểu từ link.

### 1.3 Pin

Mỗi pin khai báo:

- `direction`: `input | output | config` (config = pin ẩn, chỉ sửa qua inspector, vd Input Count).
- `cardinality`: `spread` (mặc định) hoặc `single`.
  - Pin `single` chỉ đọc slice 0, bỏ qua phần còn lại.
  - Pin `single` nhận `Ø` thì dùng giá trị mặc định của pin, **không** gây NIL lan truyền. **[QUYẾT ĐỊNH]** — dùng cho pin Enable, Spread Count dạng single, v.v.
- `default`: spread mặc định khi chưa nối. Pin chưa nối không phải `Ø` trừ khi default là `Ø`.
- `optional`: pin spread optional nhận `Ø` thì coi như default, không gây NIL lan truyền.

---

## 2. Truy cập slice: modulo

Với `count(s) = n > 0`, truy cập index nguyên `i` luôn hợp lệ:

```
get(s, i) = s[ ((i mod n) + n) mod n ]
```

- Index âm đếm ngược từ cuối: `get([10,20,30], -1) = 30`. **[QUYẾT ĐỊNH]** vvvv.js vỡ ở index âm (JS `%` giữ dấu); bản mới chuẩn hóa.
- Index thực được làm tròn `round()` (nửa lên phía dương vô cực, như `Math.round`) trước khi modulo.
- `get(Ø, i)` không có giá trị; node không được gọi. Engine chặn bằng quy tắc NIL (§3) hoặc node tự kiểm tra nếu thuộc họ được miễn.

Không có lỗi index-out-of-bounds trong semantics này. Chế độ strict (nếu làm) chỉ thêm cảnh báo ở editor, không đổi kết quả chạy.

---

## 3. NIL lan truyền

Quy tắc mặc định (**auto-nil**): node họ `map`/`generate`/`select`/`sink` có bất kỳ input spread (không optional) nào là `Ø` thì **không evaluate**, mọi output là `Ø`.

Ngoại lệ theo họ node (§4) và node cụ thể:

- `reduce-bin` (spectral): input dữ liệu `Ø` không lan truyền, xử lý theo bin (§5.3). Pin Bin Size là `Ø` thì output `Ø`.
- Node cấu trúc: `Count` (`Ø → [0]`), `Cons` (`Ø` đóng góp rỗng), `AvoidNil`, `NIL`, `GetSpread` theo khai báo riêng.
- Pin `single` và pin `optional`: xem §1.3.

Node khai báo `nilPolicy: 'propagate' | 'handle'`; mặc định `propagate`. Engine thực thi, node không tự kiểm tra lại.

---

## 4. Họ node và slice count của output

Engine tính slice count, node chỉ viết logic. Năm họ:

### 4.1 `map`

- `outCount = max(count của mọi input spread không optional)`.
- Input ngắn hơn truy cập modulo (§2). Input count 1 là broadcast tự nhiên.
- Ví dụ: `[1,2,3] + [10,20] = [11,22,13]`.
- Mọi output cùng `outCount`, trừ output khai báo `single` (count 1).

### 4.2 `generate`

- `outCount` lấy từ pin count (single): `floor`, clamp `>= 0`. Count pin là `Ø` → dùng default của pin (§1.3); muốn NIL thì nối node NIL vào input dữ liệu.
- Input phụ (Width, Phase, Seed…) truy cập modulo theo từng slice output.
- Ví dụ: LinearSpread, RandomSpread, I (Spreads).
- Node random: cùng seed + cùng input → cùng output trong cùng một bản build. Không hứa trùng dãy số với VVVV gốc.

### 4.3 `reduce-bin` (spectral)

- Input dữ liệu được chia bin theo pin Bin Size (§5). `outCount = số bin`.
- Mỗi bin gộp thành một slice. Bin rỗng cho **phần tử trung hòa** của phép gộp: tổng 0, tích 1, AND 1, OR 0, trung bình 0 **[QUYẾT ĐỊNH]**, min/max/center/width của bin rỗng = 0 **[QUYẾT ĐỊNH]**.
- Ví dụ: tổng của `[1,2,3,4]` bin `[2]` = `[3,7]`; tổng của `Ø` bin `[-1]` = `[0]` (một bin rỗng); tổng của `Ø` bin `[2]` = `Ø` (0 bin).

### 4.4 `select`

- Pin Index (spread) lái output. Input dữ liệu chia bin trước, index chọn **bin**, output là nối phẳng các bin đã chọn theo thứ tự index.
- Index modulo theo số bin. Index là `Ø` → output `Ø`. Input là `Ø` hoặc 0 bin → output `Ø`. Chọn bin rỗng đóng góp không slice nào; chọn toàn bin rỗng → `Ø`.
- Ví dụ: GetSlice, GetSpread (index + count slice, wrap modulo).

### 4.5 `sink`

- Renderer, ghi file, gửi network: tiêu thụ `max(count)` phần tử, modulo như `map`, `Ø` ở input chính nghĩa là không làm gì (không vẽ).
- Sink không có output spread, hoặc output trạng thái `single`.

### 4.6 `stateful`

Node giữ state qua frame (FrameDelay, Queue, S+H, filter, Integral). Khai báo thêm họ nền (`map`/`generate`/…) và quy tắc state ở §7.

---

## 5. Bin và Bin Size

Bin là nhóm slice liên tiếp ảo. Dữ liệu vẫn phẳng; cấu trúc lồng chỉ tồn tại qua pin Bin Size đi kèm. Hàm duy nhất được phép diễn giải Bin Size là `normalizeBinSizes(count, binSizes) → number[]` (danh sách độ dài bin, tổng = count, trừ trường hợp bin rỗng cuối ở §5.2). Mọi node dùng chung hàm này.

Đầu vào `binSizes` là spread Value, từng phần tử làm tròn `round()` thành số nguyên.

### 5.1 Bin Size một phần tử

| binSizes | count | Kết quả | Ý nghĩa |
|---|---|---|---|
| `[s]`, s > 0 | 10, s=3 | `[3,3,3,1]` | chunk đều, bin cuối phần dư |
| `[-1]` | 10 | `[10]` | cả spread một bin |
| `[-k]`, k > 1 | 9, k=3 | `[3,3,3]` | chia thành k bin |
| `[-k]` không chia hết | 10, k=3 | `[4,3,3]` | **[QUYẾT ĐỊNH]** phần dư dồn vào các bin đầu, mỗi bin +1 |
| `[s]`, s > 0 | 0 | `[]` | 0 bin |
| `[-1]` | 0 | `[0]` | một bin rỗng — cơ sở của phần tử trung hòa §4.3 |
| `[-k]`, k > 1 | 0 | `[0,0,…]` k bin rỗng | **[QUYẾT ĐỊNH]** nhất quán với trên |
| `[0]` | 5 | `[5]` | **[QUYẾT ĐỊNH, CẦN KIỂM CHỨNG]** 0 không hợp lệ, coi như một bin; tránh vòng lặp vô hạn |
| `Ø` | bất kỳ | `Ø` (lỗi cấu trúc) | node output `Ø` |

### 5.2 Bin Size nhiều phần tử (spreaded)

- Mẫu bin size **lặp lại** cho tới khi tổng đạt count; bin cuối bị cắt ngắn cho vừa phần còn lại. Ví dụ count 10, `[2,3]` → `[2,3,2,3]`; count 4, `[2,3]` → `[2,2]`.
- Phần tử 0 là bin rỗng thật, giữ nguyên vị trí: count 3, `[2,0,1]` → `[2,0,1]`. Đây là cách biểu diễn slice trống trong cấu trúc lồng.
- Phần tử âm trong mẫu nhiều phần tử: độ dài bin = `round(count / |n|)`. Ví dụ count 6, `[3,1,-3]` → `[3,1,2]`.
- Mẫu toàn 0 (tổng mẫu = 0, nhiều phần tử): giữ nguyên mẫu làm danh sách bin, slice thừa không thuộc bin nào bị bỏ qua khi gộp/chọn. **[QUYẾT ĐỊNH]** — trường hợp suy biến, editor nên cảnh báo.
- Bin rỗng ở cuối mẫu lặp: quá trình lặp dừng ngay khi phần còn lại = 0 sau khi lấy một bin, kể cả bin 0 vừa lấy được giữ lại. Ví dụ count 5, `[0,2]` → `[0,2,0,2,0,1]`. **[QUYẾT ĐỊNH]**

### 5.3 Hệ quả cho spectral và select

- Số bin quyết định outCount của `reduce-bin` và miền modulo của index trong `select`.
- `Ø` + bin `[-1]` = 1 bin rỗng → 1 slice trung hòa. `Ø` + bin `[2]` = 0 bin → output `Ø`. Hai trường hợp này khác nhau và đều có test.

---

## 6. Node cấu trúc chuẩn

Semantics tối thiểu phải có ngay từ MVP; node khác suy ra từ các họ ở §4.

| Node | Semantics |
|---|---|
| `NIL (Spreads)` | Output `Ø` luôn |
| `AvoidNil` | Input `Ø` → output = pin Default; ngược lại qua nguyên vẹn, kể cả `[0]` |
| `Count (Spreads)` | `[count(input)]`, `Ø → [0]` |
| `Cons` | Nối phẳng các input theo thứ tự pin; input `Ø` đóng góp rỗng; tất cả `Ø` → `Ø` |
| `Reverse` | Đảo thứ tự; `Ø → Ø` |
| `Sort` | Sắp xếp tăng dần (Value); ổn định (stable) |
| `GetSlice` | Họ `select`, §4.4 |
| `SetSlice` | Họ `map` trên input chính; ghi đè tại index modulo; value truy cập modulo theo số lần ghi; index `Ø` → qua nguyên vẹn **[QUYẾT ĐỊNH]** |
| `InsertSlice` | Chèn value tại index (clamp 0..count, không modulo) **[CẦN KIỂM CHỨNG]** |
| `Zip` | Xen kẽ slice của các input theo `max(count)`, modulo từng input: `Zip([1,2,3],[10,20]) = [1,10,2,20,3,10]` **[QUYẾT ĐỊNH]** |
| `SwapDim` | Chuyển vị theo bin: input chia bin bởi Bin Size In, output đọc theo cột; Bin Size Out = số bin lặp lại. Ví dụ `[0,1,2,3,4,5]` bin `[2]` → `[0,2,4,1,3,5]`, bin out `[3,3]` |
| `Queue` | Stateful, §7 |
| `FrameDelay` | Stateful, §7; node duy nhất được phép tạo chu trình trong đồ thị |

---

## 7. State và frame

- Đồ thị evaluate mỗi frame theo thứ tự topological. Chu trình không qua FrameDelay là lỗi cấu trúc: editor báo, engine không chạy phần chu trình đó.
- State lưu theo **index slice**. Khi count tăng, state mới khởi tạo bằng giá trị init của node; count giảm, state thừa bị cắt. Không có cơ chế theo dõi danh tính slice.
- `FrameDelay`: output frame t = input frame t−1; frame đầu output = pin Initial. Input `Ø` được lưu và phát ra ở frame sau như mọi giá trị. FrameDelay miễn auto-nil.
- `Queue (capacity)`: mỗi frame đẩy slice đầu tiên của input vào đuôi hàng đợi **[CẦN KIỂM CHỨNG: VVVV gốc đẩy cả spread hay một slice]**, output là hàng đợi cũ→mới, tối đa capacity slice. Input `Ø` không đẩy gì.
- `S+H`: khi pin Set `>= 0.5` thì lấy mẫu input; ngược lại giữ output cũ. Frame đầu chưa lấy mẫu: output = Initial.
- `Differential`: output = input − input frame trước; frame đầu output 0 **[QUYẾT ĐỊNH]**.
- Bang: pin/output khai báo `bang` tự reset về 0 sau frame nó được set `>= 0.5`, trừ khi được set lại ở frame kế.
- Dirty: node chỉ evaluate khi input đổi giá trị, hoặc node khai báo `alwaysEvaluate` (thời gian, chuột, thiết bị). So sánh đổi: từng slice, `NaN` coi bằng `NaN`, `-0` bằng `0`, đối tượng so theo danh tính. Đổi count luôn là đổi.

---

## 8. Tương thích .v4p (phần liên quan Spread)

- Pin values trong XML: dạng mới `|v1|,|v2|`, escape `||` cho ký tự `|` trong chuỗi; dạng cũ (≤ beta26) tách bằng dấu phẩy. Parser chọn theo DOCTYPE version, không đoán theo nội dung.
- `slicecount="0"` hoặc không có `values` trên pin chưa nối: phân biệt `Ø` với default của node theo quy tắc: pin primitive có `values` thì lấy đúng các slice đó; không có `values` thì dùng default khai báo của node. **[CẦN KIỂM CHỨNG]** với patch beta thật có pin NIL tường minh.
- Chỉ pin primitive chưa nối và pin config mới lưu values; pin đang nối không lưu values (giá trị suy ra khi chạy).
- Tên node `"Tên (Category)"` tra cứu không phân biệt hoa thường, qua bảng alias cho node đã đổi tên/legacy và node EX9/DX9 → node hiện đại tương đương.
- Node không nhận diện được: placeholder giữ nguyên XML gốc, output `Ø`, export lại không mất dữ liệu.
- Tọa độ BOUNDS chia 15 ra pixel editor.

---

## 9. Quy ước phụ

### 9.1 Số
Value là double. Node chuyển đổi sang int (index, count, bin size) dùng `round()` trừ pin count của họ `generate` dùng `floor()`. Chia cho 0 cho `Infinity`/`NaN` theo IEEE, không chặn.

### 9.2 Boolean
Đúng khi `>= 0.5`. Node logic output đúng 0 hoặc 1.

### 9.3 Transform
Ma trận 4×4, vector cột, nhân `parent * child`. Node Transform In/Out nối chuỗi theo thứ tự đó. **[CẦN KIỂM CHỨNG]** chiều nhân so với VVVV gốc khi import patch cũ.

### 9.4 Hiệu năng (không phải semantics, nhưng ràng buộc thiết kế)
Spread Value/Vector/Color lưu TypedArray theo stride; `map` thuần số học được fuse thành một vòng lặp (hoặc một compute shader) thay vì evaluate từng node; spread map thẳng sang instance buffer khi render. Các tối ưu này không được đổi kết quả so với spec.

---

## 10. Câu hỏi mở

1. Queue đẩy một slice hay cả spread mỗi frame? Thứ tự output?
2. Bin Size `[0]` một phần tử trong VVVV beta thật cho kết quả gì?
3. InsertSlice index có modulo hay clamp?
4. Pin NIL tường minh trong .v4p phân biệt với pin dùng default bằng cách nào?
5. Chiều nhân transform và hệ tọa độ (VVVV gốc Y hướng lên, renderer Canvas Y hướng xuống) khi import.
6. Average/min/max của bin rỗng trong spectral gốc.

Các câu này khóa lại bằng test đối chiếu patch beta thật; khi khóa, cập nhật spec và thêm case vào `spread-test-cases.json` với id mới, không sửa id cũ.
