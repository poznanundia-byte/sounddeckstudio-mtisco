import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  Play,
  Pause,
  Square,
  SkipBack,
  SkipForward,
  Repeat,
  Circle,
  Scissors,
  Copy,
  ClipboardPaste,
  Trash2,
  VolumeX,
  Volume2,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Maximize2,
  MousePointer,
  MoveHorizontal,
  Search,
  Download,
  Upload,
  Plus,
  X,
  Sliders,
  ChevronDown,
  Keyboard,
  Activity,
  Sparkles,
  Wand2,
  Mic2,
  Check,
  Music,
  Cpu,
} from 'lucide-react';
import { LiveRegionWaveform } from './LiveRegionWaveform';
import {
  getAudioContext,
  getStudioMasterNode,
  getStudioAnalyser,
  renderGrooveBuffer,
  triggerSynthPad,
  triggerBlobDownload,
  triggerMetronomeClick,
  BEAT_SIGNATURE_CONFIG,
  type DrumPadId,
  type BeatSignature,
} from '../../audio/studioAudio';
import {
  cloneAudioBuffer,
  extractBufferRange,
  deleteBufferRange,
  trimBufferToRange,
  insertBufferAtSec,
  silenceBufferRange,
  applyFadeRange,
  applyReverseRange,
  applyInvertRange,
  applyNormalizeOrAmplify,
  applyEchoToRange,
  applyEqToRange,
  generateSynthesizedClip,
  mixdownMultitrackToBuffer,
  runVocalMasteringPipeline,
  type VocalPolishOptions,
} from '../../audio/dawDsp';
import {
  prepareInstantStemProfiles,
  readFileAsArrayBufferStreamed,
  splitAudioWithGeminiAndWorker,
  type StemSplitPreset,
  type StemSplitProgress,
} from '../../audio/fastStemSplitter';
import {
  connectStemIsolationGraph,
  renderStemIsolationStreamed,
  type StemRole,
  type StemTrackConfig,
} from '../../audio/stemIsolationGraph';
import {
  encodeAudioBufferToWavInWorker,
  getCachedTrackRenderSurface,
  requestTrackRenderSurface,
} from '../../audio/dawWorkerBridge';
import { getAudioBufferMipmap } from '../../audio/waveformCache';

import { DawEffectRack } from './DawEffectRack';
import { NeuralMasterModal } from '../daw/NeuralMasterModal';
import {
  createDefaultTrackEffects,
  createTrackEffectChain,
  updateTrackEffectChain,
  bakeEffectRackIntoBuffer,
  type TrackEffectsState,
  type TrackEffectChainInstance,
} from '../../audio/effectRackNodes';
import { useWorkerHeartbeat } from '../../hooks/useWorkerHeartbeat';

interface DawTabProps {
  initialBpm?: number;
  initialBeatSignature?: BeatSignature;
}

interface DawTrack {
  id: string;
  name: string;
  buffer: AudioBuffer | null;
  offsetSec: number;
  gainDb: number;
  pan: number; // -1..1
  muted: boolean;
  solo: boolean;
  rate: number; // 0.6..1.6
  viewMode: 'waveform' | 'spectrogram';
  effects: TrackEffectsState;
  stemIsolation?: StemTrackConfig;
}

function cloneTrackEffects(fx?: TrackEffectsState): TrackEffectsState {
  if (!fx) return createDefaultTrackEffects();
  return {
    bypassAll: fx.bypassAll,
    compressor: { ...fx.compressor },
    delay: { ...fx.delay },
    reverb: { ...fx.reverb },
  };
}

type ToolMode = 'select' | 'shift' | 'zoom';
type MenuId =
  | 'file'
  | 'edit'
  | 'select'
  | 'view'
  | 'transport'
  | 'tracks'
  | 'generate'
  | 'effect'
  | 'audacity'
  | null;

interface HistorySnapshot {
  tracks: DawTrack[];
  selectedTrackId: string;
}

const MEME_SFX_PRESETS: { id: DrumPadId; label: string }[] = [
  { id: 'airhorn', label: 'Club Airhorn' },
  { id: 'scratch', label: 'Vinyl Rewind' },
  { id: 'kick808', label: '808 Boom' },
  { id: 'brass', label: 'Dramatic Brass' },
];

