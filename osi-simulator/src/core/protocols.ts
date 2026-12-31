import { computeCrc32, crc32ToBytes, formatCrc32 } from './crc32';

export type ProtocolType = 'TCP' | 'UDP' | 'TLS';

export type OsiLayerNumber = 7 | 6 | 5 | 4 | 3 | 2 | 1;

export type NodeSide = 'sender' | 'receiver';

export interface LayerTheme {
  layer: OsiLayerNumber;
  name: string;
  viName: string;
  pduName: string;
  color: string;
  bgTint: string;
  borderTint: string;
}

export const OSI_LAYER_META: Record<OsiLayerNumber, LayerTheme> = {
  7: {
    layer: 7,
    name: 'Application',
    viName: 'Ứng dụng',
    pduName: 'Data',
    color: '#a855f7',
    bgTint: 'rgba(168, 85, 247, 0.14)',
    borderTint: 'rgba(168, 85, 247, 0.45)',
  },
  6: {
    layer: 6,
    name: 'Presentation',
    viName: 'Trình diễn',
    pduName: 'Data',
    color: '#ec4899',
    bgTint: 'rgba(236, 72, 153, 0.14)',
    borderTint: 'rgba(236, 72, 153, 0.45)',
  },
  5: {
    layer: 5,
    name: 'Session',
    viName: 'Phiên',
    pduName: 'Data',
    color: '#f43f5e',
    bgTint: 'rgba(244, 63, 94, 0.14)',
    borderTint: 'rgba(244, 63, 94, 0.45)',
  },
  4: {
    layer: 4,
    name: 'Transport',
    viName: 'Giao vận',
    pduName: 'Segment',
    color: '#f97316',
    bgTint: 'rgba(249, 115, 22, 0.14)',
    borderTint: 'rgba(249, 115, 22, 0.45)',
  },
  3: {
    layer: 3,
    name: 'Network',
    viName: 'Mạng',
    pduName: 'Packet',
    color: '#eab308',
    bgTint: 'rgba(234, 179, 8, 0.14)',
    borderTint: 'rgba(234, 179, 8, 0.45)',
  },
  2: {
    layer: 2,
    name: 'Data Link',
    viName: 'Liên kết dữ liệu',
    pduName: 'Frame',
    color: '#22c55e',
    bgTint: 'rgba(34, 197, 94, 0.14)',
    borderTint: 'rgba(34, 197, 94, 0.45)',
  },
  1: {
    layer: 1,
    name: 'Physical',
    viName: 'Vật lý',
    pduName: 'Bits',
    color: '#06b6d4',
    bgTint: 'rgba(6, 182, 212, 0.14)',
    borderTint: 'rgba(6, 182, 212, 0.45)',
  },
};

export interface DissectionField {
  id: string;
  name: string;
  value: string;
  description: string;
  layer: OsiLayerNumber;
  offset: number;
  length: number;
  color: string;
  children?: DissectionField[];
}

export interface LayerSnapshot {
  layer: OsiLayerNumber;
  name: string;
  viName: string;
  pduName: string;
  protocolLabel: string;
  summary: string;
  addedHeaderBytes: number;
  addedTrailerBytes: number;
  bytes: Uint8Array;
  fields: DissectionField[];
  bitString?: string;
}

export interface SimulationStep {
  index: number;
  side: NodeSide;
  direction: 'encapsulate' | 'transmit' | 'decapsulate';
  layer: OsiLayerNumber;
  nodeId: string;
  incomingEdgeId: string | null;
  title: string;
  actionLabel: string;
  snapshot: LayerSnapshot;
}

export interface PacketBuildResult {
  protocol: ProtocolType;
  payload: string;
  crc32Hex: string;
  ipv4ChecksumHex: string;
  l4ChecksumHex: string;
  layers: Record<OsiLayerNumber, LayerSnapshot>;
  steps: SimulationStep[];
  edgeSnapshots: Record<string, {
    edgeId: string;
    label: string;
    subtitle: string;
    layer: OsiLayerNumber;
    side: NodeSide | 'wire';
    snapshot: LayerSnapshot;
  }>;
}

const textEncoder = new TextEncoder();

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

function uint16BE(val: number): Uint8Array {
  return new Uint8Array([(val >>> 8) & 0xff, val & 0xff]);
}

function uint32BE(val: number): Uint8Array {
  return new Uint8Array([
    (val >>> 24) & 0xff,
    (val >>> 16) & 0xff,
    (val >>> 8) & 0xff,
    val & 0xff,
  ]);
}

