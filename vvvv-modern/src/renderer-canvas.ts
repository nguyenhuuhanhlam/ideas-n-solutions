// Renderer Canvas2D: tiêu thụ drawList của Renderer sink.
// Tọa độ VVVV: gốc giữa, Y hướng lên, đơn vị -1..1 theo cạnh ngắn.

import type { Layer } from "./builtins-extra.ts";
import { identity, type Mat4 } from "./transform.ts";

export interface TextureSource {
  kind: string;
  filename?: string;
  image?: unknown;
}

export interface RenderOptions {
  width: number;
  height: number;
  background?: number[] | null;
  clear?: boolean;
  /** Trả ảnh đã nạp (HTMLImageElement/canvas) theo filename, hoặc null nếu chưa sẵn. */
  resolveTexture?: (texture: TextureSource) => unknown | null;
}

type Ctx = Record<string, unknown> & {
  save(): void;
  restore(): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
  arc(x: number, y: number, r: number, start: number, end: number, ccw?: boolean): void;
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void;
  fill(): void;
  stroke(): void;
  clip(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  strokeText(text: string, x: number, y: number): void;
  drawImage(image: unknown, x: number, y: number, w: number, h: number): void;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): {
    addColorStop(offset: number, color: string): void;
  };
};

const BLEND_MODES: Record<string, string> = {
  sourceover: "source-over",
  source_over: "source-over",
  lighter: "lighter",
  multiply: "multiply",
  screen: "screen",
  overlay: "overlay",
  darken: "darken",
  lighten: "lighten",
  difference: "difference",
  exclusion: "exclusion",
  xor: "xor",
  copy: "copy",
  destinationover: "destination-over",
};

export function colorCss(color: unknown, fallback = "rgba(215,218,224,1)"): string {
  if (Array.isArray(color) && color.length >= 3) {
    const [r, g, b, a = 1] = color as number[];
    return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;
  }
  if (typeof color === "string" && color) return color;
  return fallback;
}

interface RenderState {
  fill?: Record<string, unknown[]>;
  stroke?: Record<string, unknown[]>;
  shadow?: Record<string, unknown[]>;
  blend?: Record<string, unknown[]>;
  gradient?: Record<string, unknown[]>;
}

function parseRenderState(raw: unknown): RenderState {
  const state: RenderState = {};
  if (!raw || typeof raw !== "object") return state;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const props = value as Record<string, unknown[]>;
    if (key.startsWith("Fill")) state.fill = props;
    else if (key.startsWith("Stroke")) state.stroke = props;
    else if (key.startsWith("Shadow")) state.shadow = props;
    else if (key.startsWith("Blend")) state.blend = props;
    else if (key.startsWith("LinearGradient")) state.gradient = props;
  }
  return state;
}

const first = (props: Record<string, unknown[]> | undefined, name: string): unknown =>
  props?.[name]?.[0];

export class CanvasRenderer {
  private ctx: Ctx;

  constructor(ctx: unknown) {
    this.ctx = ctx as Ctx;
  }

  render(layers: unknown[], options: RenderOptions): void {
    const { width, height } = options;
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (options.clear !== false) {
      ctx.fillStyle = colorCss(options.background, "#0c0d10");
      ctx.fillRect(0, 0, width, height);
    }
    const scale = Math.min(width, height) / 2;
    for (const layer of layers) {
      if (layer && typeof layer === "object") {
        this.drawLayer(layer as Layer, options, scale);
      }
    }
    ctx.restore();
  }

  private applyTransform(matrix: Mat4, options: RenderOptions, scale: number): void {
    // screen = translate(center) * scale(s, -s) * matrix
    const m = matrix;
    this.ctx.setTransform(
      scale * (m[0] as number),
      -scale * (m[1] as number),
      scale * (m[4] as number),
      -scale * (m[5] as number),
      options.width / 2 + scale * (m[12] as number),
      options.height / 2 - scale * (m[13] as number),
    );
  }

