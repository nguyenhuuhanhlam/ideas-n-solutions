import { create } from 'zustand';
import {
  buildOsiSimulation,
  type LayerSnapshot,
  type NodeSide,
  type OsiLayerNumber,
  type PacketBuildResult,
  type ProtocolType,
} from '../core/protocols';

export type SelectionKind = 'node' | 'edge';

export interface InspectionTarget {
  kind: SelectionKind;
  id: string;
  layer: OsiLayerNumber;
  side: NodeSide | 'wire';
  title: string;
  subtitle: string;
  snapshot: LayerSnapshot;
}

export interface SimState {
  payload: string;
  protocol: ProtocolType;
  packetData: PacketBuildResult;

  isPlaying: boolean;
  speedMs: number;
  currentStep: number;

  selectedKind: SelectionKind;
  selectedId: string;

  // Actions
  setPayload: (payload: string) => void;
  setProtocol: (protocol: ProtocolType) => void;
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
  stepForward: () => void;
  stepBackward: () => void;
  jumpToStep: (index: number) => void;
  reset: () => void;
  setSpeedMs: (speedMs: number) => void;
  selectNode: (nodeId: string) => void;
  selectEdge: (edgeId: string) => void;
  getInspectionTarget: () => InspectionTarget;
}

const DEFAULT_PAYLOAD = 'Hello OSI 7 Layers!';
const DEFAULT_PROTOCOL: ProtocolType = 'TCP';
const initialPacketData = buildOsiSimulation(DEFAULT_PAYLOAD, DEFAULT_PROTOCOL);

export function resolveInspectionTarget(
  packetData: PacketBuildResult,
  kind: SelectionKind,
  id: string,
): InspectionTarget {
  if (kind === 'edge') {
    const edgeInfo = packetData.edgeSnapshots[id];
    if (edgeInfo) {
      return {
        kind: 'edge',
        id: edgeInfo.edgeId,
        layer: edgeInfo.layer,
        side: edgeInfo.side,
        title: `Cạnh truyền: ${edgeInfo.label}`,
        subtitle: edgeInfo.subtitle,
        snapshot: edgeInfo.snapshot,
      };
    }
  }

  const matchedStep =
    packetData.steps.find((s) => s.nodeId === id) ?? packetData.steps[0];

  return {
    kind: 'node',
    id: matchedStep.nodeId,
    layer: matchedStep.layer,
    side: matchedStep.side,
    title: matchedStep.title,
    subtitle: matchedStep.actionLabel,
    snapshot: matchedStep.snapshot,
  };
}

export const useSimStore = create<SimState>((set, get) => ({
  payload: DEFAULT_PAYLOAD,
  protocol: DEFAULT_PROTOCOL,
  packetData: initialPacketData,

  isPlaying: false,
  speedMs: 950,
  currentStep: 0,

  selectedKind: 'node',
  selectedId: 'sender-7',

  setPayload: (payload) => {
    const { protocol } = get();
    const packetData = buildOsiSimulation(payload, protocol);
    set({ payload, packetData });
  },

  setProtocol: (protocol) => {
    const { payload } = get();
    const packetData = buildOsiSimulation(payload, protocol);
    set({ protocol, packetData });
  },

  play: () => {
    const { currentStep, packetData } = get();
    // If already at the final step, restart from step 0
    if (currentStep >= packetData.steps.length - 1) {
      set({
        currentStep: 0,
        selectedKind: 'node',
        selectedId: packetData.steps[0].nodeId,
        isPlaying: true,
      });
    } else {
      set({ isPlaying: true });
    }
  },

  pause: () => set({ isPlaying: false }),

  togglePlay: () => {
    const { isPlaying, play, pause } = get();
    if (isPlaying) {
      pause();
    } else {
      play();
    }
  },

  stepForward: () => {
    const { currentStep, packetData } = get();
    const maxStep = packetData.steps.length - 1;
    if (currentStep >= maxStep) {
      set({ isPlaying: false });
      return;
    }
    const nextStep = currentStep + 1;
    const stepObj = packetData.steps[nextStep];
    set({
      currentStep: nextStep,
      selectedKind: 'node',
      selectedId: stepObj.nodeId,
      isPlaying: nextStep >= maxStep ? false : get().isPlaying,
    });
  },

  stepBackward: () => {
    const { currentStep, packetData } = get();
    const prevStep = Math.max(0, currentStep - 1);
    const stepObj = packetData.steps[prevStep];
    set({
      currentStep: prevStep,
      selectedKind: 'node',
      selectedId: stepObj.nodeId,
      isPlaying: false,
    });
  },

  jumpToStep: (index) => {
    const { packetData } = get();
    const clamped = Math.max(0, Math.min(packetData.steps.length - 1, index));
    const stepObj = packetData.steps[clamped];
    set({
      currentStep: clamped,
      selectedKind: 'node',
      selectedId: stepObj.nodeId,
      isPlaying: false,
    });
  },

  reset: () => {
    const { packetData } = get();
    set({
      isPlaying: false,
      currentStep: 0,
      selectedKind: 'node',
      selectedId: packetData.steps[0].nodeId,
    });
  },

  setSpeedMs: (speedMs) => set({ speedMs }),

  selectNode: (nodeId) => {
    set({
      selectedKind: 'node',
      selectedId: nodeId,
    });
  },

  selectEdge: (edgeId) => {
    set({
      selectedKind: 'edge',
      selectedId: edgeId,
    });
  },

  getInspectionTarget: () => {
    const { packetData, selectedKind, selectedId } = get();
    return resolveInspectionTarget(packetData, selectedKind, selectedId);
  },
}));
