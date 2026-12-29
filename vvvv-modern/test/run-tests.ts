// Chạy bộ test chuẩn spec/spread-test-cases.json đối chiếu core.
// Dùng: node test/run-tests.ts   (Node >= 22, type stripping có sẵn)

import { readFileSync } from "node:fs";
import { Spread, spreadFrom, normalizeBinSizes } from "../src/spread.ts";
import * as N from "../src/nodes.ts";

type Json = Record<string, unknown>;

const data = JSON.parse(
  readFileSync(new URL("../spec/spread-test-cases.json", import.meta.url), "utf8"),
) as { cases: Json[] };

const S = (v: unknown): Spread<never> => spreadFrom((v as never[]) ?? []);
const arr = (s: Spread<unknown>): unknown[] => s.toArray();

function runCase(c: Json): unknown {
  const inputs = (c.inputs ?? {}) as Record<string, unknown>;
  const params = (c.params ?? {}) as Record<string, unknown>;
  switch (c.op) {
    case "add": return arr(N.add(S(inputs.a), S(inputs.b)));
    case "add3": return arr(N.add3(S(inputs.a), S(inputs.b), S(inputs.c)));
    case "multiply": return arr(N.multiply(S(inputs.a), S(inputs.b)));
    case "concat": return arr(N.concat(S(inputs.a), S(inputs.b)));
    case "and": return arr(N.and(S(inputs.a), S(inputs.b)));
    case "scaleSingle":
      return arr(N.scaleSingle(S(inputs.a), S(inputs.factor), params.factorDefault as number));
    case "getSlice": return arr(N.getSlice(S(inputs.input), S(inputs.index), S(inputs.binSize)));
    case "normalizeBinSizes":
      return normalizeBinSizes(params.count as number, S(inputs.binSize));
    case "sum": return arr(N.sumSpectral(S(inputs.input), S(inputs.binSize)));
    case "product": return arr(N.productSpectral(S(inputs.input), S(inputs.binSize)));
    case "average": return arr(N.averageSpectral(S(inputs.input), S(inputs.binSize)));
    case "andSpectral": return arr(N.andSpectral(S(inputs.input), S(inputs.binSize)));
    case "orSpectral": return arr(N.orSpectral(S(inputs.input), S(inputs.binSize)));
    case "bounds": {
      const r = N.boundsSpectral(S(inputs.input), S(inputs.binSize));
      return {
        minimum: arr(r.minimum),
        maximum: arr(r.maximum),
        center: arr(r.center),
        width: arr(r.width),
      };
    }
    case "iSpread": return arr(N.iSpread(S(inputs.count)));
    case "linearSpread":
      return arr(N.linearSpread(S(inputs.count), S(inputs.width), S(inputs.phase)));
    case "reverse": return arr(N.reverse(S(inputs.input)));
    case "cons":
      return arr(N.cons(...Object.values(inputs).map((v) => S(v))));
    case "count": return arr(N.count(S(inputs.input)));
    case "avoidNil": return arr(N.avoidNil(S(inputs.input), S(inputs.default)));
    case "sort": return arr(N.sort(S(inputs.input)));
    case "zip": return arr(N.zip(S(inputs.a), S(inputs.b)));
    case "swapDim": {
      const r = N.swapDim(S(inputs.input), S(inputs.binSizeIn));
      return { output: arr(r.output), binSizeOut: arr(r.binSizeOut) };
    }
    case "setSlice":
      return arr(N.setSlice(S(inputs.input), S(inputs.index), S(inputs.value)));
    case "parsePinValues":
      return arr(
        N.parsePinValues(
          c.raw as string,
          params.type as "Value" | "String",
          params.version as string,
        ) as Spread<unknown>,
      );
    case "frameDelay": {
      const node = new N.FrameDelay(S(params.initial));
      return (c.frames as Json[]).map((f) =>
        arr(node.step(S((f.inputs as Record<string, unknown>).input))),
      );
    }
    case "queue": {
      const node = new N.Queue(params.capacity as number);
      return (c.frames as Json[]).map((f) =>
        arr(node.step(S((f.inputs as Record<string, unknown>).input))),
      );
    }
    case "sampleHold": {
      const node = new N.SampleHold(S(params.initial));
      return (c.frames as Json[]).map((f) => {
        const fi = f.inputs as Record<string, unknown>;
        return arr(node.step(S(fi.input), S(fi.set)));
      });
    }
    case "differential": {
      const node = new N.Differential();
      return (c.frames as Json[]).map((f) =>
        arr(node.step(S((f.inputs as Record<string, unknown>).input))),
      );
    }
    default:
      throw new Error(`op chưa có trong runner: ${String(c.op)}`);
  }
}

function expectedOf(c: Json): unknown {
  if (Array.isArray(c.frames)) return (c.frames as Json[]).map((f) => f.expected);
  return c.expected;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number") {
    return a === b || Math.abs(a - b) < 1e-9;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a as object);
    const kb = Object.keys(b as object);
    return (
      ka.length === kb.length &&
      ka.every((k) =>
        deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
      )
    );
  }
  return a === b;
}

let pass = 0;
const failures: string[] = [];
const byCategory = new Map<string, { pass: number; total: number }>();

for (const c of data.cases) {
  const category = String(c.category);
  const bucket = byCategory.get(category) ?? { pass: 0, total: 0 };
  bucket.total++;
  try {
    const got = runCase(c);
    const expected = expectedOf(c);
    if (deepEqual(got, expected)) {
      pass++;
      bucket.pass++;
    } else {
      failures.push(
        `${String(c.id)} (${String(c.op)}): got ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`,
      );
    }
  } catch (err) {
    failures.push(`${String(c.id)} (${String(c.op)}): lỗi ${String(err)}`);
  }
  byCategory.set(category, bucket);
}

for (const [category, b] of byCategory) {
  console.log(`${category}: ${b.pass}/${b.total}`);
}
console.log(`TỔNG: ${pass}/${data.cases.length}`);
if (failures.length > 0) {
  console.log("\nFAIL:");
  for (const f of failures) console.log("  " + f);
  process.exit(1);
}
