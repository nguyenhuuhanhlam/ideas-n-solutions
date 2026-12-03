# ============================================================
#  TikTokLive Events - Web server (Giai doan 2)
#  Frontend giam sat + quan ly webhook cho su kien tang qua.
#  Chay:  python app.py   ->  mo http://127.0.0.1:8765
# ============================================================
import asyncio
import hashlib
import hmac
import inspect
import json
import re
import sqlite3
import sys
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "data.db"
SETTINGS_PATH = BASE_DIR / "settings.yaml"
ENV_PATH = BASE_DIR / ".env"
STATIC_DIR = BASE_DIR / "static"

sys.path.insert(0, str(BASE_DIR))
from main import (  # noqa: E402
    ev_cfg, ev_enabled, load_dotenv, load_settings, make_client,
    normalize_gift, normalize_simple, now_iso,
)

load_dotenv(ENV_PATH)


# ------------------------- Database -------------------------

_db_lock = asyncio.Lock()


def db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with db() as conn:
        conn.executescript("""
        CREATE TABLE IF NOT EXISTS webhooks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            url TEXT NOT NULL,
            method TEXT NOT NULL DEFAULT 'POST',
            headers_json TEXT NOT NULL DEFAULT '{}',
            secret TEXT NOT NULL DEFAULT '',
            min_diamonds INTEGER NOT NULL DEFAULT 0,
            gift_name_contains TEXT NOT NULL DEFAULT '',
            enabled INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS deliveries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            webhook_id INTEGER,
            webhook_name TEXT NOT NULL,
            event_summary TEXT NOT NULL,
            status_code INTEGER,
            success INTEGER NOT NULL DEFAULT 0,
            attempts INTEGER NOT NULL DEFAULT 0,
            error TEXT NOT NULL DEFAULT '',
            is_test INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ts TEXT NOT NULL,
            kind TEXT NOT NULL,
            streamer TEXT NOT NULL,
            user_unique_id TEXT,
            nickname TEXT,
            gift_name TEXT,
            gift_count INTEGER,
            diamond_total INTEGER,
            payload_json TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS gift_routes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            gift_id INTEGER,
            gift_name TEXT NOT NULL DEFAULT '',
            url TEXT NOT NULL,
            method TEXT NOT NULL DEFAULT 'POST',
            headers_json TEXT NOT NULL DEFAULT '{}',
            secret TEXT NOT NULL DEFAULT '',
            enabled INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS config (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS replies (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            created_at TEXT NOT NULL,
            event_summary TEXT NOT NULL,
            message TEXT NOT NULL,
            success INTEGER NOT NULL DEFAULT 0,
            response TEXT NOT NULL DEFAULT ''
        );
        CREATE TABLE IF NOT EXISTS channels (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            unique_id TEXT NOT NULL UNIQUE,
            transport TEXT NOT NULL DEFAULT 'signer',
            autostart INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );
        """)
        # events them cot channel (= streamer, de loc/thong ke theo kenh khi nghe da kenh)
        ecols = {r["name"] for r in conn.execute("PRAGMA table_info(events)")}
        if "channel" not in ecols:
            conn.execute("ALTER TABLE events ADD COLUMN channel TEXT NOT NULL DEFAULT ''")
            conn.execute("UPDATE events SET channel = streamer WHERE channel = ''")
        # Nang cap bang deliveries cho cac DB da tao tu truoc: them cot nguon gui
        cols = {r["name"] for r in conn.execute("PRAGMA table_info(deliveries)")}
        if "source" not in cols:
            conn.execute("ALTER TABLE deliveries ADD COLUMN source TEXT NOT NULL DEFAULT 'webhook'")
        if "route_id" not in cols:
            conn.execute("ALTER TABLE deliveries ADD COLUMN route_id INTEGER")


def row_to_webhook(row: sqlite3.Row) -> dict:
    d = dict(row)
    d["enabled"] = bool(d["enabled"])
    try:
        d["headers"] = json.loads(d.pop("headers_json") or "{}")
    except Exception:
        d["headers"] = {}
    d.pop("secret", None)  # khong tra secret ve frontend
    d["has_secret"] = bool(row["secret"])
    return d


def row_to_route(row: sqlite3.Row) -> dict:
    d = dict(row)
    d["enabled"] = bool(d["enabled"])
    try:
        d["headers"] = json.loads(d.pop("headers_json") or "{}")
    except Exception:
        d["headers"] = {}
    d.pop("secret", None)
    d["has_secret"] = bool(row["secret"])
    d["is_default"] = route_is_default(d)
    d["label"] = d["gift_name"] or "Mac dinh (moi qua chua co dong rieng)"
    return d


def route_is_default(route: dict) -> bool:
    return not (route.get("gift_name") or "").strip() and not route.get("gift_id")


def route_matches_gift(route: dict, data: dict) -> bool:
    """Route khop qua: theo gift ID (neu ca hai deu co) HOAC theo ten qua (khong phan biet hoa thuong)."""
    gift = data.get("gift") or {}
    rid = route.get("gift_id")
    gid = gift.get("id")
    if rid and gid and int(rid) == int(gid):
        return True
    rname = (route.get("gift_name") or "").strip().lower()
    if rname and rname == (gift.get("name") or "").strip().lower():
        return True
    return False


# ------------------------- SSE broadcast -------------------------

class Broadcaster:
    def __init__(self):
        self.subscribers: set[asyncio.Queue] = set()

    async def publish(self, data: dict) -> None:
        for q in list(self.subscribers):
            if q.full():
                try:
                    q.get_nowait()
                except Exception:
                    pass
            q.put_nowait(data)


broadcaster = Broadcaster()


# ------------------------- Webhook dispatcher -------------------------

dispatch_queue: asyncio.Queue = asyncio.Queue()


def gift_matches(webhook_row: dict, data: dict) -> bool:
    if not webhook_row["enabled"]:
        return False
    gift = data.get("gift") or {}
    if int(gift.get("diamond_total", 0)) < int(webhook_row["min_diamonds"] or 0):
        return False
    needle = (webhook_row["gift_name_contains"] or "").strip().lower()
    if needle and needle not in (gift.get("name") or "").lower():
        return False
    return True


async def deliver(target: dict, payload: dict, is_test: bool, source: str = "webhook") -> None:
    """Gui 1 lan goi (webhook loc hoac route theo qua) voi retry, ghi lich su vao deliveries."""
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    headers = {"Content-Type": "application/json", "X-Event-Type": payload.get("event", "")}
    try:
        custom = json.loads(target.get("headers_json") or "{}")
        if isinstance(custom, dict):
            headers.update({str(k): str(v) for k, v in custom.items()})
    except Exception:
        pass
    if target.get("secret"):
        sig = hmac.new(target["secret"].encode(), body, hashlib.sha256).hexdigest()
        headers["X-Signature"] = f"sha256={sig}"
    gift = payload.get("gift") or {}
    user = payload.get("user") or {}
    summary = (f"@{user.get('unique_id')} tang {gift.get('count')}x {gift.get('name')} "
               f"({gift.get('diamond_total')} kim cuong)") if payload.get("event") == "gift" else str(payload.get("event"))
    if is_test:
        summary = "[TEST] " + summary
    status_code, error, attempts, success = None, "", 0, 0
    try:
        # trust_env=False: goi thang, khong qua proxy he thong (tranh loi httpx
        # khi bien moi truong no_proxy chua ky tu dac biet nhu [::1])
        async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
            for attempt in range(1, 4):
                attempts = attempt
                try:
                    resp = await client.request(target["method"] or "POST", target["url"],
                                                content=body, headers=headers)
                    status_code = resp.status_code
                    if 200 <= resp.status_code < 300:
                        success = 1
                        error = ""
                        break
                    error = f"HTTP {resp.status_code}: {resp.text[:200]}"
                except Exception as e:
                    error = f"{type(e).__name__}: {str(e)[:200]}"
                if attempt < 3:
                    await asyncio.sleep(1.5 * attempt)
    except Exception as e:
        error = f"{type(e).__name__}: {str(e)[:200]}"
    display_name = target.get("label") or target["name"]
    with db() as conn:
        conn.execute(
            "INSERT INTO deliveries (webhook_id, route_id, source, webhook_name, event_summary,"
            " status_code, success, attempts, error, is_test, created_at)"
            " VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (target["id"] if source == "webhook" else None,
             target["id"] if source == "route" else None,
             source, display_name, summary, status_code, success, attempts,
             error, 1 if is_test else 0, now_iso()))
    await broadcaster.publish({"type": "delivery", "source": source, "target": display_name,
                               "webhook": display_name,
                               "success": bool(success), "status_code": status_code,
                               "summary": summary, "timestamp": now_iso()})


