import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Square,
  Layers,
  Trash2,
  Music2,
  Volume2,
  ArrowUp,
  ArrowDown,
  Eraser,
  Pencil,
  MousePointer,
  Repeat,
} from 'lucide-react';
import {
  DRUM_PADS,
  clearMasterPlaybackMetadata,
  ensureStudioAudioResumed,
  getAudioContext,
  getStudioMasterNode,
  renderPadMelodyPatternToBuffer,
  setMasterPlaybackMetadata,
  triggerPitchedBeatPad,
  type AdsrEnvelope,
  type DrumPadId,
} from '../../audio/studioAudio';
import { midiToNoteName } from '../../audio/toneInstruments';
import { getGenreKit, type GenreKitId } from '../../audio/genreKits';
import type { PadSampleAssignment } from '../../firebase';
import type { PadMelodyNote } from '../../types/studioPro';

interface MelodyPatternEditorProps {
  bpm: number;
  musicalKey: string;
  kitPreset: GenreKitId;
  padAssignments: PadSampleAssignment[];
  padSampleBuffers: Partial<Record<DrumPadId, AudioBuffer>>;
  padAdsrs: Record<string, AdsrEnvelope>;
  notes: PadMelodyNote[];
  onChangeNotes: (notes: PadMelodyNote[]) => void;
  onBounceToTimeline: (
    buffer: AudioBuffer,
    clipName: string,
    trackKind?: 'instrument' | 'drums' | 'audio'
  ) => void;
  onStatusMessage: (msg: string) => void;
}

const SCALE_ROOTS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