  private applyRenderState(state: RenderState, scale: number, height = 500): void {
    const ctx = this.ctx;
    if (state.shadow) {
      ctx.shadowColor = colorCss(first(state.shadow, "Color"), "rgba(0,0,0,0.5)");
      ctx.shadowBlur = ((first(state.shadow, "Blur") as number) ?? 0) * scale;
      ctx.shadowOffsetX = ((first(state.shadow, "Offset X") as number) ?? 0) * scale;
      ctx.shadowOffsetY = -((first(state.shadow, "Offset Y") as number) ?? 0) * scale;
    }
    if (state.blend) {
      const mode = String(first(state.blend, "Mode") ?? "SourceOver")
        .toLowerCase()
        .replace(/[\s-]/g, "");
      ctx.globalCompositeOperation = BLEND_MODES[mode] ?? "source-over";
    }
    if (state.stroke) {
      ctx.strokeStyle = colorCss(first(state.stroke, "Color"));
      // Width tính theo pixel như gốc: lineWidth = Width / canvas.height (đơn vị -1..1)
      ctx.lineWidth = Math.max(0.0001, ((first(state.stroke, "Width") as number) ?? 1) / height);
      const cap = String(first(state.stroke, "Cap Style") ?? "Butt").toLowerCase();
      ctx.lineCap = ["butt", "round", "square"].includes(cap) ? cap : "butt";
      const join = String(first(state.stroke, "Join Style") ?? "Miter").toLowerCase();
      ctx.lineJoin = ["miter", "round", "bevel"].includes(join) ? join : "miter";
    }
  }

  private fillStyle(state: RenderState, layerColor: unknown): unknown {
    const ctx = this.ctx;
    if (state.gradient) {
      const g = state.gradient;
      const gradient = ctx.createLinearGradient(
        (first(g, "Start X") as number) ?? 0,
        (first(g, "Start Y") as number) ?? 0,
        (first(g, "End X") as number) ?? 1,
        (first(g, "End Y") as number) ?? 0,
      );
      const colors = (g["Colors"] ?? []) as unknown[];
      const positions = (g["Color Positions"] ?? []) as number[];
      colors.forEach((color, i) => {
        const pos = positions[i] ?? (colors.length > 1 ? i / (colors.length - 1) : 0);
        gradient.addColorStop(Math.min(1, Math.max(0, pos)), colorCss(color));
      });
      if (colors.length === 0) gradient.addColorStop(0, colorCss(layerColor));
      return gradient;
    }
    if (state.fill) return colorCss(first(state.fill, "Color"), colorCss(layerColor));
    return colorCss(layerColor);
  }

