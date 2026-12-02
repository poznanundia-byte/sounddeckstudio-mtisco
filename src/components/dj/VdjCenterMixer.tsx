import { useEffect, useRef, useState } from 'react';
import {
  Download,
  Headphones,
  Mic,
  Radio,
  Sliders,
  Sparkles,
  Video,
  Disc3,
} from 'lucide-react';
import {
  getCrossfaderGains,
  type CrossfaderCurve,
  type DeckId,
  type SamplerDropId,
  type VdjEffectId,
  type VdjEqMode,
  type VdjMixerTab,
} from '../../audio/virtualDjEngine';
import type { VdjDeckModel } from './VdjDeckUnit';
import { VdjRotaryKnob } from './VdjRotaryKnob';

interface VdjCenterMixerProps {
  activeTab: VdjMixerTab;
  eqMode: VdjEqMode;
  deckA: VdjDeckModel;
  deckB: VdjDeckModel;
  channelVolA: number; // 0..1
  channelVolB: number; // 0..1
  crossfader: number; // 0..1
  crossfaderCurve: CrossfaderCurve;
  hamsterReverse: boolean;
  masterVolume: number; // 0..1.2
  headphoneVolume: number; // 0..1
  cueMix: number; // 0..1
  micEnabled: boolean;
  micVolume: number; // 0..1
  masterFxName: VdjEffectId;
  masterFxEnabled: boolean;
  mixFxLinked: boolean;
  recordingMix: boolean;
  broadcasting: boolean;
  recordedMixUrl: string | null;
  recordedMixFilename: string;
  vuLevels: { a: number; b: number; master: number };
  onChangeTab: (tab: VdjMixerTab) => void;
  onChangeEqMode: (mode: VdjEqMode) => void;
  onUpdateDeck: (id: DeckId, updater: (d: VdjDeckModel) => VdjDeckModel) => void;
  onChangeChannelVol: (id: DeckId, val: number) => void;
  onChangeCrossfader: (val: number) => void;
  onChangeCrossfaderCurve: (curve: CrossfaderCurve) => void;
  onToggleHamster: () => void;
  onChangeMasterVolume: (val: number) => void;
  onChangeHeadphoneVolume: (val: number) => void;
  onChangeCueMix: (val: number) => void;
  onToggleMic: () => void;
  onChangeMicVolume: (val: number) => void;
  onChangeMasterFxName: (fx: VdjEffectId) => void;
  onToggleMasterFx: () => void;
  onToggleMixFx: () => void;
  onToggleRecordMix: () => void;
  onToggleBroadcast: () => void;
  onTriggerScratchFx: (id: SamplerDropId) => void;
}

