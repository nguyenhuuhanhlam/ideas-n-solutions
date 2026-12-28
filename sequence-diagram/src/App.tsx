import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  cloneDiagram,
  diagramSize,
  LAYOUT,
  messageY,
  normalizeDiagram,
  participantX,
  sampleDiagram,
  uid,
  type Diagram,
  type Fragment,
  type FragmentKind,
  type Message,
  type MessageKind,
  type Participant,
  type ParticipantKind,
} from './model';

type Selection =
  | { type: 'participant'; id: string }
  | { type: 'message'; id: string }
  | { type: 'fragment'; id: string }
  | null;

interface View {
  x: number;
  y: number;
  k: number;
}

type Drag =
  | { mode: 'pan'; startClientX: number; startClientY: number; startView: View }
  | { mode: 'participant'; id: string; startX: number; currentX: number }
  | { mode: 'message'; id: string; startY: number; currentY: number };

const STORAGE_KEY = 'sequence-diagram-prototype:v1';

const participantKindLabels: Record<ParticipantKind, string> = {
  actor: 'Actor',
  boundary: 'Boundary',
  control: 'Control',
  entity: 'Entity',
  database: 'Database',
  external: 'External',
};

const participantColors: Record<ParticipantKind, string> = {
  actor: '#b45309',
  boundary: '#2563eb',
  control: '#7c3aed',
  entity: '#047857',
  database: '#be123c',
  external: '#475569',
};

const messageKindLabels: Record<MessageKind, string> = {
  sync: 'Đồng bộ',
  async: 'Bất đồng bộ',
  return: 'Trả về',
  create: 'Tạo đối tượng',
  destroy: 'Hủy đối tượng',
};

const fragmentKindLabels: Record<FragmentKind, string> = {
  alt: 'alt — lựa chọn',
  opt: 'opt — tùy chọn',
  loop: 'loop — lặp',
  par: 'par — song song',
  break: 'break — ngắt',
};

function loadInitialDiagram(): Diagram {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = normalizeDiagram(JSON.parse(saved));
      if (parsed && parsed.participants.length > 0) return parsed;
    }
  } catch {
    // Dữ liệu local hỏng thì quay về mẫu.
  }
  return cloneDiagram(sampleDiagram);
}

