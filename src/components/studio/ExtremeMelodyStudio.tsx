import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import {
  Play,
  Square,
  Layers,
  Trash2,
  Sliders,
  Grid,
  Music2,
  RefreshCw,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Copy,
  Shuffle,
  Zap,
  Volume2,
  VolumeX,
  Wand2,
  Compass,
} from 'lucide-react';
import type { BeatStepDetail, InstrumentId, MidiNote } from '../../types/studioPro';
import {
  INSTRUMENT_CATALOG,
  auditionMidiNoteWithTone,
  auditionChordWithTone,
  midiToNoteName,
  renderMidiNotesToAudioBuffer,
  triggerMidiNoteVoice,
} from '../../audio/toneInstruments';
import {
  DRUM_PADS,
  clearMasterPlaybackMetadata,
  ensureStudioAudioResumed,
  getAudioContext,
  getStudioMasterNode,
  renderFinePatternToBuffer,
  setMasterPlaybackMetadata,
  triggerFineDrumStep,
  triggerMetronomeClick,
  triggerSynthPad,
  type DrumPadId,
} from '../../audio/studioAudio';
import { GENRE_KITS, getGenreKit, type GenreKitId } from '../../audio/genreKits';

interface ExtremeMelodyStudioProps {
  bpm: number;
  musicalKey: string;
  kitPreset: GenreKitId;
  pattern: Record<string, boolean[]>;
  midiNotes: MidiNote[];
  selectedInstrument: InstrumentId;
  onSelectInstrument: (inst: InstrumentId) => void;
  onSelectKitPreset: (kitId: GenreKitId) => void;
  onChangePattern: (pat: Record<string, boolean[]>) => void;
  onChangeMidiNotes: (notes: MidiNote[]) => void;
  onBounceToTimeline: (
    buffer: AudioBuffer,
    clipName: string,
    trackKind?: 'instrument' | 'drums' | 'audio'
  ) => void;
  onStatusMessage: (msg: string) => void;
}

const SCALE_ROOTS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

const MUSICAL_SCALES: {
  id: string;
  name: string;
  intervals: number[];
  vibe: string;
}[] = [
  { id: 'natural_minor', name: 'Natural Minor (Aeolian)', intervals: [0, 2, 3, 5, 7, 8, 10], vibe: 'Dark Melodic / R&B' },
  { id: 'minor_pentatonic', name: 'Minor Pentatonic', intervals: [0, 3, 5, 7, 10], vibe: 'Afrobeat / Trap / Soul' },
  { id: 'dorian', name: 'Dorian Mode', intervals: [0, 2, 3, 5, 7, 9, 10], vibe: 'Amapiano / Neo-Soul' },
  { id: 'harmonic_minor', name: 'Harmonic Minor', intervals: [0, 2, 3, 5, 7, 8, 11], vibe: 'Drill / Cinematic' },
  { id: 'phrygian', name: 'Phrygian Mode', intervals: [0, 1, 3, 5, 7, 8, 10], vibe: 'Dark Trap / Flamenco' },
  { id: 'major_pentatonic', name: 'Major Pentatonic', intervals: [0, 2, 4, 7, 9], vibe: 'Highlife / Gospel' },
  { id: 'mixolydian', name: 'Mixolydian Mode', intervals: [0, 2, 4, 5, 7, 9, 10], vibe: 'Afro-Funk / Dancehall' },
  { id: 'blues', name: 'Blues Scale', intervals: [0, 3, 5, 6, 7, 10], vibe: 'Gospel / Grit Funk' },
  { id: 'lydian', name: 'Lydian Mode', intervals: [0, 2, 4, 6, 7, 9, 11], vibe: 'Ambient / Synthwave' },
  { id: 'hirajoshi', name: 'Hirajoshi Pentatonic', intervals: [0, 2, 3, 7, 8], vibe: 'Exotic Plucked / Ambient' },
];

const ROOT_SEMITONES: Record<string, number> = {
  C: 60,
  'C#': 61,
  D: 62,
  'D#': 63,
  E: 64,
  F: 65,
  'F#': 66,
  G: 67,
  'G#': 68,
  A: 69,
  'A#': 70,
  B: 71,
};

type ChordStampId = 'single' | 'triad' | 'power5' | 'sus2' | 'sus4' | 'min7' | 'maj7' | 'add9';

const CHORD_STAMPS: { id: ChordStampId; label: string; scaleDegrees: number[] }[] = [
  { id: 'single', label: 'Single Note', scaleDegrees: [0] },
  { id: 'triad', label: 'Scale Triad', scaleDegrees: [0, 2, 4] },
  { id: 'power5', label: 'Power 5th + Oct', scaleDegrees: [0, 4, 7] },
  { id: 'sus2', label: 'Sus2 Voicing', scaleDegrees: [0, 1, 4] },
  { id: 'sus4', label: 'Sus4 Voicing', scaleDegrees: [0, 3, 4] },
  { id: 'min7', label: '7th Chord', scaleDegrees: [0, 2, 4, 6] },
  { id: 'maj7', label: 'Open 7th Spread', scaleDegrees: [0, 4, 6, 9] },
  { id: 'add9', label: 'Lush Add9', scaleDegrees: [0, 2, 4, 8] },
];

type PianoTool = 'draw' | 'glide' | 'ratchet' | 'erase';
type ExpressionLaneMode = 'velocity' | 'microShiftPct' | 'ratchet' | 'probability';
type BeatBrushMode = 'toggle' | 'velocity' | 'ratchet' | 'flam' | 'probability' | 'microShiftPct';
type PlayMode = 'both' | 'melody' | 'beats';

type GeneratorProfile =
  | 'wave'
  | 'afro_kalimba'
  | 'neosoul'
  | 'drill_808'
  | 'call_response'
  | 'fibonacci';

type GeneratorScope = 'lead' | 'chords_melody' | 'bass_glide' | 'full_trio';

const TOTAL_STEPS = 32;

// Bjorklund Euclidean rhythm distribution: evenly spaces `pulses` hits across `steps` slots
function generateEuclideanPattern(pulses: number, steps: number, rotation = 0): boolean[] {
  const safeSteps = Math.max(1, Math.min(32, steps));
  const k = Math.max(0, Math.min(safeSteps, pulses));
  if (k === 0) return Array(safeSteps).fill(false);
  if (k === safeSteps) return Array(safeSteps).fill(true);

  const pattern: boolean[] = [];
  let bucket = 0;
  for (let i = 0; i < safeSteps; i++) {
    bucket += k;
    if (bucket >= safeSteps) {
      bucket -= safeSteps;
      pattern.push(true);
    } else {
      pattern.push(false);
    }
  }
  const rot = ((rotation % safeSteps) + safeSteps) % safeSteps;
  if (rot === 0) return pattern;
  return pattern.map((_, idx) => pattern[(idx - rot + safeSteps) % safeSteps]);
}

function makeDefaultStepDetail(): BeatStepDetail {
  return {
    velocity: 0.85,
    ratchet: 1,
    probability: 1,
    microShiftPct: 0,
    flam: false,
  };
}

