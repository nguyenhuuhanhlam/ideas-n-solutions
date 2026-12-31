import { memo, useMemo } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  Panel,
  ReactFlow,
  type EdgeTypes,
  type Node,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';
import { ArrowDownCircle, ArrowUpCircle, Cable } from 'lucide-react';
import { OSI_LAYER_META, type OsiLayerNumber } from '../core/protocols';
import { useSimStore } from '../store/useSimStore';
import { LayerNode, type LayerFlowNode } from './LayerNode';
import { PacketEdge, type PacketFlowEdge } from './PacketEdge';

interface StackHeaderData extends Record<string, unknown> {
  title: string;
  subtitle: string;
  side: 'sender' | 'receiver';
}

type StackHeaderNode = Node<StackHeaderData, 'stackHeader'>;

function StackHeaderComponent({ data }: NodeProps<StackHeaderNode>) {
  const isSender = data.side === 'sender';
  return (
    <div
      className={`flex w-[248px] items-center justify-between rounded-xl border px-3.5 py-2 select-none ${
        isSender
          ? 'border-indigo-500/40 bg-indigo-950/50 text-indigo-200'
          : 'border-emerald-500/40 bg-emerald-950/50 text-emerald-200'
      }`}
    >
      <div className="flex items-center gap-2">
        {isSender ? (
          <ArrowDownCircle className="h-4 w-4 text-indigo-400" />
        ) : (
          <ArrowUpCircle className="h-4 w-4 text-emerald-400" />
        )}
        <div>
          <div className="text-xs font-bold tracking-wide uppercase">
            {data.title}
          </div>
          <div className="text-[10px] text-slate-400">{data.subtitle}</div>
        </div>
      </div>
      <span
        className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
          isSender
            ? 'bg-indigo-500/20 text-indigo-300'
            : 'bg-emerald-500/20 text-emerald-300'
        }`}
      >
        {isSender ? '192.168.1.10' : '93.184.216.34'}
      </span>
    </div>
  );
}

const StackHeader = memo(StackHeaderComponent);

const nodeTypes: NodeTypes = {
  layerNode: LayerNode,
  stackHeader: StackHeader,
};

const edgeTypes: EdgeTypes = {
  packetEdge: PacketEdge,
};

const SENDER_X = 40;
const RECEIVER_X = 560;
const TOP_Y = 76;
const LAYER_GAP_Y = 104;

const LAYER_ORDER: OsiLayerNumber[] = [7, 6, 5, 4, 3, 2, 1];

const EDGE_DEFINITIONS: {
  id: string;
  source: string;
  target: string;
  sourceHandle: string;
  targetHandle: string;
  stepTo: number;
  isWire?: boolean;
}[] = [
  { id: 'e-s7-s6', source: 'sender-7', target: 'sender-6', sourceHandle: 'bottom', targetHandle: 'top', stepTo: 1 },
  { id: 'e-s6-s5', source: 'sender-6', target: 'sender-5', sourceHandle: 'bottom', targetHandle: 'top', stepTo: 2 },
  { id: 'e-s5-s4', source: 'sender-5', target: 'sender-4', sourceHandle: 'bottom', targetHandle: 'top', stepTo: 3 },
  { id: 'e-s4-s3', source: 'sender-4', target: 'sender-3', sourceHandle: 'bottom', targetHandle: 'top', stepTo: 4 },
  { id: 'e-s3-s2', source: 'sender-3', target: 'sender-2', sourceHandle: 'bottom', targetHandle: 'top', stepTo: 5 },
  { id: 'e-s2-s1', source: 'sender-2', target: 'sender-1', sourceHandle: 'bottom', targetHandle: 'top', stepTo: 6 },
  { id: 'e-wire', source: 'sender-1', target: 'receiver-1', sourceHandle: 'right', targetHandle: 'left', stepTo: 7, isWire: true },
  { id: 'e-r1-r2', source: 'receiver-1', target: 'receiver-2', sourceHandle: 'top', targetHandle: 'bottom', stepTo: 8 },
  { id: 'e-r2-r3', source: 'receiver-2', target: 'receiver-3', sourceHandle: 'top', targetHandle: 'bottom', stepTo: 9 },
  { id: 'e-r3-r4', source: 'receiver-3', target: 'receiver-4', sourceHandle: 'top', targetHandle: 'bottom', stepTo: 10 },
  { id: 'e-r4-r5', source: 'receiver-4', target: 'receiver-5', sourceHandle: 'top', targetHandle: 'bottom', stepTo: 11 },
  { id: 'e-r5-r6', source: 'receiver-5', target: 'receiver-6', sourceHandle: 'top', targetHandle: 'bottom', stepTo: 12 },
  { id: 'e-r6-r7', source: 'receiver-6', target: 'receiver-7', sourceHandle: 'top', targetHandle: 'bottom', stepTo: 13 },
];

export function OsiCanvas() {
  const packetData = useSimStore((s) => s.packetData);
  const currentStep = useSimStore((s) => s.currentStep);
  const isPlaying = useSimStore((s) => s.isPlaying);
  const selectedKind = useSimStore((s) => s.selectedKind);
  const selectedId = useSimStore((s) => s.selectedId);
  const selectNode = useSimStore((s) => s.selectNode);
  const selectEdge = useSimStore((s) => s.selectEdge);
  const jumpToStep = useSimStore((s) => s.jumpToStep);

  const activeStepObj = packetData.steps[currentStep] ?? packetData.steps[0];
  const activeLayerTheme = OSI_LAYER_META[activeStepObj.layer];

  const nodes = useMemo<(LayerFlowNode | StackHeaderNode)[]>(() => {
    const headerNodes: StackHeaderNode[] = [
      {
        id: 'header-sender',
        type: 'stackHeader',
        position: { x: SENDER_X, y: 8 },
        draggable: false,
        selectable: false,
        focusable: false,
        data: {
          title: 'Sender (Máy gửi)',
          subtitle: 'Encapsulation • L7 → L1',
          side: 'sender',
        },
      },
      {
        id: 'header-receiver',
        type: 'stackHeader',
        position: { x: RECEIVER_X, y: 8 },
        draggable: false,
        selectable: false,
        focusable: false,
        data: {
          title: 'Receiver (Máy nhận)',
          subtitle: 'Decapsulation • L1 → L7',
          side: 'receiver',
        },
      },
    ];

    const senderNodes: LayerFlowNode[] = LAYER_ORDER.map((layer, rowIdx) => {
      const stepIndex = rowIdx; // 0..6
      const id = `sender-${layer}`;
      const snap = packetData.layers[layer];
      return {
        id,
        type: 'layerNode',
        position: { x: SENDER_X, y: TOP_Y + rowIdx * LAYER_GAP_Y },
        draggable: false,
        data: {
          layer,
          side: 'sender',
          stepIndex,
          protocolLabel: snap.protocolLabel,
          pduName: snap.pduName,
          byteLength: snap.bytes.length,
          addedHeaderBytes: snap.addedHeaderBytes,
          addedTrailerBytes: snap.addedTrailerBytes,
          isCurrent: currentStep === stepIndex,
          isVisited: currentStep > stepIndex,
          isSelected: selectedKind === 'node' && selectedId === id,
          onSelect: selectNode,
        },
      };
    });

    const receiverNodes: LayerFlowNode[] = LAYER_ORDER.map((layer, rowIdx) => {
      const stepIndex = 13 - rowIdx; // L1=7, L2=8, ..., L7=13
      const id = `receiver-${layer}`;
      const snap = packetData.layers[layer];
      return {
        id,
        type: 'layerNode',
        position: { x: RECEIVER_X, y: TOP_Y + rowIdx * LAYER_GAP_Y },
        draggable: false,
        data: {
          layer,
          side: 'receiver',
          stepIndex,
          protocolLabel: snap.protocolLabel,
          pduName: snap.pduName,
          byteLength: snap.bytes.length,
          addedHeaderBytes: snap.addedHeaderBytes,
          addedTrailerBytes: snap.addedTrailerBytes,
          isCurrent: currentStep === stepIndex,
          isVisited: currentStep > stepIndex,
          isSelected: selectedKind === 'node' && selectedId === id,
          onSelect: selectNode,
        },
      };
    });

    return [...headerNodes, ...senderNodes, ...receiverNodes];
  }, [packetData, currentStep, selectedKind, selectedId, selectNode]);

  const edges = useMemo<PacketFlowEdge[]>(() => {
    return EDGE_DEFINITIONS.map((def) => {
      const edgeMeta = packetData.edgeSnapshots[def.id];
      const isTraversed = currentStep >= def.stepTo;
      const isActive =
        currentStep === def.stepTo ||
        (isPlaying && currentStep === 0 && def.stepTo === 1);

      return {
        id: def.id,
        type: 'packetEdge',
        source: def.source,
        target: def.target,
        sourceHandle: def.sourceHandle,
        targetHandle: def.targetHandle,
        data: {
          layer: edgeMeta.layer,
          label: edgeMeta.label,
          isWire: def.isWire,
          isActive,
          isTraversed,
          isSelected: selectedKind === 'edge' && selectedId === def.id,
          onSelect: selectEdge,
        },
      };
    });
  }, [packetData, currentStep, isPlaying, selectedKind, selectedId, selectEdge]);

  return (
    <div className="relative h-full w-full bg-slate-950">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodeClick={(_event, node) => {
          if (node.type === 'layerNode') {
            selectNode(node.id);
          }
        }}
        onEdgeClick={(_event, edge) => {
          selectEdge(edge.id);
        }}
        fitView
        fitViewOptions={{ padding: 0.14 }}
        minZoom={0.45}
        maxZoom={1.6}
        nodesDraggable={false}
        nodesConnectable={false}
        proOptions={{ hideAttribution: true }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          color="#1e293b"
          gap={20}
          size={1.5}
        />
        <Controls showInteractive={false} />

        {/* Top-center subtle hint */}
        <Panel position="top-center">
          <div className="flex items-center gap-2 rounded-full border border-slate-800 bg-slate-900/90 px-3 py-1 text-[11px] text-slate-400 shadow-lg backdrop-blur">
            <Cable className="h-3.5 w-3.5 text-cyan-400" />
            <span>
              Click bất kỳ <strong className="text-slate-200">tầng OSI</strong> hoặc{' '}
              <strong className="text-slate-200">cạnh truyền</strong> nào để soi Hex Dump &amp; Dissection Tree
            </span>
          </div>
        </Panel>

        {/* Bottom-center interactive Step Timeline HUD */}
        <Panel position="bottom-center" className="w-[min(680px,92%)]">
          <div className="rounded-xl border border-slate-800 bg-slate-900/95 px-4 py-2.5 shadow-2xl backdrop-blur">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="shrink-0 rounded-md px-2 py-0.5 font-mono text-[11px] font-bold"
                  style={{
                    backgroundColor: activeLayerTheme.bgTint,
                    color: activeLayerTheme.color,
                    border: `1px solid ${activeLayerTheme.borderTint}`,
                  }}
                >
                  Bước {currentStep + 1}/{packetData.steps.length}
                </span>
                <span className="truncate text-xs font-semibold text-slate-100">
                  {activeStepObj.title}
                </span>
                <span className="hidden sm:inline text-slate-600">—</span>
                <span className="hidden sm:inline truncate text-xs text-slate-400">
                  {activeStepObj.actionLabel}
                </span>
              </div>
              <span className="shrink-0 font-mono text-[11px] text-slate-400">
                {activeStepObj.snapshot.bytes.length}B
              </span>
            </div>

            {/* 14 clickable step progress pills */}
            <div className="mt-2 grid grid-cols-14 gap-1">
              {packetData.steps.map((step) => {
                const stTheme = OSI_LAYER_META[step.layer];
                const isDone = step.index < currentStep;
                const isCurr = step.index === currentStep;
                return (
                  <button
                    key={step.index}
                    type="button"
                    onClick={() => jumpToStep(step.index)}
                    title={`Bước ${step.index + 1}: ${step.title}`}
                    className="group relative flex flex-col items-center gap-1 py-0.5 cursor-pointer"
                  >
                    <div
                      className="h-1.5 w-full rounded-full transition-all"
                      style={{
                        backgroundColor:
                          isCurr || isDone ? stTheme.color : '#1e293b',
                        opacity: isCurr ? 1 : isDone ? 0.65 : 1,
                        transform: isCurr ? 'scaleY(1.4)' : undefined,
                      }}
                    />
                    <span
                      className={`font-mono text-[9px] leading-none ${
                        isCurr
                          ? 'font-bold text-slate-100'
                          : 'text-slate-500 group-hover:text-slate-300'
                      }`}
                    >
                      {step.side === 'sender' ? 'S' : 'R'}
                      {step.layer}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </Panel>
      </ReactFlow>
    </div>
  );
}