function formatTimecode(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const remSec = Math.floor(safe % 60);
  const ms = Math.floor((safe % 1) * 1000);
  return `${String(mins).padStart(2, '0')}:${String(remSec).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

interface StemMiniWaveformCanvasProps {
  buffer: AudioBuffer;
  gainDb: number;
  muted: boolean;
  strokeColor: string;
  stemRole?: StemRole;
}

const StemMiniWaveformCanvas = memo(function StemMiniWaveformCanvas({
  buffer,
  gainDb,
  muted,
  strokeColor,
  stemRole,
}: StemMiniWaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [surfaceSeq, setSurfaceSeq] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const node = canvasRef.current;
    if (!node) return;
    const ctx = node.getContext('2d');
    if (!ctx) return;
    const w = node.width;
    const h = node.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#07090C';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = muted ? '#475569' : strokeColor;
    ctx.lineWidth = 1.2;

    const kind = stemRole || 'full';
    const workerSurface = getCachedTrackRenderSurface(buffer, w, kind, false);
    if (!workerSurface) {
      void requestTrackRenderSurface(buffer, w, kind, false).then(() => {
        if (!cancelled) setSurfaceSeq((s) => s + 1);
      });
    }
    const mipmap = workerSurface || getAudioBufferMipmap(buffer, w, stemRole);
    const mid = h / 2;
    const gainScale = Math.min(1.8, Math.pow(10, gainDb / 20));
    ctx.beginPath();
    for (let x = 0; x < w; x++) {
      const b = Math.min(mipmap.buckets - 1, Math.floor((x / w) * mipmap.buckets));
      const peak = Math.max(Math.abs(mipmap.mins[b]), Math.abs(mipmap.maxs[b]));
      const amp = Math.min(1, peak * gainScale) * (h * 0.42);
      ctx.moveTo(x + 0.5, mid - amp);
      ctx.lineTo(x + 0.5, mid + amp);
    }
    ctx.stroke();
    return () => {
      cancelled = true;
    };
  }, [buffer, gainDb, muted, strokeColor, stemRole, surfaceSeq]);

  return <canvas ref={canvasRef} width={240} height={64} className="w-full h-full object-cover" />;
});

export function DawTab({ initialBpm = 112, initialBeatSignature = '4/4' }: DawTabProps) {
  const [tracks, setTracks] = useState<DawTrack[]>([
    {
      id: 'trk_1',
      name: 'Track 1 · Song / Remix Stem',
      buffer: null,
      offsetSec: 0,
      gainDb: 0,
      pan: 0,
      muted: false,
      solo: false,
      rate: 1.0,
      viewMode: 'waveform',
      effects: createDefaultTrackEffects(),
    },
    {
      id: 'trk_2',
      name: 'Track 2 · Vocal / Meme Overdub',
      buffer: null,
      offsetSec: 0,
      gainDb: 0,
      pan: 0,
      muted: false,
      solo: false,
      rate: 1.0,
      viewMode: 'waveform',
      effects: createDefaultTrackEffects(),
    },
  ]);
  const [selectedTrackId, setSelectedTrackId] = useState<string>('trk_1');

  // Wavacity workspace state
  const [toolMode, setToolMode] = useState<ToolMode>('select');
  const [openMenu, setOpenMenu] = useState<MenuId>(null);
  const [pxPerSec, setPxPerSec] = useState<number>(80);
  const [projectRate, setProjectRate] = useState<44100 | 48000>(44100);
  const [snapMode, setSnapMode] = useState<'off' | '0.1s' | '0.5s'>('off');

  // Selection & transport state
  const [playheadSec, setPlayheadSec] = useState<number>(0);
  const [selectionStart, setSelectionStart] = useState<number>(0);
  const [selectionEnd, setSelectionEnd] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [loopSelection, setLoopSelection] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [meterLevelPct, setMeterLevelPct] = useState<number>(0);
  const [meterPeakDb, setMeterPeakDb] = useState<number>(-60);

  // Undo / Redo & Clipboard
  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);
  const [clipboardBuffer, setClipboardBuffer] = useState<AudioBuffer | null>(null);

  const [renderingWav, setRenderingWav] = useState(false);
  const [longOpProgress, setLongOpProgress] = useState<{
    label: string;
    stage: string;
    percent: number;
    chunkInfo?: string;
    cancellable?: boolean;
  } | null>(null);
  const longOpAbortRef = useRef<AbortController | null>(null);
  const [renderSurfaceTick, setRenderSurfaceTick] = useState(0);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showLiveVisualizer, setShowLiveVisualizer] = useState(true);
  const [showEffectRack, setShowEffectRack] = useState(true);
  const [compReductionDb, setCompReductionDb] = useState<number>(0);
  const [bakingEffects, setBakingEffects] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportFormat, setExportFormat] = useState<'wav' | 'mp3'>('wav');
  const [includeMetronome, setIncludeMetronome] = useState(false);
  const [exportBpm, setExportBpm] = useState<number>(initialBpm);
  const [exportBeatSignature, setExportBeatSignature] = useState<BeatSignature>(initialBeatSignature);

  // AI Vocal Studio Polish & Auto-Alignment State
  const [autoPolishOnRecord, setAutoPolishOnRecord] = useState(true);
  const [showVocalPolishModal, setShowVocalPolishModal] = useState(false);
  const [targetVocalTrackId, setTargetVocalTrackId] = useState<string>('trk_1');
  const [isPolishingVocal, setIsPolishingVocal] = useState(false);
  const [vocalPolishSettings, setVocalPolishSettings] = useState<VocalPolishOptions>({
    denoise: true,
    denoiseThresholdDb: -40,
    clarifyHoarseVoice: true,
    autoTune: true,
    scale: 'A minor', // Key of "Time" by Toxic Lyrikali
    tuneSpeed: 0.85,
    beatAlign: true,
    bpm: initialBpm || 112,
    normalizeVolume: true,
  });

  // AI Stem Splitter State (Gemini Spectral AI + Zero-Hang Parallel Web Worker)
  const [showStemSplitterModal, setShowStemSplitterModal] = useState(false);
  const [showNeuralMasterModal, setShowNeuralMasterModal] = useState(false);
  const [isSplittingStems, setIsSplittingStems] = useState(false);
  const [showStemVisualizer, setShowStemVisualizer] = useState(true);
  const [stemTargetTrackId, setStemTargetTrackId] = useState<string>('trk_1');
  const [stemSplitPreset, setStemSplitPreset] = useState<StemSplitPreset>('balanced');
  const [stemUseGeminiTuning, setStemUseGeminiTuning] = useState<boolean>(true);
  const [stemExtractionMode, setStemExtractionMode] = useState<'instant' | 'streamed'>('instant');
  const [stemProgress, setStemProgress] = useState<StemSplitProgress | null>(null);
  const stemAbortRef = useRef<AbortController | null>(null);

  const stemHeartbeat = useWorkerHeartbeat(
    isSplittingStems,
    isSplittingStems
      ? `stem:${stemProgress?.percent ?? 0}:${stemProgress?.stage ?? ''}:${stemProgress?.chunkIndex ?? 0}`
      : null,
    'daw_stem_splitter',
    5000
  );

  const longOpHeartbeat = useWorkerHeartbeat(
    Boolean(longOpProgress),
    longOpProgress
      ? `op:${longOpProgress.label}:${longOpProgress.percent}:${longOpProgress.stage}:${longOpProgress.chunkInfo ?? ''}`
      : null,
    'daw_long_op',
    5000
  );

  const handleCancelStemSplitter = () => {
    stemAbortRef.current?.abort();
    stemAbortRef.current = null;
  };

  const handleCancelLongOp = () => {
    longOpAbortRef.current?.abort();
    longOpAbortRef.current = null;
  };

  const handleRunStemSplitter = async () => {
    const trk = tracks.find((t) => t.id === stemTargetTrackId) || selectedTrack;
    if (!trk || !trk.buffer) {
      setStatusMsg('Select an audio track with loaded audio before splitting stems.');
      return;
    }

    stemAbortRef.current?.abort();
    const controller = new AbortController();
    stemAbortRef.current = controller;

    setIsSplittingStems(true);
    setStemProgress({
      percent: 6,
      stage:
        stemExtractionMode === 'streamed'
          ? 'Initializing chunked ReadableStream extractor...'
          : 'Initializing zero-freeze stem matrix...',
      activeStem: 'prepare',
    });
    setStatusMsg(
      stemExtractionMode === 'streamed'
        ? 'Streaming 4 standalone stems via chunked Web Audio pipeline...'
        : 'Calibrating real-time native Web Audio stem channels...'
    );

    try {
      const baseName = trk.name.replace(/\s*·.*$/, '');
      const stamp = Date.now();
      let newTracks: DawTrack[];
      let summaryLabel = '';

      if (stemExtractionMode === 'streamed') {
        const ctx = getAudioContext();
        const extracted = await splitAudioWithGeminiAndWorker(ctx, trk.buffer, {
          preset: stemSplitPreset,
          trackName: trk.name,
          useGeminiTuning: stemUseGeminiTuning,
          chunkDurationSec: 6,
          signal: controller.signal,
          onProgress: (p) => setStemProgress(p),
        });

        pushUndoSnapshot(tracks, selectedTrackId);
        newTracks = [
          {
            id: `stem_voc_${stamp}`,
            name: `${baseName} · Vocals (Streamed)`,
            buffer: extracted.vocals,
            offsetSec: trk.offsetSec,
            gainDb: 1.0,
            pan: 0,
            muted: false,
            solo: false,
            rate: trk.rate,
            viewMode: 'waveform',
            effects: createDefaultTrackEffects(),
          },
          {
            id: `stem_drm_${stamp}`,
            name: `${baseName} · Drums (Streamed)`,
            buffer: extracted.drums,
            offsetSec: trk.offsetSec,
            gainDb: 1.5,
            pan: 0,
            muted: false,
            solo: false,
            rate: trk.rate,
            viewMode: 'waveform',
            effects: createDefaultTrackEffects(),
          },
          {
            id: `stem_bas_${stamp}`,
            name: `${baseName} · Bass (Streamed)`,
            buffer: extracted.bass,
            offsetSec: trk.offsetSec,
            gainDb: 2.0,
            pan: 0,
            muted: false,
            solo: false,
            rate: trk.rate,
            viewMode: 'waveform',
            effects: createDefaultTrackEffects(),
          },
          {
            id: `stem_oth_${stamp}`,
            name: `${baseName} · Other (Streamed)`,
            buffer: extracted.other,
            offsetSec: trk.offsetSec,
            gainDb: 0,
            pan: 0,
            muted: false,
            solo: false,
            rate: trk.rate,
            viewMode: 'waveform',
            effects: createDefaultTrackEffects(),
          },
        ];
        summaryLabel = `⚡ Streamed "${baseName}" into 4 standalone stem clips in ${(extracted.durationMs / 1000).toFixed(2)}s (${extracted.engineLabel})!`;
      } else {
        const plan = await prepareInstantStemProfiles(trk.buffer, {
          preset: stemSplitPreset,
          trackName: trk.name,
          useGeminiTuning: stemUseGeminiTuning,
          signal: controller.signal,
          onProgress: (p) => setStemProgress(p),
        });

        pushUndoSnapshot(tracks, selectedTrackId);
        // Zero-copy live native Web Audio stem busses share the single decoded AudioBuffer
        // with zero giant JS Float32Array clones and run 100% on the native audio thread.
        newTracks = [
          {
            id: `stem_voc_${stamp}`,
            name: `${baseName} · Vocals (Stem)`,
            buffer: trk.buffer,
            offsetSec: trk.offsetSec,
            gainDb: 1.0,
            pan: 0,
            muted: false,
            solo: false,
            rate: trk.rate,
            viewMode: 'waveform',
            effects: createDefaultTrackEffects(),
            stemIsolation: { role: 'vocals', profile: plan.profile },
          },
          {
            id: `stem_drm_${stamp}`,
            name: `${baseName} · Drums (Stem)`,
            buffer: trk.buffer,
            offsetSec: trk.offsetSec,
            gainDb: 1.5,
            pan: 0,
            muted: false,
            solo: false,
            rate: trk.rate,
            viewMode: 'waveform',
            effects: createDefaultTrackEffects(),
            stemIsolation: { role: 'drums', profile: plan.profile },
          },
          {
            id: `stem_bas_${stamp}`,
            name: `${baseName} · Bass (Stem)`,
            buffer: trk.buffer,
            offsetSec: trk.offsetSec,
            gainDb: 2.0,
            pan: 0,
            muted: false,
            solo: false,
            rate: trk.rate,
            viewMode: 'waveform',
            effects: createDefaultTrackEffects(),
            stemIsolation: { role: 'bass', profile: plan.profile },
          },
          {
            id: `stem_oth_${stamp}`,
            name: `${baseName} · Other / Synths (Stem)`,
            buffer: trk.buffer,
            offsetSec: trk.offsetSec,
            gainDb: 0,
            pan: 0,
            muted: false,
            solo: false,
            rate: trk.rate,
            viewMode: 'waveform',
            effects: createDefaultTrackEffects(),
            stemIsolation: { role: 'other', profile: plan.profile },
          },
        ];
        summaryLabel = `⚡ Split "${baseName}" into 4 live stems in ${(plan.durationMs / 1000).toFixed(2)}s (${plan.engineLabel} · source track muted)!`;
      }

      // Auto-mute source track so split stems play cleanly without doubling
      setTracks((prev) => [
        ...prev.map((t) => (t.id === trk.id ? { ...t, muted: true } : t)),
        ...newTracks,
      ]);
      setSelectedTrackId(newTracks[0].id);
      setStatusMsg(summaryLabel);
      setShowStemSplitterModal(false);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatusMsg('Stem separation cancelled.');
      } else {
        setStatusMsg(err instanceof Error ? err.message : 'Stem separation failed.');
      }
    } finally {
      if (stemAbortRef.current === controller) {
        stemAbortRef.current = null;
      }
      setIsSplittingStems(false);
      setStemProgress(null);
    }
  };


  const [playbackAnalyser, setPlaybackAnalyser] = useState<AnalyserNode | null>(null);
  const [recordAnalyser, setRecordAnalyser] = useState<AnalyserNode | null>(null);
  const [playTiming, setPlayTiming] = useState<{ startWallMs: number; startSec: number }>({
    startWallMs: 0,
    startSec: 0,
  });
  const [recStartWallMs, setRecStartWallMs] = useState<number>(0);
  const [statusMsg, setStatusMsg] = useState<string>(
    'Wavacity Web DAW ready — load an audio file, generate a stem, or record mic to start editing.'
  );

  // Refs for real-time playback, drag tracking, and file picking
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const activeEffectChainsRef = useRef<Record<string, TrackEffectChainInstance>>({});
  const activeGainNodesRef = useRef<Record<string, GainNode>>({});
  const activePanNodesRef = useRef<Record<string, StereoPannerNode>>({});
  const playbackTimerRef = useRef<number | null>(null);
  const playStartWallRef = useRef<number>(0);
  const playOffsetRef = useRef<number>(0);
  const dawAnalyserRef = useRef<AnalyserNode | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const targetUploadTrackRef = useRef<string>('trk_1');
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const timelineWrapRef = useRef<HTMLDivElement | null>(null);
  const effectRackRef = useRef<HTMLDivElement | null>(null);
  const canvasRefs = useRef<Record<string, HTMLCanvasElement | null>>({});

  // Pointer drag tracking on timeline
  const dragStateRef = useRef<{
    active: boolean;
    trackId: string;
    startX: number;
    anchorSec: number;
    origOffsetSec: number;
  } | null>(null);

  const projectDurationSec = Math.max(
    10,
    ...tracks.map((t) => (t.buffer ? t.offsetSec + t.buffer.duration / Math.max(0.25, t.rate) : 0))
  );
  const timelineWidthPx = Math.max(680, Math.round((projectDurationSec + 2) * pxPerSec));
  // Keep physical canvas backing store well under Firefox's 32,767px limit
  const canvasWidthPx = Math.min(16000, timelineWidthPx);

  const selectedTrack = tracks.find((t) => t.id === selectedTrackId) || tracks[0];

  const snapTime = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, sec);
      if (snapMode === '0.1s') return Math.round(clamped * 10) / 10;
      if (snapMode === '0.5s') return Math.round(clamped * 2) / 2;
      return clamped;
    },
    [snapMode]
  );

  const pushUndoSnapshot = useCallback(
    (currentTracks: DawTrack[], currentSelectedId: string) => {
      // DSP operations always create new AudioBuffers rather than mutating existing ones,
      // so keeping immutable buffer references avoids massive synchronous clones.
      const cloned = currentTracks.map((t) => ({
        ...t,
        effects: cloneTrackEffects(t.effects),
      }));
      setUndoStack((prev) => [...prev.slice(-19), { tracks: cloned, selectedTrackId: currentSelectedId }]);
      setRedoStack([]);
    },
    []
  );

  // Close dropdown menus when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Stop playback helper
  const stopPlayback = useCallback((resetCursor = false) => {
    if (playbackTimerRef.current) {
      window.clearInterval(playbackTimerRef.current);
      playbackTimerRef.current = null;
    }
    activeSourcesRef.current.forEach((src) => {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Already stopped
      }
    });
    activeSourcesRef.current = [];
    Object.values(activeGainNodesRef.current).forEach((gn) => {
      try {
        gn.disconnect();
      } catch {
        // Ignore already disconnected node
      }
    });
    activeGainNodesRef.current = {};
    Object.values(activePanNodesRef.current).forEach((pn) => {
      try {
        pn.disconnect();
      } catch {
        // Ignore already disconnected node
      }
    });
    activePanNodesRef.current = {};
    Object.values(activeEffectChainsRef.current).forEach((chain) => {
      chain.disconnect();
    });
    activeEffectChainsRef.current = {};
    setIsPlaying(false);
    setIsPaused(false);
    setMeterLevelPct(0);
    setMeterPeakDb(-60);
    setCompReductionDb(0);
    if (resetCursor) {
      setPlayheadSec(selectionStart);
    }
  }, [selectionStart]);

  useEffect(() => {
    return () => {
      stopPlayback(false);
      micSourceRef.current?.disconnect();
      micSourceRef.current = null;
    };
  }, [stopPlayback]);

  // Real-time Gain, Pan, Mute/Solo & Effect Rack parameter modulation during playback
  useEffect(() => {
    if (!isPlaying) return;
    const ctx = getAudioContext();
    const anySolo = tracks.some((t) => t.solo);
    tracks.forEach((track) => {
      const gainNode = activeGainNodesRef.current[track.id];
      if (gainNode) {
        const isAudible = !track.muted && (!anySolo || track.solo);
        const targetGain = isAudible ? Math.pow(10, track.gainDb / 20) : 0;
        gainNode.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.015);
      }
      const panNode = activePanNodesRef.current[track.id];
      if (panNode) {
        const clampedPan = Math.max(-1, Math.min(1, track.pan));
        panNode.pan.setTargetAtTime(clampedPan, ctx.currentTime, 0.015);
      }
      const chain = activeEffectChainsRef.current[track.id];
      if (chain) {
        updateTrackEffectChain(ctx, chain, track.effects);
      }
    });
  }, [tracks, isPlaying]);

  // Live L/R Output dB Meter & Compressor Gain Reduction loop while playing
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const freqBins = new Uint8Array(64);
    const updateMeter = () => {
      const analyser = getStudioAnalyser();
      if (analyser) {
        analyser.getByteTimeDomainData(freqBins);
        let maxAmp = 0;
        for (let i = 0; i < freqBins.length; i++) {
          const sample = Math.abs((freqBins[i] - 128) / 128);
          if (sample > maxAmp) maxAmp = sample;
        }
        const pct = Math.min(100, Math.round(maxAmp * 115));
        const db = maxAmp > 0.001 ? Math.max(-54, Math.round(20 * Math.log10(maxAmp))) : -60;
        setMeterLevelPct(pct);
        setMeterPeakDb(db);
      }
      const activeChain = activeEffectChainsRef.current[selectedTrackId];
      if (activeChain) {
        setCompReductionDb(activeChain.compressorNode.reduction || 0);
      } else {
        setCompReductionDb(0);
      }
      rafId = requestAnimationFrame(updateMeter);
    };
    rafId = requestAnimationFrame(updateMeter);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, selectedTrackId]);

  // Render waveforms & spectrograms per track from WebWorker shared-buffer surfaces
  useEffect(() => {
    let cancelled = false;

    tracks.forEach((track) => {
      const canvas = canvasRefs.current[track.id];
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      const xScale = w / Math.max(1, timelineWidthPx);
      ctx.clearRect(0, 0, w, h);

      // Lane background
      const isSelectedTrack = track.id === selectedTrackId;
      ctx.fillStyle = isSelectedTrack ? '#0E1218' : '#0B0D10';
      ctx.fillRect(0, 0, w, h);

      // Subtle vertical time grid lines every 1s (adaptive step for long projects)
      const gridStepSec = pxPerSec < 25 ? 4 : pxPerSec < 50 ? 2 : 1;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
      ctx.lineWidth = 1;
      for (let s = gridStepSec; s * pxPerSec * xScale < w; s += gridStepSec) {
        const gx = Math.round(s * pxPerSec * xScale) + 0.5;
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }

      // Zero crossing center line
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();

      if (track.buffer) {
        const clipStartX = Math.max(0, Math.round(track.offsetSec * pxPerSec * xScale));
        const clipDurationSec = track.buffer.duration / Math.max(0.25, track.rate);
        const clipWidthPx = Math.max(4, Math.round(clipDurationSec * pxPerSec * xScale));

        // Clip region subtle backdrop
        ctx.fillStyle = track.muted ? 'rgba(71, 85, 105, 0.12)' : 'rgba(56, 189, 248, 0.06)';
        ctx.fillRect(clipStartX, 2, clipWidthPx, h - 4);
        ctx.strokeStyle = isSelectedTrack ? 'rgba(245, 158, 11, 0.45)' : 'rgba(56, 189, 248, 0.25)';
        ctx.strokeRect(clipStartX + 0.5, 2.5, Math.max(2, clipWidthPx - 1), h - 5);

        const targetBuckets = Math.min(4096, Math.max(256, clipWidthPx));
        const kind = track.stemIsolation?.role || 'full';
        const needsSpec = track.viewMode === 'spectrogram';
        const workerSurface = getCachedTrackRenderSurface(
          track.buffer,
          targetBuckets,
          kind,
          needsSpec
        );

        if (!workerSurface) {
          void requestTrackRenderSurface(track.buffer, targetBuckets, kind, needsSpec).then(() => {
            if (!cancelled) {
              setRenderSurfaceTick((t) => t + 1);
            }
          });
        }

        if (needsSpec) {
          if (workerSurface && workerSurface.specCols > 0) {
            const cols = workerSurface.specCols;
            const bands = workerSurface.specBands;
            const bandH = h / bands;
            const drawCols = Math.min(clipWidthPx, Math.max(0, w - clipStartX));
            const colPx = Math.max(2, drawCols / cols);
            for (let c = 0; c < cols; c++) {
              const xPos = clipStartX + (c / cols) * clipWidthPx;
              if (xPos >= w) break;
              const baseOffset = c * bands;
              for (let b = 0; b < bands; b++) {
                const energy = workerSurface.specEnergies[baseOffset + b];
                if (energy < 0.04) continue;
                const hue = Math.round(220 - energy * 185);
                ctx.fillStyle = `hsla(${hue}, 90%, ${Math.round(28 + energy * 38)}%, ${0.35 + energy * 0.65})`;
                ctx.fillRect(xPos, h - (b + 1) * bandH, colPx + 0.5, bandH - 0.5);
              }
            }
          } else {
            ctx.fillStyle = '#64748B';
            ctx.font = '10px JetBrains Mono, monospace';
            ctx.fillText('Rendering spectrogram in WebWorker...', clipStartX + 10, h / 2 - 6);
          }
        } else {
          // Dual-layer Waveform rendered from shared-buffer worker surface (or instant preview mipmap)
          const mipmap =
            workerSurface ||
            getAudioBufferMipmap(track.buffer, 256, track.stemIsolation?.role);
          const yMid = h / 2;
          const gainLin = Math.pow(10, track.gainDb / 20);
          const drawCols = Math.min(clipWidthPx, Math.max(0, w - clipStartX));

          // Outer Peak envelope
          ctx.strokeStyle = track.muted ? '#475569' : '#38BDF8';
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let x = 0; x < drawCols; x++) {
            const b = Math.min(
              mipmap.buckets - 1,
              Math.floor((x / Math.max(1, clipWidthPx)) * mipmap.buckets)
            );
            const yTop = yMid - Math.min(1, mipmap.maxs[b] * gainLin) * (h * 0.44);
            const yBot = yMid - Math.max(-1, mipmap.mins[b] * gainLin) * (h * 0.44);
            ctx.moveTo(clipStartX + x + 0.5, yTop);
            ctx.lineTo(clipStartX + x + 0.5, yBot);
          }
          ctx.stroke();

          // Inner RMS highlight envelope
          ctx.strokeStyle = track.muted ? '#64748B' : '#F59E0B';
          ctx.beginPath();
          for (let x = 0; x < drawCols; x++) {
            const b = Math.min(
              mipmap.buckets - 1,
              Math.floor((x / Math.max(1, clipWidthPx)) * mipmap.buckets)
            );
            const amp = Math.min(1, mipmap.rms[b] * gainLin) * (h * 0.44);
            ctx.moveTo(clipStartX + x + 0.5, yMid - amp);
            ctx.lineTo(clipStartX + x + 0.5, yMid + amp);
          }
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = '#475569';
        ctx.font = '11px JetBrains Mono, monospace';
        ctx.fillText('Empty Track — Load Audio, Generate Tone/Loop, or Record', 14, h / 2 - 8);
      }

      // Highlight active time range selection across track
      if (selectionEnd > selectionStart) {
        const sx = Math.round(selectionStart * pxPerSec * xScale);
        const ex = Math.round(selectionEnd * pxPerSec * xScale);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.2)';
        ctx.fillRect(sx, 0, Math.max(2, ex - sx), h);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.8)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sx + 0.5, 0);
        ctx.lineTo(sx + 0.5, h);
        ctx.moveTo(ex + 0.5, 0);
        ctx.lineTo(ex + 0.5, h);
        ctx.stroke();
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    tracks,
    selectedTrackId,
    pxPerSec,
    timelineWidthPx,
    canvasWidthPx,
    selectionStart,
    selectionEnd,
    renderSurfaceTick,
  ]);

  // Transport Play / Pause
  const handlePlay = useCallback(
    (forceLoop = false) => {
      if (isPlaying) {
        stopPlayback(false);
        setIsPaused(true);
        return;
      }

      const anySolo = tracks.some((t) => t.solo);
      const playable = tracks.filter((t) => t.buffer && !t.muted && (!anySolo || t.solo));
      if (playable.length === 0) {
        setStatusMsg('Load, generate, or unmute at least one audio track before playing.');
        return;
      }

      const ctx = getAudioContext();
      const masterDest = getStudioMasterNode(ctx);
      if (!dawAnalyserRef.current || dawAnalyserRef.current.context !== ctx) {
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.65;
        analyser.connect(masterDest);
        dawAnalyserRef.current = analyser;
      }
      setPlaybackAnalyser(dawAnalyserRef.current);

      const hasSelection = selectionEnd - selectionStart > 0.05;
      const startAt = hasSelection ? selectionStart : playheadSec >= projectDurationSec - 0.1 ? 0 : playheadSec;
      const stopAt = hasSelection ? selectionEnd : projectDurationSec;
      const shouldLoop = (forceLoop || loopSelection) && hasSelection;

      const sources: AudioBufferSourceNode[] = [];
      const effectChains: Record<string, TrackEffectChainInstance> = {};
      const gainNodes: Record<string, GainNode> = {};
      const panNodes: Record<string, StereoPannerNode> = {};
      const baseAudioTime = ctx.currentTime + 0.03;

      // Instantiate nodes for all buffered tracks so Mute/Solo/Gain/Pan changes work live mid-playback
      tracks
        .filter((t) => Boolean(t.buffer))
        .forEach((track) => {
          if (!track.buffer) return;
          const trackDur = track.buffer.duration / Math.max(0.25, track.rate);
          const clipStart = track.offsetSec;
          const clipEnd = track.offsetSec + trackDur;

          if (clipEnd <= startAt || clipStart >= stopAt) return;

          const src = ctx.createBufferSource();
          src.buffer = track.buffer;
          src.playbackRate.value = track.rate;

          const isAudible = !track.muted && (!anySolo || track.solo);
          const gainNode = ctx.createGain();
          gainNode.gain.value = isAudible ? Math.pow(10, track.gainDb / 20) : 0;
          gainNodes[track.id] = gainNode;

          const panNode = ctx.createStereoPanner();
          panNode.pan.value = Math.max(-1, Math.min(1, track.pan));
          panNodes[track.id] = panNode;

          const chain = createTrackEffectChain(ctx, track.effects);
          effectChains[track.id] = chain;

          if (track.stemIsolation) {
            connectStemIsolationGraph(ctx, src, track.stemIsolation, gainNode);
          } else {
            src.connect(gainNode);
          }
          gainNode.connect(panNode);
          panNode.connect(chain.input);
          chain.output.connect(dawAnalyserRef.current!);

          const delayFromPlayStart = Math.max(0, clipStart - startAt);
          const offsetInsideClipSec = Math.max(0, (startAt - clipStart) * track.rate);
          const maxPlayDur = Math.max(0.02, stopAt - Math.max(startAt, clipStart));

          src.start(baseAudioTime + delayFromPlayStart, offsetInsideClipSec, maxPlayDur * track.rate);
          sources.push(src);
        });

      activeEffectChainsRef.current = effectChains;
      activeGainNodesRef.current = gainNodes;
      activePanNodesRef.current = panNodes;

      if (sources.length === 0) {
        setStatusMsg('No audio overlaps the current cursor or selection range.');
        return;
      }

      activeSourcesRef.current = sources;
      playStartWallRef.current = performance.now();
      playOffsetRef.current = startAt;
      setPlayTiming({ startWallMs: playStartWallRef.current, startSec: startAt });
      setIsPlaying(true);
      setIsPaused(false);

      playbackTimerRef.current = window.setInterval(() => {
        const elapsed = (performance.now() - playStartWallRef.current) / 1000;
        const currentPos = playOffsetRef.current + elapsed;
        if (currentPos >= stopAt) {
          if (shouldLoop) {
            stopPlayback(false);
            window.setTimeout(() => handlePlay(true), 25);
          } else {
            stopPlayback(false);
            setPlayheadSec(startAt);
          }
        } else {
          setPlayheadSec(currentPos);
        }
      }, 30);
    },
    [isPlaying, tracks, selectionStart, selectionEnd, playheadSec, projectDurationSec, loopSelection, stopPlayback]
  );

  const shortcutActionsRef = useRef<{
    isPlaying: boolean;
    stopPlayback: (resetCursor?: boolean) => void;
    handlePlay: (forceLoop?: boolean) => void;
    handleToggleRecord: () => void;
    handleDeleteSelection: () => void;
    handleUndo: () => void;
    handleRedo: () => void;
    handleCopy: () => void;
    handleCut: () => void;
    handlePaste: () => void;
    handleSilenceSelection: () => void;
    handleTrimToSelection: () => void;
    selectAllTimeline: () => void;
    jumpToStart: () => void;
    jumpToEnd: () => void;
    toggleLoop: () => void;
    zoomIn: () => void;
    zoomOut: () => void;
    setTool: (mode: ToolMode) => void;
    closeOverlays: () => void;
  }>(null!);

  // Undo & Redo
  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prevSnap = undoStack[undoStack.length - 1];
    setRedoStack((r) => [
      ...r,
      {
        tracks: tracks.map((t) => ({
          ...t,
          effects: cloneTrackEffects(t.effects),
        })),
        selectedTrackId,
      },
    ]);
    setTracks(prevSnap.tracks);
    setSelectedTrackId(prevSnap.selectedTrackId);
    setUndoStack((u) => u.slice(0, -1));
    setStatusMsg('Undid last DAW edit.');
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const nextSnap = redoStack[redoStack.length - 1];
    setUndoStack((u) => [
      ...u,
      {
        tracks: tracks.map((t) => ({
          ...t,
          effects: cloneTrackEffects(t.effects),
        })),
        selectedTrackId,
      },
    ]);
    setTracks(nextSnap.tracks);
    setSelectedTrackId(nextSnap.selectedTrackId);
    setRedoStack((r) => r.slice(0, -1));
    setStatusMsg('Redid DAW edit.');
  };

  const handleUpdateTrackEffects = useCallback(
    (trackId: string, updater: (prev: TrackEffectsState) => TrackEffectsState) => {
      setTracks((prev) =>
        prev.map((t) =>
          t.id === trackId ? { ...t, effects: updater(t.effects) } : t
        )
      );
    },
    []
  );

  const ensureMaterializedStemBuffer = async (
    track: DawTrack,
    options: {
      opLabel?: string;
      percentBase?: number;
      percentSpan?: number;
      signal?: AbortSignal;
      manageGlobalProgress?: boolean;
    } = {}
  ): Promise<AudioBuffer | null> => {
    if (!track.buffer) return null;
    if (!track.stemIsolation) return track.buffer;
    const base = options.percentBase ?? 8;
    const span = options.percentSpan ?? 88;
    if (options.manageGlobalProgress) {
      setLongOpProgress({
        label: options.opLabel || `Materializing ${track.name}`,
        stage: `Streaming ${track.stemIsolation.role} chunks...`,
        percent: base,
        cancellable: Boolean(options.signal),
      });
    }
    try {
      return await renderStemIsolationStreamed(track.buffer, track.stemIsolation, {
        chunkDurationSec: 6,
        signal: options.signal,
        onChunk: (cp) => {
          setLongOpProgress({
            label: options.opLabel || `Materializing ${track.name}`,
            stage: `Streaming ${cp.role} chunk ${cp.chunkIndex}/${cp.totalChunks} (${cp.processedSec.toFixed(1)}s / ${cp.totalSec.toFixed(1)}s)`,
            percent: Math.min(99, Math.round(base + (cp.percent / 100) * span)),
            chunkInfo: `${cp.chunkIndex}/${cp.totalChunks}`,
            cancellable: Boolean(options.signal),
          });
        },
      });
    } finally {
      if (options.manageGlobalProgress) {
        setLongOpProgress(null);
      }
    }
  };

  const handleBakeTrackEffects = async (trackId: string) => {
    const trk = tracks.find((t) => t.id === trackId);
    if (!trk || !trk.buffer) {
      setStatusMsg('Load or record audio on this track before baking the Effect Rack.');
      return;
    }
    longOpAbortRef.current?.abort();
    const controller = new AbortController();
    longOpAbortRef.current = controller;

    setBakingEffects(true);
    setLongOpProgress({
      label: `Bake DSP · ${trk.name}`,
      stage: trk.stemIsolation ? 'Streaming stem chunks...' : 'Preparing FX bake graph...',
      percent: 12,
      cancellable: true,
    });
    try {
      pushUndoSnapshot(tracks, selectedTrackId);
      const baseBuf =
        (await ensureMaterializedStemBuffer(trk, {
          opLabel: `Bake DSP · ${trk.name}`,
          percentBase: 10,
          percentSpan: 45,
          signal: controller.signal,
        })) || trk.buffer;
      setLongOpProgress({
        label: `Bake DSP · ${trk.name}`,
        stage: 'Rendering Effect Rack chain into clip...',
        percent: 68,
        cancellable: false,
      });
      const baked = await bakeEffectRackIntoBuffer(baseBuf, trk.effects);
      setLongOpProgress({
        label: `Bake DSP · ${trk.name}`,
        stage: 'Committing baked buffer...',
        percent: 100,
      });
      setTracks((prev) =>
        prev.map((t) =>
          t.id === trackId
            ? {
                ...t,
                buffer: baked,
                stemIsolation: undefined,
                effects: createDefaultTrackEffects(),
              }
            : t
        )
      );
      setStatusMsg(`Baked real-time Effect Rack DSP directly into "${trk.name}".`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatusMsg('Effect bake cancelled.');
      } else {
        setStatusMsg(err instanceof Error ? err.message : 'Failed to bake track effects.');
      }
    } finally {
      if (longOpAbortRef.current === controller) {
        longOpAbortRef.current = null;
      }
      setBakingEffects(false);
      setLongOpProgress(null);
    }
  };

  // Resolve active edit window in track-local seconds
  const getLocalEditBounds = (track: DawTrack): [number, number] | null => {
    if (!track.buffer) return null;
    const dur = track.buffer.duration;
    if (selectionEnd - selectionStart > 0.03) {
      const localStart = Math.max(0, (selectionStart - track.offsetSec) * track.rate);
      const localEnd = Math.min(dur, (selectionEnd - track.offsetSec) * track.rate);
      if (localEnd - localStart > 0.02) return [localStart, localEnd];
      return null;
    }
    return [0, dur];
  };

  // Apply Edit / Effect operations onto selectedTrack
  const runTrackOperation = async (
    label: string,
    op: (track: DawTrack, startSec: number, endSec: number, ctx: AudioContext) => Promise<AudioBuffer | null> | AudioBuffer | null
  ) => {
    if (!selectedTrack || !selectedTrack.buffer) {
      setStatusMsg('Select a track with loaded audio before running this operation.');
      return;
    }
    const bounds = getLocalEditBounds(selectedTrack);
    if (!bounds) {
      setStatusMsg('Selection range does not overlap the selected track clip.');
      return;
    }
    const ctx = getAudioContext();
    pushUndoSnapshot(tracks, selectedTrackId);
    const effectiveBuffer = (await ensureMaterializedStemBuffer(selectedTrack)) || selectedTrack.buffer;
    const workingTrack: DawTrack = {
      ...selectedTrack,
      buffer: effectiveBuffer,
      stemIsolation: undefined,
    };
    const updatedBuf = await op(workingTrack, bounds[0], bounds[1], ctx);
    setTracks((prev) =>
      prev.map((t) =>
        t.id === selectedTrack.id
          ? { ...t, buffer: updatedBuf, stemIsolation: undefined }
          : t
      )
    );
    setStatusMsg(`${label} applied to ${selectedTrack.name}.`);
  };

  const handleCopy = () => {
    if (!selectedTrack?.buffer) {
      setStatusMsg('No audio in selected track to copy.');
      return;
    }
    const bounds = getLocalEditBounds(selectedTrack);
    if (!bounds) {
      setStatusMsg('Select an overlapping region first.');
      return;
    }
    const ctx = getAudioContext();
    setClipboardBuffer(extractBufferRange(ctx, selectedTrack.buffer, bounds[0], bounds[1]));
    setStatusMsg(`Copied ${(bounds[1] - bounds[0]).toFixed(2)}s to DAW clipboard.`);
  };

  const handleCut = async () => {
    if (!selectedTrack?.buffer) return;
    const bounds = getLocalEditBounds(selectedTrack);
    if (!bounds) {
      setStatusMsg('Select a region to cut.');
      return;
    }
    const ctx = getAudioContext();
    setClipboardBuffer(extractBufferRange(ctx, selectedTrack.buffer, bounds[0], bounds[1]));
    await runTrackOperation('Cut Selection', (trk, s0, s1, c) =>
      deleteBufferRange(c, trk.buffer!, s0, s1)
    );
    setSelectionEnd(selectionStart);
  };

  const handlePaste = () => {
    if (!clipboardBuffer || !selectedTrack) {
      setStatusMsg('Clipboard is empty — Copy or Cut a selection first.');
      return;
    }
    const ctx = getAudioContext();
    pushUndoSnapshot(tracks, selectedTrackId);
    const localCursor = Math.max(0, (playheadSec - selectedTrack.offsetSec) * selectedTrack.rate);
    const pasted = insertBufferAtSec(ctx, selectedTrack.buffer, clipboardBuffer, localCursor);
    setTracks((prev) =>
      prev.map((t) => (t.id === selectedTrack.id ? { ...t, buffer: pasted } : t))
    );
    setStatusMsg(`Pasted ${clipboardBuffer.duration.toFixed(2)}s at ${formatTimecode(playheadSec)}.`);
  };

  const handleDeleteSelection = async () => {
    if (selectionEnd - selectionStart <= 0.02) {
      setStatusMsg('Drag across a waveform to highlight a region first, then press Del to delete it.');
      return;
    }
    await runTrackOperation('Delete Selection', (trk, s0, s1, c) =>
      deleteBufferRange(c, trk.buffer!, s0, s1)
    );
    setSelectionEnd(selectionStart);
  };

  const handleTrimToSelection = () => {
    if (selectionEnd - selectionStart <= 0.03) {
      setStatusMsg('Drag across a waveform to highlight the range you want to keep before trimming.');
      return;
    }
    runTrackOperation('Trim Outside Selection', (trk, s0, s1, c) => {
      setSelectionStart(trk.offsetSec);
      setSelectionEnd(trk.offsetSec + (s1 - s0) / trk.rate);
      return trimBufferToRange(c, trk.buffer!, s0, s1);
    });
  };

  const handleSilenceSelection = () =>
    runTrackOperation('Silence Selection', (trk, s0, s1, c) =>
      silenceBufferRange(c, trk.buffer!, s0, s1)
    );

  // Add / Duplicate / Remove / Mixdown Tracks
  const handleAddEmptyTrack = () => {
    pushUndoSnapshot(tracks, selectedTrackId);
    const newId = `trk_${Date.now()}`;
    setTracks((prev) => [
      ...prev,
      {
        id: newId,
        name: `Track ${prev.length + 1} · Audio`,
        buffer: null,
        offsetSec: 0,
        gainDb: 0,
        pan: 0,
        muted: false,
        solo: false,
        rate: 1.0,
        viewMode: 'waveform',
        effects: createDefaultTrackEffects(),
      },
    ]);
    setSelectedTrackId(newId);
    setStatusMsg('Added new stereo audio track.');
  };

  const handleDuplicateSelectedTrack = () => {
    if (!selectedTrack) return;
    pushUndoSnapshot(tracks, selectedTrackId);
    const ctx = getAudioContext();
    const newId = `trk_${Date.now()}`;
    setTracks((prev) => [
      ...prev,
      {
        ...selectedTrack,
        id: newId,
        name: `${selectedTrack.name} (Copy)`,
        buffer: selectedTrack.buffer ? cloneAudioBuffer(ctx, selectedTrack.buffer) : null,
        effects: cloneTrackEffects(selectedTrack.effects),
      },
    ]);
    setSelectedTrackId(newId);
    setStatusMsg(`Duplicated "${selectedTrack.name}".`);
  };

  const handleRemoveTrack = (id: string) => {
    if (tracks.length <= 1) {
      pushUndoSnapshot(tracks, selectedTrackId);
      setTracks((prev) =>
        prev.map((t) => (t.id === id ? { ...t, buffer: null, offsetSec: 0 } : t))
      );
      setStatusMsg('Cleared track audio.');
      return;
    }
    pushUndoSnapshot(tracks, selectedTrackId);
    const remaining = tracks.filter((t) => t.id !== id);
    setTracks(remaining);
    if (selectedTrackId === id && remaining[0]) {
      setSelectedTrackId(remaining[0].id);
    }
  };

  const handleMixAndRenderTrack = async () => {
    setLongOpProgress({
      label: 'Mix & Render',
      stage: 'Summing active tracks in offline DSP graph...',
      percent: 32,
    });
    try {
      const rendered = await mixdownMultitrackToBuffer(tracks, projectRate);
      if (!rendered) {
        setStatusMsg('Load at least one unmuted track before running Mix & Render.');
        return;
      }
      setLongOpProgress({
        label: 'Mix & Render',
        stage: 'Attaching rendered Mixdown Track...',
        percent: 95,
      });
      pushUndoSnapshot(tracks, selectedTrackId);
      const newId = `trk_${Date.now()}`;
      setTracks((prev) => [
        ...prev,
        {
          id: newId,
          name: `Mixdown Track (${prev.length + 1})`,
          buffer: rendered,
          offsetSec: 0,
          gainDb: 0,
          pan: 0,
          muted: false,
          solo: false,
          rate: 1.0,
          viewMode: 'waveform',
          effects: createDefaultTrackEffects(),
        },
      ]);
      setSelectedTrackId(newId);
      setStatusMsg('Rendered active tracks into a new stereo Mixdown Track.');
    } finally {
      setLongOpProgress(null);
    }
  };

  // File Import & Demo / Generate Clips (Chunked Stream Read)
  const handleFileChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    longOpAbortRef.current?.abort();
    const controller = new AbortController();
    longOpAbortRef.current = controller;

    setLongOpProgress({
      label: `Importing ${file.name}`,
      stage: 'Streaming audio binary chunks...',
      percent: 6,
      cancellable: true,
    });
    try {
      const ab = await readFileAsArrayBufferStreamed(
        file,
        (fp) => {
          setLongOpProgress({
            label: `Importing ${file.name}`,
            stage: fp.stage,
            percent: Math.max(6, Math.min(72, Math.round(fp.percent * 0.72))),
            chunkInfo: `${fp.chunkIndex}/${fp.totalChunks}`,
            cancellable: true,
          });
        },
        controller.signal
      );
      setLongOpProgress({
        label: `Importing ${file.name}`,
        stage: 'Decoding audio into DAW track...',
        percent: 84,
      });
      const ctx = getAudioContext();
      const decoded = await ctx.decodeAudioData(ab);
      pushUndoSnapshot(tracks, selectedTrackId);
      const targetId = targetUploadTrackRef.current || selectedTrackId;
      setTracks((prev) =>
        prev.map((t) => (t.id === targetId ? { ...t, buffer: decoded, name: file.name } : t))
      );
      setStatusMsg(`Imported "${file.name}" (${decoded.duration.toFixed(2)}s).`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatusMsg('Audio import cancelled.');
      } else {
        setStatusMsg('Unable to decode audio file. Choose a valid .wav, .mp3, .ogg, or .m4a file.');
      }
    } finally {
      if (longOpAbortRef.current === controller) {
        longOpAbortRef.current = null;
      }
      setLongOpProgress(null);
    }
  };

  const handleLoadDemoStem = async (style: 'afro' | 'house' | 'trap') => {
    const buf = await renderGrooveBuffer(style, style === 'afro' ? 112 : style === 'house' ? 124 : 140, 4);
    pushUndoSnapshot(tracks, selectedTrackId);
    const targetId = selectedTrack?.id || tracks[0].id;
    setTracks((prev) =>
      prev.map((t) =>
        t.id === targetId
          ? { ...t, buffer: buf, offsetSec: 0, name: `Demo Stem · ${style.toUpperCase()}` }
          : t
      )
    );
    setStatusMsg(`Loaded ${style.toUpperCase()} groove stem onto ${selectedTrack?.name}.`);
  };

  const handleGenerateAudio = (kind: 'sine' | 'chirp' | 'noise' | 'silence') => {
    const ctx = getAudioContext();
    const buf = generateSynthesizedClip(ctx, kind, 2.5, 440, 0.55);
    pushUndoSnapshot(tracks, selectedTrackId);
    const targetId = selectedTrack?.id || tracks[0].id;
    setTracks((prev) =>
      prev.map((t) =>
        t.id === targetId
          ? {
              ...t,
              buffer: buf,
              offsetSec: playheadSec,
              name: `Generated ${kind.toUpperCase()}`,
            }
          : t
      )
    );
    setStatusMsg(`Generated 2.5s ${kind} clip onto ${selectedTrack?.name}.`);
  };

  const handleInsertMemeSfx = async (padId: DrumPadId, label: string) => {
    const offline = new OfflineAudioContext(2, Math.floor(projectRate * 1.2), projectRate);
    triggerSynthPad(offline, offline.destination, padId, 0.02, 0.95);
    const rendered = await offline.startRendering();
    pushUndoSnapshot(tracks, selectedTrackId);
    const targetId = selectedTrack?.id || tracks[0].id;
    setTracks((prev) =>
      prev.map((t) =>
        t.id === targetId ? { ...t, buffer: rendered, name: `SFX · ${label}` } : t
      )
    );
    const ctx = getAudioContext();
    triggerSynthPad(ctx, getStudioMasterNode(ctx), padId, ctx.currentTime, 0.75);
    setStatusMsg(`Inserted ${label} stinger onto ${selectedTrack?.name}.`);
  };

  // Record Microphone Directly Onto Selected Track
  const handleToggleRecord = async () => {
    if (isRecording) {
      mediaRecRef.current?.stop();
      setIsRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = getAudioContext();
      const micSource = ctx.createMediaStreamSource(stream);
      const micAnalyser = ctx.createAnalyser();
      micAnalyser.fftSize = 1024;
      micAnalyser.smoothingTimeConstant = 0.6;
      micSource.connect(micAnalyser);
      micSourceRef.current = micSource;
      setRecordAnalyser(micAnalyser);
      setRecStartWallMs(performance.now());

      const rec = new MediaRecorder(stream);
      recChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) recChunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        micSourceRef.current?.disconnect();
        micSourceRef.current = null;
        setRecordAnalyser(null);
        setRecStartWallMs(0);
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recChunksRef.current, { type: 'audio/webm' });
        const ab = await blob.arrayBuffer();
        const decodeCtx = getAudioContext();
        const decoded = await decodeCtx.decodeAudioData(ab);
        pushUndoSnapshot(tracks, selectedTrackId);
        const newId = `trk_rec_${Date.now()}`;

        let finalBuffer = decoded;
        let finalOffset = playheadSec;
        let trackLabel = `Recorded Vocal Take (${decoded.duration.toFixed(1)}s)`;

        if (autoPolishOnRecord) {
          try {
            const polishResult = await runVocalMasteringPipeline(
              decodeCtx,
              decoded,
              playheadSec,
              {
                ...vocalPolishSettings,
                bpm: vocalPolishSettings.bpm || exportBpm || 112,
              }
            );
            finalBuffer = polishResult.processedBuffer;
            finalOffset = polishResult.newOffsetSec;
            trackLabel = `Remix Vocal Take (Polished · ${vocalPolishSettings.scale})`;
            setStatusMsg(`✨ Auto-Polished Take: ${polishResult.summary}`);
          } catch {
            setStatusMsg(`Recorded ${decoded.duration.toFixed(2)}s take at ${formatTimecode(playheadSec)}.`);
          }
        } else {
          setStatusMsg(`Recorded ${decoded.duration.toFixed(2)}s take. Click "✨ Polish" to clean, tune & beat-align.`);
        }

        setTracks((prev) => [
          ...prev,
          {
            id: newId,
            name: trackLabel,
            buffer: finalBuffer,
            offsetSec: finalOffset,
            gainDb: 0,
            pan: 0,
            muted: false,
            solo: false,
            rate: 1.0,
            viewMode: 'waveform',
            effects: createDefaultTrackEffects(),
          },
        ]);
        setSelectedTrackId(newId);
        setTargetVocalTrackId(newId);
      };
      mediaRecRef.current = rec;
      rec.start();
      setIsRecording(true);
      setStatusMsg(
        autoPolishOnRecord
          ? 'Recording vocal take... When you stop, it will automatically de-noise, de-mud hoarse bass, auto-tune, and align to beats!'
          : 'Recording microphone... Click Record or Stop when finished.'
      );
    } catch {
      micSourceRef.current?.disconnect();
      micSourceRef.current = null;
      setRecordAnalyser(null);
      setRecStartWallMs(0);
      setStatusMsg('Microphone permission denied. Import a vocal file via File > Open Audio instead.');
    }
  };

  const handleApplyVocalPolishToTrack = async (
    trackId?: string,
    customOptions?: Partial<VocalPolishOptions>
  ) => {
    const tId = trackId || targetVocalTrackId || selectedTrackId;
    const trk = tracks.find((t) => t.id === tId);
    if (!trk || !trk.buffer) {
      setStatusMsg('Select an audio track with loaded audio before running Vocal Polish.');
      return;
    }
    setIsPolishingVocal(true);
    setLongOpProgress({
      label: `Vocal Polish · ${trk.name}`,
      stage: 'De-noising, auto-tuning & aligning beats in worker...',
      percent: 38,
    });
    setStatusMsg('Processing vocal take: removing noise, de-mudding hoarse bass, auto-tuning and aligning beats...');
    try {
      const ctx = getAudioContext();
      pushUndoSnapshot(tracks, selectedTrackId);
      const effectiveOptions: VocalPolishOptions = {
        ...vocalPolishSettings,
        ...(customOptions || {}),
        bpm: customOptions?.bpm || vocalPolishSettings.bpm || exportBpm || 112,
      };
      const result = await runVocalMasteringPipeline(
        ctx,
        trk.buffer,
        trk.offsetSec,
        effectiveOptions
      );
      setLongOpProgress({
        label: `Vocal Polish · ${trk.name}`,
        stage: 'Updating vocal track clip...',
        percent: 96,
      });
      setTracks((prev) =>
        prev.map((t) =>
          t.id === trk.id
            ? {
                ...t,
                buffer: result.processedBuffer,
                offsetSec: result.newOffsetSec,
                name: t.name.includes('(Polished)') ? t.name : `${t.name} (Polished)`,
              }
            : t
        )
      );
      setStatusMsg(`✨ Vocal Polish applied to "${trk.name}": ${result.summary}`);
      setShowVocalPolishModal(false);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to apply vocal polish.');
    } finally {
      setIsPolishingVocal(false);
      setLongOpProgress(null);
    }
  };

  // WAV Export (offloaded to dawAudioWorker with chunked progress bar)
  const handleExportMasterWav = async () => {
    setRenderingWav(true);
    setLongOpProgress({
      label: 'Export Master WAV',
      stage: 'Mixing active multitrack stems & FX...',
      percent: 22,
    });
    try {
      const rendered = await mixdownMultitrackToBuffer(tracks, projectRate);
      if (!rendered) {
        setStatusMsg('Add audio to at least one unmuted track before exporting.');
        return;
      }
      setLongOpProgress({
        label: 'Export Master WAV',
        stage: 'Encoding 16-bit PCM WAV chunks in worker...',
        percent: 52,
      });
      const blob = await encodeAudioBufferToWavInWorker(rendered, (pct, cIdx, totalC) => {
        setLongOpProgress({
          label: 'Export Master WAV',
          stage: `Encoding PCM WAV chunk ${cIdx}/${totalC}...`,
          percent: Math.min(99, 50 + Math.round(pct * 0.49)),
          chunkInfo: `${cIdx}/${totalC}`,
        });
      });
      triggerBlobDownload(blob, 'wavacity-sounddeck-mix.wav');
      setStatusMsg('Exported lossless 16-bit PCM WAV mixdown.');
    } finally {
      setRenderingWav(false);
      setLongOpProgress(null);
    }
  };

  const handleExportSelectedWav = async () => {
    if (!selectedTrack?.buffer) {
      setStatusMsg('Selected track has no audio to export.');
      return;
    }
    longOpAbortRef.current?.abort();
    const controller = new AbortController();
    longOpAbortRef.current = controller;

    setRenderingWav(true);
    setLongOpProgress({
      label: `Export ${selectedTrack.name}`,
      stage: selectedTrack.stemIsolation
        ? 'Streaming isolated stem chunks...'
        : 'Preparing track PCM chunks...',
      percent: 14,
      cancellable: Boolean(selectedTrack.stemIsolation),
    });
    try {
      const materialized =
        (await ensureMaterializedStemBuffer(selectedTrack, {
          opLabel: `Export ${selectedTrack.name}`,
          percentBase: 10,
          percentSpan: 50,
          signal: controller.signal,
        })) || selectedTrack.buffer;
      const blob = await encodeAudioBufferToWavInWorker(materialized, (pct, cIdx, totalC) => {
        setLongOpProgress({
          label: `Export ${selectedTrack.name}`,
          stage: `Encoding WAV chunk ${cIdx}/${totalC}...`,
          percent: Math.min(99, 60 + Math.round(pct * 0.39)),
          chunkInfo: `${cIdx}/${totalC}`,
        });
      });
      const safeName = selectedTrack.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      triggerBlobDownload(blob, `${safeName || 'track'}.wav`);
      setStatusMsg(`Exported "${selectedTrack.name}" as .WAV.`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatusMsg('Track WAV export cancelled.');
      } else {
        setStatusMsg(err instanceof Error ? err.message : 'Track export failed.');
      }
    } finally {
      if (longOpAbortRef.current === controller) {
        longOpAbortRef.current = null;
      }
      setRenderingWav(false);
      setLongOpProgress(null);
    }
  };

  const handleRunExportProject = async () => {
    setRenderingWav(true);
    setStatusMsg(`Rendering project to ${exportFormat.toUpperCase()}...`);
    setLongOpProgress({
      label: `Export Project (.${exportFormat.toUpperCase()})`,
      stage: 'Summing multitrack mix & real-time effects...',
      percent: 20,
    });
    try {
      const rendered = await mixdownMultitrackToBuffer(tracks, projectRate);
      if (!rendered) {
        setStatusMsg('Add audio to at least one unmuted track before exporting.');
        return;
      }

      let exportBuffer = rendered;
      if (includeMetronome) {
        setLongOpProgress({
          label: `Export Project (.${exportFormat.toUpperCase()})`,
          stage: `Layering ${exportBpm} BPM metronome clicks...`,
          percent: 45,
        });
        const offline = new OfflineAudioContext(2, rendered.length, rendered.sampleRate);
        const src = offline.createBufferSource();
        src.buffer = rendered;
        src.connect(offline.destination);
        src.start(0);

        const { beatsPerMeasure, subdivisionFactor } = BEAT_SIGNATURE_CONFIG[exportBeatSignature];
        const secondsPerBeat = (60 / exportBpm) * subdivisionFactor;
        const totalBeats = Math.floor(rendered.duration / secondsPerBeat);

        for (let b = 0; b < totalBeats; b++) {
          const t = b * secondsPerBeat;
          const isDownbeat = b % beatsPerMeasure === 0;
          triggerMetronomeClick(offline, offline.destination, t, isDownbeat, 0.45);
        }
        exportBuffer = await offline.startRendering();
      }

      if (exportFormat === 'wav') {
        const blob = await encodeAudioBufferToWavInWorker(exportBuffer, (pct, cIdx, totalC) => {
          setLongOpProgress({
            label: 'Export Project (.WAV)',
            stage: `Encoding PCM WAV chunk ${cIdx}/${totalC}...`,
            percent: Math.min(99, 55 + Math.round(pct * 0.44)),
            chunkInfo: `${cIdx}/${totalC}`,
          });
        });
        triggerBlobDownload(blob, `wavacity-project-${exportBpm}bpm.wav`);
        setStatusMsg('Project exported as lossless 16-bit PCM WAV.');
      } else {
        setLongOpProgress({
          label: 'Export Project (.MP3)',
          stage: 'Encoding real-time Opus/MP3 audio stream...',
          percent: 65,
        });
        const ctx = getAudioContext();
        const dest = ctx.createMediaStreamDestination();
        const src = ctx.createBufferSource();
        src.buffer = exportBuffer;
        src.connect(dest);
        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm';
        const rec = new MediaRecorder(dest.stream, { mimeType });
        const chunks: Blob[] = [];
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunks.push(ev.data);
        };
        const finished = new Promise<Blob>((resolve) => {
          rec.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
        });
        rec.start();
        src.start();
        setTimeout(() => {
          try {
            src.stop();
          } catch {}
          rec.stop();
        }, Math.min(6000, Math.round(exportBuffer.duration * 1000)));
        const blob = await finished;
        triggerBlobDownload(blob, `wavacity-project-${exportBpm}bpm.mp3`);
        setStatusMsg('Project exported as MP3 audio stream.');
      }
      setShowExportModal(false);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setRenderingWav(false);
      setLongOpProgress(null);
    }
  };

  // Timeline pointer handlers (Select / Time Shift / Zoom)
  const clientXToTimelineSec = (clientX: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, clientX - rect.left);
    return snapTime(x / pxPerSec);
  };

  const handleCanvasMouseDown = (track: DawTrack, e: React.MouseEvent<HTMLCanvasElement>) => {
    setSelectedTrackId(track.id);
    const sec = clientXToTimelineSec(e.clientX, e.currentTarget);

    if (toolMode === 'zoom') {
      if (e.shiftKey || e.altKey) {
        setPxPerSec((z) => Math.max(30, z - 20));
      } else {
        setPxPerSec((z) => Math.min(240, z + 25));
      }
      setPlayheadSec(sec);
      return;
    }

    if (toolMode === 'shift') {
      pushUndoSnapshot(tracks, track.id);
      dragStateRef.current = {
        active: true,
        trackId: track.id,
        startX: e.clientX,
        anchorSec: sec,
        origOffsetSec: track.offsetSec,
      };
      return;
    }

    // Selection tool
    setPlayheadSec(sec);
    setSelectionStart(sec);
    setSelectionEnd(sec);
    dragStateRef.current = {
      active: true,
      trackId: track.id,
      startX: e.clientX,
      anchorSec: sec,
      origOffsetSec: track.offsetSec,
    };
  };

  const handleCanvasMouseMove = (track: DawTrack, e: React.MouseEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (!drag || !drag.active || drag.trackId !== track.id) return;

    if (toolMode === 'shift') {
      const deltaPx = e.clientX - drag.startX;
      const nextOffset = Math.max(0, snapTime(drag.origOffsetSec + deltaPx / pxPerSec));
      setTracks((prev) =>
        prev.map((t) => (t.id === track.id ? { ...t, offsetSec: nextOffset } : t))
      );
      return;
    }

    if (toolMode === 'select') {
      const curSec = clientXToTimelineSec(e.clientX, e.currentTarget);
      const s0 = Math.min(drag.anchorSec, curSec);
      const s1 = Math.max(drag.anchorSec, curSec);
      setSelectionStart(s0);
      setSelectionEnd(s1);
      setPlayheadSec(s0);
    }
  };

  const handleCanvasMouseUp = () => {
    dragStateRef.current = null;
  };

  const handleRulerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const sec = clientXToTimelineSec(e.clientX, e.currentTarget);
    setPlayheadSec(sec);
    setSelectionStart(sec);
    setSelectionEnd(sec);
  };

  const handleFitProject = () => {
    const wrapW = timelineWrapRef.current?.clientWidth || 720;
    const targetZoom = Math.max(30, Math.min(220, Math.floor((wrapW - 32) / projectDurationSec)));
    setPxPerSec(targetZoom);
  };

  // Sync latest handlers into shortcutActionsRef so keydown listener never holds stale state
  shortcutActionsRef.current = {
    isPlaying,
    stopPlayback,
    handlePlay,
    handleToggleRecord,
    handleDeleteSelection,
    handleUndo,
    handleRedo,
    handleCopy,
    handleCut,
    handlePaste,
    handleSilenceSelection,
    handleTrimToSelection,
    selectAllTimeline: () => {
      setSelectionStart(0);
      setSelectionEnd(projectDurationSec);
      setStatusMsg(`Selected full timeline (${projectDurationSec.toFixed(1)}s).`);
    },
    jumpToStart: () => {
      setPlayheadSec(0);
      setSelectionStart(0);
      setSelectionEnd(0);
    },
    jumpToEnd: () => {
      setPlayheadSec(projectDurationSec);
      setSelectionStart(projectDurationSec);
      setSelectionEnd(projectDurationSec);
    },
    toggleLoop: () => setLoopSelection((v) => !v),
    zoomIn: () => setPxPerSec((z) => Math.min(240, z + 25)),
    zoomOut: () => setPxPerSec((z) => Math.max(30, z - 20)),
    setTool: (mode: ToolMode) => setToolMode(mode),
    closeOverlays: () => {
      setOpenMenu(null);
      setShowShortcuts(false);
    },
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"]')) {
        return;
      }

      const actions = shortcutActionsRef.current;
      if (!actions) return;

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.code === 'Space') {
        e.preventDefault();
        if (actions.isPlaying) actions.stopPlayback(false);
        else actions.handlePlay(false);
        return;
      }

      if (e.key === 'Escape') {
        actions.closeOverlays();
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        actions.handleDeleteSelection();
        return;
      }

      if (e.key === 'Home') {
        e.preventDefault();
        actions.jumpToStart();
        return;
      }

      if (e.key === 'End') {
        e.preventDefault();
        actions.jumpToEnd();
        return;
      }

      if (mod) {
        if (key === 'z' && e.shiftKey) {
          e.preventDefault();
          actions.handleRedo();
        } else if (key === 'z') {
          e.preventDefault();
          actions.handleUndo();
        } else if (key === 'y') {
          e.preventDefault();
          actions.handleRedo();
        } else if (key === 'c') {
          e.preventDefault();
          actions.handleCopy();
        } else if (key === 'x') {
          e.preventDefault();
          actions.handleCut();
        } else if (key === 'v') {
          e.preventDefault();
          actions.handlePaste();
        } else if (key === 'a') {
          e.preventDefault();
          actions.selectAllTimeline();
        } else if (key === 'l') {
          e.preventDefault();
          actions.handleSilenceSelection();
        } else if (key === 't') {
          e.preventDefault();
          actions.handleTrimToSelection();
        }
        return;
      }

      // Single-key DAW shortcuts (no Ctrl/Meta/Alt modifiers)
      if (e.altKey) return;

      if (key === 'r') {
        e.preventDefault();
        actions.handleToggleRecord();
      } else if (key === 'l') {
        e.preventDefault();
        actions.toggleLoop();
      } else if (key === 'i' || key === '1') {
        actions.setTool('select');
      } else if (key === '2') {
        actions.setTool('shift');
      } else if (key === '3') {
        actions.setTool('zoom');
      } else if (key === '=' || key === '+') {
        actions.zoomIn();
      } else if (key === '-') {
        actions.zoomOut();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="space-y-4 select-none">
      {/* Hidden global file picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        onChange={handleFileChosen}
        className="hidden"
      />

      {/* DAW Shell Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 border-b border-[#232833] pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-100">
            Wavacity Web DAW
          </h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Browser multitrack waveform &amp; spectrogram editor with destructive DSP effects, timeline shifting, and Audacity bridge.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoPolishOnRecord((a) => !a)}
            title="Automatically remove noise, clarify hoarse bass voice, auto-tune pitch, and align to beats when microphone recording stops"
            className={`px-3 py-1.5 rounded-lg border text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              autoPolishOnRecord
                ? 'bg-amber-500/20 border-amber-500/80 text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.25)]'
                : 'bg-[#13161B] hover:bg-[#1B2028] border-[#232833] text-slate-400'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Auto-Polish Take: {autoPolishOnRecord ? 'ON' : 'OFF'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTargetVocalTrackId(selectedTrackId);
              setShowVocalPolishModal(true);
            }}
            className="px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-amber-500/40 text-amber-300 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shadow"
          >
            <Wand2 className="w-3.5 h-3.5 text-amber-400" />
            <span>✨ AI Vocal Polish</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setStemTargetTrackId(selectedTrackId);
              setShowStemSplitterModal(true);
            }}
            className="px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-cyan-500/40 text-cyan-300 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shadow"
          >
            <Scissors className="w-3.5 h-3.5 text-cyan-400" />
            <span>✂️ AI Stem Splitter</span>
          </button>
          <button
            type="button"
            onClick={() => setShowNeuralMasterModal(true)}
            className="px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-cyan-500/50 text-cyan-300 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shadow"
          >
            <Cpu className="w-3.5 h-3.5 text-cyan-400" />
            <span>🧠 Neural Master</span>
          </button>
          <button
            type="button"
            onClick={() => setShowStemVisualizer((v) => !v)}
            className={`px-3 py-1.5 rounded-lg border text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              showStemVisualizer
                ? 'bg-[#1B2028] border-purple-500/50 text-purple-300'
                : 'bg-[#13161B] hover:bg-[#1B2028] border-[#232833] text-slate-300'
            }`}
          >
            <Activity className="w-3.5 h-3.5 text-purple-400" />
            <span>Stem Visualizer</span>
          </button>
          <button
            type="button"
            onClick={() => handleLoadDemoStem('afro')}
            className="px-3 py-1.5 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-200 transition-colors whitespace-nowrap"
          >
            Afrobeats Stem
          </button>
          <button
            type="button"
            onClick={() => handleLoadDemoStem('house')}
            className="px-3 py-1.5 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-200 transition-colors whitespace-nowrap"
          >
            House Stem
          </button>
          <button
            type="button"
            onClick={() => setShowEffectRack((v) => !v)}
            className={`px-3 py-1.5 rounded-lg border text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              showEffectRack
                ? 'bg-[#1B2028] border-cyan-500/50 text-cyan-300'
                : 'bg-[#13161B] hover:bg-[#1B2028] border-[#232833] text-slate-300'
            }`}
          >
            <Sliders className="w-3.5 h-3.5 text-cyan-400" />
            <span>Effect Rack</span>
          </button>
          <button
            type="button"
            onClick={() => setShowLiveVisualizer((v) => !v)}
            className={`px-3 py-1.5 rounded-lg border text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              showLiveVisualizer
                ? 'bg-[#1B2028] border-amber-500/50 text-amber-300'
                : 'bg-[#13161B] hover:bg-[#1B2028] border-[#232833] text-slate-300'
            }`}
          >
            <Activity className="w-3.5 h-3.5 text-amber-400" />
            <span>Live Scope</span>
          </button>
          <button
            type="button"
            onClick={() => setShowShortcuts((s) => !s)}
            className={`px-3 py-1.5 rounded-lg border text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              showShortcuts
                ? 'bg-[#1B2028] border-amber-500/50 text-amber-300'
                : 'bg-[#13161B] hover:bg-[#1B2028] border-[#232833] text-slate-300'
            }`}
          >
            <Keyboard className="w-3.5 h-3.5 text-amber-400" />
            <span>Shortcuts</span>
          </button>
          <button
            type="button"
            onClick={() => setShowExportModal(true)}
            className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shadow"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Project...</span>
          </button>
        </div>
      </div>

      {showShortcuts && (
        <div className="rounded-xl bg-[#13161B] border border-[#232833] px-4 py-3 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-[11px]">
          {[
            { key: 'Space', desc: 'Play / Pause' },
            { key: 'R', desc: 'Record Mic' },
            { key: 'Del / Backspace', desc: 'Delete Region' },
            { key: 'L', desc: 'Loop Selection' },
            { key: 'Ctrl + Z / Y', desc: 'Undo / Redo' },
            { key: 'Ctrl + C / X / V', desc: 'Copy / Cut / Paste' },
            { key: 'Ctrl + A', desc: 'Select Timeline' },
            { key: 'Ctrl + L / T', desc: 'Silence / Trim' },
            { key: '1 / 2 / 3', desc: 'Select / Shift / Zoom' },
            { key: '+ / -', desc: 'Zoom In / Out' },
            { key: 'Home / End', desc: 'Jump Start / End' },
            { key: 'Esc', desc: 'Close Menus' },
          ].map((item) => (
            <div key={item.key} className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#0B0D10] border border-[#232833]">
              <span className="font-mono text-amber-400 font-semibold">{item.key}</span>
              <span className="text-slate-300 truncate">{item.desc}</span>
            </div>
          ))}
        </div>
      )}

      {showStemVisualizer && (
        <div className="rounded-xl bg-[#13161B] border border-[#2A313E] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232833] pb-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-purple-400" />
              <h3 className="font-display text-sm font-bold text-slate-100">
                Isolated Stem Waveform Visualizer &amp; Live Stem Mixer
              </h3>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={tracks.filter((t) => t.name.includes('(Stem)')).length === 0}
                onClick={() => {
                  setTracks((prev) =>
                    prev.map((t) =>
                      t.name.includes('(Stem)') ||
                      ['vocals', 'drums', 'bass', 'other'].some((s) => t.name.toLowerCase().includes(s))
                        ? { ...t, gainDb: 0, pan: 0, muted: false, solo: false }
                        : t
                    )
                  );
                  setStatusMsg('Reset isolated stem volume (0dB), pan (C), mute & solo.');
                }}
                className="min-h-[36px] px-2.5 py-1 rounded bg-[#181E28] hover:bg-[#232B39] border border-[#2A313E] text-[11px] font-medium text-slate-300 hover:text-white disabled:opacity-40 active:scale-95 transition-all"
              >
                Reset Stem Mix
              </button>
              <span className="text-[11px] font-mono text-slate-400">
                {tracks.filter((t) => t.name.includes('(Stem)')).length} Active Stems
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {['Vocals', 'Drums', 'Bass', 'Other'].map((stemType) => {
              const lowerStem = stemType.toLowerCase();
              const stemTrack =
                tracks.find((t) => t.name.includes('(Stem)') && t.name.toLowerCase().includes(lowerStem)) ||
                tracks.find((t) => t.name.toLowerCase().includes(lowerStem));
              const colorTheme =
                stemType === 'Vocals'
                  ? {
                      border: 'border-cyan-500/40',
                      text: 'text-cyan-400',
                      badge: 'bg-cyan-500/20 text-cyan-300',
                      stroke: '#38BDF8',
                      accent: 'accent-cyan-400',
                    }
                  : stemType === 'Drums'
                  ? {
                      border: 'border-emerald-500/40',
                      text: 'text-emerald-400',
                      badge: 'bg-emerald-500/20 text-emerald-300',
                      stroke: '#34D399',
                      accent: 'accent-emerald-400',
                    }
                  : stemType === 'Bass'
                  ? {
                      border: 'border-purple-500/40',
                      text: 'text-purple-400',
                      badge: 'bg-purple-500/20 text-purple-300',
                      stroke: '#C084FC',
                      accent: 'accent-purple-400',
                    }
                  : {
                      border: 'border-amber-500/40',
                      text: 'text-amber-400',
                      badge: 'bg-amber-500/20 text-amber-300',
                      stroke: '#F59E0B',
                      accent: 'accent-amber-400',
                    };

              const panVal = stemTrack?.pan ?? 0;
              const panLabel =
                Math.abs(panVal) < 0.03
                  ? 'C'
                  : panVal < 0
                  ? `L${Math.round(Math.abs(panVal) * 100)}`
                  : `R${Math.round(panVal * 100)}`;

              return (
                <div
                  key={stemType}
                  className={`rounded-xl bg-[#0B0D10] border ${colorTheme.border} p-3 flex flex-col justify-between space-y-2.5 ${
                    stemTrack?.muted ? 'opacity-75' : ''
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`text-xs font-bold ${colorTheme.text}`}>{stemType} Stem</span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold ${colorTheme.badge}`}>
                      {stemTrack ? `${stemTrack.buffer ? stemTrack.buffer.duration.toFixed(1) + 's' : 'Ready'}` : 'Not Split Yet'}
                    </span>
                  </div>

                  <div className="relative h-16 w-full rounded bg-[#07090C] border border-[#1E2430] overflow-hidden flex items-center justify-center">
                    {stemTrack?.buffer ? (
                      <StemMiniWaveformCanvas
                        buffer={stemTrack.buffer}
                        gainDb={stemTrack.gainDb}
                        muted={stemTrack.muted}
                        strokeColor={colorTheme.stroke}
                        stemRole={stemTrack.stemIsolation?.role}
                      />
                    ) : (
                      <span className="text-[10px] text-slate-500 font-mono">Run AI Stem Splitter</span>
                    )}
                  </div>

                  {/* Live Stem Mix Controls: Volume & Pan Sliders */}
                  <div className="space-y-2 pt-0.5">
                    <div>
                      <div className="flex items-center justify-between text-[10px] font-mono mb-0.5">
                        <span className="text-slate-400 uppercase tracking-wider">Volume</span>
                        <span className="text-slate-200 font-semibold">
                          {stemTrack ? `${stemTrack.gainDb > 0 ? '+' : ''}${stemTrack.gainDb} dB` : '0 dB'}
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label={`${stemType} stem volume`}
                        min={-24}
                        max={12}
                        step={1}
                        disabled={!stemTrack}
                        value={stemTrack?.gainDb ?? 0}
                        onChange={(e) => {
                          const nextGainDb = Number(e.target.value);
                          if (!stemTrack) return;
                          setTracks((prev) =>
                            prev.map((t) => (t.id === stemTrack.id ? { ...t, gainDb: nextGainDb } : t))
                          );
                        }}
                        className={`w-full h-1.5 bg-[#181E28] rounded-lg cursor-pointer disabled:opacity-40 ${colorTheme.accent}`}
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-[10px] font-mono mb-0.5">
                        <span className="text-slate-400 uppercase tracking-wider">Pan (L / C / R)</span>
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-200 font-semibold">{panLabel}</span>
                          {stemTrack && Math.abs(stemTrack.pan) >= 0.03 && (
                            <button
                              type="button"
                              onClick={() => {
                                setTracks((prev) =>
                                  prev.map((t) => (t.id === stemTrack.id ? { ...t, pan: 0 } : t))
                                );
                              }}
                              className="px-1 py-0.2 rounded bg-[#181E28] hover:bg-[#232B39] text-[9px] text-amber-300"
                              title="Center pan"
                            >
                              C
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        type="range"
                        aria-label={`${stemType} stem pan`}
                        min={-1}
                        max={1}
                        step={0.05}
                        disabled={!stemTrack}
                        value={stemTrack?.pan ?? 0}
                        onChange={(e) => {
                          const nextPan = Number(e.target.value);
                          if (!stemTrack) return;
                          setTracks((prev) =>
                            prev.map((t) => (t.id === stemTrack.id ? { ...t, pan: nextPan } : t))
                          );
                        }}
                        className={`w-full h-1.5 bg-[#181E28] rounded-lg cursor-pointer disabled:opacity-40 ${colorTheme.accent}`}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!stemTrack}
                        onClick={() => {
                          if (stemTrack) {
                            setTracks((prev) =>
                              prev.map((t) => (t.id === stemTrack.id ? { ...t, muted: !t.muted } : t))
                            );
                          }
                        }}
                        className={`min-h-[36px] px-3 py-1 rounded text-[11px] font-semibold active:scale-95 transition-all disabled:opacity-40 ${
                          stemTrack?.muted ? 'bg-red-500/20 text-red-300 border border-red-500/30' : 'bg-[#181E28] text-slate-300 hover:text-white'
                        }`}
                      >
                        {stemTrack?.muted ? 'Muted' : 'Mute'}
                      </button>
                      <button
                        type="button"
                        disabled={!stemTrack}
                        onClick={() => {
                          if (stemTrack) {
                            setTracks((prev) =>
                              prev.map((t) => (t.id === stemTrack.id ? { ...t, solo: !t.solo } : t))
                            );
                          }
                        }}
                        className={`min-h-[36px] px-3 py-1 rounded text-[11px] font-semibold active:scale-95 transition-all disabled:opacity-40 ${
                          stemTrack?.solo ? 'bg-amber-500 text-slate-950 font-bold' : 'bg-[#181E28] text-slate-300 hover:text-white'
                        }`}
                      >
                        Solo
                      </button>
                    </div>

                    <span className="font-mono text-[10px] text-slate-400">
                      {stemTrack?.solo ? 'SOLO' : stemTrack?.muted ? 'MUTED' : 'LIVE'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Wavacity Desktop-Style Window Frame */}
      <div className="rounded-xl bg-[#13161B] border border-[#232833] overflow-hidden shadow-xl">
        {/* 1. Classic Wavacity Menu Bar */}
        <div
          ref={menuContainerRef}
          className="relative flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-[#0F1217] border-b border-[#232833] text-xs"
        >
          <div className="flex flex-wrap items-center gap-0.5">
            {(
              [
                { id: 'file', label: 'File' },
                { id: 'edit', label: 'Edit' },
                { id: 'select', label: 'Select' },
                { id: 'view', label: 'View' },
                { id: 'transport', label: 'Transport' },
                { id: 'tracks', label: 'Tracks' },
                { id: 'generate', label: 'Generate' },
                { id: 'effect', label: 'Effect' },
                { id: 'audacity', label: 'Audacity Bridge' },
              ] as const
            ).map((menu) => (
              <div key={menu.id} className="relative">
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === menu.id ? null : menu.id))}
                  className={`px-2.5 py-1 rounded text-xs transition-colors flex items-center gap-1 ${
                    openMenu === menu.id
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:bg-[#1B2028] hover:text-white'
                  }`}
                >
                  <span>{menu.label}</span>
                  {menu.id === 'audacity' && <ChevronDown className="w-3 h-3" />}
                </button>

                {openMenu === menu.id && (
                  <div className="absolute left-0 top-full mt-1 z-40 w-56 rounded-lg bg-[#13161B] border border-[#2A313E] shadow-2xl py-1.5 text-xs text-slate-200">
                    {menu.id === 'file' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            targetUploadTrackRef.current = selectedTrackId;
                            fileInputRef.current?.click();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028] flex justify-between"
                        >
                          <span>Import Audio to Track...</span>
                          <span className="font-mono text-[10px] text-slate-500">WAV/MP3</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleLoadDemoStem('afro');
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Load Demo Afrobeats Stem
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleLoadDemoStem('trap');
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Load Demo Trap Stem
                        </button>
                        <div className="my-1 border-t border-[#232833]" />
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleExportMasterWav();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028] text-amber-400 font-medium"
                        >
                          Export Master Mixdown (.WAV)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleExportSelectedWav();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Export Selected Track (.WAV)
                        </button>
                      </>
                    )}

                    {menu.id === 'edit' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleUndo();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028] flex justify-between"
                        >
                          <span>Undo</span>
                          <span className="font-mono text-[10px] text-slate-500">{undoStack.length}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleRedo();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028] flex justify-between"
                        >
                          <span>Redo</span>
                          <span className="font-mono text-[10px] text-slate-500">{redoStack.length}</span>
                        </button>
                        <div className="my-1 border-t border-[#232833]" />
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleCut();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Cut Selection
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleCopy();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Copy Selection
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handlePaste();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Paste at Cursor
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleDeleteSelection();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028] flex justify-between"
                        >
                          <span>Delete Selection</span>
                          <span className="font-mono text-[10px] text-slate-500">Del</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleTrimToSelection();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Trim Outside Selection
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleSilenceSelection();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Silence Selection
                        </button>
                      </>
                    )}

                    {menu.id === 'select' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            if (selectedTrack?.buffer) {
                              setSelectionStart(selectedTrack.offsetSec);
                              setSelectionEnd(
                                selectedTrack.offsetSec + selectedTrack.buffer.duration / selectedTrack.rate
                              );
                            } else {
                              setSelectionStart(0);
                              setSelectionEnd(projectDurationSec);
                            }
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Select Selected Track Clip
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            setSelectionStart(0);
                            setSelectionEnd(projectDurationSec);
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Select All Project Timeline
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            setSelectionStart(playheadSec);
                            setSelectionEnd(playheadSec);
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Clear Selection
                        </button>
                      </>
                    )}

                    {menu.id === 'view' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            setPxPerSec((z) => Math.min(240, z + 25));
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Zoom In
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            setPxPerSec((z) => Math.max(30, z - 20));
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Zoom Out
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleFitProject();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Fit Project in Window
                        </button>
                        <div className="my-1 border-t border-[#232833]" />
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            setTracks((prev) =>
                              prev.map((t) =>
                                t.id === selectedTrackId
                                  ? {
                                      ...t,
                                      viewMode: t.viewMode === 'waveform' ? 'spectrogram' : 'waveform',
                                    }
                                  : t
                              )
                            );
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Toggle Waveform / Spectrogram
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            setShowLiveVisualizer((v) => !v);
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028] flex justify-between"
                        >
                          <span>Live Region Visualizer</span>
                          <span className="font-mono text-amber-400">
                            {showLiveVisualizer ? 'ON' : 'OFF'}
                          </span>
                        </button>
                      </>
                    )}

                    {menu.id === 'transport' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handlePlay(false);
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028] flex justify-between"
                        >
                          <span>Play / Pause</span>
                          <span className="font-mono text-[10px] text-slate-500">Space</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            stopPlayback(true);
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Stop
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            setLoopSelection((l) => !l);
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028] flex justify-between"
                        >
                          <span>Loop Selection (L)</span>
                          <span className="font-mono text-amber-400">{loopSelection ? 'ON' : 'OFF'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleToggleRecord();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028] text-rose-300 flex justify-between"
                        >
                          <span>{isRecording ? 'Stop Recording' : 'Record New Mic Track'}</span>
                          <span className="font-mono text-[10px] text-slate-500">R</span>
                        </button>
                      </>
                    )}

                    {menu.id === 'tracks' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleAddEmptyTrack();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Add New Stereo Track
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleDuplicateSelectedTrack();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Duplicate Selected Track
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleMixAndRenderTrack();
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028] text-amber-400"
                        >
                          Mix and Render to New Track
                        </button>
                      </>
                    )}

                    {menu.id === 'generate' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleGenerateAudio('sine');
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Tone (440 Hz Sine)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleGenerateAudio('chirp');
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Chirp (440 → 880 Hz)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleGenerateAudio('noise');
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          White Noise
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            handleGenerateAudio('silence');
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Silence (2.5s)
                        </button>
                        <div className="my-1 border-t border-[#232833]" />
                        {MEME_SFX_PRESETS.map((sfx) => (
                          <button
                            key={sfx.id}
                            type="button"
                            onClick={() => {
                              setOpenMenu(null);
                              handleInsertMemeSfx(sfx.id, sfx.label);
                            }}
                            className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028] text-amber-300"
                          >
                            SFX: {sfx.label}
                          </button>
                        ))}
                      </>
                    )}

                    {menu.id === 'effect' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            setShowEffectRack(true);
                            window.setTimeout(() => {
                              effectRackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                            }, 50);
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028] text-cyan-300 font-semibold flex items-center justify-between"
                        >
                          <span className="flex items-center gap-1.5">
                            <Sliders className="w-3.5 h-3.5 text-cyan-400" />
                            <span>Real-Time Effect Rack (Reverb / Delay / Comp)</span>
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-[9px] font-mono text-cyan-300">
                            LIVE
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            setTargetVocalTrackId(selectedTrackId);
                            setShowVocalPolishModal(true);
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028] text-amber-300 font-semibold flex items-center justify-between"
                        >
                          <span className="flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                            <span>AI Vocal Studio Polish &amp; Beat-Align...</span>
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-[9px] font-mono text-amber-300">
                            PRO
                          </span>
                        </button>
                        <div className="my-1 border-t border-[#232833]" />
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            runTrackOperation('Normalize (-1 dB)', (trk, s0, s1, c) =>
                              applyNormalizeOrAmplify(c, trk.buffer!, s0, s1, 'normalize')
                            );
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Normalize (-1.0 dB)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            runTrackOperation('Amplify (+3 dB)', (trk, s0, s1, c) =>
                              applyNormalizeOrAmplify(c, trk.buffer!, s0, s1, 'amplify', 3)
                            );
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Amplify (+3 dB)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            runTrackOperation('Fade In', (trk, s0, s1, c) =>
                              applyFadeRange(c, trk.buffer!, s0, s1, 'in')
                            );
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Fade In
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            runTrackOperation('Fade Out', (trk, s0, s1, c) =>
                              applyFadeRange(c, trk.buffer!, s0, s1, 'out')
                            );
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Fade Out
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            runTrackOperation('Reverse', (trk, s0, s1, c) =>
                              applyReverseRange(c, trk.buffer!, s0, s1)
                            );
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Reverse
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            runTrackOperation('Invert Phase', (trk, s0, s1, c) =>
                              applyInvertRange(c, trk.buffer!, s0, s1)
                            );
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Invert Phase
                        </button>
                        <div className="my-1 border-t border-[#232833]" />
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            runTrackOperation('Echo / Delay', (trk, s0, s1, c) =>
                              applyEchoToRange(c, trk.buffer!, s0, s1, 0.26, 0.35)
                            );
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Echo / Delay (260ms)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            runTrackOperation('Bass Boost EQ', (trk, s0, s1, c) =>
                              applyEqToRange(c, trk.buffer!, s0, s1, 'lowshelf', 160, 6)
                            );
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Bass Boost (+6 dB @ 160Hz)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            runTrackOperation('Vocal Air EQ', (trk, s0, s1, c) =>
                              applyEqToRange(c, trk.buffer!, s0, s1, 'highshelf', 4500, 5)
                            );
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-[#1B2028]"
                        >
                          Vocal Presence (+5 dB @ 4.5kHz)
                        </button>
                      </>
                    )}

                    {menu.id === 'audacity' && (
                      <>
                        <a
                          href="https://www.audacityteam.org/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full px-3 py-1.5 hover:bg-[#1B2028] flex items-center justify-between text-amber-400"
                        >
                          <span>Audacity Official</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <a
                          href="https://www.audacityteam.org/download/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full px-3 py-1.5 hover:bg-[#1B2028] flex items-center justify-between"
                        >
                          <span>Download Audacity Desktop</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <a
                          href="https://www.audacityteam.org/openvino-ai-plugins/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full px-3 py-1.5 hover:bg-[#1B2028] flex items-center justify-between"
                        >
                          <span>OpenVINO AI Stem Split</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <a
                          href="https://support.audacityteam.org/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full px-3 py-1.5 hover:bg-[#1B2028] flex items-center justify-between"
                        >
                          <span>Audacity Manual</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <a
                          href="https://audio.com/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full px-3 py-1.5 hover:bg-[#1B2028] flex items-center justify-between"
                        >
                          <span>Audio.com Cloud Share</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="text-[11px] font-mono text-slate-400 truncate max-w-md">{statusMsg}</div>
        </div>

        {longOpProgress && (
          <div
            className={`px-3 py-2 bg-[#0E131B] border-b flex flex-col gap-1.5 transition-colors ${
              longOpHeartbeat.isStillProcessing
                ? 'border-amber-400/75 shadow-[inset_0_0_20px_rgba(251,191,36,0.12)]'
                : 'border-cyan-500/35'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
              <span className="text-cyan-300 font-semibold flex items-center gap-1.5 truncate">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>{longOpProgress.label}:</span>
                <span className="text-slate-200 font-normal truncate">{longOpProgress.stage}</span>
              </span>
              <div className="flex items-center gap-2.5 shrink-0">
                {longOpHeartbeat.isStillProcessing ? (
                  <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/50 text-amber-300 text-[10px] font-semibold flex items-center gap-1.5 animate-pulse">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping" />
                    <span>Still Processing... ({longOpHeartbeat.secondsSinceProgress}s)</span>
                  </span>
                ) : (
                  <span
                    className="text-[10px] text-emerald-400/80 flex items-center gap-1 tabular-nums"
                    title="WebWorker heartbeat signal active"
                  >
                    <Activity
                      className={`w-3 h-3 ${longOpHeartbeat.workerAlive ? 'animate-pulse text-emerald-400' : 'text-slate-500'}`}
                    />
                    <span>#{longOpHeartbeat.heartbeatSeq}</span>
                  </span>
                )}
                {longOpProgress.chunkInfo && (
                  <span className="text-slate-400 tabular-nums">
                    chunk {longOpProgress.chunkInfo}
                  </span>
                )}
                <span className="text-emerald-300 font-bold tabular-nums">
                  {longOpProgress.percent}%
                </span>
                {longOpProgress.cancellable && (
                  <button
                    type="button"
                    onClick={handleCancelLongOp}
                    className="px-2 py-0.5 rounded bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-[10px] font-semibold"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
            <div className="w-full h-1.5 rounded-full bg-[#1B2028] overflow-hidden">
              <div
                className={`h-full transition-all duration-150 ${
                  longOpHeartbeat.isStillProcessing
                    ? 'bg-gradient-to-r from-amber-400 via-cyan-400 to-amber-300 animate-pulse'
                    : 'bg-gradient-to-r from-cyan-400 via-sky-400 to-emerald-400'
                }`}
                style={{ width: `${Math.max(4, Math.min(100, longOpProgress.percent))}%` }}
              />
            </div>
          </div>
        )}

        {/* 2. Wavacity Docked Toolbars (Transport + Tools + Edit/Zoom + Output Meter) */}
        <div className="px-3 py-2.5 bg-[#13161B] border-b border-[#232833] flex flex-wrap items-center justify-between gap-3">
          {/* Transport + Tools Cluster */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Transport Buttons */}
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0D10] border border-[#232833]">
              <button
                type="button"
                onClick={() => handlePlay(false)}
                title={isPlaying ? 'Pause' : 'Play (Space)'}
                aria-label="Play or Pause"
                className={`p-2 rounded transition-colors ${
                  isPlaying
                    ? 'bg-emerald-500 text-slate-950'
                    : isPaused
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'text-emerald-400 hover:bg-[#1B2028]'
                }`}
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => stopPlayback(true)}
                title="Stop"
                aria-label="Stop playback"
                className="p-2 rounded text-slate-200 hover:bg-[#1B2028] transition-colors"
              >
                <Square className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlayheadSec(0);
                  setSelectionStart(0);
                  setSelectionEnd(0);
                }}
                title="Skip to Start"
                aria-label="Skip to Start"
                className="p-2 rounded text-slate-300 hover:bg-[#1B2028] transition-colors"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlayheadSec(projectDurationSec);
                  setSelectionStart(projectDurationSec);
                  setSelectionEnd(projectDurationSec);
                }}
                title="Skip to End"
                aria-label="Skip to End"
                className="p-2 rounded text-slate-300 hover:bg-[#1B2028] transition-colors"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setLoopSelection((v) => !v)}
                title="Loop Selection"
                aria-label="Toggle Loop Selection"
                className={`p-2 rounded transition-colors ${
                  loopSelection ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:bg-[#1B2028]'
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleToggleRecord}
                title={isRecording ? 'Stop Microphone Recording (R)' : 'Record New Track (R)'}
                aria-label="Record New Track (R)"
                className={`p-2 rounded transition-colors ${
                  isRecording
                    ? 'bg-rose-500 text-white'
                    : 'text-rose-400 hover:bg-[#1B2028]'
                }`}
              >
                <Circle className={`w-3.5 h-3.5 ${isRecording ? 'fill-white' : 'fill-rose-500'}`} />
              </button>
            </div>

            {/* Wavacity Editing Tools (Selection / Time Shift / Zoom) */}
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0D10] border border-[#232833]">
              <button
                type="button"
                onClick={() => setToolMode('select')}
                title="Selection Tool (I) — Drag to highlight audio region"
                className={`px-2.5 py-1.5 rounded text-xs flex items-center gap-1.5 transition-colors ${
                  toolMode === 'select'
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:bg-[#1B2028]'
                }`}
              >
                <MousePointer className="w-3.5 h-3.5" />
                <span>Select</span>
              </button>
              <button
                type="button"
                onClick={() => setToolMode('shift')}
                title="Time Shift Tool — Drag audio clips along the timeline"
                className={`px-2.5 py-1.5 rounded text-xs flex items-center gap-1.5 transition-colors ${
                  toolMode === 'shift'
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:bg-[#1B2028]'
                }`}
              >
                <MoveHorizontal className="w-3.5 h-3.5" />
                <span>Time Shift</span>
              </button>
              <button
                type="button"
                onClick={() => setToolMode('zoom')}
                title="Zoom Tool — Click to zoom in, Shift+Click to zoom out"
                className={`px-2.5 py-1.5 rounded text-xs flex items-center gap-1.5 transition-colors ${
                  toolMode === 'zoom'
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:bg-[#1B2028]'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                <span>Zoom</span>
              </button>
            </div>

            {/* Edit & Zoom Quick Toolbar */}
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0D10] border border-[#232833]">
              <button
                type="button"
                onClick={handleCut}
                title="Cut Selection"
                className="p-1.5 rounded text-slate-300 hover:bg-[#1B2028]"
              >
                <Scissors className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleCopy}
                title="Copy Selection"
                className="p-1.5 rounded text-slate-300 hover:bg-[#1B2028]"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handlePaste}
                disabled={!clipboardBuffer}
                title="Paste at Cursor"
                className="p-1.5 rounded text-slate-300 hover:bg-[#1B2028] disabled:opacity-40"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleTrimToSelection}
                title="Trim Outside Selection"
                className="p-1.5 rounded text-slate-300 hover:bg-[#1B2028]"
              >
                <Sliders className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleDeleteSelection}
                title="Delete Selection"
                className="p-1.5 rounded text-slate-300 hover:bg-[#1B2028]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>

              <span className="h-4 w-[1px] bg-[#232833] mx-0.5" />

              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title="Undo"
                className="p-1.5 rounded text-slate-300 hover:bg-[#1B2028] disabled:opacity-40"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Redo"
                className="p-1.5 rounded text-slate-300 hover:bg-[#1B2028] disabled:opacity-40"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>

              <span className="h-4 w-[1px] bg-[#232833] mx-0.5" />

              <button
                type="button"
                onClick={() => setPxPerSec((z) => Math.min(240, z + 25))}
                title="Zoom In"
                className="p-1.5 rounded text-slate-300 hover:bg-[#1B2028]"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPxPerSec((z) => Math.max(30, z - 20))}
                title="Zoom Out"
                className="p-1.5 rounded text-slate-300 hover:bg-[#1B2028]"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleFitProject}
                title="Fit Project Width"
                className="p-1.5 rounded text-slate-300 hover:bg-[#1B2028]"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Live Peak Output dB Meter */}
          <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] min-w-[200px]">
            <span className="text-[11px] font-mono text-slate-400">OUT</span>
            <div className="flex-1 h-3 rounded bg-[#161A22] overflow-hidden flex items-center p-[1px]">
              <div
                className="h-full rounded-sm transition-all duration-75"
                style={{
                  width: `${meterLevelPct}%`,
                  background:
                    meterLevelPct > 86
                      ? 'linear-gradient(90deg, #10B981 0%, #F59E0B 65%, #EF4444 100%)'
                      : 'linear-gradient(90deg, #10B981 0%, #F59E0B 85%)',
                }}
              />
            </div>
            <span className="font-mono text-[11px] text-amber-400 w-12 text-right tabular-nums">
              {isPlaying ? `${meterPeakDb} dB` : '-∞ dB'}
            </span>
          </div>
        </div>

        {/* 2b. Real-Time Selected Region & Recording Waveform Visualizer */}
        {showLiveVisualizer && (
          <LiveRegionWaveform
            track={
              selectedTrack
                ? { ...selectedTrack, stemRole: selectedTrack.stemIsolation?.role }
                : undefined
            }
            selectionStart={selectionStart}
            selectionEnd={selectionEnd}
            playheadSec={playheadSec}
            isPlaying={isPlaying}
            isRecording={isRecording}
            playStartWallMs={playTiming.startWallMs}
            playStartSec={playTiming.startSec}
            recStartWallMs={recStartWallMs}
            playbackAnalyser={playbackAnalyser}
            recordAnalyser={recordAnalyser}
          />
        )}

        {/* 3. Multi-Track Timeline Area */}
        <div ref={timelineWrapRef} className="overflow-x-auto bg-[#0B0D10]">
          <div className="min-w-fit">
            {/* Timeline Ruler Row */}
            <div className="flex border-b border-[#232833] bg-[#101318]">
              <div className="w-56 shrink-0 px-3 py-2 border-r border-[#232833] flex items-center justify-between text-[11px] font-mono text-slate-400">
                <span>Tracks ({tracks.length})</span>
                <button
                  type="button"
                  onClick={handleAddEmptyTrack}
                  className="px-2 py-0.5 rounded bg-[#1B2028] hover:bg-amber-500 text-amber-400 hover:text-slate-950 transition-colors flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add</span>
                </button>
              </div>

              <div
                onClick={handleRulerClick}
                style={{ width: `${timelineWidthPx}px` }}
                className="relative h-8 cursor-pointer select-none overflow-hidden"
                title="Click ruler to move playhead"
              >
                {(() => {
                  const totalSec = Math.ceil(timelineWidthPx / pxPerSec);
                  const stepSec = Math.max(1, Math.ceil(totalSec / 80));
                  const count = Math.floor(totalSec / stepSec) + 1;
                  return Array.from({ length: count }, (_, idx) => {
                    const sec = idx * stepSec;
                    return (
                      <div
                        key={sec}
                        style={{ left: `${sec * pxPerSec}px` }}
                        className="absolute top-0 bottom-0 border-l border-[#2A313E] pl-1 pt-1 text-[10px] font-mono text-slate-500 tabular-nums"
                      >
                        {sec}.0s
                      </div>
                    );
                  });
                })()}

                {/* Selection marker on ruler */}
                {selectionEnd > selectionStart && (
                  <div
                    style={{
                      left: `${selectionStart * pxPerSec}px`,
                      width: `${Math.max(2, (selectionEnd - selectionStart) * pxPerSec)}px`,
                    }}
                    className="absolute inset-y-0 bg-amber-500/25 border-x border-amber-400/70 pointer-events-none"
                  />
                )}

                {/* Playhead triangle on ruler */}
                <div
                  style={{ left: `${playheadSec * pxPerSec - 4}px` }}
                  className="absolute top-0 w-2 h-full border-l-2 border-amber-400 pointer-events-none"
                />
              </div>
            </div>

            {/* Individual Track Rows */}
            <div className="divide-y divide-[#232833]">
              {tracks.map((track) => {
                const isSelected = track.id === selectedTrackId;
                return (
                  <div key={track.id} className="flex items-stretch">
                    {/* Left Track Control Panel (TCP) */}
                    <div
                      onClick={() => setSelectedTrackId(track.id)}
                      className={`w-56 shrink-0 p-3 border-r border-[#232833] flex flex-col justify-between gap-2.5 cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#171C24] ring-1 ring-inset ring-amber-500/45'
                          : 'bg-[#13161B] hover:bg-[#151921]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <input
                          type="text"
                          value={track.name}
                          onChange={(e) =>
                            setTracks((prev) =>
                              prev.map((t) =>
                                t.id === track.id ? { ...t, name: e.target.value } : t
                              )
                            )
                          }
                          className="w-full bg-transparent text-xs font-semibold text-slate-100 focus:outline-none focus:bg-[#0B0D10] rounded px-1 -mx-1 truncate"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveTrack(track.id);
                          }}
                          title="Remove or Clear Track"
                          className="text-slate-500 hover:text-rose-400 shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setTracks((prev) =>
                                prev.map((t) =>
                                  t.id === track.id ? { ...t, muted: !t.muted } : t
                                )
                              );
                            }}
                            className={`px-2 py-0.5 rounded text-[11px] font-medium border flex items-center gap-1 ${
                              track.muted
                                ? 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                                : 'bg-[#0B0D10] border-[#232833] text-slate-300'
                            }`}
                          >
                            {track.muted ? (
                              <VolumeX className="w-3 h-3" />
                            ) : (
                              <Volume2 className="w-3 h-3" />
                            )}
                            <span>Mute</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setTracks((prev) =>
                                prev.map((t) =>
                                  t.id === track.id ? { ...t, solo: !t.solo } : t
                                )
                              );
                            }}
                            className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                              track.solo
                                ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                                : 'bg-[#0B0D10] border-[#232833] text-slate-300'
                            }`}
                          >
                            Solo
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTracks((prev) =>
                              prev.map((t) =>
                                t.id === track.id
                                  ? {
                                      ...t,
                                      viewMode: t.viewMode === 'waveform' ? 'spectrogram' : 'waveform',
                                    }
                                  : t
                              )
                            );
                          }}
                          title="Switch Waveform / Spectrogram"
                          className="px-1.5 py-0.5 rounded bg-[#0B0D10] border border-[#232833] text-[10px] font-mono text-amber-400 hover:border-amber-500/40"
                        >
                          {track.viewMode === 'waveform' ? 'Wave' : 'Spec'}
                        </button>
                      </div>

                      {/* Gain & Pan Sliders */}
                      <div className="space-y-1.5 text-[11px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-400 w-8">Gain</span>
                          <input
                            type="range"
                            min={-24}
                            max={12}
                            step={1}
                            value={track.gainDb}
                            onChange={(e) =>
                              setTracks((prev) =>
                                prev.map((t) =>
                                  t.id === track.id ? { ...t, gainDb: Number(e.target.value) } : t
                                )
                              )
                            }
                            className="studio-slider flex-1"
                          />
                          <span className="font-mono text-slate-300 w-10 text-right tabular-nums">
                            {track.gainDb > 0 ? `+${track.gainDb}` : track.gainDb}dB
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-400 w-8">Pan</span>
                          <input
                            type="range"
                            min={-1}
                            max={1}
                            step={0.1}
                            value={track.pan}
                            onChange={(e) =>
                              setTracks((prev) =>
                                prev.map((t) =>
                                  t.id === track.id ? { ...t, pan: Number(e.target.value) } : t
                                )
                              )
                            }
                            className="studio-slider flex-1"
                          />
                          <span className="font-mono text-slate-300 w-10 text-right tabular-nums">
                            {track.pan === 0
                              ? 'C'
                              : track.pan < 0
                              ? `L${Math.round(Math.abs(track.pan) * 100)}`
                              : `R${Math.round(track.pan * 100)}`}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-400 w-8">Rate</span>
                          <input
                            type="range"
                            min={0.6}
                            max={1.6}
                            step={0.05}
                            value={track.rate}
                            onChange={(e) =>
                              setTracks((prev) =>
                                prev.map((t) =>
                                  t.id === track.id ? { ...t, rate: Number(e.target.value) } : t
                                )
                              )
                            }
                            className="studio-slider flex-1"
                          />
                          <span className="font-mono text-slate-300 w-10 text-right tabular-nums">
                            {track.rate.toFixed(2)}x
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 pt-1 border-t border-[#232833]">
                        <span>
                          {track.buffer
                            ? `${track.buffer.numberOfChannels === 2 ? 'Stereo' : 'Mono'} · ${track.buffer.duration.toFixed(1)}s`
                            : 'Empty'}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedTrackId(track.id);
                              setShowEffectRack(true);
                              window.setTimeout(() => {
                                effectRackRef.current?.scrollIntoView({
                                  behavior: 'smooth',
                                  block: 'nearest',
                                });
                              }, 50);
                            }}
                            title="Open Real-Time Effect Rack (Reverb, Delay, Compressor) for this track"
                            className={`px-1.5 py-0.5 rounded border text-[10px] font-mono transition-colors ${
                              !track.effects.bypassAll &&
                              (track.effects.compressor.enabled ||
                                track.effects.delay.enabled ||
                                track.effects.reverb.enabled)
                                ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300 font-semibold'
                                : 'bg-[#0B0D10] border-[#232833] text-slate-400 hover:text-cyan-300'
                            }`}
                          >
                            FX
                            {!track.effects.bypassAll &&
                            [
                              track.effects.compressor.enabled,
                              track.effects.delay.enabled,
                              track.effects.reverb.enabled,
                            ].filter(Boolean).length > 0
                              ? `(${
                                  [
                                    track.effects.compressor.enabled,
                                    track.effects.delay.enabled,
                                    track.effects.reverb.enabled,
                                  ].filter(Boolean).length
                                })`
                              : ''}
                          </button>
                          {track.buffer && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setTargetVocalTrackId(track.id);
                                setShowVocalPolishModal(true);
                              }}
                              title="AI Vocal Polish: Clean, De-Mud, Tune & Beat-Align"
                              className="text-amber-400 hover:text-amber-300 font-semibold flex items-center gap-1"
                            >
                              <Sparkles className="w-3 h-3 text-amber-400" />
                              <span>Polish</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              targetUploadTrackRef.current = track.id;
                              fileInputRef.current?.click();
                            }}
                            className="text-slate-400 hover:text-slate-200 flex items-center gap-1"
                          >
                            <Upload className="w-3 h-3" />
                            <span>Import</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Right Interactive Waveform / Spectrogram Timeline Canvas */}
                    <div className="relative bg-[#0B0D10]" style={{ width: `${timelineWidthPx}px` }}>
                      <canvas
                        ref={(el) => {
                          canvasRefs.current[track.id] = el;
                        }}
                        width={canvasWidthPx}
                        height={146}
                        style={{ width: `${timelineWidthPx}px`, height: '146px' }}
                        onMouseDown={(e) => handleCanvasMouseDown(track, e)}
                        onMouseMove={(e) => handleCanvasMouseMove(track, e)}
                        onMouseUp={handleCanvasMouseUp}
                        onMouseLeave={handleCanvasMouseUp}
                        className={`block h-[146px] ${
                          toolMode === 'shift'
                            ? 'cursor-ew-resize'
                            : toolMode === 'zoom'
                            ? 'cursor-zoom-in'
                            : 'cursor-text'
                        }`}
                      />
                      <div
                        style={{ transform: `translateX(${playheadSec * pxPerSec}px)` }}
                        className="absolute top-0 bottom-0 left-0 w-[1.5px] bg-amber-400 pointer-events-none z-10 will-change-transform"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* 4. Wavacity Bottom Selection & Project Rate Toolbar */}
        <div className="px-4 py-2.5 bg-[#0F1217] border-t border-[#232833] flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-slate-400">
              <span>Project Rate (Hz):</span>
              <select
                value={projectRate}
                onChange={(e) => setProjectRate(Number(e.target.value) as 44100 | 48000)}
                className="px-2 py-1 rounded bg-[#13161B] border border-[#232833] text-xs font-mono text-slate-100"
              >
                <option value={44100}>44100</option>
                <option value={48000}>48000</option>
              </select>
            </label>

            <label className="flex items-center gap-2 text-slate-400">
              <span>Snap To:</span>
              <select
                value={snapMode}
                onChange={(e) => setSnapMode(e.target.value as 'off' | '0.1s' | '0.5s')}
                className="px-2 py-1 rounded bg-[#13161B] border border-[#232833] text-xs font-mono text-slate-100"
              >
                <option value="off">Off</option>
                <option value="0.1s">0.10 s</option>
                <option value="0.5s">0.50 s</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-5 font-mono text-[11px] tabular-nums">
            <div>
              <span className="text-slate-500 mr-1.5">Cursor:</span>
              <span className="text-amber-400">{formatTimecode(playheadSec)}</span>
            </div>
            <div>
              <span className="text-slate-500 mr-1.5">Sel Start:</span>
              <span className="text-slate-200">{formatTimecode(selectionStart)}</span>
            </div>
            <div>
              <span className="text-slate-500 mr-1.5">Sel End:</span>
              <span className="text-slate-200">
                {formatTimecode(selectionEnd)}
                {selectionEnd > selectionStart
                  ? ` (${(selectionEnd - selectionStart).toFixed(2)}s)`
                  : ''}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Real-Time Per-Track Effect Rack (Compressor, Delay, Reverb) */}
      {showEffectRack && (
        <div ref={effectRackRef}>
          <DawEffectRack
            tracks={tracks.map((t) => ({
              id: t.id,
              name: t.name,
              hasBuffer: Boolean(t.buffer),
              effects: t.effects,
            }))}
            selectedTrackId={selectedTrack?.id || tracks[0]?.id || 'trk_1'}
            projectBpm={exportBpm}
            isPlaying={isPlaying}
            compressorReductionDb={compReductionDb}
            bakingEffects={bakingEffects}
            onSelectTrack={(trackId) => setSelectedTrackId(trackId)}
            onUpdateTrackEffects={handleUpdateTrackEffects}
            onBakeTrackEffects={handleBakeTrackEffects}
          />
        </div>
      )}

      {/* AI Vocal Studio Polish & Beat Alignment Modal */}
      {showVocalPolishModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[#13161B] border border-[#2A313E] rounded-2xl max-w-2xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-5 shadow-2xl">
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 border-b border-[#232833] pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/50 flex items-center justify-center shrink-0 shadow-[0_0_15px_rgba(245,158,11,0.25)]">
                  <Sparkles className="w-5 h-5 text-amber-400" />
                </div>
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-100 flex items-center gap-2">
                    <span>AI Vocal Studio Polish &amp; Beat Alignment</span>
                    <span className="px-2 py-0.5 rounded bg-amber-500/20 text-[10px] font-mono text-amber-300 font-bold">
                      PRO
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Engineered for hoarse/bass vocals, off-pitch singing, and remixing tracks like &ldquo;Time&rdquo; by Toxic Lyrikali.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowVocalPolishModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-[#1B2028] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Target Track & Quick Presets */}
            <div className="space-y-3 bg-[#0B0D10] p-3.5 rounded-xl border border-[#232833]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <span>Target Vocal Track:</span>
                  <select
                    value={targetVocalTrackId}
                    onChange={(e) => setTargetVocalTrackId(e.target.value)}
                    className="ml-1 px-2.5 py-1 rounded bg-[#13161B] border border-[#2A313E] text-xs font-mono text-amber-300 font-bold focus:outline-none"
                  >
                    {tracks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} {t.buffer ? `(${t.buffer.duration.toFixed(1)}s)` : '(Empty)'}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* One-Click Presets */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                  Quick Vocal Presets:
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setVocalPolishSettings({
                        denoise: true,
                        denoiseThresholdDb: -40,
                        clarifyHoarseVoice: true,
                        autoTune: true,
                        scale: 'A minor',
                        tuneSpeed: 0.88,
                        beatAlign: true,
                        bpm: 112,
                        normalizeVolume: true,
                      });
                      setStatusMsg('Loaded "Time - Toxic Lyrikali Remix" vocal preset (A minor · 112 BPM).');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/50 text-[11px] font-semibold text-amber-300 transition-colors flex items-center gap-1"
                  >
                    <Music className="w-3 h-3 text-amber-400" />
                    <span>Time (Toxic Lyrikali Remix)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVocalPolishSettings((prev) => ({
                        ...prev,
                        clarifyHoarseVoice: true,
                        denoise: true,
                        denoiseThresholdDb: -38,
                        normalizeVolume: true,
                      }));
                      setStatusMsg('Loaded "Hoarse Bass De-Mud & Presence" preset.');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#141820] hover:bg-[#1C2230] border border-[#293040] text-[11px] font-medium text-slate-300 transition-colors"
                  >
                    Hoarse Bass De-Mud &amp; Presence
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVocalPolishSettings((prev) => ({
                        ...prev,
                        autoTune: true,
                        tuneSpeed: 1.0,
                        beatAlign: true,
                      }));
                      setStatusMsg('Loaded "Modern Hard Tune & Beat Lock" preset.');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#141820] hover:bg-[#1C2230] border border-[#293040] text-[11px] font-medium text-slate-300 transition-colors"
                  >
                    Hard Tune &amp; Trap Lock
                  </button>
                </div>
              </div>
            </div>

            {/* 4 Feature Parameter Cards */}
            <div className="space-y-3.5">
              {/* Feature 1: Background Noise & Mic Rumble */}
              <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-2">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={vocalPolishSettings.denoise}
                      onChange={(e) =>
                        setVocalPolishSettings((prev) => ({ ...prev, denoise: e.target.checked }))
                      }
                      className="rounded border-[#2A313E] text-amber-500 focus:ring-0"
                    />
                    <span className="text-xs font-semibold text-slate-200">
                      1. Background Noise Removal &amp; Mic De-Rumble
                    </span>
                  </label>
                  <span className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/30">
                    85Hz Cut + -28dB Room Gate
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed pl-6">
                  Removes handling thumps, sub-bass room rumble, and room hiss during non-singing pauses with a smooth-decay expander gate.
                </p>
                {vocalPolishSettings.denoise && (
                  <div className="pl-6 pt-1 flex items-center gap-3 text-xs">
                    <span className="text-slate-400 text-[11px]">Gate Sensitivity:</span>
                    <input
                      type="range"
                      min={-50}
                      max={-30}
                      step={2}
                      value={vocalPolishSettings.denoiseThresholdDb ?? -40}
                      onChange={(e) =>
                        setVocalPolishSettings((prev) => ({
                          ...prev,
                          denoiseThresholdDb: Number(e.target.value),
                        }))
                      }
                      className="studio-slider flex-1"
                    />
                    <span className="font-mono text-amber-400 text-[11px] w-12 text-right">
                      {vocalPolishSettings.denoiseThresholdDb ?? -40} dB
                    </span>
                  </div>
                )}
              </div>

              {/* Feature 2: Clear Audible Voice & Hoarse Bass De-Mud */}
              <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-2">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={vocalPolishSettings.clarifyHoarseVoice}
                      onChange={(e) =>
                        setVocalPolishSettings((prev) => ({
                          ...prev,
                          clarifyHoarseVoice: e.target.checked,
                        }))
                      }
                      className="rounded border-[#2A313E] text-amber-500 focus:ring-0"
                    />
                    <span className="text-xs font-semibold text-slate-200">
                      2. Clear Audible Voice &amp; Hoarse Bass De-Mud
                    </span>
                  </label>
                  <span className="text-[10px] font-mono text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/30">
                    Pro Vocal EQ &amp; Leveler
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed pl-6">
                  Tames muddy chest resonance (-5dB @ 240Hz), boosts diction clarity (+5dB @ 3.4kHz), adds studio air sheen (+3.5dB @ 10.5kHz), and smooths out loud boomy peaks with transparent optical compression.
                </p>
                <div className="pl-6 flex flex-wrap gap-1.5 pt-0.5">
                  <span className="px-2 py-0.5 rounded bg-[#161B24] border border-[#232833] text-[10px] font-mono text-slate-300">
                    -5dB @ 240Hz (De-Mud)
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#161B24] border border-[#232833] text-[10px] font-mono text-slate-300">
                    +5dB @ 3.4kHz (Presence)
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#161B24] border border-[#232833] text-[10px] font-mono text-slate-300">
                    +3.5dB @ 10.5kHz (Air)
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#161B24] border border-[#232833] text-[10px] font-mono text-slate-300">
                    -3dB @ 7kHz (De-Ess)
                  </span>
                </div>
              </div>

              {/* Feature 3: Auto-Tune Pitch Correction */}
              <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={vocalPolishSettings.autoTune}
                      onChange={(e) =>
                        setVocalPolishSettings((prev) => ({ ...prev, autoTune: e.target.checked }))
                      }
                      className="rounded border-[#2A313E] text-amber-500 focus:ring-0"
                    />
                    <span className="text-xs font-semibold text-slate-200">
                      3. Auto-Tune Pitch Correction (Fix Out-Of-Tune Singing)
                    </span>
                  </label>
                  <span className="text-[10px] font-mono text-cyan-400 bg-cyan-500/10 px-2 py-0.5 rounded border border-cyan-500/30">
                    Autocorrelation Pitch Shifter
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed pl-6">
                  Detects vocal pitch and snaps off-tune notes smoothly into the key of the track.
                </p>
                {vocalPolishSettings.autoTune && (
                  <div className="pl-6 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <label className="space-y-1">
                      <span className="text-[11px] text-slate-400 block">Musical Scale / Key:</span>
                      <select
                        value={vocalPolishSettings.scale || 'A minor'}
                        onChange={(e) =>
                          setVocalPolishSettings((prev) => ({
                            ...prev,
                            scale: e.target.value as 'A minor' | 'C major' | 'D minor' | 'G major' | 'Chromatic',
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded bg-[#13161B] border border-[#2A313E] text-xs font-mono text-amber-300 font-semibold"
                      >
                        <option value="A minor">A minor (Time - Toxic Lyrikali)</option>
                        <option value="C major">C major</option>
                        <option value="D minor">D minor</option>
                        <option value="G major">G major</option>
                        <option value="Chromatic">Chromatic (All 12 Notes)</option>
                      </select>
                    </label>

                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-slate-400">
                        <span>Correction Speed:</span>
                        <span className="font-mono text-amber-300">
                          {Math.round((vocalPolishSettings.tuneSpeed || 0.85) * 100)}% ({vocalPolishSettings.tuneSpeed && vocalPolishSettings.tuneSpeed > 0.9 ? 'Hard Tune' : 'Natural'})
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.3}
                        max={1.0}
                        step={0.05}
                        value={vocalPolishSettings.tuneSpeed ?? 0.85}
                        onChange={(e) =>
                          setVocalPolishSettings((prev) => ({
                            ...prev,
                            tuneSpeed: Number(e.target.value),
                          }))
                        }
                        className="studio-slider w-full"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Feature 4: Beat & Instrumental Alignment */}
              <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-2">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={vocalPolishSettings.beatAlign}
                      onChange={(e) =>
                        setVocalPolishSettings((prev) => ({ ...prev, beatAlign: e.target.checked }))
                      }
                      className="rounded border-[#2A313E] text-amber-500 focus:ring-0"
                    />
                    <span className="text-xs font-semibold text-slate-200">
                      4. Beat &amp; Instrumental Alignment (Align With Original Song)
                    </span>
                  </label>
                  <span className="text-[10px] font-mono text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/30">
                    Transient Beat-Lock
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed pl-6">
                  Analyzes vocal transient attacks and shifts the track offset to lock firmly onto the beat grid of the instrumentals.
                </p>
                {vocalPolishSettings.beatAlign && (
                  <div className="pl-6 flex items-center gap-3 pt-1">
                    <span className="text-[11px] text-slate-400">Song BPM:</span>
                    <input
                      type="number"
                      min={40}
                      max={240}
                      value={vocalPolishSettings.bpm || exportBpm || 112}
                      onChange={(e) =>
                        setVocalPolishSettings((prev) => ({
                          ...prev,
                          bpm: Number(e.target.value) || 112,
                        }))
                      }
                      className="w-20 px-2 py-1 rounded bg-[#13161B] border border-[#2A313E] text-xs font-mono text-amber-300 font-bold"
                    />
                    <span className="text-[10px] font-mono text-slate-500">
                      (112 BPM = &ldquo;Time&rdquo; by Toxic Lyrikali)
                    </span>
                  </div>
                )}
              </div>

              {/* Feature 5: Volume Normalization */}
              <div className="p-3 rounded-xl bg-[#0B0D10] border border-[#232833] flex items-center justify-between">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={vocalPolishSettings.normalizeVolume}
                    onChange={(e) =>
                      setVocalPolishSettings((prev) => ({
                        ...prev,
                        normalizeVolume: e.target.checked,
                      }))
                    }
                    className="rounded border-[#2A313E] text-amber-500 focus:ring-0"
                  />
                  <span className="text-xs font-medium text-slate-200">
                    5. Broadcast Normalization (-1.0 dBFS Peak Ceiling)
                  </span>
                </label>
                <span className="text-[10px] font-mono text-slate-400">Consistent Radio Output</span>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-[#232833]">
              <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={autoPolishOnRecord}
                  onChange={(e) => setAutoPolishOnRecord(e.target.checked)}
                  className="rounded border-[#2A313E] text-amber-500 focus:ring-0"
                />
                <span>Always Auto-Polish future mic recordings</span>
              </label>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setShowVocalPolishModal(false)}
                  className="flex-1 sm:flex-initial px-4 py-2 rounded-xl bg-[#141820] hover:bg-[#1C2230] text-slate-300 text-xs font-semibold border border-[#293040] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isPolishingVocal}
                  onClick={() => handleApplyVocalPolishToTrack(targetVocalTrackId)}
                  className="flex-1 sm:flex-initial px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-all shadow-lg hover:shadow-amber-500/20 disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{isPolishingVocal ? 'Polishing Vocals...' : 'Apply Vocal Magic Polish'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Export Project Modal */}
      {showExportModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[#13161B] border border-[#2A313E] rounded-2xl max-w-lg w-full p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between border-b border-[#232833] pb-4">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-100 flex items-center gap-2">
                  <Download className="w-5 h-5 text-amber-400" />
                  <span>Export Project Mixdown</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Render all active multitrack stems into a high-fidelity master audio file.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowExportModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-[#1B2028]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              {/* Format Selection */}
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-300">Audio Format:</span>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setExportFormat('wav')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      exportFormat === 'wav'
                        ? 'bg-amber-500/15 border-amber-500 text-amber-300 shadow'
                        : 'bg-[#0B0D10] border-[#232833] text-slate-400 hover:text-white'
                    }`}
                  >
                    <div className="font-bold text-xs">WAV (Lossless PCM)</div>
                    <div className="text-[10px] opacity-75 font-mono">16-bit · 44.1kHz Studio Master</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExportFormat('mp3')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      exportFormat === 'mp3'
                        ? 'bg-amber-500/15 border-amber-500 text-amber-300 shadow'
                        : 'bg-[#0B0D10] border-[#232833] text-slate-400 hover:text-white'
                    }`}
                  >
                    <div className="font-bold text-xs">MP3 (Compressed)</div>
                    <div className="text-[10px] opacity-75 font-mono">Web audio stream capture</div>
                  </button>
                </div>
              </div>

              {/* Metronome Inclusion */}
              <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-2">
                <label className="flex items-center justify-between cursor-pointer">
                  <div className="space-y-0.5">
                    <span className="text-xs font-semibold text-slate-200 block">
                      Include Metronome Click Track
                    </span>
                    <span className="text-[11px] text-slate-400 block">
                      Overlay rhythmic accented clicks aligned with project tempo
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={includeMetronome}
                    onChange={(e) => setIncludeMetronome(e.target.checked)}
                    className="rounded border-[#2A313E] text-amber-500 focus:ring-0"
                  />
                </label>

                {includeMetronome && (
                  <div className="pt-2 border-t border-[#1F2633] grid grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className="text-[11px] text-slate-400">Project BPM:</span>
                      <input
                        type="number"
                        min={40}
                        max={240}
                        value={exportBpm}
                        onChange={(e) => setExportBpm(Number(e.target.value) || 120)}
                        className="w-full px-2.5 py-1.5 rounded bg-[#13161B] border border-[#2A313E] text-xs font-mono text-amber-300 font-bold"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] text-slate-400">Beat Signature:</span>
                      <select
                        value={exportBeatSignature}
                        onChange={(e) => setExportBeatSignature(e.target.value as BeatSignature)}
                        className="w-full px-2.5 py-1.5 rounded bg-[#13161B] border border-[#2A313E] text-xs font-mono text-amber-300 font-semibold"
                      >
                        {(Object.keys(BEAT_SIGNATURE_CONFIG) as BeatSignature[]).map((sig) => (
                          <option key={sig} value={sig}>
                            {sig}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
              </div>
            </div>

            {renderingWav && longOpProgress && (
              <div
                className={`rounded-lg bg-[#0B0D10] border p-3 space-y-1.5 transition-colors ${
                  longOpHeartbeat.isStillProcessing
                    ? 'border-amber-400/75 shadow-[0_0_14px_rgba(251,191,36,0.18)]'
                    : 'border-amber-500/35'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                  <span className="text-amber-300 truncate">{longOpProgress.stage}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    {longOpHeartbeat.isStillProcessing && (
                      <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/50 text-amber-300 text-[10px] font-semibold animate-pulse">
                        Still Processing...
                      </span>
                    )}
                    <span className="text-emerald-300 font-bold tabular-nums">
                      {longOpProgress.percent}%
                    </span>
                  </div>
                </div>
                <div className="w-full h-2 rounded-full bg-[#1B2028] overflow-hidden">
                  <div
                    className={`h-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-150 ${
                      longOpHeartbeat.isStillProcessing ? 'animate-pulse' : ''
                    }`}
                    style={{ width: `${Math.max(5, Math.min(100, longOpProgress.percent))}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#232833]">
              <button
                type="button"
                onClick={() => setShowExportModal(false)}
                className="px-4 py-2 rounded-xl bg-[#141820] hover:bg-[#1C2230] text-slate-300 text-xs font-semibold border border-[#293040] transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={renderingWav}
                onClick={handleRunExportProject}
                className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-all shadow-lg hover:shadow-amber-500/20 disabled:opacity-50 flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{renderingWav ? `Rendering (${longOpProgress?.percent ?? 0}%)...` : `Render & Download .${exportFormat.toUpperCase()}`}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AI Stem Splitter Modal (Gemini Spectral AI + Fast Worker) */}
      {showStemSplitterModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#13161B] border border-[#2A313E] p-6 space-y-5 shadow-2xl text-slate-100">
            <div className="flex items-center justify-between border-b border-[#232833] pb-3">
              <div className="flex items-center gap-2">
                <Scissors className="w-5 h-5 text-cyan-400" />
                <h3 className="font-display text-lg font-bold">
                  AI Stem Splitter (Gemini Spectral AI)
                </h3>
              </div>
              <button
                type="button"
                disabled={isSplittingStems}
                onClick={() => setShowStemSplitterModal(false)}
                className="text-slate-400 hover:text-white disabled:opacity-40"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Instantly split any loaded song into 4 isolated live stems (Vocals, Drums, Bass, Other) using <strong className="text-cyan-300">Gemini Spectral AI</strong> crossover tuning paired with <strong className="text-emerald-300">Zero-Copy Native Web Audio Busses</strong>—runs directly in your browser&apos;s native audio engine with zero memory spikes and never freezes Firefox.
            </p>

            <div className="space-y-4 text-xs">
              <label className="space-y-1 block">
                <span className="text-slate-400 font-medium">Select DAW Track to Split:</span>
                <select
                  value={stemTargetTrackId}
                  disabled={isSplittingStems}
                  onChange={(e) => setStemTargetTrackId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#2A313E] text-slate-200 disabled:opacity-60"
                >
                  {tracks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} {t.buffer ? `(${t.buffer.duration.toFixed(1)}s)` : '(Empty)'}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 block">
                <span className="text-slate-400 font-medium">Separation Mode:</span>
                <select
                  value={stemSplitPreset}
                  disabled={isSplittingStems}
                  onChange={(e) => setStemSplitPreset(e.target.value as StemSplitPreset)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#2A313E] text-slate-200 disabled:opacity-60"
                >
                  <option value="balanced">Turbo Balanced (4 Clean Stems)</option>
                  <option value="vocal_focus">Vocal-Isolated Lead Focus</option>
                  <option value="club_drums">Punchy Drums &amp; 808 Bass Focus</option>
                  <option value="instrumental">Wide Stereo Instrumental Bed</option>
                </select>
              </label>

              <label className="space-y-1 block">
                <span className="text-slate-400 font-medium">Processing Pipeline:</span>
                <select
                  value={stemExtractionMode}
                  disabled={isSplittingStems}
                  onChange={(e) => setStemExtractionMode(e.target.value as 'instant' | 'streamed')}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#2A313E] text-slate-200 disabled:opacity-60"
                >
                  <option value="instant">Instant Zero-Copy Stem Busses (Real-Time)</option>
                  <option value="streamed">Chunked Streamed Extraction (4 Independent Clips)</option>
                </select>
              </label>

              <button
                type="button"
                role="switch"
                aria-checked={stemUseGeminiTuning}
                disabled={isSplittingStems}
                onClick={() => setStemUseGeminiTuning((v) => !v)}
                className="w-full px-3 py-2.5 rounded-lg bg-[#0B0D10] border border-[#2A313E] flex items-center justify-between gap-2 text-left disabled:opacity-60"
              >
                <div>
                  <div className="font-semibold text-slate-200">
                    Gemini Spectral AI Crossover Tuning
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Streams NDJSON crossover calibration from a lightweight acoustic fingerprint
                  </div>
                </div>
                <span
                  className={`w-9 h-5 rounded-full p-0.5 transition-colors inline-flex items-center shrink-0 ${
                    stemUseGeminiTuning ? 'bg-cyan-500 justify-end' : 'bg-[#252B36] justify-start'
                  }`}
                >
                  <span className="w-4 h-4 rounded-full bg-white shadow" />
                </span>
              </button>

              {isSplittingStems && stemProgress && (
                <div
                  className={`rounded-lg bg-[#0B0D10] border p-3 space-y-2 transition-colors ${
                    stemHeartbeat.isStillProcessing
                      ? 'border-amber-400/75 shadow-[0_0_18px_rgba(251,191,36,0.2)]'
                      : 'border-cyan-500/35'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                    <span className="text-cyan-300 truncate">{stemProgress.stage}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      {stemHeartbeat.isStillProcessing ? (
                        <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/50 text-amber-300 text-[10px] font-semibold flex items-center gap-1.5 animate-pulse">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping" />
                          <span>Still Processing... ({stemHeartbeat.secondsSinceProgress}s)</span>
                        </span>
                      ) : (
                        <span
                          className="text-[10px] text-emerald-400/90 flex items-center gap-1 tabular-nums"
                          title="WebWorker heartbeat signal active"
                        >
                          <Activity
                            className={`w-3 h-3 ${stemHeartbeat.workerAlive ? 'animate-pulse text-emerald-400' : 'text-slate-500'}`}
                          />
                          <span>#{stemHeartbeat.heartbeatSeq}</span>
                        </span>
                      )}
                      {stemProgress.chunkIndex !== undefined &&
                        stemProgress.totalChunks !== undefined && (
                          <span className="text-slate-400 tabular-nums">
                            {stemProgress.chunkIndex}/{stemProgress.totalChunks}
                          </span>
                        )}
                      <span className="text-emerald-300 font-bold tabular-nums">
                        {stemProgress.percent}%
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[#1B2028] overflow-hidden">
                    <div
                      className={`h-full transition-all duration-150 ${
                        stemHeartbeat.isStillProcessing
                          ? 'bg-gradient-to-r from-amber-400 via-cyan-400 to-amber-300 animate-pulse'
                          : 'bg-gradient-to-r from-cyan-400 via-sky-400 to-emerald-400'
                      }`}
                      style={{ width: `${Math.max(4, Math.min(100, stemProgress.percent))}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#232833]">
              {isSplittingStems ? (
                <button
                  type="button"
                  onClick={handleCancelStemSplitter}
                  className="px-4 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-200 text-xs font-semibold border border-red-500/35"
                >
                  Abort Stream
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowStemSplitterModal(false)}
                  className="px-4 py-2 rounded-xl bg-[#141820] hover:bg-[#1C2230] text-slate-300 text-xs font-semibold border border-[#293040]"
                >
                  Cancel
                </button>
              )}
              <button
                type="button"
                disabled={isSplittingStems}
                onClick={handleRunStemSplitter}
                className="px-5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold transition-all shadow-lg shadow-cyan-500/20 disabled:opacity-50 flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {isSplittingStems
                    ? `Streaming (${stemProgress?.percent ?? 0}%)...`
                    : 'Split into 4 Stems'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      <NeuralMasterModal
        isOpen={showNeuralMasterModal}
        onClose={() => setShowNeuralMasterModal(false)}
        trackName={selectedTrack?.name || 'Master Mix'}
        onApplyOptimalEq={(newEffects) => {
          handleUpdateTrackEffects(selectedTrackId, () => newEffects);
        }}
        onNotify={(msg) => setStatusMsg(msg)}
      />
    </div>
  );
}