function parseRootFromMusicalKey(musicalKey: string): { root: string; preferMinor: boolean } {
  const clean = musicalKey.trim();
  const match = clean.match(/^([A-G]#?)/i);
  const root = match ? match[1].toUpperCase() : 'A';
  const preferMinor = /min|m\b/i.test(clean) && !/maj/i.test(clean);
  return {
    root: SCALE_ROOTS.includes(root as (typeof SCALE_ROOTS)[number]) ? root : 'A',
    preferMinor,
  };
}

export function ExtremeMelodyStudio({
  bpm,
  musicalKey,
  kitPreset,
  pattern,
  midiNotes,
  selectedInstrument,
  onSelectInstrument,
  onSelectKitPreset,
  onChangePattern,
  onChangeMidiNotes,
  onBounceToTimeline,
  onStatusMessage,
}: ExtremeMelodyStudioProps) {
  const parsedKey = useMemo(() => parseRootFromMusicalKey(musicalKey), [musicalKey]);

  const [activeTab, setActiveTab] = useState<'melody' | 'beats' | 'generator'>('melody');
  const [scaleRoot, setScaleRoot] = useState<string>(parsedKey.root);
  const [selectedScaleId, setSelectedScaleId] = useState<string>(
    parsedKey.preferMinor ? 'natural_minor' : 'major_pentatonic'
  );
  const [scaleLockOnly, setScaleLockOnly] = useState<boolean>(true);

  // Melody Tool & Expression State
  const [pianoTool, setPianoTool] = useState<PianoTool>('draw');
  const [chordStamp, setChordStamp] = useState<ChordStampId>('single');
  const [noteDuration, setNoteDuration] = useState<number>(2);
  const [velocity, setVelocity] = useState<number>(0.85);
  const [defaultRatchet, setDefaultRatchet] = useState<1 | 2 | 3 | 4>(1);
  const [defaultGlide, setDefaultGlide] = useState<boolean>(false);
  const [expressionLane, setExpressionLane] = useState<ExpressionLaneMode>('velocity');

  // Shared Groove & Live Transport State
  const [swingPercent, setSwingPercent] = useState<number>(12);
  const [playMode, setPlayMode] = useState<PlayMode>('both');
  const [metronomeOn, setMetronomeOn] = useState<boolean>(false);
  const [isPlayingLoop, setIsPlayingLoop] = useState<boolean>(false);
  const [playheadStep, setPlayheadStep] = useState<number>(-1);
  const [bouncingMode, setBouncingMode] = useState<null | 'melody' | 'beats' | 'full'>(null);

  // Beat Pattern Matrix Fine State
  const [beatStepCount, setBeatStepCount] = useState<16 | 32>(16);
  const [beatBrush, setBeatBrush] = useState<BeatBrushMode>('toggle');
  const [stepDetails, setStepDetails] = useState<Record<string, BeatStepDetail[]>>({});
  const [mutedLanes, setMutedLanes] = useState<Record<string, boolean>>({});
  const [soloLane, setSoloLane] = useState<string | null>(null);
  const [euclideanLane, setEuclideanLane] = useState<string | null>(null);
  const [eucPulses, setEucPulses] = useState<number>(5);
  const [eucSteps, setEucSteps] = useState<number>(16);
  const [eucRotation, setEucRotation] = useState<number>(0);

  // Extreme Composer State
  const [generatorProfile, setGeneratorProfile] = useState<GeneratorProfile>('afro_kalimba');
  const [generatorScope, setGeneratorScope] = useState<GeneratorScope>('chords_melody');
  const [generatorDensity, setGeneratorDensity] = useState<'sparse' | 'balanced' | 'dense'>('balanced');
  const [generatorRegister, setGeneratorRegister] = useState<'bass' | 'mid' | 'lead'>('mid');
  const [generatorHumanize, setGeneratorHumanize] = useState<boolean>(true);
  const [generatorReplace, setGeneratorReplace] = useState<boolean>(true);
  const [generatorSeed, setGeneratorSeed] = useState<number>(1);

  // Live Scheduler Refs so mid-playback edits reflect immediately
  const schedulerTimerRef = useRef<number | null>(null);
  const uiTimersRef = useRef<number[]>([]);
  const isPlayingRef = useRef(false);
  const nextNoteTimeRef = useRef(0);
  const currentStepRef = useRef(0);
  const lastPlaybackPitchByInstRef = useRef<Map<InstrumentId, number>>(new Map());

  const midiNotesRef = useRef(midiNotes);
  midiNotesRef.current = midiNotes;
  const patternRef = useRef(pattern);
  patternRef.current = pattern;
  const stepDetailsRef = useRef(stepDetails);
  stepDetailsRef.current = stepDetails;
  const mutedLanesRef = useRef(mutedLanes);
  mutedLanesRef.current = mutedLanes;
  const soloLaneRef = useRef(soloLane);
  soloLaneRef.current = soloLane;
  const bpmRef = useRef(bpm);
  bpmRef.current = bpm;
  const swingRef = useRef(swingPercent);
  swingRef.current = swingPercent;
  const kitRef = useRef(kitPreset);
  kitRef.current = kitPreset;
  const playModeRef = useRef(playMode);
  playModeRef.current = playMode;
  const metronomeRef = useRef(metronomeOn);
  metronomeRef.current = metronomeOn;
  const beatStepCountRef = useRef(beatStepCount);
  beatStepCountRef.current = beatStepCount;

  const activeScale = useMemo(
    () => MUSICAL_SCALES.find((s) => s.id === selectedScaleId) || MUSICAL_SCALES[0],
    [selectedScaleId]
  );

  // Scale-filtered pitch list (MIDI 36..88, highest on top)
  const scalePitchesAsc = useMemo(() => {
    const baseMidi = ROOT_SEMITONES[scaleRoot] ?? 69;
    const pitchClassSet = new Set(activeScale.intervals.map((iv) => (((baseMidi + iv) % 12) + 12) % 12));
    const list: number[] = [];
    for (let p = 36; p <= 88; p++) {
      if (pitchClassSet.has(p % 12)) {
        list.push(p);
      }
    }
    return list;
  }, [scaleRoot, activeScale]);

  const scalePitchSet = useMemo(() => new Set(scalePitchesAsc), [scalePitchesAsc]);

  const displayedPitches = useMemo(() => {
    if (scaleLockOnly) {
      return [...scalePitchesAsc].sort((a, b) => b - a);
    }
    const all: number[] = [];
    for (let p = 84; p >= 42; p--) {
      all.push(p);
    }
    return all;
  }, [scaleLockOnly, scalePitchesAsc]);

  // Stop live lookahead scheduler cleanly
  const stopLiveLoop = useCallback(() => {
    isPlayingRef.current = false;
    if (schedulerTimerRef.current !== null) {
      window.clearInterval(schedulerTimerRef.current);
      schedulerTimerRef.current = null;
    }
    uiTimersRef.current.forEach((id) => window.clearTimeout(id));
    uiTimersRef.current = [];
    setIsPlayingLoop(false);
    setPlayheadStep(-1);
    clearMasterPlaybackMetadata('Extreme Melody Studio');
  }, []);

  useEffect(() => {
    return () => {
      stopLiveLoop();
    };
  }, [stopLiveLoop]);

  const startLiveLoop = useCallback(async () => {
    await ensureStudioAudioResumed();
    const ctx = getAudioContext();
    const master = getStudioMasterNode(ctx);

    isPlayingRef.current = true;
    setIsPlayingLoop(true);
    currentStepRef.current = 0;
    nextNoteTimeRef.current = ctx.currentTime + 0.05;
    lastPlaybackPitchByInstRef.current.clear();

    setMasterPlaybackMetadata({
      artist: 'Extreme Melody Lab',
      title: `${scaleRoot} ${activeScale.name} · ${bpmRef.current} BPM`,
      source: 'Extreme Melody Studio',
      isPlaying: true,
    });

    const scheduleStep = (stepIndex: number, baseStepTime: number, stepSec: number) => {
      const swingOffset = stepIndex % 2 === 1 ? (swingRef.current / 100) * (stepSec * 0.65) : 0;
      const stepTime = baseStepTime + swingOffset;

      // Sync visual playhead on the step timestamp without blocking audio
      const delayMs = Math.max(0, (stepTime - ctx.currentTime) * 1000);
      const uiTimer = window.setTimeout(() => {
        if (isPlayingRef.current) {
          setPlayheadStep(stepIndex);
        }
      }, delayMs);
      uiTimersRef.current.push(uiTimer);
      if (uiTimersRef.current.length > 64) {
        uiTimersRef.current = uiTimersRef.current.slice(-32);
      }

      // Optional Metronome Click on quarter-note beats
      if (metronomeRef.current && stepIndex % 4 === 0) {
        triggerMetronomeClick(ctx, master, stepTime, stepIndex % 16 === 0, 0.45);
      }

      const mode = playModeRef.current;

      // Schedule Melody Notes starting on this step
      if (mode === 'both' || mode === 'melody') {
        const notesHere = midiNotesRef.current.filter((n) => n.startStep === stepIndex);
        notesHere.forEach((note, nIdx) => {
          const prob = note.probability ?? 1;
          if (prob < 1 && Math.random() > prob) return;
          const microSec = ((note.microShiftPct ?? 0) / 100) * stepSec;
          const when = Math.max(ctx.currentTime + 0.002, stepTime + microSec);
          const durSec = Math.max(0.06, note.durationSteps * stepSec);
          const prevPitch = lastPlaybackPitchByInstRef.current.get(note.instrument);
          const prevFreq = prevPitch !== undefined ? 440 * Math.pow(2, (prevPitch - 69) / 12) : undefined;
          lastPlaybackPitchByInstRef.current.set(note.instrument, note.pitch);

          const pan =
            note.instrument === '808_sub'
              ? 0
              : ((note.pitch - 60) / 24) * 0.25 + (nIdx % 2 === 0 ? -0.06 : 0.06);

          triggerMidiNoteVoice(ctx, master, note, when, durSec, prevFreq, pan);
        });
      }

      // Schedule Drum / Beat Pattern Matrix hits on this step
      if (mode === 'both' || mode === 'beats') {
        const curPattern = patternRef.current;
        const curDetails = stepDetailsRef.current;
        const mutes = mutedLanesRef.current;
        const solo = soloLaneRef.current;
        const beatWindow = beatStepCountRef.current;
        const beatIdx = stepIndex % beatWindow;

        Object.entries(curPattern).forEach(([padId, steps], laneIdx) => {
          if (solo && solo !== padId) return;
          if (mutes[padId]) return;
          const rowLen = Math.max(1, steps.length);
          const wrappedIdx = beatIdx % rowLen;
          if (!steps[wrappedIdx]) return;

          const detail = curDetails[padId]?.[wrappedIdx];
          triggerFineDrumStep(
            ctx,
            master,
            padId as DrumPadId,
            stepTime,
            stepSec,
            detail,
            undefined,
            kitRef.current,
            Date.now() + stepIndex * 19 + laneIdx * 43
          );
        });
      }
    };

    const tick = () => {
      if (!isPlayingRef.current) return;
      const stepSec = 60 / Math.max(40, Math.min(240, bpmRef.current)) / 4;
      const lookaheadSec = 0.11;
      while (nextNoteTimeRef.current < ctx.currentTime + lookaheadSec) {
        scheduleStep(currentStepRef.current, nextNoteTimeRef.current, stepSec);
        nextNoteTimeRef.current += stepSec;
        currentStepRef.current = (currentStepRef.current + 1) % TOTAL_STEPS;
      }
    };

    tick();
    schedulerTimerRef.current = window.setInterval(tick, 25);
  }, [activeScale.name, scaleRoot]);

  const togglePlayLoop = useCallback(() => {
    if (isPlayingLoop) {
      stopLiveLoop();
    } else {
      void startLiveLoop();
    }
  }, [isPlayingLoop, startLiveLoop, stopLiveLoop]);

  // Piano Roll Cell Interaction (Draw / Chord Stamp / Glide / Ratchet / Erase)
  const handlePianoCellClick = async (pitch: number, step: number) => {
    const existing = midiNotes.find(
      (n) => n.pitch === pitch && step >= n.startStep && step < n.startStep + n.durationSteps
    );

    if (pianoTool === 'erase') {
      if (existing) {
        onChangeMidiNotes(midiNotes.filter((n) => n.id !== existing.id));
      }
      return;
    }

    if (pianoTool === 'glide') {
      if (existing) {
        onChangeMidiNotes(
          midiNotes.map((n) => (n.id === existing.id ? { ...n, glide: !n.glide } : n))
        );
        return;
      }
      const nextNote: MidiNote = {
        id: `ext_glide_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        pitch,
        startStep: step,
        durationSteps: noteDuration,
        velocity,
        instrument: selectedInstrument,
        ratchet: defaultRatchet,
        glide: true,
        probability: 1,
      };
      onChangeMidiNotes([...midiNotes, nextNote]);
      await auditionMidiNoteWithTone(pitch, selectedInstrument, 0.28, velocity);
      return;
    }

    if (pianoTool === 'ratchet') {
      if (existing) {
        const nextR = (((existing.ratchet ?? 1) % 4) + 1) as 1 | 2 | 3 | 4;
        onChangeMidiNotes(
          midiNotes.map((n) => (n.id === existing.id ? { ...n, ratchet: nextR } : n))
        );
        return;
      }
    }

    // Standard Draw / Chord Stamp toggle
    if (existing) {
      onChangeMidiNotes(midiNotes.filter((n) => n.id !== existing.id));
      return;
    }

    const stamp = CHORD_STAMPS.find((c) => c.id === chordStamp) || CHORD_STAMPS[0];
    if (stamp.id === 'single') {
      const nextNote: MidiNote = {
        id: `ext_midi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        pitch,
        startStep: step,
        durationSteps: noteDuration,
        velocity,
        instrument: selectedInstrument,
        ratchet: defaultRatchet,
        glide: defaultGlide,
        probability: 1,
      };
      onChangeMidiNotes([...midiNotes, nextNote]);
      await auditionMidiNoteWithTone(pitch, selectedInstrument, 0.28, velocity);
      return;
    }

    // Scale-aware chord voicing anchored at clicked pitch
    let rootScaleIdx = scalePitchesAsc.findIndex((p) => p >= pitch);
    if (rootScaleIdx < 0) rootScaleIdx = scalePitchesAsc.length - 1;
    const stampedPitches = stamp.scaleDegrees
      .map((deg) => scalePitchesAsc[rootScaleIdx + deg])
      .filter((p): p is number => typeof p === 'number' && p >= 36 && p <= 92);

    const uniquePitches = Array.from(new Set(stampedPitches));
    const filteredExisting = midiNotes.filter(
      (n) => !(n.startStep === step && uniquePitches.includes(n.pitch))
    );
    const created: MidiNote[] = uniquePitches.map((p, idx) => ({
      id: `ext_chd_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      pitch: p,
      startStep: step,
      durationSteps: Math.max(2, noteDuration),
      velocity: Math.max(0.45, Math.min(1, velocity - idx * 0.04)),
      instrument: selectedInstrument,
      ratchet: 1,
      microShiftPct: idx * 4, // subtle natural finger spread
      probability: 1,
    }));

    onChangeMidiNotes([...filteredExisting, ...created]);
    await auditionChordWithTone(uniquePitches, selectedInstrument, 0.65);
  };

  // Musician Melody Transformations
  const applyMelodyTransform = (
    kind: 'oct_up' | 'oct_down' | 'semi_up' | 'semi_down' | 'humanize' | 'strum' | 'invert' | 'retrograde' | 'mirror16'
  ) => {
    if (midiNotes.length === 0) return;
    let next: MidiNote[] = midiNotes;

    if (kind === 'oct_up' || kind === 'oct_down') {
      const delta = kind === 'oct_up' ? 12 : -12;
      next = midiNotes.map((n) => ({
        ...n,
        pitch: Math.max(36, Math.min(92, n.pitch + delta)),
      }));
    } else if (kind === 'semi_up' || kind === 'semi_down') {
      const delta = kind === 'semi_up' ? 1 : -1;
      next = midiNotes.map((n) => ({
        ...n,
        pitch: Math.max(36, Math.min(92, n.pitch + delta)),
      }));
    } else if (kind === 'humanize') {
      next = midiNotes.map((n) => ({
        ...n,
        velocity: Number(Math.max(0.3, Math.min(1, n.velocity + (Math.random() - 0.5) * 0.24)).toFixed(2)),
        microShiftPct: Math.round((Math.random() - 0.5) * 24),
      }));
    } else if (kind === 'strum') {
      const byStep = new Map<number, MidiNote[]>();
      midiNotes.forEach((n) => {
        const arr = byStep.get(n.startStep) || [];
        arr.push(n);
        byStep.set(n.startStep, arr);
      });
      next = [];
      byStep.forEach((group) => {
        const sorted = [...group].sort((a, b) => a.pitch - b.pitch);
        sorted.forEach((n, idx) => {
          next.push({
            ...n,
            microShiftPct: Math.min(42, idx * 9),
            velocity: Number(Math.max(0.4, Math.min(1, n.velocity - idx * 0.03)).toFixed(2)),
          });
        });
      });
    } else if (kind === 'invert') {
      const pitches = midiNotes.map((n) => n.pitch);
      const center = Math.round((Math.min(...pitches) + Math.max(...pitches)) / 2);
      next = midiNotes.map((n) => {
        const rawInverted = center * 2 - n.pitch;
        // Snap inverted pitch back into nearest active scale pitch
        let nearest = rawInverted;
        if (scalePitchesAsc.length > 0) {
          nearest = scalePitchesAsc.reduce((best, cand) =>
            Math.abs(cand - rawInverted) < Math.abs(best - rawInverted) ? cand : best
          );
        }
        return {
          ...n,
          pitch: Math.max(36, Math.min(92, nearest)),
        };
      });
    } else if (kind === 'retrograde') {
      next = midiNotes.map((n) => ({
        ...n,
        startStep: Math.max(0, TOTAL_STEPS - n.durationSteps - n.startStep),
      }));
    } else if (kind === 'mirror16') {
      const firstHalf = midiNotes.filter((n) => n.startStep < 16);
      const mirrored = firstHalf.map((n, idx) => ({
        ...n,
        id: `${n.id}_m2_${idx}_${Date.now()}`,
        startStep: n.startStep + 16,
      }));
      next = [...firstHalf, ...mirrored];
    }

    onChangeMidiNotes(next);
    onStatusMessage(`Applied ${kind.replace('_', ' ')} transform across ${next.length} notes.`);
  };

  // Bottom Per-Step Expression Edit Handler
  const handleStepExpressionClick = (step: number) => {
    const notesAtStep = midiNotes.filter((n) => n.startStep === step);
    if (notesAtStep.length === 0) return;

    const updated = midiNotes.map((n) => {
      if (n.startStep !== step) return n;
      if (expressionLane === 'velocity') {
        const nextV = n.velocity >= 0.92 ? 0.45 : n.velocity >= 0.7 ? 0.98 : 0.75;
        return { ...n, velocity: nextV };
      }
      if (expressionLane === 'ratchet') {
        const nextR = (((n.ratchet ?? 1) % 4) + 1) as 1 | 2 | 3 | 4;
        return { ...n, ratchet: nextR };
      }
      if (expressionLane === 'microShiftPct') {
        const cur = n.microShiftPct ?? 0;
        const nextM = cur === 0 ? 18 : cur > 0 ? -18 : 0;
        return { ...n, microShiftPct: nextM };
      }
      const curP = n.probability ?? 1;
      const nextP = curP >= 0.95 ? 0.65 : curP >= 0.6 ? 0.35 : 1;
      return { ...n, probability: nextP };
    });

    onChangeMidiNotes(updated);
  };

  // Bounce handlers
  const handleBounceMelody = async () => {
    if (midiNotes.length === 0) return;
    setBouncingMode('melody');
    try {
      const buf = await renderMidiNotesToAudioBuffer(midiNotes, bpm, TOTAL_STEPS, 44100, {
        swingPct: swingPercent,
        stereoSpread: 0.4,
      });
      onBounceToTimeline(buf, `Extreme Melody (${scaleRoot} ${selectedInstrument})`, 'instrument');
      onStatusMessage('Bounced polyphonic melody (with ratchets, glide & swing) to DAW Instrument track.');
    } finally {
      setBouncingMode(null);
    }
  };

  const handleBounceBeats = async () => {
    setBouncingMode('beats');
    try {
      const bars = beatStepCount === 32 ? 2 : 2;
      const buf = await renderFinePatternToBuffer(pattern, bpm, bars, undefined, kitPreset, {
        swingPct: swingPercent,
        stepDetails,
        mutedLanes,
        soloLane,
      });
      onBounceToTimeline(buf, `Fine Beat Matrix (${getGenreKit(kitPreset).name})`, 'drums');
      onStatusMessage('Bounced fine drum pattern (with ratchets, flams & swing) to DAW Drums track.');
    } finally {
      setBouncingMode(null);
    }
  };

  const handleBounceFullGroove = async () => {
    setBouncingMode('full');
    try {
      const [melBuf, beatBuf] = await Promise.all([
        midiNotes.length > 0
          ? renderMidiNotesToAudioBuffer(midiNotes, bpm, TOTAL_STEPS, 44100, {
              swingPct: swingPercent,
              stereoSpread: 0.4,
            })
          : Promise.resolve(null),
        renderFinePatternToBuffer(pattern, bpm, 2, undefined, kitPreset, {
          swingPct: swingPercent,
          stepDetails,
          mutedLanes,
          soloLane,
        }),
      ]);

      const maxLen = Math.max(melBuf?.length ?? 0, beatBuf.length);
      const offline = new OfflineAudioContext(2, maxLen, 44100);
      const bSrc = offline.createBufferSource();
      bSrc.buffer = beatBuf;
      const bGain = offline.createGain();
      bGain.gain.value = 0.88;
      bSrc.connect(bGain).connect(offline.destination);
      bSrc.start(0);

      if (melBuf) {
        const mSrc = offline.createBufferSource();
        mSrc.buffer = melBuf;
        const mGain = offline.createGain();
        mGain.gain.value = 0.85;
        mSrc.connect(mGain).connect(offline.destination);
        mSrc.start(0);
      }

      const mixed = await offline.startRendering();
      onBounceToTimeline(mixed, `Full Groove Bounce (${scaleRoot} ${bpm} BPM)`, 'audio');
      onStatusMessage('Bounced combined Beat + Melody stereo groove to DAW Audio track.');
    } finally {
      setBouncingMode(null);
    }
  };

  // Beat Pattern Matrix Fine Interactions
  const ensureDetailRow = (laneId: string, length: number): BeatStepDetail[] => {
    const existing = stepDetails[laneId] || [];
    return Array.from({ length }, (_, idx) => existing[idx] || makeDefaultStepDetail());
  };

  const handleBeatStepClick = (laneId: string, stepIdx: number) => {
    const currentRow = pattern[laneId] || Array(beatStepCount).fill(false);
    const expandedRow = Array.from({ length: beatStepCount }, (_, i) => Boolean(currentRow[i % currentRow.length]));

    if (beatBrush === 'toggle') {
      expandedRow[stepIdx] = !expandedRow[stepIdx];
      onChangePattern({ ...pattern, [laneId]: expandedRow });
      if (expandedRow[stepIdx]) {
        const ctx = getAudioContext();
        triggerSynthPad(ctx, getStudioMasterNode(ctx), laneId as DrumPadId, ctx.currentTime, 0.78, kitPreset);
      }
      return;
    }

    // Fine brushes activate the step if off, then cycle its expression parameter
    if (!expandedRow[stepIdx]) {
      expandedRow[stepIdx] = true;
      onChangePattern({ ...pattern, [laneId]: expandedRow });
    }

    const detailRow = ensureDetailRow(laneId, beatStepCount);
    const prev = detailRow[stepIdx];
    const nextDetail: BeatStepDetail = { ...prev };

    if (beatBrush === 'velocity') {
      nextDetail.velocity = prev.velocity >= 0.95 ? 0.42 : prev.velocity >= 0.72 ? 1.0 : 0.78;
    } else if (beatBrush === 'ratchet') {
      nextDetail.ratchet = (((prev.ratchet % 4) + 1) as 1 | 2 | 3 | 4);
    } else if (beatBrush === 'flam') {
      nextDetail.flam = !prev.flam;
    } else if (beatBrush === 'probability') {
      nextDetail.probability = prev.probability >= 0.95 ? 0.7 : prev.probability >= 0.6 ? 0.35 : 1.0;
    } else if (beatBrush === 'microShiftPct') {
      nextDetail.microShiftPct = prev.microShiftPct === 0 ? 18 : prev.microShiftPct > 0 ? -16 : 0;
    }

    detailRow[stepIdx] = nextDetail;
    setStepDetails((prevMap) => ({ ...prevMap, [laneId]: detailRow }));
  };

  const rotateBeatLane = (laneId: string, dir: -1 | 1) => {
    const row = pattern[laneId];
    if (!row || row.length === 0) return;
    const len = row.length;
    const rotated = row.map((_, i) => row[(i - dir + len) % len]);
    onChangePattern({ ...pattern, [laneId]: rotated });

    const det = stepDetails[laneId];
    if (det && det.length === len) {
      const rotatedDet = det.map((_, i) => det[(i - dir + len) % len]);
      setStepDetails((prev) => ({ ...prev, [laneId]: rotatedDet }));
    }
  };

  const applyEuclideanToLane = (laneId: string) => {
    const targetLen = beatStepCount;
    const euc = generateEuclideanPattern(eucPulses, Math.min(targetLen, eucSteps), eucRotation);
    const fullRow = Array.from({ length: targetLen }, (_, idx) => euc[idx % euc.length]);
    onChangePattern({ ...pattern, [laneId]: fullRow });
    onStatusMessage(`Applied Euclidean E(${eucPulses}, ${eucSteps}) rhythm to ${laneId}.`);
  };

  const applyBeatPocketPreset = (preset: 'trap_hats' | 'amapiano_log' | 'afro_clave' | 'humanize_drums' | 'double_32') => {
    if (preset === 'double_32') {
      setBeatStepCount(32);
      const nextPat: Record<string, boolean[]> = {};
      const nextDetails: Record<string, BeatStepDetail[]> = {};
      Object.entries(pattern).forEach(([k, row]) => {
        const base16 = Array.from({ length: 16 }, (_, i) => Boolean(row[i % row.length]));
        nextPat[k] = [...base16, ...base16];
        const det16 = ensureDetailRow(k, 16);
        nextDetails[k] = [...det16, ...det16];
      });
      onChangePattern(nextPat);
      setStepDetails(nextDetails);
      onStatusMessage('Expanded Beat Pattern Matrix to 32-step (2-bar) arrangement.');
      return;
    }

    if (preset === 'trap_hats') {
      const len = beatStepCount;
      const hatRow = Array.from({ length: len }, (_, i) => i % 2 === 0 || i % 16 === 7 || i % 16 === 15);
      const hatDetails = Array.from({ length: len }, (_, i): BeatStepDetail => ({
        velocity: i % 4 === 0 ? 0.95 : i % 2 === 0 ? 0.72 : 0.85,
        ratchet: i % 16 === 7 ? 3 : i % 16 === 15 ? 4 : i % 16 === 11 ? 2 : 1,
        probability: 1,
        microShiftPct: i % 2 === 1 ? 6 : 0,
        flam: false,
      }));
      onChangePattern({ ...pattern, hihatClosed: hatRow });
      setStepDetails((prev) => ({ ...prev, hihatClosed: hatDetails }));
      onStatusMessage('Injected Trap Hi-Hat 3x/4x ratchet rolls & dynamic accents.');
      return;
    }

    if (preset === 'amapiano_log') {
      const len = beatStepCount;
      const logRow = Array.from({ length: len }, (_, i) => [3, 6, 9, 12, 14].includes(i % 16));
      const logDet = Array.from({ length: len }, (_, i): BeatStepDetail => ({
        velocity: i % 16 === 12 ? 1.0 : i % 16 === 14 ? 0.62 : 0.86,
        ratchet: i % 16 === 14 ? 2 : 1,
        probability: 1,
        microShiftPct: i % 2 === 1 ? 14 : 4,
        flam: i % 16 === 12,
      }));
      onChangePattern({ ...pattern, logDrum: logRow });
      setStepDetails((prev) => ({ ...prev, logDrum: logDet }));
      onStatusMessage('Loaded Amapiano Log Drum pocket with laid-back swing & flammed downbeat.');
      return;
    }

    if (preset === 'afro_clave') {
      const len = beatStepCount;
      const euc = generateEuclideanPattern(5, 16, 0);
      const claveRow = Array.from({ length: len }, (_, i) => euc[i % 16]);
      const rimTarget = pattern.rimshot ? 'rimshot' : Object.keys(pattern)[1] || 'rimshot';
      onChangePattern({ ...pattern, [rimTarget]: claveRow });
      onStatusMessage(`Applied West African 5/16 Euclidean Clave to ${rimTarget}.`);
      return;
    }

    if (preset === 'humanize_drums') {
      const nextDetails: Record<string, BeatStepDetail[]> = {};
      Object.entries(pattern).forEach(([laneId, row]) => {
        const cur = ensureDetailRow(laneId, row.length);
        nextDetails[laneId] = cur.map((d, idx) => ({
          ...d,
          velocity: Number(Math.max(0.35, Math.min(1, (idx % 4 === 0 ? 0.92 : 0.72) + (Math.random() - 0.5) * 0.2)).toFixed(2)),
          microShiftPct: Math.round((Math.random() - 0.5) * 18),
        }));
      });
      setStepDetails(nextDetails);
      onStatusMessage('Humanized drum velocities and micro-timing pocket across all lanes.');
    }
  };

  // Extreme Algorithmic & Polyphonic Composer
  const handleGenerateExtremeComposition = async () => {
    const scale = scalePitchesAsc;
    if (scale.length < 5) return;

    const regMin = generatorRegister === 'bass' ? 36 : generatorRegister === 'mid' ? 52 : 64;
    const regMax = generatorRegister === 'bass' ? 54 : generatorRegister === 'mid' ? 76 : 88;
    const regPitches = scale.filter((p) => p >= regMin && p <= regMax);
    const pool = regPitches.length >= 4 ? regPitches : scale;

    const stepInc = generatorDensity === 'sparse' ? 4 : generatorDensity === 'balanced' ? 2 : 1;
    const seedOffset = generatorSeed * 7;
    const generated: MidiNote[] = [];

    const addChordAt = (step: number, rootIdx: number, dur: number, vel: number, inst: InstrumentId) => {
      [0, 2, 4, 6].forEach((deg, voiceIdx) => {
        const p = scale[Math.min(scale.length - 1, Math.max(0, rootIdx + deg))];
        if (p) {
          generated.push({
            id: `gen_chd_${step}_${voiceIdx}_${Date.now()}_${seedOffset}`,
            pitch: p,
            startStep: step,
            durationSteps: dur,
            velocity: Math.max(0.4, vel - voiceIdx * 0.06),
            instrument: inst,
            microShiftPct: generatorHumanize ? voiceIdx * 7 : 0,
            probability: 1,
          });
        }
      });
    };

    const addBassLine = () => {
      const bassPool = scale.filter((p) => p >= 36 && p <= 52);
      const activeBass = bassPool.length >= 3 ? bassPool : scale.slice(0, 5);
      const bassSteps = [0, 3, 6, 8, 10, 14, 16, 19, 22, 24, 27, 30];
      bassSteps.forEach((st, idx) => {
        const p = activeBass[(idx + seedOffset) % Math.min(4, activeBass.length)];
        const isSlide = generatorProfile === 'drill_808' && idx % 3 === 2;
        generated.push({
          id: `gen_bass_${st}_${Date.now()}`,
          pitch: isSlide ? p + 12 : p,
          startStep: st,
          durationSteps: isSlide ? 2 : 3,
          velocity: idx % 4 === 0 ? 0.96 : 0.84,
          instrument: '808_sub',
          glide: isSlide,
          ratchet: generatorProfile === 'drill_808' && idx === 11 ? 2 : 1,
          microShiftPct: generatorHumanize ? (idx % 2 === 1 ? 8 : 0) : 0,
        });
      });
    };

    if (generatorScope === 'bass_glide') {
      addBassLine();
    } else {
      // Top Line Generation
      if (generatorProfile === 'wave') {
        for (let st = 0; st < TOTAL_STEPS; st += stepInc) {
          const wave = (Math.sin((st + seedOffset) * 0.42) + 1) / 2;
          const p = pool[Math.floor(wave * (pool.length - 1))];
          generated.push({
            id: `gen_w_${st}_${Date.now()}`,
            pitch: p,
            startStep: st,
            durationSteps: stepInc,
            velocity: generatorHumanize ? 0.78 + Math.random() * 0.18 : 0.85,
            instrument: selectedInstrument,
            microShiftPct: generatorHumanize ? Math.round((Math.random() - 0.5) * 14) : 0,
          });
        }
      } else if (generatorProfile === 'afro_kalimba') {
        const euc = generateEuclideanPattern(generatorDensity === 'sparse' ? 7 : 11, 16, generatorSeed % 5);
        for (let st = 0; st < TOTAL_STEPS; st++) {
          if (!euc[st % 16]) continue;
          const idx = Math.floor(Math.abs(Math.sin(st * 0.7 + seedOffset)) * (pool.length - 1));
          generated.push({
            id: `gen_afro_${st}_${Date.now()}`,
            pitch: pool[idx],
            startStep: st,
            durationSteps: st % 4 === 0 ? 3 : 2,
            velocity: st % 4 === 0 ? 0.94 : 0.74,
            instrument: selectedInstrument,
            ratchet: st % 16 === 14 ? 2 : 1,
            microShiftPct: generatorHumanize ? (st % 2 === 1 ? 10 : -4) : 0,
          });
        }
      } else if (generatorProfile === 'neosoul') {
        const chordRoots = [0, 3, 4, 1].map((d) => Math.max(0, scale.findIndex((p) => p >= 55) + d));
        [0, 8, 16, 24].forEach((barStep, idx) => {
          addChordAt(barStep, chordRoots[idx % chordRoots.length], 6, 0.82, selectedInstrument);
          // Graceful top-line lick between chords
          const topIdx = Math.min(scale.length - 1, chordRoots[idx % chordRoots.length] + 7);
          generated.push({
            id: `gen_ns_top_${barStep}_${Date.now()}`,
            pitch: scale[topIdx],
            startStep: barStep + 4,
            durationSteps: 2,
            velocity: 0.76,
            instrument: selectedInstrument,
          });
          generated.push({
            id: `gen_ns_top2_${barStep}_${Date.now()}`,
            pitch: scale[Math.max(0, topIdx - 1)],
            startStep: barStep + 6,
            durationSteps: 2,
            velocity: 0.68,
            instrument: selectedInstrument,
            glide: true,
          });
        });
      } else if (generatorProfile === 'drill_808') {
        for (let st = 0; st < TOTAL_STEPS; st += Math.max(1, stepInc)) {
          if (st % 3 === 0 || st % 8 === 6 || st % 16 === 15) {
            const pick = pool[(st * 3 + seedOffset) % Math.min(6, pool.length)];
            generated.push({
              id: `gen_dr_${st}_${Date.now()}`,
              pitch: pick,
              startStep: st,
              durationSteps: st % 8 === 6 ? 2 : 1,
              velocity: st % 4 === 0 ? 0.95 : 0.8,
              instrument: selectedInstrument,
              ratchet: st % 16 === 15 ? 3 : st % 16 === 7 ? 2 : 1,
              glide: st % 8 === 6,
            });
          }
        }
      } else if (generatorProfile === 'call_response') {
        // Bar 1 Call (steps 0..11), Bar 2 Answered Response (steps 16..29)
        [0, 2, 5, 7, 10].forEach((st, i) => {
          const idx = Math.min(pool.length - 1, (i + seedOffset) % pool.length);
          generated.push({
            id: `gen_call_${st}_${Date.now()}`,
            pitch: pool[idx],
            startStep: st,
            durationSteps: 2,
            velocity: 0.9,
            instrument: selectedInstrument,
          });
        });
        [16, 18, 21, 24, 26, 28].forEach((st, i) => {
          const idx = Math.max(0, pool.length - 1 - ((i + seedOffset) % pool.length));
          generated.push({
            id: `gen_resp_${st}_${Date.now()}`,
            pitch: pool[idx],
            startStep: st,
            durationSteps: i === 5 ? 4 : 2,
            velocity: 0.82,
            instrument: selectedInstrument,
            glide: i === 4,
          });
        });
      } else {
        // Fibonacci Golden Rhythm
        const fibSteps = [0, 1, 2, 3, 5, 8, 13, 21, 26, 29];
        fibSteps.forEach((st, idx) => {
          generated.push({
            id: `gen_fib_${st}_${Date.now()}`,
            pitch: pool[(idx * 2 + seedOffset) % pool.length],
            startStep: st,
            durationSteps: 3,
            velocity: 0.88,
            instrument: selectedInstrument,
            microShiftPct: generatorHumanize ? (idx % 2 === 0 ? 6 : -6) : 0,
          });
        });
      }

      if (generatorScope === 'chords_melody' || generatorScope === 'full_trio') {
        const padBase = Math.max(0, scale.findIndex((p) => p >= 52));
        [0, 8, 16, 24].forEach((st, idx) => {
          const degOffsets = [0, 3, 4, 2];
          addChordAt(st, padBase + degOffsets[(idx + seedOffset) % degOffsets.length], 6, 0.65, 'rhodes_ep');
        });
      }

      if (generatorScope === 'full_trio') {
        addBassLine();
      }
    }

    const finalNotes = generatorReplace ? generated : [...midiNotes, ...generated];
    onChangeMidiNotes(finalNotes);
    setGeneratorSeed((s) => s + 1);
    onStatusMessage(
      `Composed ${generated.length} expressive notes (${generatorProfile.replace('_', ' ')}) in ${scaleRoot} ${activeScale.name}.`
    );

    if (generated.length > 0) {
      await auditionChordWithTone(
        generated.slice(0, 3).map((n) => n.pitch),
        generated[0].instrument,
        0.55
      );
    }
  };

  const activeKit = useMemo(() => getGenreKit(kitPreset), [kitPreset]);
  const patternEntries = useMemo(() => Object.entries(pattern), [pattern]);

  return (
    <div className="rounded-2xl bg-[#0A0D12] border border-slate-800/90 p-5 space-y-5 shadow-2xl shadow-black/50">
      {/* Unified Studio Header + Live Transport Bar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-sky-400">
            <Compass className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>EXTREME MELODY &amp; FINE PATTERN WORKSTATION</span>
          </div>
          <h3 className="font-display text-xl font-bold text-slate-100 mt-0.5">
            Polyphonic Piano Roll, Euclidean Beat Matrix &amp; Counterpoint Engine
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            Craft ratchets, 808 glides, chord voicings, micro-timing pockets, and Euclidean rhythms with real-time synced audition and multitrack DAW bouncing.
          </p>
        </div>

        {/* Live Transport + Bounce Cluster */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={playMode}
            onChange={(e) => setPlayMode(e.target.value as PlayMode)}
            aria-label="Live loop playback mode"
            className="px-2.5 py-2 rounded-lg bg-[#121620] border border-slate-700/80 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
          >
            <option value="both">Play: Beat + Melody</option>
            <option value="melody">Play: Melody Only</option>
            <option value="beats">Play: Beats Only</option>
          </select>

          <button
            type="button"
            onClick={() => setMetronomeOn((m) => !m)}
            className={`px-3 py-2 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 transition-colors ${
              metronomeOn
                ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                : 'bg-[#121620] border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
            title="Toggle studio metronome click during loop playback"
          >
            Click {metronomeOn ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={togglePlayLoop}
            className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              isPlayingLoop
                ? 'bg-red-500/20 border border-red-500/50 text-red-200 hover:bg-red-500/30'
                : 'bg-sky-500 hover:bg-sky-400 text-slate-950'
            }`}
          >
            {isPlayingLoop ? <Square className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            <span>{isPlayingLoop ? 'Stop Loop' : 'Play Live Loop'}</span>
          </button>

          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#121620] border border-slate-800 text-xs">
            <span className="text-slate-400">Swing</span>
            <input
              type="range"
              min={0}
              max={50}
              step={2}
              value={swingPercent}
              onChange={(e) => setSwingPercent(Number(e.target.value))}
              aria-label="Global groove swing percentage"
              className="studio-slider w-16"
            />
            <span className="font-mono text-sky-300 tabular-nums w-8 text-right">{swingPercent}%</span>
          </div>
        </div>
      </div>

      {/* Mode Switcher & Direct DAW Bounce Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('melody')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'melody'
                ? 'bg-purple-600 text-white shadow-md shadow-purple-950/50'
                : 'bg-[#121620] text-slate-400 hover:text-slate-100 border border-slate-800/80'
            }`}
          >
            <Music2 className="w-3.5 h-3.5" />
            <span>Melody Piano Roll ({midiNotes.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('beats')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'beats'
                ? 'bg-purple-600 text-white shadow-md shadow-purple-950/50'
                : 'bg-[#121620] text-slate-400 hover:text-slate-100 border border-slate-800/80'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
            <span>Fine Beat Matrix ({beatStepCount} steps)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('generator')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'generator'
                ? 'bg-purple-600 text-white shadow-md shadow-purple-950/50'
                : 'bg-[#121620] text-slate-400 hover:text-slate-100 border border-slate-800/80'
            }`}
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>Extreme Composer Suite</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleBounceMelody}
            disabled={midiNotes.length === 0 || bouncingMode !== null}
            className="px-3 py-1.5 rounded-lg bg-[#121620] hover:bg-[#192030] border border-purple-500/40 text-purple-200 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40"
          >
            <Layers className="w-3.5 h-3.5 text-purple-400" />
            <span>{bouncingMode === 'melody' ? 'Bouncing...' : 'Bounce Melody -> DAW'}</span>
          </button>

          <button
            type="button"
            onClick={handleBounceBeats}
            disabled={bouncingMode !== null}
            className="px-3 py-1.5 rounded-lg bg-[#121620] hover:bg-[#192030] border border-amber-500/40 text-amber-200 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40"
          >
            <Layers className="w-3.5 h-3.5 text-amber-400" />
            <span>{bouncingMode === 'beats' ? 'Bouncing...' : 'Bounce Beats -> DAW'}</span>
          </button>

          <button
            type="button"
            onClick={handleBounceFullGroove}
            disabled={bouncingMode !== null}
            className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-purple-600 to-sky-500 hover:from-purple-500 hover:to-sky-400 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>{bouncingMode === 'full' ? 'Mixing...' : 'Bounce Full Groove'}</span>
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: EXTREME MELODY PIANO ROLL & EXPRESSION LAB                     */}
      {/* ===================================================================== */}
      {activeTab === 'melody' && (
        <div className="space-y-3.5">
          {/* Scale, Mode, Instrument & Brush Controls */}
          <div className="p-3.5 rounded-xl bg-[#10141D] border border-slate-800/90 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="flex items-center gap-1.5 text-xs text-slate-300">
                <span className="text-slate-400">Root:</span>
                <select
                  value={scaleRoot}
                  onChange={(e) => setScaleRoot(e.target.value)}
                  className="px-2 py-1.5 rounded-lg bg-[#0A0D12] border border-slate-700 text-purple-300 font-mono text-xs focus:outline-none focus:border-purple-500"
                >
                  {SCALE_ROOTS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1.5 text-xs text-slate-300">
                <span className="text-slate-400">Scale:</span>
                <select
                  value={selectedScaleId}
                  onChange={(e) => setSelectedScaleId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0A0D12] border border-slate-700 text-slate-200 text-xs focus:outline-none focus:border-purple-500"
                >
                  {MUSICAL_SCALES.map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {sc.name} ({sc.vibe})
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                onClick={() => setScaleLockOnly((s) => !s)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 ${
                  scaleLockOnly
                    ? 'bg-purple-500/20 border-purple-500/50 text-purple-200'
                    : 'bg-[#0A0D12] border-slate-700 text-slate-300'
                }`}
              >
                {scaleLockOnly ? 'Scale Locked' : 'Chromatic + Ghost Scale'}
              </button>

              <label className="flex items-center gap-1.5 text-xs text-slate-300">
                <span className="text-slate-400">Synth:</span>
                <select
                  value={selectedInstrument}
                  onChange={(e) => onSelectInstrument(e.target.value as InstrumentId)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0A0D12] border border-slate-700 text-sky-300 text-xs focus:outline-none focus:border-sky-500"
                >
                  {INSTRUMENT_CATALOG.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.name} · {inst.category}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Piano Tool & Chord Stamp */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center rounded-lg bg-[#0A0D12] border border-slate-800 p-0.5">
                {(
                  [
                    { id: 'draw', label: 'Paint' },
                    { id: 'glide', label: 'Glide ↗' },
                    { id: 'ratchet', label: 'Ratchet' },
                    { id: 'erase', label: 'Erase' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setPianoTool(t.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap ${
                      pianoTool === t.id
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <select
                value={chordStamp}
                onChange={(e) => {
                  setChordStamp(e.target.value as ChordStampId);
                  setPianoTool('draw');
                }}
                aria-label="Chord brush voicing"
                className="px-2.5 py-1.5 rounded-lg bg-[#0A0D12] border border-slate-700 text-amber-300 text-xs focus:outline-none focus:border-amber-500"
              >
                {CHORD_STAMPS.map((cs) => (
                  <option key={cs.id} value={cs.id}>
                    Brush: {cs.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Note Parameters & Musician Transforms Strip */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 px-1 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-slate-400">
                <span>Len:</span>
                <select
                  value={noteDuration}
                  onChange={(e) => setNoteDuration(Number(e.target.value))}
                  className="px-2 py-1 rounded bg-[#121620] border border-slate-700 text-slate-200 font-mono"
                >
                  <option value={1}>1/16</option>
                  <option value={2}>1/8 (2)</option>
                  <option value={3}>Dotted 1/8 (3)</option>
                  <option value={4}>1/4 (4)</option>
                  <option value={8}>1/2 (8)</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5 text-slate-400">
                <span>Ratchet:</span>
                <select
                  value={defaultRatchet}
                  onChange={(e) => setDefaultRatchet(Number(e.target.value) as 1 | 2 | 3 | 4)}
                  className="px-2 py-1 rounded bg-[#121620] border border-slate-700 text-amber-300 font-mono"
                >
                  <option value={1}>1x Normal</option>
                  <option value={2}>2x Double</option>
                  <option value={3}>3x Triplet</option>
                  <option value={4}>4x 64th Roll</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5 text-slate-400">
                <span>Vel:</span>
                <input
                  type="range"
                  min={0.25}
                  max={1.0}
                  step={0.05}
                  value={velocity}
                  onChange={(e) => setVelocity(Number(e.target.value))}
                  className="studio-slider w-16"
                />
                <span className="font-mono text-purple-300 tabular-nums w-9">{Math.round(velocity * 100)}%</span>
              </label>

              <button
                type="button"
                onClick={() => setDefaultGlide((g) => !g)}
                className={`px-2 py-1 rounded border text-[11px] font-medium whitespace-nowrap ${
                  defaultGlide
                    ? 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                    : 'bg-[#121620] border-slate-700 text-slate-400'
                }`}
              >
                New Note Glide: {defaultGlide ? 'ON' : 'OFF'}
              </button>
            </div>

            {/* Instant Compositional Transforms */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => applyMelodyTransform('oct_down')}
                className="px-2 py-1 rounded bg-[#121620] hover:bg-slate-800 border border-slate-700/80 text-slate-300 text-[11px] font-mono whitespace-nowrap"
              >
                Oct -1
              </button>
              <button
                type="button"
                onClick={() => applyMelodyTransform('oct_up')}
                className="px-2 py-1 rounded bg-[#121620] hover:bg-slate-800 border border-slate-700/80 text-slate-300 text-[11px] font-mono whitespace-nowrap"
              >
                Oct +1
              </button>
              <button
                type="button"
                onClick={() => applyMelodyTransform('semi_down')}
                className="px-2 py-1 rounded bg-[#121620] hover:bg-slate-800 border border-slate-700/80 text-slate-300 text-[11px] font-mono whitespace-nowrap"
                title="Transpose down 1 semitone"
              >
                <ArrowDown className="w-3 h-3 inline mr-0.5" />1st
              </button>
              <button
                type="button"
                onClick={() => applyMelodyTransform('semi_up')}
                className="px-2 py-1 rounded bg-[#121620] hover:bg-slate-800 border border-slate-700/80 text-slate-300 text-[11px] font-mono whitespace-nowrap"
                title="Transpose up 1 semitone"
              >
                <ArrowUp className="w-3 h-3 inline mr-0.5" />1st
              </button>
              <button
                type="button"
                onClick={() => applyMelodyTransform('humanize')}
                className="px-2.5 py-1 rounded bg-[#121620] hover:bg-slate-800 border border-emerald-500/40 text-emerald-300 text-[11px] font-medium whitespace-nowrap"
              >
                Humanize
              </button>
              <button
                type="button"
                onClick={() => applyMelodyTransform('strum')}
                className="px-2.5 py-1 rounded bg-[#121620] hover:bg-slate-800 border border-amber-500/40 text-amber-300 text-[11px] font-medium whitespace-nowrap"
              >
                Strum Chords
              </button>
              <button
                type="button"
                onClick={() => applyMelodyTransform('invert')}
                className="px-2.5 py-1 rounded bg-[#121620] hover:bg-slate-800 border border-slate-700/80 text-slate-200 text-[11px] font-medium whitespace-nowrap"
              >
                Invert
              </button>
              <button
                type="button"
                onClick={() => applyMelodyTransform('retrograde')}
                className="px-2.5 py-1 rounded bg-[#121620] hover:bg-slate-800 border border-slate-700/80 text-slate-200 text-[11px] font-medium whitespace-nowrap"
              >
                Reverse
              </button>
              <button
                type="button"
                onClick={() => applyMelodyTransform('mirror16')}
                className="px-2.5 py-1 rounded bg-[#121620] hover:bg-slate-800 border border-sky-500/40 text-sky-300 text-[11px] font-medium flex items-center gap-1 whitespace-nowrap"
              >
                <Copy className="w-3 h-3" />
                <span>16→32</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeMidiNotes([])}
                className="px-2.5 py-1 rounded bg-red-950/40 hover:bg-red-900/50 border border-red-800/60 text-red-300 text-[11px] font-medium flex items-center gap-1 whitespace-nowrap"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear</span>
              </button>
            </div>
          </div>

          {/* 32-Step Piano Roll Grid */}
          <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#06080C]">
            <div className="min-w-[960px]">
              {/* Step Ruler Header */}
              <div className="flex items-stretch border-b border-slate-800 bg-[#0E121B] h-6">
                <div className="w-20 shrink-0 px-2.5 text-[10px] font-mono text-slate-400 flex items-center border-r border-slate-800">
                  PITCH
                </div>
                <div className="flex-1 grid grid-cols-[repeat(32,minmax(0,1fr))]">
                  {Array.from({ length: TOTAL_STEPS }, (_, st) => {
                    const isPlayhead = playheadStep === st;
                    const isBeat = st % 4 === 0;
                    return (
                      <div
                        key={st}
                        className={`text-[10px] font-mono tabular-nums flex items-center justify-center border-r border-slate-800/70 ${
                          isPlayhead
                            ? 'bg-sky-500 text-slate-950 font-bold'
                            : isBeat
                            ? 'text-slate-200 bg-slate-900/50'
                            : 'text-slate-600'
                        }`}
                      >
                        {isBeat ? `${Math.floor(st / 16) + 1}.${(Math.floor(st / 4) % 4) + 1}` : st + 1}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Scrollable Note Rows */}
              <div className="max-h-[360px] overflow-y-auto">
                {displayedPitches.map((pitch) => {
                  const label = midiToNoteName(pitch);
                  const inScale = scalePitchSet.has(pitch);
                  const isRoot = label.replace(/[0-9-]/g, '') === scaleRoot;

                  return (
                    <div key={pitch} className="flex items-stretch border-b border-slate-900/80 h-6">
                      <button
                        type="button"
                        onClick={() => auditionMidiNoteWithTone(pitch, selectedInstrument, 0.3, velocity)}
                        className={`w-20 shrink-0 px-2 text-left text-[11px] font-mono border-r border-slate-800 flex items-center justify-between transition-colors ${
                          isRoot
                            ? 'bg-purple-950/60 text-purple-200 font-bold hover:bg-purple-900/70'
                            : inScale
                            ? 'bg-[#10141D] text-slate-200 hover:bg-purple-950/40'
                            : 'bg-[#090B10] text-slate-500 hover:bg-slate-800/60'
                        }`}
                      >
                        <span>{label}</span>
                        <span className="text-[9px] text-slate-500 tabular-nums">{pitch}</span>
                      </button>

                      <div className="flex-1 grid grid-cols-[repeat(32,minmax(0,1fr))]">
                        {Array.from({ length: TOTAL_STEPS }, (_, step) => {
                          const activeNote = midiNotes.find(
                            (n) =>
                              n.pitch === pitch &&
                              step >= n.startStep &&
                              step < n.startStep + n.durationSteps
                          );
                          const isStart = activeNote?.startStep === step;
                          const isPlayhead = playheadStep === step;
                          const isBar = step % 16 === 0;
                          const isBeat = step % 4 === 0;

                          return (
                            <button
                              key={step}
                              type="button"
                              onClick={() => handlePianoCellClick(pitch, step)}
                              className={`h-full border-r relative flex items-center justify-center text-[9px] font-mono transition-colors ${
                                isBar
                                  ? 'border-l border-l-purple-500/50 border-slate-900'
                                  : isBeat
                                  ? 'border-slate-800'
                                  : 'border-slate-900/60'
                              } ${
                                activeNote
                                  ? isStart
                                    ? 'bg-gradient-to-r from-purple-500 to-sky-400 text-slate-950 font-bold'
                                    : 'bg-sky-500/65 text-slate-950'
                                  : isPlayhead
                                  ? 'bg-sky-500/20'
                                  : inScale
                                  ? 'bg-[#0B0E14] hover:bg-purple-950/30'
                                  : 'bg-[#07090C] hover:bg-slate-800/40'
                              }`}
                              aria-label={`Pitch ${label} step ${step + 1}`}
                            >
                              {isStart && activeNote && (
                                <span className="leading-none truncate px-0.5">
                                  {activeNote.glide ? '↗' : ''}
                                  {(activeNote.ratchet ?? 1) > 1 ? `${activeNote.ratchet}x` : ''}
                                </span>
                              )}
                              {isPlayhead && (
                                <span className="pointer-events-none absolute inset-y-0 left-0 w-0.5 bg-sky-300" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Per-Step Fine Expression Inspector Strip */}
              <div className="border-t border-slate-800 bg-[#0D1119] p-2">
                <div className="flex items-center justify-between mb-1.5 px-1">
                  <div className="flex items-center gap-2 text-[11px]">
                    <Sliders className="w-3.5 h-3.5 text-sky-400" />
                    <span className="font-semibold text-slate-300">Per-Step Fine Expression Lane</span>
                    <span className="text-slate-500 hidden sm:inline">
                      (Click any active step bar below to sculpt dynamics, pocket, rolls, or probability)
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'velocity', label: 'Velocity' },
                        { id: 'ratchet', label: 'Ratchet' },
                        { id: 'microShiftPct', label: 'Micro-Timing' },
                        { id: 'probability', label: 'Probability' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setExpressionLane(mode.id)}
                        className={`px-2 py-0.5 rounded text-[10px] font-medium whitespace-nowrap ${
                          expressionLane === mode.id
                            ? 'bg-sky-500/25 text-sky-300 border border-sky-500/40'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-end">
                  <div className="w-20 shrink-0 text-[10px] font-mono text-slate-400 px-2 pb-2 border-r border-slate-800">
                    {expressionLane === 'velocity'
                      ? 'VEL %'
                      : expressionLane === 'ratchet'
                      ? 'ROLL'
                      : expressionLane === 'microShiftPct'
                      ? 'SHIFT'
                      : 'PROB %'}
                  </div>
                  <div className="flex-1 grid grid-cols-[repeat(32,minmax(0,1fr))] h-12 items-end gap-px px-px">
                    {Array.from({ length: TOTAL_STEPS }, (_, st) => {
                      const notesHere = midiNotes.filter((n) => n.startStep === st);
                      const hasNote = notesHere.length > 0;
                      const primary = notesHere[0];

                      let heightPct = 0;
                      let labelText = '';
                      let barColor = 'bg-purple-500/80';

                      if (primary) {
                        if (expressionLane === 'velocity') {
                          heightPct = Math.round(primary.velocity * 100);
                          labelText = `${heightPct}`;
                        } else if (expressionLane === 'ratchet') {
                          const r = primary.ratchet ?? 1;
                          heightPct = r * 25;
                          labelText = `${r}x`;
                          barColor = r > 1 ? 'bg-amber-400' : 'bg-slate-500';
                        } else if (expressionLane === 'microShiftPct') {
                          const ms = primary.microShiftPct ?? 0;
                          heightPct = Math.min(100, Math.max(20, 50 + ms));
                          labelText = ms === 0 ? '0' : `${ms > 0 ? '+' : ''}${ms}`;
                          barColor = ms === 0 ? 'bg-slate-500' : ms > 0 ? 'bg-sky-400' : 'bg-emerald-400';
                        } else {
                          const prob = Math.round((primary.probability ?? 1) * 100);
                          heightPct = prob;
                          labelText = `${prob}`;
                          barColor = prob < 100 ? 'bg-fuchsia-400' : 'bg-sky-400';
                        }
                      }

                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => handleStepExpressionClick(st)}
                          disabled={!hasNote}
                          className="h-full flex flex-col items-center justify-end bg-[#07090D] hover:bg-slate-800/60 disabled:opacity-40 relative rounded-t"
                          title={hasNote ? `Step ${st + 1}: ${labelText}` : `No note starts on step ${st + 1}`}
                        >
                          {hasNote && (
                            <>
                              <span className="text-[8px] font-mono text-slate-300 leading-none mb-0.5">
                                {labelText}
                              </span>
                              <div
                                className={`w-full rounded-t-sm transition-all ${barColor}`}
                                style={{ height: `${Math.max(18, heightPct * 0.72)}%` }}
                              />
                            </>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: FINE BEAT PATTERN MATRIX (16/32 STEPS + EUCLIDEAN + RATCHETS)  */}
      {/* ===================================================================== */}
      {activeTab === 'beats' && (
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl bg-[#10141D] border border-slate-800/90 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <span className="font-semibold text-slate-400">Drum Kit:</span>
                <select
                  value={kitPreset}
                  onChange={(e) => {
                    const nextKitId = e.target.value as GenreKitId;
                    onSelectKitPreset(nextKitId);
                    onChangePattern(getGenreKit(nextKitId).pattern);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#0A0D12] border border-slate-700 text-purple-300 text-xs font-medium focus:outline-none focus:border-purple-500"
                >
                  {GENRE_KITS.map((gk) => (
                    <option key={gk.id} value={gk.id}>
                      {gk.name} ({gk.regionTag}) · {gk.bpm} BPM
                    </option>
                  ))}
                </select>
              </label>

              <div className="flex items-center rounded-lg bg-[#0A0D12] border border-slate-800 p-0.5">
                {([16, 32] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setBeatStepCount(cnt)}
                    className={`px-2.5 py-1 rounded-md text-xs font-mono font-semibold whitespace-nowrap ${
                      beatStepCount === cnt
                        ? 'bg-purple-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {cnt} Steps
                  </button>
                ))}
              </div>
            </div>

            {/* Fine Beat Paint Brush Mode */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-400 mr-1">Brush:</span>
              {(
                [
                  { id: 'toggle', label: 'Hit On/Off' },
                  { id: 'velocity', label: 'Velocity' },
                  { id: 'ratchet', label: 'Ratchet Roll' },
                  { id: 'flam', label: 'Flam' },
                  { id: 'probability', label: 'Probability' },
                  { id: 'microShiftPct', label: 'Pocket Shift' },
                ] as const
              ).map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setBeatBrush(b.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border whitespace-nowrap ${
                    beatBrush === b.id
                      ? 'bg-sky-500 text-slate-950 border-sky-400'
                      : 'bg-[#0A0D12] text-slate-300 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>

          {/* Instant Beat Pocket & Roll Presets */}
          <div className="flex flex-wrap items-center gap-2 px-1">
            <span className="text-[11px] font-mono text-slate-400 uppercase tracking-wider">Quick Pockets:</span>
            <button
              type="button"
              onClick={() => applyBeatPocketPreset('trap_hats')}
              className="px-2.5 py-1 rounded-lg bg-[#121620] hover:bg-slate-800 border border-amber-500/40 text-amber-300 text-xs font-medium whitespace-nowrap"
            >
              Trap Hi-Hat Rolls
            </button>
            <button
              type="button"
              onClick={() => applyBeatPocketPreset('amapiano_log')}
              className="px-2.5 py-1 rounded-lg bg-[#121620] hover:bg-slate-800 border border-purple-500/40 text-purple-300 text-xs font-medium whitespace-nowrap"
            >
              Amapiano Log Pocket
            </button>
            <button
              type="button"
              onClick={() => applyBeatPocketPreset('afro_clave')}
              className="px-2.5 py-1 rounded-lg bg-[#121620] hover:bg-slate-800 border border-sky-500/40 text-sky-300 text-xs font-medium whitespace-nowrap"
            >
              Afro 5/16 Clave
            </button>
            <button
              type="button"
              onClick={() => applyBeatPocketPreset('humanize_drums')}
              className="px-2.5 py-1 rounded-lg bg-[#121620] hover:bg-slate-800 border border-emerald-500/40 text-emerald-300 text-xs font-medium whitespace-nowrap"
            >
              Humanize Groove
            </button>
            <button
              type="button"
              onClick={() => applyBeatPocketPreset('double_32')}
              className="px-2.5 py-1 rounded-lg bg-[#121620] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium whitespace-nowrap"
            >
              Expand 16→32 Bars
            </button>
          </div>

          {/* Matrix Grid */}
          <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#06080C] p-3 space-y-2">
            <div className="min-w-[820px] space-y-2">
              {patternEntries.map(([rowKey, rawSteps]) => {
                const isMuted = Boolean(mutedLanes[rowKey]);
                const isSolo = soloLane === rowKey;
                const padLabel =
                  activeKit.padLabels[rowKey as DrumPadId] ||
                  DRUM_PADS.find((p) => p.id === rowKey)?.label ||
                  rowKey.replace(/([A-Z])/g, ' $1');

                return (
                  <div key={rowKey} className="space-y-1.5">
                    <div className="flex items-center gap-2.5">
                      {/* Lane Label + Mute/Solo/Rotate/Euclidean Controls */}
                      <div className="w-60 shrink-0 flex items-center justify-between gap-1.5 pr-2 border-r border-slate-800/80">
                        <button
                          type="button"
                          onClick={() => {
                            const ctx = getAudioContext();
                            triggerSynthPad(ctx, getStudioMasterNode(ctx), rowKey as DrumPadId, ctx.currentTime, 0.85, kitPreset);
                          }}
                          className="text-xs font-semibold text-slate-200 hover:text-sky-300 capitalize truncate text-left flex-1"
                          title="Click to audition drum lane"
                        >
                          {padLabel}
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => rotateBeatLane(rowKey, -1)}
                            className="p-1 rounded bg-[#121620] hover:bg-slate-800 text-slate-400 hover:text-white"
                            title="Shift lane left 1 step"
                          >
                            <ArrowLeft className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => rotateBeatLane(rowKey, 1)}
                            className="p-1 rounded bg-[#121620] hover:bg-slate-800 text-slate-400 hover:text-white"
                            title="Shift lane right 1 step"
                          >
                            <ArrowRight className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEuclideanLane((cur) => (cur === rowKey ? null : rowKey))}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                              euclideanLane === rowKey
                                ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                                : 'bg-[#121620] border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                            title="Euclidean polyrhythm generator for this lane"
                          >
                            E(k,n)
                          </button>
                          <button
                            type="button"
                            onClick={() => setMutedLanes((prev) => ({ ...prev, [rowKey]: !prev[rowKey] }))}
                            className={`p-1 rounded text-[10px] font-bold ${
                              isMuted
                                ? 'bg-red-500/25 text-red-300 border border-red-500/40'
                                : 'bg-[#121620] text-slate-400 hover:text-slate-200'
                            }`}
                            title="Mute lane"
                          >
                            {isMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSoloLane((cur) => (cur === rowKey ? null : rowKey))}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                              isSolo
                                ? 'bg-amber-500 text-slate-950'
                                : 'bg-[#121620] text-slate-400 hover:text-slate-200'
                            }`}
                            title="Solo lane"
                          >
                            S
                          </button>
                        </div>
                      </div>

                      {/* Dynamic 16 or 32 Step Buttons */}
                      <div
                        className="flex-1 grid gap-1"
                        style={{ gridTemplateColumns: `repeat(${beatStepCount}, minmax(0, 1fr))` }}
                      >
                        {Array.from({ length: beatStepCount }, (_, stepIdx) => {
                          const active = Boolean(rawSteps[stepIdx % Math.max(1, rawSteps.length)]);
                          const det = stepDetails[rowKey]?.[stepIdx];
                          const vel = det?.velocity ?? 0.85;
                          const ratchet = det?.ratchet ?? 1;
                          const prob = det?.probability ?? 1;
                          const hasFlam = Boolean(det?.flam);
                          const hasShift = Boolean(det && det.microShiftPct !== 0);
                          const isBeat = stepIdx % 4 === 0;
                          const isCurrentStep =
                            isPlayingLoop && playheadStep >= 0 && playheadStep % beatStepCount === stepIdx;

                          return (
                            <button
                              key={stepIdx}
                              type="button"
                              onClick={() => handleBeatStepClick(rowKey, stepIdx)}
                              className={`h-10 rounded-md relative overflow-hidden border transition-colors flex flex-col items-center justify-center ${
                                isCurrentStep
                                  ? 'border-sky-300 ring-1 ring-sky-400'
                                  : isBeat
                                  ? 'border-slate-700/80'
                                  : 'border-slate-800/70'
                              } ${
                                active
                                  ? 'bg-[#151C2C] text-white'
                                  : isBeat
                                  ? 'bg-[#121620] hover:bg-slate-800/80'
                                  : 'bg-[#0C0F16] hover:bg-slate-800/60'
                              }`}
                              aria-label={`${padLabel} step ${stepIdx + 1}`}
                            >
                              {active && (
                                <span
                                  className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-purple-600/85 to-sky-400/85"
                                  style={{
                                    height: `${Math.round(vel * 100)}%`,
                                    opacity: prob,
                                  }}
                                />
                              )}
                              <span className="relative z-10 text-[9px] font-mono font-bold leading-none">
                                {active ? (
                                  <>
                                    {ratchet > 1 ? `${ratchet}x` : ''}
                                    {hasFlam ? 'F' : ''}
                                    {hasShift ? '~' : ''}
                                    {prob < 1 && ratchet === 1 && !hasFlam ? `${Math.round(prob * 100)}%` : ''}
                                  </>
                                ) : (
                                  <span className="text-slate-600">{stepIdx + 1}</span>
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Inline Euclidean Rhythm Builder Drawer */}
                    {euclideanLane === rowKey && (
                      <div className="ml-60 p-2.5 rounded-lg bg-[#121722] border border-amber-500/40 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="font-semibold text-amber-300">Euclidean Polyrhythm:</span>
                          <label className="flex items-center gap-1.5 text-slate-300">
                            <span>Pulses (k):</span>
                            <input
                              type="number"
                              min={0}
                              max={beatStepCount}
                              value={eucPulses}
                              onChange={(e) => setEucPulses(Math.max(0, Math.min(beatStepCount, Number(e.target.value))))}
                              className="w-14 px-2 py-1 rounded bg-[#0A0D12] border border-slate-700 font-mono text-white"
                            />
                          </label>
                          <label className="flex items-center gap-1.5 text-slate-300">
                            <span>Cycle (n):</span>
                            <input
                              type="number"
                              min={2}
                              max={beatStepCount}
                              value={eucSteps}
                              onChange={(e) => setEucSteps(Math.max(2, Math.min(beatStepCount, Number(e.target.value))))}
                              className="w-14 px-2 py-1 rounded bg-[#0A0D12] border border-slate-700 font-mono text-white"
                            />
                          </label>
                          <label className="flex items-center gap-1.5 text-slate-300">
                            <span>Rotation:</span>
                            <input
                              type="number"
                              min={0}
                              max={beatStepCount - 1}
                              value={eucRotation}
                              onChange={(e) => setEucRotation(Math.max(0, Number(e.target.value)))}
                              className="w-14 px-2 py-1 rounded bg-[#0A0D12] border border-slate-700 font-mono text-white"
                            />
                          </label>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => applyEuclideanToLane(rowKey)}
                            className="px-3 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold whitespace-nowrap"
                          >
                            Apply E({eucPulses},{eucSteps})
                          </button>
                          <button
                            type="button"
                            onClick={() => setEuclideanLane(null)}
                            className="px-2.5 py-1 rounded-md bg-slate-800 text-slate-300 hover:text-white whitespace-nowrap"
                          >
                            Close
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: EXTREME ALGORITHMIC & COUNTERPOINT COMPOSER SUITE              */}
      {/* ===================================================================== */}
      {activeTab === 'generator' && (
        <div className="p-5 rounded-xl bg-[#10141D] border border-slate-800/90 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h4 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
                <Wand2 className="w-4 h-4 text-purple-400" />
                <span>Polyphonic Counterpoint, Chord &amp; 808 Glide Composer</span>
              </h4>
              <p className="text-xs text-slate-400 mt-1">
                Compose full melodic phrases, lush Neo-Soul chord progressions, Afro-kalimba polyrhythms, or sliding Drill 808 basslines locked to {scaleRoot} {activeScale.name}.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono text-sky-300 shrink-0">
              <span>{bpm} BPM</span>
              <span className="text-slate-600">·</span>
              <span>{scaleRoot} {activeScale.name}</span>
            </div>
          </div>

          {/* 6 Contours */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {(
              [
                {
                  id: 'afro_kalimba',
                  label: 'Afro-Kalimba Syncopation',
                  desc: 'Euclidean bounce with natural off-beat pocket & double ratchets',
                },
                {
                  id: 'neosoul',
                  label: 'Neo-Soul Lush 7ths & Glides',
                  desc: 'Stacked harmonic chords + expressive top-line voice leading',
                },
                {
                  id: 'drill_808',
                  label: 'Drill / Trap 808 & Rolls',
                  desc: 'Sliding octave 808s with 2x/3x ratchet transitions',
                },
                {
                  id: 'call_response',
                  label: 'Call & Response Counterpoint',
                  desc: 'Bar 1 motif answered by inverted Bar 2 resolution phrase',
                },
                {
                  id: 'wave',
                  label: 'Harmonic Wave Sweep',
                  desc: 'Flowing melodic contour sweeping cleanly across your scale',
                },
                {
                  id: 'fibonacci',
                  label: 'Fibonacci Golden Rhythm',
                  desc: 'Mathematical asymmetric spacing for organic hypnotic hooks',
                },
              ] as const
            ).map((profile) => (
              <button
                key={profile.id}
                type="button"
                onClick={() => setGeneratorProfile(profile.id)}
                className={`p-3.5 rounded-xl border text-left transition-colors ${
                  generatorProfile === profile.id
                    ? 'bg-purple-600/20 border-purple-500 text-white'
                    : 'bg-[#0A0D12] border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-bold text-slate-100">{profile.label}</div>
                <div className="text-[11px] text-slate-400 mt-1 leading-relaxed">{profile.desc}</div>
              </button>
            ))}
          </div>

          {/* Arrangement Scope & Expression Parameters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            <label className="block space-y-1 text-xs">
              <span className="text-slate-400">Composition Scope</span>
              <select
                value={generatorScope}
                onChange={(e) => setGeneratorScope(e.target.value as GeneratorScope)}
                className="w-full px-3 py-2 rounded-lg bg-[#0A0D12] border border-slate-700 text-slate-200"
              >
                <option value="lead">Lead Melody Only</option>
                <option value="chords_melody">Chords + Top Melody</option>
                <option value="bass_glide">808 Glide Bassline</option>
                <option value="full_trio">Full Trio (Chords + Lead + Bass)</option>
              </select>
            </label>

            <label className="block space-y-1 text-xs">
              <span className="text-slate-400">Rhythmic Density</span>
              <select
                value={generatorDensity}
                onChange={(e) => setGeneratorDensity(e.target.value as 'sparse' | 'balanced' | 'dense')}
                className="w-full px-3 py-2 rounded-lg bg-[#0A0D12] border border-slate-700 text-slate-200"
              >
                <option value="sparse">Sparse (Space for Vocals)</option>
                <option value="balanced">Balanced Groove</option>
                <option value="dense">Dense / Intricate</option>
              </select>
            </label>

            <label className="block space-y-1 text-xs">
              <span className="text-slate-400">Octave Register</span>
              <select
                value={generatorRegister}
                onChange={(e) => setGeneratorRegister(e.target.value as 'bass' | 'mid' | 'lead')}
                className="w-full px-3 py-2 rounded-lg bg-[#0A0D12] border border-slate-700 text-slate-200"
              >
                <option value="bass">Low Bass (C2–F#3)</option>
                <option value="mid">Mid Keys / Chords (E3–E5)</option>
                <option value="lead">High Lead (E4–E6)</option>
              </select>
            </label>

            <div className="flex flex-col justify-end gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setGeneratorHumanize((h) => !h)}
                  className={`flex-1 px-2.5 py-2 rounded-lg text-xs font-medium border whitespace-nowrap ${
                    generatorHumanize
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-[#0A0D12] border-slate-800 text-slate-400'
                  }`}
                >
                  Humanize: {generatorHumanize ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => setGeneratorReplace((r) => !r)}
                  className={`flex-1 px-2.5 py-2 rounded-lg text-xs font-medium border whitespace-nowrap ${
                    generatorReplace
                      ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                      : 'bg-purple-500/20 border-purple-500/40 text-purple-300'
                  }`}
                >
                  {generatorReplace ? 'Replace Roll' : 'Layer Notes'}
                </button>
              </div>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80">
            <span className="text-[11px] text-slate-400 font-mono">
              Variation Seed #{generatorSeed} · Non-destructive (Undo supported in Studio)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setGeneratorSeed((s) => s + 1)}
                className="px-3.5 py-2 rounded-lg bg-[#0A0D12] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
              >
                <Shuffle className="w-3.5 h-3.5 text-amber-400" />
                <span>Next Variation</span>
              </button>
              <button
                type="button"
                onClick={handleGenerateExtremeComposition}
                className="px-5 py-2 rounded-lg bg-gradient-to-r from-purple-600 to-sky-500 hover:from-purple-500 hover:to-sky-400 text-white text-xs font-bold flex items-center gap-2 whitespace-nowrap shadow-lg shadow-purple-950/50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Compose Extreme Pattern</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
