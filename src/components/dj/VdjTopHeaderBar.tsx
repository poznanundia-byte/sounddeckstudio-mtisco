import { useEffect, useState } from 'react';
import {
  Box,
  Cpu,
  Radio,
  Settings,
  Volume2,
  ExternalLink,
  Disc3,
  Clock,
} from 'lucide-react';
import type { VdjLayoutMode } from '../../audio/virtualDjEngine';

interface VdjTopHeaderBarProps {
  userLabel: string;
  layoutMode: VdjLayoutMode;
  sandboxMode: boolean;
  masterVu: number; // 0..1
  beatPhaseA: number; // 0..3 beat within bar
  beatPhaseB: number; // 0..3 beat within bar
  deckAPlaying: boolean;
  deckBPlaying: boolean;
  recordingMix: boolean;
  broadcasting: boolean;
  quantizeEnabled: boolean;
  onChangeLayout: (mode: VdjLayoutMode) => void;
  onToggleSandbox: () => void;
  onToggleQuantize: () => void;
  onOpenSettings: () => void;
}

const LAYOUT_OPTIONS: { id: VdjLayoutMode; label: string }[] = [
  { id: 'PRO', label: 'PRO' },
  { id: 'STEMS 2.0', label: 'STEMS 2.0' },
  { id: 'PERFORMANCE', label: 'PERFORMANCE' },
  { id: 'ESSENTIALS', label: 'ESSENTIALS' },
  { id: 'STARTER', label: 'STARTER' },
];