function moveItem<T>(items: T[], from: number, to: number): T[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeFilename(title: string): string {
  return (
    title
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase() || 'sequence-diagram'
  );
}

export default function App() {
  const [diagram, setDiagram] = useState<Diagram>(loadInitialDiagram);
  const [selection, setSelection] = useState<Selection>({ type: 'message', id: 'm2' });
  const [view, setView] = useState<View>({ x: 24, y: 18, k: 0.82 });
  const [drag, setDrag] = useState<Drag | null>(null);
  const [past, setPast] = useState<Diagram[]>([]);
  const [future, setFuture] = useState<Diagram[]>([]);
  const [showNumbers, setShowNumbers] = useState(true);
  const [containerSize, setContainerSize] = useState({ width: 900, height: 640 });
  const [containerMeasured, setContainerMeasured] = useState(false);

  const canvasRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const editSnapshotRef = useRef<Diagram | null>(null);
  const fittedRef = useRef(false);

  const size = useMemo(() => diagramSize(diagram), [diagram]);
  const participantById = useMemo(
    () => new Map(diagram.participants.map((participant) => [participant.id, participant])),
    [diagram.participants],
  );

  const previewParticipants = useMemo(() => {
    if (!drag || drag.mode !== 'participant') return diagram.participants;
    const from = diagram.participants.findIndex((p) => p.id === drag.id);
    if (from < 0) return diagram.participants;
    const spacing = LAYOUT.participantWidth + LAYOUT.participantGap;
    const to = Math.max(
      0,
      Math.min(diagram.participants.length - 1, from + Math.round((drag.currentX - drag.startX) / spacing)),
    );
    return moveItem(diagram.participants, from, to);
  }, [diagram.participants, drag]);

  const previewMessages = useMemo(() => {
    if (!drag || drag.mode !== 'message') return diagram.messages;
    const from = diagram.messages.findIndex((m) => m.id === drag.id);
    if (from < 0) return diagram.messages;
    const to = Math.max(
      0,
      Math.min(diagram.messages.length - 1, from + Math.round((drag.currentY - drag.startY) / LAYOUT.rowHeight)),
    );
    return moveItem(diagram.messages, from, to);
  }, [diagram.messages, drag]);

  const participantCenters = useMemo(() => {
    const centers = new Map<string, number>();
    previewParticipants.forEach((participant, index) => {
      let x = participantX(index);
      if (drag?.mode === 'participant' && drag.id === participant.id) {
        const originalIndex = diagram.participants.findIndex((p) => p.id === participant.id);
        x = participantX(originalIndex) + (drag.currentX - drag.startX);
      }
      centers.set(participant.id, x);
    });
    return centers;
  }, [diagram.participants, drag, previewParticipants]);

  const messagePositions = useMemo(() => {
    const positions = new Map<string, number>();
    previewMessages.forEach((message, index) => {
      let y = messageY(index);
      if (drag?.mode === 'message' && drag.id === message.id) {
        const originalIndex = diagram.messages.findIndex((m) => m.id === message.id);
        y = messageY(originalIndex) + (drag.currentY - drag.startY);
      }
      positions.set(message.id, y);
    });
    return positions;
  }, [diagram.messages, drag, previewMessages]);

  const activations = useMemo(() => {
    const result: Array<{ id: string; participantId: string; start: number; end: number; depth: number }> = [];
    previewMessages.forEach((message, index) => {
      if (message.kind === 'return' || message.kind === 'destroy') return;
      let end = Math.min(index + 1, previewMessages.length - 1);
      for (let i = index + 1; i < previewMessages.length; i += 1) {
        if (previewMessages[i].kind === 'return' && previewMessages[i].fromId === message.toId) {
          end = i;
          break;
        }
      }
      const depth = result.filter(
        (item) => item.participantId === message.toId && item.start <= index && item.end >= index,
      ).length;
      result.push({ id: `activation-${message.id}`, participantId: message.toId, start: index, end, depth });
    });
    return result;
  }, [previewMessages]);

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(diagram));
  }, [diagram]);

  useEffect(() => {
    const element = canvasRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setContainerSize({ width: entry.contentRect.width, height: entry.contentRect.height });
      setContainerMeasured(true);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const fitView = useCallback(() => {
    const horizontalPadding = 48;
    const topReserve = 68;
    const bottomReserve = 58;
    const availableHeight = Math.max(240, containerSize.height - topReserve - bottomReserve);
    const k = Math.min(
      1.15,
      Math.max(
        0.22,
        Math.min((containerSize.width - horizontalPadding) / size.width, availableHeight / size.height),
      ),
    );
    setView({
      k,
      x: (containerSize.width - size.width * k) / 2,
      y: topReserve + Math.max(0, (availableHeight - size.height * k) / 2),
    });
  }, [containerSize.height, containerSize.width, size.height, size.width]);

  useEffect(() => {
    if (!fittedRef.current && containerMeasured && containerSize.width > 100) {
      fittedRef.current = true;
      fitView();
    }
  }, [containerMeasured, containerSize.width, fitView]);

  const commit = useCallback(
    (next: Diagram) => {
      setPast((items) => [...items.slice(-79), cloneDiagram(diagram)]);
      setFuture([]);
      setDiagram(next);
    },
    [diagram],
  );

  const undo = useCallback(() => {
    setPast((items) => {
      const previous = items[items.length - 1];
      if (!previous) return items;
      setFuture((futureItems) => [cloneDiagram(diagram), ...futureItems]);
      setDiagram(previous);
      return items.slice(0, -1);
    });
  }, [diagram]);

  const redo = useCallback(() => {
    setFuture((items) => {
      const next = items[0];
      if (!next) return items;
      setPast((pastItems) => [...pastItems, cloneDiagram(diagram)]);
      setDiagram(next);
      return items.slice(1);
    });
  }, [diagram]);

  const toDiagramPoint = useCallback(
    (clientX: number, clientY: number) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - view.x) / view.k,
        y: (clientY - rect.top - view.y) / view.k,
      };
    },
    [view],
  );

  useEffect(() => {
    if (!drag) return;

    const onMove = (event: PointerEvent) => {
      if (drag.mode === 'pan') {
        setView({
          ...drag.startView,
          x: drag.startView.x + event.clientX - drag.startClientX,
          y: drag.startView.y + event.clientY - drag.startClientY,
        });
        return;
      }
      const point = toDiagramPoint(event.clientX, event.clientY);
      if (drag.mode === 'participant') {
        setDrag({ ...drag, currentX: point.x });
      } else {
        setDrag({ ...drag, currentY: point.y });
      }
    };

    const onUp = () => {
      if (drag.mode === 'participant') {
        const changed = previewParticipants.some((p, index) => p.id !== diagram.participants[index]?.id);
        if (changed) commit({ ...diagram, participants: previewParticipants });
      }
      if (drag.mode === 'message') {
        const changed = previewMessages.some((m, index) => m.id !== diagram.messages[index]?.id);
        if (changed) commit({ ...diagram, messages: previewMessages });
      }
      setDrag(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [commit, diagram, drag, previewMessages, previewParticipants, toDiagramPoint]);

  useEffect(() => {
    const element = canvasRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const mouseX = event.clientX - rect.left;
      const mouseY = event.clientY - rect.top;
      setView((current) => {
        const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
        const k = Math.max(0.18, Math.min(2.4, current.k * factor));
        const diagramX = (mouseX - current.x) / current.k;
        const diagramY = (mouseY - current.y) / current.k;
        return { k, x: mouseX - diagramX * k, y: mouseY - diagramY * k };
      });
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  const selectedParticipant =
    selection?.type === 'participant' ? participantById.get(selection.id) : undefined;
  const selectedMessage =
    selection?.type === 'message' ? diagram.messages.find((m) => m.id === selection.id) : undefined;
  const selectedFragment =
    selection?.type === 'fragment' ? diagram.fragments.find((f) => f.id === selection.id) : undefined;

  const addParticipant = () => {
    const participant: Participant = {
      id: uid('participant'),
      name: `Đối tượng ${diagram.participants.length + 1}`,
      kind: 'entity',
    };
    commit({ ...diagram, participants: [...diagram.participants, participant] });
    setSelection({ type: 'participant', id: participant.id });
  };

  const addMessage = () => {
    if (diagram.participants.length === 0) return;
    const from = diagram.participants[0];
    const to = diagram.participants[1] ?? diagram.participants[0];
    const message: Message = {
      id: uid('message'),
      fromId: from.id,
      toId: to.id,
      label: 'Message mới',
      kind: 'sync',
    };
    const selectedIndex =
      selection?.type === 'message' ? diagram.messages.findIndex((m) => m.id === selection.id) : -1;
    const insertAt = selectedIndex >= 0 ? selectedIndex + 1 : diagram.messages.length;
    const messages = [...diagram.messages];
    messages.splice(insertAt, 0, message);
    commit({ ...diagram, messages });
    setSelection({ type: 'message', id: message.id });
  };

  const addFragment = () => {
    if (diagram.messages.length === 0) return;
    const selectedIndex =
      selection?.type === 'message' ? diagram.messages.findIndex((m) => m.id === selection.id) : diagram.messages.length - 1;
    const start = Math.max(0, selectedIndex);
    const end = Math.min(diagram.messages.length - 1, start + 2);
    const fragment: Fragment = {
      id: uid('fragment'),
      kind: 'alt',
      condition: 'Điều kiện',
      startMessageId: diagram.messages[start].id,
      endMessageId: diagram.messages[end].id,
    };
    commit({ ...diagram, fragments: [...diagram.fragments, fragment] });
    setSelection({ type: 'fragment', id: fragment.id });
  };

  const deleteSelection = useCallback(() => {
    if (!selection) return;
    if (selection.type === 'participant') {
      const participants = diagram.participants.filter((p) => p.id !== selection.id);
      const messages = diagram.messages.filter((m) => m.fromId !== selection.id && m.toId !== selection.id);
      const messageIds = new Set(messages.map((m) => m.id));
      const fragments = diagram.fragments.filter(
        (f) => messageIds.has(f.startMessageId) && messageIds.has(f.endMessageId),
      );
      commit({ ...diagram, participants, messages, fragments });
    } else if (selection.type === 'message') {
      const messages = diagram.messages.filter((m) => m.id !== selection.id);
      const messageIds = new Set(messages.map((m) => m.id));
      const fragments = diagram.fragments
        .filter((f) => messageIds.has(f.startMessageId) && messageIds.has(f.endMessageId))
        .map((f) => (f.elseMessageId === selection.id ? { ...f, elseMessageId: undefined } : f));
      commit({ ...diagram, messages, fragments });
    } else {
      commit({ ...diagram, fragments: diagram.fragments.filter((f) => f.id !== selection.id) });
    }
    setSelection(null);
  }, [commit, diagram, selection]);

  const duplicateMessage = useCallback(() => {
    if (!selectedMessage) return;
    const index = diagram.messages.findIndex((m) => m.id === selectedMessage.id);
    const copy = { ...selectedMessage, id: uid('message') };
    const messages = [...diagram.messages];
    messages.splice(index + 1, 0, copy);
    commit({ ...diagram, messages });
    setSelection({ type: 'message', id: copy.id });
  }, [commit, diagram, selectedMessage]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const editing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        redo();
        return;
      }
      if (editing) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        duplicateMessage();
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        deleteSelection();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteSelection, duplicateMessage, redo, undo]);

  const beginFieldEdit = () => {
    if (!editSnapshotRef.current) editSnapshotRef.current = cloneDiagram(diagram);
  };

  const endFieldEdit = () => {
    const snapshot = editSnapshotRef.current;
    editSnapshotRef.current = null;
    if (snapshot && JSON.stringify(snapshot) !== JSON.stringify(diagram)) {
      setPast((items) => [...items.slice(-79), snapshot]);
      setFuture([]);
    }
  };

  const updateParticipant = (patch: Partial<Participant>) => {
    if (!selectedParticipant) return;
    setDiagram({
      ...diagram,
      participants: diagram.participants.map((p) => (p.id === selectedParticipant.id ? { ...p, ...patch } : p)),
    });
  };

  const updateMessage = (patch: Partial<Message>) => {
    if (!selectedMessage) return;
    setDiagram({
      ...diagram,
      messages: diagram.messages.map((m) => (m.id === selectedMessage.id ? { ...m, ...patch } : m)),
    });
  };

  const updateFragment = (patch: Partial<Fragment>) => {
    if (!selectedFragment) return;
    setDiagram({
      ...diagram,
      fragments: diagram.fragments.map((f) => (f.id === selectedFragment.id ? { ...f, ...patch } : f)),
    });
  };

  const moveSelected = (direction: -1 | 1) => {
    if (selection?.type === 'participant') {
      const index = diagram.participants.findIndex((p) => p.id === selection.id);
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= diagram.participants.length) return;
      commit({ ...diagram, participants: moveItem(diagram.participants, index, nextIndex) });
    }
    if (selection?.type === 'message') {
      const index = diagram.messages.findIndex((m) => m.id === selection.id);
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= diagram.messages.length) return;
      commit({ ...diagram, messages: moveItem(diagram.messages, index, nextIndex) });
    }
  };

  const serializeSvg = (): string | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(size.width));
    clone.setAttribute('height', String(size.height));
    clone.setAttribute('viewBox', `0 0 ${size.width} ${size.height}`);
    clone.removeAttribute('class');
    clone.querySelectorAll('[data-export-hide="true"]').forEach((node) => node.remove());
    const viewport = clone.querySelector('[data-viewport="true"]');
    viewport?.removeAttribute('transform');
    return new XMLSerializer().serializeToString(clone);
  };

  const exportSvg = () => {
    const svg = serializeSvg();
    if (svg) downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `${safeFilename(diagram.title)}.svg`);
  };

  const exportPng = () => {
    const svg = serializeSvg();
    if (!svg) return;
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    const image = new Image();
    image.onload = () => {
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = size.width * scale;
      canvas.height = size.height * scale;
      const context = canvas.getContext('2d');
      if (!context) return;
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => {
        if (blob) downloadBlob(blob, `${safeFilename(diagram.title)}.png`);
      }, 'image/png');
    };
    image.src = url;
  };

  const exportJson = () => {
    downloadBlob(
      new Blob([JSON.stringify(diagram, null, 2)], { type: 'application/json;charset=utf-8' }),
      `${safeFilename(diagram.title)}.json`,
    );
  };

  const importJson = async (file: File) => {
    try {
      const parsed = normalizeDiagram(JSON.parse(await file.text()));
      if (!parsed) throw new Error('invalid');
      commit(parsed);
      setSelection(null);
      fittedRef.current = false;
    } catch {
      window.alert('File JSON không đúng định dạng sequence diagram.');
    }
  };

  const resetSample = () => {
    commit(cloneDiagram(sampleDiagram));
    setSelection({ type: 'message', id: 'm2' });
    fittedRef.current = false;
  };

  const zoomBy = (factor: number) => {
    setView((current) => {
      const k = Math.max(0.18, Math.min(2.4, current.k * factor));
      const centerX = containerSize.width / 2;
      const centerY = containerSize.height / 2;
      const diagramX = (centerX - current.x) / current.k;
      const diagramY = (centerY - current.y) / current.k;
      return { k, x: centerX - diagramX * k, y: centerY - diagramY * k };
    });
  };

  const focusInspector = () => {
    window.setTimeout(() => document.getElementById('inspector-primary')?.focus(), 0);
  };

  const fragmentGeometry = (fragment: Fragment) => {
    const startIndex = previewMessages.findIndex((m) => m.id === fragment.startMessageId);
    const endIndex = previewMessages.findIndex((m) => m.id === fragment.endMessageId);
    const start = Math.min(startIndex, endIndex);
    const end = Math.max(startIndex, endIndex);
    const span = end - start;
    const depth = diagram.fragments.filter((other) => {
      if (other.id === fragment.id) return false;
      const otherStart = previewMessages.findIndex((m) => m.id === other.startMessageId);
      const otherEnd = previewMessages.findIndex((m) => m.id === other.endMessageId);
      return Math.min(otherStart, otherEnd) <= start && Math.max(otherStart, otherEnd) >= end && Math.abs(otherEnd - otherStart) > span;
    }).length;
    return {
      start,
      end,
      x: 36 + depth * 16,
      y: messageY(start) - 38,
      width: size.width - 72 - depth * 32,
      height: (end - start) * LAYOUT.rowHeight + 76,
    };
  };

  return (
    <div className="app">
      <header className="toolbar">
        <div className="brand">
          <span className="brand-mark">SD</span>
          <div>
            <strong>Sequence Diagram</strong>
            <span>React + SVG prototype</span>
          </div>
        </div>

        <input
          className="title-input"
          value={diagram.title}
          onFocus={beginFieldEdit}
          onBlur={endFieldEdit}
          onChange={(event) => setDiagram({ ...diagram, title: event.target.value })}
          aria-label="Tên biểu đồ"
        />

        <div className="toolbar-group">
          <button type="button" onClick={addParticipant}>+ Đối tượng</button>
          <button type="button" onClick={addMessage}>+ Message</button>
          <button type="button" onClick={addFragment}>+ Fragment</button>
        </div>

        <div className="toolbar-group">
          <button type="button" onClick={undo} disabled={past.length === 0} title="Ctrl+Z">Hoàn tác</button>
          <button type="button" onClick={redo} disabled={future.length === 0} title="Ctrl+Y">Làm lại</button>
          <button type="button" onClick={deleteSelection} disabled={!selection}>Xóa</button>
        </div>

        <div className="toolbar-group export-group">
          <button type="button" onClick={exportSvg}>SVG</button>
          <button type="button" onClick={exportPng}>PNG</button>
          <button type="button" onClick={exportJson}>JSON</button>
          <button type="button" onClick={() => fileInputRef.current?.click()}>Mở JSON</button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void importJson(file);
              event.target.value = '';
            }}
          />
        </div>
      </header>

      <main className="main">
        <section
          ref={canvasRef}
          className={`canvas ${drag?.mode === 'pan' ? 'panning' : ''}`}
          aria-label="Canvas sequence diagram"
        >
          <svg
            ref={svgRef}
            className="diagram-svg"
            role="img"
            aria-label={diagram.title}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              setSelection(null);
              setDrag({ mode: 'pan', startClientX: event.clientX, startClientY: event.clientY, startView: view });
            }}
          >
            <defs>
              <pattern id="grid-dots" width="24" height="24" patternUnits="userSpaceOnUse">
                <circle cx="1.2" cy="1.2" r="1.2" fill="#d8dcd2" />
              </pattern>
              <marker id="arrow-filled" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#20242a" />
              </marker>
              <marker id="arrow-open" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10" fill="none" stroke="#20242a" strokeWidth="1.4" />
              </marker>
              <marker id="arrow-selected" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#2563eb" />
              </marker>
            </defs>

            <g data-viewport="true" transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
              <rect x="0" y="0" width={size.width} height={size.height} fill="#ffffff" />
              <rect x="0" y="0" width={size.width} height={size.height} fill="url(#grid-dots)" data-export-hide="true" />
              <text x="36" y="34" className="diagram-title">{diagram.title}</text>

              {diagram.fragments.map((fragment) => {
                const geo = fragmentGeometry(fragment);
                const selected = selection?.type === 'fragment' && selection.id === fragment.id;
                const elseIndex = fragment.elseMessageId
                  ? previewMessages.findIndex((m) => m.id === fragment.elseMessageId)
                  : -1;
                return (
                  <g
                    key={fragment.id}
                    className="fragment"
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      setSelection({ type: 'fragment', id: fragment.id });
                    }}
                    onDoubleClick={focusInspector}
                  >
                    <rect
                      x={geo.x}
                      y={geo.y}
                      width={geo.width}
                      height={geo.height}
                      fill={selected ? 'rgba(37,99,235,0.045)' : 'rgba(15,23,42,0.018)'}
                      stroke={selected ? '#2563eb' : '#64748b'}
                      strokeWidth={selected ? 2 : 1.2}
                    />
                    <path
                      d={`M ${geo.x} ${geo.y} H ${geo.x + 72} L ${geo.x + 58} ${geo.y + 25} H ${geo.x} Z`}
                      fill={selected ? '#2563eb' : '#20242a'}
                    />
                    <text x={geo.x + 10} y={geo.y + 17} className="fragment-kind">{fragment.kind}</text>
                    <text x={geo.x + 82} y={geo.y + 17} className="fragment-condition">
                      [{fragment.condition}]
                    </text>
                    {elseIndex > geo.start && elseIndex <= geo.end && (
                      <>
                        <line
                          x1={geo.x}
                          x2={geo.x + geo.width}
                          y1={messageY(elseIndex) - 38}
                          y2={messageY(elseIndex) - 38}
                          stroke="#64748b"
                          strokeDasharray="6 5"
                        />
                        <text x={geo.x + 82} y={messageY(elseIndex) - 21} className="fragment-condition">
                          [{fragment.elseCondition || 'else'}]
                        </text>
                      </>
                    )}
                  </g>
                );
              })}

              {previewParticipants.map((participant) => {
                const center = participantCenters.get(participant.id) ?? 0;
                return (
                  <line
                    key={`lifeline-${participant.id}`}
                    x1={center}
                    x2={center}
                    y1={LAYOUT.headerY + LAYOUT.participantHeight}
                    y2={size.height - 42}
                    stroke="#94a3b8"
                    strokeWidth="1.4"
                    strokeDasharray="7 6"
                  />
                );
              })}

              {activations.map((activation) => {
                const center = participantCenters.get(activation.participantId) ?? 0;
                const startMessage = previewMessages[activation.start];
                const endMessage = previewMessages[activation.end];
                const y = messagePositions.get(startMessage.id) ?? messageY(activation.start);
                const endY = messagePositions.get(endMessage.id) ?? messageY(activation.end);
                return (
                  <rect
                    key={activation.id}
                    x={center - 7 + activation.depth * 5}
                    y={y}
                    width="14"
                    height={Math.max(30, endY - y)}
                    fill="#dbeafe"
                    stroke="#2563eb"
                    strokeWidth="1"
                  />
                );
              })}

              {previewMessages.map((message, index) => {
                const x1 = participantCenters.get(message.fromId) ?? 0;
                const x2 = participantCenters.get(message.toId) ?? 0;
                const y = messagePositions.get(message.id) ?? messageY(index);
                const selected = selection?.type === 'message' && selection.id === message.id;
                const isSelf = message.fromId === message.toId;
                const label = `${showNumbers ? `${index + 1}. ` : ''}${message.label}`;
                const lines = label.split('\n');
                const labelWidth = Math.max(...lines.map((line) => line.length)) * 7.1 + 18;
                const labelX = isSelf ? x1 + 66 : (x1 + x2) / 2;
                const labelY = isSelf ? y + 8 : y - 13;
                const stroke = selected ? '#2563eb' : '#20242a';
                const marker = selected
                  ? 'url(#arrow-selected)'
                  : message.kind === 'async' || message.kind === 'return'
                    ? 'url(#arrow-open)'
                    : 'url(#arrow-filled)';
                const path = isSelf
                  ? `M ${x1 + 7} ${y} H ${x1 + 54} V ${y + 30} H ${x1 + 9}`
                  : `M ${x1} ${y} H ${x2}`;

                return (
                  <g
                    key={message.id}
                    className="message"
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      setSelection({ type: 'message', id: message.id });
                      const point = toDiagramPoint(event.clientX, event.clientY);
                      setDrag({ mode: 'message', id: message.id, startY: point.y, currentY: point.y });
                    }}
                    onDoubleClick={focusInspector}
                  >
                    <path d={path} fill="none" stroke="transparent" strokeWidth="20" />
                    <path
                      d={path}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={selected ? 2.4 : 1.7}
                      strokeDasharray={message.kind === 'return' ? '7 5' : undefined}
                      markerEnd={marker}
                    />
                    <rect
                      x={isSelf ? labelX - 6 : labelX - labelWidth / 2}
                      y={labelY - lines.length * 17 + 3}
                      width={labelWidth}
                      height={lines.length * 17 + 7}
                      fill="rgba(255,255,255,0.92)"
                      data-export-hide="true"
                    />
                    <text
                      x={labelX}
                      y={labelY - (lines.length - 1) * 17}
                      textAnchor={isSelf ? 'start' : 'middle'}
                      className={`message-label ${selected ? 'selected-text' : ''}`}
                    >
                      {lines.map((line, lineIndex) => (
                        <tspan key={lineIndex} x={labelX} dy={lineIndex === 0 ? 0 : 17}>
                          {line}
                        </tspan>
                      ))}
                    </text>
                  </g>
                );
              })}

              {previewParticipants.map((participant) => {
                const center = participantCenters.get(participant.id) ?? 0;
                const x = center - LAYOUT.participantWidth / 2;
                const selected = selection?.type === 'participant' && selection.id === participant.id;
                const color = participantColors[participant.kind];
                return (
                  <g
                    key={participant.id}
                    className="participant"
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      setSelection({ type: 'participant', id: participant.id });
                      const point = toDiagramPoint(event.clientX, event.clientY);
                      setDrag({ mode: 'participant', id: participant.id, startX: point.x, currentX: point.x });
                    }}
                    onDoubleClick={focusInspector}
                  >
                    <rect
                      x={x}
                      y={LAYOUT.headerY}
                      width={LAYOUT.participantWidth}
                      height={LAYOUT.participantHeight}
                      fill={selected ? '#eff6ff' : '#ffffff'}
                      stroke={selected ? '#2563eb' : '#20242a'}
                      strokeWidth={selected ? 2.4 : 1.5}
                    />
                    <rect x={x} y={LAYOUT.headerY} width="7" height={LAYOUT.participantHeight} fill={color} />
                    <text x={center + 4} y={LAYOUT.headerY + 24} textAnchor="middle" className="participant-kind" fill={color}>
                      {participantKindLabels[participant.kind].toUpperCase()}
                    </text>
                    <text x={center + 4} y={LAYOUT.headerY + 45} textAnchor="middle" className="participant-name">
                      {participant.name}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>

          <div className="canvas-tools">
            <button type="button" onClick={() => zoomBy(1 / 1.15)} aria-label="Thu nhỏ">−</button>
            <span>{Math.round(view.k * 100)}%</span>
            <button type="button" onClick={() => zoomBy(1.15)} aria-label="Phóng to">+</button>
            <button type="button" onClick={fitView}>Vừa khung</button>
            <label className="check-label">
              <input type="checkbox" checked={showNumbers} onChange={(event) => setShowNumbers(event.target.checked)} />
              Đánh số
            </label>
          </div>

          <div className="status-bar">
            <span>{diagram.participants.length} đối tượng</span>
            <span>{diagram.messages.length} message</span>
            <span>{diagram.fragments.length} fragment</span>
            <span className="status-hint">Kéo đối tượng ngang · kéo message dọc · kéo nền để pan · cuộn để zoom</span>
          </div>
        </section>

        <aside className="inspector">
          {selectedParticipant && (
            <>
              <div className="inspector-heading">
                <span>Đối tượng</span>
                <strong>{selectedParticipant.name}</strong>
              </div>
              <label>
                Tên
                <input
                  id="inspector-primary"
                  value={selectedParticipant.name}
                  onFocus={beginFieldEdit}
                  onBlur={endFieldEdit}
                  onChange={(event) => updateParticipant({ name: event.target.value })}
                />
              </label>
              <label>
                Loại
                <select
                  value={selectedParticipant.kind}
                  onFocus={beginFieldEdit}
                  onBlur={endFieldEdit}
                  onChange={(event) => updateParticipant({ kind: event.target.value as ParticipantKind })}
                >
                  {Object.entries(participantKindLabels).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              <div className="inspector-actions">
                <button type="button" onClick={() => moveSelected(-1)}>← Sang trái</button>
                <button type="button" onClick={() => moveSelected(1)}>Sang phải →</button>
              </div>
              <p className="note">Xóa đối tượng cũng xóa các message liên quan. Có thể hoàn tác bằng Ctrl+Z.</p>
            </>
          )}

          {selectedMessage && (
            <>
              <div className="inspector-heading">
                <span>Message</span>
                <strong>
                  {participantById.get(selectedMessage.fromId)?.name} → {participantById.get(selectedMessage.toId)?.name}
                </strong>
              </div>
              <label>
                Nội dung
                <textarea
                  id="inspector-primary"
                  rows={3}
                  value={selectedMessage.label}
                  onFocus={beginFieldEdit}
                  onBlur={endFieldEdit}
                  onChange={(event) => updateMessage({ label: event.target.value })}
                />
              </label>
              <label>
                Từ
                <select
                  value={selectedMessage.fromId}
                  onFocus={beginFieldEdit}
                  onBlur={endFieldEdit}
                  onChange={(event) => updateMessage({ fromId: event.target.value })}
                >
                  {diagram.participants.map((participant) => (
                    <option key={participant.id} value={participant.id}>{participant.name}</option>
                  ))}
                </select>
              </label>
              <label>
                Đến
                <select
                  value={selectedMessage.toId}
                  onFocus={beginFieldEdit}
                  onBlur={endFieldEdit}
                  onChange={(event) => updateMessage({ toId: event.target.value })}
                >
                  {diagram.participants.map((participant) => (
                    <option key={participant.id} value={participant.id}>{participant.name}</option>
                  ))}
                </select>
              </label>
              <label>
                Loại message
                <select
                  value={selectedMessage.kind}
                  onFocus={beginFieldEdit}
                  onBlur={endFieldEdit}
                  onChange={(event) => updateMessage({ kind: event.target.value as MessageKind })}
                >
                  {Object.entries(messageKindLabels).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              <div className="inspector-actions">
                <button type="button" onClick={() => moveSelected(-1)}>↑ Lên</button>
                <button type="button" onClick={() => moveSelected(1)}>Xuống ↓</button>
                <button type="button" onClick={duplicateMessage}>Nhân bản</button>
              </div>
              <p className="note">Chọn cùng một đối tượng ở hai đầu để tạo self-message.</p>
            </>
          )}

          {selectedFragment && (
            <>
              <div className="inspector-heading">
                <span>Fragment</span>
                <strong>{selectedFragment.kind} [{selectedFragment.condition}]</strong>
              </div>
              <label>
                Loại
                <select
                  value={selectedFragment.kind}
                  onFocus={beginFieldEdit}
                  onBlur={endFieldEdit}
                  onChange={(event) => updateFragment({ kind: event.target.value as FragmentKind })}
                >
                  {Object.entries(fragmentKindLabels).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              <label>
                Điều kiện
                <input
                  id="inspector-primary"
                  value={selectedFragment.condition}
                  onFocus={beginFieldEdit}
                  onBlur={endFieldEdit}
                  onChange={(event) => updateFragment({ condition: event.target.value })}
                />
              </label>
              <label>
                Message bắt đầu
                <select
                  value={selectedFragment.startMessageId}
                  onFocus={beginFieldEdit}
                  onBlur={endFieldEdit}
                  onChange={(event) => updateFragment({ startMessageId: event.target.value })}
                >
                  {diagram.messages.map((message, index) => (
                    <option key={message.id} value={message.id}>{index + 1}. {message.label}</option>
                  ))}
                </select>
              </label>
              <label>
                Message kết thúc
                <select
                  value={selectedFragment.endMessageId}
                  onFocus={beginFieldEdit}
                  onBlur={endFieldEdit}
                  onChange={(event) => updateFragment({ endMessageId: event.target.value })}
                >
                  {diagram.messages.map((message, index) => (
                    <option key={message.id} value={message.id}>{index + 1}. {message.label}</option>
                  ))}
                </select>
              </label>
              <label>
                Nhánh else bắt đầu tại
                <select
                  value={selectedFragment.elseMessageId ?? ''}
                  onFocus={beginFieldEdit}
                  onBlur={endFieldEdit}
                  onChange={(event) =>
                    updateFragment({ elseMessageId: event.target.value || undefined })
                  }
                >
                  <option value="">Không có</option>
                  {diagram.messages.map((message, index) => (
                    <option key={message.id} value={message.id}>{index + 1}. {message.label}</option>
                  ))}
                </select>
              </label>
              {selectedFragment.elseMessageId && (
                <label>
                  Điều kiện else
                  <input
                    value={selectedFragment.elseCondition ?? ''}
                    onFocus={beginFieldEdit}
                    onBlur={endFieldEdit}
                    onChange={(event) => updateFragment({ elseCondition: event.target.value })}
                  />
                </label>
              )}
            </>
          )}

          {!selection && (
            <>
              <div className="inspector-heading">
                <span>Biểu đồ</span>
                <strong>{diagram.title}</strong>
              </div>
              <div className="summary-grid">
                <div><strong>{diagram.participants.length}</strong><span>Đối tượng</span></div>
                <div><strong>{diagram.messages.length}</strong><span>Message</span></div>
                <div><strong>{diagram.fragments.length}</strong><span>Fragment</span></div>
              </div>
              <p className="note">
                Bấm vào đối tượng, message hoặc khung fragment để sửa. Kéo trực tiếp trên canvas để đổi thứ tự.
                Dữ liệu tự lưu trong trình duyệt.
              </p>
              <button type="button" className="wide-button" onClick={resetSample}>Khôi phục biểu đồ mẫu</button>
            </>
          )}

          <div className="inspector-footer">
            <span>Phím tắt</span>
            <p>Ctrl+Z hoàn tác · Ctrl+Y làm lại · Ctrl+D nhân bản message · Delete xóa mục đang chọn</p>
          </div>
        </aside>
      </main>
    </div>
  );
}
