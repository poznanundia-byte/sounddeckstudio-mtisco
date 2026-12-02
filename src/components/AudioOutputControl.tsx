import { useEffect, useRef, useState } from 'react';
import {
  Bluetooth,
  Check,
  Headphones,
  MonitorSpeaker,
  RefreshCw,
  Speaker,
  Tv,
  Volume2,
  VolumeX,
  ChevronDown,
} from 'lucide-react';
import {
  type AudioOutputDeviceInfo,
  type AudioOutputKind,
  type AudioOutputState,
  getAudioOutputState,
  promptAndSelectAudioOutputDevice,
  refreshAudioOutputDevices,
  setAudioOutputDevice,
  subscribeAudioOutputState,
} from '../audio/audioOutputManager';
import { MAX_STUDIO_MASTER_GAIN } from '../audio/studioAudio';

interface AudioOutputControlProps {
  masterGain: number;
  onChangeMasterGain: (gain: number) => void;
  onToggleMute: () => void;
  compact?: boolean;
}

function getDeviceIcon(kind: AudioOutputKind, className = 'w-3.5 h-3.5') {
  switch (kind) {
    case 'bluetooth':
      return <Bluetooth className={`${className} text-sky-400`} />;
    case 'headset':
      return <Headphones className={`${className} text-emerald-400`} />;
    case 'hdmi':
      return <Tv className={`${className} text-violet-400`} />;
    case 'speaker':
      return <Speaker className={`${className} text-amber-400`} />;
    case 'external':
      return <MonitorSpeaker className={`${className} text-cyan-400`} />;
    default:
      return <Speaker className={`${className} text-slate-300`} />;
  }
}

function getKindBadgeLabel(kind: AudioOutputKind): string {
  switch (kind) {
    case 'bluetooth':
      return 'Bluetooth Audio';
    case 'headset':
      return 'Wired / Headset';
    case 'hdmi':
      return 'TV / Display';
    case 'speaker':
      return 'Speakers';
    case 'external':
      return 'External Output';
    default:
      return 'System Default';
  }
}