export function VdjTopHeaderBar({
  userLabel,
  layoutMode,
  sandboxMode,
  masterVu,
  beatPhaseA,
  beatPhaseB,
  deckAPlaying,
  deckBPlaying,
  recordingMix,
  broadcasting,
  quantizeEnabled,
  onChangeLayout,
  onToggleSandbox,
  onToggleQuantize,
  onOpenSettings,
}: VdjTopHeaderBarProps) {
  const [clockStr, setClockStr] = useState(() => {
    const d = new Date();
    return d.toTimeString().slice(0, 8);
  });
  const [cpuPct, setCpuPct] = useState(14);

  useEffect(() => {
    const id = window.setInterval(() => {
      const now = new Date();
      setClockStr(now.toTimeString().slice(0, 8));
      const base = (deckAPlaying ? 18 : 6) + (deckBPlaying ? 17 : 0) + (sandboxMode ? 7 : 0);
      setCpuPct(Math.min(82, base + ((now.getSeconds() * 3) % 7)));
    }, 1000);
    return () => window.clearInterval(id);
  }, [deckAPlaying, deckBPlaying, sandboxMode]);

  const masterSegments = 12;
  const activeMasterSegs = Math.round(Math.min(1, masterVu * 1.2) * masterSegments);

  return (
    <div className="w-full bg-[#1C1D20] border border-[#2C2E33] rounded-t-xl px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 select-none">
      {/* Left Cluster: VirtualDJ Logo, User Pill, Layout Switcher, Sandbox Mode */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5 pr-2 border-r border-[#31333A]">
          <Disc3 className="w-4 h-4 text-red-500 animate-[spin_10s_linear_infinite]" />
          <span className="font-display font-black tracking-tight text-sm leading-none">
            <span className="text-slate-100">VIRTUAL</span>
            <span className="text-red-500">DJ</span>
          </span>
        </div>

        <div
          className="px-2 py-1 rounded bg-[#27282D] border border-[#383A42] text-[10px] font-mono text-slate-300 max-w-[140px] truncate"
          title={userLabel}
        >
          {userLabel}
        </div>

        <label className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400">
          <span>LAYOUT</span>
          <select
            value={layoutMode}
            onChange={(e) => onChangeLayout(e.target.value as VdjLayoutMode)}
            aria-label="VirtualDJ workspace layout"
            className="px-2 py-1 rounded bg-[#27282D] border border-[#383A42] text-[11px] font-semibold text-slate-100 focus:outline-none focus:border-cyan-400 cursor-pointer"
          >
            {LAYOUT_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={onToggleSandbox}
          className={`px-2 py-1 rounded border text-[10px] font-mono font-semibold flex items-center gap-1 transition-colors ${
            sandboxMode
              ? 'bg-amber-500/20 border-amber-400 text-amber-300'
              : 'bg-[#27282D] border-[#383A42] text-slate-300 hover:text-white'
          }`}
          title="Sandbox Mode: preview transitions in headphones without the live crowd hearing"
        >
          <Box className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{sandboxMode ? 'SANDBOX ON' : 'SANDBOX'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleQuantize}
          className={`px-2 py-1 rounded border text-[10px] font-mono font-bold transition-colors ${
            quantizeEnabled
              ? 'bg-cyan-500/20 border-cyan-500/60 text-cyan-300'
              : 'bg-[#27282D] border-[#383A42] text-slate-400'
          }`}
          title="Snap HotCues & Loops directly to Beatgrid"
        >
          Q: {quantizeEnabled ? 'ON' : 'OFF'}
        </button>
      </div>

      {/* Center Beat Phase Matrix (8 LEDs directly matching Screenshot 1 top bar) */}
      <div className="hidden md:flex flex-col items-center gap-1 px-4">
        <div className="grid grid-cols-4 gap-1">
          {[0, 1, 2, 3].map((idx) => (
            <span
              key={`a-${idx}`}
              className={`w-5 h-1.5 rounded-sm transition-colors ${
                deckAPlaying && beatPhaseA === idx
                  ? 'bg-cyan-400 shadow-[0_0_6px_rgba(34,211,238,0.85)]'
                  : 'bg-[#32343B]'
              }`}
            />
          ))}
        </div>
        <div className="grid grid-cols-4 gap-1">
          {[0, 1, 2, 3].map((idx) => (
            <span
              key={`b-${idx}`}
              className={`w-5 h-1.5 rounded-sm transition-colors ${
                deckBPlaying && beatPhaseB === idx
                  ? 'bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.85)]'
                  : 'bg-[#32343B]'
              }`}
            />
          ))}
        </div>
      </div>

      {/* Right Cluster: Broadcast/REC badges, MASTER LED meter, CPU, Live Clock, Settings */}
      <div className="flex flex-wrap items-center gap-2">
        {(recordingMix || broadcasting) && (
          <div className="flex items-center gap-1 px-2 py-0.5 rounded bg-red-600/25 border border-red-500 text-[10px] font-mono text-red-200 animate-pulse">
            <Radio className="w-3 h-3" />
            <span>{broadcasting ? 'ON AIR' : 'REC'}</span>
          </div>
        )}

        <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-[#141518] border border-[#2C2E33] text-[10px] font-mono">
          <Volume2 className="w-3 h-3 text-slate-400" />
          <span className="text-slate-400">MASTER</span>
          <div className="flex items-center gap-[2px]">
            {Array.from({ length: masterSegments }).map((_, i) => {
              const lit = i < activeMasterSegs;
              const segColor =
                i >= 10 ? 'bg-red-500' : i >= 7 ? 'bg-amber-400' : 'bg-emerald-400';
              return (
                <span
                  key={i}
                  className={`w-1.5 h-2.5 rounded-[1px] ${lit ? segColor : 'bg-[#2C2E33]'}`}
                />
              );
            })}
          </div>
        </div>

        <div className="hidden sm:flex items-center gap-1.5 px-2 py-1 rounded bg-[#141518] border border-[#2C2E33] text-[10px] font-mono text-slate-300">
          <Cpu className="w-3 h-3 text-slate-400" />
          <span>CPU</span>
          <div className="w-10 h-1.5 bg-[#2A2C32] rounded-sm overflow-hidden">
            <div
              className={`h-full transition-all ${cpuPct > 70 ? 'bg-amber-400' : 'bg-cyan-400'}`}
              style={{ width: `${cpuPct}%` }}
            />
          </div>
        </div>

        <div className="flex items-center gap-1 px-2 py-1 rounded bg-[#141518] border border-[#2C2E33] text-[11px] font-mono text-slate-200 tabular-nums">
          <Clock className="w-3 h-3 text-slate-400" />
          <span>{clockStr}</span>
        </div>

        <a
          href="https://www.virtualdj.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="px-2 py-1 rounded bg-[#27282D] hover:bg-[#33353D] border border-[#383A42] text-[10px] font-mono text-cyan-300 flex items-center gap-1"
          title="Visit VirtualDJ.com"
        >
          <span className="hidden lg:inline">VDJ</span>
          <ExternalLink className="w-3 h-3" />
        </a>

        <button
          type="button"
          onClick={onOpenSettings}
          className="p-1.5 rounded bg-[#27282D] hover:bg-[#33353D] border border-[#383A42] text-slate-300 hover:text-white"
          title="Audio & Performance Settings"
          aria-label="VirtualDJ settings"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
