import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Disc,
  Drum,
  KeyboardMusic,
  Lock,
  Mic,
  Pause,
  Play,
  Settings,
  SkipBack,
  SkipForward,
  Upload,
  X,
} from 'lucide-react';
import {
  computeWaveformPeaks,
  formatDjTime,
  SAMPLER_DROP_PADS,
  stepCamelotKey,
  VDJ_EFFECT_LIST,
  type DeckId,
  type PadPageMode,
  type SamplerDropId,
  type StemTargetFlags,
  type VdjEffectId,
} from '../../audio/virtualDjEngine';
import { VdjRotaryKnob } from './VdjRotaryKnob';

export interface VdjDeckModel {
  id: DeckId;
  title: string;
  artist: string;
  coverHue: number;
  baseBpm: number;
  camelotKey: string;
  playing: boolean;
  pitchPct: number;
  keyLock: boolean;
  keyShiftSemitones: number;
  trimGain: number;
  lowEq: number;
  midEq: number;
  highEq: number;
  filterSweep: number;
  cueMonitor: boolean;
  loopBeats: number | null;
  loopStartSec: number | null;
  loopSizeSelect: number;
  vinylMode: boolean;
  slipMode: boolean;
  reverse: boolean;
  quantize: boolean;
  hotCues: (number | null)[];
  stems: {
    vocals: number;
    drums: number;
    bass: number;
    melody: number;
  };
  fxName: VdjEffectId;
  fxActive: boolean;
  fxStrength: number; // 0..1
  fxLength: number; // 0..1
  fxStemTargets: StemTargetFlags;
  padPage: PadPageMode;
  buffer: AudioBuffer | null;
  scratching: boolean;
}

interface VdjDeckUnitProps {
  deck: VdjDeckModel;
  otherDeckPlaying: boolean;
  compactLayout?: boolean;
  stemsFirstLayout?: boolean;
  getDeckPositionSec: (id: DeckId) => number;
  onUpdateDeck: (updater: (d: VdjDeckModel) => VdjDeckModel) => void;
  onTogglePlay: () => void;
  onCueButton: () => void;
  onSyncButton: () => void;
  onSeekTo: (sec: number) => void;
  onToggleLoopBeats: (beats: number) => void;
  onSetLoopIn: () => void;
  onSetLoopOut: () => void;
  onScratchStart: (e: React.MouseEvent | React.TouchEvent) => void;
  onTriggerBrake: () => void;
  onTriggerBackspin: () => void;
  onEjectDeck: () => void;
  onUploadFile: (file: File) => void;
  onDropTrackId: (trackId: string) => void;
  onTriggerSampler: (dropId: SamplerDropId) => void;
}

const LOOP_BEAT_STEPS = [0.25, 0.5, 1, 2, 4, 8, 16, 32];

