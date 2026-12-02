import { useState } from 'react';
import {
  Eye,
  EyeOff,
  Headphones,
  Search,
  Sliders,
  Volume2,
  Download,
  Sparkles,
  Plus,
  Layers,
  Power,
  Scissors,
  Trash2,
} from 'lucide-react';
import type {
  CreatorPersonaId,
  InstrumentId,
  MasterChainState,
  MidiNote,
  ProEffectsRackState,
  StudioTrack,
  TimelineClip,
  TrackBusId,
} from '../../types/studioPro';
import { getAudioContext } from '../../audio/studioAudio';
import { encodeAudioBufferToWavBlob, renderStudioMixOffline, triggerFileDownload } from '../../audio/exportEncoders';
import { RotaryKnob } from './RotaryKnob';

interface CakewalkInspectorDockProps {
  projectTitle: string;
  bpm: number;
  persona: CreatorPersonaId;
  tracks: StudioTrack[];
  selectedTrack: StudioTrack | null;
  selectedClip: TimelineClip | null;
  masterChain: MasterChainState;
  selectedInstrument: InstrumentId;
  onSelectTrack: (trackId: string) => void;
  onUpdateTrack: (trackId: string, updater: (t: StudioTrack) => StudioTrack, recordHistory?: boolean) => void;
  onUpdateClip: (trackId: string, clipId: string, updater: (c: TimelineClip) => TimelineClip) => void;
  onSplitSelectedClip: () => void;
  onDeleteSelectedClip: () => void;
  onSelectInstrument: (inst: InstrumentId) => void;
  onInsertMidiNotes: (notes: MidiNote[], label: string) => void;
  onBounceAudioToTrack: (
    kind: StudioTrack['kind'],
    buffer: AudioBuffer,
    clipName: string,
    licenseType?: TimelineClip['licenseType']
  ) => void;
  onSwitchToConsoleView: () => void;
  onStatusMessage: (msg: string) => void;
}

type InspectorTab = 'inspect' | 'tracks' | 'sounds' | 'export';

const BUS_ROWS: { id: TrackBusId; code: string; name: string; color: string }[] = [
  { id: 'main', code: 'A', name: 'Master Stereo Out', color: '#F59E0B' },
  { id: 'drums_bus', code: 'B', name: 'Drums & Low End Bus', color: '#A855F7' },
  { id: 'vocal_bus', code: 'C', name: 'Lead & Backing Vocal Bus', color: '#EC4899' },
  { id: 'inst_bus', code: 'D', name: 'Keys & Synth Bus', color: '#38BDF8' },
];

const CHORD_PACKS: {
  id: string;
  label: string;
  persona: string;
  pitches: number[][];
}[] = [
  {
    id: 'neo_soul',
    label: 'Neo-Soul Rhodes (Am9 → Dm9 → G13 → Cmaj7)',
    persona: 'Songwriter / Beat Maker',
    pitches: [
      [57, 60, 64, 67, 71],
      [50, 53, 57, 60, 64],
      [55, 59, 62, 65, 69],
      [48, 52, 55, 59, 62],
    ],
  },
  {
    id: 'afropop_lift',
    label: 'Afropop Sunrise (Fmaj7 → G6 → Em7 → Am7)',
    persona: 'Songwriter / Producer',
    pitches: [
      [53, 57, 60, 64],
      [55, 59, 62, 64],
      [52, 55, 59, 62],
      [57, 60, 64, 67],
    ],
  },
  {
    id: 'cinematic_score',
    label: 'Cinematic Epic Strings (Cm → Abmaj7 → Fm9 → Gsus4)',
    persona: 'Composer',
    pitches: [
      [48, 55, 60, 63, 67],
      [44, 51, 56, 60, 67],
      [41, 48, 53, 56, 60],
      [43, 50, 55, 60, 62],
    ],
  },
];