export function VdjCenterMixer({
  activeTab,
  eqMode,
  deckA,
  deckB,
  channelVolA,
  channelVolB,
  crossfader,
  crossfaderCurve,
  hamsterReverse,
  masterVolume,
  headphoneVolume,
  cueMix,
  micEnabled,
  micVolume,
  masterFxName,
  masterFxEnabled,
  mixFxLinked,
  recordingMix,
  broadcasting,
  recordedMixUrl,
  recordedMixFilename,
  vuLevels,
  onChangeTab,
  onChangeEqMode,
  onUpdateDeck,
  onChangeChannelVol,
  onChangeCrossfader,
  onChangeCrossfaderCurve,
  onToggleHamster,
  onChangeMasterVolume,
  onChangeHeadphoneVolume,
  onChangeCueMix,
  onToggleMic,
  onChangeMicVolume,
  onChangeMasterFxName,
  onToggleMasterFx,
  onToggleMixFx,
  onToggleRecordMix,
  onToggleBroadcast,
  onTriggerScratchFx,
}: VdjCenterMixerProps) {
  const vjCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [vjMode, setVjMode] = useState<'spectrum' | 'tunnel' | 'kaleido'>('spectrum');
  const [vjBanner, setVjBanner] = useState('SOUNDDECK LIVE GLOBAL BOOTH');
  const twoFingerRef = useRef<{ startX: number; startCf: number } | null>(null);

  // Live VJ visualizer loop inside VIDEO tab
  useEffect(() => {
    if (activeTab !== 'VIDEO') return;
    let raf = 0;
    let phase = 0;
    const draw = () => {
      phase += 0.04;
      const canvas = vjCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.fillStyle = 'rgba(10, 12, 16, 0.35)';
          ctx.fillRect(0, 0, w, h);

          const energyA = vuLevels.a * (1 - crossfader * 0.7);
          const energyB = vuLevels.b * (0.3 + crossfader * 0.7);
          const totalEnergy = Math.max(0.15, Math.min(1, vuLevels.master * 1.4 + 0.12));

          if (vjMode === 'spectrum') {
            const bars = 24;
            const bw = w / bars;
            for (let i = 0; i < bars; i++) {
              const frac = (Math.sin(phase * 2.4 + i * 0.6) * 0.5 + 0.5) * totalEnergy;
              const bh = Math.max(6, frac * (h - 24));
              ctx.fillStyle = i % 2 === 0 ? '#22D3EE' : '#EF4444';
              ctx.fillRect(i * bw + 1, h - bh, bw - 2, bh);
            }
          } else {
            const cx = w / 2;
            const cy = h / 2;
            for (let ring = 1; ring <= 6; ring++) {
              const radius =
                ring * 12 +
                (vjMode === 'tunnel' ? (phase * 18) % 24 : Math.sin(phase + ring) * 8) *
                  (0.5 + totalEnergy);
              ctx.strokeStyle =
                ring % 2 === 0
                  ? `rgba(34, 211, 238, ${0.4 + energyA * 0.5})`
                  : `rgba(239, 68, 68, ${0.4 + energyB * 0.5})`;
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(cx, cy, Math.max(4, radius), 0, Math.PI * 2);
              ctx.stroke();
            }
          }

          // Overlay banner text
          if (vjBanner.trim()) {
            ctx.fillStyle = 'rgba(255,255,255,0.88)';
            ctx.font = 'bold 10px monospace';
            ctx.textAlign = 'center';
            ctx.fillText(vjBanner.toUpperCase(), w / 2, 16);
          }
        }
      }
      raf = window.requestAnimationFrame(draw);
    };
    raf = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(raf);
  }, [activeTab, vjMode, vjBanner, vuLevels, crossfader]);

  const effectiveCf = hamsterReverse ? 1 - crossfader : crossfader;
  const { gainA, gainB } = getCrossfaderGains(effectiveCf, crossfaderCurve);

  const renderVuColumns = () => {
    const segs = 12;
    const drawStack = (level: number, colorA: string) => {
      const litCount = Math.round(Math.min(1, level * 1.25) * segs);
      return (
        <div className="flex flex-col-reverse gap-[2px] h-28 justify-start">
          {Array.from({ length: segs }).map((_, i) => {
            const lit = i < litCount;
            const col = i >= 10 ? '#EF4444' : i >= 7 ? '#F59E0B' : colorA;
            return (
              <span
                key={i}
                className="w-2.5 h-1.5 rounded-[1px] transition-colors"
                style={{ backgroundColor: lit ? col : '#141519' }}
              />
            );
          })}
        </div>
      );
    };
    return (
      <div className="flex items-center justify-center gap-1.5 px-1 py-2 bg-[#16171B] border border-[#2C2E34] rounded">
        {drawStack(vuLevels.a, '#22D3EE')}
        {drawStack(vuLevels.b, '#EF4444')}
      </div>
    );
  };

  const renderAudioChannelControls = (deck: VdjDeckModel, isA: boolean) => {
    const accent = isA ? '#22D3EE' : '#EF4444';
    const gainVal = (deck.trimGain - 0.3) / 1.2;
    const filterNorm = (deck.filterSweep + 1) / 2;

    return (
      <div className="flex flex-col items-center gap-2">
        <VdjRotaryKnob
          label="GAIN"
          value={gainVal}
          defaultValue={0.583}
          accentColor={accent}
          size={32}
          onChange={(v) => onUpdateDeck(deck.id, (d) => ({ ...d, trimGain: 0.3 + v * 1.2 }))}
        />

        {eqMode === 'MODERN_STEMS' ? (
          <>
            <VdjRotaryKnob
              label="VOCAL"
              value={deck.stems.vocals}
              defaultValue={1}
              accentColor={accent}
              size={32}
              onChange={(v) =>
                onUpdateDeck(deck.id, (d) => ({ ...d, stems: { ...d.stems, vocals: v } }))
              }
            />
            <VdjRotaryKnob
              label="INSTRU"
              value={deck.stems.melody}
              defaultValue={1}
              accentColor={accent}
              size={32}
              onChange={(v) =>
                onUpdateDeck(deck.id, (d) => ({ ...d, stems: { ...d.stems, melody: v } }))
              }
            />
            <VdjRotaryKnob
              label="BEAT"
              value={deck.stems.drums * 0.5 + deck.stems.bass * 0.5}
              defaultValue={1}
              accentColor={accent}
              size={32}
              onChange={(v) =>
                onUpdateDeck(deck.id, (d) => ({
                  ...d,
                  stems: { ...d.stems, drums: v, bass: v },
                }))
              }
            />
          </>
        ) : (
          <>
            <VdjRotaryKnob
              label="HIGH"
              value={(deck.highEq + 30) / 36}
              defaultValue={30 / 36}
              accentColor={accent}
              bipolar
              size={32}
              onChange={(v) =>
                onUpdateDeck(deck.id, (d) => ({ ...d, highEq: Math.round(v * 36 - 30) }))
              }
            />
            <VdjRotaryKnob
              label="MID"
              value={(deck.midEq + 30) / 36}
              defaultValue={30 / 36}
              accentColor={accent}
              bipolar
              size={32}
              onChange={(v) =>
                onUpdateDeck(deck.id, (d) => ({ ...d, midEq: Math.round(v * 36 - 30) }))
              }
            />
            <VdjRotaryKnob
              label="LOW"
              value={(deck.lowEq + 30) / 36}
              defaultValue={30 / 36}
              accentColor={accent}
              bipolar
              size={32}
              onChange={(v) =>
                onUpdateDeck(deck.id, (d) => ({ ...d, lowEq: Math.round(v * 36 - 30) }))
              }
            />
          </>
        )}

        <VdjRotaryKnob
          label={isA ? 'HELIX' : 'FILTER'}
          value={filterNorm}
          defaultValue={0.5}
          accentColor={accent}
          bipolar
          size={32}
          onChange={(v) =>
            onUpdateDeck(deck.id, (d) => ({ ...d, filterSweep: Number((v * 2 - 1).toFixed(2)) }))
          }
        />
      </div>
    );
  };

  return (
    <div className="bg-[#232428] border border-[#33353D] rounded-lg p-2 flex flex-col justify-between gap-2 select-none">
      {/* Top 4 Mixer Mode Tabs (Screenshot 1 & 3 exact) */}
      <div className="grid grid-cols-4 border border-[#32343C] rounded overflow-hidden bg-[#191A1E]">
        {(['AUDIO', 'VIDEO', 'SCRATCH', 'MASTER'] as VdjMixerTab[]).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => onChangeTab(tab)}
            className={`py-1.5 text-[9px] font-mono font-bold transition-colors ${
              activeTab === tab
                ? 'bg-[#2C2E35] text-slate-100 border-b-2 border-cyan-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* TAB 1: AUDIO (Screenshot 3 signature mixer) */}
      {activeTab === 'AUDIO' && (
        <div className="space-y-2 flex-1 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-1 px-1">
            <span className="text-[8px] font-mono text-slate-400">EQ MODE</span>
            <button
              type="button"
              onClick={() =>
                onChangeEqMode(eqMode === 'MODERN_STEMS' ? 'CLASSIC_EQ' : 'MODERN_STEMS')
              }
              className="px-1.5 py-0.5 rounded bg-[#18191D] border border-[#383A42] text-[9px] font-mono font-semibold text-cyan-300 hover:text-white"
              title="Toggle between ModernEQ (Vocal/Instru/Beat Stems) and Classic 3-Band EQ"
            >
              {eqMode === 'MODERN_STEMS' ? 'STEMS 2.0' : 'HI/MID/LOW'}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1 items-center">
            {renderAudioChannelControls(deckA, true)}
            <div className="flex flex-col items-center justify-center gap-2">
              {renderVuColumns()}
              <button
                type="button"
                onClick={onToggleMixFx}
                className={`px-1.5 py-1 rounded border text-[8px] font-mono font-bold flex items-center gap-0.5 ${
                  mixFxLinked
                    ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                    : 'bg-[#18191D] border-[#383A42] text-slate-400'
                }`}
                title="Link FX sweeps directly to crossfader movement"
              >
                <Sparkles className="w-2.5 h-2.5" />
                <span>MIX FX</span>
              </button>
            </div>
            {renderAudioChannelControls(deckB, false)}
          </div>

          {/* Vertical Glowing Channel Faders + Cue Headphones */}
          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#2E3038]">
            {(
              [
                { id: 'A' as DeckId, vol: channelVolA, cue: deckA.cueMonitor, isA: true },
                { id: 'B' as DeckId, vol: channelVolB, cue: deckB.cueMonitor, isA: false },
              ]
            ).map(({ id, vol, cue, isA }) => (
              <div key={id} className="flex flex-col items-center gap-1.5">
                <div className="flex items-center gap-1.5 w-full justify-center">
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={vol}
                    onChange={(e) => onChangeChannelVol(id, Number(e.target.value))}
                    aria-label={`Deck ${id} channel fader`}
                    className={`w-full h-2 cursor-pointer ${
                      isA ? 'accent-cyan-400' : 'accent-red-500'
                    }`}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onUpdateDeck(id, (d) => ({ ...d, cueMonitor: !d.cueMonitor }))}
                  className={`w-full py-1 rounded border flex items-center justify-center gap-1 text-[9px] font-mono font-bold ${
                    cue
                      ? isA
                        ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                        : 'bg-red-500/30 border-red-400 text-red-200'
                      : 'bg-[#18191D] border-[#383A42] text-slate-400'
                  }`}
                  title={`Pre-Fader Cue Deck ${id}`}
                >
                  <Headphones className="w-3 h-3" />
                  <span>CUE {id}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: MASTER (Exact Screenshot 1 center!) */}
      {activeTab === 'MASTER' && (
        <div className="space-y-2.5 flex-1 flex flex-col justify-between">
          {/* Top Knobs Row */}
          <div className="grid grid-cols-4 gap-1 bg-[#1A1B1F] border border-[#2C2E34] rounded-lg p-2">
            <VdjRotaryKnob
              label="MASTER"
              value={masterVolume / 1.2}
              defaultValue={0.7}
              accentColor="#6366F1"
              size={34}
              onChange={(v) => onChangeMasterVolume(Number((v * 1.2).toFixed(2)))}
            />
            <VdjRotaryKnob
              label="VOL"
              value={headphoneVolume}
              defaultValue={0.65}
              accentColor="#22D3EE"
              size={32}
              onChange={onChangeHeadphoneVolume}
            />
            <VdjRotaryKnob
              label="MIX"
              value={cueMix}
              defaultValue={0.35}
              accentColor="#22D3EE"
              size={32}
              onChange={onChangeCueMix}
            />
            <VdjRotaryKnob
              label="MIC VOL"
              value={micVolume}
              defaultValue={0.7}
              accentColor="#EF4444"
              size={32}
              onChange={onChangeMicVolume}
            />
          </div>

          {/* Master Effect & Mic Switches */}
          <div className="grid grid-cols-12 gap-1.5 items-stretch">
            <div className="col-span-3 flex flex-col gap-1">
              <button
                type="button"
                onClick={() => onChangeMasterVolume(masterVolume > 0.05 ? 0 : 0.85)}
                className={`flex-1 rounded border text-[9px] font-mono font-bold ${
                  masterVolume > 0.05
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                    : 'bg-[#18191D] border-[#383A42] text-slate-500'
                }`}
              >
                ON
              </button>
              <button
                type="button"
                onClick={onToggleRecordMix}
                className={`flex-1 rounded border text-[9px] font-mono font-bold ${
                  recordingMix
                    ? 'bg-red-500/30 border-red-400 text-red-200 animate-pulse'
                    : 'bg-[#18191D] border-[#383A42] text-slate-400'
                }`}
              >
                REC
              </button>
            </div>

            <div className="col-span-6 bg-[#1A1B1F] border border-[#2C2E34] rounded-lg p-1.5 flex flex-col justify-center gap-1">
              <div className="text-[8px] font-mono text-slate-400 text-center">MASTER EFFECT</div>
              <select
                value={masterFxName}
                onChange={(e) => onChangeMasterFxName(e.target.value as VdjEffectId)}
                aria-label="Master bus effect"
                className="w-full px-1.5 py-1 rounded bg-[#272930] border border-[#3C3E47] text-[10px] font-mono text-slate-100"
              >
                {(['Cut', 'Echo', 'Flanger', 'Phaser', 'Reverb', 'Filter'] as VdjEffectId[]).map(
                  (fx) => (
                    <option key={fx} value={fx}>
                      {fx.toUpperCase()}
                    </option>
                  )
                )}
              </select>
              <button
                type="button"
                onClick={onToggleMasterFx}
                className={`py-0.5 rounded border text-[9px] font-mono font-bold ${
                  masterFxEnabled
                    ? 'bg-cyan-500 text-slate-950 border-cyan-300'
                    : 'bg-[#25272E] border-[#383A42] text-slate-400'
                }`}
              >
                {masterFxEnabled ? 'FX ACTIVE' : 'BYPASSED'}
              </button>
            </div>

            <div className="col-span-3 flex flex-col gap-1">
              <button
                type="button"
                onClick={onToggleMic}
                className={`flex-1 rounded border text-[9px] font-mono font-bold flex items-center justify-center gap-0.5 ${
                  micEnabled
                    ? 'bg-red-500 text-white border-red-300'
                    : 'bg-[#18191D] border-[#383A42] text-slate-400'
                }`}
                title="Enable Live DJ Talkover Microphone"
              >
                <Mic className="w-2.5 h-2.5" />
                <span>{micEnabled ? 'LIVE' : 'MIC'}</span>
              </button>
              <button
                type="button"
                onClick={onToggleRecordMix}
                className="flex-1 rounded border bg-[#18191D] border-[#383A42] text-[9px] font-mono text-slate-400"
              >
                TALK
              </button>
            </div>
          </div>

          {/* RECORD / BROADCAST MODULE */}
          <div className="bg-[#1A1B1F] border border-[#2C2E34] rounded-lg p-2 space-y-1.5">
            <div className="text-[8px] font-mono tracking-wider text-slate-400 text-center">
              RECORD / BROADCAST
            </div>
            <div className="bg-[#0E0F13] border border-[#282A32] rounded px-2 py-2 text-center text-[10px] font-mono text-slate-300 min-h-[34px] flex items-center justify-center">
              {broadcasting ? (
                <span className="text-red-300 flex items-center gap-1.5 animate-pulse">
                  <Radio className="w-3 h-3" />
                  LIVE ICECAST · 192 kbps MP3 STREAM
                </span>
              ) : recordingMix ? (
                <span className="text-amber-300 animate-pulse">● RECORDING MASTER MIX...</span>
              ) : (
                <span className="text-slate-500">Ready to Record or Go Live</span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={onToggleRecordMix}
                className={`py-1 rounded border text-[9px] font-mono font-bold ${
                  recordingMix
                    ? 'bg-red-600 text-white border-red-400'
                    : 'bg-[#272930] hover:bg-[#353740] border-[#3B3D46] text-slate-200'
                }`}
              >
                REC
              </button>
              <button
                type="button"
                onClick={onToggleBroadcast}
                className={`py-1 rounded border text-[9px] font-mono font-bold ${
                  broadcasting
                    ? 'bg-emerald-600 text-white border-emerald-400'
                    : 'bg-[#272930] hover:bg-[#353740] border-[#3B3D46] text-slate-200'
                }`}
              >
                BCAST
              </button>
              {recordedMixUrl ? (
                <a
                  href={recordedMixUrl}
                  download={recordedMixFilename}
                  className="py-1 rounded border bg-cyan-500/20 border-cyan-400 text-[9px] font-mono font-bold text-cyan-200 flex items-center justify-center gap-0.5"
                >
                  <Download className="w-2.5 h-2.5" />
                  <span>FILE</span>
                </a>
              ) : (
                <button
                  type="button"
                  onClick={onToggleRecordMix}
                  className="py-1 rounded border bg-[#272930] border-[#3B3D46] text-[9px] font-mono font-bold text-slate-400"
                >
                  FILE
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: VIDEO / VISUALIZER MIXING */}
      {activeTab === 'VIDEO' && (
        <div className="space-y-2 flex-1 flex flex-col justify-between">
          <div className="flex items-center justify-between text-[9px] font-mono text-slate-400">
            <span className="flex items-center gap-1 text-cyan-300 font-bold">
              <Video className="w-3 h-3" />
              VJ OUTPUT PREVIEW
            </span>
            <select
              value={vjMode}
              onChange={(e) => setVjMode(e.target.value as 'spectrum' | 'tunnel' | 'kaleido')}
              className="px-1.5 py-0.5 rounded bg-[#18191D] border border-[#383A42] text-[9px] text-slate-200"
            >
              <option value="spectrum">Spectrum Bars</option>
              <option value="tunnel">Club Tunnel</option>
              <option value="kaleido">Pulse Rings</option>
            </select>
          </div>
          <canvas
            ref={vjCanvasRef}
            width={220}
            height={118}
            className="w-full h-[118px] rounded border border-[#2C2E34] bg-black"
          />
          <input
            type="text"
            value={vjBanner}
            onChange={(e) => setVjBanner(e.target.value)}
            placeholder="Screen text overlay..."
            className="w-full px-2 py-1 rounded bg-[#15161A] border border-[#32343C] text-[10px] font-mono text-slate-200 focus:outline-none focus:border-cyan-400"
          />
        </div>
      )}

      {/* TAB 4: SCRATCH TURNTABLIST TOOLS */}
      {activeTab === 'SCRATCH' && (
        <div className="space-y-2 flex-1 flex flex-col justify-between">
          <div className="flex items-center justify-between text-[9px] font-mono">
            <span className="text-red-400 font-bold flex items-center gap-1">
              <Disc3 className="w-3 h-3" />
              SCRATCH DNA
            </span>
            <button
              type="button"
              onClick={onToggleHamster}
              className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${
                hamsterReverse
                  ? 'bg-red-500/30 border-red-400 text-red-200'
                  : 'bg-[#18191D] border-[#383A42] text-slate-400'
              }`}
              title="Reverse crossfader A/B direction (Hamster style)"
            >
              HAMSTER: {hamsterReverse ? 'REV' : 'STD'}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1">
            {(['cut', 'blend', 'smooth'] as CrossfaderCurve[]).map((crv) => (
              <button
                key={crv}
                type="button"
                onClick={() => onChangeCrossfaderCurve(crv)}
                className={`py-1 rounded border text-[9px] font-mono font-bold uppercase ${
                  crossfaderCurve === crv
                    ? 'bg-red-600/30 border-red-400 text-red-200'
                    : 'bg-[#18191D] border-[#383A42] text-slate-400'
                }`}
              >
                {crv}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: 'scratch_chirp', label: 'Chirp Cut' },
                { id: 'spinback', label: 'Spinback' },
                { id: 'rim_roll', label: 'Transform' },
                { id: 'laser', label: 'Flare Zp' },
              ] as const
            ).map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => onTriggerScratchFx(sc.id)}
                className="py-2.5 rounded bg-[#18191D] hover:bg-red-500/20 border border-[#383A42] hover:border-red-400 text-[10px] font-mono font-bold text-slate-200"
              >
                {sc.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ALWAYS-VISIBLE BOTTOM CROSSFADER (with Cyan/Red fill matching Screenshot 3 + 2-finger gesture) */}
      <div
        className="bg-[#18191D] border border-[#2C2E34] rounded-lg p-2 space-y-1 touch-none"
        onTouchStart={(e) => {
          if (e.touches.length === 2) {
            const avg = (e.touches[0].clientX + e.touches[1].clientX) / 2;
            twoFingerRef.current = { startX: avg, startCf: crossfader };
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && twoFingerRef.current) {
            e.preventDefault();
            const avg = (e.touches[0].clientX + e.touches[1].clientX) / 2;
            onChangeCrossfader(
              Math.max(0, Math.min(1, twoFingerRef.current.startCf + (avg - twoFingerRef.current.startX) / 220))
            );
          }
        }}
        onTouchEnd={() => {
          twoFingerRef.current = null;
        }}
      >
        <div className="flex items-center justify-between text-[9px] font-mono">
          <span className="text-cyan-400 font-bold">A {Math.round(gainA * 100)}%</span>
          <button
            type="button"
            onClick={() =>
              onChangeCrossfaderCurve(
                crossfaderCurve === 'blend' ? 'cut' : crossfaderCurve === 'cut' ? 'smooth' : 'blend'
              )
            }
            className="text-slate-400 hover:text-white flex items-center gap-0.5"
            title="Cycle Crossfader Curve"
          >
            <Sliders className="w-2.5 h-2.5" />
            <span>{crossfaderCurve.toUpperCase()}</span>
          </button>
          <span className="text-red-400 font-bold">B {Math.round(gainB * 100)}%</span>
        </div>

        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={crossfader}
          onChange={(e) => onChangeCrossfader(Number(e.target.value))}
          onDoubleClick={() => onChangeCrossfader(0.5)}
          aria-label="Master Crossfader"
          className="w-full h-2 cursor-pointer accent-slate-200"
        />

        <div className="grid grid-cols-3 gap-1 text-[8px] font-mono">
          <button
            type="button"
            onClick={() => onChangeCrossfader(0)}
            className="py-0.5 rounded bg-[#24262C] text-cyan-300 border border-[#34363E]"
          >
            DECK A
          </button>
          <button
            type="button"
            onClick={() => onChangeCrossfader(0.5)}
            className="py-0.5 rounded bg-[#24262C] text-slate-300 border border-[#34363E]"
          >
            CENTER
          </button>
          <button
            type="button"
            onClick={() => onChangeCrossfader(1)}
            className="py-0.5 rounded bg-[#24262C] text-red-300 border border-[#34363E]"
          >
            DECK B
          </button>
        </div>
      </div>
    </div>
  );
}
