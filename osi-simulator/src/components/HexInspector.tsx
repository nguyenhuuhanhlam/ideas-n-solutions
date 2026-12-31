import { useMemo, useState } from 'react';
import {
  Binary,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  Info,
  Layers,
  Sparkles,
} from 'lucide-react';
import {
  OSI_LAYER_META,
  buildByteLayerMap,
  findDeepestFieldAtOffset,
  type DissectionField,
} from '../core/protocols';
import { resolveInspectionTarget, useSimStore } from '../store/useSimStore';

function toHexByte(b: number): string {
  return b.toString(16).toUpperCase().padStart(2, '0');
}

function toAsciiChar(b: number): string {
  return b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : '.';
}

function toBinByte(b: number): string {
  return b.toString(2).padStart(8, '0');
}

function collectDefaultExpandedIds(fields: DissectionField[]): Set<string> {
  const ids = new Set<string>();
  // Expand the outermost (current layer's) header node by default for immediate clarity
  if (fields.length > 0 && fields[0].children?.length) {
    ids.add(fields[0].id);
  }
  return ids;
}

function findAncestorIds(
  fields: DissectionField[],
  targetId: string,
  trail: string[] = [],
): string[] | null {
  for (const field of fields) {
    if (field.id === targetId) {
      return trail;
    }
    if (field.children) {
      const found = findAncestorIds(field.children, targetId, [
        ...trail,
        field.id,
      ]);
      if (found) return found;
    }
  }
  return null;
}

interface TreeRowProps {
  field: DissectionField;
  depth: number;
  expandedIds: Set<string>;
  toggleExpand: (id: string) => void;
  activeFieldId: string | null;
  pinnedFieldId: string | null;
  ancestorIds: Set<string>;
  onHoverField: (field: DissectionField | null) => void;
  onPinField: (field: DissectionField) => void;
}

