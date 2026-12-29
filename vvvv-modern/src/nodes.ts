// Node chuẩn tối thiểu theo spec §4–§8. Mỗi hàm nhận/ trả Spread.

import { Spread, spreadFrom, mapSpread, singleValue, binsOf } from "./spread.ts";

type Num = Spread<number>;
type Str = Spread<string>;

// ---- map ----
export const add = (a: Num, b: Num): Num => mapSpread([a, b], (x, y) => x + y);
export const add3 = (a: Num, b: Num, c: Num): Num =>
  mapSpread([a, b, c], (x, y, z) => x + y + z);
export const multiply = (a: Num, b: Num): Num => mapSpread([a, b], (x, y) => x * y);
export const concat = (a: Str, b: Str): Str => mapSpread([a, b], (x, y) => x + y);
export const and = (a: Num, b: Num): Num =>
  mapSpread([a, b], (x, y) => (x >= 0.5 && y >= 0.5 ? 1 : 0));

/** Pin factor là single: NIL dùng default (spec §1.3). */
export function scaleSingle(a: Num, factor: Num, factorDefault = 1): Num {
  const f = singleValue(factor, factorDefault);
  if (a.isNil) return spreadFrom([]);
  return a.map((x) => x * f);
}

// ---- select ----
export function getSlice<T>(input: Spread<T>, index: Num, binSize: Num): Spread<T> {
  if (input.isNil || index.isNil) return spreadFrom([]);
  const bins = binsOf(input, binSize);
  if (bins === null || bins.length === 0) return spreadFrom([]);
  const out: T[] = [];
  for (const raw of index.items) {
    const i = Math.round(raw);
    const bin = bins[((i % bins.length) + bins.length) % bins.length] as T[];
    out.push(...bin);
  }
  return spreadFrom(out);
}

// ---- spectral (reduce-bin) ----
function spectral(input: Num, binSize: Num, fn: (bin: number[]) => number): Num {
  const bins = binsOf(input, binSize);
  if (bins === null) return spreadFrom([]);
  return spreadFrom(bins.map(fn));
}

export const sumSpectral = (input: Num, binSize: Num): Num =>
  spectral(input, binSize, (bin) => bin.reduce((acc, x) => acc + x, 0));
export const productSpectral = (input: Num, binSize: Num): Num =>
  spectral(input, binSize, (bin) => bin.reduce((acc, x) => acc * x, 1));
export const averageSpectral = (input: Num, binSize: Num): Num =>
  spectral(input, binSize, (bin) =>
    bin.length === 0 ? 0 : bin.reduce((acc, x) => acc + x, 0) / bin.length,
  );
export const andSpectral = (input: Num, binSize: Num): Num =>
  spectral(input, binSize, (bin) => (bin.every((x) => x >= 0.5) ? 1 : 0));
export const orSpectral = (input: Num, binSize: Num): Num =>
  spectral(input, binSize, (bin) => (bin.some((x) => x >= 0.5) ? 1 : 0));

export function boundsSpectral(
  input: Num,
  binSize: Num,
): { minimum: Num; maximum: Num; center: Num; width: Num } {
  const bins = binsOf(input, binSize) ?? [];
  const minimum: number[] = [];
  const maximum: number[] = [];
  const center: number[] = [];
  const width: number[] = [];
  for (const bin of bins) {
    if (bin.length === 0) {
      minimum.push(0);
      maximum.push(0);
      center.push(0);
      width.push(0);
      continue;
    }
    const lo = Math.min(...bin);
    const hi = Math.max(...bin);
    minimum.push(lo);
    maximum.push(hi);
    center.push((lo + hi) / 2);
    width.push(hi - lo);
  }
  return {
    minimum: spreadFrom(minimum),
    maximum: spreadFrom(maximum),
    center: spreadFrom(center),
    width: spreadFrom(width),
  };
}

// ---- generate ----
function generateCount(count: Num): number {
  return Math.max(0, Math.floor(singleValue(count, 0)));
}

export function iSpread(count: Num): Num {
  const n = generateCount(count);
  return spreadFrom(Array.from({ length: n }, (_, i) => i));
}

/** Alignment block: slice nằm giữa ô. Công thức cần kiểm chứng với VVVV gốc. */
export function linearSpread(count: Num, width: Num, phase: Num): Num {
  const n = generateCount(count);
  if (n === 0) return spreadFrom([]);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const w = width.get(i) ?? 1;
    const p = phase.get(i) ?? 0;
    out.push(-w / 2 + (w * (i + 0.5)) / n + p * w);
  }
  return spreadFrom(out);
}

