// Renderer Canvas2D theo đúng vvvv.js gốc:
// - tọa độ -1..1 kéo giãn lấp đầy khung theo từng trục (scale w/2, -h/2)
// - render state phẳng, mặc định fill trắng alpha 1, stroke đen alpha 0
// - chỉ fill/stroke khi alpha > 0; shadow tính pixel, không theo transform
// - nền phủ destination-over sau cùng

import type { Layer, RenderState } from "./builtins-extra.ts";
import { defaultRenderState } from "./builtins-extra.ts";
import { identity, type Mat4 } from "./transform.ts";

export interface TextureSource {
  kind: string;
  filename?: string;
  loaded?: boolean;
  image?: unknown;
}

export interface RenderOptions {
  width: number;
  height: number;
  background?: number[] | null;
  clear?: boolean;
  resolveTexture?: (texture: TextureSource) => unknown | null;
}

type Ctx = Record<string, unknown> & {
  save(): void;
  restore(): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  closePath(): void;
  arc(x: number, y: number, r: number, start: number, end: number, ccw?: boolean): void;
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void;
  fill(): void;
  stroke(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  strokeText(text: string, x: number, y: number): void;
  drawImage(image: unknown, x: number, y: number, w: number, h: number): void;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): {
    addColorStop(offset: number, color: string): void;
  };
};

export function colorCss(color: unknown, fallback = "rgba(255,255,255,1)"): string {
  if (Array.isArray(color) && color.length >= 3) {
    const [r, g, b, a = 1] = color as number[];
    return `rgba(${parseInt(String(r * 255))},${parseInt(String(g * 255))},${parseInt(String(b * 255))},${a})`;
  }
  if (typeof color === "string" && color) return color;
  return fallback;
}

