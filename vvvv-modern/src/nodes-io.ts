// Node thư viện IO: WebSocket, OSC (qua WebSocket binary), MIDI (Web MIDI).
// Trình duyệt không mở được UDP nên OSC đi qua WebSocket; phía server cần
// cầu nối WS<->UDP (VD osc-js bridge) nếu muốn nói chuyện với app OSC gốc.

import type { NodeDef, Registry } from "./engine.ts";
import { spreadFrom, type Spread } from "./spread.ts";

type Num = Spread<number>;
type Str = Spread<string>;
const num = (ctx: { inputs: Record<string, unknown> }, name: string): Num =>
  ctx.inputs[name] as Num;
const str = (ctx: { inputs: Record<string, unknown> }, name: string): Str =>
  ctx.inputs[name] as Str;

// ---------- OSC codec ----------

function pad4(bytes: number[]): number[] {
  while (bytes.length % 4 !== 0) bytes.push(0);
  return bytes;
}
function oscString(text: string): number[] {
  const encoded = [...new TextEncoder().encode(text), 0];
  return pad4(encoded);
}

export type OscArg = number | string | boolean | null;

export function encodeOsc(address: string, args: readonly OscArg[]): Uint8Array {
  const tags = args.map((a) =>
    a === null ? "N" : typeof a === "boolean" ? (a ? "T" : "F")
    : typeof a === "string" ? "s"
    : Number.isInteger(a) ? "i" : "f",
  ).join("");
  const bytes: number[] = [...oscString(address), ...oscString("," + tags)];
  const view = new DataView(new ArrayBuffer(4));
  for (const arg of args) {
    if (typeof arg === "number") {
      if (Number.isInteger(arg)) view.setInt32(0, arg);
      else view.setFloat32(0, arg);
      bytes.push(...new Uint8Array(view.buffer));
    } else if (typeof arg === "string") {
      bytes.push(...oscString(arg));
    }
  }
  return new Uint8Array(bytes);
}

export function decodeOsc(data: Uint8Array): { address: string; args: OscArg[] } | null {
  try {
    const decoder = new TextDecoder();
    let offset = 0;
    const readString = (): string => {
      let end = offset;
      while (end < data.length && data[end] !== 0) end++;
      const text = decoder.decode(data.subarray(offset, end));
      offset = end + 1;
      while (offset % 4 !== 0) offset++;
      return text;
    };
    const address = readString();
    if (!address.startsWith("/")) return null;
    const tags = readString();
    if (!tags.startsWith(",")) return null;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const args: OscArg[] = [];
    for (const tag of tags.slice(1)) {
      if (tag === "i") { args.push(view.getInt32(offset)); offset += 4; }
      else if (tag === "f") { args.push(view.getFloat32(offset)); offset += 4; }
      else if (tag === "s") args.push(readString());
      else if (tag === "T") args.push(true);
      else if (tag === "F") args.push(false);
      else if (tag === "N") args.push(null);
      else if (tag === "b") {
        const length = view.getInt32(offset);
        offset += 4 + length;
        while (offset % 4 !== 0) offset++;
        args.push(null);
      } else return null;
    }
    return { address, args };
  } catch {
    return null;
  }
}

// ---------- MIDI parse ----------

export interface MidiMessage {
  type: "noteon" | "noteoff" | "cc" | "pitchbend" | "other";
  channel: number;
  note: number;
  velocity: number;
  controller: number;
  value: number;
}

export function parseMidi(data: readonly number[]): MidiMessage {
  const status = data[0] ?? 0;
  const channel = (status & 0x0f) + 1;
  const kind = status & 0xf0;
  const d1 = data[1] ?? 0;
  const d2 = data[2] ?? 0;
  if (kind === 0x90 && d2 > 0) {
    return { type: "noteon", channel, note: d1, velocity: d2, controller: 0, value: d2 / 127 };
  }
  if (kind === 0x80 || (kind === 0x90 && d2 === 0)) {
    return { type: "noteoff", channel, note: d1, velocity: d2, controller: 0, value: 0 };
  }
  if (kind === 0xb0) {
    return { type: "cc", channel, note: 0, velocity: 0, controller: d1, value: d2 / 127 };
  }
  if (kind === 0xe0) {
    const bend = ((d2 << 7) | d1) / 16383 * 2 - 1;
    return { type: "pitchbend", channel, note: 0, velocity: 0, controller: 0, value: bend };
  }
  return { type: "other", channel, note: d1, velocity: d2, controller: 0, value: 0 };
}

// ---------- WebSocket dùng chung ----------

interface WsState {
  url: string;
  socket: any;
  connected: boolean;
  lastText: string;
  lastBinary: Uint8Array | null;
  messageCount: number;
  lastSent: string;
}

