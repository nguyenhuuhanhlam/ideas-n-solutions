// Node chuẩn đăng ký vào engine, bọc logic ở nodes.ts.

import { Registry, type NodeDef } from "./engine.ts";
import { Spread, spreadFrom, singleValue } from "./spread.ts";
import * as N from "./nodes.ts";
import { registerExtra } from "./builtins-extra.ts";
import { createSubpatchDef } from "./subpatch.ts";
import { registerIO } from "./nodes-io.ts";

type Num = Spread<number>;
const num = (ctx: { inputs: Record<string, Spread<unknown>> }, name: string): Num =>
  ctx.inputs[name] as Num;

function binaryValue(
  id: string,
  name: string,
  fn: (a: Num, b: Num) => Num,
  dynamic = false,
): NodeDef {
  return {
    id,
    name,
    category: "Value",
    family: "map",
    dynamicInputs: dynamic
      ? { configPin: "Input Count", prefix: "Input ", type: "Value", defaultCount: 2, min: 2, max: 64 }
      : undefined,
    pins: [
      { name: "Input 1", type: "Value", direction: "input", default: [0] },
      { name: "Input 2", type: "Value", direction: "input", default: [0] },
      { name: "Output", type: "Value", direction: "output" },
      ...(dynamic
        ? [{ name: "Input Count", type: "Value" as const, direction: "config" as const, default: [2] }]
        : []),
    ],
    evaluate: (ctx) => {
      const inputs = Object.keys(ctx.inputs)
        .filter((k) => /^Input \d+$/.test(k))
        .sort((a, b) => Number(a.slice(6)) - Number(b.slice(6)))
        .map((k) => ctx.inputs[k] as Num);
      let result = inputs[0] as Num;
      for (let i = 1; i < inputs.length; i++) result = fn(result, inputs[i] as Num);
      return { Output: result };
    },
  };
}

