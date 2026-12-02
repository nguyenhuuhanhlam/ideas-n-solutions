"""Ban thu nghiem (spike): bat events TikTok LIVE bang WebSocket TRUC TIEP (ws_direct),
khong qua Euler Stream / khong can chu ky X-Bogus.

Y tuong: dung endpoint WebSocket ma trinh phat web cua TikTok dang dung
(wss://webcast-ws.tiktok.com/webcast/im/ws_proxy/ws_reuse_supplement/) voi cookie
ttwid tu dang ky, giai ma frame protobuf bang bo proto cua TikTokLive.

Chay:  python devtools/direct_ws_spike.py <unique_id> [so_giay]
"""
import asyncio
import sys
import time
from urllib.parse import urlencode

import httpx
import websockets

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")


def parse_msg(cls, data: bytes):
    obj = cls()
    try:
        return obj.parse(data)
    except Exception:
        return cls.FromBytes(data)


async def get_ttwid() -> str:
    # Cach 1 (chuan): endpoint dang ky ttwid cua ByteDance - tra cookie qua Set-Cookie
    body = {"region": "sg", "aid": 1988, "needFid": False, "service": "www.tiktok.com",
            "migrate_info": {"ticket": "", "source": "node"},
            "cbUrlProtocol": "https", "union": True}
    try:
        async with httpx.AsyncClient(headers={"User-Agent": UA}, timeout=30) as c:
            await c.post("https://ttwid.bytedance.com/ttwid/union/register/", json=body)
            ttwid = c.cookies.get("ttwid") or ""
            if ttwid:
                return ttwid
    except Exception:
        pass
    # Cach 2 (du phong): mo trang chu TikTok
    async with httpx.AsyncClient(headers={"User-Agent": UA}, follow_redirects=True,
                                 timeout=30) as c:
        await c.get("https://www.tiktok.com/")
        return c.cookies.get("ttwid") or ""


async def resolve_room_id(unique_id: str) -> int:
    from TikTokLive import TikTokLiveClient
    client = TikTokLiveClient(unique_id=unique_id)
    web = client.web
    for meth in ("fetch_room_id_from_api", "fetch_room_id"):
        if hasattr(web, meth):
            rid = await getattr(web, meth)(unique_id)
            if rid:
                return int(rid)
    raise RuntimeError("Khong lay duoc room_id")


async def main() -> int:
    unique_id = sys.argv[1].lstrip("@")
    seconds = int(sys.argv[2]) if len(sys.argv) > 2 else 60

    room_id = await resolve_room_id(unique_id)
    print(f"room_id = {room_id}")
    ttwid = await get_ttwid()
    print(f"ttwid = {ttwid[:18]}... (len {len(ttwid)})")
    if not ttwid:
        print("Khong lay duoc ttwid")
        return 2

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
    headers = {"User-Agent": UA, "Origin": "https://www.tiktok.com",
               "Cookie": f"ttwid={ttwid}"}

    from TikTokLive.proto import (WebcastPushFrame, ProtoMessageFetchResult,
                                  HeartBeatMessage, WebcastImEnterRoomMessage,
                                  WebcastChatMessage, WebcastGiftMessage)

    counts: dict = {}
    samples: list = []
    seq = 0

    print("Dang ket noi WebSocket truc tiep...")
    async with websockets.connect(url, additional_headers=headers,
                                  ping_interval=None, max_size=2**24) as ws:
        print("DA KET NOI - gui im_enter_room")
        enter = WebcastImEnterRoomMessage(
            room_id=room_id, room_tag="", live_id=12, identity="audience",
            cursor="", account_type=0, enter_unique_id=0,
            filter_welcome_msg="0", is_anchor_continue_keep_msg=False)
        await ws.send(bytes(WebcastPushFrame(
            payload_type="im_enter_room", payload_encoding="pb",
            payload=bytes(enter))))

        async def heartbeat():
            nonlocal seq
            while True:
                await asyncio.sleep(10)
                seq += 1
                hb = HeartBeatMessage(room_id=room_id, send_packet_seq_id=seq)
                await ws.send(bytes(WebcastPushFrame(
                    payload_type="hb", payload_encoding="pb",
                    payload=bytes(hb), headers=[])))

        hb_task = asyncio.create_task(heartbeat())
        deadline = time.time() + seconds
        try:
            while time.time() < deadline:
                try:
                    raw = await asyncio.wait_for(ws.recv(), timeout=5)
                except asyncio.TimeoutError:
                    continue
                if isinstance(raw, str):
                    continue
                try:
                    frame = parse_msg(WebcastPushFrame, raw)
                except Exception as e:
                    print(" frame khong parse duoc:", e)
                    continue
                if frame.payload_type != "msg":
                    counts[f"frame:{frame.payload_type}"] = counts.get(f"frame:{frame.payload_type}", 0) + 1
                    continue
                try:
                    result = parse_msg(ProtoMessageFetchResult, frame.payload)
                except Exception as e:
                    print(" payload khong parse duoc:", e)
                    continue
                for m in result.messages or []:
                    method = getattr(m, "method", "?")
                    counts[method] = counts.get(method, 0) + 1
                    if len(samples) < 6 and method in ("WebcastChatMessage", "WebcastGiftMessage"):
                        try:
                            if method == "WebcastChatMessage":
                                cm = parse_msg(WebcastChatMessage, m.payload)
                                samples.append(f"CHAT @{cm.user.unique_id}: {cm.content}")
                            else:
                                gm = parse_msg(WebcastGiftMessage, m.payload)
                                gname = gm.gift_details.name if gm.gift_details else "?"
                                samples.append(f"GIFT @{gm.user.unique_id}: {gname} x{gm.combo_count or gm.repeat_count}")
                        except Exception:
                            pass
                if result.need_ack:
                    await ws.send(bytes(WebcastPushFrame(
                        payload_type="ack", payload_encoding="pb",
                        log_id=frame.log_id,
                        payload=(result.internal_ext or "-").encode())))
        finally:
            hb_task.cancel()

    print("\n=== Tong ket sau", seconds, "giay ===")
    for k, v in sorted(counts.items(), key=lambda kv: -kv[1]):
        print(f"  {k}: {v}")
    print("Mau noi dung:")
    for s in samples:
        print("  ", s)
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
