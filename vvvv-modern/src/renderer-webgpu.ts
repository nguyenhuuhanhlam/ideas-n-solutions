// Renderer WebGPU cho quad instancing.
// Một draw call cho mọi quad: instance buffer chứa ma trận 4x4 + màu.
// Layer không phải quad màu (text/arc/texture/render state phức tạp)
// thì canUseWebGPU trả false để nơi gọi fallback Canvas2D.

import { identity, type Mat4 } from "./transform.ts";

export interface QuadLayerLike {
  kind?: string;
  transform?: Mat4;
  color?: number[];
  renderState?: Record<string, unknown>;
  spreads?: Record<string, unknown[]>;
  [key: string]: unknown;
}

export const INSTANCE_STRIDE = 20; // mat4 (16) + rgba (4)

function stateProps(layer: QuadLayerLike, prefix: string): Record<string, unknown[]> | undefined {
  const rs = layer.renderState;
  if (!rs || typeof rs !== "object") return undefined;
  for (const [key, value] of Object.entries(rs)) {
    if (key.startsWith(prefix)) return value as Record<string, unknown[]>;
  }
  return undefined;
}

export function canUseWebGPU(drawList: readonly unknown[]): boolean {
  return drawList.every((item) => {
    const layer = item as QuadLayerLike;
    if (!layer || layer.kind !== "quad") return false;
    const texture = layer["Texture"] as { filename?: string; image?: unknown } | undefined;
    if (texture && (texture.filename || texture.image)) return false;
    if (layer["Clipping Layer"]) return false;
    if (stateProps(layer, "Stroke") || stateProps(layer, "Shadow") ||
        stateProps(layer, "LinearGradient")) return false;
    const blend = stateProps(layer, "Blend");
    const mode = blend?.["Mode"]?.[0];
    if (mode && !["normal", "sourceover", "source-over"].includes(String(mode).toLowerCase())) {
      return false;
    }
    return true;
  });
}

function colorOf(layer: QuadLayerLike): number[] {
  const fillColor = stateProps(layer, "Fill")?.["Color"]?.[0];
  if (Array.isArray(fillColor)) return fillColor as number[];
  const color = layer["Color"];
  if (Array.isArray(color)) return color as number[];
  return [1, 1, 1, 1];
}

/** Mỗi quad layer là một slice đã mở rộng sẵn; đóng gói thành instance buffer. */
export function buildQuadInstances(drawList: readonly unknown[]): {
  data: Float32Array;
  count: number;
} {
  const quads = drawList.filter(
    (item) => (item as QuadLayerLike)?.kind === "quad",
  ) as QuadLayerLike[];
  const data = new Float32Array(quads.length * INSTANCE_STRIDE);
  quads.forEach((layer, i) => {
    const offset = i * INSTANCE_STRIDE;
    data.set(layer.transform ?? identity(), offset);
    const color = colorOf(layer);
    data[offset + 16] = color[0] ?? 1;
    data[offset + 17] = color[1] ?? 1;
    data[offset + 18] = color[2] ?? 1;
    data[offset + 19] = color[3] ?? 1;
  });
  return { data, count: quads.length };
}

export const QUAD_WGSL = /* wgsl */ `
struct Uniforms { scale: vec2<f32>, _pad: vec2<f32> }
@group(0) @binding(0) var<uniform> uniforms: Uniforms;

struct VertexOut {
  @builtin(position) position: vec4<f32>,
  @location(0) color: vec4<f32>,
}

@vertex
fn vs(
  @location(0) corner: vec2<f32>,
  @location(1) m0: vec4<f32>,
  @location(2) m1: vec4<f32>,
  @location(3) m2: vec4<f32>,
  @location(4) m3: vec4<f32>,
  @location(5) color: vec4<f32>,
) -> VertexOut {
  let model = mat4x4<f32>(m0, m1, m2, m3);
  let world = model * vec4<f32>(corner, 0.0, 1.0);
  var out: VertexOut;
  out.position = vec4<f32>(world.xy * uniforms.scale, 0.0, 1.0);
  out.color = color;
  return out;
}

@fragment
fn fs(in: VertexOut) -> @location(0) vec4<f32> {
  return in.color;
}
`;

/** Renderer WebGPU; init trả false nếu trình duyệt không hỗ trợ. */
export class WebGPURenderer {
  private device: any = null;
  private context: any = null;
  private pipeline: any = null;
  private uniformBuffer: any = null;
  private bindGroup: any = null;
  private cornerBuffer: any = null;
  private instanceBuffer: any = null;
  private instanceCapacity = 0;
  private format = "bgra8unorm";
  readonly canvas: any;