function wsState(): WsState {
  return {
    url: "", socket: null, connected: false,
    lastText: "", lastBinary: null, messageCount: 0, lastSent: "",
  };
}

function ensureSocket(state: WsState, url: string): void {
  if (state.url === url && state.socket) return;
  if (state.socket) { try { state.socket.close(); } catch { /* bỏ qua */ } }
  state.url = url;
  state.connected = false;
  state.socket = null;
  if (!url) return;
  const WS = (globalThis as any).WebSocket;
  if (!WS) return;
  try {
    const socket = new WS(url);
    socket.binaryType = "arraybuffer";
    socket.onopen = () => { state.connected = true; };
    socket.onclose = () => { state.connected = false; };
    socket.onerror = () => { state.connected = false; };
    socket.onmessage = (event: any) => {
      state.messageCount++;
      if (typeof event.data === "string") state.lastText = event.data;
      else if (event.data instanceof ArrayBuffer) {
        state.lastBinary = new Uint8Array(event.data);
      }
    };
    state.socket = socket;
  } catch {
    state.socket = null;
  }
}

function wsSend(state: WsState, data: string | Uint8Array): boolean {
  if (!state.socket || !state.connected) return false;
  try {
    state.socket.send(data);
    return true;
  } catch {
    return false;
  }
}

// ---------- Node definitions ----------

