// Engine đồ thị: registry node, pin/link, topological, dirty theo frame.
// Theo spec/SPREAD-SPEC.md §3–§7. Headless: không DOM, không renderer.

import { Spread, spreadFrom, spreadEquals } from "./spread.ts";

export type PinType =
  | "Value"
  | "String"
  | "Color"
  | "Vector"
  | "Transform"
  | "Enum"
  | "Generic"; // Generic = type parameter, nối được với mọi kiểu

export type PinDirection = "input" | "output" | "config";
export type NodeFamily =
  | "map"
  | "generate"
  | "reduce-bin"
  | "select"
  | "reshape"
  | "sink"
  | "stateful"
  | "source";

export interface PinDef {
  name: string;
  type: PinType;
  direction: PinDirection;
  cardinality?: "spread" | "single";
  optional?: boolean;
  /** Giá trị mặc định khi chưa nối (mảng slice). Mặc định [0] cho Value, [""] cho String/Enum, Ø cho kiểu khác. */
  default?: readonly unknown[];
  /** Output bang: tự reset về 0 sau frame được set >= 0.5 (spec §7). */
  bang?: boolean;
}

export interface EvalContext {
  inputs: Record<string, Spread<unknown>>;
  config: Record<string, Spread<unknown>>;
  state: unknown;
  frame: number;
  time: number;
  delta: number;
}

export interface DynamicInputs {
  /** Pin config chứa số lượng, VD "Input Count". */
  configPin: string;
  /** Tiền tố tên pin sinh ra, VD "Input " -> Input 1, Input 2... */
  prefix: string;
  type: PinType;
  defaultCount: number;
  min?: number;
  max?: number;
  defaultValue?: readonly unknown[];
}

export interface NodeDef {
  id: string;
  name: string;
  category: string;
  family: NodeFamily;
  pins: PinDef[];
  /** Mặc định 'propagate': input spread NIL thì output NIL, không evaluate. */
  nilPolicy?: "propagate" | "handle";
  alwaysEvaluate?: boolean;
  /** Node phá chu trình (FrameDelay): cạnh vào nó không tạo phụ thuộc trong frame hiện tại. */
  breaksCycle?: boolean;
  dynamicInputs?: DynamicInputs;
  createState?: () => unknown;
  evaluate: (ctx: EvalContext) => Record<string, Spread<unknown>> | void;
}

export class Registry {
  private defs = new Map<string, NodeDef>();
  private aliases = new Map<string, string>();

  register(def: NodeDef): this {
    if (this.defs.has(def.id)) throw new Error(`node id trùng: ${def.id}`);
    this.defs.set(def.id, def);
    return this;
  }

  /** Đăng ký hoặc gộp thêm pin vào def đã có (importer gặp pin lạ trong file cũ). */
  upsert(def: NodeDef): NodeDef {
    const existing = this.defs.get(def.id);
    if (!existing) {
      this.defs.set(def.id, def);
      return def;
    }
    for (const pin of def.pins) {
      if (!existing.pins.some((p) => p.name === pin.name)) existing.pins.push(pin);
    }
    return existing;
  }

  alias(aliasId: string, defId: string): this {
    this.aliases.set(aliasId.toLowerCase(), defId);
    return this;
  }

  get(id: string): NodeDef | undefined {
    return this.defs.get(id) ?? this.defs.get(this.aliases.get(id.toLowerCase()) ?? "");
  }

  list(): NodeDef[] {
    return [...this.defs.values()];
  }
}

export interface NodeInstance {
  id: string;
  def: NodeDef;
  x: number;
  y: number;
  /** Chiều rộng thanh node từ BOUNDS .v4p (nếu có). */
  width?: number;
  /** Giá trị pin input chưa nối + pin config, do editor/importer đặt. */
  pinValues: Map<string, Spread<unknown>>;
  outputs: Map<string, Spread<unknown>>;
  state: unknown;
  lastInputs: Map<string, Spread<unknown>> | null;
  forceDirty: boolean;
}

