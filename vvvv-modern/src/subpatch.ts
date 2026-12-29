// Subpatch: đóng gói một Patch thành NodeDef.
// Giao diện suy ra từ IOBox có Descriptive Name trong patch con:
// - IOBox không có link vào pin input của nó  -> pin input của subpatch
// - IOBox có link vào pin input của nó        -> pin output của subpatch

import { Patch, pinsOf, type NodeDef, type NodeInstance, type PinDef, type Registry } from "./engine.ts";
import { spreadFrom, type Spread } from "./spread.ts";

export interface SubpatchInterface {
  inputs: { pinName: string; nodeId: string; innerPin: string; type: PinDef["type"] }[];
  outputs: { pinName: string; nodeId: string; innerPin: string; type: PinDef["type"] }[];
}

const IOBOX_INPUT: Record<string, { input: string; output: string; type: PinDef["type"] }> = {
  "iobox-value": { input: "Y Input Value", output: "Y Output Value", type: "Value" },
  "iobox-string": { input: "Input String", output: "Output String", type: "String" },
  "iobox-generic": { input: "Input", output: "Output", type: "Generic" },
};

export function subpatchInterface(inner: Patch): SubpatchInterface {
  const inputs: SubpatchInterface["inputs"] = [];
  const outputs: SubpatchInterface["outputs"] = [];
  for (const node of inner.nodes.values()) {
    const io = IOBOX_INPUT[node.def.id];
    if (!io) continue;
    const name = node.pinValues.get("Descriptive Name")?.items[0];
    if (!name || typeof name !== "string") continue;
    const hasIncoming = inner.links.some(
      (l) => l.toNode === node.id && l.toPin === io.input,
    );
    if (hasIncoming) {
      outputs.push({ pinName: name, nodeId: node.id, innerPin: io.output, type: io.type });
    } else {
      inputs.push({ pinName: name, nodeId: node.id, innerPin: io.input, type: io.type });
    }
  }
  return { inputs, outputs };
}

export function createSubpatchDef(
  registry: Registry,
  id: string,
  name: string,
  innerJSON: unknown,
): NodeDef {
  const probe = Patch.fromJSON(registry, innerJSON);
  const iface = subpatchInterface(probe);
  const pins: PinDef[] = [
    ...iface.inputs.map((p) => ({
      name: p.pinName,
      type: p.type,
      direction: "input" as const,
      default: p.type === "Value" ? [0] : [""],
    })),
    ...iface.outputs.map((p) => ({
      name: p.pinName,
      type: p.type,
      direction: "output" as const,
    })),
    { name: "Descriptive Name", type: "String", direction: "config", default: [""] },
  ];
  const def: NodeDef & { innerJSON?: unknown } = {
    id,
    name,
    category: "Subpatch",
    family: "map",
    nilPolicy: "handle",
    alwaysEvaluate: true,
    pins,
    createState: () => ({ inner: Patch.fromJSON(registry, innerJSON) }),
    evaluate: (ctx) => {
      const inner = (ctx.state as { inner: Patch }).inner;
      for (const input of iface.inputs) {
        const value = ctx.inputs[input.pinName] as Spread<unknown>;
        const node = inner.nodes.get(input.nodeId);
        if (node && value) {
          node.pinValues.set(input.innerPin, value);
          node.forceDirty = true;
        }
      }
      inner.evaluateFrame(ctx.time, ctx.delta);
      const result: Record<string, Spread<unknown>> = {};
      for (const output of iface.outputs) {
        result[output.pinName] =
          inner.nodes.get(output.nodeId)?.outputs.get(output.innerPin) ?? spreadFrom([]);
      }
      return result;
    },
  };
  def.innerJSON = innerJSON;
  return def;
}

let packageCounter = 0;

/**
 * Đóng gói các node được chọn thành một node subpatch ngay trong patch.
 * Link cắt qua biên trở thành pin của subpatch (IOBox bên trong).
 * Trả về node subpatch mới.
 */
