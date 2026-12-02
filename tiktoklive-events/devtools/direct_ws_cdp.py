"""Spike duong C: mo trang live bang Chromium headless that, nghe frame WebSocket
cua chinh trang qua CDP (Network.webSocketFrameReceived), giai ma protobuf.
Trang tu ky nen khong can Euler."""
import asyncio
import base64
import json
import subprocess
import sys
import time

import httpx
import websockets

import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from direct_ws_spike import parse_msg

CHROME = os.environ.get("CHROME_BIN", "chrome")  # duong dan Chromium/Chrome tren may chay
PORT = 9223


async def main() -> int:
    unique_id = sys.argv[1].lstrip("@")
    seconds = int(sys.argv[2]) if len(sys.argv) > 2 else 60
    proc = subprocess.Popen(
        [CHROME, "--headless", f"--remote-debugging-port={PORT}",
         "--user-data-dir=/tmp/cdp-profile-spike", "--no-sandbox",
         "--disable-gpu", "--mute-audio", "about:blank"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        # cho CDP san sang
        version = None
        for _ in range(30):
            try:
                async with httpx.AsyncClient(timeout=3) as c:
                    r = await c.get(f"http://127.0.0.1:{PORT}/json/version")
                    version = r.json()
                    break
            except Exception:
                await asyncio.sleep(0.5)
        if not version:
            print("CDP khong khoi dong duoc")
            return 2
        browser_ws = version["webSocketDebuggerUrl"]
        print("CDP OK:", version.get("Browser"))

        from TikTokLive.proto import (WebcastPushFrame, ProtoMessageFetchResult,
                                      WebcastChatMessage, WebcastGiftMessage)
        counts: dict = {}
        samples: list = []
        ws_urls: list = []

        async with websockets.connect(browser_ws, max_size=2**26) as cdp:
            msg_id = 0

            async def cmd(method, params=None, session_id=None):
                nonlocal msg_id
                msg_id += 1
                payload = {"id": msg_id, "method": method, "params": params or {}}
                if session_id:
                    payload["sessionId"] = session_id
                await cdp.send(json.dumps(payload))
                return msg_id

            target_id = None
            session_id = None
            pending = {}
            events = asyncio.Queue()

            async def reader():
                async for raw in cdp:
                    data = json.loads(raw)
                    if "id" in data:
                        pending[data["id"]] = data
                    else:
                        await events.put(data)

            reader_task = asyncio.create_task(reader())

            async def call(method, params=None, sid=None, timeout=15):
                i = await cmd(method, params, sid)
                t0 = time.time()
                while time.time() - t0 < timeout:
                    if i in pending:
                        return pending.pop(i)
                    await asyncio.sleep(0.05)
                raise TimeoutError(method)

            r = await call("Target.createTarget",
                           {"url": f"https://www.tiktok.com/@{unique_id}/live"})
            target_id = r["result"]["targetId"]
            r = await call("Target.attachToTarget",
                           {"targetId": target_id, "flatten": True})
            session_id = r["result"]["sessionId"]
            await call("Network.enable", {}, session_id)
            await call("Page.enable", {}, session_id)
            print("Da mo trang live, dang nghe frame WebSocket cua trang...")

            deadline = time.time() + seconds
            while time.time() < deadline:
                try:
                    ev = await asyncio.wait_for(events.get(), timeout=3)
                except asyncio.TimeoutError:
                    continue
                method = ev.get("method", "")
                params = ev.get("params", {})
                if method == "Network.webSocketCreated":
                    u = params.get("url", "")
                    if "webcast" in u or "ws" in u:
                        ws_urls.append(u[:110])
                elif method == "Network.webSocketFrameReceived":
                    resp = params.get("response", {})
                    if resp.get("opcode") != 2:
                        continue
                    try:
                        raw = base64.b64decode(resp.get("payloadData", ""))
                        frame = parse_msg(WebcastPushFrame, raw)
                    except Exception:
                        continue
                    if frame.payload_type != "msg":
                        k = f"frame:{frame.payload_type}"
                        counts[k] = counts.get(k, 0) + 1
                        continue
                    try:
                        result = parse_msg(ProtoMessageFetchResult, frame.payload)
                    except Exception:
                        continue
                    for m in result.messages or []:
                        counts[m.method] = counts.get(m.method, 0) + 1
                        if len(samples) < 6 and m.method in ("WebcastChatMessage", "WebcastGiftMessage"):
                            try:
                                if m.method == "WebcastChatMessage":
                                    cm = parse_msg(WebcastChatMessage, m.payload)
                                    samples.append(f"CHAT @{cm.user.unique_id}: {cm.content}")
                                else:
                                    gm = parse_msg(WebcastGiftMessage, m.payload)
                                    gname = gm.gift_details.name if gm.gift_details else "?"
                                    samples.append(f"GIFT @{gm.user.unique_id}: {gname} x{gm.combo_count or gm.repeat_count}")
                            except Exception:
                                pass
            reader_task.cancel()

        print("WS URLs trang da mo:")
        for u in ws_urls[:4]:
            print("  ", u)
        print("=== Tong ket ===")
        for k, v in sorted(counts.items(), key=lambda kv: -kv[1]):
            print(f"  {k}: {v}")
        for s in samples:
            print("  ", s)
        return 0
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