const alphaOf = (color: unknown): number =>
  Array.isArray(color) ? ((color[3] as number) ?? 1) : 1;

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
    this.applyState(defaultRenderState(), options);
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(width / 2, -height / 2);
    for (const layer of layers) {
      if (layer && typeof layer === "object") {
        this.drawLayer(layer as Layer, options);
      }
    }
    ctx.restore();
    this.applyState(defaultRenderState(), options);
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = colorCss(options.background, "rgba(0,0,0,1)");
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  private applyState(state: RenderState, options: RenderOptions): void {
    const ctx = this.ctx;
    ctx.fillStyle = this.fillStyle(state);
    ctx.strokeStyle = colorCss(state.strokeColor, "rgba(0,0,0,0)");
    // lineWidth gốc: Width / canvas.height trong không gian -1..1
    ctx.lineWidth = state.lineWidth / options.height;
    ctx.lineCap = state.lineCap;
    ctx.lineJoin = state.lineJoin;
    ctx.shadowColor = colorCss(state.shadowColor, "rgba(0,0,0,1)");
    ctx.shadowBlur = state.shadowBlur;
    ctx.shadowOffsetX = state.shadowOffsetX;
    ctx.shadowOffsetY = state.shadowOffsetY;
    ctx.globalCompositeOperation = state.blendMode;
  }

  private fillStyle(state: RenderState): unknown {
    if (!state.gradient) return colorCss(state.fillColor);
    const g = state.gradient;
    const gradient = this.ctx.createLinearGradient(g.startX, g.startY, g.endX, g.endY);
    const stops = Math.max(g.colors.length, g.positions.length);
    for (let i = 0; i < stops; i++) {
      const color = g.colors[i % Math.max(1, g.colors.length)];
      const pos = g.positions[i % Math.max(1, g.positions.length)] ?? 0;
      try {
        gradient.addColorStop(pos, colorCss(color));
      } catch {
        // Canvas ném lỗi khi pos ngoài 0..1; gốc cũng vậy, bỏ stop lỗi
      }
    }
    return gradient;
  }

  private drawLayer(layer: Layer, options: RenderOptions): void {
    const ctx = this.ctx;
    const matrix = (layer.transform as Mat4) ?? identity();
    const state = (layer.renderState as RenderState | null) ?? defaultRenderState();
    const applyMatrix = (): void => {
      ctx.transform(
        matrix[0] as number, matrix[1] as number,
        matrix[4] as number, matrix[5] as number,
        matrix[12] as number, matrix[13] as number,
      );
    };

    switch (layer.kind) {
      case "quad": {
        // Quad gốc không có render state, chỉ Color/Texture
        ctx.save();
        applyMatrix();
        const texture = layer.Texture as TextureSource | undefined;
        const hasTexture = Boolean(texture?.filename);
        const image =
          hasTexture && options.resolveTexture ? options.resolveTexture(texture as TextureSource) : null;
        if (hasTexture) {
          if (image) {
            const color = layer.Color as number[] | undefined;
            ctx.globalAlpha = Array.isArray(color) ? (color[3] ?? 1) : 1;
            ctx.save();
            ctx.translate(-0.5, 0.5);
            const img = image as { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number };
            const iw = img.naturalWidth ?? img.width ?? 1;
            const ih = img.naturalHeight ?? img.height ?? 1;
            ctx.scale(1 / iw, -1 / ih);
            ctx.drawImage(image, 0, 0, iw, ih);
            ctx.restore();
            ctx.fillStyle = "rgba(0,0,0,0.001)";
            ctx.fillRect(-0.5, -0.5, 1, 1);
            ctx.globalAlpha = 1;
          }
          // Texture chưa nạp: gốc không vẽ gì
        } else {
          ctx.fillStyle = colorCss(layer.Color);
          ctx.fillRect(-0.5, -0.5, 1, 1);
        }
        ctx.restore();
        break;
      }
      case "arc": {
        ctx.save();
        applyMatrix();
        this.applyState(state, options);
        const start = ((layer["Start Angle"] as number) ?? 0) * Math.PI * 2;
        const end = ((layer["End Angle"] as number) ?? 0.5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(0, 0, 1, start, end);
        if (alphaOf(state.fillColor) > 0 || state.gradient) ctx.fill();
        if (alphaOf(state.strokeColor) > 0) ctx.stroke();
        ctx.restore();
        break;
      }
      case "text": {
        ctx.save();
        applyMatrix();
        this.applyState(state, options);
        ctx.scale(1 / 100, -1 / 100);
        const font = String(layer.Font || "10px sans-serif");
        ctx.font = font.includes("px") ? `100px ${font.replace(/^\d+px\s*/, "")}` : `100px ${font}`;
        ctx.textAlign = String(layer.Align || "start");
        ctx.textBaseline = String(layer.Baseline || "alphabetic");
        const text = String(layer.Text ?? "");
        if (alphaOf(state.fillColor) > 0 || state.gradient) ctx.fillText(text, 0, 0);
        if (alphaOf(state.strokeColor) > 0) ctx.strokeText(text, 0, 0);
        ctx.restore();
        break;
      }
      case "bezier": {
        const spreads = (layer.spreads ?? {}) as Record<string, number[]>;
        const xs = spreads["X"] ?? [];
        const ys = spreads["Y"] ?? [];
        if (xs.length < 1) break;
        const c1x = spreads["Control 1 X"] ?? [];
        const c1y = spreads["Control 1 Y"] ?? [];
        const c2x = spreads["Control 2 X"] ?? [];
        const c2y = spreads["Control 2 Y"] ?? [];
        ctx.save();
        applyMatrix();
        this.applyState(state, options);
        ctx.beginPath();
        ctx.moveTo(xs[0] as number, ys[0] as number);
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
        if (alphaOf(state.fillColor) > 0 || state.gradient) ctx.fill();
        if (alphaOf(state.strokeColor) > 0) ctx.stroke();
        ctx.restore();
        break;
      }
      default:
        break;
    }
  }
}
