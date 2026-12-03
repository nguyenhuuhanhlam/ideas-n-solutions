# signer_client.py - Che do nghe event TikTok LIVE qua sign server TU HOST
# (khong qua Euler Stream, khong can API key, khong can session dang nhap).
#
# Nen tang: carcabot/tiktok-signature chay local (Node + 1 Chromium,
# mac dinh http://127.0.0.1:8080) giu cac "identity" khach cua TikTok va
# KY duoc URL (X-Bogus / X-Gnarly / msToken) qua endpoint POST /signature.
#
# Cach nghe (da kiem chung 2026-12-02, soak 120s song khoe, event that):
#   Phong live nay dung che do wsDirect - trang tu dung URL WebSocket
#   wss://webcast-ws.tiktok.com/webcast/im/ws_proxy/ws_reuse_supplement/
#   roi ky bang registerWsSigner. Endpoint /webcast/im/fetch/ khong con la
#   duong chinh: no tra 200 voi 0 byte la BINH THUONG o che do nay.
#   Vay nen listener nay:
#     1. Dung query socket dung mau trinh phat (DirectSocketParams),
#     2. Nho signer ky (POST /signature) -> signed_url + cookie khach,
#     3. Noi WebSocket thang bang cookie khach (tat ping giao thuc cua
#        thu vien websockets - server khong tra pong, de mac dinh socket
#        se bi cat o ~40 giay vi "keepalive ping timeout"),
#     4. Gui frame im_enter_room dung mau TikTokLive, heartbeat "hb" 5s,
#        ack tung frame "msg" co need_ack (payload = internal_ext),
#     5. Giai ma frame bang cung bo proto + ham chuan hoa cua page_capture.
#
# Gioi han: chi NGHE - khong gui duoc tin chat (tu reply khong hoat dong
# o che do nay, giong page capture). Khi TikTok doi SDK ky thi phai cap
# nhat sign server (carcabot) theo.

import asyncio
import gzip
import random
import time
from pathlib import Path

import httpx
import websockets

BASE_DIR = Path(__file__).resolve().parent

from main import now_iso  # noqa: E402
from page_capture import decode_push_frame, normalize_proto_message, parse_msg  # noqa: E402

DEFAULT_SIGNER_URL = "http://127.0.0.1:8080"

# Ho so trinh duyet cua identity ma carcabot trinh dien (Safari/macOS) -
# query socket va User-Agent phai khop ho so nay vi chu ky gan voi no.
SIGNER_UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
             "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15")
