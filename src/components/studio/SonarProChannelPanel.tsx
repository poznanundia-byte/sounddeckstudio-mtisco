import { useEffect, useRef } from 'react';
import { Power, RotateCcw, Sliders } from 'lucide-react';
import type { ProChannelStripState, StudioTrack } from '../../types/studioPro';
import {
  PRO_CHANNEL_PRESETS,
  createDefaultProChannelState,
} from '../../audio/proChannelStrip';
import { RotaryKnob } from './RotaryKnob';

interface SonarProChannelPanelProps {
  track: StudioTrack | null;
  isPlaying: boolean;
  onUpdateProChannel: (next: ProChannelStripState) => void;
  onApplyPresetLabel?: (label: string) => void;
}

export function SonarProChannelPanel({
  track,
  isPlaying,
  onUpdateProChannel,
  onApplyPresetLabel,
}: SonarProChannelPanelProps) {
  const eqCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pc = track?.proChannel ?? createDefaultProChannelState();

  const patchPc = (partial: Partial<ProChannelStripState>) => {
    onUpdateProChannel({ ...pc, ...partial });
  };

  // Render live 4-band Parametric EQ + HP/LP frequency response curve on Canvas
  useEffect(() => {
    const canvas = eqCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle studio grid
    ctx.fillStyle = '#090B10';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    // 0dB center line
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    // Frequency vertical ticks (50, 200, 1k, 5k, 12k)
    [50, 200, 1000, 5000, 12000].forEach((hz) => {
      const normX = (Math.log10(hz) - Math.log10(20)) / (Math.log10(20000) - Math.log10(20));
      const x = normX * w;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    });

    const calcDbAtHz = (hz: number) => {
      if (pc.bypass || !pc.eqEnabled) return 0;
      let db = 0;

      // High-pass roll-off
      if (pc.hpFreqHz > 24 && hz < pc.hpFreqHz * 1.4) {
        const ratio = Math.max(0.05, hz / pc.hpFreqHz);
        if (ratio < 1) db += Math.max(-24, 18 * Math.log10(ratio));
      }
      // Low-pass roll-off
      if (pc.lpFreqHz < 19500 && hz > pc.lpFreqHz * 0.7) {
        const ratio = pc.lpFreqHz / Math.max(20, hz);
        if (ratio < 1) db += Math.max(-24, 18 * Math.log10(ratio));
      }
      // Low shelf
      const lowLog = Math.log2(hz / Math.max(20, pc.lowFreqHz));
      db += pc.lowGainDb / (1 + Math.exp(lowLog * 2.2));
      // Low-mid bell
      const lmLog = Math.log2(hz / Math.max(40, pc.lowMidFreqHz));
      db += pc.lowMidGainDb * Math.exp(-lmLog * lmLog * 1.9);
      // Hi-mid bell
      const hmLog = Math.log2(hz / Math.max(200, pc.hiMidFreqHz));
      db += pc.hiMidGainDb * Math.exp(-hmLog * hmLog * 1.9);
      // High shelf + Gloss air
      const hiLog = Math.log2(hz / Math.max(1000, pc.highFreqHz));
      const highBoost = pc.highGainDb + (pc.glossEnabled ? 2.5 : 0);
      db += highBoost / (1 + Math.exp(-hiLog * 2.2));

      return Math.max(-18, Math.min(18, db));
    };

    // Draw filled curve
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    for (let x = 0; x <= w; x += 2) {
      const logHz = Math.log10(20) + (x / w) * (Math.log10(20000) - Math.log10(20));
      const hz = Math.pow(10, logHz);
      const db = calcDbAtHz(hz);
      const y = h / 2 - (db / 18) * (h * 0.42);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h / 2);
    ctx.closePath();
    ctx.fillStyle = pc.bypass || !pc.eqEnabled ? 'rgba(100, 116, 139, 0.14)' : 'rgba(245, 158, 11, 0.22)';
    ctx.fill();

    // Draw crisp curve stroke
    ctx.beginPath();
    for (let x = 0; x <= w; x += 2) {
      const logHz = Math.log10(20) + (x / w) * (Math.log10(20000) - Math.log10(20));
      const hz = Math.pow(10, logHz);
      const db = calcDbAtHz(hz);
      const y = h / 2 - (db / 18) * (h * 0.42);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = pc.bypass || !pc.eqEnabled ? '#64748B' : '#F59E0B';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Band control dots
    const bands = [
      { hz: pc.lowFreqHz, db: pc.lowGainDb, color: '#EF4444' },
      { hz: pc.lowMidFreqHz, db: pc.lowMidGainDb, color: '#F59E0B' },
      { hz: pc.hiMidFreqHz, db: pc.hiMidGainDb, color: '#10B981' },
      { hz: pc.highFreqHz, db: pc.highGainDb + (pc.glossEnabled ? 2.5 : 0), color: '#38BDF8' },
    ];
    bands.forEach((b) => {
      const nx = (Math.log10(Math.max(20, b.hz)) - Math.log10(20)) / (Math.log10(20000) - Math.log10(20));
      const bx = nx * w;
      const by = h / 2 - (Math.max(-18, Math.min(18, b.db)) / 18) * (h * 0.42);
      ctx.beginPath();
      ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = b.color;
      ctx.fill();
    });
  }, [pc]);

  // Compute responsive analog VU needle angle (-42deg idle -> dynamic deflection during play or compression)
  const vuDeflectionDeg =
    !pc.pc2aEnabled || pc.bypass
      ? -44
      : isPlaying
      ? Math.min(34, -22 + (pc.pc2aPeakRed * 0.45) + (pc.pc2aGain * 0.14))
      : Math.min(12, -38 + pc.pc2aPeakRed * 0.25);

  const limiterGrPct =
    !pc.limiterEnabled || pc.bypass
      ? 0
      : isPlaying
      ? Math.min(92, Math.max(12, (Math.abs(pc.limiterThreshDb) / 16) * 75))
      : 4;

  const tapeVuAngle =
    !pc.tapeEnabled || pc.bypass
      ? -38
      : isPlaying
      ? Math.min(30, -20 + pc.tapeDrive * 0.48)
      : -32 + pc.tapeDrive * 0.12;

  return (
    <aside className="w-full xl:w-[238px] shrink-0 rounded-xl bg-[#0D1017] border border-slate-800/90 flex flex-col overflow-hidden select-none">
      {/* ProChannel Header */}
      <div className="px-3 py-2.5 bg-[#121620] border-b border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Sliders className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-xs font-bold tracking-tight text-slate-100 truncate">
              ProChannel
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => patchPc({ bypass: !pc.bypass })}
              className={`px-2 py-0.5 rounded text-[10px] font-mono border flex items-center gap-1 ${
                !pc.bypass
                  ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                  : 'bg-[#090B10] border-slate-700 text-slate-500'
              }`}
              title="Toggle ProChannel Strip Active/Bypass"
            >
              <Power className="w-2.5 h-2.5" />
              <span>{pc.bypass ? 'Off' : 'Active'}</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateProChannel(createDefaultProChannelState())}
              className="p-1 rounded bg-[#090B10] border border-slate-800 text-slate-400 hover:text-slate-100"
              title="Reset ProChannel Strip"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-1.5 text-[11px]">
          <span className="font-mono text-slate-400 truncate">
            {track ? track.name : 'No Track'}
          </span>
        </div>

        <select
          aria-label="ProChannel Preset"
          defaultValue=""
          onChange={(e) => {
            const preset = PRO_CHANNEL_PRESETS[e.target.value];
            if (preset) {
              onUpdateProChannel({ ...createDefaultProChannelState(), ...preset.patch });
              onApplyPresetLabel?.(preset.label);
            }
          }}
          className="w-full px-2 py-1 rounded bg-[#090B10] border border-slate-800 text-[11px] text-slate-200 focus:outline-none focus:border-amber-500"
        >
          <option value="" disabled>
            Load Channel Preset...
          </option>
          {Object.entries(PRO_CHANNEL_PRESETS).map(([key, item]) => (
            <option key={key} value={key}>
              {item.label} · {item.personaHint}
            </option>
          ))}
        </select>
      </div>

      {/* Module 1: QuadCurve 4-Band EQ */}
      <div className="p-2.5 border-b border-slate-800/80 space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-slate-200">QuadCurve EQ</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => patchPc({ glossEnabled: !pc.glossEnabled })}
              className={`px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                pc.glossEnabled
                  ? 'bg-sky-500/20 border-sky-500/40 text-sky-300'
                  : 'bg-[#090B10] border-slate-800 text-slate-500'
              }`}
              title="Engage analog high-frequency Silk/Gloss air shelf"
            >
              Gloss
            </button>
            <button
              type="button"
              onClick={() => patchPc({ eqEnabled: !pc.eqEnabled })}
              className={`w-5 h-5 rounded flex items-center justify-center border ${
                pc.eqEnabled
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                  : 'bg-[#090B10] border-slate-800 text-slate-600'
              }`}
              title="Toggle QuadCurve EQ"
            >
              <Power className="w-2.5 h-2.5" />
            </button>
          </div>
        </div>

        <canvas
          ref={eqCanvasRef}
          width={214}
          height={68}
          className="w-full h-[68px] rounded border border-slate-800/90"
        />

        {/* 4-Band Gain Knobs */}
        <div className="grid grid-cols-4 gap-1 pt-0.5">
          <RotaryKnob
            label="Low"
            value={pc.lowGainDb}
            min={-15}
            max={15}
            step={0.5}
            defaultValue={0}
            size={36}
            accentColor="#EF4444"
            unit="dB"
            disabled={pc.bypass || !pc.eqEnabled}
            onChange={(v) => patchPc({ lowGainDb: v })}
          />
          <RotaryKnob
            label="LowMid"
            value={pc.lowMidGainDb}
            min={-15}
            max={15}
            step={0.5}
            defaultValue={0}
            size={36}
            accentColor="#F59E0B"
            unit="dB"
            disabled={pc.bypass || !pc.eqEnabled}
            onChange={(v) => patchPc({ lowMidGainDb: v })}
          />
          <RotaryKnob
            label="HiMid"
            value={pc.hiMidGainDb}
            min={-15}
            max={15}
            step={0.5}
            defaultValue={0}
            size={36}
            accentColor="#10B981"
            unit="dB"
            disabled={pc.bypass || !pc.eqEnabled}
            onChange={(v) => patchPc({ hiMidGainDb: v })}
          />
          <RotaryKnob
            label="High"
            value={pc.highGainDb}
            min={-15}
            max={15}
            step={0.5}
            defaultValue={0}
            size={36}
            accentColor="#38BDF8"
            unit="dB"
            disabled={pc.bypass || !pc.eqEnabled}
            onChange={(v) => patchPc({ highGainDb: v })}
          />
        </div>

        {/* High-Pass & Low-Pass Filter Knobs */}
        <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-800/60">
          <RotaryKnob
            label="HP Cut"
            value={pc.hpFreqHz}
            min={20}
            max={350}
            step={5}
            defaultValue={30}
            size={34}
            accentColor="#94A3B8"
            unit="Hz"
            disabled={pc.bypass || !pc.eqEnabled}
            onChange={(v) => patchPc({ hpFreqHz: v })}
          />
          <RotaryKnob
            label="LP Cut"
            value={pc.lpFreqHz}
            min={2500}
            max={20000}
            step={250}
            defaultValue={18500}
            size={34}
            accentColor="#94A3B8"
            formatValue={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${v}`)}
            disabled={pc.bypass || !pc.eqEnabled}
            onChange={(v) => patchPc({ lpFreqHz: v })}
          />
        </div>
      </div>

      {/* Module 2: Brickwall Limiter */}
      <div className="p-2.5 border-b border-slate-800/80 space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-slate-200">Limiter</span>
          <button
            type="button"
            onClick={() => patchPc({ limiterEnabled: !pc.limiterEnabled })}
            className={`w-5 h-5 rounded flex items-center justify-center border ${
              pc.limiterEnabled
                ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                : 'bg-[#090B10] border-slate-800 text-slate-600'
            }`}
            title="Toggle Brickwall Limiter"
          >
            <Power className="w-2.5 h-2.5" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 bg-[#090B10] rounded-lg p-2 border border-slate-800/70">
          <RotaryKnob
            label="Thresh"
            value={pc.limiterThreshDb}
            min={-18}
            max={0}
            step={0.5}
            defaultValue={-3}
            size={38}
            accentColor="#F59E0B"
            unit="dB"
            disabled={pc.bypass || !pc.limiterEnabled}
            onChange={(v) => patchPc({ limiterThreshDb: v })}
          />

          {/* Dual vertical LED peak / GR bar */}
          <div className="flex items-center gap-1.5 h-12 px-2">
            <div className="w-2 h-full rounded-sm bg-slate-900 border border-slate-800 overflow-hidden flex flex-col justify-end">
              <div
                className="w-full bg-gradient-to-t from-emerald-500 via-amber-400 to-red-500 transition-all duration-150"
                style={{ height: `${pc.limiterEnabled && !pc.bypass ? Math.min(95, 22 + limiterGrPct * 0.7) : 0}%` }}
              />
            </div>
            <div className="w-2 h-full rounded-sm bg-slate-900 border border-slate-800 overflow-hidden flex flex-col justify-start">
              <div
                className="w-full bg-amber-400 transition-all duration-150"
                style={{ height: `${limiterGrPct}%` }}
              />
            </div>
          </div>

          <RotaryKnob
            label="Ceiling"
            value={pc.limiterCeilingDb}
            min={-6}
            max={-0.1}
            step={0.1}
            defaultValue={-0.5}
            size={38}
            accentColor="#38BDF8"
            unit="dB"
            disabled={pc.bypass || !pc.limiterEnabled}
            onChange={(v) => patchPc({ limiterCeilingDb: v })}
          />
        </div>
      </div>

      {/* Module 3: PC2A Optical Tube Leveler with Vintage VU Needle */}
      <div className="p-2.5 border-b border-slate-800/80 space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-slate-200">PC2A Leveler</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => patchPc({ pc2aLimitMode: !pc.pc2aLimitMode })}
              className={`px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                pc.pc2aLimitMode
                  ? 'bg-red-500/20 border-red-500/40 text-red-300'
                  : 'bg-[#090B10] border-slate-800 text-slate-400'
              }`}
              title="Switch between smooth Compress and tight Limit"
            >
              {pc.pc2aLimitMode ? 'Limit' : 'Comp'}
            </button>
            <button
              type="button"
              onClick={() => patchPc({ pc2aEnabled: !pc.pc2aEnabled })}
              className={`w-5 h-5 rounded flex items-center justify-center border ${
                pc.pc2aEnabled
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                  : 'bg-[#090B10] border-slate-800 text-slate-600'
              }`}
              title="Toggle PC2A Leveler"
            >
              <Power className="w-2.5 h-2.5" />
            </button>
          </div>
        </div>

        {/* Classic Cream/Amber Analog VU Meter */}
        <div className="rounded-lg bg-gradient-to-b from-[#E7D8B6] to-[#C8B488] border border-amber-900/50 p-1.5 shadow-inner">
          <svg viewBox="0 0 180 62" className="w-full h-12 overflow-hidden">
            <path
              d="M 22 52 A 74 74 0 0 1 158 52"
              fill="none"
              stroke="#453219"
              strokeWidth="1.4"
            />
            <path
              d="M 118 23 A 74 74 0 0 1 158 52"
              fill="none"
              stroke="#B91C1C"
              strokeWidth="2.5"
            />
            <text x="34" y="42" fontSize="8" fill="#453219" fontFamily="monospace">-20</text>
            <text x="72" y="25" fontSize="8" fill="#453219" fontFamily="monospace">-3</text>
            <text x="108" y="24" fontSize="8" fill="#B91C1C" fontFamily="monospace">0</text>
            <text x="136" y="39" fontSize="8" fill="#B91C1C" fontFamily="monospace">+3</text>
            <text x="82" y="45" fontSize="7" fill="#574122" fontWeight="bold">VU</text>
            <g transform={`translate(90, 62) rotate(${vuDeflectionDeg})`}>
              <line x1="0" y1="0" x2="0" y2="-48" stroke="#18181B" strokeWidth="1.6" />
            </g>
            <circle cx="90" cy="58" r="5" fill="#18181B" />
          </svg>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <RotaryKnob
            label="Gain"
            value={pc.pc2aGain}
            min={0}
            max={100}
            step={1}
            defaultValue={52}
            size={38}
            accentColor="#E2E8F0"
            disabled={pc.bypass || !pc.pc2aEnabled}
            onChange={(v) => patchPc({ pc2aGain: v })}
          />
          <RotaryKnob
            label="Peak Red"
            value={pc.pc2aPeakRed}
            min={0}
            max={100}
            step={1}
            defaultValue={28}
            size={38}
            accentColor="#F59E0B"
            disabled={pc.bypass || !pc.pc2aEnabled}
            onChange={(v) => patchPc({ pc2aPeakRed: v })}
          />
        </div>
      </div>

      {/* Module 4: Console Tape Saturation */}
      <div className="p-2.5 space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-slate-200">Tape Emulator</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => patchPc({ tapeSpeedIps: pc.tapeSpeedIps === 15 ? 7.5 : 15 })}
              className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-[#090B10] border border-slate-800 text-slate-300"
              title="Toggle 15 IPS (Bright/Clean) vs 7.5 IPS (Warm/Thick)"
            >
              {pc.tapeSpeedIps} IPS
            </button>
            <button
              type="button"
              onClick={() => patchPc({ tapeEnabled: !pc.tapeEnabled })}
              className={`w-5 h-5 rounded flex items-center justify-center border ${
                pc.tapeEnabled
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                  : 'bg-[#090B10] border-slate-800 text-slate-600'
              }`}
              title="Toggle Tape Saturation"
            >
              <Power className="w-2.5 h-2.5" />
            </button>
          </div>
        </div>

        {/* Dual Mini Tape VU Windows */}
        <div className="grid grid-cols-2 gap-1.5">
          {['L', 'R'].map((ch) => (
            <div
              key={ch}
              className="rounded bg-[#DFD4BC] border border-slate-700 p-1 relative overflow-hidden"
            >
              <svg viewBox="0 0 80 34" className="w-full h-7">
                <path d="M 10 30 A 35 35 0 0 1 70 30" fill="none" stroke="#3F321E" strokeWidth="1.2" />
                <g transform={`translate(40, 34) rotate(${tapeVuAngle})`}>
                  <line x1="0" y1="0" x2="0" y2="-26" stroke="#18181B" strokeWidth="1.4" />
                </g>
                <text x="6" y="12" fontSize="7" fill="#3F321E" fontFamily="monospace">{ch}</text>
              </svg>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <RotaryKnob
            label="Drive"
            value={pc.tapeDrive}
            min={0}
            max={100}
            step={1}
            defaultValue={24}
            size={36}
            accentColor="#F97316"
            unit="%"
            disabled={pc.bypass || !pc.tapeEnabled}
            onChange={(v) => patchPc({ tapeDrive: v })}
          />
          <RotaryKnob
            label="Bias"
            value={pc.tapeBias}
            min={-50}
            max={50}
            step={1}
            defaultValue={0}
            size={36}
            accentColor="#A855F7"
            disabled={pc.bypass || !pc.tapeEnabled}
            onChange={(v) => patchPc({ tapeBias: v })}
          />
        </div>
      </div>
    </aside>
  );
}
