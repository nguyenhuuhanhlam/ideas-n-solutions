// Subpatch: đóng gói một Patch thành NodeDef.
// Giao diện suy ra từ IOBox có Descriptive Name trong patch con:
// - IOBox không có link vào pin input của nó  -> pin input của subpatch
// - IOBox có link vào pin input của nó        -> pin output của subpatch

import { Patch, type NodeDef, type PinDef, type Registry } from "./engine.ts";
import { spreadFrom, type Spread } from "./spread.ts";

export interface SubpatchInterface {
  inputs: { pinName: string; nodeId: string; innerPin: string; type: PinDef["type"] }[];
  outputs: { pinName: string; nodeId: string; innerPin: string; type: PinDef["type"] }[];
}

const IOBOX_INPUT: Record<string, { input: string; output: string; type: PinDef["type"] }> = {
  "iobox-value": { input: "Y Input Value", output: "Y Output Value", type: "Value" },
  "iobox-string": { input: "Input String", output: "Output String", type: "String" },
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
  return {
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
}