export function packageSelection(
  patch: Patch,
  registry: Registry,
  ids: Iterable<string>,
  name: string,
): NodeInstance {
  const selected = new Set([...ids].filter((id) => patch.nodes.has(id)));
  if (selected.size === 0) throw new Error("Chưa chọn node nào để đóng gói");

  const inner = new Patch(registry);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const id of selected) {
    const node = patch.nodes.get(id) as NodeInstance;
    minX = Math.min(minX, node.x); minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x); maxY = Math.max(maxY, node.y);
    const values = Object.fromEntries(
      [...node.pinValues.entries()].map(([k, v]) => [k, v.toArray()]),
    );
    inner.addNode(node.def.id, { id, x: node.x - minX, y: node.y - minY, values });
  }

  const usedNames = new Set<string>();
  const uniqueName = (base: string): string => {
    let candidate = base;
    let i = 2;
    while (usedNames.has(candidate)) candidate = `${base} ${i++}`;
    usedNames.add(candidate);
    return candidate;
  };
  const ioboxFor = (type: PinDef["type"]): string =>
    type === "Value" ? "iobox-value" : type === "String" ? "iobox-string" : "iobox-generic";
  const pinType = (node: NodeInstance, pinName: string): PinDef["type"] =>
    pinsOf(node).find((p) => p.name === pinName)?.type ?? "Generic";
  const shortName = (node: NodeInstance): string =>
    String(node.pinValues.get("Descriptive Name")?.items[0] || node.def.name)
      .replace(/\s*\(.*\)\s*$/, "");

  interface Boundary { pinName: string; outsideNode: string; outsidePin: string }
  const boundaryIn: Boundary[] = [];
  const boundaryOut: Boundary[] = [];
  const outBoxBySource = new Map<string, string>();
  let boxY = 0;

  for (const link of patch.links) {
    const fromIn = selected.has(link.fromNode);
    const toIn = selected.has(link.toNode);
    if (fromIn && toIn) {
      inner.connect(link.fromNode, link.fromPin, link.toNode, link.toPin);
    } else if (!fromIn && toIn) {
      const dst = patch.nodes.get(link.toNode) as NodeInstance;
      const type = pinType(dst, link.toPin);
      const pinName = uniqueName(`${shortName(dst)} ${link.toPin}`);
      const box = inner.addNode(ioboxFor(type), {
        x: -260, y: boxY,
        values: { "Descriptive Name": [pinName] },
      });
      boxY += 90;
      const io = IOBOX_INPUT[box.def.id] as { input: string; output: string };
      inner.connect(box.id, io.output, link.toNode, link.toPin);
      boundaryIn.push({ pinName, outsideNode: link.fromNode, outsidePin: link.fromPin });
    } else if (fromIn && !toIn) {
      const key = `${link.fromNode}:${link.fromPin}`;
      let pinName = outBoxBySource.get(key);
      if (!pinName) {
        const src = patch.nodes.get(link.fromNode) as NodeInstance;
        const type = pinType(src, link.fromPin);
        pinName = uniqueName(`${shortName(src)} ${link.fromPin}`);
        const box = inner.addNode(ioboxFor(type), {
          x: maxX - minX + 260, y: boxY,
          values: { "Descriptive Name": [pinName] },
        });
        boxY += 90;
        const io = IOBOX_INPUT[box.def.id] as { input: string; output: string };
        inner.connect(link.fromNode, link.fromPin, box.id, io.input);
        outBoxBySource.set(key, pinName);
      }
      boundaryOut.push({ pinName, outsideNode: link.toNode, outsidePin: link.toPin });
    }
  }

  const defId = `subpatch-user-${++packageCounter}-${Date.now().toString(36)}`;
  const def = createSubpatchDef(registry, defId, `${name} (Subpatch)`, inner.toJSON());
  registry.register(def);
  const subNode = patch.addNode(def.id, {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
    values: { "Descriptive Name": [name] },
  });
  for (const id of selected) patch.removeNode(id);
  for (const b of boundaryIn) {
    try { patch.connect(b.outsideNode, b.outsidePin, subNode.id, b.pinName); } catch { /* kiểu không hợp */ }
  }
  for (const b of boundaryOut) {
    try { patch.connect(subNode.id, b.pinName, b.outsideNode, b.outsidePin); } catch { /* kiểu không hợp */ }
  }
  return subNode;
}
