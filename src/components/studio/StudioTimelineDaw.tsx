import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Square,
  Mic,
  Undo2,
  Redo2,
  Plus,
  Scissors,
  Copy,
  ClipboardPaste,
  Trash2,
  Upload,
  Repeat,
  ZoomIn,
  ZoomOut,
  Sliders,
  Music,
  Drum,
  Activity,
  GripHorizontal,
  Layers,
  X,
  Music2,
  Clock4,
  Download,
  MousePointer,
  Move,
  Pencil,
  Eraser,
  Headphones,
  SkipBack,
  PanelLeft,
  PanelRight,
  ChevronDown,
  ChevronRight,
  Sparkles,
  Check,
  Volume2,
} from 'lucide-react';
import type {
  ArrangerSectionBlock,
  CreatorPersonaId,
  DawToolMode,
  InstrumentId,
  LyricCueBlock,
  MasterChainState,
  MidiNote,
  ProChannelStripState,
  ProEffectsRackState,
  ScreensetId,
  StudioTrack,
  TakeLaneClip,
  TimelineClip,
} from '../../types/studioPro';
import type { PadSampleAssignment } from '../../firebase';
import type { PadGroupConfig } from './PadAdsrsModal';
import {
  DRUM_PADS,
  type DrumPadId,
  type GlobalGrooveStyle,
  clearMasterPlaybackMetadata,
  getAudioContext,
  getStudioMasterNode,
  setMasterPlaybackMetadata,
  triggerSynthPad,
  triggerBufferPad,
  renderPatternToBuffer,
  renderDiscoverSampleSlice,
  triggerMetronomeClick,
} from '../../audio/studioAudio';
import {
  GENRE_KITS,
  getGenreKit,
  type GenreKitId,
  type GenreRegionGroup,
} from '../../audio/genreKits';
import { DISCOVER_CATALOG_TRACKS, type DiscoverCatalogRegion } from '../../audio/discoverCatalog';
import {
  PRO_CHANNEL_PRESETS,
  applyMasterChainToGraph,
  buildProEffectChain,
  createDefaultProChannelState,
  ensureStudioGateWorkletLoaded,
} from '../../audio/proChannelStrip';
import { encodeAudioBufferToWavBlob, triggerFileDownload } from '../../audio/exportEncoders';
import { StepSequencerGrid } from '../StepSequencerGrid';
import { PianoRollEditor } from './PianoRollEditor';
import { ProEffectsRackPanel } from './ProEffectsRackPanel';
import { SonarProChannelPanel } from './SonarProChannelPanel';
import { CakewalkInspectorDock } from './CakewalkInspectorDock';
import { ConsoleMixerView } from './ConsoleMixerView';
import { PersonaToolkitDock } from './PersonaToolkitDock';

interface ClipWaveformCanvasProps {
  buffer: AudioBuffer;
  offsetInSourceSec: number;
  durationSec: number;
  color: string;
  widthPx: number;
}

function ClipWaveformCanvas({
  buffer,
  offsetInSourceSec,
  durationSec,
  color,
  widthPx,
}: ClipWaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const clampedWidth = Math.max(40, Math.min(1600, Math.round(widthPx)));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const ch0 = buffer.getChannelData(0);
    const startSample = Math.max(0, Math.floor(offsetInSourceSec * buffer.sampleRate));
    const totalSamples = Math.max(1, Math.floor(durationSec * buffer.sampleRate));
    const endSample = Math.min(ch0.length, startSample + totalSamples);
    const span = Math.max(1, endSample - startSample);
    const step = Math.max(1, Math.floor(span / w));

    ctx.strokeStyle = color;
    ctx.lineWidth = 1.25;
    ctx.beginPath();

    for (let x = 0; x < w; x++) {
      const idx = startSample + Math.floor((x / w) * span);
      let min = 1;
      let max = -1;
      for (let j = 0; j < step && idx + j < endSample; j++) {
        const val = ch0[idx + j];
        if (val < min) min = val;
        if (val > max) max = val;
      }
      if (min > max) {
        min = 0;
        max = 0;
      }
      const yTop = (0.5 - max * 0.44) * h;
      const yBot = (0.5 - min * 0.44) * h;
      ctx.moveTo(x, yTop);
      ctx.lineTo(x, yBot);
    }
    ctx.stroke();
  }, [buffer, offsetInSourceSec, durationSec, color, clampedWidth]);

  return (
    <canvas
      ref={canvasRef}
      width={clampedWidth}
      height={46}
      className="w-full h-full pointer-events-none opacity-90"
    />
  );
}

interface StudioTimelineDawProps {
  projectArtist?: string;
  projectTitle?: string;
  bpm: number;
  timeSignature: '4/4' | '3/4' | '6/8';
  tracks: StudioTrack[];
  masterChain: MasterChainState;
  midiNotes: MidiNote[];
  selectedInstrument: InstrumentId;
  kitPreset: GenreKitId;
  pattern: Record<string, boolean[]>;
  padAssignments: PadSampleAssignment[];
  padSampleBuffers: Partial<Record<DrumPadId, AudioBuffer>>;
  discoverCustomSamples: { id: string; title: string; buffer: AudioBuffer }[];
  canUndo: boolean;
  canRedo: boolean;
  showBottomRack: boolean;
  lyrics?: string;
  onChangeLyrics?: (next: string) => void;
  onChangeMasterChain?: (next: MasterChainState) => void;
  onChangeBpm: (next: number) => void;
  onChangeTimeSignature: (sig: '4/4' | '3/4' | '6/8') => void;
  onChangeTracks: (next: StudioTrack[], recordHistory?: boolean) => void;
  onChangeMidiNotes: (next: MidiNote[]) => void;
  onSelectInstrument: (inst: InstrumentId) => void;
  onSelectKitPreset: (kitId: GenreKitId) => void;
  onChangePattern: (pat: Record<string, boolean[]>) => void;
  onAssignSampleToPad: (params: {
    padId: DrumPadId;
    sampleName: string;
    sourceType: 'catalog' | 'custom_audio';
    sourceTrackId: string;
    grooveStyle: GlobalGrooveStyle;
    bpm: number;
    sliceStartSec: number;
    sliceDurationSec: number;
    rawBuffer?: AudioBuffer;
  }) => Promise<{ savedToCloud: boolean }>;
  onRemovePadAssignment: (padId: DrumPadId) => Promise<void>;
  onUndo: () => void;
  onRedo: () => void;
  onAddTrack: (kind: StudioTrack['kind']) => void;
  onDropFilesToTrack: (trackId: string, files: FileList) => Promise<void>;
  onBounceAudioToTrack: (
    kind: StudioTrack['kind'],
    buffer: AudioBuffer,
    clipName: string,
    licenseType?: TimelineClip['licenseType']
  ) => void;
  onStatusMessage: (msg: string) => void;
  onErrorMessage: (msg: string) => void;
  padAdsrs: Record<string, { attack: number; decay: number; sustain: number; release: number }>;
  padGroups?: PadGroupConfig[];
  onOpenAdsrModal: () => void;
}

const DEFAULT_SECTIONS: ArrangerSectionBlock[] = [
  { id: 'sec_intro', name: 'Intro', startBar: 1, lengthBars: 2, color: '#EC4899', chordHint: 'Am9' },
  { id: 'sec_verse1', name: 'Verse 1', startBar: 3, lengthBars: 4, color: '#6366F1', chordHint: 'Am - F - C - G' },
  { id: 'sec_chorus1', name: 'Chorus 1', startBar: 7, lengthBars: 4, color: '#10B981', chordHint: 'Fmaj7 - G - Em7 - Am' },
  { id: 'sec_bridge', name: 'Bridge', startBar: 11, lengthBars: 2, color: '#F59E0B', chordHint: 'Dm9 - G13' },
  { id: 'sec_outro', name: 'Outro', startBar: 13, lengthBars: 4, color: '#38BDF8', chordHint: 'Am9' },
];

const DEFAULT_LYRICS: LyricCueBlock[] = [
  { id: 'lyr_1', startBar: 3, lengthBars: 2, text: 'I see the midnight skyline glowing...' },
  { id: 'lyr_2', startBar: 5, lengthBars: 2, text: 'Every rhythm locks right on the beat...' },
  { id: 'lyr_3', startBar: 7, lengthBars: 2, text: 'Turn the faders up inside the studio...' },
];

function formatSmpte(sec: number): string {
  const totalFrames = Math.max(0, Math.floor(sec * 30));
  const frames = totalFrames % 30;
  const totalSecs = Math.floor(sec);
  const s = totalSecs % 60;
  const m = Math.floor(totalSecs / 60) % 60;
  const h = Math.floor(totalSecs / 3600);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
}

