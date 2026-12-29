// Importer .v4p (XML của VVVV beta / VVVV.js) vào engine.
// Node lạ -> placeholder giữ pin/link, output NIL, báo trong report.

import { Patch, type Registry, type NodeDef, type PinDef } from "./engine.ts";
import { spreadFrom } from "./spread.ts";
import { parsePinValues } from "./nodes.ts";
import { createSubpatchDef } from "./subpatch.ts";

export interface ImportOptions {
  /** Trả XML của subpatch theo filename trong patch cha, hoặc null nếu không có. */
  resolveSubpatch?: (filename: string) => string | null;
}

export interface ImportReport {
  version: string;
  nodeCount: number;
  linkCount: number;
  placeholders: string[];
  warnings: string[];
  skippedLinks: string[];
}

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function parseAttrs(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([\w-]+)="([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tag)) !== null) {
    attrs[m[1] as string] = decodeEntities(m[2] as string);
  }
  return attrs;
}

interface RawPin {
  name: string;
  visible: boolean;
  values?: string;
  sliceCount?: number;
}

interface RawNode {
  id: string;
  systemName: string;
  filename?: string;
  componentMode?: string;
  x: number;
  y: number;
  width?: number;
  pins: RawPin[];
}

function parseRaw(xml: string): { version: string; nodes: RawNode[]; links: Record<string, string>[] } {
  const versionMatch = /<!DOCTYPE\s+PATCH\s+SYSTEM\s+"[^"]*\/(vvvv[^"]+)\.dtd"/.exec(xml);
  const version = versionMatch ? (versionMatch[1] as string).replace(/^vvvv/, "") : "unknown";

  const nodes: RawNode[] = [];
  const nodeRe = /<NODE\b([^>]*)>([\s\S]*?)<\/NODE>/g;
  let m: RegExpExecArray | null;
  while ((m = nodeRe.exec(xml)) !== null) {
    const attrs = parseAttrs(m[1] as string);
    const body = m[2] as string;
    const componentMode = attrs.componentmode;
    const boundsType = componentMode === "InABox" ? "Box" : "Node";
    let x = 0;
    let y = 0;
    let width: number | undefined;
    const boundsRe = /<BOUNDS\b([^>]*?)\/?>/g;
    let b: RegExpExecArray | null;
    while ((b = boundsRe.exec(body)) !== null) {
      const ba = parseAttrs(b[1] as string);
      if (ba.type === boundsType) {
        x = parseFloat(ba.left ?? "0") / 15;
        y = parseFloat(ba.top ?? "0") / 15;
        const rawWidth = parseFloat(ba.width ?? "0");
        // width=100 là placeholder; chỉ dùng khi là kích thước thật
        if (rawWidth > 600) width = rawWidth / 15;
        break;
      }
    }
    const pins: RawPin[] = [];
    const pinRe = /<PIN\b([^>]*?)\/?>/g;
    let p: RegExpExecArray | null;
    while ((p = pinRe.exec(body)) !== null) {
      const pa = parseAttrs(p[1] as string);
      pins.push({
        name: pa.pinname ?? "",
        visible: pa.visible !== "0",
        values: pa.values,
        sliceCount: pa.slicecount !== undefined ? parseInt(pa.slicecount, 10) : undefined,
      });
    }
    nodes.push({
      id: attrs.id ?? String(nodes.length),
      systemName: attrs.systemname || attrs.nodename || "",
      filename: attrs.filename,
      componentMode,
      x,
      y,
      width,
      pins,
    });
  }

  const links: Record<string, string>[] = [];
  const linkRe = /<LINK\b([^>]*?)\/?>/g;
  while ((m = linkRe.exec(xml)) !== null) {
    links.push(parseAttrs(m[1] as string));
  }
  return { version, nodes, links };
}

function placeholderDef(name: string, pins: PinDef[]): NodeDef {
  return {
    id: `placeholder:${name.toLowerCase()}`,
    name,
    category: "Placeholder",
    family: "map",
    nilPolicy: "handle",
    pins,
    evaluate: () => {
      const result: Record<string, ReturnType<typeof spreadFrom>> = {};
      for (const pin of pins) {
        if (pin.direction === "output") result[pin.name] = spreadFrom([]);
      }
      return result;
    },
  };
}

export function importV4p(xml: string, registry: Registry, options: ImportOptions = {}): { patch: Patch; report: ImportReport } {
  const raw = parseRaw(xml);
  const patch = new Patch(registry);
  const report: ImportReport = {
    version: raw.version,
    nodeCount: 0,
    linkCount: 0,
    placeholders: [],
    warnings: [],
    skippedLinks: [],
  };

  // Suy chiều pin từ link cho placeholder/pin lạ
  const pinDirection = new Map<string, "input" | "output">();
  for (const link of raw.links) {
    pinDirection.set(`${link.srcnodeid}.${link.srcpinname}`, "output");
    pinDirection.set(`${link.dstnodeid}.${link.dstpinname}`, "input");
  }

  for (const rawNode of raw.nodes) {
    let def = registry.get(rawNode.systemName);
    if (!def && rawNode.filename && options.resolveSubpatch) {
      const subXml = options.resolveSubpatch(rawNode.filename);
      if (subXml) {
        const base = rawNode.filename.replace(/\\/g, "/").split("/").pop() ?? rawNode.systemName;
        const subName = rawNode.systemName || base.replace(/\.v4p$/i, "");
        const subId = "subpatch:" + subName.toLowerCase();
        def = registry.get(subId);
        if (!def) {
          const sub = importV4p(subXml, registry, options);
          def = registry.upsert(
            createSubpatchDef(registry, subId, subName, sub.patch.toJSON()),
          );
          report.placeholders.push(...sub.report.placeholders);
        }
        rawNode.systemName = subName;
      }
    }
    if (!def && rawNode.filename) {
      const base = rawNode.filename.replace(/\\/g, "/").split("/").pop() ?? rawNode.systemName;
      rawNode.systemName = rawNode.systemName || base;
    }
    if (!def) {
      const pins: PinDef[] = rawNode.pins.map((pin) => ({
        name: pin.name,
        type: "Generic",
        direction: pinDirection.get(`${rawNode.id}.${pin.name}`) ?? (pin.visible ? "input" : "config"),
      }));
      // Pin xuất hiện trong link nhưng không có trong NODE
      for (const link of raw.links) {
        if (link.srcnodeid === rawNode.id && !pins.some((p) => p.name === link.srcpinname)) {
          pins.push({ name: link.srcpinname as string, type: "Generic", direction: "output" });
        }
        if (link.dstnodeid === rawNode.id && !pins.some((p) => p.name === link.dstpinname)) {
          pins.push({ name: link.dstpinname as string, type: "Generic", direction: "input" });
        }
      }
      def = registry.upsert(placeholderDef(rawNode.systemName, pins));
      if (!report.placeholders.includes(rawNode.systemName)) {
        report.placeholders.push(rawNode.systemName);
      }
    } else {
      // Pin lạ trong file cũ: gộp vào def để không mất link/giá trị
      const extraPins: PinDef[] = [];
      for (const pin of rawNode.pins) {
        if (!def.pins.some((p) => p.name === pin.name)) {
          extraPins.push({
            name: pin.name,
            type: "Generic",
            direction: pinDirection.get(`${rawNode.id}.${pin.name}`) ?? (pin.visible ? "input" : "config"),
            // Pin lạ không được gây auto-nil cho cả node (VD LFO Pause/Reverse)
            optional: true,
            default: [0],
          });
        }
      }
      for (const link of raw.links) {
        if (link.srcnodeid === rawNode.id && !def.pins.some((p) => p.name === link.srcpinname)) {
          extraPins.push({ name: link.srcpinname as string, type: "Generic", direction: "output" });
        }
        if (link.dstnodeid === rawNode.id && !def.pins.some((p) => p.name === link.dstpinname)) {
          extraPins.push({ name: link.dstpinname as string, type: "Generic", direction: "input", optional: true, default: [0] });
        }
      }
      if (extraPins.length > 0) {
        def = registry.upsert({ ...def, pins: extraPins });
      }
    }

    const node = patch.addNode(def.id, { id: rawNode.id, x: rawNode.x, y: rawNode.y, width: rawNode.width });
    report.nodeCount++;

    for (const rawPin of rawNode.pins) {
      if (rawPin.values === undefined) continue;
      const pinDef = def.pins.find((p) => p.name === rawPin.name);
      if (!pinDef || pinDef.direction === "output") continue;
      const parsed = parsePinValues(
        rawPin.values,
        pinDef.type === "Value" ? "Value" : "String",
        raw.version,
      );
      let values = parsed.toArray() as unknown[];
      if (pinDef.type === "Color") {
        values = values.map((v) =>
          typeof v === "string" ? v.split(",").map((n) => parseFloat(n)) : v,
        );
      } else if (pinDef.type === "Generic") {
        // Đoán số nếu toàn bộ parse được
        const numeric = values.map((v) => (typeof v === "string" ? parseFloat(v) : v));
        if (numeric.every((v) => typeof v === "number" && !Number.isNaN(v))) values = numeric;
      }
      node.pinValues.set(rawPin.name, spreadFrom(values));
    }
  }

  // Pin động: suy Input Count từ chỉ số pin lớn nhất xuất hiện trong file
  for (const node of patch.nodes.values()) {
    const dynamic = node.def.dynamicInputs;
    if (!dynamic) continue;
    let maxIndex = dynamic.defaultCount;
    const pattern = new RegExp("^" + dynamic.prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(\\d+)$");
    for (const link of raw.links) {
      if (link.dstnodeid !== node.id) continue;
      const m = pattern.exec(link.dstpinname ?? "");
      if (m) maxIndex = Math.max(maxIndex, parseInt(m[1] as string, 10));
    }
    const current = node.pinValues.get(dynamic.configPin)?.items[0];
    if (typeof current !== "number" || current < maxIndex) {
      node.pinValues.set(dynamic.configPin, spreadFrom([maxIndex]));
    }
  }

  for (const link of raw.links) {
    try {
      patch.connect(
        link.srcnodeid as string,
        link.srcpinname as string,
        link.dstnodeid as string,
        link.dstpinname as string,
      );
      report.linkCount++;
    } catch (err) {
      report.skippedLinks.push(
        `${link.srcnodeid}.${link.srcpinname} -> ${link.dstnodeid}.${link.dstpinname}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  return { patch, report };
}
