// Node bổ sung để chạy patch ví dụ .v4p của repo gốc (headless).
// Layer/Texture/RenderState là dữ liệu mô tả, renderer thật sẽ tiêu thụ sau.

import type { Registry, NodeDef, PinDef, EvalContext } from "./engine.ts";
import { Spread, spreadFrom, mapSpread, singleValue, binsOf } from "./spread.ts";
import * as T from "./transform.ts";

type Num = Spread<number>;
const num = (ctx: EvalContext, name: string): Num => ctx.inputs[name] as Num;
const gen = (ctx: EvalContext, name: string): Spread<unknown> =>
  ctx.inputs[name] as Spread<unknown>;

const inp = (name: string, type: PinDef["type"] = "Value", def: unknown[] = [0]): PinDef => ({
  name, type, direction: "input", default: def,
});
const out = (name: string, type: PinDef["type"] = "Value"): PinDef => ({
  name, type, direction: "output",
});
const desc: PinDef = { name: "Descriptive Name", type: "String", direction: "config", default: [""] };

function def(partial: Partial<NodeDef> & Pick<NodeDef, "id" | "name" | "category" | "evaluate">): NodeDef {
  return {
    family: "map",
    pins: [],
    ...partial,
    pins: [...(partial.pins ?? []), desc],
  } as NodeDef;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Layer {
  kind: string;
  [key: string]: unknown;
}

function layerNode(
  id: string, name: string, kind: string, extraPins: PinDef[],
  withRenderState = true,
): NodeDef {
  return def({
    id, name, category: "Canvas", family: "map", nilPolicy: "handle",
    pins: [
      inp("Transform", "Transform", []),
      ...(withRenderState ? [inp("Render State", "Generic", [])] : []),
      ...extraPins,
      out("Layer", "Generic"),
    ],
    evaluate: (ctx) => {
      const transforms = gen(ctx, "Transform");
      // Slice count = max của Transform và mọi pin dữ liệu (VD Arc Start Angle spread)
      let count = Math.max(transforms.count, withRenderState ? gen(ctx, "Render State").count : 0);
      for (const pin of extraPins) {
        if (pin.direction === "input") {
          count = Math.max(count, gen(ctx, pin.name).count);
        }
      }
      const layers: Layer[] = [];
      for (let i = 0; i < count; i++) {
        const layer: Layer = {
          kind,
          transform: transforms.count > 0 ? transforms.get(i) : T.identity(),
          renderState: withRenderState ? (gen(ctx, "Render State").get(i) ?? null) : null,
        };
        const spreads: Record<string, unknown[]> = {};
        for (const pin of extraPins) {
          if (pin.direction === "input") {
            layer[pin.name] = gen(ctx, pin.name).get(i);
            spreads[pin.name] = gen(ctx, pin.name).toArray();
          }
        }
        layer.spreads = spreads;
        layers.push(layer);
      }
      return { Layer: spreadFrom(layers) };
    },
  });
}

// Rc4Random như vvvv.js gốc (seed dạng chuỗi) để RandomSpread khớp vị trí
function rc4Random(seed: string): () => number {
  const keySchedule: number[] = [];
  for (let i = 0; i < 256; i++) keySchedule[i] = i;
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + (keySchedule[i] as number) + seed.charCodeAt(i % seed.length)) % 256;
    const t = keySchedule[i] as number;
    keySchedule[i] = keySchedule[j] as number;
    keySchedule[j] = t;
  }
  let ki = 0;
  let kj = 0;
  const getRandomByte = (): number => {
    ki = (ki + 1) % 256;
    kj = (kj + (keySchedule[ki] as number)) % 256;
    const t = keySchedule[ki] as number;
    keySchedule[ki] = keySchedule[kj] as number;
    keySchedule[kj] = t;
    return keySchedule[((keySchedule[ki] as number) + (keySchedule[kj] as number)) % 256] as number;
  };
  return () => {
    let number = 0;
    let multiplier = 1;
    for (let i = 0; i < 8; i++) {
      number += getRandomByte() * multiplier;
      multiplier *= 256;
    }
    return number / 18446744073709551616;
  };
}

function bezierNode(): NodeDef {
  return def({
    id: "bezier-canvas", name: "BezierCurve (Canvas VVVVjs)", category: "Canvas",
    family: "map", nilPolicy: "handle",
    pins: [
      inp("Transform", "Transform", []),
      inp("Render State", "Generic", []),
      inp("X"), inp("Y"), inp("Control 1 X"), inp("Control 1 Y"),
      inp("Control 2 X"), inp("Control 2 Y"), inp("BinSize", "Value", [-1]),
      out("Layer", "Generic"),
    ],
    evaluate: (ctx) => {
      // Như gốc: BinSize chia đỉnh thành bin, mỗi bin một layer,
      // transform/renderState theo chỉ số bin, đỉnh lấy modulo spread
      const transforms = gen(ctx, "Transform");
      const binSizes = num(ctx, "BinSize");
      const fields = ["X", "Y", "Control 1 X", "Control 1 Y", "Control 2 X", "Control 2 Y"];
      if ((binSizes.get(0) as number) === 0) return { Layer: spreadFrom([]) };
      const maxSpread = Math.max(
        transforms.count, binSizes.count, gen(ctx, "Render State").count,
        ...fields.map((f) => num(ctx, f).count),
      );
      const layers: Layer[] = [];
      let binNum = 0;
      let subIndex = 0;
      let current: Layer | null = null;
      const binSizeAt = (i: number) => (binSizes.get(i) as number) ?? -1;
      for (
        let j = 0;
        j < maxSpread ||
        (binSizeAt(0) > 0 && (subIndex > 0 || (transforms.count > 0 && binNum % transforms.count > 0)));
        j++
      ) {
        if (subIndex === 0) {
          current = {
            kind: "bezier",
            transform: transforms.count > 0 ? transforms.get(binNum) : T.identity(),
            renderState: gen(ctx, "Render State").get(binNum) ?? null,
            spreads: Object.fromEntries(fields.map((f) => [f, [] as unknown[]])),
          };
          layers.push(current);
        }
        const spreads = (current as Layer).spreads as Record<string, unknown[]>;
        for (const f of fields) {
          (spreads[f] as unknown[]).push(num(ctx, f).get(j) ?? 0);
        }
        subIndex++;
        if (binSizeAt(0) > 0 && subIndex >= binSizeAt(binNum)) {
          binNum++;
          subIndex = 0;
        }
        if (j > 100000) break;
      }
      return { Layer: spreadFrom(layers) };
    },
  });
}

