import { Headphones, Sliders } from 'lucide-react';
import type { MasterChainState, StudioTrack } from '../../types/studioPro';
import { RotaryKnob } from './RotaryKnob';

interface ConsoleMixerViewProps {
  tracks: StudioTrack[];
  selectedTrackId: string;
  masterChain: MasterChainState;
  isPlaying: boolean;
  onSelectTrack: (trackId: string) => void;
  onUpdateTrack: (trackId: string, updater: (t: StudioTrack) => StudioTrack, recordHistory?: boolean) => void;
  onUpdateMasterChain: (next: MasterChainState) => void;
  onOpenTrackProChannel?: (trackId: string) => void;
}

function gainToDbStr(gain: number): string {
  if (gain <= 0.005) return '-inf';
  const db = 20 * Math.log10(gain);
  return `${db >= 0 ? '+' : ''}${db.toFixed(1)}`;
}

export function ConsoleMixerView({
  tracks,
  selectedTrackId,
  masterChain,
  isPlaying,
  onSelectTrack,
  onUpdateTrack,
  onUpdateMasterChain,
  onOpenTrackProChannel,
}: ConsoleMixerViewProps) {
  return (
    <div className="flex items-stretch gap-2 overflow-x-auto pb-2 select-none">
      {tracks.map((track, idx) => {
        const isSel = selectedTrackId === track.id;
        const activeSignal = isPlaying && !track.muted && track.clips.length > 0;
        const meterHeightPct = activeSignal
          ? Math.min(96, Math.max(18, Math.round(track.volumeGain * 62)))
          : Math.round(track.volumeGain * 8);

        return (
          <div
            key={track.id}
            onClick={() => onSelectTrack(track.id)}
            className={`w-[126px] shrink-0 rounded-xl border flex flex-col justify-between p-2.5 cursor-pointer transition-colors ${
              isSel
                ? 'bg-[#151A26] border-amber-500/50'
                : 'bg-[#090B10] border-slate-800/90 hover:bg-[#10141E]'
            }`}
          >
            {/* Channel Top: Number + Name + FX Indicator */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-mono text-slate-500 tabular-nums">
                  CH {idx + 1}
                </span>
                <span
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: track.color }}
                />
              </div>
              <div className="text-[11px] font-semibold text-slate-100 truncate">
                {track.name}
              </div>

              {/* Mini FX Strip Status */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectTrack(track.id);
                  onOpenTrackProChannel?.(track.id);
                }}
                className="w-full py-1 px-1.5 rounded bg-[#121620] border border-slate-800 text-[9px] font-mono text-amber-300 flex items-center justify-between hover:border-amber-500/40"
              >
                <span className="truncate">
                  {track.proChannel?.eqEnabled !== false ? 'EQ · PC2A' : 'Bypass'}
                </span>
                <Sliders className="w-2.5 h-2.5 shrink-0" />
              </button>

              {/* M / S / R / Monitor Matrix */}
              <div className="grid grid-cols-4 gap-1 font-mono text-[10px]">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateTrack(track.id, (t) => ({ ...t, muted: !t.muted }), false);
                  }}
                  className={`py-1 rounded font-bold ${
                    track.muted ? 'bg-red-500/30 text-red-300' : 'bg-[#141824] text-slate-400'
                  }`}
                >
                  M
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateTrack(track.id, (t) => ({ ...t, solo: !t.solo }), false);
                  }}
                  className={`py-1 rounded font-bold ${
                    track.solo ? 'bg-sky-500 text-slate-950' : 'bg-[#141824] text-slate-400'
                  }`}
                >
                  S
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateTrack(track.id, (t) => ({ ...t, armed: !t.armed }), false);
                  }}
                  className={`py-1 rounded font-bold ${
                    track.armed ? 'bg-red-600 text-white' : 'bg-[#141824] text-slate-400'
                  }`}
                >
                  R
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateTrack(track.id, (t) => ({ ...t, monitorInput: !t.monitorInput }), false);
                  }}
                  className={`py-1 rounded flex items-center justify-center ${
                    track.monitorInput
                      ? 'bg-sky-500/25 text-sky-300'
                      : 'bg-[#141824] text-slate-400'
                  }`}
                >
                  <Headphones className="w-3 h-3" />
                </button>
              </div>
            </div>

            {/* Pan Knob */}
            <div className="py-2 flex justify-center">
              <RotaryKnob
                label="Pan"
                value={Math.round(track.pan * 100)}
                min={-100}
                max={100}
                step={2}
                defaultValue={0}
                size={34}
                accentColor="#38BDF8"
                formatValue={(v) => (v === 0 ? 'C' : v < 0 ? `${Math.abs(v)}L` : `${v}R`)}
                onChange={(v) =>
                  onUpdateTrack(track.id, (t) => ({ ...t, pan: v / 100 }), false)
                }
              />
            </div>

            {/* Vertical Fader + Dual Stereo Meter */}
            <div className="flex items-center justify-center gap-2.5 h-32 py-1">
              {/* Vertical Range Slider */}
              <div className="h-full flex flex-col items-center justify-center">
                <input
                  type="range"
                  min={0}
                  max={1.4}
                  step={0.02}
                  value={track.volumeGain}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) =>
                    onUpdateTrack(
                      track.id,
                      (t) => ({ ...t, volumeGain: Number(e.target.value) }),
                      false
                    )
                  }
                  aria-label={`${track.name} fader`}
                  className="w-24 -rotate-90 accent-amber-400 cursor-pointer"
                />
              </div>

              {/* Dual Stereo LED Meter */}
              <div className="flex items-end gap-0.5 h-full">
                {[0, 1].map((ch) => (
                  <div
                    key={ch}
                    className="w-2 h-full rounded-sm bg-[#06080C] border border-slate-800 overflow-hidden flex flex-col justify-end"
                  >
                    <div
                      className="w-full bg-gradient-to-t from-emerald-500 via-amber-400 to-red-500 transition-all duration-150"
                      style={{ height: `${Math.max(0, meterHeightPct - ch * 4)}%` }}
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* dB Readout + Bus Destination */}
            <div className="pt-1.5 border-t border-slate-800/80 flex items-center justify-between text-[10px] font-mono">
              <span className="text-slate-300 tabular-nums">{gainToDbStr(track.volumeGain)} dB</span>
              <span className="text-slate-500 uppercase truncate max-w-[52px]">
                {track.busRoute === 'drums_bus'
                  ? 'DRM'
                  : track.busRoute === 'vocal_bus'
                  ? 'VOX'
                  : track.busRoute === 'inst_bus'
                  ? 'INS'
                  : 'MAIN'}
              </span>
            </div>
          </div>
        );
      })}

      {/* Dedicated Master Stereo Bus Strip */}
      <div className="w-[144px] shrink-0 rounded-xl border border-amber-500/40 bg-[#131722] flex flex-col justify-between p-2.5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono font-bold text-amber-400">BUS A</span>
            <button
              type="button"
              onClick={() => onUpdateMasterChain({ ...masterChain, bypass: !masterChain.bypass })}
              className={`px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                !masterChain.bypass
                  ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                  : 'bg-[#090B10] border-slate-700 text-slate-500'
              }`}
            >
              {masterChain.bypass ? 'BYP' : 'MSTR'}
            </button>
          </div>
          <div className="text-xs font-bold text-slate-100">Master Stereo</div>
          <div className="text-[10px] font-mono text-slate-400">
            Ceiling {masterChain.limiterCeilingDb.toFixed(1)} dB
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1 py-2">
          <RotaryKnob
            label="Width"
            value={masterChain.stereoWidthPct}
            min={50}
            max={160}
            step={2}
            defaultValue={108}
            size={34}
            accentColor="#A855F7"
            unit="%"
            onChange={(v) => onUpdateMasterChain({ ...masterChain, stereoWidthPct: v })}
          />
          <RotaryKnob
            label="Ceiling"
            value={masterChain.limiterCeilingDb}
            min={-6}
            max={-0.1}
            step={0.1}
            defaultValue={-0.8}
            size={34}
            accentColor="#F59E0B"
            unit="dB"
            onChange={(v) => onUpdateMasterChain({ ...masterChain, limiterCeilingDb: v })}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-300">
            <span>Output</span>
            <span className="tabular-nums">
              {masterChain.outputGainDb >= 0 ? '+' : ''}
              {masterChain.outputGainDb.toFixed(1)} dB
            </span>
          </div>
          <input
            type="range"
            min={-12}
            max={9}
            step={0.5}
            value={masterChain.outputGainDb}
            onChange={(e) =>
              onUpdateMasterChain({ ...masterChain, outputGainDb: Number(e.target.value) })
            }
            aria-label="Master output gain"
            className="w-full accent-amber-400"
          />
        </div>
      </div>
    </div>
  );
}