async def dispatch_worker() -> None:
    while True:
        target, payload, is_test, source = await dispatch_queue.get()
        try:
            await deliver(target, payload, is_test, source)
        except Exception as e:
            print(f" Loi dispatch: {e}", flush=True)
        dispatch_queue.task_done()


# ------------------------- Event pipeline -------------------------

class Pipeline:
    """Nhan event da chuan hoa -> luu DB -> day len frontend -> kich webhook (neu la qua)."""

    def __init__(self):
        self.latest_viewers: Optional[int] = None
        self.viewers_by_channel: dict = {}

    async def process(self, data: dict) -> None:
        kind = data.get("event")
        # Kenh nguon cua event: da kenh thi streamer chinh la dinh danh kenh
        data.setdefault("channel", data.get("streamer") or "")
        if kind == "viewer_count":
            self.latest_viewers = data.get("viewer_count")
            if data.get("channel"):
                self.viewers_by_channel[data["channel"]] = data.get("viewer_count")
            await broadcaster.publish({"type": "event", "data": data})
            return
        gift = data.get("gift") or {}
        user = data.get("user") or {}
        with db() as conn:
            conn.execute(
                "INSERT INTO events (ts, kind, streamer, channel, user_unique_id, nickname,"
                " gift_name, gift_count, diamond_total, payload_json)"
                " VALUES (?,?,?,?,?,?,?,?,?,?)",
                (data.get("timestamp"), kind, data.get("streamer"), data.get("channel"),
                 user.get("unique_id"),
                 user.get("nickname"), gift.get("name"), gift.get("count"),
                 gift.get("diamond_total"), json.dumps(data, ensure_ascii=False)))
        await broadcaster.publish({"type": "event", "data": data})
        if kind == "gift":
            with db() as conn:
                rows = [dict(r) for r in conn.execute("SELECT * FROM webhooks WHERE enabled=1")]
                route_rows = [dict(r) for r in conn.execute(
                    "SELECT * FROM gift_routes WHERE enabled=1")]
            # Lop 1: webhook loc theo dieu kien (nguong kim cuong / ten qua chua chu)
            for wh in rows:
                if gift_matches(wh, data):
                    payload = dict(data)
                    payload["webhook"] = {"id": wh["id"], "name": wh["name"]}
                    await dispatch_queue.put((wh, payload, False, "webhook"))
            # Lop 2: dinh tuyen theo tung mon qua - qua co dong rieng thi di dong do,
            # khong co thi roi ve dong mac dinh (neu co)
            specific = [r for r in route_rows
                        if not route_is_default(r) and route_matches_gift(r, data)]
            chosen = specific if specific else [r for r in route_rows if route_is_default(r)]
            for r in chosen:
                r["label"] = r["gift_name"] or "Mac dinh (moi qua chua co dong rieng)"
                payload = dict(data)
                payload["route"] = {"id": r["id"], "gift_id": r.get("gift_id"),
                                    "gift_name": r.get("gift_name", "")}
                await dispatch_queue.put((r, payload, False, "route"))
            # Lop 3: tu dong reply cam on trong phong chat (neu bat + co session)
            await reply_manager.maybe_enqueue(data)


pipeline = Pipeline()


# ------------------------- Tu dong reply cam on khi co qua -------------------------

REPLY_DEFAULTS = {
    "enabled": False,
    "template": "Cảm ơn @{unique_id} ({nickname}) đã tặng {count}x {gift} — {diamonds} kim cương!",
    "min_diamonds": 0,
    "cooldown_seconds": 15,
    "per_user_cooldown_seconds": 60,
}


TRANSPORTS = ("euler", "page", "signer")
MAX_CHANNELS = 20


def get_listener_transport() -> str:
    """Che do nghe MAC DINH cho kenh moi: 'euler' | 'page' | 'signer'
    (moi kenh co transport rieng luu trong bang channels)."""
    with db() as conn:
        row = conn.execute(
            "SELECT value FROM config WHERE key='listener_transport'").fetchone()
    v = ((row["value"] if row else "") or "").strip().lower()
    return v if v in TRANSPORTS else "euler"


def set_listener_transport(v: str) -> None:
    with db() as conn:
        conn.execute("INSERT OR REPLACE INTO config (key, value) VALUES (?,?)",
                     ("listener_transport", v))


def get_signer_url() -> str:
    from signer_client import DEFAULT_SIGNER_URL
    with db() as conn:
        row = conn.execute(
            "SELECT value FROM config WHERE key='signer_url'").fetchone()
    v = ((row["value"] if row else "") or "").strip()
    return v or DEFAULT_SIGNER_URL


def set_signer_url(v: str) -> None:
    with db() as conn:
        conn.execute("INSERT OR REPLACE INTO config (key, value) VALUES (?,?)",
                     ("signer_url", v.strip()))


# ------------------------- Kênh (bảng channels) -------------------------

def list_channel_rows() -> list:
    with db() as conn:
        return [dict(r) for r in conn.execute("SELECT * FROM channels ORDER BY id")]