  constructor(canvas: any) {
    this.canvas = canvas;
  }

  async init(): Promise<boolean> {
    const gpu = (globalThis as any).navigator?.gpu;
    if (!gpu) return false;
    try {
      const adapter = await gpu.requestAdapter();
      if (!adapter) return false;
      this.device = await adapter.requestDevice();
      this.context = this.canvas.getContext("webgpu");
      if (!this.context) return false;
      this.format = gpu.getPreferredCanvasFormat();
      this.context.configure({ device: this.device, format: this.format, alphaMode: "opaque" });

      const module = this.device.createShaderModule({ code: QUAD_WGSL });
      this.uniformBuffer = this.device.createBuffer({
        size: 16,
        usage: 0x40 | 0x08, // UNIFORM | COPY_DST
      });
      const bindGroupLayout = this.device.createBindGroupLayout({
        entries: [{ binding: 0, visibility: 0x1, buffer: { type: "uniform" } }],
      });
      this.bindGroup = this.device.createBindGroup({
        layout: bindGroupLayout,
        entries: [{ binding: 0, resource: { buffer: this.uniformBuffer } }],
      });
      this.pipeline = this.device.createRenderPipeline({
        layout: this.device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] }),
        vertex: {
          module,
          entryPoint: "vs",
          buffers: [
            {
              arrayStride: 8,
              attributes: [{ shaderLocation: 0, offset: 0, format: "float32x2" }],
            },
            {
              arrayStride: INSTANCE_STRIDE * 4,
              stepMode: "instance",
              attributes: [
                { shaderLocation: 1, offset: 0, format: "float32x4" },
                { shaderLocation: 2, offset: 16, format: "float32x4" },
                { shaderLocation: 3, offset: 32, format: "float32x4" },
                { shaderLocation: 4, offset: 48, format: "float32x4" },
                { shaderLocation: 5, offset: 64, format: "float32x4" },
              ],
            },
          ],
        },
        fragment: {
          module,
          entryPoint: "fs",
          targets: [{
            format: this.format,
            blend: {
              color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" },
              alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
            },
          }],
        },
        primitive: { topology: "triangle-strip" },
      });
      // Quad đơn vị -0.5..0.5, triangle-strip
      const corners = new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]);
      this.cornerBuffer = this.device.createBuffer({
        size: corners.byteLength,
        usage: 0x20 | 0x08, // VERTEX | COPY_DST
      });
      this.device.queue.writeBuffer(this.cornerBuffer, 0, corners);
      return true;
    } catch {
      return false;
    }
  }

  get ready(): boolean {
    return Boolean(this.device && this.pipeline);
  }

  render(
    drawList: readonly unknown[],
    options: { width: number; height: number; background?: number[] } = { width: 360, height: 270 },
  ): boolean {
    if (!this.ready) return false;
    const { width, height } = options;
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;

    const { data, count } = buildQuadInstances(drawList);
    if (count > this.instanceCapacity) {
      this.instanceCapacity = Math.max(count, this.instanceCapacity * 2, 1024);
      this.instanceBuffer = this.device.createBuffer({
        size: this.instanceCapacity * INSTANCE_STRIDE * 4,
        usage: 0x20 | 0x08,
      });
    }
    if (count > 0) this.device.queue.writeBuffer(this.instanceBuffer, 0, data);

    const scale = Math.min(width, height);
    const uniforms = new Float32Array([scale / width, scale / height, 0, 0]);
    this.device.queue.writeBuffer(this.uniformBuffer, 0, uniforms);

    const bg = options.background ?? [0.05, 0.05, 0.06, 1];
    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.context.getCurrentTexture().createView(),
        loadOp: "clear",
        storeOp: "store",
        clearValue: { r: bg[0] ?? 0, g: bg[1] ?? 0, b: bg[2] ?? 0, a: bg[3] ?? 1 },
      }],
    });
    if (count > 0) {
      pass.setPipeline(this.pipeline);
      pass.setBindGroup(0, this.bindGroup);
      pass.setVertexBuffer(0, this.cornerBuffer);
      pass.setVertexBuffer(1, this.instanceBuffer);
      pass.draw(4, count);
    }
    pass.end();
    this.device.queue.submit([encoder.finish()]);
    return true;
  }
}
