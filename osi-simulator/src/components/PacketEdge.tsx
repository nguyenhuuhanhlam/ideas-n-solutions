import { memo } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getStraightPath,
  type Edge,
  type EdgeProps,
} from '@xyflow/react';
import { OSI_LAYER_META, type OsiLayerNumber } from '../core/protocols';

export interface PacketEdgeData extends Record<string, unknown> {
  layer: OsiLayerNumber;
  label: string;
  isWire?: boolean;
  isActive: boolean;
  isTraversed: boolean;
  isSelected: boolean;
  onSelect: (edgeId: string) => void;
}

export type PacketFlowEdge = Edge<PacketEdgeData, 'packetEdge'>;

function PacketEdgeComponent({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  data,
}: EdgeProps<PacketFlowEdge>) {
  const [edgePath, labelX, labelY] = getStraightPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
  });

  const layer: OsiLayerNumber = data?.layer ?? 1;
  const theme = OSI_LAYER_META[layer];
  const isWire = Boolean(data?.isWire);
  const isActive = Boolean(data?.isActive);
  const isTraversed = Boolean(data?.isTraversed);
  const isSelected = Boolean(data?.isSelected);

  const strokeColor = isSelected
    ? '#38bdf8'
    : isActive || isTraversed
      ? theme.color
      : 'rgba(148, 163, 184, 0.28)';

  const handleSelect = (e: React.MouseEvent) => {
    e.stopPropagation();
    data?.onSelect(id);
  };

  return (
    <g className="group">
      {/* Glow under-layer when active or selected */}
      {(isActive || isSelected) && (
        <path
          d={edgePath}
          fill="none"
          stroke={isSelected ? '#38bdf8' : theme.color}
          strokeWidth={isWire ? 10 : 8}
          strokeOpacity={0.22}
          strokeLinecap="round"
        />
      )}

      {/* Main visible edge */}
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke: strokeColor,
          strokeWidth: isWire ? (isActive || isSelected ? 3.5 : 2.5) : isActive || isSelected ? 2.8 : 2,
          strokeDasharray: isActive || isTraversed ? '8 4' : isWire ? '6 4' : undefined,
          transition: 'stroke 200ms ease, stroke-width 200ms ease',
        }}
        className={isActive ? 'animate-dash' : undefined}
      />

      {/* Animated traveling packet orb along active edge */}
      {isActive && (
        <>
          <circle r={isWire ? 6 : 4.5} fill={theme.color} opacity={0.35}>
            <animateMotion
              dur={isWire ? '1.1s' : '0.7s'}
              repeatCount="indefinite"
              path={edgePath}
            />
          </circle>
          <circle r={isWire ? 3.5 : 2.8} fill="#f8fafc">
            <animateMotion
              dur={isWire ? '1.1s' : '0.7s'}
              repeatCount="indefinite"
              path={edgePath}
            />
          </circle>
        </>
      )}

      {/* Wide transparent SVG hit-area so clicking the edge is effortless */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={24}
        className="cursor-pointer react-flow__edge-interaction"
        onClick={handleSelect}
      />

      {/* Interactive label pill rendered on top of the edge */}
      <EdgeLabelRenderer>
        <div
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            pointerEvents: 'all',
          }}
          className="nodrag nopan"
        >
          <button
            type="button"
            onClick={handleSelect}
            title="Click để soi gói tin đi qua cạnh này"
            className="flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium transition-all duration-150 cursor-pointer hover:scale-105"
            style={{
              backgroundColor: isSelected
                ? '#0284c7'
                : isActive
                  ? '#0f172a'
                  : 'rgba(15, 23, 42, 0.92)',
              borderColor: isSelected
                ? '#7dd3fc'
                : isActive || isTraversed
                  ? theme.color
                  : 'rgba(148, 163, 184, 0.25)',
              color: isSelected
                ? '#f8fafc'
                : isActive || isTraversed
                  ? theme.color
                  : '#94a3b8',
              boxShadow: isActive
                ? `0 0 12px ${theme.color}55`
                : isSelected
                  ? '0 0 12px rgba(56, 189, 248, 0.55)'
                  : '0 2px 6px rgba(2, 6, 23, 0.6)',
            }}
          >
            {isWire && (
              <span
                className={`inline-block h-1.5 w-1.5 rounded-full ${
                  isActive ? 'animate-ping bg-cyan-300' : 'bg-cyan-400'
                }`}
              />
            )}
            <span>{data?.label ?? ''}</span>
          </button>
        </div>
      </EdgeLabelRenderer>
    </g>
  );
}

export const PacketEdge = memo(PacketEdgeComponent);
