/**
 * Standard IEEE 802.3 Ethernet CRC-32 implementation.
 * Polynomial (reversed): 0xEDB88320
 */

const CRC32_TABLE = new Uint32Array(256);

for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

/**
 * Computes the IEEE 802.3 CRC-32 checksum of the given byte array.
 */
export function computeCrc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Converts a 32-bit CRC into 4-byte Ethernet FCS (transmitted LSB-first on the wire).
 */
export function crc32ToBytes(crc: number): Uint8Array {
  return new Uint8Array([
    crc & 0xff,
    (crc >>> 8) & 0xff,
    (crc >>> 16) & 0xff,
    (crc >>> 24) & 0xff,
  ]);
}

/**
 * Formats a 32-bit CRC as an uppercase 0xXXXXXXXX hex string.
 */
export function formatCrc32(crc: number): string {
  return `0x${(crc >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}
