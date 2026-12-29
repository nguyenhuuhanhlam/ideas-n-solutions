// Transform 4x4, vector cột, nhân parent * child (spec §9.3).
// Lưu column-major như WebGL/WebGPU: phần tử [col*4+row].

export type Mat4 = number[];

export const identity = (): Mat4 => [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16).fill(0);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += (a[k * 4 + row] as number) * (b[col * 4 + k] as number);
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

export const translation = (x: number, y: number, z: number): Mat4 => [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  x, y, z, 1,
];

export const scaling = (x: number, y: number, z: number): Mat4 => [
  x, 0, 0, 0,
  0, y, 0, 0,
  0, 0, z, 0,
  0, 0, 0, 1,
];

/** Góc theo vòng (cycles): 1 = 360°, quy ước VVVV. */
export function rotation(xCycles: number, yCycles: number, zCycles: number): Mat4 {
  const rx = xCycles * Math.PI * 2;
  const ry = yCycles * Math.PI * 2;
  const rz = zCycles * Math.PI * 2;
  const rotX: Mat4 = [
    1, 0, 0, 0,
    0, Math.cos(rx), Math.sin(rx), 0,
    0, -Math.sin(rx), Math.cos(rx), 0,
    0, 0, 0, 1,
  ];
  const rotY: Mat4 = [
    Math.cos(ry), 0, -Math.sin(ry), 0,
    0, 1, 0, 0,
    Math.sin(ry), 0, Math.cos(ry), 0,
    0, 0, 0, 1,
  ];
  const rotZ: Mat4 = [
    Math.cos(rz), Math.sin(rz), 0, 0,
    -Math.sin(rz), Math.cos(rz), 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ];
  return multiply(rotY, multiply(rotX, rotZ));
}

export function perspective(fovCycles: number, near: number, far: number, aspect = 1): Mat4 {
  const f = 1 / Math.tan((fovCycles * Math.PI * 2) / 2);
  const rangeInv = 1 / (near - far);
  return [
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (near + far) * rangeInv, -1,
    0, 0, 2 * near * far * rangeInv, 0,
  ];
}