// ---- reshape / cấu trúc ----
export const reverse = <T>(input: Spread<T>): Spread<T> =>
  spreadFrom(input.items.slice().reverse());

export function cons<T>(...inputs: Spread<T>[]): Spread<T> {
  const out: T[] = [];
  for (const s of inputs) out.push(...s.items);
  return spreadFrom(out);
}

export const count = (input: Spread<unknown>): Num => spreadFrom([input.count]);

export function avoidNil<T>(input: Spread<T>, fallback: Spread<T>): Spread<T> {
  return input.isNil ? fallback : input;
}

export const sort = (input: Num): Num =>
  spreadFrom(input.items.slice().sort((x, y) => x - y));

export function zip<T>(a: Spread<T>, b: Spread<T>): Spread<T> {
  if (a.isNil || b.isNil) return spreadFrom([]);
  const n = Math.max(a.count, b.count);
  const out: T[] = [];
  for (let i = 0; i < n; i++) {
    out.push(a.get(i) as T, b.get(i) as T);
  }
  return spreadFrom(out);
}

export function swapDim<T>(
  input: Spread<T>,
  binSizeIn: Num,
): { output: Spread<T>; binSizeOut: Num } {
  const bins = binsOf(input, binSizeIn);
  if (bins === null || bins.length === 0) {
    return { output: spreadFrom([]), binSizeOut: spreadFrom([]) };
  }
  const rows = Math.max(...bins.map((b) => b.length));
  const out: T[] = [];
  const binSizeOut: number[] = [];
  for (let r = 0; r < rows; r++) {
    let taken = 0;
    for (const bin of bins) {
      if (r < bin.length) {
        out.push(bin[r] as T);
        taken++;
      }
    }
    binSizeOut.push(taken);
  }
  return { output: spreadFrom(out), binSizeOut: spreadFrom(binSizeOut) };
}

export function setSlice<T>(input: Spread<T>, index: Num, value: Spread<T>): Spread<T> {
  if (input.isNil || index.isNil || value.isNil) return input;
  const out = input.items.slice();
  index.items.forEach((raw, k) => {
    const i = Math.round(raw);
    out[((i % out.length) + out.length) % out.length] = value.get(k) as T;
  });
  return spreadFrom(out);
}

// ---- stateful (spec §7) ----
export class FrameDelay<T> {
  private previous: Spread<T>;
  constructor(initial: Spread<T>) {
    this.previous = initial;
  }
  step(input: Spread<T>): Spread<T> {
    const out = this.previous;
    this.previous = input;
    return out;
  }
}

export class Queue<T> {
  private items: T[] = [];
  private readonly capacity: number;
  constructor(capacity: number) {
    this.capacity = Math.max(0, Math.floor(capacity));
  }
  step(input: Spread<T>): Spread<T> {
    if (!input.isNil && this.capacity > 0) {
      this.items.push(input.items[0] as T);
      while (this.items.length > this.capacity) this.items.shift();
    }
    return spreadFrom(this.items);
  }
}

export class SampleHold<T> {
  private held: Spread<T>;
  constructor(initial: Spread<T>) {
    this.held = initial;
  }
  step(input: Spread<T>, set: Num): Spread<T> {
    if (singleValue(set, 0) >= 0.5) this.held = input;
    return this.held;
  }
}

export class Differential {
  private previous: Num | null = null;
  step(input: Num): Num {
    const prev = this.previous;
    this.previous = input;
    if (input.isNil) return spreadFrom([]);
    if (prev === null || prev.isNil) return spreadFrom(input.items.map(() => 0));
    return mapSpread([input, prev], (x, y) => x - y);
  }
}

// ---- serialize .v4p (spec §8) ----
export function parsePinValues(
  raw: string,
  type: "Value" | "String",
  version: string,
): Spread<number> | Spread<string> {
  // File beta26 vẫn có values dạng |...| (màu/font) — có pipe thì dùng định dạng pipe
  const legacy = version <= "45beta26" && !raw.includes("|");
  let parts: string[];
  if (legacy) {
    parts = raw === "" ? [] : raw.split(",").filter((p) => p !== "");
  } else {
    parts = [];
    let current = "";
    let inside = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i] as string;
      if (ch === "," && !inside) {
        parts.push(current);
        current = "";
      } else if (ch === "|") {
        if (raw[i + 1] === "|" && inside) {
          current += "|";
          i++;
        } else {
          inside = !inside;
        }
      } else {
        current += ch;
      }
    }
    if (current !== "" || parts.length > 0) parts.push(current);
  }
  if (type === "Value") return spreadFrom(parts.map((p) => parseFloat(p)));
  return spreadFrom(parts);
}
