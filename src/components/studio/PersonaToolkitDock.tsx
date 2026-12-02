import { useState } from 'react';
import {
  BookOpen,
  Disc3,
  Headphones,
  Mic,
  Music,
  Sliders,
  Sparkles,
  Volume2,
  Waves,
} from 'lucide-react';
import type {
  ArrangerSectionBlock,
  CreatorPersonaId,
  InstrumentId,
  LyricCueBlock,
  MidiNote,
  StudioTrack,
  TimelineClip,
} from '../../types/studioPro';
import { PRO_CHANNEL_PRESETS, createDefaultProChannelState } from '../../audio/proChannelStrip';
import { getAudioContext } from '../../audio/studioAudio';

interface PersonaToolkitDockProps {
  persona: CreatorPersonaId;
  bpm: number;
  timeSignature: '4/4' | '3/4' | '6/8';
  sections: ArrangerSectionBlock[];
  lyricCues: LyricCueBlock[];
  tracks: StudioTrack[];
  selectedTrack: StudioTrack | null;
  selectedInstrument: InstrumentId;
  onSelectPersona: (p: CreatorPersonaId) => void;
  onAddLyricCue: (startBar: number, text: string) => void;
  onAddSection: (name: string, bars: number, chordHint?: string) => void;
  onInsertMidiNotes: (notes: MidiNote[], summary: string) => void;
  onApplyGainStagingAll: () => void;
  onApplyPodcastChainAll: () => void;
  onBounceAudioToTrack: (
    kind: StudioTrack['kind'],
    buffer: AudioBuffer,
    clipName: string,
    licenseType?: TimelineClip['licenseType']
  ) => void;
  onOpenAdsrModal: () => void;
  onStatusMessage: (msg: string) => void;
}

const SCALE_FORMULAS: Record<string, { label: string; intervals: number[] }> = {
  minor_pent: { label: 'A Minor Pentatonic', intervals: [57, 60, 62, 64, 67, 69, 72] },
  dorian: { label: 'D Dorian (Afro-Jazz)', intervals: [50, 52, 53, 55, 57, 59, 60, 62] },
  harmonic_min: { label: 'C Harmonic Minor (Cinematic)', intervals: [48, 50, 51, 53, 55, 56, 59, 60] },
  major_9: { label: 'F Major 9 (Gospel / Soul)', intervals: [53, 57, 60, 64, 67] },
};

async function renderTextureClip(type: 'pad' | 'bell' | 'bumper'): Promise<AudioBuffer> {
  const sr = 44100;
  const dur = type === 'pad' ? 3.5 : type === 'bumper' ? 2.2 : 1.5;
  const offline = new OfflineAudioContext(2, Math.floor(sr * dur), sr);

  if (type === 'pad') {
    [130.81, 196.0, 233.08, 293.66].forEach((freq) => {
      const osc = offline.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      const filter = offline.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(320, 0);
      filter.frequency.exponentialRampToValueAtTime(1600, 1.5);
      filter.frequency.exponentialRampToValueAtTime(420, dur);
      const g = offline.createGain();
      g.gain.setValueAtTime(0.001, 0);
      g.gain.linearRampToValueAtTime(0.12, 0.9);
      g.gain.linearRampToValueAtTime(0.001, dur);
      osc.connect(filter).connect(g).connect(offline.destination);
      osc.start(0);
      osc.stop(dur);
    });
  } else if (type === 'bell') {
    const carrier = offline.createOscillator();
    const mod = offline.createOscillator();
    const modGain = offline.createGain();
    const outGain = offline.createGain();
    carrier.frequency.value = 587.33;
    mod.frequency.value = 1468.3;
    modGain.gain.setValueAtTime(450, 0);
    modGain.gain.exponentialRampToValueAtTime(10, 1.1);
    outGain.gain.setValueAtTime(0.45, 0);
    outGain.gain.exponentialRampToValueAtTime(0.001, dur);
    mod.connect(modGain).connect(carrier.frequency);
    carrier.connect(outGain).connect(offline.destination);
    mod.start(0);
    carrier.start(0);
    mod.stop(dur);
    carrier.stop(dur);
  } else {
    // Podcast broadcast bumper chord
    [220, 277.18, 329.63, 440].forEach((freq, i) => {
      const osc = offline.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const g = offline.createGain();
      const t0 = i * 0.06;
      g.gain.setValueAtTime(0.22, t0);
      g.gain.exponentialRampToValueAtTime(0.001, dur);
      osc.connect(g).connect(offline.destination);
      osc.start(t0);
      osc.stop(dur);
    });
  }

  return offline.startRendering();
}

