# page_capture.py - Che do nghe event TikTok LIVE KHONG qua Euler Stream.
#
# Cach lam: mo trang live bang Chrome headless that, trang tu ky va tu ket noi
# WebSocket nhu mot khach xem binh thuong; chuong trinh nghe frame WebSocket
# cua chinh trang qua CDP (Chrome DevTools Protocol, Network.webSocketFrameReceived)
# roi giai ma protobuf bang bo proto cua TikTokLive.
#
# Khong can: API key Euler, tai khoan TikTok, cookie/session cua user.
# Can: may co cai Google Chrome (hoac Chromium/Edge) va mang vao duoc tiktok.com.
#
# Chay doc lap:
#   python page_capture.py <unique_id> [so_giay]
#   so_giay = 0 (mac dinh): nghe den khi phong tat live (WebSocket dong) hoac Ctrl+C.
# Event da chuan hoa ghi ra console + logs/events.jsonl giong het main.py
# (dung chung EventSink va ham chuan hoa cua main.py).
#
# Gioi han: nghe duoc gi la do trang live gui cho khach xem; phong tat live,
# doi phong hoac TikTok doi giao thuc thi phai mo lai. Moi lan chay mo mot
# profile Chrome tam rieng, khong dung profile ca nhan cua user.

import argparse
import asyncio
import base64
import gzip
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from types import SimpleNamespace

import httpx
import websockets

BASE_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE_DIR))

from main import EventSink, ev_cfg, ev_enabled, normalize_gift, normalize_simple, now_iso  # noqa: E402


# ---------- Giai ma frame ----------

def parse_msg(cls, data: bytes):
    obj = cls()
    try:
        return obj.parse(data)
    except Exception:
        return cls.FromBytes(data)


def decode_push_frame(raw: bytes):
    """Tra (frame, [(method, payload)], loi). Loi != None nghia la frame bo qua.

    Payload cua frame 'msg' co the bi nen gzip (header compress_type=gzip,
    nhan biet qua headers cua PushFrame hoac 2 byte ma thuat 1f 8b) - phai
    giai nen truoc khi parse ProtoMessageFetchResult, neu khong se mat event
    trong im lang (day la loi cua ban spike dau tien).
    """
    from TikTokLive.proto import ProtoMessageFetchResult, WebcastPushFrame

    frame = parse_msg(WebcastPushFrame, raw)
    if frame.payload_type != "msg":
        return frame, [], None
    payload = frame.payload
    headers = {}
    for h in frame.headers or []:
        try:
            headers[str(h.key).lower()] = str(h.value).lower()
        except Exception:
            pass
    if headers.get("compress_type") == "gzip" or payload[:2] == b"\x1f\x8b":
        payload = gzip.decompress(payload)
    result = parse_msg(ProtoMessageFetchResult, payload)
    return frame, [(m.method, m.payload) for m in result.messages or []], None


# ---------- Chuan hoa event tu proto ----------

def normalize_proto_message(method: str, payload: bytes, streamer: str,
                            settings: dict, diag: dict | None = None):
    """Tra ve dict event theo dung schema cua main.py, hoac None neu bo qua."""
    from TikTokLive import proto as P

    try:
        if method == "WebcastChatMessage":
            if not ev_enabled(settings, "comment"):
                return None
            msg = parse_msg(P.WebcastChatMessage, payload)
            return normalize_simple("comment", SimpleNamespace(user=msg.user),
                                    streamer, {"comment": msg.content})
        if method == "WebcastGiftMessage":
            if not ev_enabled(settings, "gift"):
                return None
            msg = parse_msg(P.WebcastGiftMessage, payload)
            gift_cfg = ev_cfg(settings, "gift")
            adapter = SimpleNamespace(
                gift=msg.gift, user=msg.user, to_user=msg.to_user,
                repeat_count=msg.repeat_count or msg.combo_count or 1,
                streaking=not bool(msg.repeat_end),
            )
            data = normalize_gift(adapter, streamer)
            if data is None:
                if diag is not None:
                    diag["gift_none"] = diag.get("gift_none", 0) + 1
                return None
            if gift_cfg.get("only_final_streak", True) and data["gift"]["streaking"]:
                if diag is not None:
                    diag["gift_streak_skip"] = diag.get("gift_streak_skip", 0) + 1
                return None
            if data["gift"]["diamond_total"] < int(gift_cfg.get("min_diamonds", 0) or 0):
                return None
            return data
        if method == "WebcastLikeMessage":
            if not ev_enabled(settings, "like"):
                return None
            msg = parse_msg(P.WebcastLikeMessage, payload)
            return normalize_simple("like", SimpleNamespace(user=msg.user), streamer,
                                    {"like_count": msg.count, "total_likes": msg.total})
        if method == "WebcastMemberMessage":
            if not ev_enabled(settings, "join"):
                return None
            msg = parse_msg(P.WebcastMemberMessage, payload)
            return normalize_simple("join", SimpleNamespace(user=msg.user), streamer, {})
        if method == "WebcastSocialMessage":
            msg = parse_msg(P.WebcastSocialMessage, payload)
            if getattr(msg, "share_type", 0):
                if not ev_enabled(settings, "share"):
                    return None
                return normalize_simple("share", SimpleNamespace(user=msg.user), streamer, {})
            if not ev_enabled(settings, "follow"):
                return None
            return normalize_simple("follow", SimpleNamespace(user=msg.user), streamer, {})
        if method == "WebcastRoomUserSeqMessage":
            if not ev_enabled(settings, "viewer_count"):
                return None
            msg = parse_msg(P.WebcastRoomUserSeqMessage, payload)
            # Proto nay khong co online_user_count: 'total' la so dang xem,
            # 'total_user' la tong luot vao phong (tang dan).
            online = getattr(msg, "total", None) or 0
            total = getattr(msg, "total_user", None) or 0
            return {"event": "viewer_count", "timestamp": now_iso(), "streamer": streamer,
                    "user": {}, "viewer_count": int(online), "total_users": int(total)}
    except Exception:
        return None
    return None