function hex16(val: number): string {
  return `0x${(val & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
}

function shiftFields(fields: DissectionField[], delta: number): DissectionField[] {
  if (delta === 0) return fields;
  return fields.map((f) => ({
    ...f,
    offset: f.offset + delta,
    children: f.children ? shiftFields(f.children, delta) : undefined,
  }));
}

/**
 * RFC 1071 16-bit one's complement Internet checksum.
 */
function internetChecksum(data: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < data.length; i += 2) {
    const hi = data[i];
    const lo = i + 1 < data.length ? data[i + 1] : 0;
    sum += (hi << 8) | lo;
    while (sum > 0xffff) {
      sum = (sum & 0xffff) + (sum >>> 16);
    }
  }
  return (~sum) & 0xffff;
}

function buildPseudoHeader(
  srcIp: Uint8Array,
  dstIp: Uint8Array,
  protoNum: number,
  l4Length: number,
): Uint8Array {
  return concatBytes(
    srcIp,
    dstIp,
    new Uint8Array([0x00, protoNum]),
    uint16BE(l4Length),
  );
}

/**
 * Deterministic XOR stream for educational TLS 1.3 ciphertext demonstration.
 */
function tlsXorCipher(plain: Uint8Array): Uint8Array {
  const key = [0x6b, 0x3a, 0x91, 0xc4, 0x2f, 0xe8, 0x57, 0x19];
  const out = new Uint8Array(plain.length);
  for (let i = 0; i < plain.length; i++) {
    out[i] = plain[i] ^ key[i % key.length] ^ ((i * 17) & 0xff);
  }
  return out;
}

function bytesToBitString(bytes: Uint8Array): string {
  const parts: string[] = new Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    parts[i] = bytes[i].toString(2).padStart(8, '0');
  }
  return parts.join(' ');
}

/**
 * Builds realistic byte-level PDUs and DissectionField trees across all 7 OSI layers.
 */
export function buildOsiSimulation(
  rawPayload: string,
  protocol: ProtocolType,
): PacketBuildResult {
  const payload = rawPayload.length > 0 ? rawPayload : 'Hello OSI!';
  const payloadBytes = textEncoder.encode(payload);

  // =========================================================================
  // LAYER 7: APPLICATION
  // =========================================================================
  let l7Bytes: Uint8Array;
  let l7Fields: DissectionField[];
  let l7ProtoLabel: string;
  let l7Summary: string;

  if (protocol === 'UDP') {
    // RFC 1035 DNS-like Query Datagram containing the payload as QNAME/TXT data
    const txId = 0x4b12;
    const flags = 0x0100; // Standard query, RD=1
    const dnsHeader = concatBytes(
      uint16BE(txId),
      uint16BE(flags),
      uint16BE(1), // QDCOUNT
      uint16BE(0), // ANCOUNT
      uint16BE(0), // NSCOUNT
      uint16BE(0), // ARCOUNT
    );
    const labelLen = Math.min(payloadBytes.length, 63);
    const qname = concatBytes(
      new Uint8Array([labelLen]),
      payloadBytes.slice(0, labelLen),
      new Uint8Array([0x00]),
    );
    const qMeta = concatBytes(uint16BE(16), uint16BE(1)); // QTYPE=TXT(16), QCLASS=IN(1)
    l7Bytes = concatBytes(dnsHeader, qname, qMeta);
    l7ProtoLabel = 'DNS (RFC 1035)';
    l7Summary = `DNS TXT Query carrying "${payload.slice(0, 24)}${payload.length > 24 ? '…' : ''}" (${l7Bytes.length}B)`;

    l7Fields = [
      {
        id: 'l7-root',
        name: 'Layer 7: DNS Application Message',
        value: `${l7Bytes.length} bytes`,
        description: 'Gói tin tầng Ứng dụng theo định dạng DNS query (RFC 1035).',
        layer: 7,
        offset: 0,
        length: l7Bytes.length,
        color: OSI_LAYER_META[7].color,
        children: [
          {
            id: 'l7-dns-txid',
            name: 'Transaction ID',
            value: hex16(txId),
            description: 'Mã định danh giao dịch để khớp yêu cầu và phản hồi DNS.',
            layer: 7,
            offset: 0,
            length: 2,
            color: OSI_LAYER_META[7].color,
          },
          {
            id: 'l7-dns-flags',
            name: 'Flags',
            value: `${hex16(flags)} (Standard Query, RD=1)`,
            description: 'Cờ điều khiển DNS: truy vấn chuẩn có đệ quy (Recursion Desired).',
            layer: 7,
            offset: 2,
            length: 2,
            color: OSI_LAYER_META[7].color,
          },
          {
            id: 'l7-dns-counts',
            name: 'Section Counts (QD/AN/NS/AR)',
            value: '1 / 0 / 0 / 0',
            description: 'Số lượng bản ghi trong các phần Question, Answer, Authority, Additional.',
            layer: 7,
            offset: 4,
            length: 8,
            color: OSI_LAYER_META[7].color,
          },
          {
            id: 'l7-dns-qname',
            name: 'Payload / QNAME Label',
            value: `"${payload.slice(0, labelLen)}"`,
            description: 'Dữ liệu người dùng được đóng gói thành nhãn độ dài + chuỗi UTF-8 kết thúc bằng 0x00.',
            layer: 7,
            offset: 12,
            length: qname.length,
            color: OSI_LAYER_META[7].color,
          },
          {
            id: 'l7-dns-qtype',
            name: 'QTYPE & QCLASS',
            value: 'TXT (16), IN (1)',
            description: 'Loại bản ghi TXT và lớp mạng Internet (IN).',
            layer: 7,
            offset: 12 + qname.length,
            length: 4,
            color: OSI_LAYER_META[7].color,
          },
        ],
      },
    ];
  } else {
    // HTTP/1.1 POST Request (used by both TCP/HTTP and TLS/HTTPS)
    const reqLine = 'POST /api/osi HTTP/1.1\r\n';
    const headers = `Host: sim.local\r\nContent-Length: ${payloadBytes.length}\r\n\r\n`;
    const reqLineBytes = textEncoder.encode(reqLine);
    const headerBytes = textEncoder.encode(headers);
    l7Bytes = concatBytes(reqLineBytes, headerBytes, payloadBytes);
    l7ProtoLabel = protocol === 'TLS' ? 'HTTP/1.1 (Plaintext)' : 'HTTP/1.1';
    l7Summary = `HTTP POST /api/osi (${payloadBytes.length}B body, ${l7Bytes.length}B total)`;

    l7Fields = [
      {
        id: 'l7-root',
        name: 'Layer 7: HTTP/1.1 Request',
        value: `${l7Bytes.length} bytes`,
        description: 'Thông điệp yêu cầu HTTP/1.1 do ứng dụng tạo ra ở tầng 7.',
        layer: 7,
        offset: 0,
        length: l7Bytes.length,
        color: OSI_LAYER_META[7].color,
        children: [
          {
            id: 'l7-http-reqline',
            name: 'Request Line',
            value: 'POST /api/osi HTTP/1.1',
            description: 'Phương thức HTTP, đường dẫn tài nguyên và phiên bản giao thức.',
            layer: 7,
            offset: 0,
            length: reqLineBytes.length,
            color: OSI_LAYER_META[7].color,
          },
          {
            id: 'l7-http-headers',
            name: 'HTTP Headers',
            value: `Host: sim.local; Content-Length: ${payloadBytes.length}`,
            description: 'Các trường tiêu đề siêu dữ liệu kết thúc bằng CRLF CRLF (0D 0A 0D 0A).',
            layer: 7,
            offset: reqLineBytes.length,
            length: headerBytes.length,
            color: OSI_LAYER_META[7].color,
          },
          {
            id: 'l7-http-body',
            name: 'Message Body (User Payload)',
            value: `"${payload}" (${payloadBytes.length}B)`,
            description: 'Nội dung dữ liệu người dùng nhập vào, mã hóa UTF-8.',
            layer: 7,
            offset: reqLineBytes.length + headerBytes.length,
            length: payloadBytes.length,
            color: OSI_LAYER_META[7].color,
          },
        ],
      },
    ];
  }

  const l7Snapshot: LayerSnapshot = {
    layer: 7,
    name: OSI_LAYER_META[7].name,
    viName: OSI_LAYER_META[7].viName,
    pduName: 'Data',
    protocolLabel: l7ProtoLabel,
    summary: l7Summary,
    addedHeaderBytes: l7Bytes.length,
    addedTrailerBytes: 0,
    bytes: l7Bytes,
    fields: l7Fields,
  };

  // =========================================================================
  // LAYER 6: PRESENTATION
  // =========================================================================
  let l6Bytes: Uint8Array;
  let l6Fields: DissectionField[];
  let l6ProtoLabel: string;
  let l6Summary: string;
  let l6HeaderLen: number;
  let l6TrailerLen = 0;

  if (protocol === 'TLS') {
    // TLS 1.3 Application Data Record: ContentType(0x17) + LegacyVer(0x0303) + Length(2B) + Ciphertext + AuthTag(4B)
    const ciphertext = tlsXorCipher(l7Bytes);
    const authTag = crc32ToBytes(computeCrc32(ciphertext)); // 4-byte simulated AEAD tag
    const recordPayloadLen = ciphertext.length + authTag.length;
    const tlsHeader = concatBytes(
      new Uint8Array([0x17, 0x03, 0x03]),
      uint16BE(recordPayloadLen),
    );
    l6HeaderLen = tlsHeader.length;
    l6TrailerLen = authTag.length;
    l6Bytes = concatBytes(tlsHeader, ciphertext, authTag);
    l6ProtoLabel = 'TLS 1.3 Record';
    l6Summary = `Mã hóa TLS 1.3 (+5B Record Header, +4B Auth Tag) → ${l6Bytes.length}B`;

    l6Fields = [
      {
        id: 'l6-tls-hdr',
        name: 'Layer 6: TLS 1.3 Record Header',
        value: `5 bytes (Application Data)`,
        description: 'Tầng Trình diễn mã hóa dữ liệu HTTP thành bản ghi TLS 1.3 trước khi truyền.',
        layer: 6,
        offset: 0,
        length: 5,
        color: OSI_LAYER_META[6].color,
        children: [
          {
            id: 'l6-tls-type',
            name: 'Content Type',
            value: '0x17 (Application Data)',
            description: 'Giá trị 23 (0x17) chỉ định bản ghi chứa dữ liệu ứng dụng đã mã hóa.',
            layer: 6,
            offset: 0,
            length: 1,
            color: OSI_LAYER_META[6].color,
          },
          {
            id: 'l6-tls-ver',
            name: 'Legacy Record Version',
            value: '0x0303 (TLS 1.2 compat)',
            description: 'TLS 1.3 giữ trường phiên bản ngoài là 0x0303 để tương thích middlebox.',
            layer: 6,
            offset: 1,
            length: 2,
            color: OSI_LAYER_META[6].color,
          },
          {
            id: 'l6-tls-len',
            name: 'Record Length',
            value: `${recordPayloadLen} bytes`,
            description: 'Độ dài phần bản mã + thẻ xác thực toàn vẹn (AEAD Tag).',
            layer: 6,
            offset: 3,
            length: 2,
            color: OSI_LAYER_META[6].color,
          },
        ],
      },
      {
        id: 'l6-tls-cipher',
        name: 'Encrypted Application Data',
        value: `${ciphertext.length} bytes (Ciphertext)`,
        description: 'Dữ liệu tầng 7 sau khi được mã hóa đối xứng ở tầng 6 (không thể đọc trực tiếp dạng ASCII).',
        layer: 7,
        offset: 5,
        length: ciphertext.length,
        color: OSI_LAYER_META[7].color,
      },
      {
        id: 'l6-tls-tag',
        name: 'Layer 6: TLS AEAD Auth Tag',
        value: formatCrc32(computeCrc32(ciphertext)),
        description: 'Thẻ xác thực toàn vẹn thông điệp (mô phỏng 4-byte MAC) đính kèm cuối bản ghi TLS.',
        layer: 6,
        offset: 5 + ciphertext.length,
        length: 4,
        color: OSI_LAYER_META[6].color,
      },
    ];
  } else {
    // 4-byte Presentation Encoding Descriptor (Charset=UTF-8, Compression=None, Length)
    const presHeader = concatBytes(
      new Uint8Array([0x01, 0x00]), // 0x01 = UTF-8, 0x00 = Uncompressed
      uint16BE(l7Bytes.length),
    );
    l6HeaderLen = presHeader.length;
    l6Bytes = concatBytes(presHeader, l7Bytes);
    l6ProtoLabel = 'UTF-8 / MIME';
    l6Summary = `Chuẩn hóa mã ký tự UTF-8, không nén (+4B descriptor) → ${l6Bytes.length}B`;

    l6Fields = [
      {
        id: 'l6-pres-hdr',
        name: 'Layer 6: Presentation Encoding Header',
        value: '4 bytes (UTF-8, Raw)',
        description: 'Tiêu đề mô phỏng tầng Trình diễn: quy định bảng mã ký tự và định dạng nén.',
        layer: 6,
        offset: 0,
        length: 4,
        color: OSI_LAYER_META[6].color,
        children: [
          {
            id: 'l6-charset',
            name: 'Character Encoding',
            value: '0x01 (UTF-8)',
            description: 'Định danh chuẩn mã hóa ký tự UTF-8.',
            layer: 6,
            offset: 0,
            length: 1,
            color: OSI_LAYER_META[6].color,
          },
          {
            id: 'l6-compress',
            name: 'Compression Mode',
            value: '0x00 (None)',
            description: 'Chế độ nén dữ liệu (0x00 = không nén).',
            layer: 6,
            offset: 1,
            length: 1,
            color: OSI_LAYER_META[6].color,
          },
          {
            id: 'l6-len',
            name: 'Encoded Length',
            value: `${l7Bytes.length} bytes`,
            description: 'Độ dài dữ liệu tầng 7 đã được chuẩn hóa.',
            layer: 6,
            offset: 2,
            length: 2,
            color: OSI_LAYER_META[6].color,
          },
        ],
      },
      ...shiftFields(l7Fields, l6HeaderLen),
    ];
  }

  const l6Snapshot: LayerSnapshot = {
    layer: 6,
    name: OSI_LAYER_META[6].name,
    viName: OSI_LAYER_META[6].viName,
    pduName: 'Data',
    protocolLabel: l6ProtoLabel,
    summary: l6Summary,
    addedHeaderBytes: l6HeaderLen,
    addedTrailerBytes: l6TrailerLen,
    bytes: l6Bytes,
    fields: l6Fields,
  };

  // =========================================================================
  // LAYER 5: SESSION
  // =========================================================================
  const sessionId = 0x53455301; // "SES\x01"
  const sessionHeader = concatBytes(
    uint32BE(sessionId),
    new Uint8Array([0x02, 0x01]), // 0x02 = Full-Duplex, 0x01 = Checkpoint #1
    uint16BE(l6Bytes.length),
  );
  const l5Bytes = concatBytes(sessionHeader, l6Bytes);
  const l5Fields: DissectionField[] = [
    {
      id: 'l5-hdr',
      name: 'Layer 5: Session Control Header',
      value: '8 bytes (ID: 0x53455301)',
      description: 'Quản lý phiên hội thoại (thiết lập, đồng bộ checkpoint và duy trì trạng thái phiên).',
      layer: 5,
      offset: 0,
      length: 8,
      color: OSI_LAYER_META[5].color,
      children: [
        {
          id: 'l5-sid',
          name: 'Session ID',
          value: '0x53455301 ("SES\\x01")',
          description: 'Mã định danh duy nhất của phiên làm việc giữa Client và Server.',
          layer: 5,
          offset: 0,
          length: 4,
          color: OSI_LAYER_META[5].color,
        },
        {
          id: 'l5-mode',
          name: 'Dialog Control',
          value: '0x02 (Full-Duplex)',
          description: 'Chế độ hội thoại song công toàn phần.',
          layer: 5,
          offset: 4,
          length: 1,
          color: OSI_LAYER_META[5].color,
        },
        {
          id: 'l5-sync',
          name: 'Sync Checkpoint',
          value: '0x01 (Checkpoint #1)',
          description: 'Điểm đánh dấu đồng bộ để khôi phục phiên khi kết nối bị gián đoạn.',
          layer: 5,
          offset: 5,
          length: 1,
          color: OSI_LAYER_META[5].color,
        },
        {
          id: 'l5-len',
          name: 'Session Payload Length',
          value: `${l6Bytes.length} bytes`,
          description: 'Kích thước phần dữ liệu từ tầng 6 được bao bọc trong phiên.',
          layer: 5,
          offset: 6,
          length: 2,
          color: OSI_LAYER_META[5].color,
        },
      ],
    },
    ...shiftFields(l6Fields, sessionHeader.length),
  ];

  const l5Snapshot: LayerSnapshot = {
    layer: 5,
    name: OSI_LAYER_META[5].name,
    viName: OSI_LAYER_META[5].viName,
    pduName: 'Data',
    protocolLabel: 'Session Ctrl',
    summary: `Gắn Session ID 0x53455301 & Sync Checkpoint (+8B) → ${l5Bytes.length}B`,
    addedHeaderBytes: 8,
    addedTrailerBytes: 0,
    bytes: l5Bytes,
    fields: l5Fields,
  };

  // =========================================================================
  // LAYER 4: TRANSPORT (TCP 20B or UDP 8B with real RFC 1071 checksum)
  // =========================================================================
  const srcIp = new Uint8Array([192, 168, 1, 10]);
  const dstIp = new Uint8Array([93, 184, 216, 34]);
  const srcPort = 54321;
  const dstPort = protocol === 'UDP' ? 53 : protocol === 'TLS' ? 443 : 80;

  let l4Bytes: Uint8Array;
  let l4Fields: DissectionField[];
  let l4ProtoNum: number;
  let l4Checksum: number;
  let l4PduName: string;
  let l4ProtoLabel: string;
  let l4HeaderLen: number;

  if (protocol === 'UDP') {
    l4ProtoNum = 17;
    l4HeaderLen = 8;
    l4PduName = 'Datagram';
    l4ProtoLabel = 'UDP';
    const udpLen = 8 + l5Bytes.length;

    const udpDraft = concatBytes(
      uint16BE(srcPort),
      uint16BE(dstPort),
      uint16BE(udpLen),
      uint16BE(0),
      l5Bytes,
    );
    const pseudo = buildPseudoHeader(srcIp, dstIp, l4ProtoNum, udpLen);
    l4Checksum = internetChecksum(concatBytes(pseudo, udpDraft));
    if (l4Checksum === 0) l4Checksum = 0xffff;

    const udpHeader = concatBytes(
      uint16BE(srcPort),
      uint16BE(dstPort),
      uint16BE(udpLen),
      uint16BE(l4Checksum),
    );
    l4Bytes = concatBytes(udpHeader, l5Bytes);

    l4Fields = [
      {
        id: 'l4-udp-hdr',
        name: 'Layer 4: UDP Header (RFC 768)',
        value: `8 bytes (${srcPort} → ${dstPort})`,
        description: 'Tiêu đề giao vận phi kết nối UDP gọn nhẹ, độ trễ thấp.',
        layer: 4,
        offset: 0,
        length: 8,
        color: OSI_LAYER_META[4].color,
        children: [
          {
            id: 'l4-src-port',
            name: 'Source Port',
            value: `${srcPort} (${hex16(srcPort)})`,
            description: 'Cổng tạm (ephemeral port) trên máy gửi.',
            layer: 4,
            offset: 0,
            length: 2,
            color: OSI_LAYER_META[4].color,
          },
          {
            id: 'l4-dst-port',
            name: 'Destination Port',
            value: `${dstPort} (DNS)`,
            description: 'Cổng dịch vụ đích (53 = DNS).',
            layer: 4,
            offset: 2,
            length: 2,
            color: OSI_LAYER_META[4].color,
          },
          {
            id: 'l4-udp-len',
            name: 'Length',
            value: `${udpLen} bytes`,
            description: 'Tổng chiều dài UDP Header (8B) + Payload.',
            layer: 4,
            offset: 4,
            length: 2,
            color: OSI_LAYER_META[4].color,
          },
          {
            id: 'l4-checksum',
            name: 'Checksum (RFC 1071)',
            value: `${hex16(l4Checksum)} [Verified]`,
            description: 'Mã kiểm tra tổng bù-1 tính trên IPv4 Pseudo-Header + UDP Datagram.',
            layer: 4,
            offset: 6,
            length: 2,
            color: OSI_LAYER_META[4].color,
          },
        ],
      },
      ...shiftFields(l5Fields, 8),
    ];
  } else {
    l4ProtoNum = 6;
    l4HeaderLen = 20;
    l4PduName = 'Segment';
    l4ProtoLabel = 'TCP';
    const seqNum = 1000;
    const ackNum = 1;
    const dataOffsetAndFlags = 0x5018; // Data Offset = 5 (20B), Flags = PSH(0x08) | ACK(0x10)
    const windowSize = 65535;
    const tcpLen = 20 + l5Bytes.length;

    const tcpDraftHeader = concatBytes(
      uint16BE(srcPort),
      uint16BE(dstPort),
      uint32BE(seqNum),
      uint32BE(ackNum),
      uint16BE(dataOffsetAndFlags),
      uint16BE(windowSize),
      uint16BE(0), // Checksum placeholder
      uint16BE(0), // Urgent pointer
    );
    const pseudo = buildPseudoHeader(srcIp, dstIp, l4ProtoNum, tcpLen);
    l4Checksum = internetChecksum(concatBytes(pseudo, tcpDraftHeader, l5Bytes));

    const tcpHeader = concatBytes(
      uint16BE(srcPort),
      uint16BE(dstPort),
      uint32BE(seqNum),
      uint32BE(ackNum),
      uint16BE(dataOffsetAndFlags),
      uint16BE(windowSize),
      uint16BE(l4Checksum),
      uint16BE(0),
    );
    l4Bytes = concatBytes(tcpHeader, l5Bytes);

    l4Fields = [
      {
        id: 'l4-tcp-hdr',
        name: 'Layer 4: TCP Header (RFC 9293)',
        value: `20 bytes (${srcPort} → ${dstPort}, [PSH, ACK])`,
        description: 'Tiêu đề giao vận hướng kết nối TCP đảm bảo truyền tin cậy và đúng thứ tự.',
        layer: 4,
        offset: 0,
        length: 20,
        color: OSI_LAYER_META[4].color,
        children: [
          {
            id: 'l4-src-port',
            name: 'Source Port',
            value: `${srcPort} (${hex16(srcPort)})`,
            description: 'Cổng nguồn trên máy khách.',
            layer: 4,
            offset: 0,
            length: 2,
            color: OSI_LAYER_META[4].color,
          },
          {
            id: 'l4-dst-port',
            name: 'Destination Port',
            value: `${dstPort} (${dstPort === 443 ? 'HTTPS' : 'HTTP'})`,
            description: `Cổng đích trên máy chủ (${dstPort}).`,
            layer: 4,
            offset: 2,
            length: 2,
            color: OSI_LAYER_META[4].color,
          },
          {
            id: 'l4-seq',
            name: 'Sequence Number',
            value: `${seqNum} (0x000003E8)`,
            description: 'Số thứ tự byte đầu tiên của phân đoạn TCP này.',
            layer: 4,
            offset: 4,
            length: 4,
            color: OSI_LAYER_META[4].color,
          },
          {
            id: 'l4-ack',
            name: 'Acknowledgment Number',
            value: `${ackNum} (0x00000001)`,
            description: 'Số thứ tự byte tiếp theo mà bên gửi kỳ vọng nhận lại.',
            layer: 4,
            offset: 8,
            length: 4,
            color: OSI_LAYER_META[4].color,
          },
          {
            id: 'l4-flags',
            name: 'Header Length & Flags',
            value: '20B (IHL=5), Flags: PSH+ACK (0x018)',
            description: '4-bit Data Offset (=5×4=20B) và các cờ điều khiển PSH, ACK.',
            layer: 4,
            offset: 12,
            length: 2,
            color: OSI_LAYER_META[4].color,
          },
          {
            id: 'l4-window',
            name: 'Window Size',
            value: `${windowSize} bytes`,
            description: 'Kích thước bộ đệm nhận còn trống để điều khiển luồng (Flow Control).',
            layer: 4,
            offset: 14,
            length: 2,
            color: OSI_LAYER_META[4].color,
          },
          {
            id: 'l4-checksum',
            name: 'Checksum (RFC 1071)',
            value: `${hex16(l4Checksum)} [Verified]`,
            description: 'Mã kiểm tra tổng tính trên IPv4 Pseudo-Header + TCP Header + Payload.',
            layer: 4,
            offset: 16,
            length: 2,
            color: OSI_LAYER_META[4].color,
          },
          {
            id: 'l4-urgent',
            name: 'Urgent Pointer',
            value: '0x0000',
            description: 'Chỉ có hiệu lực khi cờ URG được bật.',
            layer: 4,
            offset: 18,
            length: 2,
            color: OSI_LAYER_META[4].color,
          },
        ],
      },
      ...shiftFields(l5Fields, 20),
    ];
  }

  const l4Snapshot: LayerSnapshot = {
    layer: 4,
    name: OSI_LAYER_META[4].name,
    viName: OSI_LAYER_META[4].viName,
    pduName: l4PduName,
    protocolLabel: l4ProtoLabel,
    summary: `${l4ProtoLabel} ${srcPort} → ${dstPort}, Checksum ${hex16(l4Checksum)} (+${l4HeaderLen}B) → ${l4Bytes.length}B`,
    addedHeaderBytes: l4HeaderLen,
    addedTrailerBytes: 0,
    bytes: l4Bytes,
    fields: l4Fields,
  };

  // =========================================================================
  // LAYER 3: NETWORK (IPv4 20B with real RFC 791 Header Checksum)
  // =========================================================================
  const ipTotalLen = 20 + l4Bytes.length;
  const ipId = 0x1a2b;
  const ipFlagsFrag = 0x4000; // Don't Fragment (DF=1)
  const ipTtl = 64;

  const ipDraft = concatBytes(
    new Uint8Array([0x45, 0x00]), // Version=4, IHL=5, DSCP/ECN=0
    uint16BE(ipTotalLen),
    uint16BE(ipId),
    uint16BE(ipFlagsFrag),
    new Uint8Array([ipTtl, l4ProtoNum]),
    uint16BE(0), // Checksum placeholder
    srcIp,
    dstIp,
  );
  const ipv4Checksum = internetChecksum(ipDraft);

  const ipHeader = concatBytes(
    new Uint8Array([0x45, 0x00]),
    uint16BE(ipTotalLen),
    uint16BE(ipId),
    uint16BE(ipFlagsFrag),
    new Uint8Array([ipTtl, l4ProtoNum]),
    uint16BE(ipv4Checksum),
    srcIp,
    dstIp,
  );
  const l3Bytes = concatBytes(ipHeader, l4Bytes);

  const l3Fields: DissectionField[] = [
    {
      id: 'l3-ip-hdr',
      name: 'Layer 3: IPv4 Header (RFC 791)',
      value: `20 bytes (192.168.1.10 → 93.184.216.34)`,
      description: 'Tiêu đề định tuyến gói tin IPv4 giữa các mạng khác nhau.',
      layer: 3,
      offset: 0,
      length: 20,
      color: OSI_LAYER_META[3].color,
      children: [
        {
          id: 'l3-ver-ihl',
          name: 'Version & IHL',
          value: '0x45 (IPv4, Header = 20 bytes)',
          description: '4-bit phiên bản (4) và 4-bit độ dài tiêu đề (5 × 4 = 20 byte).',
          layer: 3,
          offset: 0,
          length: 1,
          color: OSI_LAYER_META[3].color,
        },
        {
          id: 'l3-dscp',
          name: 'DSCP / ECN',
          value: '0x00 (Default / Best Effort)',
          description: 'Phân loại chất lượng dịch vụ (QoS) và thông báo nghẽn mạng.',
          layer: 3,
          offset: 1,
          length: 1,
          color: OSI_LAYER_META[3].color,
        },
        {
          id: 'l3-totlen',
          name: 'Total Length',
          value: `${ipTotalLen} bytes`,
          description: 'Tổng kích thước gói tin IPv4 (Header + L4 PDU).',
          layer: 3,
          offset: 2,
          length: 2,
          color: OSI_LAYER_META[3].color,
        },
        {
          id: 'l3-id',
          name: 'Identification',
          value: hex16(ipId),
          description: 'Số định danh dùng để ghép lại các phân mảnh IP nếu có.',
          layer: 3,
          offset: 4,
          length: 2,
          color: OSI_LAYER_META[3].color,
        },
        {
          id: 'l3-flags',
          name: 'Flags & Fragment Offset',
          value: '0x4000 (DF=1, Offset=0)',
          description: 'Cờ Don\'t Fragment (DF) được bật, gói tin không phân mảnh.',
          layer: 3,
          offset: 6,
          length: 2,
          color: OSI_LAYER_META[3].color,
        },
        {
          id: 'l3-ttl',
          name: 'Time to Live (TTL)',
          value: `${ipTtl} hops`,
          description: 'Giới hạn số router tối đa gói tin được phép đi qua trước khi bị hủy.',
          layer: 3,
          offset: 8,
          length: 1,
          color: OSI_LAYER_META[3].color,
        },
        {
          id: 'l3-proto',
          name: 'Protocol',
          value: `${l4ProtoNum} (${l4ProtoNum === 6 ? 'TCP' : 'UDP'})`,
          description: 'Chỉ định giao thức tầng 4 bên trong gói IP.',
          layer: 3,
          offset: 9,
          length: 1,
          color: OSI_LAYER_META[3].color,
        },
        {
          id: 'l3-checksum',
          name: 'Header Checksum (RFC 1071)',
          value: `${hex16(ipv4Checksum)} [Verified]`,
          description: 'Mã kiểm tra tổng tính riêng cho 20 byte IPv4 Header.',
          layer: 3,
          offset: 10,
          length: 2,
          color: OSI_LAYER_META[3].color,
        },
        {
          id: 'l3-src-ip',
          name: 'Source IP Address',
          value: '192.168.1.10',
          description: 'Địa chỉ IPv4 nguồn (C0 A8 01 0A).',
          layer: 3,
          offset: 12,
          length: 4,
          color: OSI_LAYER_META[3].color,
        },
        {
          id: 'l3-dst-ip',
          name: 'Destination IP Address',
          value: '93.184.216.34',
          description: 'Địa chỉ IPv4 đích (5D B8 D8 22).',
          layer: 3,
          offset: 16,
          length: 4,
          color: OSI_LAYER_META[3].color,
        },
      ],
    },
    ...shiftFields(l4Fields, 20),
  ];

  const l3Snapshot: LayerSnapshot = {
    layer: 3,
    name: OSI_LAYER_META[3].name,
    viName: OSI_LAYER_META[3].viName,
    pduName: 'Packet',
    protocolLabel: 'IPv4',
    summary: `IPv4 192.168.1.10 → 93.184.216.34, TTL=64, HdrChk ${hex16(ipv4Checksum)} (+20B) → ${l3Bytes.length}B`,
    addedHeaderBytes: 20,
    addedTrailerBytes: 0,
    bytes: l3Bytes,
    fields: l3Fields,
  };

  // =========================================================================
  // LAYER 2: DATA LINK (Ethernet II 14B Header + Optional Padding + 4B Real CRC-32 FCS)
  // =========================================================================
  const dstMac = new Uint8Array([0x00, 0x1a, 0x2b, 0x3c, 0x4d, 0x5e]);
  const srcMac = new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff]);
  const etherType = uint16BE(0x0800); // IPv4

  const ethHeader = concatBytes(dstMac, srcMac, etherType);
  const padLen = l3Bytes.length < 46 ? 46 - l3Bytes.length : 0;
  const ethPadding = new Uint8Array(padLen);
  const frameWithoutFcs = concatBytes(ethHeader, l3Bytes, ethPadding);
  const fcsValue = computeCrc32(frameWithoutFcs);
  const fcsBytes = crc32ToBytes(fcsValue);
  const l2Bytes = concatBytes(frameWithoutFcs, fcsBytes);

  const l2Fields: DissectionField[] = [
    {
      id: 'l2-eth-hdr',
      name: 'Layer 2: Ethernet II Header (IEEE 802.3)',
      value: '14 bytes (EtherType: 0x0800 IPv4)',
      description: 'Đóng khung dữ liệu để truyền trong mạng nội bộ (LAN) bằng địa chỉ MAC.',
      layer: 2,
      offset: 0,
      length: 14,
      color: OSI_LAYER_META[2].color,
      children: [
        {
          id: 'l2-dst-mac',
          name: 'Destination MAC',
          value: '00:1A:2B:3C:4D:5E',
          description: 'Địa chỉ vật lý MAC 48-bit của thiết bị đích / gateway kế tiếp.',
          layer: 2,
          offset: 0,
          length: 6,
          color: OSI_LAYER_META[2].color,
        },
        {
          id: 'l2-src-mac',
          name: 'Source MAC',
          value: 'AA:BB:CC:DD:EE:FF',
          description: 'Địa chỉ vật lý MAC 48-bit của card mạng máy gửi.',
          layer: 2,
          offset: 6,
          length: 6,
          color: OSI_LAYER_META[2].color,
        },
        {
          id: 'l2-ethertype',
          name: 'EtherType',
          value: '0x0800 (IPv4)',
          description: 'Xác định giao thức tầng 3 đóng gói bên trong là IPv4.',
          layer: 2,
          offset: 12,
          length: 2,
          color: OSI_LAYER_META[2].color,
        },
      ],
    },
    ...shiftFields(l3Fields, 14),
    ...(padLen > 0
      ? [
          {
            id: 'l2-padding',
            name: 'Layer 2: Ethernet Padding',
            value: `${padLen} bytes (0x00)`,
            description: 'Byte đệm bổ sung để phần payload Ethernet đạt tối thiểu 46 byte (khung ≥ 64B).',
            layer: 2 as OsiLayerNumber,
            offset: 14 + l3Bytes.length,
            length: padLen,
            color: OSI_LAYER_META[2].color,
          },
        ]
      : []),
    {
      id: 'l2-fcs',
      name: 'Layer 2: Frame Check Sequence (CRC-32)',
      value: `${formatCrc32(fcsValue)} [IEEE 802.3 Valid]`,
      description: 'Mã kiểm tra dư thừa vòng CRC-32 (4 byte cuối, truyền LSB-first) phát hiện lỗi bit trên đường truyền.',
      layer: 2,
      offset: 14 + l3Bytes.length + padLen,
      length: 4,
      color: OSI_LAYER_META[2].color,
    },
  ];

  const l2Snapshot: LayerSnapshot = {
    layer: 2,
    name: OSI_LAYER_META[2].name,
    viName: OSI_LAYER_META[2].viName,
    pduName: 'Frame',
    protocolLabel: 'Ethernet II',
    summary: `MAC AA:BB..FF → 00:1A..5E, FCS CRC-32 ${formatCrc32(fcsValue)} (+14B hdr, +4B FCS) → ${l2Bytes.length}B`,
    addedHeaderBytes: 14,
    addedTrailerBytes: 4 + padLen,
    bytes: l2Bytes,
    fields: l2Fields,
  };

  // =========================================================================
  // LAYER 1: PHYSICAL (7B Preamble 0x55 + 1B SFD 0xD5 + Frame -> Binary Bits)
  // =========================================================================
  const preamble = new Uint8Array([0x55, 0x55, 0x55, 0x55, 0x55, 0x55, 0x55]);
  const sfd = new Uint8Array([0xd5]);
  const l1Bytes = concatBytes(preamble, sfd, l2Bytes);
  const bitString = bytesToBitString(l1Bytes);

  const l1Fields: DissectionField[] = [
    {
      id: 'l1-phy-hdr',
      name: 'Layer 1: Physical Synchronization Header',
      value: '8 bytes (64 bits: Preamble + SFD)',
      description: 'Chuỗi bit đồng bộ xung nhịp (clock sync) trước khi bắt đầu đọc khung Ethernet trên cáp.',
      layer: 1,
      offset: 0,
      length: 8,
      color: OSI_LAYER_META[1].color,
      children: [
        {
          id: 'l1-preamble',
          name: 'Preamble (56 bits)',
          value: '55 55 55 55 55 55 55 (10101010…)',
          description: '7 byte luân phiên 0-1 giúp bộ thu đồng bộ hóa xung nhịp bit.',
          layer: 1,
          offset: 0,
          length: 7,
          color: OSI_LAYER_META[1].color,
        },
        {
          id: 'l1-sfd',
          name: 'Start Frame Delimiter (SFD)',
          value: '0xD5 (11010101)',
          description: 'Byte đánh dấu kết thúc Preamble: byte kế tiếp là Destination MAC.',
          layer: 1,
          offset: 7,
          length: 1,
          color: OSI_LAYER_META[1].color,
        },
      ],
    },
    ...shiftFields(l2Fields, 8),
  ];

  const l1Snapshot: LayerSnapshot = {
    layer: 1,
    name: OSI_LAYER_META[1].name,
    viName: OSI_LAYER_META[1].viName,
    pduName: 'Bits',
    protocolLabel: '1000BASE-T / Wire',
    summary: `Chuyển đổi thành ${l1Bytes.length * 8} bit nhị phân (+7B Preamble, +1B SFD) truyền lên môi trường vật lý`,
    addedHeaderBytes: 8,
    addedTrailerBytes: 0,
    bytes: l1Bytes,
    fields: l1Fields,
    bitString,
  };

  const layers: Record<OsiLayerNumber, LayerSnapshot> = {
    7: l7Snapshot,
    6: l6Snapshot,
    5: l5Snapshot,
    4: l4Snapshot,
    3: l3Snapshot,
    2: l2Snapshot,
    1: l1Snapshot,
  };

  // =========================================================================
  // 14-STEP SIMULATION TIMELINE (Encapsulation -> Wire -> Decapsulation)
  // =========================================================================
  const steps: SimulationStep[] = [
    {
      index: 0,
      side: 'sender',
      direction: 'encapsulate',
      layer: 7,
      nodeId: 'sender-7',
      incomingEdgeId: null,
      title: 'Sender L7 — Application',
      actionLabel: `Khởi tạo dữ liệu ${l7ProtoLabel} (${l7Bytes.length}B)`,
      snapshot: l7Snapshot,
    },
    {
      index: 1,
      side: 'sender',
      direction: 'encapsulate',
      layer: 6,
      nodeId: 'sender-6',
      incomingEdgeId: 'e-s7-s6',
      title: 'Sender L6 — Presentation',
      actionLabel: protocol === 'TLS' ? 'Mã hóa bản ghi TLS 1.3 (+9B)' : 'Đóng gói chuẩn mã hóa UTF-8 (+4B)',
      snapshot: l6Snapshot,
    },
    {
      index: 2,
      side: 'sender',
      direction: 'encapsulate',
      layer: 5,
      nodeId: 'sender-5',
      incomingEdgeId: 'e-s6-s5',
      title: 'Sender L5 — Session',
      actionLabel: 'Gắn Session Control Header (+8B)',
      snapshot: l5Snapshot,
    },
    {
      index: 3,
      side: 'sender',
      direction: 'encapsulate',
      layer: 4,
      nodeId: 'sender-4',
      incomingEdgeId: 'e-s5-s4',
      title: 'Sender L4 — Transport',
      actionLabel: `Đóng gói ${l4ProtoLabel} Header & tính Checksum ${hex16(l4Checksum)}`,
      snapshot: l4Snapshot,
    },
    {
      index: 4,
      side: 'sender',
      direction: 'encapsulate',
      layer: 3,
      nodeId: 'sender-3',
      incomingEdgeId: 'e-s4-s3',
      title: 'Sender L3 — Network',
      actionLabel: `Đóng gói IPv4 Header & tính Checksum ${hex16(ipv4Checksum)}`,
      snapshot: l3Snapshot,
    },
    {
      index: 5,
      side: 'sender',
      direction: 'encapsulate',
      layer: 2,
      nodeId: 'sender-2',
      incomingEdgeId: 'e-s3-s2',
      title: 'Sender L2 — Data Link',
      actionLabel: `Đóng khung Ethernet II & tính CRC-32 FCS ${formatCrc32(fcsValue)}`,
      snapshot: l2Snapshot,
    },
    {
      index: 6,
      side: 'sender',
      direction: 'encapsulate',
      layer: 1,
      nodeId: 'sender-1',
      incomingEdgeId: 'e-s2-s1',
      title: 'Sender L1 — Physical',
      actionLabel: `Thêm Preamble/SFD → phát ${l1Bytes.length * 8} bit lên cáp`,
      snapshot: l1Snapshot,
    },
    {
      index: 7,
      side: 'receiver',
      direction: 'transmit',
      layer: 1,
      nodeId: 'receiver-1',
      incomingEdgeId: 'e-wire',
      title: 'Receiver L1 — Physical',
      actionLabel: `Nhận ${l1Bytes.length * 8} bit, đồng bộ xung nhịp qua Preamble + SFD`,
      snapshot: l1Snapshot,
    },
    {
      index: 8,
      side: 'receiver',
      direction: 'decapsulate',
      layer: 2,
      nodeId: 'receiver-2',
      incomingEdgeId: 'e-r1-r2',
      title: 'Receiver L2 — Data Link',
      actionLabel: `Kiểm tra CRC-32 FCS (${formatCrc32(fcsValue)} ✓), tách Ethernet II`,
      snapshot: l2Snapshot,
    },
    {
      index: 9,
      side: 'receiver',
      direction: 'decapsulate',
      layer: 3,
      nodeId: 'receiver-3',
      incomingEdgeId: 'e-r2-r3',
      title: 'Receiver L3 — Network',
      actionLabel: `Kiểm tra IPv4 Checksum (${hex16(ipv4Checksum)} ✓), tách IPv4`,
      snapshot: l3Snapshot,
    },
    {
      index: 10,
      side: 'receiver',
      direction: 'decapsulate',
      layer: 4,
      nodeId: 'receiver-4',
      incomingEdgeId: 'e-r3-r4',
      title: 'Receiver L4 — Transport',
      actionLabel: `Kiểm tra ${l4ProtoLabel} Checksum (${hex16(l4Checksum)} ✓), tách L4`,
      snapshot: l4Snapshot,
    },
    {
      index: 11,
      side: 'receiver',
      direction: 'decapsulate',
      layer: 5,
      nodeId: 'receiver-5',
      incomingEdgeId: 'e-r4-r5',
      title: 'Receiver L5 — Session',
      actionLabel: 'Xác thực Session ID 0x53455301, tách Session Header',
      snapshot: l5Snapshot,
    },
    {
      index: 12,
      side: 'receiver',
      direction: 'decapsulate',
      layer: 6,
      nodeId: 'receiver-6',
      incomingEdgeId: 'e-r5-r6',
      title: 'Receiver L6 — Presentation',
      actionLabel: protocol === 'TLS' ? 'Giải mã TLS 1.3 & xác thực Auth Tag ✓' : 'Giải mã định dạng UTF-8',
      snapshot: l6Snapshot,
    },
    {
      index: 13,
      side: 'receiver',
      direction: 'decapsulate',
      layer: 7,
      nodeId: 'receiver-7',
      incomingEdgeId: 'e-r6-r7',
      title: 'Receiver L7 — Application',
      actionLabel: `Bàn giao thành công dữ liệu "${payload.slice(0, 20)}${payload.length > 20 ? '…' : ''}" cho ứng dụng`,
      snapshot: l7Snapshot,
    },
  ];

  // Edge inspection map (so clicking any edge inspects the exact PDU crossing that link)
  const edgeSnapshots: PacketBuildResult['edgeSnapshots'] = {
    'e-s7-s6': {
      edgeId: 'e-s7-s6',
      label: `L7 → L6 (${l7Bytes.length}B)`,
      subtitle: 'Encapsulation: Application Data chuyển xuống Presentation',
      layer: 7,
      side: 'sender',
      snapshot: l7Snapshot,
    },
    'e-s6-s5': {
      edgeId: 'e-s6-s5',
      label: `L6 → L5 (${l6Bytes.length}B)`,
      subtitle: 'Encapsulation: Presentation PDU chuyển xuống Session',
      layer: 6,
      side: 'sender',
      snapshot: l6Snapshot,
    },
    'e-s5-s4': {
      edgeId: 'e-s5-s4',
      label: `L5 → L4 (${l5Bytes.length}B)`,
      subtitle: 'Encapsulation: Session PDU chuyển xuống Transport',
      layer: 5,
      side: 'sender',
      snapshot: l5Snapshot,
    },
    'e-s4-s3': {
      edgeId: 'e-s4-s3',
      label: `${l4PduName} (${l4Bytes.length}B)`,
      subtitle: `Encapsulation: ${l4ProtoLabel} ${l4PduName} chuyển xuống Network`,
      layer: 4,
      side: 'sender',
      snapshot: l4Snapshot,
    },
    'e-s3-s2': {
      edgeId: 'e-s3-s2',
      label: `IPv4 Packet (${l3Bytes.length}B)`,
      subtitle: 'Encapsulation: IPv4 Packet chuyển xuống Data Link',
      layer: 3,
      side: 'sender',
      snapshot: l3Snapshot,
    },
    'e-s2-s1': {
      edgeId: 'e-s2-s1',
      label: `Eth Frame (${l2Bytes.length}B)`,
      subtitle: 'Encapsulation: Ethernet II Frame (+CRC-32) chuyển xuống Physical',
      layer: 2,
      side: 'sender',
      snapshot: l2Snapshot,
    },
    'e-wire': {
      edgeId: 'e-wire',
      label: `Physical Wire • ${l1Bytes.length * 8} bits`,
      subtitle: 'Môi trường vật lý: Chuỗi bit 0/1 (Preamble + SFD + Ethernet II Frame)',
      layer: 1,
      side: 'wire',
      snapshot: l1Snapshot,
    },
    'e-r1-r2': {
      edgeId: 'e-r1-r2',
      label: `Eth Frame (${l2Bytes.length}B)`,
      subtitle: 'Decapsulation: Tách Preamble/SFD, chuyển Ethernet Frame lên L2',
      layer: 2,
      side: 'receiver',
      snapshot: l2Snapshot,
    },
    'e-r2-r3': {
      edgeId: 'e-r2-r3',
      label: `IPv4 Packet (${l3Bytes.length}B)`,
      subtitle: 'Decapsulation: CRC-32 hợp lệ, tách Ethernet II, chuyển IPv4 Packet lên L3',
      layer: 3,
      side: 'receiver',
      snapshot: l3Snapshot,
    },
    'e-r3-r4': {
      edgeId: 'e-r3-r4',
      label: `${l4PduName} (${l4Bytes.length}B)`,
      subtitle: 'Decapsulation: IPv4 Checksum hợp lệ, tách IPv4, chuyển lên L4',
      layer: 4,
      side: 'receiver',
      snapshot: l4Snapshot,
    },
    'e-r4-r5': {
      edgeId: 'e-r4-r5',
      label: `L5 PDU (${l5Bytes.length}B)`,
      subtitle: `Decapsulation: ${l4ProtoLabel} Checksum hợp lệ, tách L4, chuyển lên L5`,
      layer: 5,
      side: 'receiver',
      snapshot: l5Snapshot,
    },
    'e-r5-r6': {
      edgeId: 'e-r5-r6',
      label: `L6 PDU (${l6Bytes.length}B)`,
      subtitle: 'Decapsulation: Xác thực Session ID, tách L5, chuyển lên L6',
      layer: 6,
      side: 'receiver',
      snapshot: l6Snapshot,
    },
    'e-r6-r7': {
      edgeId: 'e-r6-r7',
      label: `App Data (${l7Bytes.length}B)`,
      subtitle: 'Decapsulation: Giải mã tầng Presentation, chuyển Data gốc lên L7',
      layer: 7,
      side: 'receiver',
      snapshot: l7Snapshot,
    },
  };

  return {
    protocol,
    payload,
    crc32Hex: formatCrc32(fcsValue),
    ipv4ChecksumHex: hex16(ipv4Checksum),
    l4ChecksumHex: hex16(l4Checksum),
    layers,
    steps,
    edgeSnapshots,
  };
}

/**
 * Helper to find the deepest DissectionField covering a given byte offset.
 */
export function findDeepestFieldAtOffset(
  fields: DissectionField[],
  byteIndex: number,
): DissectionField | null {
  for (const field of fields) {
    if (byteIndex >= field.offset && byteIndex < field.offset + field.length) {
      if (field.children && field.children.length > 0) {
        const childMatch = findDeepestFieldAtOffset(field.children, byteIndex);
        if (childMatch) return childMatch;
      }
      return field;
    }
  }
  return null;
}

/**
 * Helper to find the top-level layer color for each byte in a snapshot.
 */
export function buildByteLayerMap(
  length: number,
  fields: DissectionField[],
): OsiLayerNumber[] {
  const map: OsiLayerNumber[] = new Array(length).fill(7);
  const paint = (list: DissectionField[]) => {
    for (const f of list) {
      for (let i = f.offset; i < f.offset + f.length && i < length; i++) {
        map[i] = f.layer;
      }
      if (f.children) {
        paint(f.children);
      }
    }
  };
  paint(fields);
  return map;
}
