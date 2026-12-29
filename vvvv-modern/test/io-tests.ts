// Test OSC codec, MIDI parse, node WebSocket/OSC bằng socket giả.
import { Patch } from "../src/engine.ts";
import { createRegistry } from "../src/builtins.ts";
import { encodeOsc, decodeOsc, parseMidi } from "../src/nodes-io.ts";

let pass = 0, total = 0;
const failures: string[] = [];
function check(name: string, condition: boolean, detail = ""): void {
  total++;
  if (condition) pass++; else failures.push(`${name}: ${detail}`);
}
const eq = (name: string, got: unknown, expected: unknown) =>
  check(name, JSON.stringify(got) === JSON.stringify(expected),
    `got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);

// OSC codec
{
  const packet = encodeOsc("/fader/1", [0.5, 42, "hello", true, null]);
  check("OSC packet bội số 4", packet.length % 4 === 0);
  const decoded = decodeOsc(packet);
  eq("OSC address", decoded?.address, "/fader/1");
  eq("OSC args", decoded?.args, [0.5, 42, "hello", true, null]);
  eq("OSC rác trả null", decodeOsc(new Uint8Array([1, 2, 3])), null);
  const empty = decodeOsc(encodeOsc("/ping", []));
  eq("OSC không arg", empty, { address: "/ping", args: [] });
}

// MIDI parse
{
  eq("note on", parseMidi([0x90, 60, 100]).type, "noteon");
  eq("note on velocity 0 = note off", parseMidi([0x90, 60, 0]).type, "noteoff");
  const cc = parseMidi([0xb2, 74, 127]);
  check("CC kênh 3", cc.type === "cc" && cc.channel === 3 && cc.controller === 74 && cc.value === 1);
  const bend = parseMidi([0xe0, 0, 64]);
  check("pitch bend giữa ~0", bend.type === "pitchbend" && Math.abs(bend.value) < 0.01);
}

// Node WebSocket + OSC bằng socket giả
{
  const sent: unknown[] = [];
  class FakeWebSocket {
    binaryType = "";
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onmessage: ((e: { data: unknown }) => void) | null = null;
    url: string;
    constructor(url: string) {
      this.url = url;
      queueMicrotask(() => this.onopen?.());
      (globalThis as any).__lastSocket = this;
    }
    send(data: unknown): void { sent.push(data); }
    close(): void { this.onclose?.(); }
  }
  (globalThis as any).WebSocket = FakeWebSocket;

  const patch = new Patch(createRegistry());
  patch.addNode("websocket-client", {
    id: "ws",
    values: { URL: ["ws://localhost:9000"], "Send Text": ["hello"], Send: [1] },
  });
  patch.addNode("osc-send", {
    id: "osc",
    values: { URL: ["ws://localhost:9001"], Address: ["/quad/x"], Values: [0.25, 3], Send: [1] },
  });
  patch.evaluateFrame();
  await new Promise((r) => setTimeout(r, 10));
  patch.evaluateFrame();
  eq("WS connected", patch.outputValue("ws", "Connected").toArray(), [1]);
  check("WS gửi text khi bang", sent.includes("hello"), JSON.stringify(sent));
  const oscPacket = sent.find((s) => s instanceof Uint8Array) as Uint8Array;
  check("OSC gửi binary", Boolean(oscPacket));
  eq("OSC packet giải mã đúng", decodeOsc(oscPacket)?.args, [0.25, 3]);
  eq("OSC sent count", patch.outputValue("osc", "Sent Count").toArray(), [1]);

  // Nhận message
  const socket = (globalThis as any).__lastSocket;
  socket.onmessage({ data: "reply" });
  patch.evaluateFrame();
  eq("WS nhận text (socket cuối là OSC)", patch.outputValue("osc", "Connected").toArray(), [1]);

  // OSC receive
  const patch2 = new Patch(createRegistry());
  patch2.addNode("osc-receive", { id: "rx", values: { URL: ["ws://localhost:9002"] } });
  patch2.evaluateFrame();
  await new Promise((r) => setTimeout(r, 10));
  const rxSocket = (globalThis as any).__lastSocket;
  const packet = encodeOsc("/sensor", [1.5, 7]);
  rxSocket.onmessage({ data: packet.buffer.slice(packet.byteOffset, packet.byteOffset + packet.byteLength) });
  patch2.evaluateFrame();
  eq("OSC receive address", patch2.outputValue("rx", "Address").toArray(), ["/sensor"]);
  eq("OSC receive values", patch2.outputValue("rx", "Values").toArray(), [1.5, 7]);
}

// MIDI node không có Web MIDI thì Connected 0, không crash
{
  const patch = new Patch(createRegistry());
  patch.addNode("midi-in", { id: "midi" });
  patch.addNode("midi-out", { id: "midiout", values: { Send: [1] } });
  patch.evaluateFrame();
  eq("MIDI in không thiết bị", patch.outputValue("midi", "Connected").toArray(), [0]);
  eq("MIDI out không thiết bị", patch.outputValue("midiout", "Connected").toArray(), [0]);
}

console.log(`io: ${pass}/${total}`);
if (failures.length) {
  console.log("\nFAIL:");
  for (const f of failures) console.log("  " + f);
  process.exit(1);
}
