// Core Spread theo spec/SPREAD-SPEC.md v0.1
// Spread bất biến, NIL là spread 0 slice, truy cập modulo, bin qua normalizeBinSizes.

export class Spread<T> {
  readonly items: readonly T[];

  constructor(items: readonly T[] = []) {
    this.items = Object.freeze(items.slice());
  }

  get count(): number {
    return this.items.length;
  }

  get isNil(): boolean {
    return this.items.length === 0;
  }

  /** Truy cập modulo; index âm đếm ngược từ cuối. NIL trả undefined. */
  get(index: number): T | undefined {
    const n = this.items.length;
    if (n === 0) return undefined;
    const i = Math.round(index);
    return this.items[((i % n) + n) % n];
  }

  toArray(): T[] {
    return this.items.slice();
  }

  map<U>(fn: (value: T, index: number) => U): Spread<U> {
    return new Spread(this.items.map(fn));
  }
}

export function spread<T>(...items: T[]): Spread<T> {
  return new Spread(items);
}

export function spreadFrom<T>(items: readonly T[]): Spread<T> {
  return new Spread(items);
}

export const NIL: Spread<never> = new Spread<never>([]);

/** Pin single: đọc slice 0, NIL dùng default, không gây NIL lan truyền (spec §1.3). */
export function singleValue<T>(s: Spread<T>, fallback: T): T {
  return s.isNil ? fallback : (s.items[0] as T);
}

/**
 * Họ map (spec §4.1): outCount = max count của input, input ngắn modulo,
 * bất kỳ input NIL nào thì output NIL (auto-nil).
 */
export function mapSpread<T extends readonly unknown[], U>(
  inputs: { [K in keyof T]: Spread<T[K]> },
  fn: (...values: T) => U,
): Spread<U> {
  const list = inputs as unknown as Spread<unknown>[];
  if (list.some((s) => s.isNil)) return new Spread<U>([]);
  const outCount = Math.max(...list.map((s) => s.count));
  const out: U[] = [];
  for (let i = 0; i < outCount; i++) {
    const values = list.map((s) => s.get(i)) as unknown as T;
    out.push(fn(...values));
  }
  return new Spread(out);
}

/**
 * Diễn giải Bin Size duy nhất được phép (spec §5).
 * Trả danh sách độ dài bin, hoặc null nếu binSizes là NIL (lỗi cấu trúc).
 */
export function normalizeBinSizes(count: number, binSizes: Spread<number>): number[] | null {
  if (binSizes.isNil) return null;
  const sizes = binSizes.items.map((v) => Math.round(v));

  if (sizes.length === 1) {
    const s = sizes[0] as number;
    if (s > 0) {
      const out: number[] = [];
      let remaining = count;
      while (remaining > 0) {
        const take = Math.min(s, remaining);
        out.push(take);
        remaining -= take;
      }
      return out;
    }
    if (s < 0) {
      const k = -s;
      const base = Math.floor(count / k);
      const rem = count - base * k;
      return Array.from({ length: k }, (_, i) => (i < rem ? base + 1 : base));
    }
    // s === 0: [QUYẾT ĐỊNH] coi như một bin
    return [count];
  }

  // Mẫu toàn 0: giữ nguyên mẫu (spec §5.2)
  if (sizes.every((s) => s === 0)) return sizes.slice();

  const out: number[] = [];
  let remaining = count;
  let i = 0;
  while (remaining > 0) {
    let s = sizes[i % sizes.length] as number;
    i++;
    if (s < 0) s = Math.round(count / Math.abs(s));
    const take = Math.min(s, remaining);
    out.push(take);
    remaining -= take;
  }
  return out;
}

/** Chia spread thành các bin theo Bin Size. null nếu binSizes NIL. */
export function binsOf<T>(s: Spread<T>, binSizes: Spread<number>): T[][] | null {
  const sizes = normalizeBinSizes(s.count, binSizes);
  if (sizes === null) return null;
  const bins: T[][] = [];
  let offset = 0;
  for (const size of sizes) {
    bins.push(s.items.slice(offset, offset + size));
    offset += size;
  }
  return bins;
}

/** So sánh đổi giá trị cho dirty checking (spec §7): NaN bằng NaN, -0 bằng 0. */
export function spreadEquals<T>(a: Spread<T>, b: Spread<T>): boolean {
  if (a.count !== b.count) return false;
  for (let i = 0; i < a.count; i++) {
    const x = a.items[i];
    const y = b.items[i];
    if (typeof x === "number" && typeof y === "number") {
      if (x === y) continue;
      if (Number.isNaN(x) && Number.isNaN(y)) continue;
      return false;
    }
    if (x !== y) return false;
  }
  return true;
}