async function synthesizeStudioFoleyBuffer(
  kind: 'riser' | 'sub_drop' | 'podcast_chime' | 'vinyl_hit'
): Promise<AudioBuffer> {
  const sr = 44100;
  const dur = kind === 'riser' ? 2.0 : kind === 'sub_drop' ? 1.6 : 1.0;
  const offline = new OfflineAudioContext(2, Math.floor(sr * dur), sr);

  if (kind === 'sub_drop') {
    const osc = offline.createOscillator();
    const g = offline.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, 0);
    osc.frequency.exponentialRampToValueAtTime(32, 1.45);
    g.gain.setValueAtTime(0.9, 0);
    g.gain.exponentialRampToValueAtTime(0.001, 1.55);
    osc.connect(g).connect(offline.destination);
    osc.start(0);
    osc.stop(dur);
  } else if (kind === 'riser') {
    const noiseLen = Math.floor(sr * dur);
    const nBuf = offline.createBuffer(1, noiseLen, sr);
    const data = nBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) data[i] = Math.random() * 2 - 1;
    const src = offline.createBufferSource();
    src.buffer = nBuf;
    const filter = offline.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 4.5;
    filter.frequency.setValueAtTime(180, 0);
    filter.frequency.exponentialRampToValueAtTime(6400, dur - 0.1);
    const g = offline.createGain();
    g.gain.setValueAtTime(0.02, 0);
    g.gain.exponentialRampToValueAtTime(0.65, dur - 0.12);
    g.gain.linearRampToValueAtTime(0.001, dur);
    src.connect(filter).connect(g).connect(offline.destination);
    src.start(0);
  } else if (kind === 'podcast_chime') {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const osc = offline.createOscillator();
      const g = offline.createGain();
      osc.type = 'triangle';
      const t0 = idx * 0.08;
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.26, t0);
      g.gain.exponentialRampToValueAtTime(0.001, dur - 0.04);
      osc.connect(g).connect(offline.destination);
      osc.start(t0);
      osc.stop(dur);
    });
  } else {
    // Punchy textured vinyl snare/impact hit
    const osc = offline.createOscillator();
    const g = offline.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210, 0);
    osc.frequency.exponentialRampToValueAtTime(55, 0.28);
    g.gain.setValueAtTime(0.7, 0);
    g.gain.exponentialRampToValueAtTime(0.001, 0.45);
    osc.connect(g).connect(offline.destination);
    osc.start(0);
    osc.stop(0.5);
  }

  return offline.startRendering();
}

