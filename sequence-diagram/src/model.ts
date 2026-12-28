export type ParticipantKind = 'actor' | 'boundary' | 'control' | 'entity' | 'database' | 'external';
export type MessageKind = 'sync' | 'async' | 'return' | 'create' | 'destroy';
export type FragmentKind = 'alt' | 'opt' | 'loop' | 'par' | 'break';

export interface Participant {
  id: string;
  name: string;
  kind: ParticipantKind;
  note?: string;
}

export interface Message {
  id: string;
  fromId: string;
  toId: string;
  label: string;
  kind: MessageKind;
}

export interface Fragment {
  id: string;
  kind: FragmentKind;
  condition: string;
  startMessageId: string;
  endMessageId: string;
  elseMessageId?: string;
  elseCondition?: string;
}

export interface Diagram {
  title: string;
  participants: Participant[];
  messages: Message[];
  fragments: Fragment[];
}

export const LAYOUT = {
  marginX: 118,
  participantWidth: 154,
  participantHeight: 58,
  participantGap: 78,
  headerY: 54,
  firstMessageY: 176,
  rowHeight: 62,
  bottomPadding: 84,
};

export function participantX(index: number): number {
  return LAYOUT.marginX + index * (LAYOUT.participantWidth + LAYOUT.participantGap);
}

export function messageY(index: number): number {
  return LAYOUT.firstMessageY + index * LAYOUT.rowHeight;
}

export function diagramSize(diagram: Diagram): { width: number; height: number } {
  const participantCount = Math.max(1, diagram.participants.length);
  const width =
    LAYOUT.marginX * 2 +
    Math.max(0, participantCount - 1) * (LAYOUT.participantWidth + LAYOUT.participantGap);
  const height = messageY(Math.max(0, diagram.messages.length - 1)) + LAYOUT.bottomPadding;
  return { width: Math.max(760, width), height: Math.max(560, height) };
}

export function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export const sampleDiagram: Diagram = {
  title: 'Đăng nhập hệ thống',
  participants: [
    { id: 'user', name: 'Người dùng', kind: 'actor' },
    { id: 'web', name: 'Web App', kind: 'boundary' },
    { id: 'api', name: 'API Server', kind: 'control' },
    { id: 'auth', name: 'Auth Service', kind: 'external' },
    { id: 'db', name: 'Database', kind: 'database' },
  ],
  messages: [
    { id: 'm1', fromId: 'user', toId: 'web', label: 'Nhập email và mật khẩu', kind: 'sync' },
    { id: 'm2', fromId: 'web', toId: 'api', label: 'POST /auth/login', kind: 'sync' },
    { id: 'm3', fromId: 'api', toId: 'auth', label: 'Xác thực thông tin đăng nhập', kind: 'sync' },
    { id: 'm4', fromId: 'auth', toId: 'db', label: 'Truy vấn tài khoản', kind: 'sync' },
    { id: 'm5', fromId: 'db', toId: 'auth', label: 'Hồ sơ người dùng', kind: 'return' },
    { id: 'm6', fromId: 'auth', toId: 'api', label: 'Kết quả xác thực', kind: 'return' },
    { id: 'm7', fromId: 'api', toId: 'api', label: 'Tạo access token', kind: 'sync' },
    { id: 'm8', fromId: 'api', toId: 'web', label: '200 OK + token', kind: 'return' },
    { id: 'm9', fromId: 'web', toId: 'user', label: 'Mở trang tổng quan', kind: 'return' },
    { id: 'm10', fromId: 'api', toId: 'web', label: '401 Sai thông tin đăng nhập', kind: 'return' },
    { id: 'm11', fromId: 'web', toId: 'user', label: 'Hiển thị thông báo lỗi', kind: 'return' },
  ],
  fragments: [
    {
      id: 'f1',
      kind: 'alt',
      condition: 'Thông tin hợp lệ',
      startMessageId: 'm7',
      endMessageId: 'm11',
      elseMessageId: 'm10',
      elseCondition: 'Thông tin không hợp lệ',
    },
  ],
};

export function cloneDiagram(diagram: Diagram): Diagram {
  return JSON.parse(JSON.stringify(diagram)) as Diagram;
}

export function normalizeDiagram(input: unknown): Diagram | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Partial<Diagram>;
  if (!Array.isArray(raw.participants) || !Array.isArray(raw.messages)) return null;
  const participants = raw.participants.filter(
    (p): p is Participant => Boolean(p && typeof p.id === 'string' && typeof p.name === 'string'),
  );
  const ids = new Set(participants.map((p) => p.id));
  const messages = raw.messages.filter(
    (m): m is Message =>
      Boolean(m && typeof m.id === 'string' && ids.has(m.fromId) && ids.has(m.toId) && typeof m.label === 'string'),
  );
  const messageIds = new Set(messages.map((m) => m.id));
  const fragments = Array.isArray(raw.fragments)
    ? raw.fragments.filter(
        (f): f is Fragment =>
          Boolean(
            f &&
              typeof f.id === 'string' &&
              messageIds.has(f.startMessageId) &&
              messageIds.has(f.endMessageId),
          ),
      )
    : [];
  return {
    title: typeof raw.title === 'string' ? raw.title : 'Sequence diagram',
    participants,
    messages,
    fragments,
  };
}
