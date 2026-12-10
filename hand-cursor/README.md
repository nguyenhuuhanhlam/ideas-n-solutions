# hand-cursor

Prototype: điều khiển con trỏ Windows bằng bàn tay qua camera laptop, viết bằng Rust.

- Giơ tay trước camera, ngón hướng lên: con trỏ đi theo khớp ngón trỏ (đã làm mượt bằng One Euro filter).
- Chụm ngón cái + ngón trỏ: click trái. Giữ chụm không click lặp; mở rộng mới click tiếp được.
- `F8`: tạm dừng / chạy tiếp. `Ctrl+C`: thoát.

## Chạy thử

Chạy file `hand-cursor.exe` trong cửa sổ terminal, giữ `onnxruntime.dll` (và `onnxruntime_providers_shared.dll`) cùng thư mục với exe. Lần đầu Windows có thể hỏi quyền camera cho ứng dụng desktop (Settings > Privacy & security > Camera).

```
hand-cursor.exe [--camera N] [--speed F] [--no-click] [--dry-run]
```

- `--camera N`: chọn camera (mặc định 0)
- `--speed F`: hệ số hành trình tay (mặc định 1.0; lớn hơn = tay đi ít hơn)
- `--no-click`: chỉ di chuyển, chụm không click
- `--dry-run`: chỉ nhận diện và báo số liệu, không chạm vào con trỏ thật

Dòng trạng thái mỗi giây: fps, độ tin cậy, khoảng cách chụm (cm), vị trí con trỏ.
Chụm dưới 2,5 cm trong 2 khung hình liên tiếp thì click.

## Build

Cần hai file model trong `models\` (nhúng thẳng vào exe lúc build, exe chạy độc lập):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\download-models.ps1
cargo build --release
```

ONNX Runtime nạp lúc chạy từ `onnxruntime.dll` cạnh exe (crate `ort` dùng
`load-dynamic`, không tải thư viện lúc build). Lấy DLL bản 1.31.0 từ wheel
PyPI chính thức rồi chép `onnxruntime\capi\onnxruntime*.dll` cạnh exe:

```powershell
pip download onnxruntime==1.31.0 --only-binary=:all: --platform win_amd64 --python-version 312 --implementation cp --abi cp312 -d .
```

## Cấu trúc

| File | Việc |
|---|---|
| `src/main.rs` | vòng lặp chính: camera → nhận diện → con trỏ |
| `src/camera.rs` | mở camera qua nokhwa/Media Foundation, chọn định dạng 1280×720 |
| `src/hand.rs` | model palm detection + 21 điểm mốc bàn tay (MediaPipe, ONNX qua `ort`) |
| `src/steer.rs` | hộp hành trình tay → màn hình + One Euro filter |
| `src/pinch.rs` | nhận diện chụm ngón để click |
| `src/mouse.rs` | `SetCursorPos` + `SendInput` (Win32), màn hình ảo đa monitor, phím F8 |

## Nguồn gốc / giấy phép

- `src/hand.rs`, `src/steer.rs` và ngưỡng chụm ngón chuyển thể từ
  [touchless-mac](https://github.com/qualixar/touchless-mac) (MIT, © 2026 Varun Pratap Bhardwaj).
- Cách liệt kê định dạng camera chuyển thể từ
  [pinchflick-rs](https://github.com/themaainuser/PinchFlick-rs) (MIT, © 2026 themainuser).
- Model: bản chuyển đổi ONNX của OpenCV từ model MediaPipe của Google, Apache-2.0
  (xem `models/LICENSE-Apache-2.0.txt`); script tải kiểm chứng SHA256.
- Camera: `nokhwa` (Media Foundation trên Windows). Suy luận: `ort` (ONNX Runtime 1.31.0, nạp DLL lúc chạy).

## Giới hạn bản thử

- Chưa có cửa sổ xem trước camera; chỉ có dòng trạng thái trong terminal.
- Hộp hành trình tay là mặc định cố định, chỉnh bằng `--speed`; chưa hiệu chỉnh theo người.
- Chưa có click phải, kéo-thả, cuộn.
- Một số webcam qua Media Foundation có thể chỉ cấp ~15 fps với `nokhwa` gốc.