BROWSER_VERSION = ("5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                   "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15")


def build_unsigned_socket_url(room_id: str) -> str:
    """Query socket dung thu tu + gia tri cua trinh phat TikTok (DirectSocketParams).
    version_code xuat hien 2 lan (180800 cua khoi SDK, 270000 cua cau hinh trang),
    did_rule=0 vi co device_id 19 chu so, gia tri KHONG percent-encode (ky tren
    dung cac byte nay)."""
    device_id = str(random.randint(10 ** 18, 9 * 10 ** 18))
    q = [
        ("version_code", "180800"), ("device_platform", "web"), ("cookie_enabled", "true"),
        ("screen_width", "1920"), ("screen_height", "1080"), ("browser_language", "en-US"),
        ("browser_platform", "MacIntel"), ("browser_name", "Mozilla"),
        ("browser_version", BROWSER_VERSION), ("browser_online", "true"),
        ("tz_name", "Asia/Bangkok"), ("app_name", "tiktok_web"), ("sup_ws_ds_opt", "1"),
        ("update_version_code", "2.0.0"), ("compress", "gzip"), ("webcast_language", "en"),
        ("aid", "1988"), ("live_id", "12"), ("version_code", "270000"), ("app_language", "en"),
        ("ws_direct", "1"), ("client_enter", "1"), ("room_id", str(room_id)),
        ("identity", "audience"), ("last_rtt", "-1"), ("heartbeat_duration", "10000"),
        ("resp_content_type", "protobuf"), ("did_rule", "0"), ("device_id", device_id),
    ]
    query = "&".join(f"{k}={v}" for k, v in q)
    return f"wss://webcast-ws.tiktok.com/webcast/im/ws_proxy/ws_reuse_supplement/?{query}"


async def signer_health(signer_url: str) -> dict:
    """Trang thai sign server: {ok, ready, identities, error}."""
    out = {"ok": False, "ready": False, "identities": 0, "error": ""}
    try:
        async with httpx.AsyncClient(timeout=5, trust_env=False) as h:
            r = await h.get(signer_url.rstrip("/") + "/health")
            data = r.json()
        out["ok"] = True
        out["ready"] = bool(data.get("ready"))
        out["identities"] = int(data.get("readyIdentities") or 0)
    except Exception as e:
        out["error"] = f"{type(e).__name__}: {str(e)[:150]}"
    return out


async def sign_socket_url(signer_url: str, room_id: str) -> tuple[str, str]:
    """Ky URL socket qua signer. Tra (signed_url, cookie_header_khach)."""
    unsigned = build_unsigned_socket_url(room_id)
    async with httpx.AsyncClient(timeout=60, trust_env=False) as h:
        r = await h.post(signer_url.rstrip("/") + "/signature", json={"url": unsigned})
        data = (r.json().get("data") or {})
    signed = data.get("signed_url") or ""
    cookies = data.get("cookies") or ""
    if not signed or "X-Gnarly" not in signed:
        raise RuntimeError("Sign server khong tra URL da ky hop le (thieu X-Gnarly)")
    return signed, cookies


class SignerListener:
    """Mot phien nghe cho MOT kenh qua sign server tu host.
    Cung giao dien voi PageCaptureListener: run(seconds) chay toi khi phong
    tat live / socket dong thi tra ve; loi thi nem exception.
    sink.emit(data) nhan event da chuan hoa (schema cua main.py)."""

    def __init__(self, unique_id: str, settings: dict, sink,
                 signer_url: str = DEFAULT_SIGNER_URL):
        self.unique_id = unique_id.lstrip("@")
        self.streamer = "@" + self.unique_id
        self.settings = settings
        self.sink = sink
        self.signer_url = signer_url or DEFAULT_SIGNER_URL
        self.stats = {"frames": 0, "frames_msg": 0, "decode_errors": 0,
                      "by_method": {}}
        self.room_id: str | None = None

    async def _resolve_room(self) -> str | None:
        """Kiem tra live + lay room_id bang cac API khong can ky cua TikTokLive
        (chi dung is_live/fetch_room_id, KHONG dung client WebSocket cua no)."""
        from main import make_client
        client = make_client(self.settings, self.streamer)
        if not await client.is_live():
            return None
        rid = await client.web.fetch_room_id_from_api(self.unique_id)
        return str(rid) if rid else None

    async def run(self, seconds: int = 0) -> dict:
        from TikTokLive.proto import (
            HeartBeatMessage, ProtoMessageFetchResult, WebcastImEnterRoomMessage,
            WebcastPushFrame,
        )

        room_id = await self._resolve_room()
        if not room_id:
            raise RuntimeError(f"@{self.unique_id} hien khong live")
        self.room_id = room_id
        signed, cookies = await sign_socket_url(self.signer_url, room_id)
        headers = {"Cookie": cookies, "User-Agent": SIGNER_UA}
        try:
            ws = await websockets.connect(signed, additional_headers=headers,
                                          open_timeout=25, ping_interval=None,
                                          ping_timeout=None, max_size=2 ** 26)
        except TypeError:  # websockets ban cu dung extra_headers
            ws = await websockets.connect(signed, extra_headers=headers,
                                          open_timeout=25, ping_interval=None,
                                          ping_timeout=None, max_size=2 ** 26)
        deadline = time.time() + seconds if seconds > 0 else None
        seq = 1

        async def hb_loop():
            nonlocal seq
            while True:
                await asyncio.sleep(5)
                hb = WebcastPushFrame(
                    payload_encoding="pb", payload_type="hb",
                    payload=bytes(HeartBeatMessage(room_id=int(room_id),
                                                   send_packet_seq_id=seq)),
                    headers=[])
                seq += 1
                await ws.send(bytes(hb))

        try:
            enter = WebcastImEnterRoomMessage(
                room_id=int(room_id), room_tag="", live_id=12, identity="audience",
                cursor="", account_type=0, enter_unique_id=0, filter_welcome_msg="0",
                is_anchor_continue_keep_msg=False)
            await ws.send(bytes(WebcastPushFrame(
                payload_type="im_enter_room", payload_encoding="pb",
                payload=bytes(enter))))
            hb_task = asyncio.create_task(hb_loop())
            try:
                while True:
                    if deadline and time.time() > deadline:
                        break
                    try:
                        raw = await asyncio.wait_for(ws.recv(), timeout=30)
                    except asyncio.TimeoutError:
                        continue
                    self.stats["frames"] += 1
                    try:
                        frame = parse_msg(WebcastPushFrame, raw)
                    except Exception:
                        self.stats["decode_errors"] += 1
                        continue
                    if frame.payload_type != "msg":
                        continue
                    # Ack dung nhu TikTokLive: payload = internal_ext cua chinh
                    # ProtoMessageFetchResult trong frame (rong thi "-").
                    try:
                        payload = frame.payload
                        if payload[:2] == b"\x1f\x8b":
                            payload = gzip.decompress(payload)
                        result = parse_msg(ProtoMessageFetchResult, payload)
                        if result.need_ack:
                            await ws.send(bytes(WebcastPushFrame(
                                payload_type="ack", payload_encoding="pb",
                                log_id=frame.log_id,
                                payload=(result.internal_ext or "-").encode())))
                    except Exception:
                        pass
                    self.stats["frames_msg"] += 1
                    try:
                        _, messages, _ = decode_push_frame(raw)
                    except Exception:
                        self.stats["decode_errors"] += 1
                        continue
                    for m_method, m_payload in messages:
                        self.stats["by_method"][m_method] = \
                            self.stats["by_method"].get(m_method, 0) + 1
                        data = normalize_proto_message(
                            m_method, m_payload, self.streamer, self.settings,
                            diag=self.stats)
                        if data is not None:
                            data["transport"] = "signer"
                            try:
                                self.sink.emit(data)
                            except Exception:
                                self.stats["decode_errors"] += 1
            finally:
                hb_task.cancel()
        finally:
            try:
                await ws.close()
            except Exception:
                pass
        return self.stats