export function AudioOutputControl({
  masterGain,
  onChangeMasterGain,
  onToggleMute,
  compact = false,
}: AudioOutputControlProps) {
  const [outputState, setOutputState] = useState<AudioOutputState>(() =>
    getAudioOutputState()
  );
  const [popoverOpen, setPopoverOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const unsub = subscribeAudioOutputState(setOutputState);
    return unsub;
  }, []);

  useEffect(() => {
    if (!popoverOpen) return;
    void refreshAudioOutputDevices();
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPopoverOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [popoverOpen]);

  const activeDevice: AudioOutputDeviceInfo | undefined =
    outputState.devices.find((d) => d.deviceId === outputState.selectedSinkId) ||
    outputState.devices.find((d) => d.isDefault) ||
    outputState.devices[0];

  const pct = Math.round(masterGain * 100);
  const isBoosted = pct > 100;

  return (
    <div ref={containerRef} className="relative shrink-0">
      <div
        className={`flex items-center ${
          compact
            ? 'gap-1 min-h-[40px] px-2 rounded-xl'
            : 'gap-2 px-2.5 py-1.5 rounded-lg'
        } border ${
          isBoosted ? 'border-amber-500/50 bg-[#151820]' : 'border-[#232833] bg-[#13161B]'
        }`}
        title="Master Volume (up to 300% boost) & Speaker / Bluetooth / Headset Output Routing"
      >
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={masterGain <= 0.01 ? 'Unmute master output' : 'Mute master output'}
          className="text-slate-300 hover:text-amber-300 transition-colors flex items-center"
        >
          {masterGain <= 0.01 ? (
            <VolumeX className="w-3.5 h-3.5 text-red-400" />
          ) : (
            <Volume2
              className={`w-3.5 h-3.5 ${isBoosted ? 'text-cyan-400' : 'text-amber-400'}`}
            />
          )}
        </button>

        {!compact && (
          <span className="text-[11px] font-medium text-slate-300 hidden xl:inline whitespace-nowrap">
            Master
          </span>
        )}

        <input
          type="range"
          min={0}
          max={MAX_STUDIO_MASTER_GAIN}
          step={0.01}
          value={masterGain}
          onChange={(e) => onChangeMasterGain(Number(e.target.value))}
          onDoubleClick={() => onChangeMasterGain(1.0)}
          aria-label="Master Volume up to 300 percent"
          className={`${
            compact ? 'w-14 sm:w-16' : 'w-20'
          } h-1.5 accent-amber-400 cursor-pointer`}
        />

        <span
          className={`text-[11px] font-mono tabular-nums text-right ${
            compact ? 'w-8' : 'w-10'
          } ${
            masterGain <= 0.01
              ? 'text-red-400'
              : isBoosted
              ? 'text-cyan-300 font-semibold'
              : 'text-amber-300'
          }`}
        >
          {masterGain <= 0.01 ? 'MUTE' : `${pct}%`}
        </span>

        <button
          type="button"
          onClick={() => setPopoverOpen((prev) => !prev)}
          aria-expanded={popoverOpen}
          aria-label="Select speaker, wired headset, or Bluetooth audio output"
          title={`Audio Output: ${activeDevice?.label || 'System Default'}`}
          className="pl-1.5 border-l border-[#232833] flex items-center gap-1 text-slate-300 hover:text-amber-300 transition-colors"
        >
          {getDeviceIcon(activeDevice?.kind || 'default', 'w-3.5 h-3.5')}
          <ChevronDown className="w-3 h-3 opacity-70" />
        </button>
      </div>

      {popoverOpen && (
        <div
          role="dialog"
          aria-label="Master Volume Boost & Audio Output Devices"
          className="absolute right-0 mt-2 w-80 max-w-[92vw] rounded-xl border border-[#2C3342] bg-[#13161B] shadow-2xl p-3.5 z-50 space-y-3.5"
        >
          {/* Volume & 300% Boost Presets */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-100">Master Output Boost</span>
              <span
                className={`font-mono font-semibold tabular-nums ${
                  isBoosted ? 'text-cyan-300' : 'text-amber-300'
                }`}
              >
                {pct}% / 300%
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { label: '100%', value: 1.0 },
                { label: '150%', value: 1.5 },
                { label: '200%', value: 2.0 },
                { label: '300%', value: 3.0 },
              ].map((preset) => {
                const active = Math.abs(masterGain - preset.value) < 0.03;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => onChangeMasterGain(preset.value)}
                    className={`py-1.5 rounded-lg text-[11px] font-mono font-semibold border transition-colors ${
                      active
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'bg-[#0B0D10] text-slate-300 border-[#232833] hover:border-amber-500/40'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-400 leading-snug">
              Safety limiter stays active above 100% so boosted tracks &amp; calls stay loud and clear without harsh clipping.
            </p>
          </div>

          <div className="h-px bg-[#232833]" />

          {/* Audio Output Devices */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-100">
                Speakers &amp; Audio Outputs
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void refreshAudioOutputDevices()}
                  title="Refresh connected speakers, Bluetooth & wired headsets"
                  className="p-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-slate-300"
                >
                  <RefreshCw className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  disabled={outputState.busy}
                  onClick={() => void promptAndSelectAudioOutputDevice()}
                  className="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-[11px] font-medium text-amber-300 disabled:opacity-50"
                >
                  {outputState.busy ? 'Scanning...' : 'Detect Devices'}
                </button>
              </div>
            </div>

            {outputState.lastError && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
                {outputState.lastError}
              </div>
            )}

            <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
              {outputState.devices.map((dev) => {
                const isSelected =
                  outputState.selectedSinkId === dev.deviceId ||
                  (!outputState.selectedSinkId && dev.isDefault);
                return (
                  <button
                    key={dev.deviceId || dev.label}
                    type="button"
                    onClick={() => void setAudioOutputDevice(dev.deviceId)}
                    className={`w-full px-2.5 py-2 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                      isSelected
                        ? 'bg-amber-500/15 border-amber-500/45 text-slate-100'
                        : 'bg-[#0B0D10] hover:bg-[#1B2028] border-[#232833] text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="shrink-0">{getDeviceIcon(dev.kind, 'w-4 h-4')}</span>
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">{dev.label}</div>
                        <div className="text-[10px] text-slate-400">
                          {getKindBadgeLabel(dev.kind)}
                        </div>
                      </div>
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                  </button>
                );
              })}
            </div>

            {!outputState.supported && (
              <p className="text-[11px] text-slate-400 leading-snug">
                Your browser delegates Bluetooth and wired headset routing to your phone or OS sound menu.
              </p>
            )}
            {outputState.supported && outputState.permissionNeeded && (
              <p className="text-[11px] text-slate-400 leading-snug">
                Tap <strong>Detect Devices</strong> to reveal named Bluetooth headphones, wired earphones, and external speakers.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
