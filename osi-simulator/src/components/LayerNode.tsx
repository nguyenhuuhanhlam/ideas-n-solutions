import { memo } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Cpu,
  Globe,
  Layers,
  Lock,
  Network,
  Radio,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  OSI_LAYER_META,
  type NodeSide,
  type OsiLayerNumber,
} from '../core/protocols';

export interface LayerNodeData extends Record<string, unknown> {
  layer: OsiLayerNumber;
  side: NodeSide;
  stepIndex: number;
  protocolLabel: string;
  pduName: string;
  byteLength: number;
  addedHeaderBytes: number;
  addedTrailerBytes: number;
  isCurrent: boolean;
  isVisited: boolean;
  isSelected: boolean;
  onSelect: (nodeId: string) => void;
}

export type LayerFlowNode = Node<LayerNodeData, 'layerNode'>;

function LayerIcon({ layer }: { layer: OsiLayerNumber }) {
  const cls = 'h-3.5 w-3.5 mb-0.5';
  switch (layer) {
    case 7:
      return <Terminal className={cls} />;
    case 6:
      return <Lock className={cls} />;
    case 5:
      return <Layers className={cls} />;
    case 4:
      return <ShieldCheck className={cls} />;
    case 3:
      return <Globe className={cls} />;
    case 2:
      return <Network className={cls} />;
    case 1:
      return <Radio className={cls} />;
  }
}

function LayerNodeComponent({ id, data }: NodeProps<LayerFlowNode>) {
  const theme = OSI_LAYER_META[data.layer];

  const isSender = data.side === 'sender';
  const isL1 = data.layer === 1;
  const isL7 = data.layer === 7;

  const deltaLabel = isSender
    ? data.addedTrailerBytes > 0
      ? `+${data.addedHeaderBytes}B / +${data.addedTrailerBytes}B`
      : data.layer === 7
        ? `${data.byteLength}B Data`
        : `+${data.addedHeaderBytes}B Hdr`
    : data.layer === 7
      ? 'Delivered ✓'
      : data.layer === 2
        ? 'CRC-32 ✓'
        : data.layer === 1
          ? 'Sync ✓'
          : `-${data.addedHeaderBytes}B ✓`;

  const sizeLabel = isL1
    ? `${data.byteLength * 8} bits`
    : `${data.byteLength} B`;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={(e) => {
        e.stopPropagation();
        data.onSelect(id);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          data.onSelect(id);
        }
      }}
      className="group relative w-[248px] select-none rounded-xl border transition-all duration-200 cursor-pointer outline-none"
      style={{
        backgroundColor: data.isCurrent
          ? '#1e293b'
          : data.isVisited
            ? '#131d31'
            : '#0f172a',
        borderColor: data.isSelected
          ? '#38bdf8'
          : data.isCurrent
            ? theme.color
            : data.isVisited
              ? theme.borderTint
              : 'rgba(148, 163, 184, 0.2)',
        boxShadow: data.isCurrent
          ? `0 0 0 2px ${theme.color}55, 0 0 22px ${theme.color}40`
          : data.isSelected
            ? '0 0 0 2px rgba(56, 189, 248, 0.5), 0 8px 20px rgba(15, 23, 42, 0.7)'
            : '0 4px 12px rgba(2, 6, 23, 0.45)',
      }}
    >
      {/* Left accent bar */}
      <div
        className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full transition-opacity"
        style={{
          backgroundColor: theme.color,
          opacity: data.isCurrent || data.isVisited || data.isSelected ? 1 : 0.4,
        }}
      />

      {/* Handles for Sender stack (top -> bottom, L1 exits right) */}
      {isSender && !isL7 && (
        <Handle
          id="top"
          type="target"
          position={Position.Top}
          className="!h-2 !w-2 !border-slate-900 !bg-slate-400"
        />
      )}
      {isSender && !isL1 && (
        <Handle
          id="bottom"
          type="source"
          position={Position.Bottom}
          className="!h-2 !w-2 !border-slate-900 !bg-slate-400"
        />
      )}
      {isSender && isL1 && (
        <Handle
          id="right"
          type="source"
          position={Position.Right}
          className="!h-2.5 !w-2.5 !border-slate-900 !bg-cyan-400"
        />
      )}

      {/* Handles for Receiver stack (L1 enters left, bottom -> top) */}
      {!isSender && isL1 && (
        <Handle
          id="left"
          type="target"
          position={Position.Left}
          className="!h-2.5 !w-2.5 !border-slate-900 !bg-cyan-400"
        />
      )}
      {!isSender && !isL1 && (
        <Handle
          id="bottom"
          type="target"
          position={Position.Bottom}
          className="!h-2 !w-2 !border-slate-900 !bg-slate-400"
        />
      )}
      {!isSender && !isL7 && (
        <Handle
          id="top"
          type="source"
          position={Position.Top}
          className="!h-2 !w-2 !border-slate-900 !bg-slate-400"
        />
      )}

      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          {/* Layer Badge */}
          <div
            className="flex h-9 w-9 shrink-0 flex-col items-center justify-center rounded-lg border font-mono text-xs font-bold"
            style={{
              backgroundColor: theme.bgTint,
              borderColor: theme.borderTint,
              color: theme.color,
            }}
          >
            <LayerIcon layer={data.layer} />
            <span className="leading-none text-[10px]">L{data.layer}</span>
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-semibold text-slate-100">
                {theme.name}
              </span>
              {data.isCurrent && (
                <span
                  className="inline-block h-2 w-2 shrink-0 animate-ping rounded-full"
                  style={{ backgroundColor: theme.color }}
                />
              )}
              {!data.isCurrent && data.isVisited && (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <span className="truncate">{data.protocolLabel}</span>
              <span className="text-slate-600">•</span>
              <span className="font-mono text-slate-300">{sizeLabel}</span>
            </div>
          </div>
        </div>

        {/* Right PDU / Direction pill */}
        <div className="flex flex-col items-end gap-1 shrink-0">
          <span
            className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-medium"
            style={{
              backgroundColor: theme.bgTint,
              color: theme.color,
            }}
          >
            {isSender ? (
              <ArrowDown className="h-2.5 w-2.5" />
            ) : (
              <ArrowUp className="h-2.5 w-2.5" />
            )}
            {data.pduName}
          </span>
          <span className="font-mono text-[10px] text-slate-400">
            {deltaLabel}
          </span>
        </div>
      </div>

      {/* Selected indicator chip */}
      {data.isSelected && (
        <div className="absolute -top-2 right-2.5 flex items-center gap-1 rounded-full bg-sky-500 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-slate-950 shadow">
          <Cpu className="h-2.5 w-2.5" />
          Inspecting
        </div>
      )}
    </div>
  );
}

export const LayerNode = memo(LayerNodeComponent);