/** Pin hiệu dụng của node, gồm pin động sinh theo config (Input Count). */
export function pinsOf(node: NodeInstance): PinDef[] {
  const dynamic = node.def.dynamicInputs;
  if (!dynamic) return node.def.pins;
  const raw = node.pinValues.get(dynamic.configPin)?.items[0];
  const count = Math.min(
    dynamic.max ?? 64,
    Math.max(dynamic.min ?? 1, Math.floor(typeof raw === "number" ? raw : dynamic.defaultCount)),
  );
  const pattern = new RegExp("^" + dynamic.prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\d+$");
  const base = node.def.pins.filter((p) => !pattern.test(p.name));
  const generated: PinDef[] = [];
  for (let i = 1; i <= count; i++) {
    generated.push({
      name: dynamic.prefix + i,
      type: dynamic.type,
      direction: "input",
      default: dynamic.defaultValue ?? [0],
    });
  }
  // Pin động đứng trước output/config
  const firstNonInput = base.findIndex((p) => p.direction !== "input");
  if (firstNonInput === -1) return [...base, ...generated];
  return [...base.slice(0, firstNonInput), ...generated, ...base.slice(firstNonInput)];
}

export interface Link {
  fromNode: string;
  fromPin: string;
  toNode: string;
  toPin: string;
}

export interface FrameResult {
  frame: number;
  evaluated: string[];
  errors: { nodeId: string; message: string }[];
}

function defaultSpread(pin: PinDef): Spread<unknown> {
  if (pin.default) return spreadFrom(pin.default.slice());
  if (pin.type === "Value") return spreadFrom([0]);
  if (pin.type === "String" || pin.type === "Enum") return spreadFrom([""]);
  return spreadFrom([]);
}

function typesCompatible(a: PinType, b: PinType): boolean {
  if (a === b || a === "Generic" || b === "Generic") return true;
  // VVVV tự chuyển Value <-> String/Enum khi nối dây
  const convertible: PinType[] = ["Value", "String", "Enum"];
  return convertible.includes(a) && convertible.includes(b);
}

function convertSpread(
  value: Spread<unknown>,
  from: PinType,
  to: PinType,
): Spread<unknown> {
  if (from === to || from === "Generic" || to === "Generic") return value;
  if (to === "String" || to === "Enum") {
    return value.map((v) => String(v));
  }
  if (to === "Value") {
    return value.map((v) => (typeof v === "number" ? v : parseFloat(String(v))));
  }
  return value;
}

export class Patch {
  readonly registry: Registry;
  nodes = new Map<string, NodeInstance>();
  links: Link[] = [];
  frame = 0;
  private nextId = 1;
  private topoCache: string[] | null = null;
  private cycleNodes: string[] = [];
  private listeners = new Set<() => void>();

  constructor(registry: Registry) {
    this.registry = registry;
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  addNode(
    defId: string,
    opts: { id?: string; x?: number; y?: number; width?: number; values?: Record<string, unknown[]> } = {},
  ): NodeInstance {
    const def = this.registry.get(defId);
    if (!def) throw new Error(`node không tồn tại: ${defId}`);
    const id = opts.id ?? `n${this.nextId++}`;
    if (this.nodes.has(id)) throw new Error(`node id trùng trong patch: ${id}`);
    const node: NodeInstance = {
      id,
      def,
      x: opts.x ?? 0,
      y: opts.y ?? 0,
      width: opts.width,
      pinValues: new Map(),
      outputs: new Map(),
      state: def.createState ? def.createState() : undefined,
      lastInputs: null,
      forceDirty: true,
    };
    for (const pin of def.pins) {
      if (pin.direction === "output") node.outputs.set(pin.name, spreadFrom([]));
    }
    if (opts.values) {
      for (const [pinName, values] of Object.entries(opts.values)) {
        node.pinValues.set(pinName, spreadFrom(values.slice()));
      }
    }
    this.nodes.set(id, node);
    this.topoCache = null;
    this.emit();
    return node;
  }

  removeNode(id: string): void {
    if (!this.nodes.delete(id)) return;
    this.links = this.links.filter((l) => l.fromNode !== id && l.toNode !== id);
    this.topoCache = null;
    this.emit();
  }

  private pinDef(node: NodeInstance, pinName: string): PinDef {
    const pin = pinsOf(node).find((p) => p.name === pinName);
    if (!pin) throw new Error(`node ${node.id} (${node.def.id}) không có pin "${pinName}"`);
    return pin;
  }

  connect(fromNode: string, fromPin: string, toNode: string, toPin: string): Link {
    const src = this.nodes.get(fromNode);
    const dst = this.nodes.get(toNode);
    if (!src) throw new Error(`node nguồn không tồn tại: ${fromNode}`);
    if (!dst) throw new Error(`node đích không tồn tại: ${toNode}`);
    const srcPin = this.pinDef(src, fromPin);
    const dstPin = this.pinDef(dst, toPin);
    if (srcPin.direction !== "output")
      throw new Error(`pin nguồn phải là output: ${fromNode}.${fromPin}`);
    if (dstPin.direction !== "input")
      throw new Error(`pin đích phải là input: ${toNode}.${toPin}`);
    if (!typesCompatible(srcPin.type, dstPin.type))
      throw new Error(
        `kiểu pin không khớp: ${srcPin.type} -> ${dstPin.type} (${fromNode}.${fromPin} -> ${toNode}.${toPin})`,
      );
    // Mỗi input tối đa một link; nối mới thay link cũ.
    this.links = this.links.filter((l) => !(l.toNode === toNode && l.toPin === toPin));
    const link: Link = { fromNode, fromPin, toNode, toPin };
    this.links.push(link);
    dst.forceDirty = true;
    this.topoCache = null;
    this.emit();
    return link;
  }

  disconnect(toNode: string, toPin: string): void {
    const before = this.links.length;
    this.links = this.links.filter((l) => !(l.toNode === toNode && l.toPin === toPin));
    if (this.links.length !== before) {
      const dst = this.nodes.get(toNode);
      if (dst) dst.forceDirty = true;
      this.topoCache = null;
      this.emit();
    }
  }

  /** Đặt giá trị pin input chưa nối hoặc pin config (editor/inspector/importer). */
  setPinValue(nodeId: string, pinName: string, values: unknown[]): void {
    const node = this.nodes.get(nodeId);
    if (!node) throw new Error(`node không tồn tại: ${nodeId}`);
    const pin = this.pinDef(node, pinName);
    if (pin.direction === "output") throw new Error(`không đặt giá trị cho output: ${pinName}`);
    node.pinValues.set(pinName, spreadFrom(values.slice()));
    if (node.def.dynamicInputs && pinName === node.def.dynamicInputs.configPin) {
      const valid = new Set(pinsOf(node).map((p) => p.name));
      this.links = this.links.filter(
        (l) => !(l.toNode === nodeId && !valid.has(l.toPin)),
      );
      this.topoCache = null;
    }
    node.forceDirty = true;
    this.emit();
  }

  /** Giá trị hiệu dụng của một pin input/config tại thời điểm hiện tại. */
  inputValue(node: NodeInstance, pin: PinDef): Spread<unknown> {
    if (pin.direction === "input") {
      const link = this.links.find((l) => l.toNode === node.id && l.toPin === pin.name);
      if (link) {
        const src = this.nodes.get(link.fromNode);
        const value = src?.outputs.get(link.fromPin) ?? spreadFrom([]);
        const srcPin = (src ? pinsOf(src) : []).find((p) => p.name === link.fromPin);
        return srcPin ? convertSpread(value, srcPin.type, pin.type) : value;
      }
    }
    return node.pinValues.get(pin.name) ?? defaultSpread(pin);
  }

  outputValue(nodeId: string, pinName: string): Spread<unknown> {
    return this.nodes.get(nodeId)?.outputs.get(pinName) ?? spreadFrom([]);
  }

  /** Thứ tự topological; cạnh vào node breaksCycle không tính là phụ thuộc. */
  private topoOrder(): string[] {
    if (this.topoCache) return this.topoCache;
    const indegree = new Map<string, number>();
    const downstream = new Map<string, string[]>();
    for (const id of this.nodes.keys()) {
      indegree.set(id, 0);
      downstream.set(id, []);
    }
    for (const link of this.links) {
      const dst = this.nodes.get(link.toNode);
      if (!dst || dst.def.breaksCycle) continue;
      indegree.set(link.toNode, (indegree.get(link.toNode) ?? 0) + 1);
      downstream.get(link.fromNode)?.push(link.toNode);
    }
    const queue = [...this.nodes.keys()].filter((id) => indegree.get(id) === 0);
    const order: string[] = [];
    while (queue.length > 0) {
      const id = queue.shift() as string;
      order.push(id);
      for (const next of downstream.get(id) ?? []) {
        const d = (indegree.get(next) ?? 0) - 1;
        indegree.set(next, d);
        if (d === 0) queue.push(next);
      }
    }
    this.cycleNodes = [...this.nodes.keys()].filter((id) => !order.includes(id));
    this.topoCache = order;
    return order;
  }

  evaluateFrame(time = 0, delta = 1 / 60): FrameResult {
    this.frame++;
    const evaluated: string[] = [];
    const errors: { nodeId: string; message: string }[] = [];
    const order = this.topoOrder();
    for (const id of this.cycleNodes) {
      errors.push({ nodeId: id, message: "chu trình không qua FrameDelay" });
    }

    for (const id of order) {
      const node = this.nodes.get(id) as NodeInstance;
      const inputs: Record<string, Spread<unknown>> = {};
      const config: Record<string, Spread<unknown>> = {};
      for (const pin of pinsOf(node)) {
        if (pin.direction === "input") inputs[pin.name] = this.inputValue(node, pin);
        else if (pin.direction === "config") config[pin.name] = this.inputValue(node, pin);
      }

      const snapshot = new Map<string, Spread<unknown>>([
        ...Object.entries(inputs),
        ...Object.entries(config),
      ]);
      const changed =
        node.forceDirty ||
        node.def.alwaysEvaluate === true ||
        node.lastInputs === null ||
        [...snapshot.entries()].some(([name, value]) => {
          const prev = node.lastInputs?.get(name);
          return !prev || !spreadEquals(prev, value);
        });
      if (!changed) continue;

      node.lastInputs = snapshot;
      node.forceDirty = false;

      // Auto-nil (spec §3)
      const nilPolicy = node.def.nilPolicy ?? "propagate";
      if (nilPolicy === "propagate") {
        const hasNil = pinsOf(node).some(
          (pin) =>
            pin.direction === "input" &&
            pin.cardinality !== "single" &&
            !pin.optional &&
            inputs[pin.name]?.isNil,
        );
        if (hasNil) {
          for (const pin of pinsOf(node)) {
            if (pin.direction === "output") node.outputs.set(pin.name, spreadFrom([]));
          }
          evaluated.push(id);
          continue;
        }
      }

      try {
        const result = node.def.evaluate({
          inputs,
          config,
          state: node.state,
          frame: this.frame,
          time,
          delta,
        });
        if (result) {
          for (const pin of pinsOf(node)) {
            if (pin.direction === "output" && result[pin.name]) {
              node.outputs.set(pin.name, result[pin.name] as Spread<unknown>);
            }
          }
        }
        evaluated.push(id);
      } catch (err) {
        for (const pin of pinsOf(node)) {
          if (pin.direction === "output") node.outputs.set(pin.name, spreadFrom([]));
        }
        errors.push({ nodeId: id, message: err instanceof Error ? err.message : String(err) });
      }
    }

    // Node breaksCycle chụp input sau frame để phát ra frame sau.
    for (const node of this.nodes.values()) {
      if (!node.def.breaksCycle) continue;
      const inputPin = pinsOf(node).find((p) => p.direction === "input");
      if (inputPin) {
        (node.state as { stored: Spread<unknown> }).stored = this.inputValue(node, inputPin);
      }
    }

    // Bang tự reset sau frame (spec §7)
    for (const node of this.nodes.values()) {
      for (const pin of pinsOf(node)) {
        if (pin.direction !== "output" || !pin.bang) continue;
        const value = node.outputs.get(pin.name);
        if (value && value.items.some((v) => typeof v === "number" && v >= 0.5)) {
          node.outputs.set(
            pin.name,
            spreadFrom(value.items.map(() => 0)),
          );
        }
      }
    }

    return { frame: this.frame, evaluated, errors };
  }

  toJSON(): unknown {
    return {
      version: 1,
      nodes: [...this.nodes.values()].map((node) => ({
        id: node.id,
        def: node.def.id,
        x: node.x,
        y: node.y,
        width: node.width,
        values: Object.fromEntries(
          [...node.pinValues.entries()].map(([name, value]) => [name, value.toArray()]),
        ),
      })),
      links: this.links.map((l) => ({ ...l })),
    };
  }

  static fromJSON(registry: Registry, json: unknown): Patch {
    const data = json as {
      nodes: { id: string; def: string; x?: number; y?: number; width?: number; values?: Record<string, unknown[]> }[];
      links: Link[];
    };
    const patch = new Patch(registry);
    for (const n of data.nodes) {
      patch.addNode(n.def, { id: n.id, x: n.x, y: n.y, width: n.width, values: n.values });
    }
    for (const l of data.links) patch.connect(l.fromNode, l.fromPin, l.toNode, l.toPin);
    return patch;
  }
}
