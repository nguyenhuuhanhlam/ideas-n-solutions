"""Thu lai handshake ws_direct bang TLS fingerprint cua Chrome (curl_cffi impersonate)."""
import asyncio
import sys
import time
from urllib.parse import urlencode

import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from direct_ws_spike import get_ttwid, resolve_room_id, parse_msg, UA


async def main() -> int:
    unique_id = sys.argv[1].lstrip("@")
    seconds = int(sys.argv[2]) if len(sys.argv) > 2 else 45
    room_id = await resolve_room_id(unique_id)
    print("room_id =", room_id)
    ttwid = await get_ttwid()
    print("ttwid ok:", bool(ttwid))

    params = {
        "aid": 1988, "app_name": "tiktok_web", "browser_language": "en-US",
        "browser_name": "Mozilla", "browser_online": "true",
        "browser_platform": "Win32",
        "browser_version": "5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        "channel": "tiktok_web", "cookie_enabled": "true", "cursor": "",
        "device_platform": "web", "focus_state": "true", "from_page": "user",
        "history_comment_count": "5", "identity": "audience", "internal_ext": "",
        "is_fullscreen": "false", "is_page_visible": "true", "os": "windows",
        "priority_region": "", "referer": "", "region": "US",
        "resp_content_type": "protobuf", "room_id": room_id,
        "screen_height": 1080, "screen_width": 1920, "tz_name": "Asia/Bangkok",
        "version_code": 180800, "webcast_language": "en",
        "webcast_sdk_version": "1.3.0", "heartbeat_duration": 0,
        "sup_ws_ds_opt": 1, "is_draw": 0, "did_um": "",
    }
    url = ("wss://webcast-ws.tiktok.com/webcast/im/ws_proxy/ws_reuse_supplement/?"
           + urlencode(params))

    from curl_cffi.requests import AsyncSession
    from TikTokLive.proto import (WebcastPushFrame, ProtoMessageFetchResult,
                                  HeartBeatMessage, WebcastImEnterRoomMessage)

    counts: dict = {}
    async with AsyncSession(impersonate="chrome", verify=True) as s:
        ws = await s.ws_connect(url, headers={"User-Agent": UA,
                                              "Origin": "https://www.tiktok.com",
                                              "Cookie": f"ttwid={ttwid}"})
        print("DA KET NOI bang TLS Chrome!")
        enter = WebcastImEnterRoomMessage(
            room_id=room_id, room_tag="", live_id=12, identity="audience",
            cursor="", account_type=0, enter_unique_id=0,
            filter_welcome_msg="0", is_anchor_continue_keep_msg=False)
        await ws.send(bytes(WebcastPushFrame(
            payload_type="im_enter_room", payload_encoding="pb",
            payload=bytes(enter))))

        seq = 0

        async def heartbeat():
            nonlocal seq
            while True:
                await asyncio.sleep(10)
                seq += 1
                hb = HeartBeatMessage(room_id=room_id, send_packet_seq_id=seq)
                await ws.send(bytes(WebcastPushFrame(
                    payload_type="hb", payload_encoding="pb",
                    payload=bytes(hb), headers=[])))

        hb = asyncio.create_task(heartbeat())
        deadline = time.time() + seconds
        try:
            while time.time() < deadline:
                try:
                    _mode, raw = await asyncio.wait_for(ws.recv(), timeout=5)
                except asyncio.TimeoutError:
                    continue
                if isinstance(raw, str):
                    continue
                try:
                    frame = parse_msg(WebcastPushFrame, raw)
                except Exception:
                    counts["frame:unparsed"] = counts.get("frame:unparsed", 0) + 1
                    continue
                if frame.payload_type != "msg":
                    k = f"frame:{frame.payload_type}"
                    counts[k] = counts.get(k, 0) + 1
                    continue
                result = parse_msg(ProtoMessageFetchResult, frame.payload)
                for m in result.messages or []:
                    counts[m.method] = counts.get(m.method, 0) + 1
                if result.need_ack:
                    await ws.send(bytes(WebcastPushFrame(
                        payload_type="ack", payload_encoding="pb",
                        log_id=frame.log_id,
                        payload=(result.internal_ext or "-").encode())))
        finally:
            hb.cancel()
            await ws.close()

    print("=== Tong ket ===")
    for k, v in sorted(counts.items(), key=lambda kv: -kv[1]):
        print(f"  {k}: {v}")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