export function PersonaToolkitDock({
  persona,
  bpm,
  timeSignature,
  sections,
  lyricCues,
  tracks,
  selectedTrack,
  selectedInstrument,
  onSelectPersona,
  onAddLyricCue,
  onAddSection,
  onInsertMidiNotes,
  onApplyGainStagingAll,
  onApplyPodcastChainAll,
  onBounceAudioToTrack,
  onOpenAdsrModal,
  onStatusMessage,
}: PersonaToolkitDockProps) {
  const [lyricDraftBar, setLyricDraftBar] = useState(1);
  const [lyricDraftText, setLyricDraftText] = useState('');
  const [sectionDraftName, setSectionDraftName] = useState('Chorus 2');
  const [sectionDraftChord, setSectionDraftChord] = useState('Am - F - C - G');
  const [selectedScaleKey, setSelectedScaleKey] = useState<string>('dorian');

  const secPerBar =
    (60 / Math.max(40, bpm)) * (timeSignature === '3/4' ? 3 : timeSignature === '6/8' ? 3 : 4);

  const exportPodcastChapters = () => {
    const lines = sections.map((sec) => {
      const startSec = Math.max(0, (sec.startBar - 1) * secPerBar);
      const mins = Math.floor(startSec / 60);
      const secs = Math.floor(startSec % 60);
      return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')} — ${sec.name}`;
    });
    const text = lines.join('\n');
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
    }
    onStatusMessage(`Copied ${sections.length} podcast episode chapter timestamps to clipboard.`);
  };

  const generateArpFromScale = () => {
    const scale = SCALE_FORMULAS[selectedScaleKey] || SCALE_FORMULAS.dorian;
    const notes: MidiNote[] = [];
    for (let step = 0; step < 32; step += 2) {
      const pitch = scale.intervals[(step / 2) % scale.intervals.length];
      notes.push({
        id: `arp_${step}_${Date.now()}`,
        pitch,
        startStep: step,
        durationSteps: 2,
        velocity: step % 8 === 0 ? 0.92 : 0.72,
        instrument: selectedInstrument,
      });
    }
    onInsertMidiNotes(notes, `${scale.label} Arpeggio`);
  };

  return (
    <div className="space-y-3 text-xs">
      {/* Persona Selector Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'songwriter', label: 'Songwriters', icon: BookOpen },
              { id: 'beat_maker', label: 'Beat Makers', icon: Disc3 },
              { id: 'composer', label: 'Composers', icon: Music },
              { id: 'podcaster', label: 'Podcasters', icon: Mic },
              { id: 'mix_engineer', label: 'Mix Engineers', icon: Sliders },
              { id: 'sound_designer', label: 'Sound Designers', icon: Waves },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = persona === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectPersona(item.id)}
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap ${
                  active
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                    : 'bg-[#090B10] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
        <span className="text-[11px] font-mono text-slate-400">
          Active Track: {selectedTrack?.name || 'None'}
        </span>
      </div>

      {/* Role-Specific Live Workbench */}
      {persona === 'songwriter' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="p-3 rounded-lg bg-[#090B10] border border-slate-800 space-y-2">
            <div className="font-semibold text-slate-200">Bar-Synced Lyric Cue Writer</div>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-[11px] text-slate-400">
                <span>Bar</span>
                <input
                  type="number"
                  min={1}
                  max={64}
                  value={lyricDraftBar}
                  onChange={(e) => setLyricDraftBar(Math.max(1, Number(e.target.value) || 1))}
                  className="w-12 px-1.5 py-1 rounded bg-[#151923] border border-slate-800 text-slate-100 font-mono tabular-nums"
                />
              </label>
              <input
                type="text"
                value={lyricDraftText}
                onChange={(e) => setLyricDraftText(e.target.value)}
                placeholder="Type vocal line for this bar..."
                className="flex-1 px-2.5 py-1 rounded bg-[#151923] border border-slate-800 text-slate-100"
              />
              <button
                type="button"
                onClick={() => {
                  if (!lyricDraftText.trim()) return;
                  onAddLyricCue(lyricDraftBar, lyricDraftText.trim());
                  setLyricDraftText('');
                  setLyricDraftBar((b) => b + 2);
                }}
                className="px-3 py-1 rounded bg-amber-500 text-slate-950 font-bold"
              >
                Add Cue
              </button>
            </div>
            <div className="text-[11px] text-slate-400">
              {lyricCues.length} bar-locked lyric blocks active on the Lyrics Track above.
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[#090B10] border border-slate-800 space-y-2">
            <div className="font-semibold text-slate-200">Song Section &amp; Chord Map</div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={sectionDraftName}
                onChange={(e) => setSectionDraftName(e.target.value)}
                placeholder="Section (e.g. Pre-Chorus)"
                className="w-32 px-2 py-1 rounded bg-[#151923] border border-slate-800 text-slate-100"
              />
              <input
                type="text"
                value={sectionDraftChord}
                onChange={(e) => setSectionDraftChord(e.target.value)}
                placeholder="Chords (Am - F - C - G)"
                className="flex-1 px-2 py-1 rounded bg-[#151923] border border-slate-800 text-slate-100 font-mono"
              />
              <button
                type="button"
                onClick={() => onAddSection(sectionDraftName.trim() || 'Section', 4, sectionDraftChord)}
                className="px-3 py-1 rounded bg-sky-500/20 border border-sky-500/40 text-sky-200 font-semibold"
              >
                + Section
              </button>
            </div>
          </div>
        </div>
      )}

      {persona === 'podcaster' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <div className="p-3 rounded-lg bg-[#090B10] border border-slate-800 space-y-2">
            <div className="font-semibold text-slate-200">Broadcast Voice Chain</div>
            <p className="text-[11px] text-slate-400">
              Applies 110 Hz high-pass rumble cut, AudioWorklet noise gate, and PC2A optical leveling across vocal tracks.
            </p>
            <button
              type="button"
              onClick={onApplyPodcastChainAll}
              className="px-3 py-1.5 rounded bg-amber-500 text-slate-950 font-bold"
            >
              Apply Broadcast Voice Strip
            </button>
          </div>
          <div className="p-3 rounded-lg bg-[#090B10] border border-slate-800 space-y-2">
            <div className="font-semibold text-slate-200">Show Notes Chapter Export</div>
            <p className="text-[11px] text-slate-400">
              Converts your Arranger Sections directly into MM:SS podcast episode chapter markers.
            </p>
            <button
              type="button"
              onClick={exportPodcastChapters}
              className="px-3 py-1.5 rounded bg-sky-500/20 border border-sky-500/40 text-sky-200 font-semibold"
            >
              Copy Chapter Timestamps ({sections.length})
            </button>
          </div>
          <div className="p-3 rounded-lg bg-[#090B10] border border-slate-800 space-y-2">
            <div className="font-semibold text-slate-200">Podcast Intro / Ad Bumper</div>
            <p className="text-[11px] text-slate-400">
              Generate a clean stereo chord bumper directly onto the selected track.
            </p>
            <button
              type="button"
              onClick={async () => {
                const ctx = getAudioContext();
                if (ctx.state === 'suspended') await ctx.resume();
                const buf = await renderTextureClip('bumper');
                onBounceAudioToTrack('audio', buf, 'Podcast Intro Bumper', 'original_synth');
              }}
              className="px-3 py-1.5 rounded bg-[#151923] border border-slate-700 text-slate-200 font-semibold"
            >
              + Insert Bumper Audio
            </button>
          </div>
        </div>
      )}

      {persona === 'composer' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="p-3 rounded-lg bg-[#090B10] border border-slate-800 space-y-2">
            <div className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>Scale Lock &amp; Motif Arpeggiator</span>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={selectedScaleKey}
                onChange={(e) => setSelectedScaleKey(e.target.value)}
                aria-label="Select musical scale"
                className="flex-1 px-2.5 py-1.5 rounded bg-[#151923] border border-slate-800 text-slate-100"
              >
                {Object.entries(SCALE_FORMULAS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={generateArpFromScale}
                className="px-3 py-1.5 rounded bg-sky-500/20 border border-sky-500/40 text-sky-200 font-semibold whitespace-nowrap"
              >
                Write 2-Bar Motif
              </button>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[#090B10] border border-slate-800 space-y-2">
            <div className="font-semibold text-slate-200">Warm Atmospheric Pad Layer</div>
            <p className="text-[11px] text-slate-400">
              Synthesizes a stereo lush filtered saw pad directly to your Instrument track for scoring beds.
            </p>
            <button
              type="button"
              onClick={async () => {
                const ctx = getAudioContext();
                if (ctx.state === 'suspended') await ctx.resume();
                const buf = await renderTextureClip('pad');
                onBounceAudioToTrack('instrument', buf, 'Cinematic Saw Pad Bed', 'original_synth');
              }}
              className="px-3 py-1.5 rounded bg-amber-500 text-slate-950 font-bold"
            >
              + Bounce Pad Texture
            </button>
          </div>
        </div>
      )}

      {persona === 'mix_engineer' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <div className="p-3 rounded-lg bg-[#090B10] border border-slate-800 space-y-2">
            <div className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Auto Gain Staging (-18 dBFS)</span>
            </div>
            <p className="text-[11px] text-slate-400">
              Balances all {tracks.length} channel faders to clean headroom unity before master bus limiting.
            </p>
            <button
              type="button"
              onClick={onApplyGainStagingAll}
              className="px-3 py-1.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 font-semibold"
            >
              Balance Mix Headroom
            </button>
          </div>

          <div className="p-3 rounded-lg bg-[#090B10] border border-slate-800 space-y-2">
            <div className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Headphones className="w-3.5 h-3.5 text-sky-400" />
              <span>Active ProChannel Presets</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(PRO_CHANNEL_PRESETS)
                .slice(0, 4)
                .map(([key, item]) => (
                  <span
                    key={key}
                    className="text-[10px] font-mono text-slate-300 px-2 py-0.5 rounded bg-[#151923] border border-slate-800"
                  >
                    {item.label}
                  </span>
                ))}
            </div>
            <div className="text-[10px] text-slate-500">
              Select any preset directly in the left ProChannel Strip.
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[#090B10] border border-slate-800 space-y-1.5">
            <div className="font-semibold text-slate-200">Mix Bus Routing Summary</div>
            <div className="text-[11px] font-mono text-slate-400 space-y-0.5 tabular-nums">
              <div>Tracks Active: {tracks.filter((t) => !t.muted).length} / {tracks.length}</div>
              <div>Solo Engaged: {tracks.some((t) => t.solo) ? 'YES' : 'NO'}</div>
              <div>ProChannel Default: {createDefaultProChannelState().pc2aGain}% Gain</div>
            </div>
          </div>
        </div>
      )}

      {(persona === 'sound_designer' || persona === 'beat_maker') && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <div className="p-3 rounded-lg bg-[#090B10] border border-slate-800 space-y-2">
            <div className="font-semibold text-slate-200">Per-Pad ADSR Envelope Lab</div>
            <p className="text-[11px] text-slate-400">
              Sculpt Attack transients, Decay punch, Sustain hold, and Release tails across all 32 studio pads.
            </p>
            <button
              type="button"
              onClick={onOpenAdsrModal}
              className="px-3 py-1.5 rounded bg-amber-500 text-slate-950 font-bold"
            >
              Open ADSR Envelope Shaper
            </button>
          </div>

          <div className="p-3 rounded-lg bg-[#090B10] border border-slate-800 space-y-2">
            <div className="font-semibold text-slate-200">FM Bell &amp; Percussive Synthesis</div>
            <p className="text-[11px] text-slate-400">
              Render metallic FM synthesis transients onto the timeline for layering or chopping.
            </p>
            <button
              type="button"
              onClick={async () => {
                const ctx = getAudioContext();
                if (ctx.state === 'suspended') await ctx.resume();
                const buf = await renderTextureClip('bell');
                onBounceAudioToTrack(
                  selectedTrack?.kind || 'audio',
                  buf,
                  'FM Metallic Pluck Hit',
                  'original_synth'
                );
              }}
              className="px-3 py-1.5 rounded bg-sky-500/20 border border-sky-500/40 text-sky-200 font-semibold"
            >
              + Synthesize FM Bell
            </button>
          </div>

          <div className="p-3 rounded-lg bg-[#090B10] border border-slate-800 space-y-2">
            <div className="font-semibold text-slate-200">Atmospheric Texture Pad</div>
            <p className="text-[11px] text-slate-400">
              Create harmonic evolving textures ready for Grit saturation &amp; reverse slicing.
            </p>
            <button
              type="button"
              onClick={async () => {
                const ctx = getAudioContext();
                if (ctx.state === 'suspended') await ctx.resume();
                const buf = await renderTextureClip('pad');
                onBounceAudioToTrack('instrument', buf, 'Granular Sweep Texture', 'original_synth');
              }}
              className="px-3 py-1.5 rounded bg-[#151923] border border-slate-700 text-slate-200 font-semibold"
            >
              + Render Sweep Texture
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