def get_channel_row(channel_id: int) -> dict:
    with db() as conn:
        row = conn.execute("SELECT * FROM channels WHERE id=?", (channel_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Khong thay kenh")
    return dict(row)


def seed_channels() -> None:
    """Lan chay dau sau nang cap: chua co kenh nao thi tao 1 kenh tu
    settings.yaml (giu nguyen hanh vi cu) voi transport mac dinh hien tai."""
    with db() as conn:
        n = conn.execute("SELECT COUNT(*) n FROM channels").fetchone()["n"]
    if n:
        return
    settings = load_settings(SETTINGS_PATH)
    uid = ((settings.get("tiktok") or {}).get("unique_id") or "").strip()
    if not uid:
        return
    if not uid.startswith("@"):
        uid = "@" + uid
    with db() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO channels (unique_id, transport, autostart, created_at)"
            " VALUES (?,?,?,?)", (uid, get_listener_transport(), 0, now_iso()))


def set_listener_transport(v: str) -> None:
    with db() as conn:
        conn.execute("INSERT OR REPLACE INTO config (key, value) VALUES (?,?)",
                     ("listener_transport", v))


def get_reply_config() -> dict:
    cfg = dict(REPLY_DEFAULTS)
    with db() as conn:
        rows = conn.execute("SELECT key, value FROM config WHERE key LIKE 'reply_%'").fetchall()
    for r in rows:
        name = r["key"][len("reply_"):]
        if name == "enabled":
            cfg["enabled"] = r["value"] == "1"
        elif name in ("min_diamonds", "cooldown_seconds", "per_user_cooldown_seconds"):
            try:
                cfg[name] = int(r["value"])
            except Exception:
                pass
        elif name == "template":
            cfg["template"] = r["value"]
    return cfg


def set_reply_config(cfg: dict) -> None:
    items = {
        "reply_enabled": "1" if cfg["enabled"] else "0",
        "reply_template": str(cfg["template"]),
        "reply_min_diamonds": str(int(cfg["min_diamonds"])),
        "reply_cooldown_seconds": str(int(cfg["cooldown_seconds"])),
        "reply_per_user_cooldown_seconds": str(int(cfg["per_user_cooldown_seconds"])),
    }
    with db() as conn:
        conn.executemany("INSERT OR REPLACE INTO config (key, value) VALUES (?,?)",
                         items.items())


def session_configured() -> dict:
    import os
    load_dotenv(ENV_PATH)
    return {"session_id_set": bool(os.environ.get("TIKTOK_SESSION_ID", "").strip()),
            "tt_target_idc_set": bool(os.environ.get("TIKTOK_TT_TARGET_IDC", "").strip())}


def render_reply(template: str, data: dict) -> str:
    gift = data.get("gift") or {}
    user = data.get("user") or {}
    values = {"unique_id": user.get("unique_id") or "", "nickname": user.get("nickname") or "",
              "gift": gift.get("name") or "", "count": gift.get("count") or 0,
              "diamonds": gift.get("diamond_total") or 0}
    out = template or ""
    for k, v in values.items():
        out = out.replace("{" + k + "}", str(v))
    return out.strip()


class ReplyManager:
    """Hang doi gui tin cam on: gian cach giua cac tin + gian cach theo tung nguoi gui,
    gioi han hang doi - tranh spam de TikTok khoa tai khoan."""

    def __init__(self):
        self.queue: asyncio.Queue = asyncio.Queue(maxsize=5)
        self.last_sent_at: float = 0.0
        self.per_user_at: dict = {}

    async def maybe_enqueue(self, data: dict) -> None:
        cfg = get_reply_config()
        if not cfg["enabled"]:
            return
        # Tu reply chi chay duoc qua client Euler cua DUNG kenh nhan qua;
        # kenh nghe bang signer/page khong co client gui chat -> bo qua am tham
        streamer = data.get("streamer") or ""
        rt = listener.runtimes.get(streamer)
        if rt is None or rt.transport != "euler" or rt.client is None:
            return
        sess = session_configured()
        if not (sess["session_id_set"] and sess["tt_target_idc_set"]):
            return  # chua co session thi bo qua am tham - trang thai da hien ro tren giao dien
        gift = data.get("gift") or {}
        if int(gift.get("diamond_total") or 0) < int(cfg["min_diamonds"]):
            return
        user = (data.get("user") or {}).get("unique_id") or ""
        now = time.time()
        per_user = int(cfg["per_user_cooldown_seconds"])
        pkey = (streamer, user)
        if per_user > 0 and now - self.per_user_at.get(pkey, 0) < per_user:
            return  # nguoi nay vua duoc cam on xong (trong phong nay)
        self.per_user_at[pkey] = now
        message = render_reply(cfg["template"], data)
        summary = (f"@{user} tang {gift.get('count')}x {gift.get('name')} "
                   f"({gift.get('diamond_total')} kim cuong)")
        try:
            self.queue.put_nowait((streamer, summary, message))
        except asyncio.QueueFull:
            self._record(summary, message, False, "Hang doi day (qua nhieu qua cung luc) - da bo qua")

    def _record(self, summary: str, message: str, success: bool, response: str) -> dict:
        with db() as conn:
            conn.execute(
                "INSERT INTO replies (created_at, event_summary, message, success, response)"
                " VALUES (?,?,?,?,?)",
                (now_iso(), summary, message, 1 if success else 0, response[:400]))
        rec = {"summary": summary, "message": message, "success": success, "response": response}
        return rec

    async def _send_now(self, streamer: Optional[str], summary: str, message: str) -> dict:
        if len(message) > 150:
            return self._record(summary, message, False,
                                f"Tin nhan dai {len(message)} ky tu - TikTok chi cho toi da 150")
        rt = listener.runtimes.get(streamer) if streamer else None
        if rt is None:
            # Gui thu tu giao dien: chon kenh Euler dau tien dang co client
            for cand in listener.runtimes.values():
                if cand.transport == "euler" and cand.client is not None:
                    rt = cand
                    break
        client = rt.client if rt is not None else None
        if client is None:
            if rt is not None and rt.transport in ("page", "signer"):
                return self._record(summary, message, False,
                                    f"Kenh {rt.unique_id} nghe bang che do '{rt.transport}' "
                                    "khong gui duoc tin chat - chi che do Euler moi tu reply duoc")
            if any(r.transport in ("page", "signer") for r in listener.runtimes.values()):
                return self._record(summary, message, False,
                                    "Cac kenh dang nghe bang signer/page capture khong gui duoc "
                                    "tin chat - tu reply chi chay voi kenh Euler")
            return self._record(summary, message, False,
                                "Chua ket noi nghe - hay bam Nghe o mot kenh Euler truoc")
        try:
            resp = await client.send_room_chat(message)
            code = resp.get("code") if isinstance(resp, dict) else None
            success = str(code) == "0"
            rec = self._record(summary, message, success, str(resp)[:400])
        except Exception as e:
            rec = self._record(summary, message, False,
                               f"{type(e).__name__}: {str(e)[:300]}")
        self.last_sent_at = time.time()
        await broadcaster.publish({"type": "reply", **rec, "timestamp": now_iso()})
        return rec

    async def send_test(self, message: str) -> dict:
        return await self._send_now(None, "[TEST] gui thu tu giao dien", message)

    async def worker(self) -> None:
        while True:
            streamer, summary, message = await self.queue.get()
            try:
                cfg = get_reply_config()
                wait = int(cfg["cooldown_seconds"]) - (time.time() - self.last_sent_at)
                if self.last_sent_at and wait > 0:
                    await asyncio.sleep(wait)
                await self._send_now(streamer, summary, message)
            except Exception as e:
                print(f" Loi reply worker: {e}", flush=True)
            self.queue.task_done()


reply_manager = ReplyManager()


# ------------------------- TikTok listener -------------------------

class _PageSink:
    """Cau noi page_capture -> pipeline cua web app: PageCaptureListener goi
    sink.emit(data) dong bo trong cung event loop, ta day vao pipeline.process."""

    def emit(self, data: dict) -> None:
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return
        loop.create_task(pipeline.process(data))

    def summary(self) -> str:
        return ""


# ------------------------- Sign server tu host (subprocess) -------------------------

_signer_proc = None


def _signer_dir():
    """Thu muc chua sign server: sign-server/ (neu tu vendor) hoac
    sign-server/carcabot/ (ban clone bang setup - xem sign-server/README.md)."""
    for cand in (BASE_DIR / "sign-server", BASE_DIR / "sign-server" / "carcabot"):
        if (cand / "server.mjs").exists():
            return cand
    return None


async def ensure_signer_running() -> bool:
    """Dam bao sign server (carcabot) dang chay: da chay thi thoi, chua chay
    thi thu khoi dong ban dong goi trong thu muc sign-server/ canh app.py.
    Tra True neu /health bao ready."""
    import os
    import shutil
    import subprocess
    from urllib.parse import urlparse

    from signer_client import signer_health

    global _signer_proc
    url = get_signer_url()
    h = await signer_health(url)
    if h["ok"] and h["ready"]:
        return True
    server_dir = _signer_dir()
    if server_dir is None:
        return False
    if not (server_dir / "node_modules").exists():
        return False  # chua npm install - xem sign-server/README.md
    if _signer_proc is None or _signer_proc.poll() is not None:
        node = shutil.which("node")
        if not node:
            return False
        port = urlparse(url).port or 8080
        env = dict(os.environ)
        env["PORT"] = str(port)
        logf = open(BASE_DIR / "signer-server.log", "ab")
        _signer_proc = subprocess.Popen(
            [node, "server.mjs"], cwd=str(server_dir), env=env,
            stdout=logf, stderr=subprocess.STDOUT)
    for _ in range(45):
        await asyncio.sleep(1)
        h = await signer_health(url)
        if h["ok"] and h["ready"]:
            return True
    return False


# ------------------------- Quan ly kenh nghe -------------------------

class ChannelRuntime:
    """Trang thai nghe cua MOT kenh (1 transport, 1 task rieng)."""

    def __init__(self, unique_id: str, transport: str):
        self.unique_id = unique_id
        self.transport = transport
        self.task: Optional[asyncio.Task] = None
        self.client = None            # chi che do euler moi co TikTokLiveClient
        self.page_listener = None
        self.signer_listener = None
        self.status = {"running": False, "state": "stopped", "message": "",
                       "streamer": unique_id, "room_id": None, "started_at": None,
                       "transport": transport, "page_frames": 0, "frames": 0}

    def set(self, **kw):
        self.status.update(kw)

    def public(self) -> dict:
        d = dict(self.status)
        d["viewers"] = pipeline.viewers_by_channel.get(self.unique_id)
        return d


class ChannelManager:
    """Quan ly nhieu kenh nghe dong thoi (toi da MAX_CHANNELS kenh trong DB).
    Moi kenh 1 task rieng - 1 kenh loi khong anh huong cac kenh con lai."""

    def __init__(self):
        self.runtimes: dict = {}

    # --- Trang thai tong hop (giu tuong thich /api/listener cu) ---
    @property
    def status(self) -> dict:
        chans = [rt.public() for rt in self.runtimes.values()]
        running = [c for c in chans if c["running"]]
        connected = [c for c in chans if c["state"] == "connected"]
        if connected:
            state = "connected"
        elif running:
            state = "waiting_live"
        else:
            state = "stopped"
        return {"running": bool(running), "state": state,
                "message": (f"{len(connected)}/{len(chans)} kenh dang nghe LIVE"
                            if chans else ""),
                "streamer": "", "room_id": None, "started_at": None,
                "transport": "", "page_frames": 0,
                "connected_count": len(connected), "running_count": len(running),
                "channels": chans}

    @property
    def client(self):
        for rt in self.runtimes.values():
            if rt.transport == "euler" and rt.client is not None:
                return rt.client
        return None

    def runtime_for(self, row: dict) -> ChannelRuntime:
        uid = row["unique_id"]
        rt = self.runtimes.get(uid)
        if rt is None:
            rt = ChannelRuntime(uid, row["transport"])
            self.runtimes[uid] = rt
        else:
            rt.transport = row["transport"]
            rt.status["transport"] = row["transport"]
        return rt

    async def start_channel(self, row: dict) -> dict:
        rt = self.runtime_for(row)
        if rt.task and not rt.task.done():
            return rt.public()
        settings = load_settings(SETTINGS_PATH)
        load_dotenv(ENV_PATH)
        rt.set(running=True, state="starting", message="", started_at=now_iso(),
               page_frames=0, frames=0)
        if rt.transport == "page":
            rt.task = asyncio.create_task(self._run_page(rt, settings))
        elif rt.transport == "signer":
            rt.task = asyncio.create_task(self._run_signer(rt, settings))
        else:
            rt.task = asyncio.create_task(self._run_euler(rt, settings))
        return rt.public()

    async def stop_channel(self, unique_id: str) -> dict:
        rt = self.runtimes.get(unique_id)
        if rt is None:
            return {"unique_id": unique_id, "running": False, "state": "stopped"}
        if rt.task and not rt.task.done():
            rt.task.cancel()
            try:
                await rt.task
            except asyncio.CancelledError:
                pass
        if rt.client is not None:
            try:
                await rt.client.disconnect()
            except Exception:
                pass
            rt.client = None
        rt.set(running=False, state="stopped", message="")
        return rt.public()

    async def start_all(self) -> dict:
        for row in list_channel_rows():
            await self.start_channel(row)
        return self.status

    async def stop_all(self) -> dict:
        for uid in list(self.runtimes):
            await self.stop_channel(uid)
        return self.status

    # Tuong thich ten goi cu
    async def start(self) -> dict:
        return await self.start_all()

    async def stop(self) -> dict:
        return await self.stop_all()

    # ---------- Transport: page capture ----------
    async def _run_page(self, rt: ChannelRuntime, settings: dict) -> None:
        from page_capture import PageCaptureListener

        streamer = rt.unique_id
        cap = PageCaptureListener(streamer, settings, _PageSink())
        rt.page_listener = cap
        announced = False

        async def watch() -> None:
            nonlocal announced
            while True:
                await asyncio.sleep(2)
                frames = int(cap.stats.get("frames_webcast", 0) or 0)
                rt.set(page_frames=frames)
                if frames > 0 and not announced:
                    announced = True
                    rt.set(state="connected", message="")
                    await pipeline.process({"event": "connect", "timestamp": now_iso(),
                                            "streamer": streamer, "transport": "page"})

        rt.set(state="connecting",
               message="Dang mo trang live bang Chrome (khong qua Euler)...")
        watch_task = asyncio.create_task(watch())
        try:
            await cap.run(0)
            await pipeline.process({"event": "live_end", "timestamp": now_iso(),
                                    "streamer": streamer})
            rt.set(state="stopped", message="Livestream da ket thuc")
        except asyncio.CancelledError:
            raise
        except Exception as e:
            rt.set(state="error",
                   message=f"Page capture: {type(e).__name__}: {str(e)[:250]}")
        finally:
            watch_task.cancel()
            rt.page_listener = None
            rt.set(running=False)
            if rt.status["state"] not in ("error",):
                rt.set(state="stopped")

    # ---------- Transport: signer tu host ----------
    async def _run_signer(self, rt: ChannelRuntime, settings: dict) -> None:
        from signer_client import SignerListener

        streamer = rt.unique_id
        runtime = settings.get("runtime") or {}
        wait_until_live = bool(runtime.get("wait_until_live", True))
        interval = int(runtime.get("check_live_interval_seconds", 30) or 30)
        reconnect = bool(runtime.get("reconnect", True))
        try:
            while True:
                health_ok = await ensure_signer_running()
                if not health_ok:
                    rt.set(state="error",
                           message="Sign server chua chay - kiem tra thu muc "
                                   "sign-server/ (da npm install chua?) hoac URL "
                                   f"signer: {get_signer_url()}")
                    if not reconnect:
                        break
                    await asyncio.sleep(15)
                    continue
                cap = SignerListener(streamer, settings, _PageSink(),
                                     signer_url=get_signer_url())
                rt.signer_listener = cap
                announced = False

                async def watch() -> None:
                    nonlocal announced
                    while True:
                        await asyncio.sleep(2)
                        frames = int(cap.stats.get("frames", 0) or 0)
                        rt.set(frames=frames)
                        if frames > 0 and not announced:
                            announced = True
                            rt.set(state="connected", message="",
                                   room_id=cap.room_id)
                            await pipeline.process(
                                {"event": "connect", "timestamp": now_iso(),
                                 "streamer": streamer, "room_id": cap.room_id,
                                 "transport": "signer"})

                rt.set(state="connecting",
                       message="Dang ky URL socket qua sign server tu host...")
                watch_task = asyncio.create_task(watch())
                try:
                    await cap.run(0)
                    await pipeline.process({"event": "live_end",
                                            "timestamp": now_iso(),
                                            "streamer": streamer})
                    rt.set(state="stopped", message="Livestream da ket thuc")
                except asyncio.CancelledError:
                    raise
                except Exception as e:
                    if "khong live" in str(e):
                        if not wait_until_live:
                            rt.set(state="stopped",
                                   message=f"{streamer} hien khong live")
                            break
                        rt.set(state="waiting_live",
                               message=f"Cho {streamer} live, kiem tra moi {interval}s")
                        watch_task.cancel()
                        await asyncio.sleep(interval)
                        continue
                    rt.set(state="error",
                           message=f"Signer: {type(e).__name__}: {str(e)[:250]}")
                finally:
                    watch_task.cancel()
                    rt.signer_listener = None
                if not reconnect:
                    break
                if rt.status["state"] == "stopped":
                    break  # phong tat live that - khong tu noi lai (nhu page capture)
                rt.set(state="waiting_live", message="Ket noi lai sau 10s")
                await asyncio.sleep(10)
        except asyncio.CancelledError:
            pass
        finally:
            rt.set(running=False)
            if rt.status["state"] not in ("error",):
                rt.set(state="stopped")

    # ---------- Transport: Euler (TikTokLive client) ----------
    async def _run_euler(self, rt: ChannelRuntime, settings: dict) -> None:
        from TikTokLive.events import (
            CommentEvent, ConnectEvent, FollowEvent, GiftEvent, JoinEvent,
            LikeEvent, LiveEndEvent, RoomUserSeqEvent, ShareEvent,
        )
        streamer = rt.unique_id
        runtime = settings.get("runtime") or {}
        wait_until_live = bool(runtime.get("wait_until_live", True))
        interval = int(runtime.get("check_live_interval_seconds", 30) or 30)
        reconnect = bool(runtime.get("reconnect", True))
        gift_cfg = ev_cfg(settings, "gift")
        only_final = bool(gift_cfg.get("only_final_streak", True))
        min_diamonds = int(gift_cfg.get("min_diamonds", 0) or 0)
        try:
            while True:
                try:
                    client = make_client(settings, streamer)
                except Exception as e:
                    rt.set(state="error",
                           message=f"Loi khoi tao client: {type(e).__name__}: {str(e)[:250]}")
                    if not reconnect:
                        break
                    await asyncio.sleep(10)
                    continue
                rt.client = client

                @client.on(ConnectEvent)
                async def _connect(event):
                    rt.set(state="connected", room_id=client.room_id)
                    await pipeline.process({"event": "connect", "timestamp": now_iso(),
                                            "streamer": streamer, "room_id": client.room_id})

                if ev_enabled(settings, "gift"):
                    @client.on(GiftEvent)
                    async def _gift(event):
                        if only_final and getattr(event, "streaking", False):
                            return
                        data = normalize_gift(event, streamer)
                        if data is None or data["gift"]["diamond_total"] < min_diamonds:
                            return
                        await pipeline.process(data)

                if ev_enabled(settings, "comment"):
                    @client.on(CommentEvent)
                    async def _comment(event):
                        text = getattr(event, "comment", None) or getattr(event, "content", "")
                        await pipeline.process(normalize_simple(
                            "comment", event, streamer, {"comment": text}))

                if ev_enabled(settings, "like"):
                    @client.on(LikeEvent)
                    async def _like(event):
                        await pipeline.process(normalize_simple("like", event, streamer, {
                            "like_count": getattr(event, "count", None) or getattr(event, "like_count", None),
                            "total_likes": getattr(event, "total", None) or getattr(event, "total_like_count", None)}))

                if ev_enabled(settings, "follow"):
                    @client.on(FollowEvent)
                    async def _follow(event):
                        await pipeline.process(normalize_simple("follow", event, streamer, {}))

                if ev_enabled(settings, "share"):
                    @client.on(ShareEvent)
                    async def _share(event):
                        await pipeline.process(normalize_simple("share", event, streamer, {}))

                if ev_enabled(settings, "join"):
                    @client.on(JoinEvent)
                    async def _join(event):
                        await pipeline.process(normalize_simple("join", event, streamer, {}))

                if ev_enabled(settings, "viewer_count"):
                    @client.on(RoomUserSeqEvent)
                    async def _viewers(event):
                        await pipeline.process(normalize_simple("viewer_count", event, streamer, {
                            "viewer_count": getattr(event, "viewer_count", None) or getattr(event, "total", None),
                            "total_users": getattr(event, "total_user", None)}))

                if ev_enabled(settings, "live_end"):
                    @client.on(LiveEndEvent)
                    async def _live_end(event):
                        await pipeline.process({"event": "live_end", "timestamp": now_iso(),
                                                "streamer": streamer})

                try:
                    if wait_until_live:
                        rt.set(state="waiting_live",
                               message=f"Cho {streamer} live, kiem tra moi {interval}s")
                        while not await client.is_live():
                            await asyncio.sleep(interval)
                    rt.set(state="connecting", message="")
                    task = await client.start(fetch_gift_info=True)
                    await task
                    rt.set(state="stopped", message="Livestream da ket thuc")
                except asyncio.CancelledError:
                    raise
                except Exception as e:
                    msg = str(e)
                    if "401" in msg or "Anonymous access" in msg:
                        rt.set(state="error",
                               message="Euler Stream tu choi ket noi an danh (401): "
                                       "can dien SIGN_API_KEY mien phi vao muc Cai dat")
                        break
                    rt.set(state="error", message=f"{type(e).__name__}: {msg[:250]}")
                if not reconnect:
                    break
                rt.set(state="waiting_live", message="Ket noi lai sau 10s")
                await asyncio.sleep(10)
        except asyncio.CancelledError:
            pass
        finally:
            rt.set(running=False)
            if rt.status["state"] not in ("error",):
                rt.set(state="stopped")


listener = ChannelManager()


# ------------------------- API -------------------------

@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    seed_channels()
    worker = asyncio.create_task(dispatch_worker())
    reply_worker = asyncio.create_task(reply_manager.worker())
    # Kenh nao danh dau autostart thi tu nghe khi app vua khoi dong (lech nhau 2s)
    async def _autostart():
        first = True
        for row in list_channel_rows():
            if not row["autostart"]:
                continue
            if not first:
                await asyncio.sleep(2)
            first = False
            try:
                await listener.start_channel(row)
            except Exception as e:
                print(f" Autostart kenh {row['unique_id']} loi: {e}", flush=True)
    auto = asyncio.create_task(_autostart())
    yield
    auto.cancel()
    worker.cancel()
    reply_worker.cancel()


app = FastAPI(title="TikTokLive Events", lifespan=lifespan)


class WebhookIn(BaseModel):
    name: str
    url: str
    method: str = "POST"
    headers: dict = {}
    secret: Optional[str] = None   # None = giu nguyen secret cu (khi sua); "" = xoa
    min_diamonds: int = 0
    gift_name_contains: str = ""
    enabled: bool = True


class SettingsIn(BaseModel):
    unique_id: Optional[str] = None
    sign_api_key: Optional[str] = None  # None = khong doi; "" = xoa; gia tri = dat moi
    transport: Optional[str] = None  # None = khong doi; 'euler' | 'page' | 'signer' (mac dinh cho kenh moi)
    signer_url: Optional[str] = None  # None = khong doi; URL sign server tu host


class ChannelIn(BaseModel):
    unique_id: str
    transport: str = "signer"


class ChannelUpdateIn(BaseModel):
    transport: Optional[str] = None
    autostart: Optional[bool] = None


class RouteIn(BaseModel):
    gift_name: str = ""
    gift_id: Optional[int] = None
    url: str
    method: str = "POST"
    headers: dict = {}
    secret: Optional[str] = None   # None = giu nguyen secret cu (khi sua); "" = xoa
    enabled: bool = True


class SimulateGiftIn(BaseModel):
    sender: str = "fan123"
    nickname: str = "Minh Anh"
    gift_name: str = "Rose"
    gift_id: int = 0
    diamond_each: int = 1
    count: int = 5
    channel: Optional[str] = None  # kenh dich cua event gia; trong = kenh dau tien


def get_webhook_row(webhook_id: int) -> dict:
    with db() as conn:
        row = conn.execute("SELECT * FROM webhooks WHERE id=?", (webhook_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Khong thay webhook")
    return dict(row)


@app.get("/api/listener")
async def listener_status():
    return listener.status


@app.post("/api/listener/start")
async def listener_start():
    return await listener.start_all()


@app.post("/api/listener/stop")
async def listener_stop():
    return await listener.stop_all()


# ------------------------- API kênh -------------------------

def channel_public(row: dict) -> dict:
    rt = listener.runtimes.get(row["unique_id"])
    d = dict(row)
    d["autostart"] = bool(d["autostart"])
    d["status"] = rt.public() if rt else {
        "running": False, "state": "stopped", "message": "",
        "streamer": row["unique_id"], "room_id": None, "started_at": None,
        "transport": row["transport"], "page_frames": 0, "frames": 0,
        "viewers": pipeline.viewers_by_channel.get(row["unique_id"])}
    return d


@app.get("/api/channels")
async def channels_list():
    return [channel_public(r) for r in list_channel_rows()]


@app.post("/api/channels")
async def channels_create(body: ChannelIn):
    uid = body.unique_id.strip()
    if not uid.startswith("@"):
        uid = "@" + uid
    if not re.fullmatch(r"@[A-Za-z0-9._-]{2,30}", uid):
        raise HTTPException(400, "unique_id khong hop le (vi du: @username)")
    t = (body.transport or "signer").strip().lower()
    if t not in TRANSPORTS:
        raise HTTPException(400, f"transport chi nhan: {', '.join(TRANSPORTS)}")
    rows = list_channel_rows()
    if len(rows) >= MAX_CHANNELS:
        raise HTTPException(400, f"Da dat gioi han {MAX_CHANNELS} kenh")
    if any(r["unique_id"].lower() == uid.lower() for r in rows):
        raise HTTPException(400, f"Kenh {uid} da co trong danh sach")
    with db() as conn:
        cur = conn.execute(
            "INSERT INTO channels (unique_id, transport, autostart, created_at)"
            " VALUES (?,?,0,?)", (uid, t, now_iso()))
        cid = cur.lastrowid
    return channel_public(get_channel_row(cid))


@app.put("/api/channels/{channel_id}")
async def channels_update(channel_id: int, body: ChannelUpdateIn):
    row = get_channel_row(channel_id)
    rt = listener.runtimes.get(row["unique_id"])
    if body.transport is not None:
        t = body.transport.strip().lower()
        if t not in TRANSPORTS:
            raise HTTPException(400, f"transport chi nhan: {', '.join(TRANSPORTS)}")
        if rt and rt.task and not rt.task.done():
            raise HTTPException(400, "Kenh dang nghe - hay Dung truoc khi doi che do nghe")
        with db() as conn:
            conn.execute("UPDATE channels SET transport=? WHERE id=?", (t, channel_id))
    if body.autostart is not None:
        with db() as conn:
            conn.execute("UPDATE channels SET autostart=? WHERE id=?",
                         (1 if body.autostart else 0, channel_id))
    return channel_public(get_channel_row(channel_id))


@app.delete("/api/channels/{channel_id}")
async def channels_delete(channel_id: int):
    row = get_channel_row(channel_id)
    await listener.stop_channel(row["unique_id"])
    listener.runtimes.pop(row["unique_id"], None)
    with db() as conn:
        conn.execute("DELETE FROM channels WHERE id=?", (channel_id,))
    return {"deleted": channel_id}


@app.post("/api/channels/{channel_id}/start")
async def channels_start(channel_id: int):
    row = get_channel_row(channel_id)
    return await listener.start_channel(row)


@app.post("/api/channels/{channel_id}/stop")
async def channels_stop(channel_id: int):
    row = get_channel_row(channel_id)
    return await listener.stop_channel(row["unique_id"])


@app.post("/api/channels/start-all")
async def channels_start_all():
    # Bat stagger: cac kenh signer dung chung 1 sign server (ky tuan tu)
    # nen khoi dong cach nhau vai giay de tranh don ky cung luc
    rows = list_channel_rows()
    for i, row in enumerate(rows):
        if i:
            await asyncio.sleep(2)
        await listener.start_channel(row)
    return listener.status


@app.post("/api/channels/stop-all")
async def channels_stop_all():
    return await listener.stop_all()


# ------------------------- API sign server -------------------------

@app.get("/api/signer")
async def signer_status():
    from signer_client import signer_health
    url = get_signer_url()
    h = await signer_health(url)
    d = _signer_dir()
    return {"url": url, **h,
            "bundled": d is not None,
            "installed": bool(d and (d / "node_modules").exists())}


@app.post("/api/signer/start")
async def signer_start():
    ok = await ensure_signer_running()
    from signer_client import signer_health
    h = await signer_health(get_signer_url())
    return {"started": ok, **h}


@app.get("/api/channel/check")
async def channel_check(unique_id: Optional[str] = None):
    """Kiem tra nhanh 1 kenh: co ton tai khong, dang live khong, da co API key chua.
    Chi doc thong tin cong khai qua is_live() - chua ket noi nghe that."""
    load_dotenv(ENV_PATH)
    import os
    settings = load_settings(SETTINGS_PATH)
    streamer = (unique_id or (settings.get("tiktok") or {}).get("unique_id") or "").strip()
    result = {"unique_id": streamer, "checked_at": now_iso(),
              "sign_api_key_set": bool(os.environ.get("SIGN_API_KEY")),
              "exists": None, "live": None, "room_id": None, "title": None, "error": ""}
    if not streamer:
        result["error"] = "Chua nhap unique_id cua kenh"
        return result
    try:
        client = make_client(settings, streamer)
        live = await client.is_live()
        result["exists"] = True
        result["live"] = bool(live)
        if live:
            try:
                result["room_id"] = client.room_id
            except Exception:
                pass
            try:
                info = client.room_info
                if inspect.isawaitable(info):
                    info = await info
                if isinstance(info, dict):
                    result["title"] = info.get("title") or (info.get("data") or {}).get("title")
            except Exception:
                pass
    except Exception as e:
        if type(e).__name__ == "UserNotFoundError":
            result["exists"] = False
            result["error"] = f"Kenh {streamer} khong ton tai (kiem tra lai unique_id)"
        else:
            result["error"] = f"{type(e).__name__}: {str(e)[:250]}"
    return result


@app.get("/api/settings")
async def settings_get():
    load_dotenv(ENV_PATH)
    settings = load_settings(SETTINGS_PATH)
    import os
    return {
        "unique_id": (settings.get("tiktok") or {}).get("unique_id", ""),
        "sign_api_key_set": bool(os.environ.get("SIGN_API_KEY")),
        "transport": get_listener_transport(),
        "signer_url": get_signer_url(),
        "gift": ev_cfg(settings, "gift"),
        "events_enabled": {k: bool((v or {}).get("enabled"))
                           for k, v in (settings.get("events") or {}).items()},
    }


@app.put("/api/settings")
async def settings_put(body: SettingsIn):
    if body.transport is not None:
        t = body.transport.strip().lower()
        if t not in TRANSPORTS:
            raise HTTPException(400, f"transport chi nhan: {', '.join(TRANSPORTS)}")
        set_listener_transport(t)
    if body.signer_url is not None:
        u = body.signer_url.strip()
        if u and not u.startswith(("http://", "https://")):
            raise HTTPException(400, "signer_url phai bat dau bang http:// hoac https://")
        if u:
            set_signer_url(u)
    if body.unique_id is not None:
        text = SETTINGS_PATH.read_text(encoding="utf-8")
        new_text, n = re.subn(r"(?m)^(\s*unique_id:\s*).*$",
                              lambda m: m.group(1) + f'"{body.unique_id.strip()}"', text, count=1)
        if n == 0:
            raise HTTPException(400, "Khong tim thay dong unique_id trong settings.yaml")
        SETTINGS_PATH.write_text(new_text, encoding="utf-8")
    if body.sign_api_key is not None:
        lines = []
        found = False
        if ENV_PATH.exists():
            for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
                if line.strip().startswith("SIGN_API_KEY="):
                    lines.append(f"SIGN_API_KEY={body.sign_api_key.strip()}")
                    found = True
                else:
                    lines.append(line)
        if not found:
            lines.append(f"SIGN_API_KEY={body.sign_api_key.strip()}")
        ENV_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
        import os
        if body.sign_api_key.strip():
            os.environ["SIGN_API_KEY"] = body.sign_api_key.strip()
        else:
            os.environ.pop("SIGN_API_KEY", None)
    return await settings_get()


@app.get("/api/webhooks")
async def webhooks_list():
    with db() as conn:
        rows = conn.execute("SELECT * FROM webhooks ORDER BY id").fetchall()
    return [row_to_webhook(r) for r in rows]


@app.post("/api/webhooks")
async def webhooks_create(body: WebhookIn):
    if not body.url.startswith(("http://", "https://")):
        raise HTTPException(400, "URL phai bat dau bang http:// hoac https://")
    with db() as conn:
        cur = conn.execute(
            "INSERT INTO webhooks (name, url, method, headers_json, secret, min_diamonds,"
            " gift_name_contains, enabled, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
            (body.name.strip(), body.url.strip(), (body.method or "POST").upper(),
             json.dumps(body.headers or {}), body.secret or "", int(body.min_diamonds),
             body.gift_name_contains.strip(), 1 if body.enabled else 0, now_iso()))
        webhook_id = cur.lastrowid
    return row_to_webhook_from_id(webhook_id)


def row_to_webhook_from_id(webhook_id: int) -> dict:
    with db() as conn:
        row = conn.execute("SELECT * FROM webhooks WHERE id=?", (webhook_id,)).fetchone()
    return row_to_webhook(row)


@app.put("/api/webhooks/{webhook_id}")
async def webhooks_update(webhook_id: int, body: WebhookIn):
    old = get_webhook_row(webhook_id)
    if not body.url.startswith(("http://", "https://")):
        raise HTTPException(400, "URL phai bat dau bang http:// hoac https://")
    secret = old["secret"] if body.secret is None else body.secret
    with db() as conn:
        conn.execute(
            "UPDATE webhooks SET name=?, url=?, method=?, headers_json=?, secret=?,"
            " min_diamonds=?, gift_name_contains=?, enabled=? WHERE id=?",
            (body.name.strip(), body.url.strip(), (body.method or "POST").upper(),
             json.dumps(body.headers or {}), secret, int(body.min_diamonds),
             body.gift_name_contains.strip(), 1 if body.enabled else 0, webhook_id))
    return row_to_webhook_from_id(webhook_id)


@app.delete("/api/webhooks/{webhook_id}")
async def webhooks_delete(webhook_id: int):
    get_webhook_row(webhook_id)
    with db() as conn:
        conn.execute("DELETE FROM webhooks WHERE id=?", (webhook_id,))
    return {"deleted": webhook_id}


def sample_gift_payload(streamer: str) -> dict:
    return {
        "event": "gift", "timestamp": now_iso(), "streamer": streamer,
        "channel": streamer,
        "user": {"unique_id": "fan_test", "nickname": "Nguoi Gui Thu"},
        "gift": {"id": 5655, "name": "Rose", "count": 5, "diamond_each": 1,
                 "diamond_total": 5, "streaking": False},
    }


@app.post("/api/webhooks/{webhook_id}/test")
async def webhooks_test(webhook_id: int):
    wh = get_webhook_row(webhook_id)
    settings = load_settings(SETTINGS_PATH)
    streamer = (settings.get("tiktok") or {}).get("unique_id", "@kenh")
    payload = sample_gift_payload(streamer)
    payload["webhook"] = {"id": wh["id"], "name": wh["name"]}
    payload["test"] = True
    await dispatch_queue.put((wh, payload, True, "webhook"))
    return {"queued": True, "note": "Da xep hang gui - xem ket qua o Lich su gui"}


# ------------------------- Dinh tuyen theo tung mon qua -------------------------

def get_route_row(route_id: int) -> dict:
    with db() as conn:
        row = conn.execute("SELECT * FROM gift_routes WHERE id=?", (route_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Khong thay dong dinh tuyen")
    return dict(row)


def row_to_route_from_id(route_id: int) -> dict:
    with db() as conn:
        row = conn.execute("SELECT * FROM gift_routes WHERE id=?", (route_id,)).fetchone()
    return row_to_route(row)


@app.get("/api/routes")
async def routes_list():
    with db() as conn:
        rows = conn.execute("SELECT * FROM gift_routes ORDER BY id").fetchall()
    return [row_to_route(r) for r in rows]


@app.post("/api/routes")
async def routes_create(body: RouteIn):
    if not body.url.startswith(("http://", "https://")):
        raise HTTPException(400, "URL phai bat dau bang http:// hoac https://")
    with db() as conn:
        cur = conn.execute(
            "INSERT INTO gift_routes (gift_id, gift_name, url, method, headers_json, secret,"
            " enabled, created_at) VALUES (?,?,?,?,?,?,?,?)",
            (body.gift_id or None, body.gift_name.strip(), body.url.strip(),
             (body.method or "POST").upper(), json.dumps(body.headers or {}),
             body.secret or "", 1 if body.enabled else 0, now_iso()))
        route_id = cur.lastrowid
    return row_to_route_from_id(route_id)


@app.put("/api/routes/{route_id}")
async def routes_update(route_id: int, body: RouteIn):
    old = get_route_row(route_id)
    if not body.url.startswith(("http://", "https://")):
        raise HTTPException(400, "URL phai bat dau bang http:// hoac https://")
    secret = old["secret"] if body.secret is None else body.secret
    with db() as conn:
        conn.execute(
            "UPDATE gift_routes SET gift_id=?, gift_name=?, url=?, method=?, headers_json=?,"
            " secret=?, enabled=? WHERE id=?",
            (body.gift_id or None, body.gift_name.strip(), body.url.strip(),
             (body.method or "POST").upper(), json.dumps(body.headers or {}),
             secret, 1 if body.enabled else 0, route_id))
    return row_to_route_from_id(route_id)


@app.delete("/api/routes/{route_id}")
async def routes_delete(route_id: int):
    get_route_row(route_id)
    with db() as conn:
        conn.execute("DELETE FROM gift_routes WHERE id=?", (route_id,))
    return {"deleted": route_id}


@app.post("/api/routes/{route_id}/test")
async def routes_test(route_id: int):
    r = get_route_row(route_id)
    r["label"] = r["gift_name"] or "Mac dinh (moi qua chua co dong rieng)"
    settings = load_settings(SETTINGS_PATH)
    streamer = (settings.get("tiktok") or {}).get("unique_id", "@kenh")
    payload = sample_gift_payload(streamer)
    if r["gift_name"]:
        payload["gift"]["name"] = r["gift_name"]
    if r["gift_id"]:
        payload["gift"]["id"] = r["gift_id"]
    payload["route"] = {"id": r["id"], "gift_id": r.get("gift_id"),
                        "gift_name": r.get("gift_name", "")}
    payload["test"] = True
    await dispatch_queue.put((r, payload, True, "route"))
    return {"queued": True, "note": "Da xep hang gui - xem ket qua o Lich su gui"}


@app.get("/api/gifts/observed")
async def gifts_observed():
    """Danh sach mon qua da tung thay trong cac event da luu - de chon nhanh khi tao route."""
    with db() as conn:
        rows = conn.execute(
            "SELECT payload_json FROM events WHERE kind='gift' ORDER BY id").fetchall()
    agg: dict = {}
    for r in rows:
        try:
            g = (json.loads(r["payload_json"]).get("gift") or {})
        except Exception:
            continue
        key = (g.get("id") or 0, (g.get("name") or "").strip())
        if not key[1]:
            continue
        a = agg.setdefault(key, {"gift_id": key[0], "name": key[1], "events": 0, "diamonds": 0})
        a["events"] += 1
        a["diamonds"] += int(g.get("diamond_total") or 0)
    return sorted(agg.values(), key=lambda x: -x["diamonds"])


# ------------------------- Tu dong reply cam on -------------------------

def update_env_file(values: dict) -> None:
    """Ghi/cap nhat cac khoa trong .env (gia tri rong = xoa khoa) va cap nhat os.environ."""
    import os
    lines, seen = [], set()
    if ENV_PATH.exists():
        for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
            key = line.split("=", 1)[0].strip() if "=" in line else ""
            if key in values:
                seen.add(key)
                if values[key] != "":
                    lines.append(f"{key}={values[key]}")
            else:
                lines.append(line)
    for k, v in values.items():
        if k not in seen and v != "":
            lines.append(f"{k}={v}")
    ENV_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    for k, v in values.items():
        if v:
            os.environ[k] = v
        else:
            os.environ.pop(k, None)


class ReplyIn(BaseModel):
    enabled: bool = False
    template: str = ""
    min_diamonds: int = 0
    cooldown_seconds: int = 15
    per_user_cooldown_seconds: int = 60
    session_id: Optional[str] = None      # None = giu nguyen; "" = xoa; gia tri = dat moi
    tt_target_idc: Optional[str] = None


class ReplyTestIn(BaseModel):
    message: Optional[str] = None


@app.get("/api/reply")
async def reply_get():
    sess = session_configured()
    transports = sorted({r["transport"] for r in list_channel_rows()})
    euler_running = any(rt.transport == "euler" and rt.client is not None
                        for rt in listener.runtimes.values())
    return {"config": get_reply_config(), **sess,
            "queue_size": reply_manager.queue.qsize(),
            "transport": get_listener_transport(),
            "transports": transports,
            "euler_running": euler_running,
            "listener_running": bool(listener.status.get("running"))}


@app.put("/api/reply")
async def reply_put(body: ReplyIn):
    updates = {}
    if body.session_id is not None:
        updates["TIKTOK_SESSION_ID"] = body.session_id.strip()
    if body.tt_target_idc is not None:
        updates["TIKTOK_TT_TARGET_IDC"] = body.tt_target_idc.strip()
    if updates:
        update_env_file(updates)
    cfg = {"enabled": bool(body.enabled),
           "template": body.template.strip() or REPLY_DEFAULTS["template"],
           "min_diamonds": max(0, int(body.min_diamonds)),
           "cooldown_seconds": max(0, int(body.cooldown_seconds)),
           "per_user_cooldown_seconds": max(0, int(body.per_user_cooldown_seconds))}
    set_reply_config(cfg)
    return await reply_get()


@app.post("/api/reply/test")
async def reply_test(body: ReplyTestIn):
    cfg = get_reply_config()
    sample = {"user": {"unique_id": "fan_test", "nickname": "Nguoi Gui Thu"},
              "gift": {"name": "Rose", "count": 5, "diamond_total": 5}}
    message = (body.message or "").strip() or render_reply(cfg["template"], sample)
    rec = await reply_manager.send_test(message)
    return {"message": message, "success": rec["success"], "response": rec["response"]}


@app.get("/api/replies")
async def replies_list(limit: int = 20):
    with db() as conn:
        rows = conn.execute("SELECT * FROM replies ORDER BY id DESC LIMIT ?",
                            (limit,)).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["success"] = bool(d["success"])
        out.append(d)
    return out


@app.get("/api/deliveries")
async def deliveries_list(limit: int = 50):
    with db() as conn:
        rows = conn.execute("SELECT * FROM deliveries ORDER BY id DESC LIMIT ?",
                            (limit,)).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["success"] = bool(d["success"])
        d["is_test"] = bool(d["is_test"])
        out.append(d)
    return out


@app.get("/api/events")
async def events_list(limit: int = 100, channel: Optional[str] = None):
    with db() as conn:
        if channel:
            rows = conn.execute(
                "SELECT payload_json FROM events WHERE channel=? ORDER BY id DESC LIMIT ?",
                (channel, limit)).fetchall()
        else:
            rows = conn.execute(
                "SELECT payload_json FROM events ORDER BY id DESC LIMIT ?",
                (limit,)).fetchall()
    return [json.loads(r["payload_json"]) for r in rows][::-1]


@app.get("/api/stats")
async def stats():
    with db() as conn:
        counts = {r["kind"]: r["n"] for r in conn.execute(
            "SELECT kind, COUNT(*) n FROM events GROUP BY kind")}
        gift_row = conn.execute(
            "SELECT COUNT(*) n, COALESCE(SUM(diamond_total),0) d FROM events WHERE kind='gift'"
        ).fetchone()
        top = [dict(r) for r in conn.execute(
            "SELECT user_unique_id, nickname, SUM(diamond_total) diamonds, COUNT(*) gifts"
            " FROM events WHERE kind='gift' GROUP BY user_unique_id"
            " ORDER BY diamonds DESC LIMIT 10")]
        wh = conn.execute(
            "SELECT COUNT(*) total, COALESCE(SUM(success),0) ok FROM deliveries").fetchone()
        per_channel = {}
        for r in conn.execute(
                "SELECT channel, kind, COUNT(*) n FROM events GROUP BY channel, kind"):
            per_channel.setdefault(r["channel"], {})[r["kind"]] = r["n"]
        for r in conn.execute(
                "SELECT channel, COALESCE(SUM(diamond_total),0) d FROM events"
                " WHERE kind='gift' GROUP BY channel"):
            per_channel.setdefault(r["channel"], {})["diamonds"] = r["d"]
    channels_stat = []
    for row in list_channel_rows():
        uid = row["unique_id"]
        agg = per_channel.get(uid, {})
        rt = listener.runtimes.get(uid)
        channels_stat.append({
            "unique_id": uid, "transport": row["transport"],
            "events": sum(v for k, v in agg.items() if k != "diamonds"),
            "gifts": agg.get("gift", 0), "diamonds": agg.get("diamonds", 0),
            "viewers": pipeline.viewers_by_channel.get(uid),
            "status": rt.public() if rt else None})
    total_viewers = sum(v for v in pipeline.viewers_by_channel.values() if v)
    return {
        "counts": counts,
        "gift_events": gift_row["n"],
        "gift_diamonds": gift_row["d"],
        "top_donors": top,
        "deliveries": {"total": wh["total"], "success": wh["ok"]},
        "latest_viewers": pipeline.latest_viewers,
        "total_viewers": total_viewers,
        "channels": channels_stat,
        "listener": listener.status,
    }


@app.post("/api/simulate/gift")
async def simulate_gift(body: SimulateGiftIn):
    streamer = (body.channel or "").strip()
    if not streamer:
        rows = list_channel_rows()
        if rows:
            streamer = rows[0]["unique_id"]
        else:
            settings = load_settings(SETTINGS_PATH)
            streamer = (settings.get("tiktok") or {}).get("unique_id", "@kenh")
    if not streamer.startswith("@"):
        streamer = "@" + streamer
    data = {
        "event": "gift", "timestamp": now_iso(), "streamer": streamer,
        "user": {"unique_id": body.sender, "nickname": body.nickname},
        "gift": {"id": int(body.gift_id or 0), "name": body.gift_name, "count": int(body.count),
                 "diamond_each": int(body.diamond_each),
                 "diamond_total": int(body.count) * int(body.diamond_each),
                 "streaking": False},
        "simulated": True,
    }
    await pipeline.process(data)
    return data


@app.get("/api/stream")
async def stream(request: Request):
    queue: asyncio.Queue = asyncio.Queue(maxsize=200)
    broadcaster.subscribers.add(queue)

    async def gen():
        try:
            yield "event: hello\ndata: {}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    item = await asyncio.wait_for(queue.get(), timeout=15)
                    yield f"data: {json.dumps(item, ensure_ascii=False)}\n\n"
                except asyncio.TimeoutError:
                    yield ": heartbeat\n\n"
        finally:
            broadcaster.subscribers.discard(queue)

    return StreamingResponse(gen(), media_type="text/event-stream")


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/")
async def index():
    return FileResponse(STATIC_DIR / "index.html")


if __name__ == "__main__":
    import uvicorn
    settings = load_settings(SETTINGS_PATH)
    server_cfg = settings.get("server") or {}
    host = server_cfg.get("host", "127.0.0.1")
    port = int(server_cfg.get("port", 8765) or 8765)
    print(f"TikTokLive Events web: http://{host}:{port}")
    uvicorn.run(app, host=host, port=port)