export interface RenderState {
  fillColor: number[]; strokeColor: number[]; lineWidth: number;
  lineCap: string; lineJoin: string;
  shadowColor: number[]; shadowBlur: number;
  shadowOffsetX: number; shadowOffsetY: number;
  blendMode: string;
  gradient: null | {
    startX: number; startY: number; endX: number; endY: number;
    colors: number[][]; positions: number[];
  };
}
export const defaultRenderState = (): RenderState => ({
  fillColor: [1, 1, 1, 1], strokeColor: [0, 0, 0, 0], lineWidth: 1,
  lineCap: "butt", lineJoin: "miter",
  shadowColor: [0, 0, 0, 1], shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
  blendMode: "source-over", gradient: null,
});

function renderStateNode(
  id: string, name: string, extraPins: PinDef[],
  apply: (state: RenderState, ctx: EvalContext, i: number) => void,
  excludeFromCount: string[] = [],
): NodeDef {
  return def({
    id, name, category: "Canvas RenderState", family: "map", nilPolicy: "handle",
    pins: [inp("Render State In", "Generic", []), ...extraPins, out("Render State Out", "Generic")],
    evaluate: (ctx) => {
      const base = gen(ctx, "Render State In");
      let count = base.count;
      for (const pin of extraPins) {
        if (pin.direction === "input" && !excludeFromCount.includes(pin.name)) {
          count = Math.max(count, gen(ctx, pin.name).count);
        }
      }
      count = Math.max(1, count);
      const states: RenderState[] = [];
      for (let i = 0; i < count; i++) {
        const inherited = base.get(i) as RenderState | undefined;
        const state: RenderState = inherited
          ? { ...inherited, gradient: inherited.gradient ? { ...inherited.gradient } : null }
          : defaultRenderState();
        apply(state, ctx, i);
        states.push(state);
      }
      return { "Render State Out": spreadFrom(states) };
    },
  });
}

function transformNode(
  id: string, name: string, make: (ctx: EvalContext, i: number) => T.Mat4,
  extraPins: PinDef[],
): NodeDef {
  return def({
    id, name, category: "Transform", family: "map", nilPolicy: "handle",
    pins: [inp("Transform In", "Transform", []), ...extraPins, out("Transform Out", "Transform")],
    evaluate: (ctx) => {
      const parent = gen(ctx, "Transform In") as Spread<T.Mat4>;
      const counts = extraPins
        .filter((p) => p.direction === "input")
        .map((p) => gen(ctx, p.name).count);
      const count = Math.max(1, parent.count, ...counts);
      const result: T.Mat4[] = [];
      for (let i = 0; i < count; i++) {
        const local = make(ctx, i);
        result.push(parent.count > 0 ? T.multiply(parent.get(i) as T.Mat4, local) : local);
      }
      return { "Transform Out": spreadFrom(result) };
    },
  });
}