# ---------- Tim Chrome ----------

def find_chrome() -> str | None:
    env = os.environ.get("CHROME_BIN")
    if env and Path(env).exists():
        return env
    for name in ("chrome", "google-chrome", "chromium", "chromium-browser", "msedge"):
        found = shutil.which(name)
        if found:
            return found
    win_paths = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"),
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    ]
    for p in win_paths:
        if p and Path(p).exists():
            return p
    return None


# ---------- Listener qua CDP ----------

class PageCaptureListener:
    def __init__(self, unique_id: str, settings: dict, sink: EventSink,
                 port: int = 9223):
        self.unique_id = unique_id.lstrip("@")
        self.streamer = "@" + self.unique_id
        self.settings = settings
        self.sink = sink
        self.port = port
        self.stats = {"frames_binary": 0, "frames_webcast": 0, "frames_msg": 0,
                      "decode_errors": 0, "by_type": {}, "by_method": {},
                      "ws_urls": []}
        self.webcast_closed = False

    async def run(self, seconds: int = 0) -> dict:
        chrome = find_chrome()
        if not chrome:
            raise RuntimeError("Khong tim thay Chrome/Chromium/Edge tren may nay")
        # Profile MOI cho moi lan chay: dung lai profile cu tung lam trang
        # bi ket o man hinh xac minh / khoa profile, mat ca ket noi webcast.
        profile = Path(tempfile.mkdtemp(prefix="tiktoklive-cdp-"))
        proc = subprocess.Popen(
            [chrome, "--headless", f"--remote-debugging-port={self.port}",
             f"--user-data-dir={profile}", "--no-sandbox", "--disable-gpu",
             "--mute-audio", "about:blank"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            version = None
            for _ in range(40):
                try:
                    async with httpx.AsyncClient(timeout=3) as c:
                        r = await c.get(f"http://127.0.0.1:{self.port}/json/version")
                        version = r.json()
                        break
                except Exception:
                    await asyncio.sleep(0.5)
            if not version:
                raise RuntimeError("CDP khong khoi dong duoc")
            await self._listen(version["webSocketDebuggerUrl"], seconds)
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except Exception:
                proc.kill()
            shutil.rmtree(profile, ignore_errors=True)
        return self.stats

    async def _listen(self, browser_ws: str, seconds: int) -> None:
        pending: dict = {}
        events: asyncio.Queue = asyncio.Queue()
        ws_urls: dict = {}  # requestId -> url

        async with websockets.connect(browser_ws, max_size=2 ** 26) as cdp:
            msg_id = 0

            async def reader():
                async for raw in cdp:
                    data = json.loads(raw)
                    if "id" in data:
                        pending[data["id"]] = data
                    else:
                        await events.put(data)

            reader_task = asyncio.create_task(reader())

            async def call(method, params=None, sid=None, timeout=15):
                nonlocal msg_id
                msg_id += 1
                payload = {"id": msg_id, "method": method, "params": params or {}}
                if sid:
                    payload["sessionId"] = sid
                await cdp.send(json.dumps(payload))
                t0 = time.time()
                while time.time() - t0 < timeout:
                    if msg_id in pending:
                        return pending.pop(msg_id)
                    await asyncio.sleep(0.05)
                raise TimeoutError(method)

            r = await call("Target.createTarget", {"url": "about:blank"})
            target_id = r["result"]["targetId"]
            r = await call("Target.attachToTarget",
                           {"targetId": target_id, "flatten": True})
            session_id = r["result"]["sessionId"]
            # Bat nghe Network TRUOC khi dieu huong - mo trang ngay tu
            # createTarget se lam mat cac frame WebSocket dau tien.
            await call("Network.enable", {}, session_id)
            await call("Page.enable", {}, session_id)
            await call("Page.navigate",
                       {"url": f"https://www.tiktok.com/@{self.unique_id}/live"},
                       session_id)

            deadline = time.time() + seconds if seconds > 0 else None
            started = time.time()
            reloaded = False
            while True:
                if deadline and time.time() > deadline:
                    break
                if self.webcast_closed:
                    break
                # Phong thoai: doi khi trang headless khong noi WebSocket
                # webcast ngay lan tai dau - tai lai trang 1 lan sau 20 giay
                # ma chua thay frame webcast nao.
                if (not reloaded and self.stats["frames_webcast"] == 0
                        and time.time() - started > 20):
                    reloaded = True
                    started = time.time()
                    await call("Page.reload", {}, session_id)
                try:
                    ev = await asyncio.wait_for(events.get(), timeout=3)
                except asyncio.TimeoutError:
                    continue
                method = ev.get("method", "")
                params = ev.get("params", {})
                if method == "Network.webSocketCreated":
                    ws_urls[params.get("requestId")] = params.get("url", "")
                    self.stats["ws_urls"].append(params.get("url", "")[:80])
                elif method == "Network.webSocketClosed":
                    url = ws_urls.get(params.get("requestId"), "")
                    if "webcast" in url:
                        self.webcast_closed = True
                elif method == "Network.webSocketFrameReceived":
                    self._on_frame(params, ws_urls)
            reader_task.cancel()

    def _on_frame(self, params: dict, ws_urls: dict) -> None:
        resp = params.get("response", {})
        if resp.get("opcode") != 2:
            return
        self.stats["frames_binary"] += 1
        url = ws_urls.get(params.get("requestId"), "")
        is_webcast = "webcast" in url
        if is_webcast:
            self.stats["frames_webcast"] += 1
        try:
            raw = base64.b64decode(resp.get("payloadData", ""))
            frame, messages, _ = decode_push_frame(raw)
        except Exception:
            self.stats["decode_errors"] += 1
            return
        key = frame.payload_type or "(empty)"
        self.stats["by_type"][key] = self.stats["by_type"].get(key, 0) + 1
        if frame.payload_type != "msg":
            return
        self.stats["frames_msg"] += 1
        for m_method, m_payload in messages:
            self.stats["by_method"][m_method] = self.stats["by_method"].get(m_method, 0) + 1
            data = normalize_proto_message(m_method, m_payload,
                                           self.streamer, self.settings,
                                           diag=self.stats)
            if data is not None:
                try:
                    self.sink.emit(data)
                except Exception:
                    # Mot event loi (in/ghi) khong duoc phep giet phien nghe.
                    self.stats["decode_errors"] += 1


# ---------- CLI ----------

def load_settings(path: str) -> dict:
    import yaml
    p = Path(path)
    if not p.exists():
        return {}
    with p.open(encoding="utf-8") as f:
        return yaml.safe_load(f) or {}


def main() -> int:
    # Windows mac dinh in ra console/file theo cp1252 - emoji trong event
    # (vd 👀 cua viewer_count) se lam chet chuong trinh ngay event dau tien.
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass
    ap = argparse.ArgumentParser(description="Nghe event TikTok LIVE khong qua Euler (page capture)")
    ap.add_argument("unique_id", help="Kenh TikTok, co hoac khong co @")
    ap.add_argument("seconds", nargs="?", type=int, default=0,
                    help="So giay nghe (0 = den khi phong tat live)")
    ap.add_argument("--settings", default=str(BASE_DIR / "settings.yaml"))
    ap.add_argument("--port", type=int, default=9223)
    args = ap.parse_args()

    settings = load_settings(args.settings)
    sink = EventSink(settings)
    listener = PageCaptureListener(args.unique_id, settings, sink, port=args.port)
    print(f"Dang mo trang live cua @{listener.unique_id} bang Chrome (khong qua Euler)...",
          flush=True)
    try:
        stats = asyncio.run(listener.run(args.seconds))
    except KeyboardInterrupt:
        stats = listener.stats
    print(sink.summary())
    print("  --- Thong ke frame WebSocket ---")
    print(f"  frame nhi phan: {stats['frames_binary']} "
          f"(webcast: {stats['frames_webcast']}, chua msg: {stats['frames_msg']}, "
          f"loi giai ma: {stats['decode_errors']})")
    for k, v in sorted(stats["by_type"].items(), key=lambda kv: -kv[1]):
        print(f"    frame:{k}: {v}")
    for k, v in sorted(stats["by_method"].items(), key=lambda kv: -kv[1]):
        print(f"    {k}: {v}")
    for k in ("gift_streak_skip", "gift_none"):
        if stats.get(k):
            print(f"    ({k}: {stats[k]})")
    if stats.get("ws_urls"):
        print("  WebSocket trang da mo:")
        for u in stats["ws_urls"][:4]:
            print(f"    {u}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