const SCALE_GUIDES: { id: string; name: string; intervals: number[] }[] = [
  { id: 'chromatic', name: 'Chromatic (All Notes)', intervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  { id: 'natural_minor', name: 'Natural Minor', intervals: [0, 2, 3, 5, 7, 8, 10] },
  { id: 'minor_pentatonic', name: 'Minor Pentatonic', intervals: [0, 3, 5, 7, 10] },
  { id: 'major', name: 'Major (Ionian)', intervals: [0, 2, 4, 5, 7, 9, 11] },
  { id: 'dorian', name: 'Dorian Mode', intervals: [0, 2, 3, 5, 7, 9, 10] },
  { id: 'mixolydian', name: 'Mixolydian Mode', intervals: [0, 2, 4, 5, 7, 9, 10] },
  { id: 'harmonic_minor', name: 'Harmonic Minor', intervals: [0, 2, 3, 5, 7, 8, 11] },
];

const PAD_COLOR_MAP: Record<string, string> = {
  logDrum: '#38BDF8',
  subBass: '#A855F7',
  kick808: '#F43F5E',
  pluck: '#10B981',
  nyatiti: '#F59E0B',
  kora: '#FBBF24',
  marimba: '#34D399',
  mbira: '#2DD4BF',
  steelpan: '#22D3EE',
  orutu: '#FB923C',
  sitar: '#EC4899',
  brass: '#F97316',
  rhodesC: '#818CF8',
  rhodesF: '#6366F1',
  rhodesG: '#8B5CF6',
  talkingDrum: '#A3E635',
  djembe: '#4ADE80',
  vocalChop: '#E879F9',
};

function getPadColor(padId: string): string {
  if (PAD_COLOR_MAP[padId]) return PAD_COLOR_MAP[padId];
  let hash = 0;
  for (let i = 0; i < padId.length; i++) {
    hash = (hash * 31 + padId.charCodeAt(i)) % 360;
  }
  return `hsl(${hash}, 72%, 58%)`;
}

// MIDI pitch range C2 (36) to C6 (84)
const GRID_MIN_MIDI = 36;
const GRID_MAX_MIDI = 84;
const PITCH_ROWS: number[] = Array.from(
  { length: GRID_MAX_MIDI - GRID_MIN_MIDI + 1 },
  (_, idx) => GRID_MAX_MIDI - idx
);

type PadFilterCategory = 'melodic' | 'drums_bass' | 'custom' | 'all';
type EditorTool = 'draw' | 'select' | 'erase';

function parseRoot(musicalKey: string): string {
  const match = musicalKey.trim().match(/^([A-G]#?)/i);
  const candidate = match ? match[1].toUpperCase() : 'A';
  return SCALE_ROOTS.includes(candidate as (typeof SCALE_ROOTS)[number]) ? candidate : 'A';
}

export function MelodyPatternEditor({
  bpm,
  musicalKey,
  kitPreset,
  padAssignments,
  padSampleBuffers,
  padAdsrs,
  notes,
  onChangeNotes,
  onBounceToTimeline,
  onStatusMessage,
}: MelodyPatternEditorProps) {
  const activeKit = useMemo(() => getGenreKit(kitPreset), [kitPreset]);
  const assignmentByPad = useMemo(() => {
    const map = new Map<string, PadSampleAssignment>();
    padAssignments.forEach((a) => map.set(a.padId, a));
    return map;
  }, [padAssignments]);

  // Editor Controls
  const [activePadId, setActivePadId] = useState<DrumPadId>('nyatiti');
  const [padFilter, setPadFilter] = useState<PadFilterCategory>('melodic');
  const [isolateActivePad, setIsolateActivePad] = useState<boolean>(false);
  const [tool, setTool] = useState<EditorTool>('draw');
  const [stepCount, setStepCount] = useState<16 | 32>(32);
  const [noteDuration, setNoteDuration] = useState<number>(2);
  const [velocity, setVelocity] = useState<number>(0.85);
  const [swingPct, setSwingPct] = useState<number>(10);
  const [scaleRoot, setScaleRoot] = useState<string>(() => parseRoot(musicalKey));
  const [scaleGuideId, setScaleGuideId] = useState<string>('minor_pentatonic');
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [reassignTargetPad, setReassignTargetPad] = useState<DrumPadId>('kora');
  const [bouncing, setBouncing] = useState<boolean>(false);

  // Drag-to-stretch duration state
  const dragDraftRef = useRef<{ noteId: string; startStep: number } | null>(null);

  // Live Lookahead Playback State
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playheadStep, setPlayheadStep] = useState<number>(-1);
  const schedulerRef = useRef<number | null>(null);
  const uiTimersRef = useRef<number[]>([]);
  const isPlayingRef = useRef<boolean>(false);
  const nextStepTimeRef = useRef<number>(0);
  const currentStepRef = useRef<number>(0);

  // Live Refs so pattern/pad edits apply mid-loop
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const bpmRef = useRef(bpm);
  bpmRef.current = bpm;
  const stepCountRef = useRef(stepCount);
  stepCountRef.current = stepCount;
  const swingRef = useRef(swingPct);
  swingRef.current = swingPct;
  const buffersRef = useRef(padSampleBuffers);
  buffersRef.current = padSampleBuffers;
  const adsrsRef = useRef(padAdsrs);
  adsrsRef.current = padAdsrs;
  const kitRef = useRef(kitPreset);
  kitRef.current = kitPreset;
  const isolateRef = useRef(isolateActivePad);
  isolateRef.current = isolateActivePad;
  const activePadRef = useRef(activePadId);
  activePadRef.current = activePadId;

  const filteredPads = useMemo(() => {
    return DRUM_PADS.filter((pad) => {
      if (padFilter === 'custom') return assignmentByPad.has(pad.id);
      if (padFilter === 'melodic') return pad.category === 'melodic';
      if (padFilter === 'drums_bass') return pad.category === 'drums' || pad.id === 'subBass';
      return true;
    });
  }, [padFilter, assignmentByPad]);

  const inScalePitchClasses = useMemo(() => {
    const guide = SCALE_GUIDES.find((g) => g.id === scaleGuideId) || SCALE_GUIDES[0];
    const rootIdx = SCALE_ROOTS.indexOf(scaleRoot as (typeof SCALE_ROOTS)[number]);
    const base = rootIdx >= 0 ? rootIdx : 9;
    return new Set(guide.intervals.map((iv) => (base + iv) % 12));
  }, [scaleRoot, scaleGuideId]);

  const visibleNotes = useMemo(() => {
    const bounded = notes.filter((n) => n.startStep < stepCount);
    if (!isolateActivePad) return bounded;
    return bounded.filter((n) => n.padId === activePadId);
  }, [notes, stepCount, isolateActivePad, activePadId]);

  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedNoteId) || null,
    [notes, selectedNoteId]
  );

  const usedPadsCount = useMemo(() => {
    return new Set(notes.map((n) => n.padId)).size;
  }, [notes]);

  const getPadDisplayName = useCallback(
    (padId: string): string => {
      const custom = assignmentByPad.get(padId);
      if (custom) return custom.sampleName;
      return (
        activeKit.padLabels[padId as DrumPadId] ||
        DRUM_PADS.find((p) => p.id === padId)?.label ||
        padId
      );
    },
    [assignmentByPad, activeKit]
  );

  const auditionPadAtPitch = useCallback(
    async (padId: DrumPadId, midiPitch: number, vel = velocity, durSteps = noteDuration) => {
      await ensureStudioAudioResumed();
      const ctx = getAudioContext();
      const stepSec = 60 / Math.max(40, Math.min(240, bpm)) / 4;
      triggerPitchedBeatPad(
        ctx,
        getStudioMasterNode(ctx),
        padId,
        midiPitch,
        ctx.currentTime + 0.005,
        Math.max(0.14, durSteps * stepSec),
        vel,
        padSampleBuffers[padId],
        kitPreset,
        padAdsrs[padId]
      );
    },
    [bpm, kitPreset, noteDuration, padAdsrs, padSampleBuffers, velocity]
  );

  // Clean up drag listener on pointerup
  useEffect(() => {
    const handleUp = () => {
      dragDraftRef.current = null;
    };
    window.addEventListener('pointerup', handleUp);
    return () => window.removeEventListener('pointerup', handleUp);
  }, []);

  // Stop playback loop cleanly
  const stopPlayback = useCallback(() => {
    isPlayingRef.current = false;
    if (schedulerRef.current !== null) {
      window.clearInterval(schedulerRef.current);
      schedulerRef.current = null;
    }
    uiTimersRef.current.forEach((id) => window.clearTimeout(id));
    uiTimersRef.current = [];
    setIsPlaying(false);
    setPlayheadStep(-1);
    clearMasterPlaybackMetadata('Melody Pattern Editor');
  }, []);

  useEffect(() => {
    return () => stopPlayback();
  }, [stopPlayback]);

  const startPlayback = useCallback(async () => {
    await ensureStudioAudioResumed();
    const ctx = getAudioContext();
    const master = getStudioMasterNode(ctx);

    isPlayingRef.current = true;
    setIsPlaying(true);
    currentStepRef.current = 0;
    nextStepTimeRef.current = ctx.currentTime + 0.04;

    setMasterPlaybackMetadata({
      artist: 'Melody Pattern Editor',
      title: `${getPadDisplayName(activePadId)} · ${bpmRef.current} BPM`,
      source: 'Melody Pattern Editor',
      isPlaying: true,
    });

    const scheduleStep = (stepIdx: number, baseTime: number, stepSec: number) => {
      const swingOffset = stepIdx % 2 === 1 ? (swingRef.current / 100) * (stepSec * 0.65) : 0;
      const when = baseTime + swingOffset;

      const delayMs = Math.max(0, (when - ctx.currentTime) * 1000);
      const tId = window.setTimeout(() => {
        if (isPlayingRef.current) setPlayheadStep(stepIdx);
      }, delayMs);
      uiTimersRef.current.push(tId);
      if (uiTimersRef.current.length > 64) {
        uiTimersRef.current = uiTimersRef.current.slice(-32);
      }

      const activeNotesHere = notesRef.current.filter((n) => {
        if (n.startStep !== stepIdx) return false;
        if (isolateRef.current && n.padId !== activePadRef.current) return false;
        return true;
      });

      activeNotesHere.forEach((note) => {
        const padId = note.padId as DrumPadId;
        triggerPitchedBeatPad(
          ctx,
          master,
          padId,
          note.pitch,
          when,
          Math.max(0.08, note.durationSteps * stepSec),
          note.velocity,
          buffersRef.current[padId],
          kitRef.current,
          adsrsRef.current[padId]
        );
      });
    };

    const tick = () => {
      if (!isPlayingRef.current) return;
      const stepSec = 60 / Math.max(40, Math.min(240, bpmRef.current)) / 4;
      while (nextStepTimeRef.current < ctx.currentTime + 0.1) {
        scheduleStep(currentStepRef.current, nextStepTimeRef.current, stepSec);
        nextStepTimeRef.current += stepSec;
        currentStepRef.current = (currentStepRef.current + 1) % stepCountRef.current;
      }
    };

    tick();
    schedulerRef.current = window.setInterval(tick, 25);
  }, [activePadId, getPadDisplayName]);

  const togglePlayback = () => {
    if (isPlaying) {
      stopPlayback();
    } else {
      void startPlayback();
    }
  };

  // Grid Pointer Drawing & Dragging
  const handleCellPointerDown = (pitch: number, step: number) => {
    const existing = visibleNotes.find(
      (n) => n.pitch === pitch && step >= n.startStep && step < n.startStep + n.durationSteps
    );

    if (tool === 'erase') {
      if (existing) {
        onChangeNotes(notes.filter((n) => n.id !== existing.id));
        if (selectedNoteId === existing.id) setSelectedNoteId(null);
      }
      return;
    }

    if (tool === 'select') {
      if (existing) {
        setSelectedNoteId(existing.id);
        void auditionPadAtPitch(existing.padId as DrumPadId, existing.pitch, existing.velocity, existing.durationSteps);
      }
      return;
    }

    // Draw mode: if clicking existing note of same pitch & overlapping start, toggle remove; otherwise draw new note assigned to activePadId
    if (existing && existing.padId === activePadId) {
      onChangeNotes(notes.filter((n) => n.id !== existing.id));
      if (selectedNoteId === existing.id) setSelectedNoteId(null);
      return;
    }

    const id = `pad_mel_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const clampedDur = Math.min(noteDuration, stepCount - step);
    const created: PadMelodyNote = {
      id,
      pitch,
      startStep: step,
      durationSteps: Math.max(1, clampedDur),
      velocity,
      padId: activePadId,
    };
    onChangeNotes([...notes, created]);
    setSelectedNoteId(id);
    dragDraftRef.current = { noteId: id, startStep: step };
    void auditionPadAtPitch(activePadId, pitch, velocity, created.durationSteps);
  };

  const handleCellPointerEnter = (step: number) => {
    const draft = dragDraftRef.current;
    if (!draft) return;
    if (step < draft.startStep) return;
    const newDur = Math.max(1, Math.min(16, step - draft.startStep + 1));
    onChangeNotes(
      notesRef.current.map((n) => (n.id === draft.noteId ? { ...n, durationSteps: newDur } : n))
    );
  };

  const handleNoteClick = (note: PadMelodyNote, e: React.MouseEvent) => {
    e.stopPropagation();
    if (tool === 'erase') {
      onChangeNotes(notes.filter((n) => n.id !== note.id));
      if (selectedNoteId === note.id) setSelectedNoteId(null);
      return;
    }
    setSelectedNoteId(note.id);
    void auditionPadAtPitch(note.padId as DrumPadId, note.pitch, note.velocity, note.durationSteps);
  };

  const handleNoteContextMenu = (noteId: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onChangeNotes(notes.filter((n) => n.id !== noteId));
    if (selectedNoteId === noteId) setSelectedNoteId(null);
  };

  // Starter Multi-Pad Melodic Patterns
  const loadStarterPattern = (preset: 'afro_nyatiti' | 'kora_marimba' | 'sub_steelpan') => {
    const now = Date.now();
    let built: PadMelodyNote[] = [];

    if (preset === 'afro_nyatiti') {
      built = [
        // Log Drum melodic bassline
        { id: `sp_1_${now}`, pitch: 45, startStep: 0, durationSteps: 3, velocity: 0.92, padId: 'logDrum' },
        { id: `sp_2_${now}`, pitch: 48, startStep: 3, durationSteps: 2, velocity: 0.82, padId: 'logDrum' },
        { id: `sp_3_${now}`, pitch: 45, startStep: 6, durationSteps: 2, velocity: 0.88, padId: 'logDrum' },
        { id: `sp_4_${now}`, pitch: 43, startStep: 10, durationSteps: 3, velocity: 0.9, padId: 'logDrum' },
        { id: `sp_5_${now}`, pitch: 45, startStep: 16, durationSteps: 3, velocity: 0.92, padId: 'logDrum' },
        { id: `sp_6_${now}`, pitch: 52, startStep: 22, durationSteps: 2, velocity: 0.86, padId: 'logDrum' },
        { id: `sp_7_${now}`, pitch: 50, startStep: 26, durationSteps: 3, velocity: 0.88, padId: 'logDrum' },
        // Nyatiti Lyre top hook
        { id: `sp_8_${now}`, pitch: 69, startStep: 0, durationSteps: 2, velocity: 0.84, padId: 'nyatiti' },
        { id: `sp_9_${now}`, pitch: 72, startStep: 4, durationSteps: 2, velocity: 0.78, padId: 'nyatiti' },
        { id: `sp_10_${now}`, pitch: 76, startStep: 8, durationSteps: 3, velocity: 0.88, padId: 'nyatiti' },
        { id: `sp_11_${now}`, pitch: 74, startStep: 12, durationSteps: 2, velocity: 0.76, padId: 'nyatiti' },
        { id: `sp_12_${now}`, pitch: 72, startStep: 18, durationSteps: 2, velocity: 0.82, padId: 'nyatiti' },
        { id: `sp_13_${now}`, pitch: 69, startStep: 24, durationSteps: 4, velocity: 0.86, padId: 'nyatiti' },
      ];
      setActivePadId('nyatiti');
    } else if (preset === 'kora_marimba') {
      built = [
        { id: `km_1_${now}`, pitch: 60, startStep: 0, durationSteps: 2, velocity: 0.85, padId: 'kora' },
        { id: `km_2_${now}`, pitch: 64, startStep: 2, durationSteps: 2, velocity: 0.78, padId: 'kora' },
        { id: `km_3_${now}`, pitch: 67, startStep: 6, durationSteps: 3, velocity: 0.88, padId: 'kora' },
        { id: `km_4_${now}`, pitch: 72, startStep: 10, durationSteps: 2, velocity: 0.84, padId: 'kora' },
        { id: `km_5_${now}`, pitch: 69, startStep: 16, durationSteps: 2, velocity: 0.85, padId: 'kora' },
        { id: `km_6_${now}`, pitch: 67, startStep: 20, durationSteps: 2, velocity: 0.8, padId: 'kora' },
        { id: `km_7_${now}`, pitch: 64, startStep: 24, durationSteps: 4, velocity: 0.88, padId: 'kora' },
        // Interlocking Marimba answer
        { id: `km_8_${now}`, pitch: 55, startStep: 4, durationSteps: 2, velocity: 0.78, padId: 'marimba' },
        { id: `km_9_${now}`, pitch: 57, startStep: 12, durationSteps: 2, velocity: 0.82, padId: 'marimba' },
        { id: `km_10_${now}`, pitch: 60, startStep: 14, durationSteps: 2, velocity: 0.76, padId: 'marimba' },
        { id: `km_11_${now}`, pitch: 55, startStep: 22, durationSteps: 2, velocity: 0.82, padId: 'marimba' },
        { id: `km_12_${now}`, pitch: 57, startStep: 28, durationSteps: 4, velocity: 0.84, padId: 'marimba' },
      ];
      setActivePadId('kora');
    } else {
      built = [
        { id: `ss_1_${now}`, pitch: 40, startStep: 0, durationSteps: 4, velocity: 0.94, padId: 'subBass' },
        { id: `ss_2_${now}`, pitch: 43, startStep: 7, durationSteps: 3, velocity: 0.88, padId: 'subBass' },
        { id: `ss_3_${now}`, pitch: 45, startStep: 10, durationSteps: 4, velocity: 0.92, padId: 'subBass' },
        { id: `ss_4_${now}`, pitch: 40, startStep: 16, durationSteps: 4, velocity: 0.94, padId: 'subBass' },
        { id: `ss_5_${now}`, pitch: 47, startStep: 24, durationSteps: 4, velocity: 0.9, padId: 'subBass' },
        { id: `ss_6_${now}`, pitch: 64, startStep: 2, durationSteps: 2, velocity: 0.82, padId: 'steelpan' },
        { id: `ss_7_${now}`, pitch: 67, startStep: 6, durationSteps: 2, velocity: 0.84, padId: 'steelpan' },
        { id: `ss_8_${now}`, pitch: 71, startStep: 12, durationSteps: 2, velocity: 0.88, padId: 'steelpan' },
        { id: `ss_9_${now}`, pitch: 69, startStep: 18, durationSteps: 2, velocity: 0.8, padId: 'steelpan' },
        { id: `ss_10_${now}`, pitch: 72, startStep: 26, durationSteps: 3, velocity: 0.88, padId: 'steelpan' },
      ];
      setActivePadId('steelpan');
    }

    onChangeNotes(built);
    setSelectedNoteId(built[0]?.id ?? null);
    onStatusMessage(`Loaded "${preset.replace('_', ' & ')}" multi-pad melodic pattern.`);
  };

  const shiftOctave = (delta: number) => {
    const targetNotes = isolateActivePad
      ? notes.filter((n) => n.padId === activePadId)
      : notes;
    if (targetNotes.length === 0) return;

    onChangeNotes(
      notes.map((n) => {
        if (isolateActivePad && n.padId !== activePadId) return n;
        return {
          ...n,
          pitch: Math.max(GRID_MIN_MIDI, Math.min(GRID_MAX_MIDI, n.pitch + delta)),
        };
      })
    );
  };

  const handleBulkReassignPad = () => {
    const count = notes.filter((n) => n.padId === activePadId).length;
    if (count === 0) return;
    onChangeNotes(
      notes.map((n) => (n.padId === activePadId ? { ...n, padId: reassignTargetPad } : n))
    );
    setActivePadId(reassignTargetPad);
    onStatusMessage(
      `Reassigned ${count} notes from ${getPadDisplayName(activePadId)} to ${getPadDisplayName(reassignTargetPad)}.`
    );
  };

  const handleBounceToDaw = async () => {
    if (notes.length === 0) return;
    setBouncing(true);
    try {
      const buf = await renderPadMelodyPatternToBuffer(
        notes,
        bpm,
        stepCount,
        padSampleBuffers,
        kitPreset,
        padAdsrs,
        swingPct
      );
      onBounceToTimeline(
        buf,
        `Pad Melody (${getPadDisplayName(activePadId)} + ${Math.max(0, usedPadsCount - 1)})`,
        'instrument'
      );
      onStatusMessage(
        `Bounced ${notes.length}-note Melody Pattern (${usedPadsCount} beat pads) to DAW Instrument track.`
      );
    } finally {
      setBouncing(false);
    }
  };

  return (
    <div className="rounded-xl bg-[#0B0E14] border border-slate-800 p-5 space-y-5">
      {/* Header & Primary Transport */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div className="min-w-0">
          <h3 className="font-display text-lg font-semibold text-slate-100 flex items-center gap-2">
            <Music2 className="w-4 h-4 text-sky-400 shrink-0" />
            <span>Melody Pattern Editor</span>
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-1 tabular-nums">
            <span>{bpm} BPM</span>
            <span aria-hidden="true">·</span>
            <span>{musicalKey}</span>
            <span aria-hidden="true">·</span>
            <span>{notes.length} notes drawn</span>
            <span aria-hidden="true">·</span>
            <span>{usedPadsCount} beat pads assigned</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center rounded-lg bg-[#121620] border border-slate-800 p-0.5">
            {([16, 32] as const).map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => setStepCount(cnt)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-mono font-semibold whitespace-nowrap transition-colors ${
                  stepCount === cnt
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {cnt} Steps
              </button>
            ))}
          </div>

          <label className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#121620] border border-slate-800 text-xs text-slate-300">
            <span className="text-slate-400">Swing</span>
            <input
              type="range"
              min={0}
              max={45}
              step={5}
              value={swingPct}
              onChange={(e) => setSwingPct(Number(e.target.value))}
              aria-label="Melody pattern swing"
              className="studio-slider w-16"
            />
            <span className="font-mono text-sky-300 tabular-nums w-8 text-right">{swingPct}%</span>
          </label>

          <button
            type="button"
            onClick={togglePlayback}
            disabled={notes.length === 0 && !isPlaying}
            className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-40 ${
              isPlaying
                ? 'bg-red-500/20 border border-red-500/50 text-red-200 hover:bg-red-500/30'
                : 'bg-sky-500 hover:bg-sky-400 text-slate-950'
            }`}
          >
            {isPlaying ? <Square className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            <span>{isPlaying ? 'Stop' : 'Play Pattern'}</span>
          </button>

          <button
            type="button"
            onClick={handleBounceToDaw}
            disabled={notes.length === 0 || bouncing}
            className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40 transition-colors"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{bouncing ? 'Bouncing...' : 'Bounce to DAW'}</span>
          </button>
        </div>
      </div>

      {/* Beat Pad Sound Selector & Assignment Palette */}
      <div className="space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-200">
              Assign Beat Pad Sound:
            </span>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#121620] border border-slate-800">
              {(
                [
                  { id: 'melodic', label: 'Melodic & World' },
                  { id: 'drums_bass', label: 'Bass & Drums' },
                  { id: 'custom', label: `Custom (${padAssignments.length})` },
                  { id: 'all', label: 'All 32 Pads' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPadFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                    padFilter === tab.id
                      ? 'bg-slate-700 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsolateActivePad((v) => !v)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap transition-colors ${
                isolateActivePad
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-[#121620] border-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              {isolateActivePad ? `Isolating: ${getPadDisplayName(activePadId)}` : 'Showing All Assigned Pads'}
            </button>

            <select
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) {
                  loadStarterPattern(e.target.value as 'afro_nyatiti' | 'kora_marimba' | 'sub_steelpan');
                  e.target.value = '';
                }
              }}
              aria-label="Load starter pad melody pattern"
              className="px-3 py-1.5 rounded-lg bg-[#121620] border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
            >
              <option value="" disabled>
                Load Starter Melody...
              </option>
              <option value="afro_nyatiti">Afro Log Bass &amp; Nyatiti Hook</option>
              <option value="kora_marimba">Kora &amp; Marimba Interlock</option>
              <option value="sub_steelpan">808 Sub &amp; Steelpan Bounce</option>
            </select>
          </div>
        </div>

        {/* Pad Grid Buttons */}
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2">
          {filteredPads.length === 0 ? (
            <div className="col-span-full py-4 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-lg">
              No custom audio samples assigned to beat pads yet. Assign samples in the Multitrack DAW Pad Bank or switch to Melodic &amp; World pads.
            </div>
          ) : (
            filteredPads.map((pad) => {
              const isSelected = activePadId === pad.id;
              const padColor = getPadColor(pad.id);
              const padLabel = getPadDisplayName(pad.id);
              const noteCount = notes.filter((n) => n.padId === pad.id).length;
              const hasCustom = assignmentByPad.has(pad.id);

              return (
                <div
                  key={pad.id}
                  className={`flex items-center justify-between rounded-lg border px-2.5 py-2 transition-colors ${
                    isSelected
                      ? 'bg-[#171E2E] border-sky-400 text-white'
                      : 'bg-[#10141D] border-slate-800/90 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActivePadId(pad.id);
                      void auditionPadAtPitch(pad.id, 60, velocity, 2);
                    }}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left"
                    title={`Select ${padLabel} for drawing notes${hasCustom ? ' (Custom Sample)' : ''}`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: padColor }}
                    />
                    <span className="text-xs font-medium truncate">{padLabel}</span>
                  </button>

                  <div className="flex items-center gap-1 shrink-0 ml-1">
                    {noteCount > 0 && (
                      <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                        {noteCount}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => void auditionPadAtPitch(pad.id, 60, velocity, 2)}
                      className="p-1 rounded text-slate-400 hover:text-sky-300"
                      aria-label={`Audition ${padLabel}`}
                      title={`Preview ${padLabel}`}
                    >
                      <Volume2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Drawing Toolbar */}
      <div className="p-3 rounded-lg bg-[#10141D] border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center rounded-lg bg-[#0A0D12] border border-slate-800 p-0.5">
            {(
              [
                { id: 'draw', label: 'Draw', icon: Pencil },
                { id: 'select', label: 'Select', icon: MousePointer },
                { id: 'erase', label: 'Erase', icon: Eraser },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTool(t.id)}
                  className={`px-2.5 py-1.5 rounded-md font-medium flex items-center gap-1 whitespace-nowrap ${
                    tool === t.id
                      ? 'bg-sky-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <label className="flex items-center gap-1.5 text-slate-300">
            <span className="text-slate-400">Scale:</span>
            <select
              value={scaleRoot}
              onChange={(e) => setScaleRoot(e.target.value)}
              className="px-2 py-1.5 rounded-md bg-[#0A0D12] border border-slate-700 font-mono text-slate-100"
            >
              {SCALE_ROOTS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <select
              value={scaleGuideId}
              onChange={(e) => setScaleGuideId(e.target.value)}
              className="px-2 py-1.5 rounded-md bg-[#0A0D12] border border-slate-700 text-slate-200"
            >
              {SCALE_GUIDES.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-slate-300">
            <span className="text-slate-400">Length:</span>
            <select
              value={noteDuration}
              onChange={(e) => setNoteDuration(Number(e.target.value))}
              className="px-2 py-1.5 rounded-md bg-[#0A0D12] border border-slate-700 font-mono text-slate-100"
            >
              <option value={1}>1/16</option>
              <option value={2}>1/8 (2)</option>
              <option value={3}>Dotted 1/8 (3)</option>
              <option value={4}>1/4 (4)</option>
              <option value={8}>1/2 (8)</option>
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-slate-300">
            <span className="text-slate-400">Vel:</span>
            <input
              type="range"
              min={0.25}
              max={1}
              step={0.05}
              value={velocity}
              onChange={(e) => setVelocity(Number(e.target.value))}
              className="studio-slider w-16"
            />
            <span className="font-mono text-sky-300 tabular-nums w-8">{Math.round(velocity * 100)}%</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => shiftOctave(-12)}
            className="px-2.5 py-1.5 rounded-md bg-[#0A0D12] hover:bg-slate-800 border border-slate-700 text-slate-200 font-mono flex items-center gap-1 whitespace-nowrap"
          >
            <ArrowDown className="w-3 h-3" />
            <span>Oct</span>
          </button>
          <button
            type="button"
            onClick={() => shiftOctave(12)}
            className="px-2.5 py-1.5 rounded-md bg-[#0A0D12] hover:bg-slate-800 border border-slate-700 text-slate-200 font-mono flex items-center gap-1 whitespace-nowrap"
          >
            <ArrowUp className="w-3 h-3" />
            <span>Oct</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onChangeNotes(notes.filter((n) => n.padId !== activePadId));
              setSelectedNoteId(null);
            }}
            className="px-2.5 py-1.5 rounded-md bg-[#0A0D12] hover:bg-slate-800 border border-slate-700 text-slate-300 whitespace-nowrap"
          >
            Clear {getPadDisplayName(activePadId)}
          </button>
          <button
            type="button"
            onClick={() => {
              onChangeNotes([]);
              setSelectedNoteId(null);
            }}
            className="px-2.5 py-1.5 rounded-md bg-red-950/40 hover:bg-red-900/50 border border-red-800/60 text-red-300 flex items-center gap-1 whitespace-nowrap"
          >
            <Trash2 className="w-3 h-3" />
            <span>Clear All</span>
          </button>
        </div>
      </div>

      {/* MIDI-like Piano Roll Grid */}
      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#06080C] select-none">
        <div className="min-w-[880px]">
          {/* Step Ruler */}
          <div className="flex items-stretch border-b border-slate-800 bg-[#0E121B] h-7">
            <div className="w-20 shrink-0 px-2.5 text-[10px] font-mono text-slate-400 flex items-center justify-between border-r border-slate-800">
              <span>NOTE</span>
              <span>MIDI</span>
            </div>
            <div
              className="flex-1 grid"
              style={{ gridTemplateColumns: `repeat(${stepCount}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: stepCount }, (_, st) => {
                const isBeat = st % 4 === 0;
                const isCurrent = playheadStep === st;
                return (
                  <div
                    key={st}
                    className={`text-[10px] font-mono tabular-nums flex items-center justify-center border-r border-slate-800/70 ${
                      isCurrent
                        ? 'bg-sky-500 text-slate-950 font-bold'
                        : isBeat
                        ? 'text-slate-200 bg-slate-900/60'
                        : 'text-slate-600'
                    }`}
                  >
                    {isBeat ? `${Math.floor(st / 16) + 1}.${(Math.floor(st / 4) % 4) + 1}` : st + 1}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Pitch Rows */}
          <div className="max-h-[400px] overflow-y-auto">
            {PITCH_ROWS.map((pitch) => {
              const name = midiToNoteName(pitch);
              const isSharp = name.includes('#');
              const isRoot = name.replace(/[0-9-]/g, '') === scaleRoot;
              const inScale = inScalePitchClasses.has(pitch % 12);
              const rowNotes = visibleNotes.filter((n) => n.pitch === pitch);

              return (
                <div key={pitch} className="flex items-stretch border-b border-slate-900/90 h-6">
                  {/* Auditionable Keyboard Key */}
                  <button
                    type="button"
                    onClick={() => void auditionPadAtPitch(activePadId, pitch, velocity, noteDuration)}
                    className={`w-20 shrink-0 px-2 text-left text-[11px] font-mono border-r border-slate-800 flex items-center justify-between transition-colors ${
                      isRoot
                        ? 'bg-sky-950/70 text-sky-200 font-bold hover:bg-sky-900/70'
                        : isSharp
                        ? 'bg-[#090B10] text-slate-400 hover:bg-slate-800'
                        : inScale
                        ? 'bg-[#111520] text-slate-200 hover:bg-slate-800'
                        : 'bg-[#0B0E14] text-slate-500 hover:bg-slate-800'
                    }`}
                  >
                    <span>{name}</span>
                    <span className="text-[9px] text-slate-500 tabular-nums">{pitch}</span>
                  </button>

                  {/* Interactive Step Cells + Overlaid Assigned Pad Notes */}
                  <div className="relative flex-1">
                    <div
                      className="grid h-full"
                      style={{ gridTemplateColumns: `repeat(${stepCount}, minmax(0, 1fr))` }}
                    >
                      {Array.from({ length: stepCount }, (_, step) => {
                        const isBeat = step % 4 === 0;
                        const isBar = step % 16 === 0;
                        const isPlayhead = playheadStep === step;

                        return (
                          <div
                            key={step}
                            role="button"
                            tabIndex={-1}
                            onPointerDown={() => handleCellPointerDown(pitch, step)}
                            onPointerEnter={() => handleCellPointerEnter(step)}
                            className={`h-full border-r cursor-crosshair transition-colors ${
                              isBar
                                ? 'border-slate-700'
                                : isBeat
                                ? 'border-slate-800'
                                : 'border-slate-900/70'
                            } ${
                              isPlayhead
                                ? 'bg-sky-500/15'
                                : inScale
                                ? 'bg-[#0B0F17] hover:bg-slate-800/70'
                                : 'bg-[#07090D] hover:bg-slate-800/40'
                            }`}
                            aria-label={`${name} step ${step + 1}`}
                          />
                        );
                      })}
                    </div>

                    {/* Rendered Note Blocks Colored by Assigned Beat Pad */}
                    {rowNotes.map((note) => {
                      const clampedDur = Math.min(note.durationSteps, stepCount - note.startStep);
                      if (clampedDur <= 0) return null;
                      const padColor = getPadColor(note.padId);
                      const isSel = selectedNoteId === note.id;
                      const shortPad = getPadDisplayName(note.padId);

                      return (
                        <button
                          key={note.id}
                          type="button"
                          onClick={(e) => handleNoteClick(note, e)}
                          onContextMenu={(e) => handleNoteContextMenu(note.id, e)}
                          style={{
                            left: `${(note.startStep / stepCount) * 100}%`,
                            width: `${(clampedDur / stepCount) * 100}%`,
                            backgroundColor: padColor,
                            opacity: 0.45 + note.velocity * 0.55,
                          }}
                          className={`absolute top-0.5 bottom-0.5 rounded px-1.5 flex items-center justify-between text-[10px] font-mono font-bold text-slate-950 truncate transition-shadow ${
                            isSel ? 'ring-2 ring-white z-20' : 'ring-1 ring-black/40 z-10 hover:brightness-110'
                          }`}
                          title={`${name} · ${shortPad} · Step ${note.startStep + 1} (${clampedDur} steps) · Right-click to erase`}
                        >
                          <span className="truncate">{shortPad}</span>
                        </button>
                      );
                    })}

                    {/* Live Playhead Beam */}
                    {playheadStep >= 0 && playheadStep < stepCount && (
                      <div
                        className="pointer-events-none absolute inset-y-0 w-0.5 bg-sky-300 z-30"
                        style={{ left: `${(playheadStep / stepCount) * 100}%` }}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Selected Note Inspector & Bulk Beat Pad Reassignment Bar */}
      <div className="p-3.5 rounded-xl bg-[#10141D] border border-slate-800 flex flex-col xl:flex-row xl:items-center justify-between gap-3 text-xs">
        {selectedNote ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-slate-100 tabular-nums">
              Selected: {midiToNoteName(selectedNote.pitch)} · Step {selectedNote.startStep + 1}
            </span>

            <label className="flex items-center gap-1.5 text-slate-300">
              <span className="text-slate-400">Beat Pad Sound:</span>
              <select
                value={selectedNote.padId}
                onChange={(e) => {
                  const nextPad = e.target.value as DrumPadId;
                  onChangeNotes(
                    notes.map((n) => (n.id === selectedNote.id ? { ...n, padId: nextPad } : n))
                  );
                  void auditionPadAtPitch(nextPad, selectedNote.pitch, selectedNote.velocity, selectedNote.durationSteps);
                }}
                className="px-2.5 py-1.5 rounded-md bg-[#0A0D12] border border-sky-500/50 text-sky-200 font-medium"
              >
                {DRUM_PADS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {getPadDisplayName(p.id)} ({p.category})
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-slate-300">
              <span className="text-slate-400">Len:</span>
              <select
                value={selectedNote.durationSteps}
                onChange={(e) => {
                  const nextDur = Number(e.target.value);
                  onChangeNotes(
                    notes.map((n) =>
                      n.id === selectedNote.id ? { ...n, durationSteps: nextDur } : n
                    )
                  );
                }}
                className="px-2 py-1.5 rounded-md bg-[#0A0D12] border border-slate-700 font-mono text-slate-100"
              >
                {[1, 2, 3, 4, 6, 8, 12, 16].map((d) => (
                  <option key={d} value={d}>
                    {d} steps
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-slate-300">
              <span className="text-slate-400">Vel:</span>
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                value={selectedNote.velocity}
                onChange={(e) => {
                  const nextVel = Number(e.target.value);
                  onChangeNotes(
                    notes.map((n) =>
                      n.id === selectedNote.id ? { ...n, velocity: nextVel } : n
                    )
                  );
                }}
                className="studio-slider w-16"
              />
              <span className="font-mono text-slate-200 tabular-nums w-8">
                {Math.round(selectedNote.velocity * 100)}%
              </span>
            </label>

            <button
              type="button"
              onClick={() => {
                onChangeNotes(notes.filter((n) => n.id !== selectedNote.id));
                setSelectedNoteId(null);
              }}
              className="px-2.5 py-1.5 rounded-md bg-red-950/40 hover:bg-red-900/50 border border-red-800/60 text-red-300 whitespace-nowrap"
            >
              Delete Note
            </button>
          </div>
        ) : (
          <div className="text-slate-400">
            Click or drag across grid cells to draw notes for{' '}
            <span className="text-slate-200 font-medium">{getPadDisplayName(activePadId)}</span>. Right-click any note to erase, or select a note to reassign its beat pad sound.
          </div>
        )}

        {/* Bulk Reassign Active Pad Notes */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="text-slate-400 flex items-center gap-1">
            <Repeat className="w-3.5 h-3.5" />
            <span>Swap {getPadDisplayName(activePadId)} →</span>
          </span>
          <select
            value={reassignTargetPad}
            onChange={(e) => setReassignTargetPad(e.target.value as DrumPadId)}
            aria-label="Target beat pad sound for bulk reassignment"
            className="px-2.5 py-1.5 rounded-md bg-[#0A0D12] border border-slate-700 text-slate-200"
          >
            {DRUM_PADS.map((p) => (
              <option key={p.id} value={p.id}>
                {getPadDisplayName(p.id)}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleBulkReassignPad}
            disabled={!notes.some((n) => n.padId === activePadId)}
            className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium whitespace-nowrap disabled:opacity-40"
          >
            Reassign Pad
          </button>
        </div>
      </div>
    </div>
  );
}