function DissectionTreeRow({
  field,
  depth,
  expandedIds,
  toggleExpand,
  activeFieldId,
  pinnedFieldId,
  ancestorIds,
  onHoverField,
  onPinField,
}: TreeRowProps) {
  const hasChildren = Boolean(field.children && field.children.length > 0);
  const isExpanded = expandedIds.has(field.id) || ancestorIds.has(field.id);
  const isActive = activeFieldId === field.id;
  const isPinned = pinnedFieldId === field.id;
  const isAncestor = ancestorIds.has(field.id);

  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        onMouseEnter={() => onHoverField(field)}
        onMouseLeave={() => onHoverField(null)}
        onClick={() => onPinField(field)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onPinField(field);
          }
        }}
        className="flex items-start gap-1.5 rounded-md px-2 py-1 text-xs transition-colors cursor-pointer select-none"
        style={{
          paddingLeft: `${depth * 14 + 6}px`,
          backgroundColor: isActive
            ? `${field.color}2b`
            : isAncestor
              ? `${field.color}12`
              : 'transparent',
          outline: isPinned
            ? `1px solid ${field.color}`
            : isActive
              ? `1px solid ${field.color}88`
              : '1px solid transparent',
        }}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleExpand(field.id);
            }}
            className="mt-0.5 rounded p-0.5 text-slate-400 hover:bg-slate-700/60 hover:text-slate-100 cursor-pointer"
            aria-label={isExpanded ? 'Thu gọn' : 'Mở rộng'}
          >
            {isExpanded ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
          </button>
        ) : (
          <span className="mt-1.5 ml-1 mr-1 inline-block h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: field.color }} />
        )}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <span className="font-medium text-slate-200">{field.name}</span>
            <span className="shrink-0 font-mono text-[10px] text-slate-500">
              [{field.offset}..{field.offset + field.length - 1}] ({field.length}B)
            </span>
          </div>
          <div
            className="truncate font-mono text-[11px]"
            style={{ color: field.color }}
            title={field.value}
          >
            {field.value}
          </div>
        </div>
      </div>

      {hasChildren && isExpanded && (
        <div className="mt-0.5 space-y-0.5">
          {field.children!.map((child) => (
            <DissectionTreeRow
              key={child.id}
              field={child}
              depth={depth + 1}
              expandedIds={expandedIds}
              toggleExpand={toggleExpand}
              activeFieldId={activeFieldId}
              pinnedFieldId={pinnedFieldId}
              ancestorIds={ancestorIds}
              onHoverField={onHoverField}
              onPinField={onPinField}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function HexInspector() {
  const packetData = useSimStore((s) => s.packetData);
  const selectedKind = useSimStore((s) => s.selectedKind);
  const selectedId = useSimStore((s) => s.selectedId);

  const target = useMemo(
    () => resolveInspectionTarget(packetData, selectedKind, selectedId),
    [packetData, selectedKind, selectedId],
  );

  const { snapshot } = target;
  const theme = OSI_LAYER_META[snapshot.layer];

  // Key that resets local highlight/expand state when switching inspected node/edge
  const targetKey = `${target.kind}:${target.id}:${packetData.protocol}:${packetData.payload}`;
  const [prevKey, setPrevKey] = useState(targetKey);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() =>
    collectDefaultExpandedIds(snapshot.fields),
  );
  const [hoveredField, setHoveredField] = useState<DissectionField | null>(null);
  const [pinnedField, setPinnedField] = useState<DissectionField | null>(null);
  const [hoveredByteIndex, setHoveredByteIndex] = useState<number | null>(null);
  const [copiedMode, setCopiedMode] = useState<'hex' | 'bits' | null>(null);

  if (targetKey !== prevKey) {
    setPrevKey(targetKey);
    setExpandedIds(collectDefaultExpandedIds(snapshot.fields));
    setHoveredField(null);
    setPinnedField(null);
    setHoveredByteIndex(null);
  }

  const byteLayerMap = useMemo(
    () => buildByteLayerMap(snapshot.bytes.length, snapshot.fields),
    [snapshot.bytes.length, snapshot.fields],
  );

  const activeField = hoveredField ?? pinnedField;

  const ancestorIds = useMemo(() => {
    if (!activeField) return new Set<string>();
    const trail = findAncestorIds(snapshot.fields, activeField.id);
    return new Set(trail ?? []);
  }, [activeField, snapshot.fields]);

  const isByteHighlighted = (idx: number): boolean => {
    if (!activeField) return false;
    return idx >= activeField.offset && idx < activeField.offset + activeField.length;
  };

  const handleByteHover = (idx: number | null) => {
    setHoveredByteIndex(idx);
    if (idx === null) {
      setHoveredField(null);
      return;
    }
    const matched = findDeepestFieldAtOffset(snapshot.fields, idx);
    setHoveredField(matched);
  };

  const handleByteClick = (idx: number) => {
    const matched = findDeepestFieldAtOffset(snapshot.fields, idx);
    if (!matched) return;
    setPinnedField((prev) => (prev?.id === matched.id ? null : matched));
    const trail = findAncestorIds(snapshot.fields, matched.id);
    if (trail && trail.length > 0) {
      setExpandedIds((prev) => {
        const next = new Set(prev);
        for (const id of trail) next.add(id);
        return next;
      });
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handlePinField = (field: DissectionField) => {
    setPinnedField((prev) => (prev?.id === field.id ? null : field));
  };

  const copyRawData = async (mode: 'hex' | 'bits') => {
    const text =
      mode === 'bits'
        ? (snapshot.bitString ??
            Array.from(snapshot.bytes, toBinByte).join(' '))
        : Array.from(snapshot.bytes, toHexByte).join(' ');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(mode);
      window.setTimeout(() => setCopiedMode(null), 1500);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  // Group bytes into 16-byte rows for Hex + ASCII view
  const hexRows = useMemo(() => {
    const rows: { offset: number; bytes: number[] }[] = [];
    for (let i = 0; i < snapshot.bytes.length; i += 16) {
      const slice: number[] = [];
      for (let j = i; j < Math.min(i + 16, snapshot.bytes.length); j++) {
        slice.push(snapshot.bytes[j]);
      }
      rows.push({ offset: i, bytes: slice });
    }
    return rows;
  }, [snapshot.bytes]);

  // Distinct layers present in this snapshot for the color legend
  const presentLayers = useMemo(() => {
    const seen = new Set<number>();
    for (const l of byteLayerMap) seen.add(l);
    return ([1, 2, 3, 4, 5, 6, 7] as const).filter((l) => seen.has(l));
  }, [byteLayerMap]);

  return (
    <aside className="flex h-full flex-col border-l border-slate-800 bg-slate-950/95 text-slate-100">
      {/* Inspector Header */}
      <div className="shrink-0 border-b border-slate-800 bg-slate-900/70 px-4 py-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className="inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-bold"
                style={{
                  backgroundColor: theme.bgTint,
                  borderColor: theme.borderTint,
                  color: theme.color,
                }}
              >
                L{snapshot.layer} • {snapshot.pduName}
              </span>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-slate-400">
                {target.kind === 'edge' ? 'Link / Edge' : target.side}
              </span>
              <span className="font-mono text-xs text-slate-300">
                {snapshot.bytes.length} bytes
                {snapshot.layer === 1 ? ` (${snapshot.bytes.length * 8} bits)` : ''}
              </span>
            </div>
            <h2 className="mt-1.5 truncate text-sm font-semibold text-slate-100">
              {target.title}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">{target.subtitle}</p>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => copyRawData('hex')}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] text-slate-300 hover:border-slate-600 hover:bg-slate-800 hover:text-white cursor-pointer"
              title="Sao chép chuỗi Hex"
            >
              {copiedMode === 'hex' ? (
                <Check className="h-3 w-3 text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              Hex
            </button>
            {snapshot.layer === 1 && (
              <button
                type="button"
                onClick={() => copyRawData('bits')}
                className="inline-flex items-center gap-1 rounded-md border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[11px] text-cyan-300 hover:bg-cyan-500/20 cursor-pointer"
                title="Sao chép chuỗi bit nhị phân L1"
              >
                {copiedMode === 'bits' ? (
                  <Check className="h-3 w-3 text-emerald-400" />
                ) : (
                  <Binary className="h-3 w-3" />
                )}
                Bits
              </button>
            )}
          </div>
        </div>

        {/* Layer Byte Color Legend */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {presentLayers.map((layerNum) => {
            const meta = OSI_LAYER_META[layerNum];
            return (
              <span
                key={layerNum}
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor: meta.bgTint,
                  borderColor: meta.borderTint,
                  color: meta.color,
                }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: meta.color }}
                />
                L{layerNum} {meta.name}
              </span>
            );
          })}
        </div>
      </div>

      {/* Active Field Info Callout */}
      <div className="shrink-0 border-b border-slate-800/90 bg-slate-900/40 px-4 py-2 min-h-[54px] flex items-center">
        {activeField ? (
          <div className="flex items-start gap-2 w-full">
            <Sparkles
              className="mt-0.5 h-3.5 w-3.5 shrink-0"
              style={{ color: activeField.color }}
            />
            <div className="min-w-0 flex-1 text-xs">
              <div className="flex flex-wrap items-center gap-x-2">
                <span className="font-semibold text-slate-100">
                  {activeField.name}
                </span>
                <span
                  className="font-mono text-[11px]"
                  style={{ color: activeField.color }}
                >
                  {activeField.value}
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  Byte {activeField.offset}–{activeField.offset + activeField.length - 1}
                  {hoveredByteIndex !== null ? ` • Hover: 0x${toHexByte(snapshot.bytes[hoveredByteIndex])} (${toBinByte(snapshot.bytes[hoveredByteIndex])})` : ''}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-400">
                {activeField.description}
              </p>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Info className="h-3.5 w-3.5 shrink-0" />
            <span>
              Di chuột hoặc click vào trường trong Dissection Tree, Hex Dump, ASCII
              {snapshot.layer === 1 ? ' hoặc chuỗi Bit L1' : ''} để đối chiếu (linked highlight).
            </span>
          </div>
        )}
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/90">
        {/* 1. Dissection Tree */}
        <section className="px-3 py-3">
          <div className="mb-2 flex items-center justify-between px-1">
            <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <Layers className="h-3.5 w-3.5 text-sky-400" />
              Dissection Tree
            </h3>
            {pinnedField && (
              <button
                type="button"
                onClick={() => setPinnedField(null)}
                className="text-[10px] text-sky-400 hover:text-sky-300 cursor-pointer"
              >
                Bỏ ghim chọn
              </button>
            )}
          </div>

          <div className="space-y-0.5">
            {snapshot.fields.map((field) => (
              <DissectionTreeRow
                key={field.id}
                field={field}
                depth={0}
                expandedIds={expandedIds}
                toggleExpand={toggleExpand}
                activeFieldId={activeField?.id ?? null}
                pinnedFieldId={pinnedField?.id ?? null}
                ancestorIds={ancestorIds}
                onHoverField={setHoveredField}
                onPinField={handlePinField}
              />
            ))}
          </div>
        </section>

        {/* 2. Hex Dump & ASCII */}
        <section className="px-3 py-3">
          <div className="mb-2 flex items-center justify-between px-1">
            <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <FileCode2 className="h-3.5 w-3.5 text-emerald-400" />
              Hex Dump &amp; ASCII
            </h3>
            <span className="font-mono text-[10px] text-slate-500">
              16 bytes / row
            </span>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/75 p-2.5 font-mono text-[11px] leading-5">
            {hexRows.map((row) => (
              <div
                key={row.offset}
                className="flex items-center gap-3 whitespace-nowrap"
              >
                {/* Offset */}
                <span className="w-9 shrink-0 select-none text-slate-500">
                  {row.offset.toString(16).toUpperCase().padStart(4, '0')}
                </span>

                {/* Hex Bytes */}
                <div className="flex items-center gap-1">
                  {Array.from({ length: 16 }).map((_, colIdx) => {
                    const byteIdx = row.offset + colIdx;
                    const hasByte = colIdx < row.bytes.length;
                    const extraGap = colIdx === 8 ? 'ml-1.5' : '';

                    if (!hasByte) {
                      return (
                        <span
                          key={colIdx}
                          className={`inline-block w-[18px] text-center text-transparent select-none ${extraGap}`}
                        >
                          00
                        </span>
                      );
                    }

                    const byteVal = row.bytes[colIdx];
                    const byteLayer = byteLayerMap[byteIdx];
                    const byteTheme = OSI_LAYER_META[byteLayer];
                    const highlighted = isByteHighlighted(byteIdx);
                    const isHoveredExact = hoveredByteIndex === byteIdx;

                    return (
                      <span
                        key={colIdx}
                        onMouseEnter={() => handleByteHover(byteIdx)}
                        onMouseLeave={() => handleByteHover(null)}
                        onClick={() => handleByteClick(byteIdx)}
                        className={`inline-block w-[18px] rounded-[3px] text-center transition-colors cursor-pointer ${extraGap}`}
                        style={{
                          backgroundColor: highlighted
                            ? `${activeField?.color ?? byteTheme.color}44`
                            : `${byteTheme.color}18`,
                          color: highlighted ? '#ffffff' : byteTheme.color,
                          boxShadow: isHoveredExact
                            ? '0 0 0 1px #ffffff'
                            : highlighted
                              ? `inset 0 0 0 1px ${activeField?.color ?? byteTheme.color}aa`
                              : undefined,
                          fontWeight: highlighted ? 700 : 500,
                        }}
                      >
                        {toHexByte(byteVal)}
                      </span>
                    );
                  })}
                </div>

                {/* ASCII Column */}
                <div className="ml-1 flex items-center border-l border-slate-800 pl-2.5">
                  {row.bytes.map((byteVal, colIdx) => {
                    const byteIdx = row.offset + colIdx;
                    const byteLayer = byteLayerMap[byteIdx];
                    const byteTheme = OSI_LAYER_META[byteLayer];
                    const highlighted = isByteHighlighted(byteIdx);
                    const isPrintable = byteVal >= 0x20 && byteVal <= 0x7e;

                    return (
                      <span
                        key={colIdx}
                        onMouseEnter={() => handleByteHover(byteIdx)}
                        onMouseLeave={() => handleByteHover(null)}
                        onClick={() => handleByteClick(byteIdx)}
                        className="inline-block w-[9px] rounded-[2px] text-center cursor-pointer transition-colors"
                        style={{
                          backgroundColor: highlighted
                            ? `${activeField?.color ?? byteTheme.color}44`
                            : 'transparent',
                          color: highlighted
                            ? '#ffffff'
                            : isPrintable
                              ? '#cbd5e1'
                              : '#475569',
                          fontWeight: highlighted ? 700 : 400,
                        }}
                      >
                        {toAsciiChar(byteVal)}
                      </span>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 3. Layer 1 Physical Binary Bitstream */}
        {snapshot.layer === 1 && (
          <section className="px-3 py-3">
            <div className="mb-2 flex items-center justify-between px-1">
              <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-cyan-400">
                <Binary className="h-3.5 w-3.5" />
                L1 Physical Binary Bitstream ({snapshot.bytes.length * 8} bits)
              </h3>
              <span className="font-mono text-[10px] text-slate-500">
                MSB → LSB / Octet
              </span>
            </div>

            <div className="rounded-lg border border-cyan-500/30 bg-slate-900/80 p-2.5 font-mono text-[11px] leading-relaxed">
              <div className="flex flex-wrap gap-x-1.5 gap-y-1">
                {Array.from(snapshot.bytes).map((byteVal, byteIdx) => {
                  const byteLayer = byteLayerMap[byteIdx];
                  const byteTheme = OSI_LAYER_META[byteLayer];
                  const highlighted = isByteHighlighted(byteIdx);
                  const isHoveredExact = hoveredByteIndex === byteIdx;

                  return (
                    <span
                      key={byteIdx}
                      onMouseEnter={() => handleByteHover(byteIdx)}
                      onMouseLeave={() => handleByteHover(null)}
                      onClick={() => handleByteClick(byteIdx)}
                      title={`Byte #${byteIdx} = 0x${toHexByte(byteVal)} (${toBinByte(byteVal)})`}
                      className="rounded px-1 py-0.5 transition-colors cursor-pointer"
                      style={{
                        backgroundColor: highlighted
                          ? `${activeField?.color ?? byteTheme.color}44`
                          : `${byteTheme.color}16`,
                        color: highlighted ? '#ffffff' : byteTheme.color,
                        boxShadow: isHoveredExact
                          ? '0 0 0 1px #ffffff'
                          : highlighted
                            ? `inset 0 0 0 1px ${activeField?.color ?? byteTheme.color}aa`
                            : undefined,
                        fontWeight: highlighted ? 700 : 400,
                      }}
                    >
                      {toBinByte(byteVal)}
                    </span>
                  );
                })}
              </div>
            </div>
          </section>
        )}
      </div>
    </aside>
  );
}
