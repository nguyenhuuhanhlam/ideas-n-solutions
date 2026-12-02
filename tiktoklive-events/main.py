# ============================================================
#  TikTokLive Events - Giai doan 1: chi lay events
#  Chay:  python main.py
#         python main.py --check      (chi kiem tra kenh co dang live khong)
#         python main.py --simulate   (phat event gia de test pipeline)
#  Cau hinh: sua settings.yaml - khoa bi mat de trong file .env
# ============================================================
import argparse
import asyncio
import json
import os
import re
import sys
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

import yaml

BASE_DIR = Path(__file__).resolve().parent


# ---------- Nap cau hinh ----------

def load_dotenv(path: Path) -> None:
    """Doc file .env don gian (KEY=VALUE), khong ghi de bien da co."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def expand_env(value):
    """Thay ${TEN_BIEN} bang gia tri bien moi truong."""
    if isinstance(value, str):
        return re.sub(r"\$\{([^}]+)\}", lambda m: os.environ.get(m.group(1), ""), value)
    if isinstance(value, dict):
        return {k: expand_env(v) for k, v in value.items()}
    if isinstance(value, list):
        return [expand_env(v) for v in value]
    return value


def load_settings(path: Path) -> dict:
    if not path.exists():
        sys.exit(f"Khong thay file cau hinh: {path}")
    with path.open(encoding="utf-8") as f:
        settings = yaml.safe_load(f) or {}
    return expand_env(settings)


def ev_cfg(settings: dict, name: str) -> dict:
    return (settings.get("events") or {}).get(name) or {}


def ev_enabled(settings: dict, name: str) -> bool:
    return bool(ev_cfg(settings, name).get("enabled", False))


# ---------- Chuan hoa event ----------

def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def user_dict(user) -> dict:
    if user is None:
        return {}
    return {
        "unique_id": getattr(user, "unique_id", None) or getattr(user, "display_id", None),
        "nickname": getattr(user, "nickname", None),
    }


def base_event(kind: str, streamer: str, user=None) -> dict:
    return {
        "event": kind,
        "timestamp": now_iso(),
        "streamer": streamer,
        "user": user_dict(user),
    }


def normalize_gift(event, streamer: str) -> dict | None:
    """Chi tinh 1 lan khi streak ket thuc - xem ghi chu trong settings.yaml."""
    gift = getattr(event, "gift", None)
    if gift is None or getattr(event, "user", None) is None:
        return None
    data = base_event("gift", streamer, event.user)
    repeat = int(getattr(event, "repeat_count", 1) or 1)
    diamond_each = int(getattr(gift, "diamond_count", 0) or 0)
    data["gift"] = {
        "id": getattr(gift, "id", None),
        "name": getattr(gift, "name", None),
        "count": repeat,
        "diamond_each": diamond_each,
        "diamond_total": repeat * diamond_each,
        "streaking": bool(getattr(event, "streaking", False)),
    }
    to_user = getattr(event, "to_user", None)
    if to_user is not None:
        data["to_user"] = user_dict(to_user)
    return data


def normalize_simple(kind: str, event, streamer: str, extra: dict) -> dict:
    data = base_event(kind, streamer, getattr(event, "user", None))
    data.update(extra)
    return data


# ---------- Noi nhan event da chuan hoa ----------

class EventSink:
    """Giai doan 1: in ra console + ghi file JSONL.
    Giai doan 2 se them noi nhan khac (goi API) tai day."""

    def __init__(self, settings: dict):
        out = settings.get("output") or {}
        self.console = bool(out.get("console", True))
        self.include_raw = bool(out.get("include_raw", False))
        self.file_path = None
        file_setting = out.get("file")
        if file_setting:
            self.file_path = (BASE_DIR / file_setting).resolve()
            self.file_path.parent.mkdir(parents=True, exist_ok=True)
        self.gift_totals: dict[str, int] = {}   # unique_id -> tong kim cuong
        self.counts: dict[str, int] = {}

    def emit(self, data: dict, raw_event=None) -> None:
        if self.include_raw and raw_event is not None:
            try:
                data["raw"] = raw_event.to_dict()
            except Exception:
                pass
        kind = data["event"]
        self.counts[kind] = self.counts.get(kind, 0) + 1
        if self.console:
            print(self._pretty(data), flush=True)
        if self.file_path:
            with self.file_path.open("a", encoding="utf-8") as f:
                f.write(json.dumps(data, ensure_ascii=False) + "\n")

    def _pretty(self, data: dict) -> str:
        t = data["timestamp"][11:19]
        user = data.get("user") or {}
        who = f"@{user.get('unique_id')}" if user.get("unique_id") else "?"
        kind = data["event"]
        if kind == "gift":
            g = data["gift"]
            sender = user.get("unique_id") or "?"
            self.gift_totals[sender] = self.gift_totals.get(sender, 0) + g["diamond_total"]
            return (f"[{t}] 🎁 {who} ({user.get('nickname')}) gui {g['count']}x \"{g['name']}\" "
                    f"— {g['diamond_total']} 💎 (tong cua nguoi nay: {self.gift_totals[sender]} 💎)")
        if kind == "comment":
            return f"[{t}] 💬 {who}: {data.get('comment')}"
        if kind == "like":
            return f"[{t}] ❤️ {who} like x{data.get('like_count')} (tong like phong: {data.get('total_likes')})"
        if kind == "follow":
            return f"[{t}] ➕ {who} ({user.get('nickname')}) vua follow"
        if kind == "share":
            return f"[{t}] 🔁 {who} vua chia se"
        if kind == "join":
            return f"[{t}] 🚪 {who} ({user.get('nickname')}) vao phong"
        if kind == "viewer_count":
            return f"[{t}] 👀 Dang xem: {data.get('viewer_count')} (tong luot vao: {data.get('total_users')})"
        if kind == "connect":
            return f"[{t}] ✅ Da ket noi toi @{data.get('streamer')} (Room ID: {data.get('room_id')})"
        if kind == "live_end":
            return f"[{t}] 🛑 Livestream da ket thuc"
        return f"[{t}] [{kind}] {json.dumps(data, ensure_ascii=False)}"

    def summary(self) -> str:
        lines = ["", "===== Tong ket phien ====="]
        if self.counts:
            for kind, n in sorted(self.counts.items()):
                lines.append(f"  {kind}: {n} event")
        else:
            lines.append("  (chua nhan event nao)")
        if self.gift_totals:
            lines.append("  Top nguoi tang qua (theo kim cuong):")
            top = sorted(self.gift_totals.items(), key=lambda x: -x[1])[:10]
            for i, (uid, total) in enumerate(top, 1):
                lines.append(f"    {i}. @{uid} — {total} 💎")
        return "\n".join(lines)


# ---------- Dang ky handler voi TikTokLive ----------

def register_handlers(client, settings: dict, sink: EventSink, streamer: str) -> None:
    from TikTokLive.events import (
        CommentEvent, ConnectEvent, DisconnectEvent, FollowEvent, GiftEvent,
        JoinEvent, LikeEvent, LiveEndEvent, RoomUserSeqEvent, ShareEvent,
        UnknownEvent,
    )

    gift_cfg = ev_cfg(settings, "gift")
    only_final_streak = bool(gift_cfg.get("only_final_streak", True))
    min_diamonds = int(gift_cfg.get("min_diamonds", 0) or 0)

    @client.on(ConnectEvent)
    async def _connect(event):
        sink.emit({"event": "connect", "timestamp": now_iso(),
                   "streamer": streamer, "room_id": client.room_id})

    @client.on(DisconnectEvent)
    async def _disconnect(event):
        print("Da ngat ket noi.", flush=True)

    if ev_enabled(settings, "gift"):
        @client.on(GiftEvent)
        async def _gift(event):
            # Bo qua cac event giua streak de khong dem trung
            if only_final_streak and getattr(event, "streaking", False):
                return
            data = normalize_gift(event, streamer)
            if data is None or data["gift"]["diamond_total"] < min_diamonds:
                return
            sink.emit(data, raw_event=event)

    if ev_enabled(settings, "comment"):
        @client.on(CommentEvent)
        async def _comment(event):
            text = getattr(event, "comment", None) or getattr(event, "content", "")
            sink.emit(normalize_simple("comment", event, streamer, {"comment": text}),
                      raw_event=event)

    if ev_enabled(settings, "like"):
        @client.on(LikeEvent)
        async def _like(event):
            sink.emit(normalize_simple("like", event, streamer, {
                "like_count": getattr(event, "count", None) or getattr(event, "like_count", None),
                "total_likes": getattr(event, "total", None) or getattr(event, "total_like_count", None),
            }), raw_event=event)

    if ev_enabled(settings, "follow"):
        @client.on(FollowEvent)
        async def _follow(event):
            sink.emit(normalize_simple("follow", event, streamer, {}), raw_event=event)

    if ev_enabled(settings, "share"):
        @client.on(ShareEvent)
        async def _share(event):
            sink.emit(normalize_simple("share", event, streamer, {}), raw_event=event)

    if ev_enabled(settings, "join"):
        @client.on(JoinEvent)
        async def _join(event):
            sink.emit(normalize_simple("join", event, streamer, {}), raw_event=event)

    if ev_enabled(settings, "viewer_count"):
        @client.on(RoomUserSeqEvent)
        async def _viewers(event):
            sink.emit(normalize_simple("viewer_count", event, streamer, {
                "viewer_count": getattr(event, "viewer_count", None) or getattr(event, "total", None),
                "total_users": getattr(event, "total_user", None),
            }), raw_event=event)

    if ev_enabled(settings, "live_end"):
        @client.on(LiveEndEvent)
        async def _live_end(event):
            sink.emit({"event": "live_end", "timestamp": now_iso(), "streamer": streamer})

    if ev_enabled(settings, "unknown"):
        @client.on(UnknownEvent)
        async def _unknown(event):
            sink.emit({"event": "unknown", "timestamp": now_iso(), "streamer": streamer},
                      raw_event=event)


def make_client(settings: dict, streamer: str):
    from TikTokLive import TikTokLiveClient
    from TikTokLive.client.web.web_settings import WebDefaults

    sign_key = (settings.get("tiktok") or {}).get("sign_api_key") or ""
    if sign_key:
        WebDefaults.tiktok_sign_api_key = sign_key
    client = TikTokLiveClient(unique_id=streamer)
    # Neu co session TikTok trong .env thi nap vao client - can cho gui tin nhan chat
    # (send_room_chat). Chi nap khi co DU ca sessionid va tt-target-idc.
    session_id = os.environ.get("TIKTOK_SESSION_ID", "").strip()
    tt_target_idc = os.environ.get("TIKTOK_TT_TARGET_IDC", "").strip()
    if session_id and tt_target_idc:
        os.environ.setdefault("WHITELIST_AUTHENTICATED_SESSION_ID_HOST", "api.eulerstream.com")
        try:
            client.web.set_session(session_id, tt_target_idc)
        except Exception:
            pass
    return client


# ---------- Che do chay ----------

async def run_check(settings: dict) -> int:
    streamer = (settings.get("tiktok") or {}).get("unique_id", "").strip()
    if not streamer:
        print("Chua cau hinh tiktok.unique_id trong settings.yaml")
        return 2
    client = make_client(settings, streamer)
    live = await client.is_live()
    print(f"{streamer} dang live: {live}")
    return 0


async def run_live(settings: dict) -> None:
    tt = settings.get("tiktok") or {}
    runtime = settings.get("runtime") or {}
    streamer = (tt.get("unique_id") or "").strip()
    if not streamer:
        sys.exit("Chua cau hinh tiktok.unique_id trong settings.yaml")
    wait_until_live = bool(runtime.get("wait_until_live", True))
    interval = int(runtime.get("check_live_interval_seconds", 30) or 30)
    reconnect = bool(runtime.get("reconnect", True))

    sink = EventSink(settings)
    print(f"Muc tieu: {streamer}", flush=True)
    try:
        while True:
            client = make_client(settings, streamer)
            register_handlers(client, settings, sink, streamer)
            try:
                if wait_until_live:
                    while not await client.is_live():
                        print(f"{streamer} chua live, kiem tra lai sau {interval}s... (Ctrl+C de dung)", flush=True)
                        await asyncio.sleep(interval)
                task = await client.start(fetch_gift_info=True)
                await task
            except asyncio.CancelledError:
                raise
            except Exception as e:
                msg = str(e)
                print(f"Loi ket noi: {type(e).__name__}: {msg[:300]}", flush=True)
                if "401" in msg or "Anonymous access" in msg:
                    print("\n>>> Euler Stream tu choi ket noi an danh tu mang nay.\n"
                          ">>> Can co API key MIEN PHI: dang ky tai https://www.eulerstream.com\n"
                          ">>> roi dien vao file .env:  SIGN_API_KEY=<key cua ban>\n"
                          ">>> Dung chuong trinh - khong thu lai nua.", flush=True)
                    break
            if not reconnect:
                break
            print("Ket noi lai sau 10s... (Ctrl+C de dung)", flush=True)
            await asyncio.sleep(10)
    except (KeyboardInterrupt, asyncio.CancelledError):
        pass
    finally:
        print(sink.summary())


async def run_simulate(settings: dict) -> None:
    """Phat event gia qua dung pipeline chuan hoa + sink de test khong can live."""
    streamer = (settings.get("tiktok") or {}).get("unique_id") or "@kenh_mau"
    sink = EventSink(settings)
    gift_cfg = ev_cfg(settings, "gift")
    only_final = bool(gift_cfg.get("only_final_streak", True))

    def fake_user(uid, nick):
        return SimpleNamespace(unique_id=uid, nickname=nick)

    def fake_gift_event(uid, nick, name, diamonds, repeat, streaking):
        return SimpleNamespace(
            user=fake_user(uid, nick),
            gift=SimpleNamespace(id=5655, name=name, diamond_count=diamonds),
            repeat_count=repeat, streaking=streaking, to_user=None)

    print("--- SIMULATE: streak Rose x5 (2 event giua streak + 1 event cuoi) ---")
    for ev in (fake_gift_event("fan123", "Minh Anh", "Rose", 1, 2, True),
               fake_gift_event("fan123", "Minh Anh", "Rose", 1, 4, True),
               fake_gift_event("fan123", "Minh Anh", "Rose", 1, 5, False)):
        if only_final and ev.streaking:
            print("(bo qua event giua streak)")
            continue
        data = normalize_gift(ev, streamer)
        if data:
            sink.emit(data)
    print("--- SIMULATE: qua don Galaxy ---")
    data = normalize_gift(fake_gift_event("bigdonor", "Anh Tuan", "Galaxy", 1000, 1, False), streamer)
    if data:
        sink.emit(data)
    print("--- SIMULATE: comment + like ---")
    sink.emit(normalize_simple("comment",
                               SimpleNamespace(user=fake_user("viewer9", "Be Na")),
                               streamer, {"comment": "chao anh!"}))
    sink.emit(normalize_simple("like",
                               SimpleNamespace(user=fake_user("viewer9", "Be Na")),
                               streamer, {"like_count": 15, "total_likes": 1234}))
    print(sink.summary())
    print("\nDa ghi vao file log neu output.file co cau hinh - kiem tra thu muc logs/")


def main() -> None:
    # Console Windows mac dinh khong phai UTF-8 - ep de in emoji/tieng Viet khong loi
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    parser = argparse.ArgumentParser(description="TikTokLive Events - Giai doan 1: lay events")
    parser.add_argument("--settings", default=str(BASE_DIR / "settings.yaml"))
    parser.add_argument("--check", action="store_true", help="Chi kiem tra kenh co dang live khong")
    parser.add_argument("--simulate", action="store_true", help="Phat event gia de test pipeline")
    args = parser.parse_args()

    load_dotenv(BASE_DIR / ".env")
    settings = load_settings(Path(args.settings))

    if args.simulate:
        asyncio.run(run_simulate(settings))
    elif args.check:
        sys.exit(asyncio.run(run_check(settings)))
    else:
        asyncio.run(run_live(settings))


if __name__ == "__main__":
    main()
