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
        """)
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

    async def process(self, data: dict) -> None:
        kind = data.get("event")
        if kind == "viewer_count":
            self.latest_viewers = data.get("viewer_count")
            await broadcaster.publish({"type": "event", "data": data})
            return
        gift = data.get("gift") or {}
        user = data.get("user") or {}
        with db() as conn:
            conn.execute(
                "INSERT INTO events (ts, kind, streamer, user_unique_id, nickname,"
                " gift_name, gift_count, diamond_total, payload_json)"
                " VALUES (?,?,?,?,?,?,?,?,?)",
                (data.get("timestamp"), kind, data.get("streamer"), user.get("unique_id"),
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


pipeline = Pipeline()


# ------------------------- TikTok listener -------------------------

class ListenerManager:
    def __init__(self):
        self.task: Optional[asyncio.Task] = None
        self.client = None
        self.status = {"running": False, "state": "stopped", "message": "",
                       "streamer": "", "room_id": None, "started_at": None}

    def set(self, **kw):
        self.status.update(kw)

    async def start(self) -> dict:
        if self.task and not self.task.done():
            return self.status
        settings = load_settings(SETTINGS_PATH)
        load_dotenv(ENV_PATH)
        streamer = ((settings.get("tiktok") or {}).get("unique_id") or "").strip()
        if not streamer:
            raise HTTPException(400, "Chua cau hinh tiktok.unique_id")
        self.set(running=True, state="starting", message="", streamer=streamer,
                 started_at=now_iso())
        self.task = asyncio.create_task(self._run(settings, streamer))
        return self.status

    async def stop(self) -> dict:
        if self.task and not self.task.done():
            self.task.cancel()
            try:
                await self.task
            except asyncio.CancelledError:
                pass
        if self.client is not None:
            try:
                await self.client.disconnect()
            except Exception:
                pass
            self.client = None
        self.set(running=False, state="stopped", message="")
        return self.status

    async def _run(self, settings: dict, streamer: str) -> None:
        from TikTokLive.events import (
            CommentEvent, ConnectEvent, FollowEvent, GiftEvent, JoinEvent,
            LikeEvent, LiveEndEvent, RoomUserSeqEvent, ShareEvent,
        )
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
                    self.set(state="error",
                             message=f"Loi khoi tao client: {type(e).__name__}: {str(e)[:250]}")
                    if not reconnect:
                        break
                    await asyncio.sleep(10)
                    continue
                self.client = client

                @client.on(ConnectEvent)
                async def _connect(event):
                    self.set(state="connected", room_id=client.room_id)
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
                        self.set(state="waiting_live",
                                 message=f"Cho {streamer} live, kiem tra moi {interval}s")
                        while not await client.is_live():
                            await asyncio.sleep(interval)
                    self.set(state="connecting", message="")
                    task = await client.start(fetch_gift_info=True)
                    await task
                    self.set(state="stopped", message="Livestream da ket thuc")
                except asyncio.CancelledError:
                    raise
                except Exception as e:
                    msg = str(e)
                    if "401" in msg or "Anonymous access" in msg:
                        self.set(state="error",
                                 message="Euler Stream tu choi ket noi an danh (401): "
                                         "can dien SIGN_API_KEY mien phi vao muc Cai dat")
                        break
                    self.set(state="error", message=f"{type(e).__name__}: {msg[:250]}")
                if not reconnect:
                    break
                self.set(state="waiting_live", message="Ket noi lai sau 10s")
                await asyncio.sleep(10)
        except asyncio.CancelledError:
            pass
        finally:
            self.set(running=False)
            if self.status["state"] not in ("error",):
                self.set(state="stopped")


listener = ListenerManager()


# ------------------------- API -------------------------

@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    worker = asyncio.create_task(dispatch_worker())
    yield
    worker.cancel()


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
    return await listener.start()


@app.post("/api/listener/stop")
async def listener_stop():
    return await listener.stop()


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
        "gift": ev_cfg(settings, "gift"),
        "events_enabled": {k: bool((v or {}).get("enabled"))
                           for k, v in (settings.get("events") or {}).items()},
    }


@app.put("/api/settings")
async def settings_put(body: SettingsIn):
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
async def events_list(limit: int = 100):
    with db() as conn:
        rows = conn.execute("SELECT payload_json FROM events ORDER BY id DESC LIMIT ?",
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
    return {
        "counts": counts,
        "gift_events": gift_row["n"],
        "gift_diamonds": gift_row["d"],
        "top_donors": top,
        "deliveries": {"total": wh["total"], "success": wh["ok"]},
        "latest_viewers": pipeline.latest_viewers,
        "listener": listener.status,
    }


@app.post("/api/simulate/gift")
async def simulate_gift(body: SimulateGiftIn):
    settings = load_settings(SETTINGS_PATH)
    streamer = (settings.get("tiktok") or {}).get("unique_id", "@kenh")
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