export function registerIO(registry: Registry): Registry {
  const defs: NodeDef[] = [
    {
      id: "websocket-client",
      name: "WebSocket Client (Network)",
      category: "Network",
      family: "stateful",
      nilPolicy: "handle",
      alwaysEvaluate: true,
      pins: [
        { name: "URL", type: "String", direction: "input", default: [""] },
        { name: "Send Text", type: "String", direction: "input", default: [""] },
        { name: "Send", type: "Value", direction: "input", default: [0], bang: true },
        { name: "Connected", type: "Value", direction: "output" },
        { name: "Received Text", type: "String", direction: "output" },
        { name: "Message Count", type: "Value", direction: "output" },
      ],
      createState: wsState,
      evaluate: (ctx) => {
        const state = ctx.state as WsState;
        ensureSocket(state, str(ctx, "URL").items[0] ?? "");
        const sendText = str(ctx, "Send Text").items[0] ?? "";
        if ((num(ctx, "Send").items[0] ?? 0) >= 0.5 && sendText) {
          if (wsSend(state, sendText)) state.lastSent = sendText;
        }
        return {
          Connected: spreadFrom([state.connected ? 1 : 0]),
          "Received Text": spreadFrom([state.lastText]),
          "Message Count": spreadFrom([state.messageCount]),
        };
      },
    },
    {
      id: "osc-send",
      name: "OSC Send (Network)",
      category: "Network",
      family: "stateful",
      nilPolicy: "handle",
      alwaysEvaluate: true,
      pins: [
        { name: "URL", type: "String", direction: "input", default: [""] },
        { name: "Address", type: "String", direction: "input", default: ["/value"] },
        { name: "Values", type: "Value", direction: "input", default: [0] },
        { name: "Send", type: "Value", direction: "input", default: [0], bang: true },
        { name: "Connected", type: "Value", direction: "output" },
        { name: "Sent Count", type: "Value", direction: "output" },
      ],
      createState: () => ({ ...wsState(), sent: 0 }),
      evaluate: (ctx) => {
        const state = ctx.state as WsState & { sent: number };
        ensureSocket(state, str(ctx, "URL").items[0] ?? "");
        if ((num(ctx, "Send").items[0] ?? 0) >= 0.5) {
          const packet = encodeOsc(
            str(ctx, "Address").items[0] ?? "/value",
            num(ctx, "Values").toArray(),
          );
          if (wsSend(state, packet)) state.sent++;
        }
        return {
          Connected: spreadFrom([state.connected ? 1 : 0]),
          "Sent Count": spreadFrom([state.sent]),
        };
      },
    },
    {
      id: "osc-receive",
      name: "OSC Receive (Network)",
      category: "Network",
      family: "stateful",
      nilPolicy: "handle",
      alwaysEvaluate: true,
      pins: [
        { name: "URL", type: "String", direction: "input", default: [""] },
        { name: "Connected", type: "Value", direction: "output" },
        { name: "Address", type: "String", direction: "output" },
        { name: "Values", type: "Value", direction: "output" },
        { name: "Message Count", type: "Value", direction: "output" },
      ],
      createState: wsState,
      evaluate: (ctx) => {
        const state = ctx.state as WsState;
        ensureSocket(state, str(ctx, "URL").items[0] ?? "");
        const decoded = state.lastBinary ? decodeOsc(state.lastBinary) : null;
        return {
          Connected: spreadFrom([state.connected ? 1 : 0]),
          Address: spreadFrom([decoded?.address ?? ""]),
          Values: spreadFrom(
            (decoded?.args ?? []).map((a) =>
              typeof a === "number" ? a : a === true ? 1 : 0),
          ),
          "Message Count": spreadFrom([state.messageCount]),
        };
      },
    },
    {
      id: "midi-in",
      name: "MIDI In (Devices)",
      category: "Devices",
      family: "stateful",
      nilPolicy: "handle",
      alwaysEvaluate: true,
      pins: [
        { name: "Device", type: "String", direction: "input", default: [""] },
        { name: "Connected", type: "Value", direction: "output" },
        { name: "Device Name", type: "String", direction: "output" },
        { name: "Note", type: "Value", direction: "output" },
        { name: "Velocity", type: "Value", direction: "output" },
        { name: "Gate", type: "Value", direction: "output" },
        { name: "Controller", type: "Value", direction: "output" },
        { name: "CC Value", type: "Value", direction: "output" },
        { name: "Channel", type: "Value", direction: "output" },
      ],
      createState: () => ({
        requested: false, connected: false, deviceName: "",
        last: parseMidi([]), gate: 0,
      }),
      evaluate: (ctx) => {
        const state = ctx.state as any;
        const nav = (globalThis as any).navigator;
        if (!state.requested && nav?.requestMIDIAccess) {
          state.requested = true;
          nav.requestMIDIAccess().then((access: any) => {
            const wanted = (str(ctx, "Device").items[0] ?? "").toLowerCase();
            for (const input of access.inputs.values()) {
              if (wanted && !String(input.name).toLowerCase().includes(wanted)) continue;
              state.connected = true;
              state.deviceName = input.name ?? "";
              input.onmidimessage = (event: any) => {
                state.last = parseMidi([...event.data]);
                if (state.last.type === "noteon") state.gate = 1;
                if (state.last.type === "noteoff") state.gate = 0;
              };
            }
          }).catch(() => { state.connected = false; });
        }
        const last = state.last as MidiMessage;
        return {
          Connected: spreadFrom([state.connected ? 1 : 0]),
          "Device Name": spreadFrom([state.deviceName]),
          Note: spreadFrom([last.note]),
          Velocity: spreadFrom([last.velocity]),
          Gate: spreadFrom([state.gate]),
          Controller: spreadFrom([last.controller]),
          "CC Value": spreadFrom([last.type === "cc" ? last.value : 0]),
          Channel: spreadFrom([last.channel]),
        };
      },
    },
    {
      id: "midi-out",
      name: "MIDI Out (Devices)",
      category: "Devices",
      family: "stateful",
      nilPolicy: "handle",
      alwaysEvaluate: true,
      pins: [
        { name: "Device", type: "String", direction: "input", default: [""] },
        { name: "Note", type: "Value", direction: "input", default: [60] },
        { name: "Velocity", type: "Value", direction: "input", default: [100] },
        { name: "Channel", type: "Value", direction: "input", default: [1] },
        { name: "Send", type: "Value", direction: "input", default: [0], bang: true },
        { name: "Connected", type: "Value", direction: "output" },
        { name: "Device Name", type: "String", direction: "output" },
      ],
      createState: () => ({ requested: false, output: null, deviceName: "" }),
      evaluate: (ctx) => {
        const state = ctx.state as any;
        const nav = (globalThis as any).navigator;
        if (!state.requested && nav?.requestMIDIAccess) {
          state.requested = true;
          nav.requestMIDIAccess().then((access: any) => {
            const wanted = (str(ctx, "Device").items[0] ?? "").toLowerCase();
            for (const output of access.outputs.values()) {
              if (wanted && !String(output.name).toLowerCase().includes(wanted)) continue;
              state.output = output;
              state.deviceName = output.name ?? "";
              break;
            }
          }).catch(() => { state.output = null; });
        }
        if (state.output && (num(ctx, "Send").items[0] ?? 0) >= 0.5) {
          const channel = Math.min(16, Math.max(1, Math.round(num(ctx, "Channel").items[0] ?? 1)));
          const note = Math.min(127, Math.max(0, Math.round(num(ctx, "Note").items[0] ?? 60)));
          const velocity = Math.min(127, Math.max(0, Math.round(num(ctx, "Velocity").items[0] ?? 100)));
          state.output.send([0x90 | (channel - 1), note, velocity]);
          state.output.send([0x80 | (channel - 1), note, 0], performance.now() + 250);
        }
        return {
          Connected: spreadFrom([state.output ? 1 : 0]),
          "Device Name": spreadFrom([state.deviceName]),
        };
      },
    },
  ];
  for (const def of defs) registry.register(def);
  return registry;
}