export function VdjDeckUnit({
  deck,
  compactLayout = false,
  stemsFirstLayout = false,
  getDeckPositionSec,
  onUpdateDeck,
  onTogglePlay,
  onCueButton,
  onSyncButton,
  onSeekTo,
  onToggleLoopBeats,
  onSetLoopIn,
  onSetLoopOut,
  onScratchStart,
  onTriggerBrake,
  onTriggerBackspin,
  onEjectDeck,
  onUploadFile,
  onDropTrackId,
  onTriggerSampler,
}: VdjDeckUnitProps) {
  const isDeckA = deck.id === 'A';
  const accentHex = isDeckA ? '#22D3EE' : '#EF4444';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const tapTimesRef = useRef<number[]>([]);
  const [fxPopoverOpen, setFxPopoverOpen] = useState(false);
  const [editBpmOpen, setEditBpmOpen] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const [livePosSec, setLivePosSec] = useState(0);
  const [slicerStep, setSlicerStep] = useState(0);

  const overviewPeaks = useMemo(
    () => (deck.buffer ? computeWaveformPeaks(deck.buffer, 160) : []),
    [deck.buffer]
  );

  // Smooth RAF tracker for platter rotation, elapsed/remaining timers & beat counter
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const pos = getDeckPositionSec(deck.id);
      setLivePosSec(pos);
      const liveBpm = deck.baseBpm * (1 + deck.pitchPct / 100);
      const beatSec = 60 / Math.max(40, liveBpm);
      setSlicerStep(Math.floor((pos / beatSec) * 2) % 8);
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [deck.id, deck.baseBpm, deck.pitchPct, getDeckPositionSec]);

  const totalSec = deck.buffer?.duration || 0;
  const remainSec = Math.max(0, totalSec - livePosSec);
  const liveBpm = deck.baseBpm * (1 + deck.pitchPct / 100);
  const beatCount = Math.floor(livePosSec / (60 / Math.max(40, liveBpm))) + 1;
  const platterAngleDeg = (livePosSec * (33.33 / 60) * 360) % 360;

  const handleTapBpm = () => {
    const now = performance.now();
    const recent = tapTimesRef.current.filter((t) => now - t < 2400);
    recent.push(now);
    tapTimesRef.current = recent.slice(-5);
    if (recent.length >= 2) {
      let sumDiff = 0;
      for (let i = 1; i < recent.length; i++) sumDiff += recent[i] - recent[i - 1];
      const avgMs = sumDiff / (recent.length - 1);
      const tapped = Math.max(60, Math.min(185, Number((60000 / avgMs).toFixed(1))));
      onUpdateDeck((d) => ({ ...d, baseBpm: tapped, pitchPct: 0 }));
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setDropActive(true);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDropActive(false);
    const trackId = e.dataTransfer.getData('application/x-sounddeck-track');
    if (trackId) {
      onDropTrackId(trackId);
      return;
    }
    const f = e.dataTransfer.files?.[0];
    if (f) onUploadFile(f);
  };

  const cyclePadPage = (dir: 1 | -1) => {
    const pages: PadPageMode[] = ['KEYCUE', 'HOTCUES', 'SLICER', 'STEMS', 'SAMPLER', 'LOOPROLL'];
    const idx = pages.indexOf(deck.padPage);
    const next = pages[(idx + dir + pages.length) % pages.length];
    onUpdateDeck((d) => ({ ...d, padPage: next }));
  };

  const stepLoopSize = (dir: 1 | -1) => {
    const idx = LOOP_BEAT_STEPS.indexOf(deck.loopSizeSelect);
    const safeIdx = idx === -1 ? 5 : idx;
    const next = LOOP_BEAT_STEPS[Math.max(0, Math.min(LOOP_BEAT_STEPS.length - 1, safeIdx + dir))];
    onUpdateDeck((d) => ({ ...d, loopSizeSelect: next }));
    if (deck.loopBeats !== null) {
      onToggleLoopBeats(next);
    }
  };

  const renderPlatter = () => (
    <div className="relative flex flex-col items-center justify-center">
      {/* Platter Outer Frame */}
      <div className="relative w-36 h-36 sm:w-40 sm:h-40 rounded-full bg-[#191A1E] border-2 border-[#34363E] shadow-[inset_0_2px_10px_rgba(0,0,0,0.85)] flex items-center justify-center">
        {/* Top-left VINYL / SLIP overlay switches matching Screenshot 1 */}
        <div className="absolute -top-1 -left-2 z-20 flex flex-col gap-0.5">
          <button
            type="button"
            onClick={() => onUpdateDeck((d) => ({ ...d, vinylMode: !d.vinylMode }))}
            className={`px-1.5 py-0.5 rounded text-[8px] font-mono font-bold border ${
              deck.vinylMode
                ? isDeckA
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                  : 'bg-red-500/20 border-red-400 text-red-300'
                : 'bg-[#1D1E23] border-[#383A42] text-slate-500'
            }`}
          >
            VINYL
          </button>
          <button
            type="button"
            onClick={() => onUpdateDeck((d) => ({ ...d, slipMode: !d.slipMode }))}
            className={`px-1.5 py-0.5 rounded text-[8px] font-mono font-bold border ${
              deck.slipMode
                ? 'bg-amber-500/25 border-amber-400 text-amber-300'
                : 'bg-[#1D1E23] border-[#383A42] text-slate-500'
            }`}
          >
            SLIP
          </button>
        </div>

        {/* Eject button top-right (or top-left on B) */}
        <button
          type="button"
          onClick={onEjectDeck}
          className="absolute -top-1 -right-1 z-20 w-5 h-5 rounded bg-[#27282D] hover:bg-[#383A42] border border-[#3E4049] text-slate-300 flex items-center justify-center text-[9px]"
          title="Eject / Reset Deck"
        >
          ⏏
        </button>

        {/* Rotating Vinyl Jog Surface */}
        <div
          onMouseDown={onScratchStart}
          onTouchStart={onScratchStart}
          className="relative w-32 h-32 sm:w-36 sm:h-36 rounded-full cursor-grab active:cursor-grabbing select-none flex items-center justify-center overflow-hidden border border-[#2C2E35]"
          style={{
            background:
              'radial-gradient(circle at center, #141518 0%, #23252B 42%, #121317 44%, #1A1B20 68%, #262830 100%)',
            transform: `rotate(${platterAngleDeg}deg)`,
          }}
          title="Touch & drag platter to scratch or backspin"
        >
          {/* Vinyl needle position indicator arm */}
          <div
            className="absolute top-1/2 left-1/2 w-[45%] h-[3px] origin-left rounded-full"
            style={{
              backgroundColor: deck.buffer ? accentHex : '#4B5563',
              transform: 'translateY(-50%)',
            }}
          />
          <div
            className="w-14 h-14 rounded-full bg-[#1C1D22] border-2 flex items-center justify-center shadow-inner"
            style={{ borderColor: deck.buffer ? accentHex : '#383A42' }}
          >
            <Disc className="w-6 h-6 text-slate-300" />
          </div>
        </div>

        {/* Bottom-left Rewind / Brake dot matching Screenshot 1 */}
        <button
          type="button"
          onClick={deck.playing ? onTriggerBrake : onTriggerBackspin}
          className="absolute bottom-0 left-0 z-20 w-5 h-5 rounded-full bg-[#24262B] hover:bg-[#343740] border border-[#3E4049] flex items-center justify-center"
          title={deck.playing ? 'Motor Brake Stop' : 'Turntable Backspin'}
        >
          <span className="w-2 h-2 rounded-sm bg-slate-300" />
        </button>
      </div>
    </div>
  );

  const renderPitchSlider = () => (
    <div className="flex flex-col items-center justify-between gap-1 bg-[#1D1E22] border border-[#2C2E34] rounded-lg p-1.5 w-[58px] shrink-0">
      <button
        type="button"
        onClick={() => onUpdateDeck((d) => ({ ...d, pitchPct: 0 }))}
        className="w-full py-0.5 rounded bg-[#101114] border border-[#2E3038] text-[9px] font-mono font-bold tabular-nums text-center"
        style={{ color: deck.pitchPct === 0 ? '#E2E8F0' : accentHex }}
        title="Click to reset tempo to +0.0%"
      >
        {deck.pitchPct >= 0 ? `+${deck.pitchPct.toFixed(1)}%` : `${deck.pitchPct.toFixed(1)}%`}
      </button>

      <div className="flex items-center gap-1 flex-1 py-1">
        <button
          type="button"
          onClick={() => onUpdateDeck((d) => ({ ...d, keyLock: !d.keyLock }))}
          className={`p-0.5 rounded border ${
            deck.keyLock
              ? 'border-cyan-500/60 text-cyan-300 bg-cyan-500/15'
              : 'border-[#33353D] text-slate-500'
          }`}
          title="Master Tempo / Keylock"
        >
          <Lock className="w-2.5 h-2.5" />
        </button>
        <input
          type="range"
          min={-16}
          max={16}
          step={0.1}
          value={deck.pitchPct}
          onChange={(e) => onUpdateDeck((d) => ({ ...d, pitchPct: Number(e.target.value) }))}
          aria-label={`Deck ${deck.id} tempo pitch slider`}
          className="w-24 h-2 -rotate-90 origin-center cursor-pointer accent-cyan-400"
          style={{ margin: '38px -36px' }}
        />
      </div>

      <div className="grid grid-cols-2 gap-0.5 w-full">
        <button
          type="button"
          onClick={() =>
            onUpdateDeck((d) => ({
              ...d,
              pitchPct: Math.max(-16, Number((d.pitchPct - 0.2).toFixed(1))),
            }))
          }
          className="py-0.5 rounded bg-[#27282D] hover:bg-[#353740] border border-[#3A3C45] text-[10px] font-mono text-slate-200"
          title="Pitch nudge slower"
        >
          -
        </button>
        <button
          type="button"
          onClick={() =>
            onUpdateDeck((d) => ({
              ...d,
              pitchPct: Math.min(16, Number((d.pitchPct + 0.2).toFixed(1))),
            }))
          }
          className="py-0.5 rounded bg-[#27282D] hover:bg-[#353740] border border-[#3A3C45] text-[10px] font-mono text-slate-200"
          title="Pitch nudge faster"
        >
          +
        </button>
      </div>
    </div>
  );

  const renderQuickRack = () => (
    <div className="w-[82px] shrink-0 bg-[#1D1E22] border border-[#2C2E34] rounded-lg p-1.5 flex flex-col justify-between gap-1.5">
      <div className="text-[8px] font-mono font-bold tracking-widest text-slate-400 text-center uppercase border-b border-[#2C2E34] pb-0.5">
        {isDeckA ? 'USER / SHOUT' : 'HOTCUE'}
      </div>

      {isDeckA ? (
        <div className="grid grid-cols-2 gap-1 flex-1 content-start">
          {(
            [
              { id: 'shout', label: 'shout' },
              { id: 'airhorn', label: 'horn' },
              { id: 'spinback', label: 'spin' },
              { id: 'siren', label: 'siren' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onTriggerSampler(item.id)}
              className="py-2 rounded bg-[#2A2C32] hover:bg-cyan-500/25 border border-[#3E414B] hover:border-cyan-400 text-[9px] font-mono text-slate-200 truncate px-0.5"
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-1 flex-1">
          {[0, 1, 2, 3].map((slot) => {
            const cVal = deck.hotCues[slot];
            return (
              <div key={slot} className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    if (cVal !== null) {
                      onSeekTo(cVal);
                    } else {
                      const pos = Number(getDeckPositionSec(deck.id).toFixed(2));
                      const next = [...deck.hotCues];
                      next[slot] = pos;
                      onUpdateDeck((d) => ({ ...d, hotCues: next }));
                    }
                  }}
                  className={`flex-1 px-1 py-0.5 rounded text-left text-[9px] font-mono border truncate ${
                    cVal !== null
                      ? 'bg-[#2C2224] border-red-500/50 text-red-200'
                      : 'bg-[#15161A] border-[#2C2E34] text-slate-500 hover:text-slate-300'
                  }`}
                >
                  {cVal !== null ? `${slot + 1} ${formatDjTime(cVal)}` : `${slot + 1}`}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = [...deck.hotCues];
                    next[slot] = null;
                    onUpdateDeck((d) => ({ ...d, hotCues: next }));
                  }}
                  className="px-1 py-0.5 rounded bg-[#24262B] border border-[#34363E] text-[8px] text-slate-400 hover:text-white"
                  title="Clear cue"
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  const renderFxBox = () => (
    <div className="relative bg-[#1D1E22] border border-[#2C2E34] rounded-lg p-2 flex flex-col justify-between gap-1.5">
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[8px] font-mono font-bold tracking-widest text-slate-500">FX</span>
        <select
          value={deck.fxName}
          onChange={(e) =>
            onUpdateDeck((d) => ({ ...d, fxName: e.target.value as VdjEffectId }))
          }
          aria-label={`Deck ${deck.id} active effect`}
          className={`flex-1 min-w-0 px-2 py-1 rounded text-[10px] font-mono font-bold uppercase focus:outline-none cursor-pointer border ${
            deck.fxActive
              ? isDeckA
                ? 'bg-cyan-700/80 border-cyan-400 text-white'
                : 'bg-red-700/85 border-red-400 text-white'
              : 'bg-[#272930] border-[#3C3E47] text-slate-200'
          }`}
        >
          {VDJ_EFFECT_LIST.map((fx) => (
            <option key={fx} value={fx} className="bg-[#18191D] text-slate-100">
              {fx.toUpperCase()}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => setFxPopoverOpen((v) => !v)}
          className={`p-1 rounded border ${
            fxPopoverOpen
              ? 'bg-amber-500/20 border-amber-400 text-amber-300'
              : 'bg-[#272930] border-[#3C3E47] text-slate-400 hover:text-white'
          }`}
          title={`Open Deck ${deck.id} Effects & Stems Target Picker`}
        >
          <Settings className="w-3 h-3" />
        </button>
      </div>

      <div className="flex items-center justify-around gap-1 pt-0.5">
        <VdjRotaryKnob
          label="STR"
          value={deck.fxStrength}
          accentColor={accentHex}
          size={34}
          onChange={(val) => onUpdateDeck((d) => ({ ...d, fxStrength: val }))}
        />
        <VdjRotaryKnob
          label="LEN"
          value={deck.fxLength}
          accentColor={accentHex}
          size={34}
          onChange={(val) => onUpdateDeck((d) => ({ ...d, fxLength: val }))}
        />
        <button
          type="button"
          onClick={() => {
            if (deck.fxName === 'BrakeStart') {
              onTriggerBrake();
              return;
            }
            if (deck.fxName === 'Backspin') {
              onTriggerBackspin();
              return;
            }
            onUpdateDeck((d) => ({ ...d, fxActive: !d.fxActive }));
          }}
          className={`px-2 py-2 rounded border text-[9px] font-mono font-bold transition-all ${
            deck.fxActive
              ? isDeckA
                ? 'bg-cyan-500 text-slate-950 border-cyan-300 shadow-[0_0_8px_rgba(34,211,238,0.6)]'
                : 'bg-red-500 text-white border-red-300 shadow-[0_0_8px_rgba(239,68,68,0.6)]'
              : 'bg-[#282A31] border-[#3C3E47] text-slate-300 hover:text-white'
          }`}
        >
          {deck.fxActive ? 'ON' : 'ENGAGE'}
        </button>
      </div>

      {/* Exact Screenshot 2 Replica Popover: Deck 1/2 effects + Apply to Stems */}
      {fxPopoverOpen && (
        <div
          className={`absolute top-full mt-1 z-40 w-56 rounded-lg bg-[#202125] border border-[#3B3E47] shadow-2xl p-2.5 space-y-2 ${
            isDeckA ? 'left-0' : 'right-0'
          }`}
        >
          <div className="flex items-center justify-between border-b border-[#31343D] pb-1.5">
            <span className="text-xs font-semibold text-slate-100">
              Deck {isDeckA ? '1' : '2'} effects
            </span>
            <button
              type="button"
              onClick={() => setFxPopoverOpen(false)}
              className="text-slate-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400 border-b border-[#31343D] pb-2">
            <span>Apply to:</span>
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'vocals', icon: Mic, label: 'Vocals' },
                  { id: 'instruments', icon: KeyboardMusic, label: 'Instruments' },
                  { id: 'drums', icon: Drum, label: 'Drums' },
                ] as const
              ).map(({ id, icon: Icon, label }) => {
                const enabled = deck.fxStemTargets[id];
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() =>
                      onUpdateDeck((d) => ({
                        ...d,
                        fxStemTargets: { ...d.fxStemTargets, [id]: !d.fxStemTargets[id] },
                      }))
                    }
                    className={`p-1 rounded border transition-colors ${
                      enabled
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                        : 'bg-[#16171B] border-[#33363E] text-slate-500'
                    }`}
                    title={`Apply FX to ${label}`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto space-y-1 pr-1">
            {VDJ_EFFECT_LIST.map((fxItem) => {
              const selected = deck.fxName === fxItem && deck.fxActive;
              return (
                <button
                  key={fxItem}
                  type="button"
                  onClick={() => {
                    if (fxItem === 'BrakeStart') {
                      onUpdateDeck((d) => ({ ...d, fxName: fxItem }));
                      onTriggerBrake();
                    } else if (fxItem === 'Backspin') {
                      onUpdateDeck((d) => ({ ...d, fxName: fxItem }));
                      onTriggerBackspin();
                    } else {
                      onUpdateDeck((d) => ({
                        ...d,
                        fxName: fxItem,
                        fxActive: d.fxName === fxItem ? !d.fxActive : true,
                      }));
                    }
                  }}
                  className="w-full px-1.5 py-1 rounded hover:bg-[#2C2F37] flex items-center gap-2 text-left text-[11px] text-slate-200"
                >
                  <span
                    className={`w-6 h-3 rounded-full p-0.5 flex items-center transition-colors ${
                      selected ? 'bg-emerald-500 justify-end' : 'bg-[#383B44] justify-start'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full bg-white" />
                  </span>
                  <span className={selected ? 'font-bold text-white' : 'text-slate-300'}>
                    {fxItem}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  const renderPerformancePads = () => {
    const pages: { id: PadPageMode; label: string }[] = [
      { id: 'KEYCUE', label: 'KEYCUE' },
      { id: 'HOTCUES', label: 'HOTCUES' },
      { id: 'SLICER', label: 'SLICER' },
      { id: 'STEMS', label: 'STEMS' },
      { id: 'SAMPLER', label: 'SAMPLER' },
      { id: 'LOOPROLL', label: 'ROLL' },
    ];

    const keyOffsets = [-3, -2, -1, 0, 1, 2, 3, 4];
    const rollSizes = [0.125, 0.25, 0.5, 1, 2, 4, 8, 16];

    return (
      <div className="bg-[#1D1E22] border border-[#2C2E34] rounded-lg p-2 space-y-1.5">
        {/* Pad Mode Header (exact Screenshot 1 + 3 hybrid) */}
        <div className="flex flex-wrap items-center justify-between gap-1">
          <div className="flex items-center gap-1">
            <select
              value={deck.padPage}
              onChange={(e) =>
                onUpdateDeck((d) => ({ ...d, padPage: e.target.value as PadPageMode }))
              }
              aria-label={`Deck ${deck.id} pad mode`}
              className="px-1.5 py-0.5 rounded bg-[#272930] border border-[#3C3E47] text-[10px] font-mono font-bold text-slate-100 cursor-pointer"
            >
              {pages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => cyclePadPage(-1)}
              className="p-0.5 rounded bg-[#272930] border border-[#3C3E47] text-slate-300 hover:text-white"
              title="Previous pad page"
            >
              <ChevronLeft className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => cyclePadPage(1)}
              className="p-0.5 rounded bg-[#272930] border border-[#3C3E47] text-slate-300 hover:text-white"
              title="Next pad page"
            >
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            {(['KEYCUE', 'HOTCUES', 'SLICER', 'STEMS'] as PadPageMode[]).map((pg) => (
              <button
                key={pg}
                type="button"
                onClick={() => onUpdateDeck((d) => ({ ...d, padPage: pg }))}
                className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border hidden sm:inline-block ${
                  deck.padPage === pg
                    ? isDeckA
                      ? 'bg-cyan-600/80 border-cyan-400 text-white'
                      : 'bg-red-600/80 border-red-400 text-white'
                    : 'bg-[#272930] border-[#383A42] text-slate-400 hover:text-white'
                }`}
              >
                {pg}
              </button>
            ))}
          </div>
        </div>

        {/* 8 Pads Matrix (2x4 grid) */}
        <div className="grid grid-cols-4 gap-1">
          {deck.padPage === 'KEYCUE' &&
            keyOffsets.map((semi) => {
              const active = deck.keyShiftSemitones === semi;
              return (
                <button
                  key={semi}
                  type="button"
                  onClick={() =>
                    onUpdateDeck((d) => ({
                      ...d,
                      keyShiftSemitones: semi,
                      pitchPct: Number((semi * 1.4).toFixed(1)),
                    }))
                  }
                  className={`py-2 rounded text-[10px] font-mono font-bold border transition-colors ${
                    active
                      ? isDeckA
                        ? 'bg-cyan-600/35 border-cyan-400 text-cyan-200'
                        : 'bg-red-600/35 border-red-400 text-red-200'
                      : 'bg-[#282A31] hover:bg-[#333640] border-[#383A42] text-slate-300'
                  }`}
                >
                  {semi > 0 ? `+${semi}` : semi === 0 ? '+0' : String(semi)}
                </button>
              );
            })}

          {deck.padPage === 'HOTCUES' &&
            deck.hotCues.map((cueSec, idx) => (
              <button
                key={idx}
                type="button"
                onClick={(e) => {
                  if (e.shiftKey && cueSec !== null) {
                    const next = [...deck.hotCues];
                    next[idx] = null;
                    onUpdateDeck((d) => ({ ...d, hotCues: next }));
                    return;
                  }
                  if (cueSec !== null) {
                    onSeekTo(cueSec);
                  } else {
                    const next = [...deck.hotCues];
                    next[idx] = Number(getDeckPositionSec(deck.id).toFixed(2));
                    onUpdateDeck((d) => ({ ...d, hotCues: next }));
                  }
                }}
                className={`py-2 rounded text-[9px] font-mono font-bold border truncate px-1 ${
                  cueSec !== null
                    ? isDeckA
                      ? 'bg-cyan-600/30 border-cyan-400 text-cyan-200'
                      : 'bg-red-600/30 border-red-400 text-red-200'
                    : 'bg-[#282A31] border-[#383A42] text-slate-500 hover:text-slate-300'
                }`}
                title={cueSec !== null ? 'Jump to HotCue (Shift+Click clear)' : 'Set HotCue'}
              >
                {cueSec !== null ? formatDjTime(cueSec) : `CUE ${idx + 1}`}
              </button>
            ))}

          {deck.padPage === 'SLICER' &&
            [0, 1, 2, 3, 4, 5, 6, 7].map((sliceIdx) => {
              const beatSec = 60 / Math.max(40, liveBpm);
              const isCurrent = deck.playing && slicerStep === sliceIdx;
              return (
                <button
                  key={sliceIdx}
                  type="button"
                  onClick={() => onSeekTo(sliceIdx * (beatSec * 0.5))}
                  className={`py-2 rounded text-[10px] font-mono font-bold border transition-colors ${
                    isCurrent
                      ? isDeckA
                        ? 'bg-cyan-500/40 border-cyan-300 text-white'
                        : 'bg-red-600/60 border-red-400 text-white'
                      : 'bg-[#282A31] hover:bg-[#333640] border-[#383A42] text-slate-300'
                  }`}
                >
                  {sliceIdx + 1}
                </button>
              );
            })}

          {deck.padPage === 'STEMS' && (
            <>
              {(
                [
                  { key: 'vocals', label: 'VOCAL' },
                  { key: 'melody', label: 'INSTRU' },
                  { key: 'bass', label: 'BASS' },
                  { key: 'drums', label: 'DRUMS' },
                ] as const
              ).map(({ key, label }) => {
                const active = deck.stems[key] > 0.1;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() =>
                      onUpdateDeck((d) => ({
                        ...d,
                        stems: { ...d.stems, [key]: d.stems[key] > 0.1 ? 0 : 1 },
                      }))
                    }
                    className={`py-2 rounded text-[9px] font-mono font-bold border ${
                      active
                        ? 'bg-emerald-600/30 border-emerald-400 text-emerald-200'
                        : 'bg-red-900/25 border-red-500/40 text-red-300 line-through'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() =>
                  onUpdateDeck((d) => ({
                    ...d,
                    stems: { vocals: 1, drums: 0, bass: 0, melody: 0 },
                  }))
                }
                className="py-2 rounded text-[9px] font-mono font-bold border bg-cyan-500/20 border-cyan-400 text-cyan-200"
              >
                ACAPELLA
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateDeck((d) => ({
                    ...d,
                    stems: { vocals: 0, drums: 1, bass: 1, melody: 1 },
                  }))
                }
                className="py-2 rounded text-[9px] font-mono font-bold border bg-amber-500/20 border-amber-400 text-amber-200"
              >
                KARAOKE
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateDeck((d) => ({
                    ...d,
                    stems: { vocals: 0, drums: 1, bass: 1, melody: 0 },
                  }))
                }
                className="py-2 rounded text-[9px] font-mono font-bold border bg-[#282A31] border-[#383A42] text-slate-200"
              >
                BEAT ONLY
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateDeck((d) => ({
                    ...d,
                    stems: { vocals: 1, drums: 1, bass: 1, melody: 1 },
                  }))
                }
                className="py-2 rounded text-[9px] font-mono font-bold border bg-[#282A31] border-slate-500 text-white"
              >
                FULL MIX
              </button>
            </>
          )}

          {deck.padPage === 'SAMPLER' &&
            SAMPLER_DROP_PADS.slice(0, 8).map((pad) => (
              <button
                key={pad.id}
                type="button"
                onClick={() => onTriggerSampler(pad.id)}
                className="py-2 rounded text-[9px] font-mono font-bold border bg-[#282A31] hover:bg-cyan-500/20 border-[#383A42] hover:border-cyan-400 text-slate-200 truncate px-1"
              >
                {pad.label}
              </button>
            ))}

          {deck.padPage === 'LOOPROLL' &&
            rollSizes.map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => onToggleLoopBeats(sz)}
                className={`py-2 rounded text-[10px] font-mono font-bold border ${
                  deck.loopBeats === sz
                    ? 'bg-amber-500/30 border-amber-400 text-amber-200'
                    : 'bg-[#282A31] hover:bg-[#333640] border-[#383A42] text-slate-300'
                }`}
              >
                1/{sz < 1 ? Math.round(1 / sz) : sz}
              </button>
            ))}
        </div>
      </div>
    );
  };

  const renderLoopAndTransport = () => (
    <div className="space-y-1.5">
      {/* Loop Bar */}
      <div className="bg-[#1D1E22] border border-[#2C2E34] rounded-lg px-2 py-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onSetLoopIn}
            className="px-2.5 py-1 rounded bg-[#272930] hover:bg-[#363942] border border-[#3C3E47] text-[10px] font-mono font-bold text-slate-200"
          >
            IN
          </button>
          <button
            type="button"
            onClick={onSetLoopOut}
            className="px-2.5 py-1 rounded bg-[#272930] hover:bg-[#363942] border border-[#3C3E47] text-[10px] font-mono font-bold text-slate-200"
          >
            OUT
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => stepLoopSize(-1)}
            className="px-1.5 py-1 rounded bg-[#272930] border border-[#3C3E47] text-slate-300 hover:text-white"
          >
            <ChevronLeft className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => onToggleLoopBeats(deck.loopSizeSelect)}
            className={`min-w-[38px] py-1 px-2 rounded border text-[11px] font-mono font-bold tabular-nums ${
              deck.loopBeats !== null
                ? isDeckA
                  ? 'bg-cyan-500 text-slate-950 border-cyan-300'
                  : 'bg-red-500 text-white border-red-300'
                : 'bg-[#141519] border-[#34363E] text-slate-200'
            }`}
            title="Toggle Auto Loop on/off"
          >
            {deck.loopSizeSelect}
          </button>
          <button
            type="button"
            onClick={() => stepLoopSize(1)}
            className="px-1.5 py-1 rounded bg-[#272930] border border-[#3C3E47] text-slate-300 hover:text-white"
          >
            <ChevronRight className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Main Transport: CUE | II > | SYNC */}
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={onCueButton}
          className="py-2 rounded-lg bg-[#272930] hover:bg-[#363942] border border-[#3E414C] text-xs font-mono font-bold text-amber-300"
        >
          CUE
        </button>
        <button
          type="button"
          onClick={onTogglePlay}
          className={`py-2 rounded-lg border text-xs font-mono font-bold flex items-center justify-center gap-1 transition-all ${
            deck.playing
              ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200 shadow-[0_0_10px_rgba(16,185,129,0.3)]'
              : 'bg-[#272930] hover:bg-[#363942] border-[#3E414C] text-slate-100'
          }`}
        >
          <Pause className="w-3.5 h-3.5" />
          <Play className="w-3.5 h-3.5 fill-current" />
        </button>
        <button
          type="button"
          onClick={onSyncButton}
          className="py-2 rounded-lg bg-[#272930] hover:bg-[#363942] border border-[#3E414C] text-xs font-mono font-bold text-slate-200 hover:text-cyan-300"
        >
          SYNC
        </button>
      </div>
    </div>
  );

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={() => setDropActive(false)}
      onDrop={handleDrop}
      className={`bg-[#232428] border rounded-lg overflow-hidden flex items-stretch transition-colors ${
        dropActive
          ? 'border-amber-400 ring-2 ring-amber-400/40'
          : 'border-[#33353D]'
      }`}
    >
      {/* Side Vertical Badge A (left) or B (right) */}
      {isDeckA && (
        <div className="w-6 bg-[#1C1D21] border-r border-cyan-500/40 flex flex-col items-center justify-center shrink-0">
          <span className="text-xs font-mono font-bold text-cyan-400">A</span>
        </div>
      )}

      <div className="flex-1 min-w-0 p-2 space-y-2">
        {/* Top Deck Info Header */}
        <div className="bg-[#16171B] border border-[#2C2E34] rounded-md p-2 flex flex-wrap items-center justify-between gap-2">
          {/* BPM / Key / Remain / Total */}
          <div className="flex items-center gap-2.5">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditBpmOpen((v) => !v)}
                  className="font-mono text-lg font-bold tabular-nums leading-none hover:underline"
                  style={{ color: accentHex }}
                  title="Edit Deck BPM manually"
                >
                  {liveBpm.toFixed(2)}
                </button>
                <span className="text-[11px] font-mono font-bold text-slate-300 tabular-nums">
                  {beatCount}
                </span>
              </div>

              {editBpmOpen && (
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={60}
                    max={190}
                    step={0.1}
                    value={deck.baseBpm}
                    onChange={(e) =>
                      onUpdateDeck((d) => ({
                        ...d,
                        baseBpm: Math.max(60, Math.min(190, Number(e.target.value) || 120)),
                      }))
                    }
                    className="w-16 px-1 py-0.5 rounded bg-[#0E0F12] border border-[#3E4049] text-[10px] font-mono text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setEditBpmOpen(false)}
                    className="text-[9px] font-mono text-emerald-400"
                  >
                    OK
                  </button>
                </div>
              )}

              <div className="flex items-center gap-1 text-[10px] font-mono">
                <span className="px-1 py-0.5 rounded bg-[#23252C] text-amber-300 font-bold">
                  {deck.camelotKey}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateDeck((d) => ({
                      ...d,
                      camelotKey: stepCamelotKey(d.camelotKey, -1),
                    }))
                  }
                  className="text-slate-400 hover:text-white"
                  title="Transpose key down"
                >
                  ▾
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateDeck((d) => ({
                      ...d,
                      camelotKey: stepCamelotKey(d.camelotKey, 1),
                    }))
                  }
                  className="text-slate-400 hover:text-white"
                  title="Transpose key up"
                >
                  ▴
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateDeck((d) => ({ ...d, keyLock: !d.keyLock }))}
                  className={`px-1 rounded ${
                    deck.keyLock ? 'text-cyan-300 font-bold' : 'text-slate-500'
                  }`}
                >
                  MT
                </button>
              </div>
            </div>

            <div className="border-l border-[#2B2D35] pl-2 space-y-0.5 text-[10px] font-mono tabular-nums">
              <div className="flex items-center gap-2">
                <span className="text-[8px] text-slate-500">REMAIN</span>
                <span className="text-slate-200 font-bold">{formatDjTime(remainSec)}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[8px] text-slate-500">TOTAL</span>
                <span className="text-slate-400">{formatDjTime(totalSec)}</span>
              </div>
            </div>
          </div>

          {/* Track Title + Tap/Edit + Upload */}
          <div className="flex-1 min-w-[140px] flex flex-col items-end gap-1">
            <div className="flex items-center gap-1 w-full justify-end">
              <button
                type="button"
                onClick={handleTapBpm}
                className="px-1.5 py-0.5 rounded bg-[#272930] hover:bg-[#353740] border border-[#3B3D46] text-[9px] font-mono text-slate-300"
                title="Tap tempo"
              >
                TAP
              </button>
              <button
                type="button"
                onClick={() => onSeekTo(Math.max(0, livePosSec - 2))}
                className="p-0.5 text-slate-400 hover:text-white"
                title="Jump back 2s"
              >
                <SkipBack className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onSeekTo(livePosSec + 2)}
                className="p-0.5 text-slate-400 hover:text-white"
                title="Jump forward 2s"
              >
                <SkipForward className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-1.5 py-0.5 rounded bg-[#272930] hover:bg-[#353740] border border-[#3B3D46] text-[9px] font-mono text-slate-300 flex items-center gap-1"
                title="Load local MP3/WAV onto deck"
              >
                <Upload className="w-2.5 h-2.5" />
                <span>FILE</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onUploadFile(f);
                  e.target.value = '';
                }}
              />
            </div>

            <div className="flex items-center gap-2 max-w-full">
              <div className="text-right min-w-0">
                <div className="text-xs font-bold text-slate-100 truncate max-w-[180px]">
                  {deck.buffer ? deck.title : 'Drag a song on this deck to load it'}
                </div>
                <div className="text-[10px] text-slate-400 truncate max-w-[180px]">
                  {deck.buffer ? deck.artist : 'Drop from browser or click FILE'}
                </div>
              </div>
              <div
                className="w-8 h-8 rounded border border-[#3A3C45] shrink-0 flex items-center justify-center text-[9px] font-mono font-bold text-white"
                style={{
                  background: `linear-gradient(135deg, hsl(${deck.coverHue}, 70%, 38%), hsl(${
                    (deck.coverHue + 40) % 360
                  }, 60%, 18%))`,
                }}
              >
                {deck.id}
              </div>
            </div>
          </div>

          {/* Whole-Track Overview Scrubber */}
          <div
            onClick={(e) => {
              if (!deck.buffer) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              onSeekTo(ratio * deck.buffer.duration);
            }}
            className="w-full h-5 bg-[#0D0E12] border border-[#282A32] rounded relative overflow-hidden cursor-pointer flex items-center gap-[1px] px-0.5"
            title="Click anywhere to seek track overview"
          >
            {overviewPeaks.map((pk, i) => (
              <div
                key={i}
                className="flex-1 rounded-t-sm"
                style={{
                  height: `${Math.max(18, Math.round(pk.peak * 100))}%`,
                  backgroundColor:
                    totalSec > 0 && i / overviewPeaks.length <= livePosSec / totalSec
                      ? isDeckA
                        ? '#155E75'
                        : '#7F1D1D'
                      : accentHex,
                }}
              />
            ))}
            {totalSec > 0 && (
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-white shadow"
                style={{ left: `${Math.min(100, (livePosSec / totalSec) * 100)}%` }}
              />
            )}
          </div>
        </div>

        {/* Optional Stems 2.0 Quick Faders banner when layoutMode is STEMS 2.0 */}
        {stemsFirstLayout && (
          <div className="grid grid-cols-4 gap-1.5 bg-[#191A1E] border border-[#2C2E34] rounded-lg p-1.5">
            {(['vocals', 'drums', 'bass', 'melody'] as const).map((stemKey) => (
              <div key={stemKey} className="space-y-0.5">
                <div className="flex items-center justify-between text-[9px] font-mono uppercase">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateDeck((d) => ({
                        ...d,
                        stems: { ...d.stems, [stemKey]: d.stems[stemKey] > 0.1 ? 0 : 1 },
                      }))
                    }
                    className={
                      deck.stems[stemKey] <= 0.1
                        ? 'text-red-400 line-through font-bold'
                        : 'text-slate-200 font-bold'
                    }
                  >
                    {stemKey}
                  </button>
                  <span className="text-slate-400 tabular-nums">
                    {Math.round(deck.stems[stemKey] * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={deck.stems[stemKey]}
                  onChange={(e) =>
                    onUpdateDeck((d) => ({
                      ...d,
                      stems: { ...d.stems, [stemKey]: Number(e.target.value) },
                    }))
                  }
                  aria-label={`Deck ${deck.id} ${stemKey} stem`}
                  className="w-full h-1.5 accent-cyan-400 cursor-pointer"
                />
              </div>
            ))}
          </div>
        )}

        {/* Middle Mechanical Row (FX + User/Hotcue + Jog + Pitch slider) — Mirrored cleanly for A vs B */}
        <div
          className={`flex items-stretch justify-between gap-2 ${
            isDeckA ? 'flex-row' : 'flex-row-reverse'
          }`}
        >
          <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
            {!compactLayout && renderFxBox()}
            <div className={`flex items-stretch gap-2 ${isDeckA ? 'flex-row' : 'flex-row-reverse'}`}>
              {renderQuickRack()}
              <div className="flex-1 flex items-center justify-center">{renderPlatter()}</div>
            </div>
          </div>

          {renderPitchSlider()}
        </div>

        {/* Lower Performance Pads + Loop + CUE/PLAY/SYNC */}
        {!compactLayout && renderPerformancePads()}
        {renderLoopAndTransport()}
      </div>

      {!isDeckA && (
        <div className="w-6 bg-[#1C1D21] border-l border-red-500/40 flex flex-col items-center justify-center shrink-0">
          <span className="text-xs font-mono font-bold text-red-400">B</span>
        </div>
      )}
    </div>
  );
}
