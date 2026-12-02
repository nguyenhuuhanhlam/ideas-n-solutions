"""Cong cu chan doan duong C (page capture): mo trang live bang Chrome headless,
nghe frame WebSocket cua chinh trang qua CDP va giai ma protobuf - trang tu ky
nen khong can Euler.

Ban dau la spike tu chua; nay dung chung PageCaptureListener + bo giai ma
(decode_push_frame, co giai nen gzip) cua page_capture.py o thu muc cha de
khong lech nhau giua ban chan doan va ban chay that.

Chay:  python devtools/direct_ws_cdp.py <unique_id> [so_giay]
"""
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from main import EventSink  # noqa: E402
from page_capture import PageCaptureListener  # noqa: E402

ALL_ON = {"events": {k: {"enabled": True} for k in
                     ("gift", "comment", "like", "follow", "share", "join",
                      "viewer_count")}}


async def main() -> int:
    unique_id = sys.argv[1].lstrip("@")
    seconds = int(sys.argv[2]) if len(sys.argv) > 2 else 60
    sink = EventSink(ALL_ON)
    listener = PageCaptureListener(unique_id, ALL_ON, sink)
    print("Da mo trang live, dang nghe frame WebSocket cua trang...")
    stats = await listener.run(seconds)
    print("=== Tong ket ===")
    print(f"  frame nhi phan: {stats['frames_binary']} "
          f"(webcast: {stats['frames_webcast']}, chua msg: {stats['frames_msg']}, "
          f"loi giai ma: {stats['decode_errors']})")
    for k, v in sorted(stats["by_type"].items(), key=lambda kv: -kv[1]):
        print(f"  frame:{k}: {v}")
    for k, v in sorted(stats["by_method"].items(), key=lambda kv: -kv[1]):
        print(f"  {k}: {v}")
    print(sink.summary())
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