export function registerExtra(registry: Registry): Registry {
  const r = (d: NodeDef, aliases: string[] = []): void => {
    registry.register(d);
    for (const alias of aliases) registry.alias(alias, d.id);
  };

  // ---- Value / Boolean / String ----
  r(def({
    id: "select-value", name: "Select (Value)", category: "Value", nilPolicy: "handle",
    pins: [inp("Input"), inp("Select", "Value", [1]), out("Output"), out("Former Slice")],
    evaluate: (ctx) => {
      const input = num(ctx, "Input");
      const select = num(ctx, "Select");
      const output: number[] = [];
      const former: number[] = [];
      const count = Math.max(input.count, select.count);
      for (let i = 0; i < count; i++) {
        const times = Math.floor((select.get(i) as number) ?? 0);
        for (let j = 0; j < times; j++) {
          output.push((input.get(i) as number) ?? 0);
          former.push(i);
        }
      }
      return { Output: spreadFrom(output), "Former Slice": spreadFrom(former) };
    },
  }), ["Select (Value)"]);

  r(def({
    id: "switch-value", name: "Switch (Value Input)", category: "Value", nilPolicy: "handle",
    pins: [inp("Input 1"), inp("Input 2"), inp("Switch"), out("Output")],
    evaluate: (ctx) => {
      const a = num(ctx, "Input 1");
      const b = num(ctx, "Input 2");
      const sw = num(ctx, "Switch");
      const count = Math.max(a.count, b.count, sw.count);
      return {
        Output: spreadFrom(Array.from({ length: count }, (_, i) =>
          Math.round(Math.abs((sw.get(i) as number) ?? 0)) % 2 === 1
            ? ((b.get(i) as number) ?? 0)
            : ((a.get(i) as number) ?? 0))),
      };
    },
  }), ["Switch (Value Input)"]);

  r(def({
    id: "gt-value", name: "GT (Value)", category: "Value",
    pins: [inp("Input 1"), inp("Input 2"), out("Output")],
    evaluate: (ctx) => ({
      Output: mapSpread([num(ctx, "Input 1"), num(ctx, "Input 2")], (a, b) => (a > b ? 1 : 0)),
    }),
  }), ["GT (Value)"]);
  r(def({
    id: "eq-value", name: "EQ (Value)", category: "Value",
    pins: [inp("Input 1"), inp("Input 2"), inp("Epsilon"), out("Output"), out("Inverse Output")],
    evaluate: (ctx) => {
      const a = num(ctx, "Input 1");
      const b = num(ctx, "Input 2");
      const eps = num(ctx, "Epsilon");
      const count = Math.max(a.count, b.count, eps.count);
      const output = Array.from({ length: count }, (_, i) =>
        Math.abs(((a.get(i) as number) ?? 0) - ((b.get(i) as number) ?? 0)) <=
          ((eps.get(i) as number) ?? 0) ? 1 : 0);
      return {
        Output: spreadFrom(output),
        "Inverse Output": spreadFrom(output.map((v) => 1 - v)),
      };
    },
  }), ["EQ (Value)"]);

  r(def({
    id: "map-value", name: "Map (Value)", category: "Value",
    pins: [
      inp("Input", "Value", [0.5]), inp("Source Minimum"), inp("Source Maximum", "Value", [1]),
      inp("Destination Minimum"), inp("Destination Maximum", "Value", [1]),
      inp("Mapping", "Enum", ["Float"]), out("Output"),
    ],
    evaluate: (ctx) => {
      const input = num(ctx, "Input");
      const sMin = num(ctx, "Source Minimum");
      const sMax = num(ctx, "Source Maximum");
      const dMin = num(ctx, "Destination Minimum");
      const dMax = num(ctx, "Destination Maximum");
      const mapping = gen(ctx, "Mapping") as Spread<string>;
      const count = Math.max(input.count, sMin.count, sMax.count, dMin.count, dMax.count, mapping.count);
      const output: number[] = [];
      for (let i = 0; i < count; i++) {
        const lo = (sMin.get(i) as number) ?? 0;
        const hi = (sMax.get(i) as number) ?? 1;
        const dLo = (dMin.get(i) as number) ?? 0;
        const dHi = (dMax.get(i) as number) ?? 1;
        let t = (((input.get(i) as number) ?? 0) - lo) / (hi - lo);
        const mode = String(mapping.get(i) ?? "Float");
        if (mode === "Clamp") t = Math.min(1, Math.max(0, t));
        else if (mode === "Wrap") t = ((t % 1) + 1) % 1;
        output.push(dLo + t * (dHi - dLo));
      }
      return { Output: spreadFrom(output) };
    },
  }), ["Map (Value)"]);

  r(def({
    id: "abs-complex", name: "Abs (Complex)", category: "Complex",
    pins: [inp("Input Real"), inp("Input Imagiary"), out("Output")],
    evaluate: (ctx) => ({
      Output: mapSpread([num(ctx, "Input Real"), num(ctx, "Input Imagiary")],
        (re, im) => Math.hypot(re, im)),
    }),
  }), ["Abs (Complex)"]);

  r(def({
    id: "not-boolean", name: "NOT (Boolean)", category: "Boolean",
    pins: [inp("Input", "Value", [1]), out("Output")],
    evaluate: (ctx) => ({ Output: num(ctx, "Input").map((x) => 1 - Math.round(x)) }),
  }), ["NOT (Boolean)"]);

  r(def({
    id: "or-boolean-spectral", name: "OR (Boolean Spectral)", category: "Boolean",
    family: "reduce-bin", nilPolicy: "handle",
    pins: [inp("Input"), inp("Bin Size", "Value", [-1]), out("Output")],
    evaluate: (ctx) => {
      const bins = binsOf(num(ctx, "Input"), num(ctx, "Bin Size")) ?? [];
      return { Output: spreadFrom(bins.map((b) => (b.some((x) => x >= 0.5) ? 1 : 0))) };
    },
  }), ["OR (Boolean Spectral)"]);

  r(def({
    id: "add-string", name: "Add (String)", category: "String",
    pins: [
      inp("Input 1", "String", ["text"]), inp("Input 2", "String", ["text"]),
      inp("Intersperse String", "String", [""]), out("Output", "String"),
    ],
    evaluate: (ctx) => {
      const a = gen(ctx, "Input 1") as Spread<string>;
      const b = gen(ctx, "Input 2") as Spread<string>;
      const mid = gen(ctx, "Intersperse String") as Spread<string>;
      const count = Math.max(a.count, b.count, mid.count);
      return {
        Output: spreadFrom(Array.from({ length: count }, (_, i) =>
          String(a.get(i) ?? "") + String(mid.get(i) ?? "") + String(b.get(i) ?? ""))),
      };
    },
  }), ["Add (String)"]);

  r(def({
    id: "count-value", name: "Count (Value)", category: "Value", nilPolicy: "handle",
    family: "reduce-bin",
    pins: [inp("Input", "Generic", [0]), out("Count"), out("High")],
    evaluate: (ctx) => ({
      Count: spreadFrom([gen(ctx, "Input").count]),
      High: spreadFrom([gen(ctx, "Input").count - 1]),
    }),
  }), ["Count (Value)"]);

  // ---- Spreads ----
  r(def({
    id: "random-spread", name: "RandomSpread (Spreads)", category: "Spreads",
    family: "generate", nilPolicy: "handle",
    pins: [
      inp("Input"), inp("Width", "Value", [1]), inp("Random Seed"),
      { name: "Spread Count", type: "Value", direction: "input", cardinality: "single", default: [1] },
      out("Output"),
    ],
    evaluate: (ctx) => {
      const count = Math.max(0, Math.floor(singleValue(num(ctx, "Spread Count"), 1)));
      const center = singleValue(num(ctx, "Input"), 0);
      const width = singleValue(num(ctx, "Width"), 1);
      const seed = Math.floor(singleValue(num(ctx, "Random Seed"), 0));
      const rng = rc4Random(String(seed));
      return {
        Output: spreadFrom(
          Array.from({ length: count }, () => rng() * width - width / 2 + center),
        ),
      };
    },
  }), ["RandomSpread (Spreads)"]);

  r(def({
    id: "circular-spread", name: "CircularSpread (Spreads)", category: "Spreads",
    family: "generate", nilPolicy: "handle",
    pins: [
      inp("Input X"), inp("Input Y"), inp("Width", "Value", [1]), inp("Height", "Value", [1]),
      inp("Factor", "Value", [1]), inp("Phase"),
      { name: "Spread Count", type: "Value", direction: "input", cardinality: "single", default: [1] },
      out("Output X"), out("Output Y"),
    ],
    evaluate: (ctx) => {
      const count = Math.max(0, Math.floor(singleValue(num(ctx, "Spread Count"), 1)));
      const inputX = num(ctx, "Input X");
      const inputY = num(ctx, "Input Y");
      const w = singleValue(num(ctx, "Width"), 1) * 0.5;
      const h = singleValue(num(ctx, "Height"), 1) * 0.5;
      const factor = singleValue(num(ctx, "Factor"), 1);
      const phase = singleValue(num(ctx, "Phase"), 0) * Math.PI * 2;
      const xs: number[] = [];
      const ys: number[] = [];
      const centers = Math.max(inputX.count, inputY.count, 1);
      for (let c = 0; c < centers; c++) {
        const cx = (inputX.get(c) as number) ?? 0;
        const cy = (inputY.get(c) as number) ?? 0;
        for (let i = 0; i < count; i++) {
          const angle = phase + Math.PI * 2 * (i / count) * factor;
          xs.push(cx + Math.cos(angle) * w);
          ys.push(cy + Math.sin(angle) * h);
        }
      }
      return { "Output X": spreadFrom(xs), "Output Y": spreadFrom(ys) };
    },
  }), ["CircularSpread (Spreads)"]);

  r(def({
    id: "swap-dim", name: "SwapDim (Spreads)", category: "Spreads",
    family: "reshape", nilPolicy: "handle",
    pins: [
      inp("Input", "Generic", []), inp("Column Count"), inp("Row Count"),
      out("Output", "Generic"),
    ],
    evaluate: (ctx) => {
      const input = gen(ctx, "Input");
      const cols = Math.floor(singleValue(num(ctx, "Column Count"), 0));
      const rows = Math.floor(singleValue(num(ctx, "Row Count"), 0));
      const result: unknown[] = [];
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          result.push(input.get(col * rows + row));
        }
      }
      return { Output: spreadFrom(result) };
    },
  }), ["SwapDim (Spreads)"]);

  // ---- Animation ----
  r(def({
    id: "linear-filter", name: "LinearFilter (Animation)", category: "Animation",
    family: "stateful", alwaysEvaluate: true, nilPolicy: "handle",
    pins: [
      inp("Go To Position"), inp("FilterTime", "Value", [1]),
      out("Position Out"), out("Velocity Out"), out("Acceleration Out"),
    ],
    createState: () => ({
      pos: [] as number[], velocity: [] as number[], prevTarget: [] as (number | undefined)[],
    }),
    evaluate: (ctx) => {
      const state = ctx.state as {
        pos: number[]; velocity: number[]; prevTarget: (number | undefined)[];
      };
      const target = num(ctx, "Go To Position");
      const filterTime = num(ctx, "FilterTime");
      const count = Math.max(target.count, filterTime.count);
      const output: number[] = [];
      for (let i = 0; i < count; i++) {
        const goal = (target.get(i) as number) ?? 0;
        if (state.pos[i] === undefined) {
          state.pos[i] = goal;
          state.velocity[i] = 0;
        }
        if (state.prevTarget[i] !== goal) {
          const time = (filterTime.get(i) as number) ?? 1;
          state.velocity[i] = time > 0 ? (goal - (state.pos[i] as number)) / time : 0;
          if (time <= 0) state.pos[i] = goal;
          state.prevTarget[i] = goal;
        }
        const velocity = state.velocity[i] as number;
        if (velocity !== 0) {
          let next = (state.pos[i] as number) + velocity * ctx.delta;
          if ((velocity > 0 && next >= goal) || (velocity < 0 && next <= goal)) {
            next = goal;
            state.velocity[i] = 0;
          }
          state.pos[i] = next;
        }
        output.push(state.pos[i] as number);
      }
      return {
        "Position Out": spreadFrom(output),
        "Velocity Out": spreadFrom([0]),
        "Acceleration Out": spreadFrom([0]),
      };
    },
  }), ["LinearFilter (Animation)"]);

  r(def({
    id: "tog-edge", name: "TogEdge (Animation)", category: "Animation",
    family: "stateful", alwaysEvaluate: true, nilPolicy: "handle",
    pins: [
      inp("Input"), inp("Bang On Create", "Value", [0]),
      { name: "Up Edge", type: "Value", direction: "output", bang: true },
      { name: "Down Edge", type: "Value", direction: "output", bang: true },
    ],
    createState: () => ({ prev: null as number[] | null }),
    evaluate: (ctx) => {
      const state = ctx.state as { prev: number[] | null };
      const input = num(ctx, "Input");
      const up: number[] = [];
      const down: number[] = [];
      for (let i = 0; i < input.count; i++) {
        const now = (input.get(i) as number) >= 0.5;
        const before = state.prev ? (state.prev[i] ?? 0) >= 0.5 : false;
        up.push(now && !before ? 1 : 0);
        down.push(!now && before ? 1 : 0);
      }
      state.prev = input.toArray();
      return { "Up Edge": spreadFrom(up), "Down Edge": spreadFrom(down) };
    },
  }), ["TogEdge (Animation)"]);

  r(def({
    id: "change-animation", name: "Change (Animation)", category: "Animation",
    family: "stateful", alwaysEvaluate: true, nilPolicy: "handle",
    pins: [
      inp("Input", "Generic", []),
      { name: "OnChange", type: "Value", direction: "output", bang: true },
    ],
    createState: () => ({ prev: null as unknown[] | null }),
    evaluate: (ctx) => {
      const state = ctx.state as { prev: unknown[] | null };
      const input = gen(ctx, "Input");
      const output = input.items.map((v, i) =>
        state.prev === null || v !== state.prev[i] ? 1 : 0);
      state.prev = input.toArray();
      return { OnChange: spreadFrom(output) };
    },
  }), ["Change (Animation)"]);

  r(def({
    id: "delay-animation", name: "Delay (Animation)", category: "Animation",
    family: "stateful", alwaysEvaluate: true, nilPolicy: "handle",
    pins: [inp("Input"), inp("Time", "Value", [1]), inp("Insert", "Value", [1]), out("Output")],
    createState: () => ({
      samples: [] as { at: number; values: number[] }[],
      prevInput: null as string | null,
    }),
    evaluate: (ctx) => {
      const state = ctx.state as {
        samples: { at: number; values: number[] }[]; prevInput: string | null;
      };
      const input = num(ctx, "Input");
      const time = num(ctx, "Time");
      const insert = singleValue(num(ctx, "Insert"), 1) >= 0.5;
      const key = input.toArray().join(",");
      if (insert && key !== state.prevInput) {
        state.samples.push({ at: ctx.time, values: input.toArray() });
        if (state.samples.length > 1024) state.samples.shift();
        state.prevInput = key;
      }
      const count = Math.max(input.count, time.count);
      const output: number[] = [];
      for (let i = 0; i < count; i++) {
        const wanted = ctx.time - ((time.get(i) as number) ?? 0);
        let value = 0;
        for (const sample of state.samples) {
          if (sample.at <= wanted) value = sample.values[i % Math.max(1, sample.values.length)] ?? 0;
          else break;
        }
        output.push(value);
      }
      return { Output: spreadFrom(output) };
    },
  }), ["Delay (Animation)"]);

  r(def({
    id: "adsr", name: "ADSR (Animation)", category: "Animation",
    family: "stateful", alwaysEvaluate: true, nilPolicy: "handle",
    pins: [
      inp("Input"), inp("Attack Time", "Value", [0.1]), inp("Decay Time", "Value", [0.1]),
      inp("Sustain Level", "Value", [0.5]), inp("Release Time", "Value", [0.5]), out("Output"),
    ],
    createState: () => ({ level: 0, phase: "idle", prevInput: 0 }),
    evaluate: (ctx) => {
      const state = ctx.state as { level: number; phase: string; prevInput: number };
      const input = singleValue(num(ctx, "Input"), 0);
      const attack = Math.max(0.0001, singleValue(num(ctx, "Attack Time"), 0.1));
      const decay = Math.max(0.0001, singleValue(num(ctx, "Decay Time"), 0.1));
      const sustain = singleValue(num(ctx, "Sustain Level"), 0.5);
      const release = Math.max(0.0001, singleValue(num(ctx, "Release Time"), 0.5));
      if (input >= 0.5 && state.prevInput < 0.5) state.phase = "attack";
      if (input < 0.5 && state.prevInput >= 0.5) state.phase = "release";
      state.prevInput = input;
      if (state.phase === "attack") {
        state.level += ctx.delta / attack;
        if (state.level >= 1) { state.level = 1; state.phase = "decay"; }
      } else if (state.phase === "decay") {
        state.level -= (ctx.delta / decay) * (1 - sustain);
        if (state.level <= sustain) { state.level = sustain; state.phase = "sustain"; }
      } else if (state.phase === "release") {
        state.level -= ctx.delta / release;
        if (state.level <= 0) { state.level = 0; state.phase = "idle"; }
      }
      return { Output: spreadFrom([state.level]) };
    },
  }), ["ADSR (Animation)"]);

  // ---- Vector / Color ----
  // Vector Join trong VVVV là spread Value xen kẽ phẳng, không phải slice vector.
  r(def({
    id: "vector-2d-join", name: "Vector (2d Join)", category: "Vector",
    pins: [inp("X"), inp("Y"), out("XY")],
    evaluate: (ctx) => {
      const x = num(ctx, "X");
      const y = num(ctx, "Y");
      if (x.isNil || y.isNil) return { XY: spreadFrom([]) };
      const n = Math.max(x.count, y.count);
      const result: number[] = [];
      for (let i = 0; i < n; i++) result.push(x.get(i) as number, y.get(i) as number);
      return { XY: spreadFrom(result) };
    },
  }), ["Vector (2d Join)"]);

  r(def({
    id: "vector-3d-join", name: "Vector (3d Join)", category: "Vector",
    pins: [inp("X"), inp("Y"), inp("Z"), out("XYZ")],
    evaluate: (ctx) => {
      const x = num(ctx, "X");
      const y = num(ctx, "Y");
      const z = num(ctx, "Z");
      if (x.isNil || y.isNil || z.isNil) return { XYZ: spreadFrom([]) };
      const n = Math.max(x.count, y.count, z.count);
      const result: number[] = [];
      for (let i = 0; i < n; i++) {
        result.push(x.get(i) as number, y.get(i) as number, z.get(i) as number);
      }
      return { XYZ: spreadFrom(result) };
    },
  }), ["Vector (3d Join)"]);

  r(def({
    id: "vector-2d-split", name: "Vector (2d Split)", category: "Vector",
    nilPolicy: "handle",
    pins: [inp("XY"), out("X"), out("Y")],
    evaluate: (ctx) => {
      const xy = num(ctx, "XY");
      return {
        X: spreadFrom(xy.items.filter((_, i) => i % 2 === 0)),
        Y: spreadFrom(xy.items.filter((_, i) => i % 2 === 1)),
      };
    },
  }), ["Vector (2d Split)"]);

  r(def({
    id: "rgb-join", name: "RGB (Color Join)", category: "Color",
    pins: [
      inp("Red", "Value", [1]), inp("Green", "Value", [1]), inp("Blue", "Value", [1]),
      inp("Alpha", "Value", [1]), out("Output", "Color"),
    ],
    evaluate: (ctx) => ({
      Output: mapSpread(
        [num(ctx, "Red"), num(ctx, "Green"), num(ctx, "Blue"), num(ctx, "Alpha")],
        (red, green, blue, alpha) => [red || 0, green || 0, blue || 0, alpha || 0],
      ),
    }),
  }), ["RGB (Color Join)"]);

  r(def({
    id: "hsv-join", name: "HSV (Color Join)", category: "Color",
    pins: [
      inp("Hue"), inp("Saturation", "Value", [1]), inp("Value", "Value", [1]),
      inp("Alpha", "Value", [1]), out("Output", "Color"),
    ],
    evaluate: (ctx) => ({
      Output: mapSpread(
        [num(ctx, "Hue"), num(ctx, "Saturation"), num(ctx, "Value"), num(ctx, "Alpha")],
        (h, s, v, alpha) => {
          const hue = ((h % 1) + 1) % 1;
          const i = Math.floor(hue * 6);
          const f = hue * 6 - i;
          const p = v * (1 - s);
          const q = v * (1 - f * s);
          const t = v * (1 - (1 - f) * s);
          const rgb = [
            [v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q],
          ][i % 6] as number[];
          return [...rgb, alpha];
        },
      ),
    }),
  }), ["HSV (Color Join)"]);

  // ---- Transform ----
  const xyz = [inp("X"), inp("Y"), inp("Z")];
  r(transformNode("translate", "Translate (Transform)",
    (ctx, i) => T.translation(num(ctx, "X").get(i) ?? 0, num(ctx, "Y").get(i) ?? 0, num(ctx, "Z").get(i) ?? 0),
    xyz), ["Translate (Transform)"]);
  r(transformNode("scale", "Scale (Transform)",
    (ctx, i) => T.scaling(num(ctx, "X").get(i) ?? 1, num(ctx, "Y").get(i) ?? 1, num(ctx, "Z").get(i) ?? 1),
    [inp("X", "Value", [1]), inp("Y", "Value", [1]), inp("Z", "Value", [1])]),
    ["Scale (Transform)"]);
  r(transformNode("rotate", "Rotate (Transform)",
    (ctx, i) => T.rotation(num(ctx, "X").get(i) ?? 0, num(ctx, "Y").get(i) ?? 0, num(ctx, "Z").get(i) ?? 0),
    xyz), ["Rotate (Transform)"]);
  r(transformNode("perspective", "Perspective (Transform)",
    (ctx, i) => T.perspective(
      num(ctx, "FOV").get(i) ?? 0.25,
      num(ctx, "Near Plane").get(i) ?? 0.05,
      num(ctx, "Far Plane").get(i) ?? 100,
    ),
    [inp("FOV", "Value", [0.25]), inp("Near Plane", "Value", [0.05]), inp("Far Plane", "Value", [100])]),
    ["Perspective (Transform)"]);

  // ---- Canvas layer / render state / renderer ----
  r(layerNode("quad-canvas", "Quad (Canvas VVVVjs)", "quad", [
    inp("Color", "Color", [[1, 1, 1, 1]]), inp("Texture", "Generic", []),
  ], false), ["Quad (Canvas VVVVjs)", "Quad (DX9)"]);
  r(layerNode("arc-canvas", "Arc (Canvas VVVVjs)", "arc", [
    inp("Start Angle"), inp("End Angle", "Value", [0.5]),
  ]), ["Arc (Canvas VVVVjs)"]);
  r(layerNode("text-canvas", "Text (Canvas VVVVjs)", "text", [
    inp("Text", "String", ["VVVV.js"]), inp("Font", "String", ["10px sans-serif"]),
    inp("Align", "Enum", ["start"]), inp("Baseline", "Enum", ["alphabetic"]),
  ]), ["Text (Canvas VVVVjs)"]);
  r(bezierNode(), ["BezierCurve (Canvas VVVVjs)"]);

  r(def({
    id: "group-canvas", name: "Group (Canvas VVVVjs)", category: "Canvas",
    family: "reshape", nilPolicy: "handle",
    dynamicInputs: {
      configPin: "Input Count", prefix: "Layer ", type: "Generic",
      defaultCount: 2, min: 1, max: 64, defaultValue: [],
    },
    pins: [
      inp("Layer 1", "Generic", []), inp("Layer 2", "Generic", []),
      out("Layer", "Generic"),
      { name: "Input Count", type: "Value", direction: "config", default: [2] },
    ],
    evaluate: (ctx) => {
      const layers: unknown[] = [];
      const names = Object.keys(ctx.inputs)
        .filter((k) => /^Layer \d+$/.test(k))
        .sort((a, b) => Number(a.slice(6)) - Number(b.slice(6)));
      for (const name of names) layers.push(...gen(ctx, name).items);
      return { Layer: spreadFrom(layers) };
    },
  }), ["Group (Canvas VVVVjs)"]);

  const colorAt = (ctx: EvalContext, name: string, i: number): number[] =>
    (gen(ctx, name).get(i) as number[]) ?? [1, 1, 1, 1];
  r(renderStateNode("fill-canvas", "Fill (Canvas VVVVjs RenderState)",
    [inp("Color", "Color", [[1, 1, 1, 1]])],
    (state, ctx, i) => { state.fillColor = colorAt(ctx, "Color", i); }),
    ["Fill (Canvas VVVVjs RenderState)"]);
  r(renderStateNode("stroke-canvas", "Stroke (Canvas VVVVjs RenderState)", [
    inp("Color", "Color", [[1, 1, 1, 1]]), inp("Width", "Value", [1]),
    inp("Cap Style", "Enum", ["butt"]), inp("Join Style", "Enum", ["miter"]),
  ], (state, ctx, i) => {
    state.strokeColor = colorAt(ctx, "Color", i);
    state.lineWidth = (num(ctx, "Width").get(i) as number) ?? 1;
    state.lineCap = String(gen(ctx, "Cap Style").get(i) ?? "butt");
    state.lineJoin = String(gen(ctx, "Join Style").get(i) ?? "miter");
  }), ["Stroke (Canvas VVVVjs RenderState)"]);
  r(renderStateNode("shadow-canvas", "Shadow (Canvas VVVVjs RenderState)", [
    inp("Color", "Color", [[0, 0, 0, 1]]), inp("Blur"), inp("Offset X"), inp("Offset Y"),
  ], (state, ctx, i) => {
    state.shadowColor = colorAt(ctx, "Color", i);
    state.shadowBlur = (num(ctx, "Blur").get(i) as number) ?? 0;
    state.shadowOffsetX = (num(ctx, "Offset X").get(i) as number) ?? 0;
    state.shadowOffsetY = (num(ctx, "Offset Y").get(i) as number) ?? 0;
  }), ["Shadow (Canvas VVVVjs RenderState)"]);
  r(renderStateNode("blend-canvas", "Blend (Canvas VVVVjs RenderState)", [
    inp("Mode", "Enum", ["source-over"]),
  ], (state, ctx, i) => {
    state.blendMode = String(gen(ctx, "Mode").get(i) ?? "source-over");
  }), ["Blend (Canvas VVVVjs RenderState)"]);
  r(renderStateNode("linear-gradient", "LinearGradient (Canvas VVVVjs RenderState)", [
    inp("Start X"), inp("Start Y"), inp("End X"), inp("End Y"),
    inp("Colors", "Color", [[1, 1, 1, 1], [0, 0, 0, 1]]),
    inp("Color Positions", "Value", [0, 1]),
  ], (state, ctx, i) => {
    state.gradient = {
      startX: (num(ctx, "Start X").get(i) as number) ?? 0,
      startY: (num(ctx, "Start Y").get(i) as number) ?? 0,
      endX: (num(ctx, "End X").get(i) as number) ?? 0,
      endY: (num(ctx, "End Y").get(i) as number) ?? 0,
      colors: gen(ctx, "Colors").toArray() as number[][],
      positions: num(ctx, "Color Positions").toArray(),
    };
  }, ["Colors", "Color Positions"]), ["LinearGradient (Canvas VVVVjs RenderState)"]);

  const renderer = (id: string, name: string): NodeDef => def({
    id, name, category: "Renderer", family: "sink", nilPolicy: "handle",
    alwaysEvaluate: true,
    pins: [
      inp("Layers", "Generic", []), inp("Background Color", "Color", []),
      inp("Backbuffer Width", "Value", [512]), inp("Backbuffer Height", "Value", [512]),
      inp("Clear", "Value", [1]), inp("View", "Transform", []),
      inp("Projection", "Transform", []), inp("View Transform", "Transform", []),
      inp("Projection Transform", "Transform", []),
      out("Canvas Out", "Generic"),
    ],
    createState: () => ({ drawList: [] as unknown[], frames: 0 }),
    evaluate: (ctx) => {
      const state = ctx.state as { drawList: unknown[]; frames: number };
      state.drawList = gen(ctx, "Layers").toArray();
      state.frames++;
      return { "Canvas Out": spreadFrom([{ kind: "canvas" }]) };
    },
  });
  r(renderer("renderer-canvas", "Renderer (Canvas VVVVjs)"), ["Renderer (Canvas VVVVjs)"]);
  r(renderer("renderer-ex9", "Renderer (EX9)"), ["Renderer (EX9)", "RENDERER (EX9)"]);

  // ---- Texture / media / system placeholder có hành vi tối thiểu ----
  const textureNode = (id: string, name: string): NodeDef => def({
    id, name, category: "Texture", family: "source", nilPolicy: "handle",
    alwaysEvaluate: true,
    pins: [
      inp("Filename", "String", []), out("Texture Out", "Generic"),
      out("Width"), out("Height"), out("Up and Running"),
    ],
    evaluate: (ctx) => {
      const filenames = gen(ctx, "Filename") as Spread<string>;
      const info = (globalThis as Record<string, unknown>).__vvvvTextureInfo as
        Map<string, { width: number; height: number; loaded: boolean }> | undefined;
      const textures: unknown[] = [];
      const widths: number[] = [];
      const heights: number[] = [];
      const running: number[] = [];
      for (let i = 0; i < filenames.count; i++) {
        const filename = String(filenames.get(i) ?? "");
        const entry = info?.get(filename);
        textures.push({ kind: "texture", filename, loaded: entry?.loaded ?? false });
        widths.push(entry?.width ?? 0);
        heights.push(entry?.height ?? 0);
        running.push(entry?.loaded ? 1 : 0);
      }
      return {
        "Texture Out": spreadFrom(textures),
        Width: spreadFrom(widths),
        Height: spreadFrom(heights),
        "Up and Running": spreadFrom(running),
      };
    },
  });
  r(textureNode("file-texture", "FileTexture"),
    ["FileTexture (HTML5 VVVVjs)", "FileTexture (EX9.Texture)", "FileTexture (Canvas VVVVjs)"]);

  r(def({
    id: "dx9-texture", name: "DX9Texture (EX9.Texture)", category: "Texture",
    family: "map", nilPolicy: "handle",
    pins: [inp("Source", "Generic", []), out("Texture Out", "Generic")],
    evaluate: (ctx) => ({ "Texture Out": gen(ctx, "Source") }),
  }), ["DX9Texture (EX9.Texture)"]);

  r(def({
    id: "grid-geometry", name: "Grid (EX9.Geometry)", category: "Geometry",
    family: "source", nilPolicy: "handle",
    pins: [
      inp("Resolution X", "Value", [10]), inp("Resolution Y", "Value", [10]),
      out("Mesh", "Generic"),
    ],
    evaluate: (ctx) => ({
      Mesh: spreadFrom([{
        kind: "grid",
        resolutionX: singleValue(num(ctx, "Resolution X"), 10),
        resolutionY: singleValue(num(ctx, "Resolution Y"), 10),
      }]),
    }),
  }), ["Grid (EX9.Geometry)"]);

  r(def({
    id: "mouse", name: "Mouse (System Global)", category: "System", family: "source",
    alwaysEvaluate: true, nilPolicy: "handle",
    pins: [
      out("X"), out("Y"), out("Mouse Wheel"),
      out("Left Button"), out("Middle Button"), out("Right Button"),
    ],
    evaluate: () => {
      const mouse = ((globalThis as Record<string, unknown>).__vvvvMouse ?? {}) as
        Record<string, number>;
      return {
        X: spreadFrom([mouse.x ?? 0]),
        Y: spreadFrom([mouse.y ?? 0]),
        "Mouse Wheel": spreadFrom([mouse.wheel ?? 0]),
        "Left Button": spreadFrom([mouse.lb ?? 0]),
        "Middle Button": spreadFrom([mouse.mb ?? 0]),
        "Right Button": spreadFrom([mouse.rb ?? 0]),
      };
    },
  }), ["Mouse (System Global)", "Mouse (System Window)"]);

  // Sink không thực thi tác vụ ngoài: chỉ ghi lại, không chạy lệnh/ghi file.
  const noopSink = (id: string, name: string, pins: PinDef[]): NodeDef => def({
    id, name, category: "System", family: "sink", nilPolicy: "handle",
    pins,
    createState: () => ({ calls: 0 }),
    evaluate: (ctx) => {
      (ctx.state as { calls: number }).calls++;
      return undefined;
    },
  });
  r(noopSink("shell-execute", "ShellExecute (Windows)", [
    inp("File", "String", [""]), inp("Do Execute"),
  ]), ["ShellExecute (Windows)"]);
  r(noopSink("writer-string", "Writer (String)", [
    inp("Filename", "String", [""]), inp("Content", "String", [""]),
    inp("Append"), inp("Write"),
  ]), ["Writer (String)"]);
  r(noopSink("audio-out", "AudioOut (HTML5 VVVVjs)", [
    inp("Audio", "Generic", []), inp("Volume", "Value", [0.5]),
  ]), ["AudioOut (HTML5 VVVVjs)"]);

  r(def({
    id: "file-stream", name: "FileStream (HTML5 VVVVjs)", category: "Media",
    family: "source", nilPolicy: "handle", alwaysEvaluate: true,
    pins: [
      inp("Filename", "String", [""]), inp("Play", "Value", [1]), inp("Loop"),
      inp("Do Seek"), inp("Seek Position"), inp("Start Time"),
      inp("End Time", "Value", [-1]),
      out("Video", "Generic"), out("Audio", "Generic"), out("Duration"), out("Position"),
      out("Video Width"), out("Video Height"), out("Ready Status"), out("Network Status"),
    ],
    evaluate: (ctx) => ({
      Video: spreadFrom([{ kind: "video", filename: gen(ctx, "Filename").get(0) ?? "" }]),
      Audio: spreadFrom([{ kind: "audio", filename: gen(ctx, "Filename").get(0) ?? "" }]),
      Duration: spreadFrom([0]), Position: spreadFrom([0]),
      "Video Width": spreadFrom([0]), "Video Height": spreadFrom([0]),
      "Ready Status": spreadFrom([0]), "Network Status": spreadFrom([0]),
    }),
  }), ["FileStream (HTML5 VVVVjs)"]);

  r(def({
    id: "wave-shaper", name: "WaveShaper (Value)", category: "Value", nilPolicy: "handle",
    pins: [inp("Input"), inp("Shape", "Enum", ["Linear"]), out("Output")],
    evaluate: (ctx) => {
      const input = num(ctx, "Input");
      const shape = gen(ctx, "Shape") as Spread<string>;
      const count = Math.max(input.count, shape.count);
      const output: number[] = [];
      for (let i = 0; i < count; i++) {
        const x = (input.get(i) as number) ?? 0;
        const kind = String(shape.get(i) ?? "Linear");
        if (kind === "Inverse") output.push(1 - x);
        else if (kind === "Triangle") output.push(1 - Math.abs(1 - 2 * (((x % 1) + 1) % 1)));
        else if (kind === "Sine") output.push(0.5 + 0.5 * Math.sin(((x + 0.25) % 1) * Math.PI * 2));
        else if (kind === "Rectangle") output.push((((x % 1) + 1) % 1) < 0.5 ? 1 : 0);
        else output.push(x);
      }
      return { Output: spreadFrom(output) };
    },
  }), ["WaveShaper (Value)"]);

  r(def({
    id: "string2enum", name: "String2Enum (Enumerations)", category: "Enumerations",
    nilPolicy: "handle",
    pins: [inp("String Value", "String", []), out("Enum", "Enum")],
    evaluate: (ctx) => ({ Enum: gen(ctx, "String Value") }),
  }), ["String2Enum (Enumerations)"]);

  r(def({
    id: "as-value", name: "AsValue (String)", category: "String", nilPolicy: "handle",
    pins: [inp("Input", "String", []), inp("Default"), out("Output")],
    evaluate: (ctx) => {
      const input = gen(ctx, "Input") as Spread<string>;
      const fallback = num(ctx, "Default");
      const count = Math.max(input.count, fallback.count);
      return {
        Output: spreadFrom(Array.from({ length: count }, (_, i) => {
          const text = String(input.get(i) ?? "");
          return /^[0-9.e]+$/.test(text)
            ? Number(text)
            : ((fallback.get(i) as number) ?? 0);
        })),
      };
    },
  }), ["AsValue (String)"]);

  return registry;
}