export function StudioTimelineDaw({
  projectArtist = 'Studio Producer',
  projectTitle = 'Midnight Studio Session',
  bpm,
  timeSignature,
  tracks,
  masterChain,
  midiNotes,
  selectedInstrument,
  kitPreset,
  pattern,
  padAssignments,
  padSampleBuffers,
  discoverCustomSamples,
  canUndo,
  canRedo,
  showBottomRack,
  onChangeLyrics,
  onChangeMasterChain,
  onChangeBpm,
  onChangeTimeSignature,
  onChangeTracks,
  onChangeMidiNotes,
  onSelectInstrument,
  onSelectKitPreset,
  onChangePattern,
  onAssignSampleToPad,
  onRemovePadAssignment,
  onUndo,
  onRedo,
  onAddTrack,
  onDropFilesToTrack,
  onBounceAudioToTrack,
  onStatusMessage,
  onErrorMessage,
  padAdsrs,
  padGroups,
  onOpenAdsrModal,
}: StudioTimelineDawProps) {
  const [selectedTrackId, setSelectedTrackId] = useState<string>(() => tracks[0]?.id || '');
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [clipboardClip, setClipboardClip] = useState<TimelineClip | null>(null);
  const [expandedAutoTrackId, setExpandedAutoTrackId] = useState<string | null>(null);
  const [renamingTrackId, setRenamingTrackId] = useState<string | null>(null);
  const [renameTrackValue, setRenameTrackValue] = useState('');

  // Cakewalk Next & Sonar Studio Workspace State
  const [activePersona, setActivePersona] = useState<CreatorPersonaId>('mix_engineer');
  const [activeScreenset, setActiveScreenset] = useState<ScreensetId>(1);
  const [toolMode, setToolMode] = useState<DawToolMode>('smart');
  const [showProChannelDock, setShowProChannelDock] = useState(true);
  const [showInspectorDock, setShowInspectorDock] = useState(true);
  const [showTempoLane, setShowTempoLane] = useState(false);
  const [punchEnabled, setPunchEnabled] = useState(false);

  // Cakewalk Next Arranger Sections + Bar-Synced Lyrics Track
  const [sections, setSections] = useState<ArrangerSectionBlock[]>(DEFAULT_SECTIONS);
  const [lyricCues, setLyricCues] = useState<LyricCueBlock[]>(DEFAULT_LYRICS);
  const [editingLyricId, setEditingLyricId] = useState<string | null>(null);

  // Transport, Loop & Snap state
  const [isPlayingTimeline, setIsPlayingTimeline] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);
  const [zoomPxPerSec, setZoomPxPerSec] = useState(64);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [snapGridDivision, setSnapGridDivision] = useState<'beat' | 'half_beat' | 'bar'>('beat');
  const [loopEnabled, setLoopEnabled] = useState(true);
  const [loopStartBar, setLoopStartBar] = useState(1);
  const [loopEndBar, setLoopEndBar] = useState(5);
  const [metronomeOn, setMetronomeOn] = useState(false);

  // Quick Microphone Recorder directly on DAW track
  const [isQuickRecording, setIsQuickRecording] = useState(false);
  const quickRecorderRef = useRef<MediaRecorder | null>(null);
  const quickChunksRef = useRef<Blob[]>([]);

  // Resizable bottom dock height & tabs
  const [bottomDockTab, setBottomDockTab] = useState<
    'console' | 'beats' | 'piano' | 'fx' | 'toolkit'
  >('beats');
  const [bottomDockHeight, setBottomDockHeight] = useState(340);

  // Beat Pads & Sequencer local controls
  const [kitRegionFilter, setKitRegionFilter] = useState<'all' | GenreRegionGroup>('all');
  const [mapperRegionFilter, setMapperRegionFilter] = useState<'all' | DiscoverCatalogRegion>('all');
  const [mapperSearchQuery, setMapperSearchQuery] = useState('');
  const [padBankFilter, setPadBankFilter] = useState<'all' | 'core' | 'kenya' | 'global'>('all');
  const [auditioningCatalog, setAuditioningCatalog] = useState(false);
  const [isPlayingSeq, setIsPlayingSeq] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [activePad, setActivePad] = useState<DrumPadId | null>(null);
  const [swingPct, setSwingPct] = useState(6);
  const [masterVol, setMasterVol] = useState(0.85);
  const [mapperPadId, setMapperPadId] = useState<DrumPadId>('pluck');
  const [mapperSampleKey, setMapperSampleKey] = useState<string>(DISCOVER_CATALOG_TRACKS[0].id);
  const [mapperSliceSec, setMapperSliceSec] = useState<number>(0);
  const [assigningPad, setAssigningPad] = useState(false);
  const [bouncingBeat, setBouncingBeat] = useState(false);
  const [isMidiRecording, setIsMidiRecording] = useState(false);
  const currentStepRef = useRef(0);
  const isMidiRecordingRef = useRef(false);
  isMidiRecordingRef.current = isMidiRecording;

  // Refs for playback engine
  const activePlaybackCleanupRef = useRef<(() => void) | null>(null);
  const playbackTimerRef = useRef<number | null>(null);
  const seqTimerRef = useRef<number | null>(null);
  const dragStateRef = useRef<{
    type: 'move' | 'resize';
    clipId: string;
    trackId: string;
    originClientX: number;
    initialStartSec: number;
    initialDurationSec: number;
    maxDurationSec: number;
  } | null>(null);

  const selectedTrack = tracks.find((t) => t.id === selectedTrackId) || tracks[0] || null;
  const visibleTracks = useMemo(
    () => tracks.filter((t) => !t.hiddenInTimeline),
    [tracks]
  );
  const activeKit = getGenreKit(kitPreset);
  const filteredKits =
    kitRegionFilter === 'all'
      ? GENRE_KITS
      : GENRE_KITS.filter((k) => k.regionGroup === kitRegionFilter);
  const filteredCatalogInstrumentals = useMemo(() => {
    const q = mapperSearchQuery.trim().toLowerCase();
    return DISCOVER_CATALOG_TRACKS.filter((t) => {
      if (mapperRegionFilter !== 'all' && t.region !== mapperRegionFilter) return false;
      if (q) {
        const hay = `${t.title} ${t.genre} ${t.regionLabel} ${t.artist} ${t.bpm}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [mapperRegionFilter, mapperSearchQuery]);

  const visibleDrumPads =
    padBankFilter === 'all'
      ? DRUM_PADS
      : DRUM_PADS.filter((p) => (p.originGroup || p.group) === padBankFilter);

  const assignmentByPad = useMemo(
    () => new Map<string, PadSampleAssignment>(padAssignments.map((a) => [a.padId, a])),
    [padAssignments]
  );

  // Ensure valid selectedTrackId whenever tracks change
  useEffect(() => {
    if (!tracks.some((t) => t.id === selectedTrackId) && tracks.length > 0) {
      setSelectedTrackId(tracks[0].id);
    }
  }, [tracks, selectedTrackId]);

  const beatsPerBar = timeSignature === '3/4' ? 3 : timeSignature === '6/8' ? 6 : 4;
  const beatDurSec = (60 / Math.max(40, bpm)) * (timeSignature === '6/8' ? 0.5 : 1);
  const barDurSec = beatsPerBar * beatDurSec;

  // Dual Bar:Beat:Tick readout (Cakewalk Next / Sonar)
  const currentBarNum = Math.floor(playheadSec / Math.max(0.1, barDurSec)) + 1;
  const secInBar = playheadSec % Math.max(0.1, barDurSec);
  const currentBeatNum = Math.floor(secInBar / Math.max(0.05, beatDurSec)) + 1;
  const currentTickNum = Math.floor(
    ((secInBar % Math.max(0.05, beatDurSec)) / Math.max(0.05, beatDurSec)) * 960
  );

  const snapTimeSec = (rawSec: number): number => {
    const clamped = Math.max(0, rawSec);
    if (!snapEnabled) return Number(clamped.toFixed(3));
    const stepSec =
      snapGridDivision === 'bar'
        ? barDurSec
        : snapGridDivision === 'half_beat'
        ? beatDurSec * 0.5
        : beatDurSec;
    return Number((Math.round(clamped / stepSec) * stepSec).toFixed(3));
  };

  const timelineTotalSec = useMemo(() => {
    let maxEnd = Math.max(24, barDurSec * 16);
    tracks.forEach((tr) => {
      tr.clips.forEach((c) => {
        maxEnd = Math.max(maxEnd, c.startSec + c.durationSec + 4);
      });
    });
    return Math.ceil(maxEnd);
  }, [tracks, barDurSec]);

  const timelineWidthPx = Math.max(760, timelineTotalSec * zoomPxPerSec);

  const loopStartSec = Math.max(0, (loopStartBar - 1) * barDurSec);
  const loopEndSec = Math.max(loopStartSec + barDurSec, (loopEndBar - 1) * barDurSec);

  // Track Updater helper
  const updateTrackById = (
    trackId: string,
    updater: (t: StudioTrack) => StudioTrack,
    recordHistory = false
  ) => {
    onChangeTracks(
      tracks.map((t) => (t.id === trackId ? updater(t) : t)),
      recordHistory
    );
  };

  // Persona Mode Switcher
  const handleSelectPersona = (persona: CreatorPersonaId) => {
    setActivePersona(persona);
    if (persona === 'songwriter') {
      setShowProChannelDock(true);
      setShowInspectorDock(true);
      setBottomDockTab('toolkit');
      onStatusMessage('Songwriter Workspace: Arranger Sections, Lyrics Lane & Vocal Take Comping ready.');
    } else if (persona === 'beat_maker') {
      setShowProChannelDock(false);
      setShowInspectorDock(true);
      setBottomDockTab('beats');
      onStatusMessage('Beat Maker Workspace: 32 Studio Pads, Grid-Synced Sequencer & 808 Punch ready.');
    } else if (persona === 'composer') {
      setShowProChannelDock(true);
      setShowInspectorDock(true);
      setShowTempoLane(true);
      setBottomDockTab('piano');
      onStatusMessage('Composer Workspace: Tempo Track, Polyphonic Piano Roll & Scale Arpeggiator ready.');
    } else if (persona === 'podcaster') {
      setShowProChannelDock(true);
      setShowInspectorDock(true);
      setBottomDockTab('toolkit');
      onStatusMessage('Podcaster Workspace: Broadcast Voice Strip, Episode Chapters & -16 LUFS Export ready.');
    } else if (persona === 'mix_engineer') {
      setShowProChannelDock(true);
      setShowInspectorDock(true);
      setBottomDockTab('console');
      onStatusMessage('Mix Engineer Workspace: ProChannel Analog Strip, Console Mixer & Bus Routing active.');
    } else if (persona === 'sound_designer') {
      setShowProChannelDock(true);
      setShowInspectorDock(true);
      setBottomDockTab('fx');
      onStatusMessage('Sound Designer Workspace: ADSR Shaper, Grit Saturation & Region FX ready.');
    }
  };

  // Sonar Screensets 1-5 Instant Layout Presets
  const handleSelectScreenset = (id: ScreensetId) => {
    setActiveScreenset(id);
    if (id === 1) {
      setShowProChannelDock(true);
      setShowInspectorDock(true);
      setBottomDockTab('beats');
    } else if (id === 2) {
      setShowProChannelDock(true);
      setShowInspectorDock(true);
      setBottomDockTab('console');
    } else if (id === 3) {
      setShowProChannelDock(false);
      setShowInspectorDock(false);
      setBottomDockTab('beats');
    } else if (id === 4) {
      setShowProChannelDock(true);
      setShowInspectorDock(true);
      setBottomDockTab('toolkit');
    } else if (id === 5) {
      setShowProChannelDock(true);
      setShowInspectorDock(true);
      setBottomDockTab('fx');
    }
  };

  // Stop playback helper
  const stopTimelinePlayback = () => {
    if (playbackTimerRef.current) {
      window.clearInterval(playbackTimerRef.current);
      playbackTimerRef.current = null;
    }
    if (activePlaybackCleanupRef.current) {
      activePlaybackCleanupRef.current();
      activePlaybackCleanupRef.current = null;
    }
    setIsPlayingTimeline(false);
    clearMasterPlaybackMetadata('DAW Timeline');
  };

  useEffect(() => {
    return () => {
      stopTimelinePlayback();
      if (seqTimerRef.current) window.clearTimeout(seqTimerRef.current);
    };
  }, []);

  // Schedule & play full multitrack audio starting from fromSec (including ProChannel DSP + Clip Fades/Gain)
  const startTimelinePlaybackFrom = async (fromSec: number) => {
    stopTimelinePlayback();
    const ctx = getAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    await ensureStudioGateWorkletLoaded(ctx);

    const anySolo = tracks.some((t) => t.solo);
    const activeTracks = tracks.filter((t) => !t.muted && (!anySolo || t.solo));

    const masterBus = ctx.createGain();
    masterBus.gain.value = 1;
    const teardownMaster = applyMasterChainToGraph(
      ctx,
      masterBus,
      getStudioMasterNode(ctx),
      masterChain
    );

    const sources: AudioBufferSourceNode[] = [];
    const chains: Array<{ disconnect: () => void }> = [];
    const startAudioTime = ctx.currentTime + 0.05;

    activeTracks.forEach((track) => {
      const trackGain = ctx.createGain();
      trackGain.gain.setValueAtTime(Math.max(0, Math.min(1.5, track.volumeGain)), startAudioTime);

      if (track.automation.length > 0) {
        const sorted = [...track.automation].sort((a, b) => a.timeSec - b.timeSec);
        let initVal = track.volumeGain;
        for (let i = 0; i < sorted.length; i++) {
          if (sorted[i].timeSec <= fromSec) {
            initVal = sorted[i].value * 1.5;
          }
        }
        trackGain.gain.setValueAtTime(Math.max(0, Math.min(1.5, initVal)), startAudioTime);
        sorted.forEach((pt) => {
          if (pt.timeSec > fromSec) {
            trackGain.gain.linearRampToValueAtTime(
              Math.max(0, Math.min(1.5, pt.value * 1.5)),
              startAudioTime + (pt.timeSec - fromSec)
            );
          }
        });
      }

      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, track.pan));

      const fx = buildProEffectChain(ctx, track.effects, track.proChannel);
      trackGain.connect(panner);
      panner.connect(fx.input);
      fx.output.connect(masterBus);
      chains.push(fx);

      track.clips.forEach((clip) => {
        const clipEnd = clip.startSec + clip.durationSec;
        if (clipEnd <= fromSec) return;

        const src = ctx.createBufferSource();
        src.buffer = clip.buffer;
        const clipGainNode = ctx.createGain();
        const baseGain = clip.gainDb ? Math.pow(10, clip.gainDb / 20) : 1;

        src.connect(clipGainNode).connect(trackGain);

        if (clip.startSec >= fromSec) {
          const delaySec = clip.startSec - fromSec;
          const offset = Math.max(0, Math.min(clip.buffer.duration - 0.05, clip.offsetInSourceSec));
          const dur = Math.max(0.05, Math.min(clip.durationSec, clip.buffer.duration - offset));
          const playAt = startAudioTime + delaySec;
          const fadeIn = Math.min(dur * 0.45, Math.max(0, clip.fadeInSec || 0));
          const fadeOut = Math.min(dur * 0.45, Math.max(0, clip.fadeOutSec || 0));

          if (fadeIn > 0.01) {
            clipGainNode.gain.setValueAtTime(0.001, playAt);
            clipGainNode.gain.linearRampToValueAtTime(baseGain, playAt + fadeIn);
          } else {
            clipGainNode.gain.setValueAtTime(baseGain, playAt);
          }
          if (fadeOut > 0.01) {
            clipGainNode.gain.setValueAtTime(baseGain, Math.max(playAt, playAt + dur - fadeOut));
            clipGainNode.gain.linearRampToValueAtTime(0.001, playAt + dur);
          }
          src.start(playAt, offset, dur);
        } else {
          const elapsedIntoClip = fromSec - clip.startSec;
          const offset = Math.max(
            0,
            Math.min(clip.buffer.duration - 0.05, clip.offsetInSourceSec + elapsedIntoClip)
          );
          const remainingDur = Math.max(0.05, clipEnd - fromSec);
          clipGainNode.gain.setValueAtTime(baseGain, startAudioTime);
          src.start(startAudioTime, offset, remainingDur);
        }
        sources.push(src);
      });
    });

    const endBound = loopEnabled ? loopEndSec : timelineTotalSec;
    if (metronomeOn) {
      let clickIndex = Math.ceil(fromSec / beatDurSec);
      let clickTimeSec = clickIndex * beatDurSec;
      while (clickTimeSec < Math.min(endBound, fromSec + 32)) {
        const isDownbeat = clickIndex % beatsPerBar === 0;
        triggerMetronomeClick(
          ctx,
          getStudioMasterNode(ctx),
          startAudioTime + (clickTimeSec - fromSec),
          isDownbeat,
          0.45
        );
        clickIndex += 1;
        clickTimeSec = clickIndex * beatDurSec;
      }
    }

    activePlaybackCleanupRef.current = () => {
      sources.forEach((s) => {
        try {
          s.stop();
          s.disconnect();
        } catch {
          // ignore
        }
      });
      chains.forEach((c) => c.disconnect());
      teardownMaster();
      try {
        masterBus.disconnect();
      } catch {
        // ignore
      }
    };

    const resolvePlayingTitleAt = (sec: number): string => {
      for (const tr of activeTracks) {
        const hit = tr.clips.find(
          (cl) => sec >= cl.startSec && sec <= cl.startSec + cl.durationSec
        );
        if (hit) return `${projectTitle} · ${hit.name}`;
      }
      return projectTitle;
    };

    let lastPublishedTitle = resolvePlayingTitleAt(fromSec);
    setMasterPlaybackMetadata({
      artist: projectArtist,
      title: lastPublishedTitle,
      source: 'DAW Timeline',
      isPlaying: true,
    });

    setIsPlayingTimeline(true);
    const wallStartMs = performance.now();

    playbackTimerRef.current = window.setInterval(() => {
      const elapsedSec = (performance.now() - wallStartMs) / 1000;
      const nextPos = fromSec + elapsedSec;
      if (loopEnabled && nextPos >= loopEndSec) {
        setPlayheadSec(loopStartSec);
        startTimelinePlaybackFrom(loopStartSec);
      } else if (nextPos >= timelineTotalSec) {
        setPlayheadSec(0);
        stopTimelinePlayback();
      } else {
        setPlayheadSec(nextPos);
        const nextTitle = resolvePlayingTitleAt(nextPos);
        if (nextTitle !== lastPublishedTitle) {
          lastPublishedTitle = nextTitle;
          setMasterPlaybackMetadata({
            artist: projectArtist,
            title: nextTitle,
            source: 'DAW Timeline',
            isPlaying: true,
          });
        }
      }
    }, 35);
  };

  const handleTogglePlayTimeline = () => {
    if (isPlayingTimeline) {
      stopTimelinePlayback();
    } else {
      startTimelinePlaybackFrom(playheadSec);
    }
  };

  const handleStopTimeline = () => {
    stopTimelinePlayback();
    setPlayheadSec(loopEnabled ? loopStartSec : 0);
  };

  // Dragging clips to move or resize
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag) return;
      const deltaSec = (e.clientX - drag.originClientX) / zoomPxPerSec;

      onChangeTracks(
        tracks.map((tr) => {
          if (tr.id !== drag.trackId) return tr;
          return {
            ...tr,
            clips: tr.clips.map((cl) => {
              if (cl.id !== drag.clipId) return cl;
              if (drag.type === 'move') {
                return {
                  ...cl,
                  startSec: snapTimeSec(drag.initialStartSec + deltaSec),
                };
              } else {
                const rawDur = drag.initialDurationSec + deltaSec;
                const clampedDur = Math.max(0.25, Math.min(drag.maxDurationSec, rawDur));
                return {
                  ...cl,
                  durationSec: snapEnabled
                    ? Math.max(0.25, snapTimeSec(clampedDur))
                    : Number(clampedDur.toFixed(2)),
                };
              }
            }),
          };
        }),
        false
      );
    };

    const onPointerUp = () => {
      if (dragStateRef.current) {
        dragStateRef.current = null;
        onChangeTracks(tracks, true);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [tracks, zoomPxPerSec, snapEnabled, snapGridDivision, bpm, timeSignature]);

  // Step Sequencer Playback Loop (inside bottom DAW dock)
  useEffect(() => {
    if (!isPlayingSeq) {
      if (seqTimerRef.current) window.clearTimeout(seqTimerRef.current);
      return;
    }

    let step = currentStep;
    const tick = () => {
      currentStepRef.current = step;
      const ctx = getAudioContext();
      const activePads = new Set<DrumPadId>([
        ...activeKit.sequencerLanes,
        ...(Object.keys(pattern) as DrumPadId[]),
        ...padAssignments.map((a) => a.padId as DrumPadId),
      ]);
      activePads.forEach((padId) => {
        if (pattern[padId]?.[step]) {
          const customBuf = padSampleBuffers[padId];
          const masterOut = getStudioMasterNode(ctx);
          if (customBuf) {
            triggerBufferPad(
              ctx,
              masterOut,
              customBuf,
              ctx.currentTime,
              masterVol,
              1.8,
              padAdsrs?.[padId]
            );
          } else {
            triggerSynthPad(ctx, masterOut, padId, ctx.currentTime, masterVol, kitPreset);
          }
        }
      });
      setCurrentStep(step);
      const baseStepMs = (60 / bpm / 4) * 1000;
      const swingOffset =
        step % 2 === 1 ? (baseStepMs * swingPct) / 100 : -(baseStepMs * swingPct) / 100;
      step = (step + 1) % 32;
      seqTimerRef.current = window.setTimeout(tick, Math.max(40, baseStepMs + swingOffset));
    };

    setMasterPlaybackMetadata({
      artist: projectArtist,
      title: `${projectTitle} (Beat Sequencer)`,
      source: 'Step Sequencer',
      isPlaying: true,
    });
    tick();
    return () => {
      if (seqTimerRef.current) window.clearTimeout(seqTimerRef.current);
      clearMasterPlaybackMetadata('Step Sequencer');
    };
  }, [
    isPlayingSeq,
    bpm,
    pattern,
    swingPct,
    masterVol,
    padSampleBuffers,
    padAssignments,
    kitPreset,
    projectArtist,
    projectTitle,
  ]);

  // Clip Editing Actions
  const findSelectedClip = (): { track: StudioTrack; clip: TimelineClip } | null => {
    if (!selectedClipId) return null;
    for (const tr of tracks) {
      const found = tr.clips.find((c) => c.id === selectedClipId);
      if (found) return { track: tr, clip: found };
    }
    return null;
  };

  const selectedClipPair = findSelectedClip();

  const splitSpecificClipAtSec = (
    track: StudioTrack,
    clip: TimelineClip,
    splitAtSec: number
  ) => {
    if (
      splitAtSec <= clip.startSec + 0.08 ||
      splitAtSec >= clip.startSec + clip.durationSec - 0.08
    ) {
      onErrorMessage('Position the cursor inside the clip before splitting.');
      return;
    }
    const leftDur = Number((splitAtSec - clip.startSec).toFixed(3));
    const rightDur = Number((clip.durationSec - leftDur).toFixed(3));
    const leftClip: TimelineClip = {
      ...clip,
      id: `clip_${Date.now()}_L`,
      durationSec: leftDur,
    };
    const rightClip: TimelineClip = {
      ...clip,
      id: `clip_${Date.now()}_R`,
      name: `${clip.name} (Split)`,
      startSec: splitAtSec,
      offsetInSourceSec: clip.offsetInSourceSec + leftDur,
      durationSec: rightDur,
    };
    onChangeTracks(
      tracks.map((tr) =>
        tr.id !== track.id
          ? tr
          : { ...tr, clips: [...tr.clips.filter((c) => c.id !== clip.id), leftClip, rightClip] }
      ),
      true
    );
    setSelectedClipId(rightClip.id);
    onStatusMessage(`Split "${clip.name}" cleanly at ${splitAtSec.toFixed(2)}s.`);
  };

  const handleSplitClipAtPlayhead = () => {
    if (!selectedClipPair) return;
    splitSpecificClipAtSec(selectedClipPair.track, selectedClipPair.clip, playheadSec);
  };

  const handleCopySelectedClip = () => {
    if (!selectedClipPair) return;
    setClipboardClip({ ...selectedClipPair.clip });
    onStatusMessage(`Copied "${selectedClipPair.clip.name}" to DAW clipboard.`);
  };

  const handleCutSelectedClip = () => {
    if (!selectedClipPair) return;
    const { track, clip } = selectedClipPair;
    setClipboardClip({ ...clip });
    onChangeTracks(
      tracks.map((tr) =>
        tr.id !== track.id ? tr : { ...tr, clips: tr.clips.filter((c) => c.id !== clip.id) }
      ),
      true
    );
    setSelectedClipId(null);
    onStatusMessage(`Cut "${clip.name}" to DAW clipboard.`);
  };

  const handlePasteClipAtPlayhead = () => {
    if (!clipboardClip || !selectedTrack) return;
    const pasted: TimelineClip = {
      ...clipboardClip,
      id: `clip_${Date.now()}_paste`,
      trackId: selectedTrack.id,
      startSec: snapTimeSec(playheadSec),
    };
    onChangeTracks(
      tracks.map((tr) =>
        tr.id !== selectedTrack.id ? tr : { ...tr, clips: [...tr.clips, pasted] }
      ),
      true
    );
    setSelectedClipId(pasted.id);
    onStatusMessage(
      `Pasted "${pasted.name}" onto "${selectedTrack.name}" at ${pasted.startSec.toFixed(2)}s.`
    );
  };

  const handleDuplicateSelectedClip = () => {
    if (!selectedClipPair) return;
    const { track, clip } = selectedClipPair;
    const dup: TimelineClip = {
      ...clip,
      id: `clip_${Date.now()}_dup`,
      startSec: snapTimeSec(clip.startSec + clip.durationSec),
    };
    onChangeTracks(
      tracks.map((tr) =>
        tr.id !== track.id ? tr : { ...tr, clips: [...tr.clips, dup] }
      ),
      true
    );
    setSelectedClipId(dup.id);
  };

  const handleDeleteSelectedClip = () => {
    if (!selectedClipPair) return;
    const { track, clip } = selectedClipPair;
    onChangeTracks(
      tracks.map((tr) =>
        tr.id !== track.id ? tr : { ...tr, clips: tr.clips.filter((c) => c.id !== clip.id) }
      ),
      true
    );
    setSelectedClipId(null);
  };

  // Multi-Take Comping Helpers (Cakewalk Next Track 8 Takes Lane)
  const handleRecordIntoTrackOrTake = async (targetTrack?: StudioTrack) => {
    if (isQuickRecording) {
      quickRecorderRef.current?.stop();
      setIsQuickRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      quickChunksRef.current = [];
      const recordStartPlayhead = playheadSec;
      const recTrack = targetTrack || tracks.find((t) => t.armed) || selectedTrack;
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) quickChunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(quickChunksRef.current, { type: 'audio/webm' });
        const ab = await blob.arrayBuffer();
        const ctx = getAudioContext();
        const decoded = await ctx.decodeAudioData(ab);

        if (recTrack) {
          const takeIndex = (recTrack.takeLanes?.length || 0) + 1;
          const newTake: TakeLaneClip = {
            id: `take_${Date.now()}`,
            label: `Take ${takeIndex} (${decoded.duration.toFixed(1)}s)`,
            buffer: decoded,
            durationSec: decoded.duration,
            active: true,
            color: recTrack.color,
          };
          const newClip: TimelineClip = {
            id: `clip_${Date.now()}`,
            trackId: recTrack.id,
            name: `Mic Take ${takeIndex}`,
            startSec: snapTimeSec(recordStartPlayhead),
            offsetInSourceSec: 0,
            durationSec: decoded.duration,
            sourceDurationSec: decoded.duration,
            buffer: decoded,
            color: recTrack.color,
            licenseType: 'user_recording',
            licenseNote: 'Original user recording in SoundDeck Studio.',
          };
          updateTrackById(
            recTrack.id,
            (t) => ({
              ...t,
              takesExpanded: true,
              takeLanes: [
                ...(t.takeLanes || []).map((tk) => ({ ...tk, active: false })),
                newTake,
              ],
              clips: [...t.clips, newClip],
            }),
            true
          );
          onStatusMessage(`Recorded Take ${takeIndex} onto "${recTrack.name}".`);
        } else {
          onBounceAudioToTrack(
            'vocal',
            decoded,
            `Mic Take @ ${recordStartPlayhead.toFixed(1)}s`,
            'user_recording'
          );
        }
      };
      quickRecorderRef.current = rec;
      rec.start();
      setIsQuickRecording(true);
    } catch {
      onErrorMessage('Microphone access is needed for live DAW track recording.');
    }
  };

  const handleCaptureClipToTakeLane = (track: StudioTrack) => {
    if (track.clips.length === 0) {
      onStatusMessage(`Record or drop a clip onto "${track.name}" to comp multiple takes.`);
      return;
    }
    const baseClip = track.clips[0];
    const nextIdx = (track.takeLanes?.length || 0) + 1;
    const take: TakeLaneClip = {
      id: `take_${Date.now()}`,
      label: `Take ${nextIdx} · ${baseClip.name}`,
      buffer: baseClip.buffer,
      durationSec: baseClip.durationSec,
      active: nextIdx === 1,
      color: track.color,
    };
    updateTrackById(
      track.id,
      (t) => ({
        ...t,
        takesExpanded: true,
        takeLanes: [...(t.takeLanes || []), take],
      }),
      true
    );
    onStatusMessage(`Added Take ${nextIdx} to "${track.name}" comping lanes.`);
  };

  const handlePromoteTakeToMain = (track: StudioTrack, take: TakeLaneClip) => {
    const startSec = track.clips[0]?.startSec ?? 0;
    const promotedClip: TimelineClip = {
      id: `clip_${Date.now()}_comp`,
      trackId: track.id,
      name: take.label,
      startSec,
      offsetInSourceSec: 0,
      durationSec: take.durationSec,
      sourceDurationSec: take.buffer.duration,
      buffer: take.buffer,
      color: track.color,
      licenseType: 'user_recording',
      licenseNote: 'Comp-promoted vocal/instrument take.',
    };
    updateTrackById(
      track.id,
      (t) => ({
        ...t,
        takeLanes: (t.takeLanes || []).map((tk) => ({ ...tk, active: tk.id === take.id })),
        clips: [promotedClip, ...t.clips.slice(1)],
      }),
      true
    );
    onStatusMessage(`Promoted "${take.label}" as the active comp on "${track.name}".`);
  };

  const handleAuditionTake = (take: TakeLaneClip) => {
    const ctx = getAudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    triggerBufferPad(ctx, getStudioMasterNode(ctx), take.buffer, ctx.currentTime, 0.9, Math.min(4, take.durationSec));
    onStatusMessage(`Auditioning "${take.label}"...`);
  };

  // Beat Pads Actions
  const handleTriggerPad = (padId: DrumPadId) => {
    const ctx = getAudioContext();
    const customBuf = padSampleBuffers[padId];
    const masterOut = getStudioMasterNode(ctx);
    const assigned = padAssignments.find((a) => a.padId === padId);
    if (customBuf) {
      triggerBufferPad(ctx, masterOut, customBuf, ctx.currentTime, masterVol, 2.2, padAdsrs?.[padId]);
    } else {
      triggerSynthPad(ctx, masterOut, padId, ctx.currentTime, masterVol, kitPreset);
    }
    setMasterPlaybackMetadata({
      artist: projectArtist,
      title: assigned ? assigned.sampleName : `${padId.toUpperCase()} Drum Pad`,
      source: 'Drum Pad',
      isPlaying: true,
    });
    window.setTimeout(() => {
      clearMasterPlaybackMetadata('Drum Pad');
    }, 900);
    setActivePad(padId);
    setTimeout(() => setActivePad((p) => (p === padId ? null : p)), 130);

    if (isMidiRecordingRef.current) {
      const stepToRecord = currentStepRef.current;
      const laneKey = padId;
      const currentLaneSteps = pattern[laneKey] ? [...pattern[laneKey]] : Array(32).fill(false);
      currentLaneSteps[stepToRecord] = true;
      onChangePattern({ ...pattern, [laneKey]: currentLaneSteps });
    }
  };

  const handleAuditionCatalogInstrumental = async () => {
    setAuditioningCatalog(true);
    try {
      const ctx = getAudioContext();
      const masterOut = getStudioMasterNode(ctx);
      const customSample = discoverCustomSamples.find((s) => s.id === mapperSampleKey);
      const catalogTrack = DISCOVER_CATALOG_TRACKS.find((t) => t.id === mapperSampleKey);
      if (customSample) {
        triggerBufferPad(ctx, masterOut, customSample.buffer, ctx.currentTime, masterVol, 3.0);
        setMasterPlaybackMetadata({
          artist: projectArtist,
          title: customSample.title,
          source: 'Sample Audition',
          isPlaying: true,
        });
        window.setTimeout(() => clearMasterPlaybackMetadata('Sample Audition'), 3000);
        onStatusMessage(`Auditioning uploaded sample "${customSample.title}".`);
      } else if (catalogTrack) {
        const previewBuf = await renderDiscoverSampleSlice(
          catalogTrack.grooveStyle,
          catalogTrack.bpm,
          mapperSliceSec,
          2.6
        );
        triggerBufferPad(ctx, masterOut, previewBuf, ctx.currentTime, masterVol, 2.6);
        setMasterPlaybackMetadata({
          artist: catalogTrack.artist || projectArtist,
          title: catalogTrack.title,
          source: 'Sample Audition',
          isPlaying: true,
        });
        window.setTimeout(() => clearMasterPlaybackMetadata('Sample Audition'), 2600);
        onStatusMessage(
          `Auditioning "${catalogTrack.title}" (${catalogTrack.regionLabel} · ${catalogTrack.bpm} BPM · ${catalogTrack.musicalKey}).`
        );
      }
    } catch {
      onErrorMessage('Unable to preview selected instrumental.');
    } finally {
      setAuditioningCatalog(false);
    }
  };

  const handleAssignDiscoverSampleHere = async () => {
    setAssigningPad(true);
    try {
      const customSample = discoverCustomSamples.find((s) => s.id === mapperSampleKey);
      const catalogTrack = DISCOVER_CATALOG_TRACKS.find((t) => t.id === mapperSampleKey);
      if (!customSample && !catalogTrack) return;

      const { savedToCloud } = await onAssignSampleToPad({
        padId: mapperPadId,
        sampleName: customSample ? customSample.title : catalogTrack!.title,
        sourceType: customSample ? 'custom_audio' : 'catalog',
        sourceTrackId: customSample ? customSample.id : catalogTrack!.id,
        grooveStyle: catalogTrack ? catalogTrack.grooveStyle : 'afro',
        bpm: catalogTrack ? catalogTrack.bpm : bpm,
        sliceStartSec: mapperSliceSec,
        sliceDurationSec: 1.5,
        rawBuffer: customSample?.buffer,
      });
      onStatusMessage(
        savedToCloud
          ? `Assigned "${customSample ? customSample.title : catalogTrack!.title}" to pad and saved to Firestore.`
          : `Assigned sample to pad for this session.`
      );
    } catch (err) {
      onErrorMessage(err instanceof Error ? err.message : 'Unable to assign Discover sample.');
    } finally {
      setAssigningPad(false);
    }
  };

  const handleBounceBeatToTimeline = async () => {
    setBouncingBeat(true);
    try {
      const buf = await renderPatternToBuffer(pattern, bpm, 2, padSampleBuffers, kitPreset);
      onBounceAudioToTrack('drums', buf, `${activeKit.name} Groove (${bpm} BPM)`, 'original_synth');
      onStatusMessage(`Bounced 2-bar "${activeKit.name}" beat loop onto Drums track.`);
    } finally {
      setBouncingBeat(false);
    }
  };

  const startResizeBottomRack = (e: React.PointerEvent) => {
    const startY = e.clientY;
    const startH = bottomDockHeight;
    const onMove = (ev: PointerEvent) => {
      const delta = startY - ev.clientY;
      setBottomDockHeight(Math.max(220, Math.min(580, startH + delta)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleAutomationLaneClick = (track: StudioTrack, e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const relY = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    const timeSec = Number((relX * timelineTotalSec).toFixed(2));
    const value = Number(relY.toFixed(2));
    const nextAuto = [
      ...track.automation.filter((pt) => Math.abs(pt.timeSec - timeSec) > 0.35),
      { timeSec, value },
    ].sort((a, b) => a.timeSec - b.timeSec);
    onChangeTracks(
      tracks.map((t) => (t.id === track.id ? { ...t, automation: nextAuto } : t)),
      true
    );
  };

  const barMarkers = useMemo(() => {
    const bars: number[] = [];
    for (let t = 0, barIdx = 1; t < timelineTotalSec; t += barDurSec, barIdx++) {
      bars.push(barIdx);
    }
    return bars;
  }, [timelineTotalSec, barDurSec]);

  const totalClipsCount = tracks.reduce((sum, t) => sum + t.clips.length, 0);

  return (
    <div className="space-y-3">
      {/* 1. SONAR + CAKEWALK NEXT PRO RIBBON TOOLBAR */}
      <div className="rounded-xl bg-[#0D1017] border border-slate-800/90 p-2.5 space-y-2.5">
        {/* Top Row: Persona Modes, Screensets 1-5, Dock Toggles, Master Meter */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
          {/* Creator Persona Switcher */}
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'songwriter', label: 'Songwriters' },
                { id: 'beat_maker', label: 'Beat Makers' },
                { id: 'composer', label: 'Composers' },
                { id: 'podcaster', label: 'Podcasters' },
                { id: 'mix_engineer', label: 'Mix Engineers' },
                { id: 'sound_designer', label: 'Sound Designers' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectPersona(p.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  activePersona === p.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-[#090B10] text-slate-300 border border-slate-800 hover:bg-[#151923]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Right: Sonar Screensets 1-5 + Dock Toggles */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#090B10] border border-slate-800">
              <span className="px-1.5 text-[10px] font-mono text-slate-500">Screenset</span>
              {([1, 2, 3, 4, 5] as const).map((sid) => (
                <button
                  key={sid}
                  type="button"
                  onClick={() => handleSelectScreenset(sid)}
                  className={`w-6 h-6 rounded text-[11px] font-mono font-bold transition-colors ${
                    activeScreenset === sid
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                  title={`Screenset ${sid}`}
                >
                  {sid}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowProChannelDock((v) => !v)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border flex items-center gap-1 whitespace-nowrap ${
                showProChannelDock
                  ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                  : 'bg-[#090B10] border-slate-800 text-slate-400'
              }`}
              title="Toggle Left Sonar ProChannel Rack"
            >
              <PanelLeft className="w-3.5 h-3.5" />
              <span>ProChannel</span>
            </button>

            <button
              type="button"
              onClick={() => setShowInspectorDock((v) => !v)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border flex items-center gap-1 whitespace-nowrap ${
                showInspectorDock
                  ? 'bg-sky-500/20 border-sky-500/40 text-sky-300'
                  : 'bg-[#090B10] border-slate-800 text-slate-400'
              }`}
              title="Toggle Right Cakewalk Inspector & Track Manager"
            >
              <PanelRight className="w-3.5 h-3.5" />
              <span>Inspector</span>
            </button>
          </div>
        </div>

        {/* Bottom Row: Sonar Tool Strip + Transport + Dual SMPTE / Bars:Beats HUD + Loop + Punch + Undo/Zoom */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Edit Tools Palette (Smart / Select / Move / Split / Draw / Erase) */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#090B10] border border-slate-800">
            {(
              [
                { id: 'smart', label: 'Smart', icon: Sparkles },
                { id: 'select', label: 'Select', icon: MousePointer },
                { id: 'move', label: 'Move', icon: Move },
                { id: 'split', label: 'Split', icon: Scissors },
                { id: 'draw', label: 'Draw', icon: Pencil },
                { id: 'erase', label: 'Erase', icon: Eraser },
              ] as const
            ).map((tool) => {
              const Icon = tool.icon;
              const active = toolMode === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => setToolMode(tool.id)}
                  className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 whitespace-nowrap ${
                    active
                      ? 'bg-amber-500/25 text-amber-300 border border-amber-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title={`${tool.label} Tool`}
                >
                  <Icon className="w-3 h-3" />
                  <span className="hidden sm:inline">{tool.label}</span>
                </button>
              );
            })}
          </div>

          {/* Transport Controls + Dual Now Time HUD */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setPlayheadSec(0);
                if (isPlayingTimeline) void startTimelinePlaybackFrom(0);
              }}
              className="p-2 rounded-lg bg-[#090B10] hover:bg-slate-800 border border-slate-800 text-slate-300"
              title="Rewind to Bar 1"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleTogglePlayTimeline}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap ${
                isPlayingTimeline
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
            >
              <Play className="w-3.5 h-3.5" />
              <span>{isPlayingTimeline ? 'Playing' : 'Play'}</span>
            </button>

            <button
              type="button"
              onClick={handleStopTimeline}
              className="p-2 rounded-lg bg-[#090B10] hover:bg-slate-800 border border-slate-800 text-slate-300"
              title="Stop & Rewind"
            >
              <Square className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => void handleRecordIntoTrackOrTake()}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 border whitespace-nowrap ${
                isQuickRecording
                  ? 'bg-red-600 border-red-400 text-white'
                  : 'bg-[#090B10] hover:bg-slate-800 border-slate-800 text-red-400'
              }`}
              title="Record Microphone into Armed Track / Take Lane"
            >
              <Mic className="w-3.5 h-3.5" />
              <span>{isQuickRecording ? 'Stop Rec' : 'Rec'}</span>
            </button>

            {/* Dual SMPTE & Bars:Beats:Ticks Display (Sonar + Next) */}
            <div className="px-2.5 py-1 rounded-lg bg-[#07090E] border border-slate-800 flex items-center gap-2.5 font-mono tabular-nums">
              <span className="text-xs font-bold text-amber-400">{formatSmpte(playheadSec)}</span>
              <span className="text-slate-700">|</span>
              <span className="text-[11px] text-sky-300">
                {currentBarNum}:{currentBeatNum}:{String(currentTickNum).padStart(3, '0')}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setMetronomeOn((m) => !m)}
              className={`px-2 py-1.5 rounded-lg border text-[11px] font-mono flex items-center gap-1 whitespace-nowrap ${
                metronomeOn
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                  : 'bg-[#090B10] border-slate-800 text-slate-400'
              }`}
              title="Toggle Click Metronome"
            >
              <Clock4 className="w-3.5 h-3.5" />
              <span>Click</span>
            </button>

            <button
              type="button"
              onClick={() => setPunchEnabled((p) => !p)}
              className={`px-2 py-1.5 rounded-lg border text-[11px] font-mono whitespace-nowrap ${
                punchEnabled
                  ? 'bg-red-500/20 border-red-500/40 text-red-300'
                  : 'bg-[#090B10] border-slate-800 text-slate-400'
              }`}
              title="Auto Punch-In / Out within Loop Range"
            >
              Punch
            </button>
          </div>

          {/* Tempo, Time Sig, Snap, Loop & Undo/Zoom */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <label className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[#090B10] border border-slate-800">
              <span className="text-[10px] font-mono text-slate-400">BPM</span>
              <input
                type="number"
                min={40}
                max={240}
                value={bpm}
                onChange={(e) => onChangeBpm(Math.max(40, Math.min(240, Number(e.target.value) || 112)))}
                className="w-11 bg-transparent font-mono text-amber-300 focus:outline-none tabular-nums"
              />
            </label>

            <select
              value={timeSignature}
              onChange={(e) => onChangeTimeSignature(e.target.value as '4/4' | '3/4' | '6/8')}
              aria-label="Time signature"
              className="px-2 py-1 rounded-lg bg-[#090B10] border border-slate-800 font-mono text-slate-200"
            >
              <option value="4/4">4/4</option>
              <option value="3/4">3/4</option>
              <option value="6/8">6/8</option>
            </select>

            <div className="flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#090B10] border border-slate-800">
              <button
                type="button"
                onClick={() => setSnapEnabled((s) => !s)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                  snapEnabled ? 'bg-sky-500/25 text-sky-300' : 'text-slate-500'
                }`}
              >
                Snap
              </button>
              <select
                value={snapGridDivision}
                onChange={(e) => setSnapGridDivision(e.target.value as typeof snapGridDivision)}
                aria-label="Snap grid resolution"
                className="bg-transparent text-[10px] font-mono text-slate-300 focus:outline-none"
              >
                <option value="beat" className="bg-[#0F1219]">1 Beat</option>
                <option value="half_beat" className="bg-[#0F1219]">1/2 Beat</option>
                <option value="bar" className="bg-[#0F1219]">1 Bar</option>
              </select>
            </div>

            <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[#090B10] border border-slate-800">
              <button
                type="button"
                onClick={() => setLoopEnabled((l) => !l)}
                className={`flex items-center gap-1 text-[10px] font-mono ${
                  loopEnabled ? 'text-sky-300' : 'text-slate-500'
                }`}
              >
                <Repeat className="w-3 h-3" />
                <span>Loop</span>
              </button>
              <input
                type="number"
                min={1}
                max={32}
                value={loopStartBar}
                onChange={(e) => setLoopStartBar(Math.max(1, Number(e.target.value) || 1))}
                className="w-8 bg-[#151923] rounded text-center font-mono text-[10px] text-slate-200 tabular-nums"
              />
              <span className="text-slate-500">-</span>
              <input
                type="number"
                min={loopStartBar + 1}
                max={64}
                value={loopEndBar}
                onChange={(e) => setLoopEndBar(Math.max(loopStartBar + 1, Number(e.target.value) || 5))}
                className="w-8 bg-[#151923] rounded text-center font-mono text-[10px] text-slate-200 tabular-nums"
              />
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                title="Undo"
                className="p-1.5 rounded-lg bg-[#090B10] hover:bg-slate-800 border border-slate-800 text-slate-300 disabled:opacity-30"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onRedo}
                disabled={!canRedo}
                title="Redo"
                className="p-1.5 rounded-lg bg-[#090B10] hover:bg-slate-800 border border-slate-800 text-slate-300 disabled:opacity-30"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoomPxPerSec((z) => Math.max(24, z - 12))}
                className="p-1.5 rounded-lg bg-[#090B10] border border-slate-800 text-slate-400 hover:text-slate-200"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoomPxPerSec((z) => Math.min(160, z + 12))}
                className="p-1.5 rounded-lg bg-[#090B10] border border-slate-800 text-slate-400 hover:text-slate-200"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 2. CLIP ACTIONS & TRACK ADD BAR */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#0D1017] border border-slate-800/80 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleSplitClipAtPlayhead}
            disabled={!selectedClipPair}
            className="px-2.5 py-1 rounded bg-[#090B10] hover:bg-slate-800 border border-slate-800 text-slate-200 flex items-center gap-1 disabled:opacity-35"
          >
            <Scissors className="w-3 h-3 text-sky-400" />
            <span>Split</span>
          </button>
          <button
            type="button"
            onClick={handleCutSelectedClip}
            disabled={!selectedClipPair}
            className="px-2.5 py-1 rounded bg-[#090B10] hover:bg-slate-800 border border-slate-800 text-slate-200 disabled:opacity-35"
          >
            Cut
          </button>
          <button
            type="button"
            onClick={handleCopySelectedClip}
            disabled={!selectedClipPair}
            className="px-2.5 py-1 rounded bg-[#090B10] hover:bg-slate-800 border border-slate-800 text-slate-200 flex items-center gap-1 disabled:opacity-35"
          >
            <Copy className="w-3 h-3" />
            <span>Copy</span>
          </button>
          <button
            type="button"
            onClick={handlePasteClipAtPlayhead}
            disabled={!clipboardClip || !selectedTrack}
            className="px-2.5 py-1 rounded bg-[#090B10] hover:bg-slate-800 border border-slate-800 text-slate-200 flex items-center gap-1 disabled:opacity-35"
          >
            <ClipboardPaste className="w-3 h-3 text-purple-400" />
            <span>Paste</span>
          </button>
          <button
            type="button"
            onClick={handleDuplicateSelectedClip}
            disabled={!selectedClipPair}
            className="px-2.5 py-1 rounded bg-[#090B10] hover:bg-slate-800 border border-slate-800 text-slate-200 disabled:opacity-35"
          >
            Duplicate
          </button>
          <button
            type="button"
            onClick={handleDeleteSelectedClip}
            disabled={!selectedClipPair}
            className="px-2 py-1 rounded bg-[#090B10] hover:bg-red-950/60 border border-slate-800 text-slate-400 hover:text-red-300 disabled:opacity-35"
            title="Delete Selected Clip"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <span className="text-[11px] font-mono text-slate-500 ml-2 tabular-nums">
            {totalClipsCount} Clip{totalClipsCount === 1 ? '' : 's'} · {visibleTracks.length}/{tracks.length} Tracks
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowTempoLane((v) => !v)}
            className={`px-2.5 py-1 rounded border text-[11px] font-medium whitespace-nowrap ${
              showTempoLane
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                : 'bg-[#090B10] border-slate-800 text-slate-400'
            }`}
          >
            Tempo Track
          </button>

          {selectedTrack && (
            <label className="cursor-pointer px-2.5 py-1 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-200 font-medium flex items-center gap-1 whitespace-nowrap">
              <Upload className="w-3 h-3" />
              <span>Import Audio</span>
              <input
                type="file"
                accept="audio/*"
                multiple
                onChange={(e) => {
                  if (e.target.files?.length) {
                    onDropFilesToTrack(selectedTrack.id, e.target.files);
                    e.target.value = '';
                  }
                }}
                className="hidden"
              />
            </label>
          )}
          <button
            type="button"
            onClick={() => onAddTrack('audio')}
            className="px-2 py-1 rounded bg-[#151923] hover:bg-slate-800 border border-slate-800 text-slate-200 flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-3 h-3 text-emerald-400" />
            <span>Audio</span>
          </button>
          <button
            type="button"
            onClick={() => onAddTrack('vocal')}
            className="px-2 py-1 rounded bg-[#151923] hover:bg-slate-800 border border-slate-800 text-slate-200 flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-3 h-3 text-pink-400" />
            <span>Vocal</span>
          </button>
          <button
            type="button"
            onClick={() => onAddTrack('instrument')}
            className="px-2 py-1 rounded bg-[#151923] hover:bg-slate-800 border border-slate-800 text-slate-200 flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-3 h-3 text-sky-400" />
            <span>Synth</span>
          </button>
        </div>
      </div>

      {/* 3. THREE-COLUMN CAKEWALK STUDIO CANVAS:
          [Left: Sonar ProChannel] | [Center: Arranger + Lyrics + Multitrack + Takes] | [Right: Next Inspector] */}
      <div className="flex flex-col xl:flex-row gap-3 items-stretch">
        {/* LEFT DOCK: SONAR PROCHANNEL ANALOG STRIP */}
        {showProChannelDock && (
          <SonarProChannelPanel
            track={selectedTrack}
            isPlaying={isPlayingTimeline}
            onUpdateProChannel={(nextPc: ProChannelStripState) => {
              if (!selectedTrack) return;
              updateTrackById(selectedTrack.id, (t) => ({ ...t, proChannel: nextPc }), true);
            }}
            onApplyPresetLabel={(label) =>
              onStatusMessage(`Applied ProChannel preset "${label}" to "${selectedTrack?.name || 'Track'}".`)
            }
          />
        )}

        {/* CENTER TIMELINE ARRANGEMENT */}
        <div className="flex-1 min-w-0 rounded-xl bg-[#0D1017] border border-slate-800/90 overflow-hidden flex flex-col">
          <div className="flex flex-1">
            {/* Fixed Left Track Header Column (Cakewalk Next + Sonar Hybrid) */}
            <div className="w-56 sm:w-64 shrink-0 border-r border-slate-800 bg-[#0B0E14]">
              {/* Ruler Header Spacer */}
              <div className="h-7 px-3 border-b border-slate-800 flex items-center justify-between text-[10px] font-mono text-slate-400">
                <span>Tracks ({visibleTracks.length})</span>
                <span>{timeSignature} · {bpm}</span>
              </div>

              {/* Cakewalk Next Arranger Sections Header Row */}
              <div className="h-8 px-3 border-b border-slate-800/80 flex items-center justify-between text-[11px] bg-[#0E121B]">
                <span className="font-semibold text-slate-300">Sections</span>
                <button
                  type="button"
                  onClick={() => {
                    const lastEnd = sections.reduce(
                      (m, s) => Math.max(m, s.startBar + s.lengthBars),
                      1
                    );
                    setSections((prev) => [
                      ...prev,
                      {
                        id: `sec_${Date.now()}`,
                        name: `Part ${prev.length + 1}`,
                        startBar: lastEnd,
                        lengthBars: 4,
                        color: '#A855F7',
                      },
                    ]);
                  }}
                  className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-100"
                  title="Add Song/Episode Section"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Cakewalk Next Synced Lyrics / Script Header Row */}
              <div className="h-8 px-3 border-b border-slate-800/80 flex items-center justify-between text-[11px] bg-[#0D1119]">
                <span className="font-semibold text-slate-300">
                  {activePersona === 'podcaster' ? 'Show Script' : 'Lyrics'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const nextBar = Math.max(1, currentBarNum);
                    const id = `lyr_${Date.now()}`;
                    setLyricCues((prev) => [
                      ...prev,
                      { id, startBar: nextBar, lengthBars: 2, text: 'New lyric / cue...' },
                    ]);
                    setEditingLyricId(id);
                  }}
                  className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-100"
                  title="Add Lyric / Script Block at Playhead"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Optional Sonar Tempo Track Row */}
              {showTempoLane && (
                <div className="h-8 px-3 border-b border-slate-800/80 flex items-center justify-between text-[11px] bg-[#10141E]">
                  <span className="font-semibold text-amber-300">Tempo Track</span>
                  <span className="font-mono text-[10px] text-slate-400 tabular-nums">{bpm} BPM</span>
                </div>
              )}

              {/* Numbered Track Header Controls */}
              {visibleTracks.map((track, idx) => {
                const isSelected = selectedTrack?.id === track.id;
                const isAutoOpen = expandedAutoTrackId === track.id;
                const takesCount = track.takeLanes?.length || 0;
                return (
                  <div key={track.id}>
                    <div
                      onClick={() => setSelectedTrackId(track.id)}
                      className={`border-b border-slate-800/80 p-2.5 flex flex-col justify-between transition-colors cursor-pointer ${
                        isSelected ? 'bg-[#151A28]' : 'bg-[#0B0E14] hover:bg-[#10141D]'
                      }`}
                      style={{ height: isAutoOpen ? '156px' : '92px' }}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <span
                            className="w-1.5 h-5 rounded-full shrink-0"
                            style={{ backgroundColor: track.color }}
                          />
                          <span className="text-[10px] font-mono text-slate-500 shrink-0 tabular-nums">
                            {idx + 1}.
                          </span>
                          {renamingTrackId === track.id ? (
                            <input
                              type="text"
                              value={renameTrackValue}
                              autoFocus
                              onChange={(e) => setRenameTrackValue(e.target.value)}
                              onBlur={() => {
                                if (renameTrackValue.trim()) {
                                  updateTrackById(
                                    track.id,
                                    (t) => ({ ...t, name: renameTrackValue.trim() }),
                                    true
                                  );
                                }
                                setRenamingTrackId(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                              }}
                              className="w-full px-1.5 py-0.5 rounded bg-[#090B10] border border-sky-500 text-xs text-slate-100"
                            />
                          ) : (
                            <button
                              type="button"
                              onDoubleClick={() => {
                                setRenamingTrackId(track.id);
                                setRenameTrackValue(track.name);
                              }}
                              title="Double-click to rename track"
                              className="text-xs font-semibold text-slate-100 truncate text-left"
                            >
                              {track.name}
                            </button>
                          )}
                        </div>

                        {/* Sonar / Next Strip Switches: M, S, R, Monitor, FX */}
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateTrackById(track.id, (t) => ({ ...t, muted: !t.muted }));
                            }}
                            className={`w-5 h-5 rounded text-[10px] font-mono font-bold ${
                              track.muted
                                ? 'bg-red-500/30 text-red-300 border border-red-500/50'
                                : 'bg-[#151923] text-slate-400 hover:text-slate-200'
                            }`}
                            title="Mute"
                          >
                            M
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateTrackById(track.id, (t) => ({ ...t, solo: !t.solo }));
                            }}
                            className={`w-5 h-5 rounded text-[10px] font-mono font-bold ${
                              track.solo
                                ? 'bg-sky-500 text-slate-950'
                                : 'bg-[#151923] text-slate-400 hover:text-slate-200'
                            }`}
                            title="Solo"
                          >
                            S
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateTrackById(track.id, (t) => ({ ...t, armed: !t.armed }));
                            }}
                            className={`w-5 h-5 rounded text-[10px] font-mono font-bold ${
                              track.armed
                                ? 'bg-red-600 text-white'
                                : 'bg-[#151923] text-slate-400 hover:text-slate-200'
                            }`}
                            title="Record Arm"
                          >
                            R
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateTrackById(track.id, (t) => ({
                                ...t,
                                monitorInput: !t.monitorInput,
                              }));
                            }}
                            className={`w-5 h-5 rounded flex items-center justify-center ${
                              track.monitorInput
                                ? 'bg-sky-500/25 text-sky-300'
                                : 'bg-[#151923] text-slate-400 hover:text-slate-200'
                            }`}
                            title="Input Echo / Monitor"
                          >
                            <Headphones className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      </div>

                      {/* Horizontal Fader + Read/Write + Takes Comping Toggle */}
                      <div className="flex items-center gap-1.5 pt-1">
                        <input
                          type="range"
                          min={0}
                          max={1.4}
                          step={0.02}
                          value={track.volumeGain}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            updateTrackById(track.id, (t) => ({ ...t, volumeGain: val }));
                          }}
                          className="studio-slider flex-1"
                          aria-label={`${track.name} volume`}
                        />
                        <span className="text-[10px] font-mono text-slate-400 w-8 text-right tabular-nums">
                          {Math.round(track.volumeGain * 100)}%
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            updateTrackById(track.id, (t) => ({
                              ...t,
                              takesExpanded: !t.takesExpanded,
                            }));
                          }}
                          className={`px-1.5 py-0.5 rounded text-[9px] font-mono border flex items-center gap-0.5 ${
                            track.takesExpanded || takesCount > 0
                              ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                              : 'bg-[#090B10] border-slate-800 text-slate-400'
                          }`}
                          title="Expand Multi-Take Comping Lanes"
                        >
                          {track.takesExpanded ? (
                            <ChevronDown className="w-2.5 h-2.5" />
                          ) : (
                            <ChevronRight className="w-2.5 h-2.5" />
                          )}
                          <span>Takes{takesCount > 0 ? `(${takesCount})` : ''}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedAutoTrackId((prev) => (prev === track.id ? null : track.id));
                          }}
                          className={`px-1 py-0.5 rounded text-[9px] font-mono border ${
                            isAutoOpen
                              ? 'bg-sky-500/20 border-sky-500/40 text-sky-300'
                              : 'bg-[#090B10] border-slate-800 text-slate-400'
                          }`}
                          title="Volume Automation Envelope"
                        >
                          <Activity className="w-3 h-3 inline" />
                        </button>
                      </div>
                    </div>

                    {/* Cakewalk Next Style Expandable Take Sub-Lanes */}
                    {track.takesExpanded && (
                      <div className="bg-[#090B10] border-b border-slate-800/90">
                        <div className="h-7 px-3 flex items-center justify-between text-[10px] border-b border-slate-800/60 text-slate-400">
                          <span className="font-mono">Takes ({takesCount})</span>
                          <button
                            type="button"
                            onClick={() => handleCaptureClipToTakeLane(track)}
                            className="text-sky-400 hover:text-sky-300 flex items-center gap-0.5 font-semibold"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Snap Take</span>
                          </button>
                        </div>
                        {(track.takeLanes || []).map((tk, tIdx) => (
                          <div
                            key={tk.id}
                            className="h-9 px-3 flex items-center justify-between gap-1 border-b border-slate-800/40 text-[10px]"
                          >
                            <span className="font-mono text-slate-300 truncate">
                              {idx + 1}.{tIdx + 1} {tk.label}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleAuditionTake(tk)}
                                className="p-1 rounded bg-[#151923] text-slate-300 hover:text-white"
                                title="Audition Take"
                              >
                                <Volume2 className="w-2.5 h-2.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePromoteTakeToMain(track, tk)}
                                className={`px-1.5 py-0.5 rounded font-mono ${
                                  tk.active
                                    ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-500/40'
                                    : 'bg-[#151923] text-slate-300 hover:bg-sky-500/25'
                                }`}
                                title="Promote Take to Main Track"
                              >
                                {tk.active ? <Check className="w-2.5 h-2.5 inline" /> : 'Use'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Scrollable Timeline Grid Canvas */}
            <div className="flex-1 overflow-x-auto relative bg-[#090B10]">
              <div style={{ width: `${timelineWidthPx}px` }} className="relative">
                {/* 1. Bar Ruler */}
                <div
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const clickX = Math.max(0, e.clientX - rect.left);
                    const targetSec = snapTimeSec(clickX / zoomPxPerSec);
                    setPlayheadSec(targetSec);
                    if (isPlayingTimeline) {
                      void startTimelinePlaybackFrom(targetSec);
                    }
                  }}
                  className="h-7 border-b border-slate-800 bg-[#0D1017] relative cursor-pointer select-none"
                >
                  {loopEnabled && (
                    <div
                      className="absolute top-0 bottom-0 bg-sky-500/20 border-x border-sky-400/70"
                      style={{
                        left: `${loopStartSec * zoomPxPerSec}px`,
                        width: `${Math.max(12, (loopEndSec - loopStartSec) * zoomPxPerSec)}px`,
                      }}
                    />
                  )}
                  {barMarkers.map((barNum) => {
                    const x = (barNum - 1) * barDurSec * zoomPxPerSec;
                    return (
                      <div
                        key={barNum}
                        style={{ left: `${x}px` }}
                        className="absolute top-0 bottom-0 border-l border-slate-700/70 pl-1.5 flex items-center text-[10px] font-mono text-slate-400 tabular-nums"
                      >
                        {barNum}
                      </div>
                    );
                  })}
                </div>

                {/* 2. Cakewalk Next Arranger Sections Track */}
                <div className="h-8 border-b border-slate-800/80 bg-[#0B0D13] relative">
                  {sections.map((sec) => {
                    const leftPx = (sec.startBar - 1) * barDurSec * zoomPxPerSec;
                    const widthPx = Math.max(48, sec.lengthBars * barDurSec * zoomPxPerSec - 2);
                    return (
                      <div
                        key={sec.id}
                        onClick={() => {
                          const targetSec = (sec.startBar - 1) * barDurSec;
                          setPlayheadSec(targetSec);
                          setLoopStartBar(sec.startBar);
                          setLoopEndBar(sec.startBar + sec.lengthBars);
                          onStatusMessage(
                            `Jumped to ${sec.name}${sec.chordHint ? ` (${sec.chordHint})` : ''} — Loop set Bars ${sec.startBar}-${sec.startBar + sec.lengthBars - 1}.`
                          );
                        }}
                        style={{
                          left: `${leftPx}px`,
                          width: `${widthPx}px`,
                          backgroundColor: `${sec.color}30`,
                          borderColor: `${sec.color}88`,
                        }}
                        className="absolute top-1 bottom-1 rounded border px-2 flex items-center justify-between text-[11px] font-semibold text-slate-100 cursor-pointer hover:brightness-125 truncate"
                        title={`Click to jump & loop "${sec.name}"`}
                      >
                        <span className="truncate">{sec.name}</span>
                        {sec.chordHint && (
                          <span className="text-[9px] font-mono opacity-75 ml-1 truncate">
                            {sec.chordHint}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* 3. Cakewalk Next Synced Lyrics / Script Track */}
                <div className="h-8 border-b border-slate-800/80 bg-[#0A0C11] relative">
                  {lyricCues.map((cue) => {
                    const leftPx = (cue.startBar - 1) * barDurSec * zoomPxPerSec;
                    const widthPx = Math.max(88, cue.lengthBars * barDurSec * zoomPxPerSec - 3);
                    const isEditing = editingLyricId === cue.id;
                    return (
                      <div
                        key={cue.id}
                        style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                        onClick={() => setEditingLyricId(cue.id)}
                        className="absolute top-1 bottom-1 rounded bg-[#181C26] border border-slate-700/80 px-2 flex items-center text-[11px] text-slate-200 cursor-text"
                      >
                        {isEditing ? (
                          <input
                            type="text"
                            autoFocus
                            value={cue.text}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setLyricCues((prev) =>
                                prev.map((c) => (c.id === cue.id ? { ...c, text: nextVal } : c))
                              );
                            }}
                            onBlur={() => {
                              setEditingLyricId(null);
                              onChangeLyrics?.(lyricCues.map((c) => c.text).join('\n'));
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                            }}
                            className="w-full bg-transparent text-[11px] text-amber-200 focus:outline-none"
                          />
                        ) : (
                          <span className="truncate">{cue.text}</span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Optional Tempo Track Visualization */}
                {showTempoLane && (
                  <div className="h-8 border-b border-slate-800/80 bg-[#0D1017] relative flex items-center px-3">
                    <div className="w-full h-0.5 bg-amber-500/40 relative">
                      <span className="absolute -top-2.5 left-2 px-1.5 py-0.2 rounded bg-amber-500/20 text-[10px] font-mono text-amber-300">
                        {bpm} BPM Master Tempo
                      </span>
                    </div>
                  </div>
                )}

                {/* 4. Track Clip Rows & Expandable Take Lanes */}
                {visibleTracks.map((track) => {
                  const isAutoOpen = expandedAutoTrackId === track.id;
                  const autoPts = [...track.automation].sort((a, b) => a.timeSec - b.timeSec);
                  const polyPoints =
                    autoPts.length > 0
                      ? autoPts
                          .map((pt) => `${(pt.timeSec / timelineTotalSec) * 100},${(1 - pt.value) * 100}`)
                          .join(' ')
                      : `0,${(1 - track.volumeGain / 1.5) * 100} 100,${(1 - track.volumeGain / 1.5) * 100}`;

                  return (
                    <div
                      key={track.id}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (e.dataTransfer.files?.length) {
                          void onDropFilesToTrack(track.id, e.dataTransfer.files);
                        }
                      }}
                      className="relative"
                    >
                      <div className="h-[92px] border-b border-slate-800/80 relative bg-[#090B10]/95">
                        {barMarkers.map((barNum) => (
                          <div
                            key={barNum}
                            style={{ left: `${(barNum - 1) * barDurSec * zoomPxPerSec}px` }}
                            className="absolute top-0 bottom-0 border-l border-slate-800/50 pointer-events-none"
                          />
                        ))}

                        {track.clips.length === 0 && (
                          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                            <span className="text-[11px] font-mono text-slate-600">
                              Drop audio, click Rec, or bounce Beats/MIDI onto {track.name}
                            </span>
                          </div>
                        )}

                        {track.clips.map((clip) => {
                          const leftPx = clip.startSec * zoomPxPerSec;
                          const widthPx = Math.max(28, clip.durationSec * zoomPxPerSec);
                          const isClipSelected = selectedClipId === clip.id;
                          return (
                            <div
                              key={clip.id}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                setSelectedTrackId(track.id);
                                setSelectedClipId(clip.id);

                                // Handle Sonar Edit Tool actions immediately
                                if (toolMode === 'erase') {
                                  updateTrackById(
                                    track.id,
                                    (t) => ({
                                      ...t,
                                      clips: t.clips.filter((c) => c.id !== clip.id),
                                    }),
                                    true
                                  );
                                  setSelectedClipId(null);
                                  onStatusMessage(`Erased clip "${clip.name}".`);
                                  return;
                                }

                                if (toolMode === 'split') {
                                  const parentRect = e.currentTarget.parentElement?.getBoundingClientRect();
                                  const clickSec = parentRect
                                    ? (e.clientX - parentRect.left) / zoomPxPerSec
                                    : clip.startSec + clip.durationSec / 2;
                                  splitSpecificClipAtSec(track, clip, snapTimeSec(clickSec));
                                  return;
                                }

                                if (toolMode === 'smart' || toolMode === 'move') {
                                  dragStateRef.current = {
                                    type: 'move',
                                    clipId: clip.id,
                                    trackId: track.id,
                                    originClientX: e.clientX,
                                    initialStartSec: clip.startSec,
                                    initialDurationSec: clip.durationSec,
                                    maxDurationSec: clip.sourceDurationSec - clip.offsetInSourceSec,
                                  };
                                }
                              }}
                              style={{
                                left: `${leftPx}px`,
                                width: `${widthPx}px`,
                                borderColor: isClipSelected ? '#F59E0B' : `${clip.color}99`,
                              }}
                              className={`absolute top-2 bottom-2 rounded-lg border bg-[#141824]/95 overflow-hidden select-none ${
                                toolMode === 'split'
                                  ? 'cursor-crosshair'
                                  : toolMode === 'erase'
                                  ? 'cursor-not-allowed'
                                  : 'cursor-grab active:cursor-grabbing'
                              } ${isClipSelected ? 'ring-1 ring-amber-400 shadow-lg shadow-amber-500/15' : ''}`}
                            >
                              <div
                                className="h-5 px-2 flex items-center justify-between text-[10px] font-mono text-slate-100 truncate"
                                style={{ backgroundColor: `${clip.color}38` }}
                              >
                                <span className="truncate">{clip.name}</span>
                                <span className="opacity-75 shrink-0 ml-1 tabular-nums">
                                  {clip.durationSec.toFixed(1)}s
                                </span>
                              </div>
                              <div className="h-[54px] px-0.5 py-0.5">
                                <ClipWaveformCanvas
                                  buffer={clip.buffer}
                                  offsetInSourceSec={clip.offsetInSourceSec}
                                  durationSec={clip.durationSec}
                                  color={clip.color}
                                  widthPx={widthPx}
                                />
                              </div>

                              <div
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  setSelectedClipId(clip.id);
                                  dragStateRef.current = {
                                    type: 'resize',
                                    clipId: clip.id,
                                    trackId: track.id,
                                    originClientX: e.clientX,
                                    initialStartSec: clip.startSec,
                                    initialDurationSec: clip.durationSec,
                                    maxDurationSec: Math.max(
                                      0.4,
                                      clip.sourceDurationSec - clip.offsetInSourceSec
                                    ),
                                  };
                                }}
                                title="Drag right edge to trim clip"
                                className="absolute top-0 right-0 bottom-0 w-2 cursor-ew-resize bg-amber-400/20 hover:bg-amber-400/70 transition-colors"
                              />
                            </div>
                          );
                        })}
                      </div>

                      {/* Expandable Automation Envelope */}
                      {isAutoOpen && (
                        <div className="h-[64px] bg-[#0B0E17] border-b border-slate-800/80 relative">
                          <div className="absolute top-1 left-2 text-[9px] font-mono text-sky-400 pointer-events-none z-10">
                            Volume Automation (Click to plot curve nodes)
                          </div>
                          {track.automation.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                updateTrackById(track.id, (t) => ({ ...t, automation: [] }), true)
                              }
                              className="absolute top-1 right-2 z-10 px-1.5 py-0.5 rounded bg-slate-900 text-[9px] font-mono text-slate-400 hover:text-red-300"
                            >
                              Clear
                            </button>
                          )}
                          <svg
                            viewBox="0 0 100 100"
                            preserveAspectRatio="none"
                            onClick={(e) => handleAutomationLaneClick(track, e)}
                            className="w-full h-full cursor-crosshair"
                          >
                            <polyline
                              fill="none"
                              stroke="#38BDF8"
                              strokeWidth="1.5"
                              vectorEffect="non-scaling-stroke"
                              points={polyPoints}
                            />
                            {autoPts.map((pt, i) => (
                              <circle
                                key={i}
                                cx={(pt.timeSec / timelineTotalSec) * 100}
                                cy={(1 - pt.value) * 100}
                                r="1.4"
                                fill="#F59E0B"
                              />
                            ))}
                          </svg>
                        </div>
                      )}

                      {/* Matching Timeline Rows for Expandable Take Sub-Lanes */}
                      {track.takesExpanded && (
                        <div className="bg-[#07090D] border-b border-slate-800/90">
                          <div className="h-7 border-b border-slate-800/60 flex items-center px-3 text-[10px] font-mono text-slate-500">
                            Comping Lanes — click &quot;Use&quot; to promote take
                          </div>
                          {(track.takeLanes || []).map((tk) => (
                            <div
                              key={tk.id}
                              className="h-9 border-b border-slate-800/40 relative flex items-center"
                            >
                              <div
                                style={{
                                  width: `${Math.max(60, tk.durationSec * zoomPxPerSec)}px`,
                                  borderColor: tk.active ? '#10B981' : '#334155',
                                }}
                                className={`ml-1 h-7 rounded border px-2 flex items-center text-[10px] font-mono truncate ${
                                  tk.active
                                    ? 'bg-emerald-500/20 text-emerald-200'
                                    : 'bg-[#121620] text-slate-400'
                                }`}
                              >
                                {tk.label}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Global Playhead Needle */}
                <div
                  style={{ left: `${playheadSec * zoomPxPerSec}px` }}
                  className="absolute top-0 bottom-0 w-0.5 bg-amber-400 pointer-events-none z-20"
                >
                  <div className="w-2.5 h-2.5 -ml-1 bg-amber-400 rotate-45" />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT DOCK: CAKEWALK NEXT INSPECTOR & SONAR TRACK MANAGER */}
        {showInspectorDock && (
          <CakewalkInspectorDock
            projectTitle={projectTitle}
            bpm={bpm}
            persona={activePersona}
            tracks={tracks}
            selectedTrack={selectedTrack}
            selectedClip={selectedClipPair?.clip || null}
            masterChain={masterChain}
            selectedInstrument={selectedInstrument}
            onSelectTrack={(id) => setSelectedTrackId(id)}
            onUpdateTrack={updateTrackById}
            onUpdateClip={(trackId, clipId, updater) =>
              updateTrackById(
                trackId,
                (t) => ({
                  ...t,
                  clips: t.clips.map((c) => (c.id === clipId ? updater(c) : c)),
                }),
                true
              )
            }
            onSplitSelectedClip={handleSplitClipAtPlayhead}
            onDeleteSelectedClip={handleDeleteSelectedClip}
            onSelectInstrument={onSelectInstrument}
            onInsertMidiNotes={(notes, label) => {
              onChangeMidiNotes(notes);
              setBottomDockTab('piano');
              onStatusMessage(`Inserted "${label}" into Piano Roll.`);
            }}
            onBounceAudioToTrack={onBounceAudioToTrack}
            onSwitchToConsoleView={() => setBottomDockTab('console')}
            onStatusMessage={onStatusMessage}
          />
        )}
      </div>

      {/* 4. RESIZABLE BOTTOM STUDIO MULTI-DOCK (CONSOLE / BEATS / PIANO ROLL / FX / PERSONA TOOLKIT) */}
      {showBottomRack && (
        <div className="rounded-xl bg-[#0D1017] border border-slate-800/90 overflow-hidden">
          <div
            onPointerDown={startResizeBottomRack}
            className="h-3 bg-[#090B10] hover:bg-amber-500/20 border-b border-slate-800 flex items-center justify-center cursor-ns-resize transition-colors"
            title="Drag vertically to resize bottom studio dock"
          >
            <GripHorizontal className="w-4 h-3 text-slate-600" />
          </div>

          <div className="px-4 py-2 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 bg-[#0B0E14]">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'console', label: 'Console Mixer', icon: Volume2 },
                  { id: 'beats', label: 'Beat Pads & Sequencer', icon: Drum },
                  { id: 'piano', label: 'Piano Roll & MIDI', icon: Music },
                  { id: 'fx', label: `Pro FX Rack (${selectedTrack?.name || 'Track'})`, icon: Sliders },
                  { id: 'toolkit', label: 'Persona Toolkit', icon: Sparkles },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = bottomDockTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setBottomDockTab(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap ${
                      active
                        ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                        : 'text-slate-400 hover:text-slate-200 bg-[#090B10]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {bottomDockTab === 'beats' && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleBounceBeatToTimeline}
                  disabled={bouncingBeat}
                  className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>{bouncingBeat ? 'Bouncing...' : 'Bounce 2-Bar Beat'}</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const buf = await renderPatternToBuffer(
                      pattern,
                      bpm,
                      2,
                      padSampleBuffers,
                      kitPreset
                    );
                    triggerFileDownload(
                      encodeAudioBufferToWavBlob(buf, 16),
                      `sounddeck-${kitPreset}-${bpm}bpm.wav`
                    );
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#151923] hover:bg-slate-800 border border-slate-800 text-xs text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-sky-400" />
                  <span>Loop .WAV</span>
                </button>
              </div>
            )}
          </div>

          <div
            style={{ minHeight: `${bottomDockHeight}px` }}
            className="p-4 overflow-y-auto space-y-4"
          >
            {/* CONSOLE MIXER */}
            {bottomDockTab === 'console' && (
              <ConsoleMixerView
                tracks={tracks}
                selectedTrackId={selectedTrackId}
                masterChain={masterChain}
                isPlaying={isPlayingTimeline}
                onSelectTrack={(id) => setSelectedTrackId(id)}
                onUpdateTrack={updateTrackById}
                onUpdateMasterChain={(next) => onChangeMasterChain?.(next)}
                onOpenTrackProChannel={() => setShowProChannelDock(true)}
              />
            )}

            {/* BEAT PADS & SEQUENCER (Preserved + Grid Snapped + ADSR Shaper) */}
            {bottomDockTab === 'beats' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {filteredKits.map((kit) => (
                      <button
                        key={kit.id}
                        type="button"
                        onClick={() => {
                          onSelectKitPreset(kit.id);
                          onChangePattern(kit.pattern);
                          onChangeBpm(kit.bpm);
                          setSwingPct(kit.swingPct);
                        }}
                        className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap ${
                          kitPreset === kit.id
                            ? 'bg-amber-500 text-slate-950 font-bold'
                            : 'bg-[#090B10] text-slate-300 border border-slate-800 hover:bg-[#151923]'
                        }`}
                      >
                        {kit.name} · {kit.bpm}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-[#090B10] border border-slate-800">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'kenya', label: 'Kenya' },
                        { id: 'africa_caribbean', label: 'Africa & Islands' },
                        { id: 'global', label: 'Global' },
                      ] as const
                    ).map((reg) => (
                      <button
                        key={reg.id}
                        type="button"
                        onClick={() => setKitRegionFilter(reg.id)}
                        className={`px-2 py-0.5 rounded text-[10px] ${
                          kitRegionFilter === reg.id
                            ? 'bg-sky-500/20 text-sky-300'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {reg.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Global Instrumentals & Custom Pad Mapper */}
                <div className="p-3 rounded-lg bg-[#090B10] border border-slate-800 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                      <Music2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>
                        Global Instrumentals &amp; Sample Mapper ({filteredCatalogInstrumentals.length} Ready)
                      </span>
                    </div>
                    <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#151923] border border-slate-800">
                      {(
                        [
                          { id: 'all', label: 'All World' },
                          { id: 'kenya', label: 'Kenya' },
                          { id: 'africa_caribbean', label: 'Africa & Islands' },
                          { id: 'global', label: 'Global' },
                        ] as const
                      ).map((reg) => (
                        <button
                          key={reg.id}
                          type="button"
                          onClick={() => {
                            setMapperRegionFilter(reg.id);
                            const nextList =
                              reg.id === 'all'
                                ? DISCOVER_CATALOG_TRACKS
                                : DISCOVER_CATALOG_TRACKS.filter((t) => t.region === reg.id);
                            if (nextList.length > 0 && !nextList.some((t) => t.id === mapperSampleKey)) {
                              setMapperSampleKey(nextList[0].id);
                            }
                          }}
                          className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                            mapperRegionFilter === reg.id
                              ? 'bg-amber-500/25 text-amber-200 border border-amber-500/40'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {reg.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={mapperSearchQuery}
                      onChange={(e) => setMapperSearchQuery(e.target.value)}
                      placeholder="Search instrumentals (Ohangla, Kapuka, Benga, Highlife, Baile...)"
                      aria-label="Filter global instrumentals"
                      className="w-full sm:w-56 px-2.5 py-1.5 rounded bg-[#151923] border border-slate-800 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                    />
                    <select
                      value={mapperSampleKey}
                      onChange={(e) => setMapperSampleKey(e.target.value)}
                      aria-label="Choose Global Instrumental or Sample"
                      className="flex-1 min-w-[210px] px-2.5 py-1.5 rounded bg-[#151923] border border-slate-800 text-slate-100"
                    >
                      {(['kenya', 'africa_caribbean', 'global'] as const).map((regionKey) => {
                        const groupTracks = filteredCatalogInstrumentals.filter(
                          (t) => t.region === regionKey
                        );
                        if (groupTracks.length === 0) return null;
                        const groupTitle =
                          regionKey === 'kenya'
                            ? 'Kenya Instrumentals (Gengetone · Benga · Kapuka · Mugithi · Ohangla · Chakacha · Drill)'
                            : regionKey === 'africa_caribbean'
                            ? 'Africa & Caribbean (Afrobeats · Highlife · Amapiano · Gqom · Bongo · Soukous · Reggae)'
                            : 'Global Instrumentals (Trap · Baile Funk · UK Garage · K-Pop · Cumbia · Arabic · Desi · Lo-Fi)';
                        return (
                          <optgroup key={regionKey} label={groupTitle}>
                            {groupTracks.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.regionLabel}: {t.title} ({t.bpm} BPM · {t.musicalKey})
                              </option>
                            ))}
                          </optgroup>
                        );
                      })}
                      {discoverCustomSamples.length > 0 && (
                        <optgroup label="Your Uploaded / Imported Audio">
                          {discoverCustomSamples.map((s) => (
                            <option key={s.id} value={s.id}>
                              Uploaded: {s.title}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>

                    <button
                      type="button"
                      onClick={handleAuditionCatalogInstrumental}
                      disabled={auditioningCatalog}
                      className="px-2.5 py-1.5 rounded bg-[#151923] hover:bg-slate-800 border border-slate-700 text-slate-200 flex items-center gap-1 whitespace-nowrap"
                    >
                      <Play className="w-3 h-3 text-amber-400" />
                      <span>{auditioningCatalog ? 'Playing...' : 'Preview'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const track = DISCOVER_CATALOG_TRACKS.find((t) => t.id === mapperSampleKey);
                        if (track) {
                          onChangeBpm(track.bpm);
                          onStatusMessage(`Synced DAW tempo to "${track.title}" (${track.bpm} BPM).`);
                        }
                      }}
                      className="px-2.5 py-1.5 rounded bg-[#151923] hover:bg-slate-800 border border-slate-700 text-amber-300 whitespace-nowrap"
                    >
                      Sync BPM
                    </button>

                    <select
                      value={mapperPadId}
                      onChange={(e) => setMapperPadId(e.target.value as DrumPadId)}
                      aria-label="Target drum pad"
                      className="px-2.5 py-1.5 rounded bg-[#151923] border border-slate-800 text-slate-100"
                    >
                      <optgroup label="Core Studio Pads (16)">
                        {DRUM_PADS.filter((p) => p.originGroup === 'core').map((p) => (
                          <option key={p.id} value={p.id}>
                            Pad [{p.keyBind}] {activeKit.padLabels[p.id] || p.label}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Kenya & East Africa Pads (8)">
                        {DRUM_PADS.filter((p) => p.originGroup === 'kenya').map((p) => (
                          <option key={p.id} value={p.id}>
                            Pad [{p.keyBind}] {activeKit.padLabels[p.id] || p.label} ({p.regionHint})
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Global World Instrument Pads (8)">
                        {DRUM_PADS.filter((p) => p.originGroup === 'global').map((p) => (
                          <option key={p.id} value={p.id}>
                            Pad [{p.keyBind}] {activeKit.padLabels[p.id] || p.label} ({p.regionHint})
                          </option>
                        ))}
                      </optgroup>
                    </select>

                    <select
                      value={mapperSliceSec}
                      onChange={(e) => setMapperSliceSec(Number(e.target.value))}
                      aria-label="Slice offset"
                      className="px-2 py-1.5 rounded bg-[#151923] border border-slate-800 font-mono text-slate-100"
                    >
                      <option value={0}>0.0s</option>
                      <option value={0.5}>0.5s</option>
                      <option value={1.0}>1.0s</option>
                      <option value={1.5}>1.5s</option>
                    </select>

                    <button
                      type="button"
                      onClick={handleAssignDiscoverSampleHere}
                      disabled={assigningPad}
                      className="px-3 py-1.5 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 font-semibold whitespace-nowrap"
                    >
                      {assigningPad ? 'Mapping...' : 'Assign to Pad'}
                    </button>
                  </div>

                  {padAssignments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 w-full pt-1">
                      {padAssignments.map((a) => (
                        <span
                          key={a.padId}
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#151923] border border-purple-500/30 text-[10px] text-purple-200"
                        >
                          <span>{a.sampleName}</span>
                          <button
                            type="button"
                            onClick={() => onRemovePadAssignment(a.padId as DrumPadId)}
                            className="text-slate-400 hover:text-red-400"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* 32-Pad Bank + Step Sequencer */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                  <div className="xl:col-span-5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-slate-300">
                        Global Studio Pads ({visibleDrumPads.length})
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={onOpenAdsrModal}
                          className="px-2 py-0.5 rounded bg-[#151923] hover:bg-slate-800 border border-amber-500/40 text-amber-300 text-[10px] font-semibold flex items-center gap-1"
                        >
                          <Sliders className="w-3 h-3" />
                          <span>ADSR Shaper</span>
                        </button>
                        <div className="flex items-center gap-1 p-0.5 rounded bg-[#090B10] border border-slate-800">
                          {(
                            [
                              { id: 'all', label: 'All 32' },
                              { id: 'core', label: 'Core 16' },
                              { id: 'kenya', label: 'Kenya 8' },
                              { id: 'global', label: 'World 8' },
                            ] as const
                          ).map((bank) => (
                            <button
                              key={bank.id}
                              type="button"
                              onClick={() => setPadBankFilter(bank.id)}
                              className={`px-2 py-0.5 rounded text-[10px] ${
                                padBankFilter === bank.id
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {bank.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-2">
                      {visibleDrumPads.map((pad) => {
                        const isLit = activePad === pad.id;
                        const assigned = assignmentByPad.get(pad.id);
                        const padLabel = activeKit.padLabels[pad.id] || pad.label;
                        const isWorldPad = pad.group === 'world';
                        const padGroup = padGroups?.find((g) => g.padIds.includes(pad.id));
                        return (
                          <button
                            key={pad.id}
                            type="button"
                            onPointerDown={() => handleTriggerPad(pad.id)}
                            className={`p-2 rounded-lg border text-left transition-transform active:scale-95 ${
                              isLit
                                ? 'bg-gradient-to-br from-amber-500 to-orange-400 text-slate-950 border-white'
                                : assigned
                                ? 'bg-[#161B2A] border-purple-500/50 text-slate-100'
                                : isWorldPad
                                ? 'bg-[#0E131D] hover:bg-[#171E2C] border-amber-500/25 text-slate-100'
                                : 'bg-[#090B10] hover:bg-[#151923] border-slate-800 text-slate-200'
                            }`}
                            style={
                              !isLit && padGroup
                                ? { borderLeftColor: padGroup.color, borderLeftWidth: '3px' }
                                : undefined
                            }
                          >
                            <div className="flex items-center justify-between text-[9px] font-mono opacity-75">
                              <span className="flex items-center gap-1">
                                {padGroup && (
                                  <span
                                    className="w-1.5 h-1.5 rounded-full shrink-0 shadow-sm"
                                    style={{ backgroundColor: padGroup.color }}
                                    title={`Group: ${padGroup.name}`}
                                  />
                                )}
                                <span className={isWorldPad && !assigned ? 'text-amber-300' : ''}>
                                  {assigned
                                    ? 'SMP'
                                    : pad.regionHint
                                    ? pad.regionHint.slice(0, 4).toUpperCase()
                                    : pad.category.slice(0, 3).toUpperCase()}
                                </span>
                              </span>
                              <span>[{pad.keyBind}]</span>
                            </div>
                            <div className="text-[11px] font-semibold mt-1 truncate">
                              {assigned ? assigned.sampleName : padLabel}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="xl:col-span-7">
                    <StepSequencerGrid
                      activeKit={activeKit}
                      pattern={pattern}
                      onToggleStep={(laneId, idx) => {
                        const row = pattern[laneId] ? [...pattern[laneId]] : Array(32).fill(false);
                        row[idx] = !row[idx];
                        onChangePattern({ ...pattern, [laneId]: row });
                      }}
                      isPlaying={isPlayingSeq}
                      onTogglePlay={() => setIsPlayingSeq((p) => !p)}
                      currentStep={currentStep}
                      bpm={bpm}
                      onBpmChange={onChangeBpm}
                      swingPct={swingPct}
                      onSwingChange={setSwingPct}
                      masterVol={masterVol}
                      onVolChange={setMasterVol}
                      padAssignments={padAssignments}
                      assignmentByPad={assignmentByPad}
                      onClearPattern={() => onChangePattern({})}
                      onRandomizePattern={() => {
                        const next: Record<string, boolean[]> = {};
                        activeKit.sequencerLanes.forEach((laneId) => {
                          next[laneId] = Array(32)
                            .fill(false)
                            .map(() => Math.random() < 0.28);
                        });
                        onChangePattern(next);
                      }}
                      onTriggerPad={handleTriggerPad}
                      isMidiRecording={isMidiRecording}
                      onToggleMidiRecord={() => {
                        const nextState = !isMidiRecording;
                        setIsMidiRecording(nextState);
                        if (nextState && !isPlayingSeq) {
                          setIsPlayingSeq(true);
                        }
                        onStatusMessage(
                          nextState
                            ? 'MIDI Recording active: tap drum pads in real-time to record hits into the step sequencer.'
                            : 'Stopped MIDI recording.'
                        );
                      }}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* PIANO ROLL & INSTRUMENTS */}
            {bottomDockTab === 'piano' && (
              <PianoRollEditor
                bpm={bpm}
                notes={midiNotes}
                selectedInstrument={selectedInstrument}
                onSelectInstrument={onSelectInstrument}
                onChangeNotes={onChangeMidiNotes}
                onBounceToTimeline={(buf, clipName) => {
                  onBounceAudioToTrack('instrument', buf, clipName, 'original_synth');
                  onStatusMessage(`Bounced "${clipName}" to Instrument track.`);
                }}
              />
            )}

            {/* PRO EFFECTS RACK */}
            {bottomDockTab === 'fx' && selectedTrack && (
              <ProEffectsRackPanel
                trackName={selectedTrack.name}
                effects={selectedTrack.effects}
                pan={selectedTrack.pan}
                onChangePan={(nextPan) =>
                  updateTrackById(selectedTrack.id, (t) => ({ ...t, pan: nextPan }))
                }
                onChangeEffects={(nextFx: ProEffectsRackState) =>
                  updateTrackById(selectedTrack.id, (t) => ({ ...t, effects: nextFx }), true)
                }
              />
            )}

            {/* PERSONA TOOLKIT */}
            {bottomDockTab === 'toolkit' && (
              <PersonaToolkitDock
                persona={activePersona}
                bpm={bpm}
                timeSignature={timeSignature}
                sections={sections}
                lyricCues={lyricCues}
                tracks={tracks}
                selectedTrack={selectedTrack}
                selectedInstrument={selectedInstrument}
                onSelectPersona={handleSelectPersona}
                onAddLyricCue={(startBar, text) => {
                  setLyricCues((prev) => [
                    ...prev,
                    { id: `lyr_${Date.now()}`, startBar, lengthBars: 2, text },
                  ]);
                  onStatusMessage(`Added lyric cue at Bar ${startBar}.`);
                }}
                onAddSection={(name, bars, chordHint) => {
                  const lastEnd = sections.reduce(
                    (m, s) => Math.max(m, s.startBar + s.lengthBars),
                    1
                  );
                  setSections((prev) => [
                    ...prev,
                    {
                      id: `sec_${Date.now()}`,
                      name,
                      startBar: lastEnd,
                      lengthBars: bars,
                      color: '#38BDF8',
                      chordHint,
                    },
                  ]);
                  onStatusMessage(`Added section "${name}" starting Bar ${lastEnd}.`);
                }}
                onInsertMidiNotes={(notes, summary) => {
                  onChangeMidiNotes(notes);
                  setBottomDockTab('piano');
                  onStatusMessage(`Generated ${summary} (${notes.length} MIDI notes).`);
                }}
                onApplyGainStagingAll={() => {
                  onChangeTracks(
                    tracks.map((t) => ({
                      ...t,
                      volumeGain: t.kind === 'vocal' ? 0.92 : t.kind === 'drums' ? 0.86 : 0.8,
                    })),
                    true
                  );
                  onStatusMessage('Applied -18 dBFS unity gain staging across all tracks.');
                }}
                onApplyPodcastChainAll={() => {
                  const podcastPc: ProChannelStripState = {
                    ...createDefaultProChannelState(),
                    ...PRO_CHANNEL_PRESETS.podcast_broadcast.patch,
                  };
                  onChangeTracks(
                    tracks.map((t) =>
                      t.kind === 'vocal' || t.kind === 'audio'
                        ? { ...t, proChannel: podcastPc }
                        : t
                    ),
                    true
                  );
                  onStatusMessage('Applied Broadcast Voice ProChannel preset to vocal & dialogue tracks.');
                }}
                onBounceAudioToTrack={onBounceAudioToTrack}
                onOpenAdsrModal={onOpenAdsrModal}
                onStatusMessage={onStatusMessage}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