export function createRegistry(): Registry {
  const registry = new Registry();

  registry.register(binaryValue("add-value", "Add (Value)", N.add, true));
  registry.register(binaryValue("subtract-value", "Subtract (Value)", (a, b) =>
    N.add(a, b.map((x) => -x)),
  true));
  registry.register(binaryValue("multiply-value", "Multiply (Value)", N.multiply, true));
  registry.register({
    id: "divide-value", name: "Divide (Value)", category: "Value", family: "map",
    pins: [
      { name: "Input", type: "Value", direction: "input", default: [0] },
      { name: "Input 2", type: "Value", direction: "input", default: [0] },
      { name: "Output", type: "Value", direction: "output" },
      { name: "Inputs Count", type: "Value", direction: "config", default: [2] },
    ],
    evaluate: (ctx) => {
      const a = num(ctx, "Input");
      const d = num(ctx, "Input 2");
      const count = Math.max(a.count, d.count);
      return {
        Output: spreadFrom(
          Array.from({ length: count }, (_, i) =>
            ((a.get(i) as number) ?? 0) / ((d.get(i) as number) ?? 0)),
        ),
      };
    },
  });

  registry.register({
    id: "iobox-value",
    name: "IOBox (Value Advanced)",
    category: "IOBox",
    family: "source",
    nilPolicy: "handle",
    pins: [
      { name: "X Input Value", type: "Value", direction: "input", default: [0] },
      { name: "Y Input Value", type: "Value", direction: "input", default: [0] },
      { name: "X Output Value", type: "Value", direction: "output" },
      { name: "Y Output Value", type: "Value", direction: "output" },
      { name: "Descriptive Name", type: "String", direction: "config", default: [""] },
    ],
    evaluate: (ctx) => ({
      "X Output Value": num(ctx, "X Input Value"),
      "Y Output Value": num(ctx, "Y Input Value"),
    }),
  });

  registry.register({
    id: "iobox-generic",
    name: "IOBox (Generic)",
    category: "IOBox",
    family: "map",
    nilPolicy: "handle",
    pins: [
      { name: "Input", type: "Generic", direction: "input", default: [] },
      { name: "Output", type: "Generic", direction: "output" },
      { name: "Descriptive Name", type: "String", direction: "config", default: [""] },
    ],
    evaluate: (ctx) => ({ Output: ctx.inputs["Input"] }),
  });

  registry.register({
    id: "iobox-string",
    name: "IOBox (String)",
    category: "IOBox",
    family: "source",
    nilPolicy: "handle",
    pins: [
      { name: "Input String", type: "String", direction: "input", default: [""] },
      { name: "Output String", type: "String", direction: "output" },
      { name: "Descriptive Name", type: "String", direction: "config", default: [""] },
    ],
    evaluate: (ctx) => ({ "Output String": ctx.inputs["Input String"] as Spread<string> }),
  });

  registry.register({
    id: "get-slice",
    name: "GetSlice (Spreads)",
    category: "Spreads",
    family: "select",
    nilPolicy: "handle",
    pins: [
      { name: "Input", type: "Generic", direction: "input" },
      { name: "Bin Size", type: "Value", direction: "input", default: [1] },
      { name: "Index", type: "Value", direction: "input", default: [0] },
      { name: "Output", type: "Generic", direction: "output" },
    ],
    evaluate: (ctx) => ({
      Output: N.getSlice(ctx.inputs["Input"] as Spread<unknown>, num(ctx, "Index"), num(ctx, "Bin Size")),
    }),
  });

  registry.register({
    id: "sum-spectral",
    name: "Sum (Spectral)",
    category: "Spectral",
    family: "reduce-bin",
    nilPolicy: "handle",
    pins: [
      { name: "Input", type: "Value", direction: "input", default: [0] },
      { name: "Bin Size", type: "Value", direction: "input", default: [-1] },
      { name: "Output", type: "Value", direction: "output" },
    ],
    evaluate: (ctx) => ({ Output: N.sumSpectral(num(ctx, "Input"), num(ctx, "Bin Size")) }),
  });

  registry.register({
    id: "i-spreads",
    name: "I (Spreads)",
    category: "Spreads",
    family: "generate",
    pins: [
      { name: "[ From ..", type: "Value", direction: "input", default: [0] },
      { name: ".. To [", type: "Value", direction: "input", default: [1] },
      { name: "Output", type: "Value", direction: "output" },
    ],
    evaluate: (ctx) => {
      const from = Math.floor(singleValue(num(ctx, "[ From .."), 0));
      const to = Math.floor(singleValue(num(ctx, ".. To ["), 1));
      return {
        Output: spreadFrom(
          Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i),
        ),
      };
    },
  });

  registry.register({
    id: "linear-spread",
    name: "LinearSpread (Spreads)",
    category: "Spreads",
    family: "generate",
    pins: [
      { name: "Input", type: "Value", direction: "input", default: [0] },
      { name: "Width", type: "Value", direction: "input", default: [1] },
      { name: "Phase", type: "Value", direction: "input", default: [0] },
      { name: "Spread Count", type: "Value", direction: "input", cardinality: "single", default: [1] },
      { name: "Alignment", type: "Enum", direction: "input", default: ["Centered"] },
      { name: "Output", type: "Value", direction: "output" },
    ],
    evaluate: (ctx) => {
      const center = singleValue(num(ctx, "Input"), 0);
      const width = singleValue(num(ctx, "Width"), 1);
      const phase = singleValue(num(ctx, "Phase"), 0);
      const count = Math.max(0, Math.floor(singleValue(num(ctx, "Spread Count"), 1)));
      const alignment = String(
        (ctx.inputs["Alignment"] as Spread<string>).get(0) ?? "Centered",
      );
      const align = alignment === "" ? "Centered" : alignment;
      let stepSize = width / count;
      if (align === "Block") stepSize = width / (count - 1);
      let shift = stepSize / 2;
      if (align === "Block" || align === "LeftJustified") shift = 0;
      if (align === "RightJustified") shift = stepSize;
      const out: number[] = [];
      for (let i = 0; i < count; i++) {
        let result = i * stepSize + shift;
        if (align !== "Block") result = (result + phase * width) % width;
        result = center - width / 2 + result;
        out.push(Number(result.toFixed(4)));
      }
      return { Output: spreadFrom(out) };
    },
  });

  registry.register({
    id: "cons-spreads",
    name: "Cons (Spreads)",
    category: "Spreads",
    family: "reshape",
    nilPolicy: "handle",
    pins: [
      { name: "Input 1", type: "Generic", direction: "input" },
      { name: "Input 2", type: "Generic", direction: "input" },
      { name: "Output", type: "Generic", direction: "output" },
    ],
    evaluate: (ctx) => ({
      Output: N.cons(ctx.inputs["Input 1"] as Spread<unknown>, ctx.inputs["Input 2"] as Spread<unknown>),
    }),
  });

  registry.register({
    id: "count-spreads",
    name: "Count (Spreads)",
    category: "Spreads",
    family: "reduce-bin",
    nilPolicy: "handle",
    pins: [
      { name: "Input", type: "Generic", direction: "input" },
      { name: "Output", type: "Value", direction: "output" },
    ],
    evaluate: (ctx) => ({ Output: N.count(ctx.inputs["Input"] as Spread<unknown>) }),
  });

  registry.register({
    id: "avoid-nil",
    name: "AvoidNil (Spreads)",
    category: "Spreads",
    family: "select",
    nilPolicy: "handle",
    pins: [
      { name: "Input", type: "Generic", direction: "input" },
      { name: "Default", type: "Generic", direction: "input" },
      { name: "Output", type: "Generic", direction: "output" },
    ],
    evaluate: (ctx) => ({
      Output: N.avoidNil(
        ctx.inputs["Input"] as Spread<unknown>,
        ctx.inputs["Default"] as Spread<unknown>,
      ),
    }),
  });

  registry.register({
    id: "frame-delay",
    name: "FrameDelay (Animation)",
    category: "Animation",
    family: "stateful",
    nilPolicy: "handle",
    alwaysEvaluate: true,
    breaksCycle: true,
    pins: [
      { name: "Input", type: "Generic", direction: "input" },
      { name: "Initial", type: "Generic", direction: "config" },
      { name: "Output", type: "Generic", direction: "output" },
    ],
    createState: () => ({ stored: null as Spread<unknown> | null }),
    evaluate: (ctx) => {
      const state = ctx.state as { stored: Spread<unknown> | null };
      if (state.stored === null) state.stored = ctx.config["Initial"] as Spread<unknown>;
      return { Output: state.stored };
    },
  });

  registry.register({
    id: "queue-spreads",
    name: "Queue (Spreads)",
    category: "Spreads",
    family: "stateful",
    nilPolicy: "handle",
    alwaysEvaluate: true,
    pins: [
      { name: "Input", type: "Generic", direction: "input" },
      { name: "Queue Length", type: "Value", direction: "input", cardinality: "single", default: [10] },
      { name: "Output", type: "Generic", direction: "output" },
    ],
    createState: () => ({ queue: null as N.Queue<unknown> | null, capacity: -1 }),
    evaluate: (ctx) => {
      const state = ctx.state as { queue: N.Queue<unknown> | null; capacity: number };
      const capacity = singleValue(num(ctx, "Queue Length"), 10);
      if (!state.queue || state.capacity !== capacity) {
        state.queue = new N.Queue<unknown>(capacity);
        state.capacity = capacity;
      }
      return { Output: state.queue.step(ctx.inputs["Input"] as Spread<unknown>) };
    },
  });

  registry.register({
    id: "sample-hold",
    name: "S+H (Animation)",
    category: "Animation",
    family: "stateful",
    nilPolicy: "handle",
    pins: [
      { name: "Input", type: "Value", direction: "input", default: [0] },
      { name: "Set", type: "Value", direction: "input", default: [0] },
      { name: "Output", type: "Value", direction: "output" },
    ],
    createState: () => ({ held: [] as number[] }),
    evaluate: (ctx) => {
      const state = ctx.state as { held: number[] };
      const input = num(ctx, "Input");
      const set = num(ctx, "Set");
      const count = Math.max(input.count, set.count);
      const output: number[] = [];
      for (let i = 0; i < count; i++) {
        if (state.held[i] === undefined) state.held[i] = 0;
        if (Math.round((set.get(i) as number) ?? 0) >= 1) {
          state.held[i] = (input.get(i) as number) ?? 0;
        }
        output.push(state.held[i] as number);
      }
      return { Output: spreadFrom(output) };
    },
  });

  registry.register({
    id: "differential",
    name: "Differential (Animation)",
    category: "Animation",
    family: "stateful",
    nilPolicy: "handle",
    alwaysEvaluate: true,
    pins: [
      { name: "Input", type: "Value", direction: "input", default: [0] },
      { name: "Output", type: "Value", direction: "output" },
    ],
    createState: () => ({ node: new N.Differential() }),
    evaluate: (ctx) => ({
      Output: (ctx.state as { node: N.Differential }).node.step(num(ctx, "Input")),
    }),
  });

  registry.register({
    id: "time",
    name: "Time (Animation)",
    category: "Animation",
    family: "source",
    alwaysEvaluate: true,
    pins: [{ name: "Output", type: "Value", direction: "output" }],
    evaluate: (ctx) => ({ Output: spreadFrom([ctx.time]) }),
  });

  registry.register({
    id: "lfo",
    name: "LFO (Animation)",
    category: "Animation",
    family: "source",
    alwaysEvaluate: true,
    pins: [
      { name: "Period", type: "Value", direction: "input", default: [1] },
      { name: "Pause", type: "Value", direction: "input", default: [0] },
      { name: "Reverse", type: "Value", direction: "input", default: [0] },
      { name: "Reset", type: "Value", direction: "input", default: [0] },
      { name: "Phase", type: "Value", direction: "input", default: [0] },
      { name: "Output", type: "Value", direction: "output" },
      { name: "Cycles", type: "Value", direction: "output" },
    ],
    createState: () => ({ current: [] as number[], cycles: [] as number[] }),
    evaluate: (ctx) => {
      // Như gốc: Output là răng cưa 0→1 rồi quay vòng, Phase là offset vào
      const state = ctx.state as { current: number[]; cycles: number[] };
      const period = num(ctx, "Period");
      const pause = num(ctx, "Pause");
      const reverse = num(ctx, "Reverse");
      const reset = num(ctx, "Reset");
      const phase = num(ctx, "Phase");
      const count = Math.max(period.count, pause.count, reverse.count, reset.count, phase.count, 1);
      const outputs: number[] = [];
      const cycles: number[] = [];
      for (let i = 0; i < count; i++) {
        if (state.current[i] === undefined) state.current[i] = 0;
        if (state.cycles[i] === undefined) state.cycles[i] = 0;
        const p = period.get(i) as number;
        if ((pause.get(i) as number) <= 0 && p !== 0 && Number.isFinite(p)) {
          let dv = ctx.delta / p;
          if ((reverse.get(i) as number) > 0) dv *= -1;
          state.current[i] = (state.current[i] as number) + dv;
          if ((state.current[i] as number) < 0) {
            state.cycles[i] = (state.cycles[i] as number) - Math.ceil(-(state.current[i] as number));
            state.current[i] = 1 + (state.current[i] as number);
          }
          if ((state.current[i] as number) > 1) {
            state.cycles[i] = (state.cycles[i] as number) + Math.floor(state.current[i] as number);
          }
        }
        if ((reset.get(i) as number) > 0) state.current[i] = 0;
        outputs.push(((state.current[i] as number) + (phase.get(i) as number)) % 1);
        cycles.push(state.cycles[i] as number);
        state.current[i] = (state.current[i] as number) % 1;
      }
      state.current.length = count;
      state.cycles.length = count;
      return { Output: spreadFrom(outputs), Cycles: spreadFrom(cycles) };
    },
  });

  // Alias tên kiểu VVVV gốc cho importer sau này
  registry.alias("Add (Value)", "add-value");
  registry.alias("Multiply (Value)", "multiply-value");
  registry.alias("IOBox (Value Advanced)", "iobox-value");
  registry.alias("IOBox (String)", "iobox-string");
  registry.alias("GetSlice (Spreads)", "get-slice");
  registry.alias("LinearSpread (Spreads)", "linear-spread");
  registry.alias("FrameDelay (Animation)", "frame-delay");
  // Alias còn lại theo tên VVVV gốc
  registry.alias("Subtract (Value)", "subtract-value");
  registry.alias("Divide (Value)", "divide-value");
  registry.alias("I (Spreads)", "i-spreads");
  registry.alias("Cons (Spreads)", "cons-spreads");
  registry.alias("Count (Spreads)", "count-spreads");
  registry.alias("AvoidNIL (Spreads)", "avoid-nil");
  registry.alias("AvoidNil (Spreads)", "avoid-nil");
  registry.alias("S+H (Animation)", "sample-hold");
  registry.alias("LFO (Animation)", "lfo");

  registerExtra(registry);
  registerIO(registry);

  // Subpatch mẫu: Phase + Amount -> Scale (1 + sin) đóng gói sẵn
  const pulseInner = {
    version: 1,
    nodes: [
      { id: "phase", def: "iobox-value", x: 0, y: 0, values: { "Descriptive Name": ["Phase"], "Y Input Value": [0] } },
      { id: "amount", def: "iobox-value", x: 0, y: 80, values: { "Descriptive Name": ["Amount"], "Y Input Value": [0.5] } },
      { id: "phaseShift", def: "add-value", x: 300, y: 40, values: { "Input 2": [-0.25] } },
      { id: "wave", def: "wave-shaper", x: 380, y: 40, values: { Shape: ["Sine"] } },
      { id: "toBipolar", def: "multiply-value", x: 470, y: 40, values: { "Input 2": [2] } },
      { id: "minusOne", def: "add-value", x: 520, y: 40, values: { "Input 2": [-1] } },
      { id: "scaleMul", def: "multiply-value", x: 560, y: 40, values: {} },
      { id: "addOne", def: "add-value", x: 740, y: 40, values: { "Input 2": [1] } },
      { id: "out", def: "iobox-value", x: 920, y: 40, values: { "Descriptive Name": ["Scale"] } },
    ],
    links: [
      { fromNode: "phase", fromPin: "Y Output Value", toNode: "phaseShift", toPin: "Input 1" },
      { fromNode: "phaseShift", fromPin: "Output", toNode: "wave", toPin: "Input" },
      { fromNode: "wave", fromPin: "Output", toNode: "toBipolar", toPin: "Input 1" },
      { fromNode: "toBipolar", fromPin: "Output", toNode: "minusOne", toPin: "Input 1" },
      { fromNode: "minusOne", fromPin: "Output", toNode: "scaleMul", toPin: "Input 1" },
      { fromNode: "amount", fromPin: "Y Output Value", toNode: "scaleMul", toPin: "Input 2" },
      { fromNode: "scaleMul", fromPin: "Output", toNode: "addOne", toPin: "Input 1" },
      { fromNode: "addOne", fromPin: "Output", toNode: "out", toPin: "Y Input Value" },
    ],
  };
  registry.register(createSubpatchDef(registry, "pulse-subpatch", "Pulse (Subpatch)", pulseInner));

  return registry;
}