  private pathQuad(): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(-0.5, -0.5);
    ctx.lineTo(0.5, -0.5);
    ctx.lineTo(0.5, 0.5);
    ctx.lineTo(-0.5, 0.5);
    ctx.closePath();
  }

  private drawLayer(layer: Layer, options: RenderOptions, scale: number): void {
    const ctx = this.ctx;
    const matrix = (layer.transform as Mat4) ?? identity();
    const state = parseRenderState(layer.renderState);
    ctx.save();

    // Clipping layer: cắt theo hình của layer kẹp
    const clipping = layer["Clipping Layer"] as Layer | undefined;
    if (clipping && typeof clipping === "object") {
      this.applyTransform((clipping.transform as Mat4) ?? identity(), options, scale);
      if (clipping.kind === "arc") {
        ctx.beginPath();
        ctx.arc((clipping.X as number) ?? 0, 0, (clipping.Radius as number) ?? 0.5, 0, Math.PI * 2);
      } else {
        this.pathQuad();
      }
      ctx.clip();
    }

    this.applyTransform(matrix, options, scale);
    this.applyRenderState(state, scale, options.height);

    switch (layer.kind) {
      case "quad": {
        const texture = layer.Texture as TextureSource | undefined;
        const image =
          texture && options.resolveTexture ? options.resolveTexture(texture) : null;
        if (image) {
          const color = layer.Color as number[] | undefined;
          ctx.globalAlpha = Array.isArray(color) ? (color[3] ?? 1) : 1;
          // Ảnh lật Y vì hệ tọa độ VVVV hướng lên
          ctx.save();
          ctx.setTransform(
            scale * (matrix[0] as number),
            -scale * (matrix[1] as number),
            -scale * (matrix[4] as number),
            scale * (matrix[5] as number),
            options.width / 2 + scale * (matrix[12] as number),
            options.height / 2 - scale * (matrix[13] as number),
          );
          ctx.drawImage(image, -0.5, -0.5, 1, 1);
          ctx.restore();
        } else {
          this.pathQuad();
          ctx.fillStyle = this.fillStyle(state, layer.Color);
          ctx.fill();
          if (state.stroke) ctx.stroke();
        }
        break;
      }
      case "arc": {
        // Arc gốc: bán kính 1, góc theo vòng, không segment
        const start = ((layer["Start Angle"] as number) ?? 0) * Math.PI * 2;
        const end = ((layer["End Angle"] as number) ?? 0.5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(0, 0, 1, start, end);
        if (layer["Fill Color"] || state.fill || state.gradient) {
          ctx.fillStyle = this.fillStyle(state, layer["Fill Color"]);
          ctx.fill();
        }
        ctx.strokeStyle = state.stroke
          ? colorCss(first(state.stroke, "Color"))
          : colorCss(layer["Stroke Color"]);
        if (!state.stroke) {
          ctx.lineWidth = Math.max(0.0001, ((layer["Line Width"] as number) ?? 1) / options.height);
        }
        ctx.stroke();
        break;
      }
      case "text": {
        const fontName = String(layer.Font || "Arial");
        // Cỡ chữ theo scale Y của transform: 1 đơn vị = chiều cao chữ
        ctx.font = `1px ${fontName}`;
        const align = String(layer.Align || "left").toLowerCase();
        ctx.textAlign = ["left", "center", "right"].includes(align) ? align : "left";
        const baseline = String(layer.Baseline || "alphabetic").toLowerCase();
        ctx.textBaseline = ["alphabetic", "middle", "top", "bottom", "hanging"].includes(baseline)
          ? baseline
          : "alphabetic";
        // Lật lại Y để chữ không ngược
        ctx.save();
        ctx.setTransform(
          scale * (matrix[0] as number),
          -scale * (matrix[1] as number),
          -scale * (matrix[4] as number),
          scale * (matrix[5] as number),
          options.width / 2 + scale * (matrix[12] as number),
          options.height / 2 - scale * (matrix[13] as number),
        );
        ctx.fillStyle = this.fillStyle(state, layer.Color);
        ctx.fillText(String(layer.Text ?? ""), 0, 0);
        if (state.stroke) ctx.strokeText(String(layer.Text ?? ""), 0, 0);
        ctx.restore();
        break;
      }
      case "bezier": {
        const spreads = (layer.spreads ?? {}) as Record<string, number[]>;
        const xs = spreads["X"] ?? [layer.X as number];
        const ys = spreads["Y"] ?? [layer.Y as number];
        const c1x = spreads["Control 1 X"] ?? [];
        const c1y = spreads["Control 1 Y"] ?? [];
        const c2x = spreads["Control 2 X"] ?? [];
        const c2y = spreads["Control 2 Y"] ?? [];
        // Điểm kiểm soát tương đối như gốc: c1[i-1]+p[i-1], c2[i]+p[i]
        ctx.beginPath();
        if (xs.length > 0) ctx.moveTo(xs[0] as number, ys[0] as number);
        for (let i = 1; i < xs.length; i++) {
          ctx.bezierCurveTo(
            (c1x[i - 1] ?? 0) + (xs[i - 1] as number),
            (c1y[i - 1] ?? 0) + (ys[i - 1] as number),
            (c2x[i] ?? 0) + (xs[i] as number),
            (c2y[i] ?? 0) + (ys[i] as number),
            xs[i] as number,
            ys[i] as number,
          );
        }
        if (state.fill || state.gradient) {
          ctx.fillStyle = this.fillStyle(state, layer.Color);
          ctx.fill();
        }
        ctx.strokeStyle = state.stroke
          ? colorCss(first(state.stroke, "Color"))
          : colorCss(layer.Color);
        if (!state.stroke) ctx.lineWidth = 0.01;
        ctx.stroke();
        break;
      }
      default:
        break;
    }
    ctx.restore();
  }
}
