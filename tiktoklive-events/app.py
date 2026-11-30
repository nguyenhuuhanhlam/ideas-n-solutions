# ============================================================
#  TikTokLive Events - Web server (Giai doan 2)
#  Frontend giam sat + quan ly webhook cho su kien tang qua.
#  Chay:  python app.py   ->  mo http://127.0.0.1:8765
# ============================================================
import asyncio
import hashlib
import hmac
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
        """)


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


async def deliver(webhook: dict, payload: dict, is_test: bool) -> None:
    """Gui 1 webhook voi retry, ghi lich su vao bang deliveries."""
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    headers = {"Content-Type": "application/json", "X-Event-Type": payload.get("event", "")}
    try:
        custom = json.loads(webhook.get("headers_json") or "{}")
        if isinstance(custom, dict):
            headers.update({str(k): str(v) for k, v in custom.items()})
    except Exception:
        pass
    if webhook.get("secret"):
        sig = hmac.new(webhook["secret"].encode(), body, hashlib.sha256).hexdigest()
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
                    resp = await client.request(webhook["method"] or "POST", webhook["url"],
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
    with db() as conn:
        conn.execute(
            "INSERT INTO deliveries (webhook_id, webhook_name, event_summary, status_code,"
            " success, attempts, error, is_test, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
            (webhook["id"], webhook["name"], summary, status_code, success, attempts,
             error, 1 if is_test else 0, now_iso()))
    await broadcaster.publish({"type": "delivery", "webhook": webhook["name"],
                               "success": bool(success), "status_code": status_code,
                               "summary": summary, "timestamp": now_iso()})


async def dispatch_worker() -> None:
    while True:
        webhook, payload, is_test = await dispatch_queue.get()
        try:
            await deliver(webhook, payload, is_test)
        except Exception as e:
            print(f" Loi dispatch webhook: {e}", flush=True)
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
            for wh in rows:
                if gift_matches(wh, data):
                    payload = dict(data)
                    payload["webhook"] = {"id": wh["id"], "name": wh["name"]}
                    await dispatch_queue.put((wh, payload, False))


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


class SimulateGiftIn(BaseModel):
    sender: str = "fan123"
    nickname: str = "Minh Anh"
    gift_name: str = "Rose"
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
    await dispatch_queue.put((wh, payload, True))
    return {"queued": True, "note": "Da xep hang gui - xem ket qua o Lich su gui"}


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
        "gift": {"id": 0, "name": body.gift_name, "count": int(body.count),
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
