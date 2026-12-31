import { useEffect } from 'react';
import {
  Gauge,
  Layers,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipBack,
  StepForward,
} from 'lucide-react';
import { type ProtocolType } from './core/protocols';
import { HexInspector } from './components/HexInspector';
import { OsiCanvas } from './components/OsiCanvas';
import { useSimStore } from './store/useSimStore';

const PROTOCOL_OPTIONS: {
  id: ProtocolType;
  label: string;
  hint: string;
}[] = [
  { id: 'TCP', label: 'HTTP / TCP', hint: 'Port 80 • 20B TCP Header' },
  { id: 'TLS', label: 'HTTPS / TLS', hint: 'Port 443 • L6 TLS 1.3 Cipher' },
  { id: 'UDP', label: 'DNS / UDP', hint: 'Port 53 • 8B UDP Header' },
];

const SPEED_OPTIONS: { label: string; ms: number }[] = [
  { label: '0.5×', ms: 1600 },
  { label: '1×', ms: 950 },
  { label: '2×', ms: 480 },
];

function App() {
  const payload = useSimStore((s) => s.payload);
  const protocol = useSimStore((s) => s.protocol);
  const packetData = useSimStore((s) => s.packetData);
  const isPlaying = useSimStore((s) => s.isPlaying);
  const speedMs = useSimStore((s) => s.speedMs);
  const currentStep = useSimStore((s) => s.currentStep);

  const setPayload = useSimStore((s) => s.setPayload);
  const setProtocol = useSimStore((s) => s.setProtocol);
  const togglePlay = useSimStore((s) => s.togglePlay);
  const stepForward = useSimStore((s) => s.stepForward);
  const stepBackward = useSimStore((s) => s.stepBackward);
  const reset = useSimStore((s) => s.reset);
  const setSpeedMs = useSimStore((s) => s.setSpeedMs);

  // Auto-advance simulation while playing
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      useSimStore.getState().stepForward();
    }, speedMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, speedMs]);

  const maxStep = packetData.steps.length - 1;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      {/* Top Header & Simulation Controls */}
      <header className="shrink-0 border-b border-slate-800 bg-slate-900/90 px-4 py-2.5 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* App Brand */}
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 shadow-lg shadow-sky-500/20">
              <Layers className="h-5 w-5 text-white" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight text-slate-100">
                OSI 7-Layer Simulator
              </h1>
              <div className="flex items-center gap-2 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1 font-mono text-emerald-400">
                  <ShieldCheck className="h-3 w-3" />
                  CRC-32 {packetData.crc32Hex}
                </span>
                <span className="hidden md:inline text-slate-600">•</span>
                <span className="hidden md:inline font-mono text-amber-400">
                  IPv4 {packetData.ipv4ChecksumHex}
                </span>
                <span className="hidden lg:inline text-slate-600">•</span>
                <span className="hidden lg:inline font-mono text-orange-400">
                  {protocol === 'UDP' ? 'UDP' : 'TCP'} {packetData.l4ChecksumHex}
                </span>
              </div>
            </div>
          </div>

          {/* Payload Input & Protocol Switcher */}
          <div className="flex flex-1 flex-wrap items-center justify-center gap-2.5 max-w-2xl">
            <div className="flex min-w-[210px] flex-1 items-center rounded-lg border border-slate-700/90 bg-slate-950 px-2.5 py-1.5 focus-within:border-sky-500">
              <span className="mr-2 shrink-0 font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Payload
              </span>
              <input
                type="text"
                value={payload}
                onChange={(e) => setPayload(e.target.value)}
                placeholder="Nhập dữ liệu gửi đi..."
                maxLength={120}
                className="w-full bg-transparent text-xs text-slate-100 placeholder-slate-500 outline-none"
              />
            </div>

            {/* Protocol Selector */}
            <div className="flex items-center rounded-lg border border-slate-800 bg-slate-950 p-0.5">
              {PROTOCOL_OPTIONS.map((opt) => {
                const active = protocol === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setProtocol(opt.id)}
                    title={opt.hint}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-sky-500 text-slate-950 font-semibold shadow'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Playback Controls */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={stepBackward}
              disabled={currentStep <= 0}
              title="Lùi 1 bước (Step Backward)"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <SkipBack className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition cursor-pointer ${
                isPlaying
                  ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                  : 'bg-sky-500 text-slate-950 hover:bg-sky-400'
              }`}
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  {currentStep >= maxStep ? 'Replay' : 'Play'}
                </>
              )}
            </button>

            <button
              type="button"
              onClick={stepForward}
              disabled={currentStep >= maxStep}
              title="Tiến 1 bước (Step Forward)"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <StepForward className="h-3.5 w-3.5" />
              Step
            </button>

            <button
              type="button"
              onClick={reset}
              title="Đặt lại về Bước 1 (Reset)"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-300 transition hover:bg-slate-700 hover:text-white cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>

            {/* Speed selector */}
            <div
              className="ml-1 hidden sm:flex items-center gap-0.5 rounded-lg border border-slate-800 bg-slate-950 p-0.5"
              title="Tốc độ mô phỏng"
            >
              <Gauge className="mx-1 h-3.5 w-3.5 text-slate-500" />
              {SPEED_OPTIONS.map((sp) => (
                <button
                  key={sp.label}
                  type="button"
                  onClick={() => setSpeedMs(sp.ms)}
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] transition cursor-pointer ${
                    speedMs === sp.ms
                      ? 'bg-slate-700 font-semibold text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sp.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      {/* Main Split Workspace: Canvas + Hex/Dissection Inspector */}
      <main className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="min-h-[360px] flex-1 min-w-0">
          <OsiCanvas />
        </div>
        <div className="h-[46vh] w-full shrink-0 lg:h-full lg:w-[470px] xl:w-[530px]">
          <HexInspector />
        </div>
      </main>
    </div>
  );
}

export default App;