export function CakewalkInspectorDock({
  projectTitle,
  bpm,
  persona,
  tracks,
  selectedTrack,
  selectedClip,
  masterChain,
  selectedInstrument,
  onSelectTrack,
  onUpdateTrack,
  onUpdateClip,
  onSplitSelectedClip,
  onDeleteSelectedClip,
  onSelectInstrument,
  onInsertMidiNotes,
  onBounceAudioToTrack,
  onSwitchToConsoleView,
  onStatusMessage,
}: CakewalkInspectorDockProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>('inspect');
  const [trackSubMode, setTrackSubMode] = useState<'tracks' | 'buses'>('tracks');
  const [trackSearch, setTrackSearch] = useState('');
  const [exportingWav, setExportingWav] = useState(false);

  const patchFx = (updater: (fx: ProEffectsRackState) => ProEffectsRackState) => {
    if (!selectedTrack) return;
    onUpdateTrack(selectedTrack.id, (t) => ({ ...t, effects: updater(t.effects) }), true);
  };

  const handleQuickExportMix = async (bitDepth: 16 | 24, normalizePodcast = false) => {
    setExportingWav(true);
    try {
      const hasAnyClip = tracks.some((t) => !t.muted && t.clips.length > 0);
      if (!hasAnyClip) {
        onStatusMessage('Add or bounce at least one audio/beat clip before exporting mixdown.');
        return;
      }
      const boostChain: MasterChainState = normalizePodcast
        ? { ...masterChain, outputGainDb: Math.min(6, masterChain.outputGainDb + 3.5), limiterCeilingDb: -1.0 }
        : masterChain;
      const buf = await renderStudioMixOffline(tracks, boostChain, { sampleRate: 44100 });
      if (!buf) {
        onStatusMessage('No audible tracks rendered in the current mixdown.');
        return;
      }
      const blob = encodeAudioBufferToWavBlob(buf, bitDepth);
      const slug = projectTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'sounddeck-mix';
      triggerFileDownload(blob, `${slug}-${bpm}bpm-${bitDepth}bit.wav`);
      onStatusMessage(
        normalizePodcast
          ? `Exported Podcast Loudness-Normalized WAV (-1 dB ceiling).`
          : `Exported ${bitDepth}-bit Master Mixdown (.WAV).`
      );
    } finally {
      setExportingWav(false);
    }
  };

  const handleExportStems = async () => {
    setExportingWav(true);
    try {
      let count = 0;
      for (const trk of tracks) {
        if (trk.clips.length === 0) continue;
        const buf = await renderStudioMixOffline(tracks, masterChain, {
          sampleRate: 44100,
          onlyTrackId: trk.id,
          includeMasterChain: false,
        });
        if (!buf) continue;
        const blob = encodeAudioBufferToWavBlob(buf, 24);
        const slug = trk.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        triggerFileDownload(blob, `stem-${slug}.wav`);
        count++;
      }
      onStatusMessage(
        count > 0
          ? `Exported ${count} individual track stem WAV files.`
          : 'No tracks currently have clips to export as stems.'
      );
    } finally {
      setExportingWav(false);
    }
  };

  const filteredTracks = tracks.filter((t) =>
    t.name.toLowerCase().includes(trackSearch.trim().toLowerCase())
  );

  return (
    <aside className="w-full xl:w-[272px] shrink-0 rounded-xl bg-[#0D1017] border border-slate-800/90 flex flex-col overflow-hidden">
      {/* Top 4-Tab Switcher (Inspect / Tracks / Sounds / Export) */}
      <div className="grid grid-cols-4 border-b border-slate-800 bg-[#121620]">
        {(
          [
            { id: 'inspect', label: 'Inspect' },
            { id: 'tracks', label: 'Tracks' },
            { id: 'sounds', label: 'Sounds' },
            { id: 'export', label: 'Export' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`py-2.5 text-[11px] font-semibold transition-colors border-b-2 whitespace-nowrap ${
              activeTab === tab.id
                ? 'text-slate-100 border-amber-400 bg-[#171C28]'
                : 'text-slate-400 border-transparent hover:text-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Body */}
      <div className="p-3 space-y-3 overflow-y-auto max-h-[760px]">
        {/* TAB 1: CAKEWALK NEXT STYLE INSPECTOR + ROUTING + CLIP FX */}
        {activeTab === 'inspect' && selectedTrack && (
          <>
            {/* Track Identity & Arm/Monitor */}
            <div className="space-y-2 pb-2.5 border-b border-slate-800/80">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-400">Track Inspector</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateTrack(selectedTrack.id, (t) => ({ ...t, armed: !t.armed }), false)
                    }
                    className={`w-6 h-6 rounded-full text-[10px] font-mono font-bold border flex items-center justify-center ${
                      selectedTrack.armed
                        ? 'bg-red-500 border-red-400 text-white'
                        : 'bg-[#090B10] border-slate-700 text-slate-400'
                    }`}
                    title="Record Arm Track"
                  >
                    R
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateTrack(
                        selectedTrack.id,
                        (t) => ({ ...t, monitorInput: !t.monitorInput }),
                        false
                      )
                    }
                    className={`w-6 h-6 rounded-full border flex items-center justify-center ${
                      selectedTrack.monitorInput
                        ? 'bg-sky-500/25 border-sky-400 text-sky-300'
                        : 'bg-[#090B10] border-slate-700 text-slate-400'
                    }`}
                    title="Input Monitor"
                  >
                    <Headphones className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <input
                type="text"
                value={selectedTrack.name}
                onChange={(e) =>
                  onUpdateTrack(selectedTrack.id, (t) => ({ ...t, name: e.target.value }), false)
                }
                aria-label="Selected track name"
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs font-semibold text-slate-100 focus:outline-none focus:border-amber-500"
              />
            </div>

            {/* Effects & Giant Grit Dial (Cakewalk Next signature right panel) */}
            <div className="space-y-2.5 pb-3 border-b border-slate-800/80">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-amber-400" />
                  <span>Effects &amp; Grit</span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    patchFx((fx) => ({ ...fx, bypassAll: !fx.bypassAll }))
                  }
                  className={`px-2 py-0.5 rounded text-[10px] font-mono border flex items-center gap-1 ${
                    !selectedTrack.effects.bypassAll
                      ? 'bg-red-500/20 border-red-500/40 text-red-300'
                      : 'bg-[#090B10] border-slate-800 text-slate-500'
                  }`}
                >
                  <Power className="w-2.5 h-2.5" />
                  <span>{selectedTrack.effects.bypassAll ? 'Bypassed' : 'Live'}</span>
                </button>
              </div>

              {/* 6-Knob Macro Strip */}
              <div className="p-2 rounded-lg bg-[#090B10] border border-slate-800/80 space-y-2">
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span className="font-semibold text-slate-300">Studio Rack Macro</span>
                  <span className="font-mono">{persona.replace('_', ' ')}</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <RotaryKnob
                    label="Reverb"
                    value={Math.round(selectedTrack.effects.reverb.mix * 100)}
                    min={0}
                    max={100}
                    step={1}
                    defaultValue={24}
                    size={38}
                    accentColor="#38BDF8"
                    unit="%"
                    onChange={(v) =>
                      patchFx((fx) => ({
                        ...fx,
                        reverb: { ...fx.reverb, enabled: v > 0, mix: v / 100 },
                      }))
                    }
                  />
                  <RotaryKnob
                    label="Delay"
                    value={Math.round(selectedTrack.effects.delay.mix * 100)}
                    min={0}
                    max={100}
                    step={1}
                    defaultValue={22}
                    size={38}
                    accentColor="#A855F7"
                    unit="%"
                    onChange={(v) =>
                      patchFx((fx) => ({
                        ...fx,
                        delay: { ...fx.delay, enabled: v > 0, mix: v / 100 },
                      }))
                    }
                  />
                  <RotaryKnob
                    label="Chorus"
                    value={Math.round(selectedTrack.effects.chorus.mix * 100)}
                    min={0}
                    max={100}
                    step={1}
                    defaultValue={28}
                    size={38}
                    accentColor="#10B981"
                    unit="%"
                    onChange={(v) =>
                      patchFx((fx) => ({
                        ...fx,
                        chorus: { ...fx.chorus, enabled: v > 0, mix: v / 100 },
                      }))
                    }
                  />
                  <RotaryKnob
                    label="Low Pass"
                    value={selectedTrack.effects.distortion.toneHz}
                    min={800}
                    max={12000}
                    step={100}
                    defaultValue={4200}
                    size={38}
                    accentColor="#94A3B8"
                    formatValue={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${v}`)}
                    onChange={(v) =>
                      patchFx((fx) => ({
                        ...fx,
                        distortion: { ...fx.distortion, toneHz: v },
                      }))
                    }
                  />
                  <RotaryKnob
                    label="Comp Thr"
                    value={selectedTrack.effects.compressor.thresholdDb}
                    min={-40}
                    max={0}
                    step={1}
                    defaultValue={-18}
                    size={38}
                    accentColor="#F59E0B"
                    unit="dB"
                    onChange={(v) =>
                      patchFx((fx) => ({
                        ...fx,
                        compressor: { ...fx.compressor, enabled: true, thresholdDb: v },
                      }))
                    }
                  />
                  <RotaryKnob
                    label="Track Gain"
                    value={Math.round(selectedTrack.volumeGain * 100)}
                    min={0}
                    max={140}
                    step={2}
                    defaultValue={90}
                    size={38}
                    accentColor="#E2E8F0"
                    unit="%"
                    onChange={(v) =>
                      onUpdateTrack(
                        selectedTrack.id,
                        (t) => ({ ...t, volumeGain: v / 100 }),
                        false
                      )
                    }
                  />
                </div>
              </div>

              {/* Signature Giant "Grit" Drive Dial */}
              <div className="p-2.5 rounded-lg bg-[#090B10] border border-slate-800/80 flex flex-col items-center space-y-1.5">
                <div className="w-full flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-200">Grit Saturation</span>
                  <button
                    type="button"
                    onClick={() =>
                      patchFx((fx) => ({
                        ...fx,
                        distortion: { ...fx.distortion, enabled: !fx.distortion.enabled },
                      }))
                    }
                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                      selectedTrack.effects.distortion.enabled
                        ? 'bg-orange-500/20 border-orange-500/40 text-orange-300'
                        : 'bg-[#121620] border-slate-800 text-slate-500'
                    }`}
                  >
                    {selectedTrack.effects.distortion.enabled ? 'ON' : 'OFF'}
                  </button>
                </div>
                <RotaryKnob
                  label="Grit Drive"
                  value={selectedTrack.effects.distortion.drive}
                  min={0}
                  max={100}
                  step={1}
                  defaultValue={25}
                  size={66}
                  accentColor="#F97316"
                  unit="%"
                  onChange={(v) =>
                    patchFx((fx) => ({
                      ...fx,
                      distortion: {
                        ...fx.distortion,
                        enabled: v > 2,
                        drive: v,
                        mix: Math.min(0.85, Math.max(0.15, v / 110)),
                      },
                    }))
                  }
                />
              </div>
            </div>

            {/* Routing Matrix (In -> Out -> Bus Sends) */}
            <div className="space-y-2 pb-3 border-b border-slate-800/80 text-xs">
              <div className="text-[11px] font-semibold text-slate-300">Routing &amp; Sends</div>
              <div className="grid grid-cols-[44px_1fr] items-center gap-2">
                <span className="text-[10px] font-mono text-slate-500">→ In</span>
                <select
                  value={selectedTrack.inputSource || 'Stereo In 1/2'}
                  onChange={(e) =>
                    onUpdateTrack(
                      selectedTrack.id,
                      (t) => ({ ...t, inputSource: e.target.value }),
                      false
                    )
                  }
                  aria-label="Track input source"
                  className="px-2 py-1 rounded bg-[#090B10] border border-slate-800 text-[11px] text-slate-200"
                >
                  <option value="Stereo In 1/2">Stereo In 1/2</option>
                  <option value="Mic Preamp 1 (48V)">Mic Preamp 1 (48V)</option>
                  <option value="Guitar Hi-Z In 2">Guitar Hi-Z In 2</option>
                  <option value="MIDI Omni / Synth">MIDI Omni / Synth</option>
                </select>

                <span className="text-[10px] font-mono text-slate-500">Out →</span>
                <select
                  value={selectedTrack.busRoute || 'main'}
                  onChange={(e) =>
                    onUpdateTrack(
                      selectedTrack.id,
                      (t) => ({ ...t, busRoute: e.target.value as TrackBusId }),
                      false
                    )
                  }
                  aria-label="Track output bus"
                  className="px-2 py-1 rounded bg-[#090B10] border border-slate-800 text-[11px] text-slate-200"
                >
                  {BUS_ROWS.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code}: {b.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Non-Destructive Selected Clip / Region FX Inspector */}
            {selectedClip ? (
              <div className="p-2.5 rounded-lg bg-[#090B10] border border-sky-500/30 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-sky-300 truncate">
                    Region FX: {selectedClip.name}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={onSplitSelectedClip}
                      className="p-1 rounded bg-[#151923] text-sky-300 hover:bg-slate-800"
                      title="Split Clip at Playhead"
                    >
                      <Scissors className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={onDeleteSelectedClip}
                      className="p-1 rounded bg-[#151923] text-slate-400 hover:text-red-400"
                      title="Delete Clip"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <RotaryKnob
                    label="Clip Gain"
                    value={selectedClip.gainDb ?? 0}
                    min={-18}
                    max={12}
                    step={0.5}
                    defaultValue={0}
                    size={34}
                    accentColor="#38BDF8"
                    unit="dB"
                    onChange={(v) =>
                      onUpdateClip(selectedTrack.id, selectedClip.id, (c) => ({ ...c, gainDb: v }))
                    }
                  />
                  <RotaryKnob
                    label="Fade In"
                    value={selectedClip.fadeInSec ?? 0}
                    min={0}
                    max={3}
                    step={0.05}
                    defaultValue={0}
                    size={34}
                    accentColor="#10B981"
                    unit="s"
                    onChange={(v) =>
                      onUpdateClip(selectedTrack.id, selectedClip.id, (c) => ({ ...c, fadeInSec: v }))
                    }
                  />
                  <RotaryKnob
                    label="Fade Out"
                    value={selectedClip.fadeOutSec ?? 0}
                    min={0}
                    max={3}
                    step={0.05}
                    defaultValue={0}
                    size={34}
                    accentColor="#A855F7"
                    unit="s"
                    onChange={(v) =>
                      onUpdateClip(selectedTrack.id, selectedClip.id, (c) => ({ ...c, fadeOutSec: v }))
                    }
                  />
                </div>
              </div>
            ) : (
              <div className="p-2 rounded-lg bg-[#090B10] border border-slate-800/70 text-[11px] text-slate-500">
                Click any clip on the timeline to adjust non-destructive Clip Gain and Fade In/Out envelopes.
              </div>
            )}
          </>
        )}

        {/* TAB 2: SONAR TRACK MANAGER & BUS VIEW */}
        {activeTab === 'tracks' && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#090B10] border border-slate-800">
              <button
                type="button"
                onClick={() => setTrackSubMode('tracks')}
                className={`py-1 rounded text-[11px] font-semibold ${
                  trackSubMode === 'tracks'
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Track View ({tracks.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setTrackSubMode('buses');
                }}
                className={`py-1 rounded text-[11px] font-semibold ${
                  trackSubMode === 'buses'
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Bus Matrix ({BUS_ROWS.length})
              </button>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
              <input
                type="text"
                value={trackSearch}
                onChange={(e) => setTrackSearch(e.target.value)}
                placeholder="Filter tracks..."
                aria-label="Filter tracks"
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
              />
            </div>

            {trackSubMode === 'tracks' ? (
              <div className="space-y-1">
                {filteredTracks.map((t, idx) => {
                  const isSel = selectedTrack?.id === t.id;
                  return (
                    <div
                      key={t.id}
                      onClick={() => onSelectTrack(t.id)}
                      className={`px-2 py-1.5 rounded-lg border flex items-center justify-between gap-1.5 cursor-pointer text-[11px] ${
                        isSel
                          ? 'bg-[#171D2B] border-sky-500/40 text-slate-100'
                          : 'bg-[#090B10] border-slate-800/80 text-slate-300 hover:bg-[#121620]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateTrack(
                              t.id,
                              (tr) => ({ ...tr, hiddenInTimeline: !tr.hiddenInTimeline }),
                              false
                            );
                          }}
                          className="text-slate-500 hover:text-slate-200"
                          title="Show/Hide Track in Timeline"
                        >
                          {t.hiddenInTimeline ? (
                            <EyeOff className="w-3 h-3" />
                          ) : (
                            <Eye className="w-3 h-3 text-sky-400" />
                          )}
                        </button>
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: t.color }}
                        />
                        <span className="font-mono text-[10px] text-slate-500">{idx + 1}</span>
                        <span className="truncate font-medium">{t.name}</span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0 font-mono text-[10px]">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateTrack(t.id, (tr) => ({ ...tr, muted: !tr.muted }), false);
                          }}
                          className={`w-4 h-4 rounded ${
                            t.muted ? 'bg-red-500/30 text-red-300' : 'text-slate-500 hover:text-slate-200'
                          }`}
                        >
                          M
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateTrack(t.id, (tr) => ({ ...tr, solo: !tr.solo }), false);
                          }}
                          className={`w-4 h-4 rounded ${
                            t.solo ? 'bg-sky-500 text-slate-950 font-bold' : 'text-slate-500 hover:text-slate-200'
                          }`}
                        >
                          S
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateTrack(t.id, (tr) => ({ ...tr, armed: !tr.armed }), false);
                          }}
                          className={`w-4 h-4 rounded ${
                            t.armed ? 'bg-red-600 text-white' : 'text-slate-500 hover:text-slate-200'
                          }`}
                        >
                          R
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-1.5">
                {BUS_ROWS.map((b) => {
                  const routedCount = tracks.filter((t) => (t.busRoute || 'main') === b.id).length;
                  return (
                    <div
                      key={b.id}
                      className="p-2 rounded-lg bg-[#090B10] border border-slate-800 flex items-center justify-between text-[11px]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-5 h-5 rounded font-mono text-[10px] font-bold flex items-center justify-center text-slate-950 shrink-0"
                          style={{ backgroundColor: b.color }}
                        >
                          {b.code}
                        </span>
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-200 truncate">{b.name}</div>
                          <div className="text-[10px] font-mono text-slate-500">
                            {routedCount} routed track{routedCount === 1 ? '' : 's'}
                          </div>
                        </div>
                      </div>
                      <Volume2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </div>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={onSwitchToConsoleView}
              className="w-full py-2 rounded-lg bg-[#151A28] hover:bg-[#1C2336] border border-sky-500/30 text-xs font-semibold text-sky-300 flex items-center justify-center gap-1.5"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Open Full Console Mixer</span>
            </button>
          </div>
        )}

        {/* TAB 3: CAKEWALK NEXT SOUNDS BROWSER + PERSONA GENERATORS */}
        {activeTab === 'sounds' && (
          <div className="space-y-3 text-xs">
            <div>
              <div className="text-[11px] font-semibold text-slate-300 mb-1.5">
                Tone Instruments (Piano Roll)
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'rhodes_ep', label: 'Rhodes EP' },
                    { id: '808_sub', label: '808 Sub' },
                    { id: 'kalimba_log', label: 'Kalimba Log' },
                    { id: 'brass_stab', label: 'Brass Stab' },
                    { id: 'gospel_organ', label: 'Gospel Organ' },
                    { id: 'synth_lead', label: 'Synth Lead' },
                  ] as const
                ).map((inst) => (
                  <button
                    key={inst.id}
                    type="button"
                    onClick={() => onSelectInstrument(inst.id)}
                    className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium text-left truncate ${
                      selectedInstrument === inst.id
                        ? 'bg-sky-500/20 border-sky-500/50 text-sky-200'
                        : 'bg-[#090B10] border-slate-800 text-slate-300 hover:bg-[#141824]'
                    }`}
                  >
                    {inst.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>Chord Progressions (MIDI)</span>
              </div>
              {CHORD_PACKS.map((pack) => (
                <button
                  key={pack.id}
                  type="button"
                  onClick={() => {
                    const notes: MidiNote[] = [];
                    pack.pitches.forEach((chord, barIdx) => {
                      chord.forEach((pitch, nIdx) => {
                        notes.push({
                          id: `ch_${pack.id}_${barIdx}_${nIdx}_${Date.now()}`,
                          pitch,
                          startStep: barIdx * 8,
                          durationSteps: 7,
                          velocity: 0.78,
                          instrument: selectedInstrument,
                        });
                      });
                    });
                    onInsertMidiNotes(notes, pack.label);
                  }}
                  className="w-full p-2 rounded-lg bg-[#090B10] hover:bg-[#151923] border border-slate-800 text-left space-y-0.5"
                >
                  <div className="text-[11px] font-semibold text-slate-200">{pack.label}</div>
                  <div className="text-[10px] text-slate-500">{pack.persona}</div>
                </button>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-emerald-400" />
                <span>Synth Foley &amp; Transition FX</span>
              </div>
              {(
                [
                  { id: 'riser', label: 'Studio Sweep Riser (2s)' },
                  { id: 'sub_drop', label: 'Cinematic 808 Sub Drop' },
                  { id: 'podcast_chime', label: 'Podcast Segment Chime' },
                  { id: 'vinyl_hit', label: 'Analog Impact Hit' },
                ] as const
              ).map((fxItem) => (
                <button
                  key={fxItem.id}
                  type="button"
                  onClick={async () => {
                    const ctx = getAudioContext();
                    if (ctx.state === 'suspended') await ctx.resume();
                    const buf = await synthesizeStudioFoleyBuffer(fxItem.id);
                    onBounceAudioToTrack(
                      selectedTrack?.kind || 'audio',
                      buf,
                      fxItem.label,
                      'original_synth'
                    );
                    onStatusMessage(`Synthesized "${fxItem.label}" onto timeline.`);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg bg-[#090B10] hover:bg-[#151923] border border-slate-800 flex items-center justify-between text-[11px] text-slate-200"
                >
                  <span>{fxItem.label}</span>
                  <span className="text-[10px] font-mono text-emerald-400">+ Timeline</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: QUICK EXPORT HUB (CAKEWALK NEXT STYLE) */}
        {activeTab === 'export' && (
          <div className="space-y-2.5 text-xs">
            <div className="p-2.5 rounded-lg bg-[#090B10] border border-slate-800 space-y-1">
              <div className="text-[11px] font-semibold text-slate-200">Session Mixdown</div>
              <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                {projectTitle} · {bpm} BPM · {tracks.length} Tracks
              </div>
            </div>

            <button
              type="button"
              disabled={exportingWav}
              onClick={() => void handleQuickExportMix(24, false)}
              className="w-full py-2.5 px-3 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exportingWav ? 'Rendering Mix...' : 'Export 24-Bit Master (.WAV)'}</span>
            </button>

            <button
              type="button"
              disabled={exportingWav}
              onClick={() => void handleQuickExportMix(16, true)}
              className="w-full py-2 px-3 rounded-lg bg-[#151923] hover:bg-slate-800 border border-sky-500/40 text-sky-300 font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Podcast (-16 LUFS Loud)</span>
            </button>

            <button
              type="button"
              disabled={exportingWav}
              onClick={() => void handleExportStems()}
              className="w-full py-2 px-3 rounded-lg bg-[#090B10] hover:bg-[#151923] border border-slate-800 text-slate-200 font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Layers className="w-3.5 h-3.5 text-purple-400" />
              <span>Export Track Stems (.WAV)</span>
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
