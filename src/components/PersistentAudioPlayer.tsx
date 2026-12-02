import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  ListMusic,
  Volume2,
  VolumeX,
  X,
  Disc3,
  Radio,
  Tv,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  Download,
  HardDrive,
  CheckCircle2,
  CircleDot,
  Square,
  SlidersHorizontal,
} from 'lucide-react';
import {
  attachExternalAudioStreamToRecorder,
  attachMediaElementToAnalyser,
  clearMasterPlaybackMetadata,
  ensureStudioAudioResumed,
  getMediaPlaybackCaptureStream,
  getStudioAnalyser,
  setKaraokeVocalSuppression,
  setMasterPlaybackMetadata,
} from '../audio/studioAudio';
import { registerMediaElementForOutput } from '../audio/audioOutputManager';
import {
  AUTO_RECORD_FORMAT_OPTIONS,
  type AutoRecordFormat,
  type CaptureProgressStage,
  canShareAudioFiles,
  finalizeAutoCapturedTrack,
  getBestMediaRecorderMimeType,
  saveOrShareAudioBlob,
  useAutoRecordSettings,
} from '../audio/autoCaptureManager';
import {
  publishRecorderBridgeState,
  resetRecorderBridgeState,
  subscribeRecorderCommands,
} from '../audio/recorderBridge';
import { Share2 } from 'lucide-react';
import { triggerFileDownload } from '../audio/exportEncoders';
import { getCachedBackendAvailability, resolveApiUrl } from '../services/apiClient';
import {
  type GlobalSearchTrack,
  type PersistentPlayerState,
  type RepeatMode,
} from '../types/discoverPlayer';

interface PersistentAudioPlayerProps {
  playerState: PersistentPlayerState | null;
  activeTab: string;
  repeatMode: RepeatMode;
  shuffleOn: boolean;
  onSwitchMode: (mode: 'preview' | 'full') => void;
  onSwitchStreamProvider?: (provider: 'audio' | 'youtube' | 'soundcloud') => void;
  onSelectYoutubeVersion: (videoId: string) => void;
  seekRequest?: { timeSec: number; nonce: number } | null;
  onToggleRepeat: () => void;
  onToggleShuffle: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onEnded: () => void;
  onSelectQueueIndex?: (index: number) => void;
  onOpenDiscover: () => void;
  onClose: () => void;
  onTimeUpdate?: (currentTime: number, duration: number, isPlaying: boolean) => void;
  isMobileAppLayout?: boolean;
  karaokeMode?: boolean;
}

function formatSec(sec: number): string {
  if (!sec || !Number.isFinite(sec)) return '0:00';
  const whole = Math.max(0, Math.floor(sec));
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function PersistentAudioPlayer({
  playerState,
  activeTab,
  repeatMode,
  shuffleOn,
  onSwitchMode,
  onSwitchStreamProvider,
  onSelectYoutubeVersion,
  seekRequest,
  onToggleRepeat,
  onToggleShuffle,
  onPrevious,
  onNext,
  onEnded,
  onSelectQueueIndex,
  onOpenDiscover,
  onClose,
  onTimeUpdate,
  isMobileAppLayout = false,
  karaokeMode = false,
}: PersistentAudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioNextRef = useRef<HTMLAudioElement | null>(null);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);
  const scIframeRef = useRef<HTMLIFrameElement | null>(null);
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  const onTimeUpdateRef = useRef(onTimeUpdate);
  onTimeUpdateRef.current = onTimeUpdate;

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(30);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [videoExpanded, setVideoExpanded] = useState(false);
  const [ytCategoryFilter, setYtCategoryFilter] = useState<'all' | 'music_video' | 'lyrics_video'>('all');
  const [queueExpanded, setQueueExpanded] = useState(false);
  const [crossfading, setCrossfading] = useState(false);

  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState(1.0);
  const [pitchShift, setPitchShift] = useState(0);
  const [showPitchModal, setShowPitchModal] = useState(false);

  const [autoRecordSettings, updateAutoRecordSettings] = useAutoRecordSettings();
  const captureFormat: AutoRecordFormat = autoRecordSettings.captureFormat;
  const captureFormatUpper = captureFormat.toUpperCase();
  const [showAutoSaveModal, setShowAutoSaveModal] = useState(false);
  const [isLiveRecording, setIsLiveRecording] = useState(false);
  const [isRecordingPaused, setIsRecordingPaused] = useState(false);
  const [recordedElapsedSec, setRecordedElapsedSec] = useState(0);
  const [recordedBytes, setRecordedBytes] = useState(0);
  const [visualizerBars, setVisualizerBars] = useState<number[]>(() => Array(12).fill(12));
  const [recordingModeLabel, setRecordingModeLabel] = useState<
    'web_audio' | 'tab_audio' | 'youtube_stream' | 'soundcloud_stream' | 'mdundo_stream' | 'idle'
  >('idle');
  const [captureBanner, setCaptureBanner] = useState<{
    status: 'saving' | 'saved' | 'error';
    stage?: CaptureProgressStage;
    title: string;
    message: string;
    blob?: Blob;
    fileName?: string;
    format?: AutoRecordFormat;
  } | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recorderMimeRef = useRef<string>('audio/webm');
  const recorderInstanceKeyRef = useRef<string | null>(null);
  const manualRecordingRequestedRef = useRef<boolean>(false);
  const capturedSessionKeysRef = useRef<Set<string>>(new Set());
  const sessionPlayedSecRef = useRef<number>(0);
  const preCrossfadeBlobPromiseRef = useRef<Promise<Blob | null> | null>(null);
  const sameOriginAudioReadyRef = useRef<boolean>(false);
  const externalCaptureCleanupRef = useRef<(() => void) | null>(null);
  const externalStreamRef = useRef<MediaStream | null>(null);
  const startCaptureNonceRef = useRef<number>(0);

  const playNonce = playerState?.playNonce ?? 0;
  const track = playerState?.track ?? null;
  const mode = playerState?.mode ?? 'preview';
  const activeYoutubeVideoId = playerState?.activeYoutubeVideoId ?? null;
  const activeSoundCloudPermalink =
    playerState?.activeSoundCloudPermalink || track?.soundcloudPermalink || null;
  const youtubeVersions = playerState?.youtubeVersions ?? [];
  const loadingFullStream = playerState?.loadingFullStream ?? false;
  const queue = playerState?.queue ?? [];
  const queueIndex = playerState?.queueIndex ?? 0;
  const queueLabel = playerState?.queueLabel;
  const isAlreadyOfflinePlayback = queueLabel === 'Offline Library';

  const instanceKey = `${track?.id ?? ''}::${playNonce}::${mode}`;
  const firedEndedKeyRef = useRef<string | null>(null);
  const instanceKeyRef = useRef(instanceKey);
  instanceKeyRef.current = instanceKey;

  const activeSessionSnapshotRef = useRef<{
    track: GlobalSearchTrack | null;
    mode: 'preview' | 'full';
    duration: number;
    instanceKey: string;
    isOffline: boolean;
  }>({
    track: null,
    mode: 'preview',
    duration: 30,
    instanceKey: '',
    isOffline: false,
  });

  const stopExternalCaptureStream = useCallback(() => {
    if (externalCaptureCleanupRef.current) {
      try {
        externalCaptureCleanupRef.current();
      } catch {
        // ignore cleanup error
      }
      externalCaptureCleanupRef.current = null;
    }
    if (externalStreamRef.current) {
      externalStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore stop error
        }
      });
      externalStreamRef.current = null;
    }
  }, []);

  const discardLiveCapture = useCallback(() => {
    startCaptureNonceRef.current += 1;
    const rec = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (rec) {
      rec.ondataavailable = null;
      rec.onstop = null;
      try {
        if (rec.state !== 'inactive') rec.stop();
      } catch {
        // ignore stop failure
      }
    }
    stopExternalCaptureStream();
    recordedChunksRef.current = [];
    recorderInstanceKeyRef.current = null;
    manualRecordingRequestedRef.current = false;
    preCrossfadeBlobPromiseRef.current = null;
    setIsLiveRecording(false);
    setIsRecordingPaused(false);
    setRecordingModeLabel('idle');
    setRecordedElapsedSec(0);
    setRecordedBytes(0);
  }, [stopExternalCaptureStream]);

  const stopAndCollectRecordedBlob = useCallback((): Promise<Blob | null> => {
    const rec = mediaRecorderRef.current;
    const mime = recorderMimeRef.current || 'audio/webm';
    setIsRecordingPaused(false);
    if (!rec) {
      stopExternalCaptureStream();
      setRecordingModeLabel('idle');
      if (recordedChunksRef.current.length > 0) {
        const blob = new Blob(recordedChunksRef.current, { type: mime });
        recordedChunksRef.current = [];
        setIsLiveRecording(false);
        return Promise.resolve(blob);
      }
      setIsLiveRecording(false);
      return Promise.resolve(null);
    }

    if (rec.state === 'inactive') {
      mediaRecorderRef.current = null;
      stopExternalCaptureStream();
      setRecordingModeLabel('idle');
      const chunks = recordedChunksRef.current;
      recordedChunksRef.current = [];
      setIsLiveRecording(false);
      return Promise.resolve(chunks.length > 0 ? new Blob(chunks, { type: mime }) : null);
    }

    return new Promise<Blob | null>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        mediaRecorderRef.current = null;
        stopExternalCaptureStream();
        setRecordingModeLabel('idle');
        const chunks = recordedChunksRef.current;
        recordedChunksRef.current = [];
        setIsLiveRecording(false);
        resolve(chunks.length > 0 ? new Blob(chunks, { type: rec.mimeType || mime }) : null);
      };
      rec.onstop = finish;
      try {
        rec.requestData?.();
      } catch {
        // ignore requestData unsupported
      }
      try {
        rec.stop();
      } catch {
        finish();
      }
      window.setTimeout(finish, 900);
    });
  }, [stopExternalCaptureStream]);

  const handleAutoCaptureFinalize = useCallback(
    async (
      capturedTrack: GlobalSearchTrack,
      capturedMode: 'preview' | 'full',
      capturedDurationSec: number,
      forceSave = false,
      preferRecordedBlob: boolean | 'auto' = false
    ) => {
      const wasManual = manualRecordingRequestedRef.current;
      const shouldRun =
        forceSave ||
        wasManual ||
        (!isAlreadyOfflinePlayback &&
          (autoRecordSettings.autoRecordToOffline || autoRecordSettings.autoExportToPc));

      let recordedBlob: Blob | null = null;
      if (preCrossfadeBlobPromiseRef.current) {
        recordedBlob = await preCrossfadeBlobPromiseRef.current;
        preCrossfadeBlobPromiseRef.current = null;
      } else {
        recordedBlob = await stopAndCollectRecordedBlob();
      }

      if (!shouldRun) return;

      const resolvedPreferRecorded =
        preferRecordedBlob === 'auto'
          ? Boolean(recordedBlob && recordedBlob.size >= 1024)
          : Boolean(preferRecordedBlob && recordedBlob && recordedBlob.size >= 1024);

      const fmtLabel = captureFormat.toUpperCase();
      setCaptureBanner({
        status: 'saving',
        stage: 'resolving',
        title: capturedTrack.title,
        message: resolvedPreferRecorded
          ? `Encoding recorded stream for "${capturedTrack.title}" (.${fmtLabel}) → Offline Library...`
          : `Auto-capturing "${capturedTrack.title}" (.${fmtLabel}) → Offline Library & Device...`,
        format: captureFormat,
      });

      const result = await finalizeAutoCapturedTrack({
        track: capturedTrack,
        mode: capturedMode,
        recordedBlob,
        recordedDurationSec: capturedDurationSec,
        autoSaveOffline: forceSave || wasManual ? true : autoRecordSettings.autoRecordToOffline,
        autoExportPc: autoRecordSettings.autoExportToPc,
        format: captureFormat,
        forceSave: forceSave || wasManual,
        preferRecordedBlob: resolvedPreferRecorded,
        onProgress: (stage, detail) => {
          setCaptureBanner({
            status: 'saving',
            stage,
            title: capturedTrack.title,
            message: detail,
            format: captureFormat,
          });
        },
      });

      if (result.status === 'saved') {
        const savedExt = (result.format || captureFormat).toUpperCase();
        const destSummary =
          result.savedToOffline && result.exportedToPc
            ? `Saved to Offline Library + downloaded (.${savedExt})`
            : result.exportedToPc
            ? `Downloaded (.${savedExt}) to device`
            : `Saved (.${savedExt}) to Offline Library`;
        setCaptureBanner({
          status: 'saved',
          title: capturedTrack.title,
          message: `${capturedTrack.title} · ${destSummary}`,
          blob: result.blob,
          fileName: result.fileName,
          format: result.format || captureFormat,
        });
      } else if (result.status === 'failed') {
        setCaptureBanner({
          status: 'error',
          title: capturedTrack.title,
          message: result.reason || `Unable to auto-save "${capturedTrack.title}".`,
          format: captureFormat,
        });
      } else {
        setCaptureBanner(null);
      }
      manualRecordingRequestedRef.current = false;
      setRecordedElapsedSec(0);
      setRecordedBytes(0);
    },
    [
      isAlreadyOfflinePlayback,
      autoRecordSettings.autoRecordToOffline,
      autoRecordSettings.autoExportToPc,
      captureFormat,
      stopAndCollectRecordedBlob,
    ]
  );

  const triggerEndedOnce = useCallback(() => {
    const key = instanceKeyRef.current;
    if (!key || firedEndedKeyRef.current === key) return;
    firedEndedKeyRef.current = key;
    if (track && !capturedSessionKeysRef.current.has(key)) {
      capturedSessionKeysRef.current.add(key);
      const preferRec = manualRecordingRequestedRef.current ? 'auto' : false;
      void handleAutoCaptureFinalize(track, mode, duration, false, preferRec);
    }
    onEndedRef.current();
  }, [track, mode, duration, handleAutoCaptureFinalize]);

  useEffect(() => {
    const prevSnap = activeSessionSnapshotRef.current;
    firedEndedKeyRef.current = null;
    if (prevSnap.instanceKey && prevSnap.instanceKey !== instanceKey) {
      const hasRecordedAudio =
        recordedChunksRef.current.length > 0 ||
        (mediaRecorderRef.current !== null && mediaRecorderRef.current.state !== 'inactive');
      const playedLongEnough = sessionPlayedSecRef.current >= 1.5;
      const notYetCaptured = !capturedSessionKeysRef.current.has(prevSnap.instanceKey);
      const shouldSavePrevious =
        prevSnap.track &&
        !prevSnap.isOffline &&
        notYetCaptured &&
        (hasRecordedAudio || playedLongEnough || manualRecordingRequestedRef.current) &&
        (manualRecordingRequestedRef.current ||
          autoRecordSettings.autoRecordToOffline ||
          autoRecordSettings.autoExportToPc);

      if (shouldSavePrevious && prevSnap.track) {
        const snapTrack = prevSnap.track;
        const snapMode = prevSnap.mode;
        const snapDuration = prevSnap.duration;
        const wasManual = manualRecordingRequestedRef.current;
        capturedSessionKeysRef.current.add(prevSnap.instanceKey);
        recorderInstanceKeyRef.current = null;
        void handleAutoCaptureFinalize(
          snapTrack,
          snapMode,
          Math.max(recordedElapsedSec, sessionPlayedSecRef.current, snapDuration),
          wasManual,
          wasManual ? 'auto' : false
        );
      } else {
        discardLiveCapture();
      }
      sessionPlayedSecRef.current = 0;
    }
    activeSessionSnapshotRef.current = {
      track,
      mode,
      duration,
      instanceKey,
      isOffline: isAlreadyOfflinePlayback,
    };
  }, [
    instanceKey,
    track,
    mode,
    duration,
    isAlreadyOfflinePlayback,
    recordedElapsedSec,
    autoRecordSettings.autoRecordToOffline,
    autoRecordSettings.autoExportToPc,
    handleAutoCaptureFinalize,
    discardLiveCapture,
  ]);

  useEffect(() => {
    return () => {
      discardLiveCapture();
    };
  }, [discardLiveCapture]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = playbackSpeed * Math.pow(2, pitchShift / 12);
    if ('preservesPitch' in el) {
      (el as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = pitchShift === 0;
    }
  }, [playbackSpeed, pitchShift]);

  useEffect(() => {
    const cleanMain = registerMediaElementForOutput(audioRef.current);
    const cleanNext = registerMediaElementForOutput(audioNextRef.current);
    return () => {
      cleanMain();
      cleanNext();
    };
  }, [Boolean(playerState && track)]);

  const lastReportedPlayerStateRef = useRef<{ time: number; duration: number; isPlaying: boolean }>({
    time: -1,
    duration: -1,
    isPlaying: false,
  });

  useEffect(() => {
    const reportedTime = isScrubbing ? scrubTime : currentTime;
    const last = lastReportedPlayerStateRef.current;
    if (
      last.isPlaying !== isPlaying ||
      Math.abs(last.duration - duration) > 0.25 ||
      Math.abs(last.time - reportedTime) > 0.05
    ) {
      lastReportedPlayerStateRef.current = {
        time: reportedTime,
        duration,
        isPlaying,
      };
      onTimeUpdateRef.current?.(reportedTime, duration, isPlaying);
    }
  }, [currentTime, duration, isPlaying, isScrubbing, scrubTime]);

  useEffect(() => {
    if (track && isPlaying) {
      setMasterPlaybackMetadata({
        artist: track.artist || 'Unknown Artist',
        title: track.title || 'Untitled Track',
        source: 'Global Player',
        isPlaying: true,
      });
    } else {
      clearMasterPlaybackMetadata('Global Player');
    }
  }, [track?.id, track?.artist, track?.title, isPlaying]);

  const effectiveProvider: 'audio' | 'youtube' | 'soundcloud' = (() => {
    if (!track || mode === 'preview') return 'audio';
    const requested = playerState?.activeStreamProvider;
    if (requested === 'youtube' && (activeYoutubeVideoId || youtubeVersions.length > 0)) return 'youtube';
    if (requested === 'soundcloud' && activeSoundCloudPermalink) return 'soundcloud';
    if (requested === 'audio' && track.fullAudioUrl) return 'audio';
    if (track.fullAudioUrl) return 'audio';
    if (activeSoundCloudPermalink && !activeYoutubeVideoId) return 'soundcloud';
    if (activeYoutubeVideoId) return 'youtube';
    if (activeSoundCloudPermalink) return 'soundcloud';
    return 'audio';
  })();

  const isSoundCloudWidgetMode = Boolean(
    track && mode === 'full' && effectiveProvider === 'soundcloud' && activeSoundCloudPermalink
  );
  const isYoutubeFullMode = Boolean(
    track && mode === 'full' && effectiveProvider === 'youtube' && activeYoutubeVideoId
  );
  const isNativeAudioMode = Boolean(
    track &&
      effectiveProvider === 'audio' &&
      (mode === 'preview' || Boolean(track.fullAudioUrl) || track.source === 'catalog')
  );

  // Synchronize real-time Web Audio Karaoke Vocal Suppression DSP whenever karaokeMode or playback changes
  useEffect(() => {
    setKaraokeVocalSuppression(Boolean(karaokeMode && isNativeAudioMode));
    return () => {
      setKaraokeVocalSuppression(false);
    };
  }, [karaokeMode, isNativeAudioMode]);

  const sendScCommand = useCallback((method: string, value?: unknown) => {
    const win = scIframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      JSON.stringify(value !== undefined ? { method, value } : { method }),
      '*'
    );
  }, []);

  const sendYtCommand = useCallback((func: string, args: unknown[] = []) => {
    const win = ytIframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      JSON.stringify({
        event: 'command',
        func,
        args,
      }),
      '*'
    );
  }, []);

  // Load & play native HTML5 <audio> with seamless crossfade when approaching track end
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;

    if (!track || !isNativeAudioMode) {
      el.pause();
      if (audioNextRef.current) audioNextRef.current.pause();
      return;
    }

    const rawUrl =
      mode === 'full' && track.fullAudioUrl ? track.fullAudioUrl : track.previewUrl;
    if (!rawUrl) {
      el.pause();
      setIsPlaying(false);
      return;
    }

    const isLocalBlob = rawUrl.startsWith('blob:') || rawUrl.startsWith('data:');
    const backendUp = getCachedBackendAvailability() !== false;
    const isDirectMdundoStream =
      !isLocalBlob &&
      backendUp &&
      Boolean(track.mdundoTrackId) &&
      (mode === 'full' || rawUrl.includes('mdundo.com/stream/'));
    const resolvedSrc = isLocalBlob
      ? rawUrl
      : isDirectMdundoStream
      ? resolveApiUrl(`/api/mdundo/stream/${encodeURIComponent(track.mdundoTrackId!)}`)
      : rawUrl.startsWith('/api/')
      ? resolveApiUrl(rawUrl)
      : !backendUp
      ? rawUrl
      : resolveApiUrl(`/api/discover/preview-proxy?url=${encodeURIComponent(rawUrl)}`);

    setCurrentTime(0);
    setDuration(
      mode === 'full' && track.durationSec > 0 ? track.durationSec : 30
    );
    setCrossfading(false);

    // If audioNext was running a crossfade, swap roles or reset
    if (audioNextRef.current) {
      audioNextRef.current.pause();
      audioNextRef.current.currentTime = 0;
    }

    if (el.src !== `${window.location.origin}${resolvedSrc}` && el.src !== resolvedSrc) {
      el.src = resolvedSrc;
    } else {
      try {
        el.currentTime = 0;
      } catch {
        // ignore seek error before metadata
      }
    }

    el.volume = muted ? 0 : volume;
    const isSameOriginSrc =
      isLocalBlob ||
      resolvedSrc.startsWith('/') ||
      (typeof window !== 'undefined' && resolvedSrc.startsWith(window.location.origin));
    sameOriginAudioReadyRef.current = isSameOriginSrc;
    if (isSameOriginSrc) {
      attachMediaElementToAnalyser(el);
    }

    el.play()
      .then(() => setIsPlaying(true))
      .catch(() => {
        if (!isLocalBlob && el.src !== rawUrl) {
          sameOriginAudioReadyRef.current = false;
          el.src = rawUrl;
          el.play()
            .then(() => setIsPlaying(true))
            .catch(() => setIsPlaying(false));
        } else {
          setIsPlaying(false);
        }
      });
  }, [track?.id, track?.previewUrl, track?.fullAudioUrl, track?.source, mode, isNativeAudioMode, playNonce]);

  const ensureLiveCaptureStarted = useCallback(
    async (forceManualStart = false) => {
      if (!track || !isNativeAudioMode) return;
      if (!forceManualStart && isAlreadyOfflinePlayback) return;
      if (
        !forceManualStart &&
        !autoRecordSettings.autoRecordToOffline &&
        !autoRecordSettings.autoExportToPc
      ) {
        return;
      }
      if (typeof MediaRecorder === 'undefined') return;

      const existing = mediaRecorderRef.current;
      if (existing && recorderInstanceKeyRef.current === instanceKeyRef.current) {
        await ensureStudioAudioResumed();
        if (existing.state === 'paused') {
          try {
            existing.resume();
            setIsLiveRecording(true);
            setIsRecordingPaused(false);
          } catch {
            // ignore resume error
          }
        }
        return;
      }

      const captureAttemptNonce = ++startCaptureNonceRef.current;
      const expectedInstanceKey = instanceKeyRef.current;

      await ensureStudioAudioResumed();
      if (
        captureAttemptNonce !== startCaptureNonceRef.current ||
        expectedInstanceKey !== instanceKeyRef.current
      ) {
        return;
      }

      let stream: MediaStream | null = null;
      if (sameOriginAudioReadyRef.current) {
        stream = getMediaPlaybackCaptureStream();
      } else {
        const el = audioRef.current as
          | (HTMLAudioElement & {
              captureStream?: () => MediaStream;
              mozCaptureStream?: () => MediaStream;
            })
          | null;
        const directStream = el?.captureStream?.() || el?.mozCaptureStream?.() || null;
        if (directStream && directStream.getAudioTracks().length > 0) {
          stream = directStream;
        }
      }

      if (!stream || stream.getAudioTracks().length === 0) return;

      try {
        discardLiveCapture();
        if (forceManualStart) {
          manualRecordingRequestedRef.current = true;
        }
        const preferredMime = getBestMediaRecorderMimeType();
        const options: MediaRecorderOptions = preferredMime
          ? { mimeType: preferredMime, audioBitsPerSecond: 256_000 }
          : { audioBitsPerSecond: 256_000 };
        const recorder = new MediaRecorder(stream, options);
        recorderMimeRef.current = recorder.mimeType || preferredMime || 'audio/webm';
        recordedChunksRef.current = [];
        recorderInstanceKeyRef.current = instanceKeyRef.current;
        setRecordedElapsedSec(0);
        setRecordedBytes(0);
        recorder.ondataavailable = (evt) => {
          if (evt.data && evt.data.size > 0) {
            recordedChunksRef.current.push(evt.data);
            setRecordedBytes((prev) => prev + evt.data.size);
          }
        };
        recorder.start(500);
        mediaRecorderRef.current = recorder;
        setIsLiveRecording(true);
        setIsRecordingPaused(false);
        setRecordingModeLabel(track.mdundoTrackId ? 'mdundo_stream' : 'web_audio');
      } catch {
        // Fallback so mobile browsers without MediaRecorder stream capture still auto-capture on end/switch
        setIsLiveRecording(true);
        setIsRecordingPaused(false);
        setRecordingModeLabel(track.mdundoTrackId ? 'mdundo_stream' : 'web_audio');
      }
    },
    [
      track,
      isNativeAudioMode,
      isAlreadyOfflinePlayback,
      autoRecordSettings.autoRecordToOffline,
      autoRecordSettings.autoExportToPc,
      discardLiveCapture,
    ]
  );

  // Arm visual live stream capture indicator when YouTube or SoundCloud online stream plays (works on all touchscreens & desktops)
  useEffect(() => {
    if (!track || isAlreadyOfflinePlayback) return;
    if (!(autoRecordSettings.autoRecordToOffline || autoRecordSettings.autoExportToPc)) return;
    if (!isYoutubeFullMode && !isSoundCloudWidgetMode) return;
    if (recordingModeLabel === 'tab_audio') return;

    if (isPlaying) {
      recorderInstanceKeyRef.current = instanceKey;
      setIsLiveRecording(true);
      setIsRecordingPaused(false);
      setRecordingModeLabel(isYoutubeFullMode ? 'youtube_stream' : 'soundcloud_stream');
    } else if (isLiveRecording) {
      setIsRecordingPaused(true);
    }
  }, [
    track,
    instanceKey,
    isAlreadyOfflinePlayback,
    isYoutubeFullMode,
    isSoundCloudWidgetMode,
    isPlaying,
    isLiveRecording,
    recordingModeLabel,
    autoRecordSettings.autoRecordToOffline,
    autoRecordSettings.autoExportToPc,
  ]);

  // Live elapsed timer + AnalyserNode frequency visualizer loop for active recording / online stream tracking
  useEffect(() => {
    if (isPlaying && track && !isAlreadyOfflinePlayback) {
      const playSecTimer = window.setInterval(() => {
        sessionPlayedSecRef.current += 0.25;
      }, 250);
      return () => window.clearInterval(playSecTimer);
    }
    return undefined;
  }, [isPlaying, track, isAlreadyOfflinePlayback]);

  useEffect(() => {
    if (!isLiveRecording || isRecordingPaused) {
      setVisualizerBars(Array(12).fill(14));
      return;
    }

    const tickInterval = window.setInterval(() => {
      if (
        mediaRecorderRef.current?.state === 'recording' ||
        recordingModeLabel === 'youtube_stream' ||
        recordingModeLabel === 'soundcloud_stream' ||
        recordingModeLabel === 'mdundo_stream' ||
        (isNativeAudioMode && isPlaying)
      ) {
        setRecordedElapsedSec((prev) => prev + 0.25);
      }
    }, 250);

    let rafId = 0;
    let frameStep = 0;
    const freqBins = new Uint8Array(64);
    const updateMeters = () => {
      frameStep += 1;
      const analyser = getStudioAnalyser();
      const isStreamMonitorMode =
        recordingModeLabel === 'youtube_stream' ||
        recordingModeLabel === 'soundcloud_stream' ||
        !mediaRecorderRef.current;

      if (isStreamMonitorMode) {
        if (frameStep % 4 === 0) {
          const bars: number[] = [];
          for (let i = 0; i < 12; i++) {
            const wave = Math.abs(Math.sin(frameStep * 0.08 + i * 0.65));
            bars.push(Math.round(22 + wave * 68));
          }
          setVisualizerBars(bars);
        }
      } else if (analyser) {
        analyser.getByteFrequencyData(freqBins);
        const bars: number[] = [];
        const stride = Math.max(1, Math.floor(freqBins.length / 12));
        for (let i = 0; i < 12; i++) {
          let sum = 0;
          for (let j = 0; j < stride; j++) {
            sum += freqBins[i * stride + j] || 0;
          }
          const avg = sum / stride;
          bars.push(Math.max(14, Math.min(100, Math.round((avg / 255) * 100))));
        }
        setVisualizerBars(bars);
      }
      rafId = window.requestAnimationFrame(updateMeters);
    };
    rafId = window.requestAnimationFrame(updateMeters);

    return () => {
      window.clearInterval(tickInterval);
      window.cancelAnimationFrame(rafId);
    };
  }, [isLiveRecording, isRecordingPaused, recordingModeLabel, isNativeAudioMode, isPlaying]);

  const startTabAudioLiveCapture = useCallback(async (): Promise<boolean> => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getDisplayMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      return false;
    }

    try {
      await ensureStudioAudioResumed();
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        ...({ preferCurrentTab: true } as Record<string, unknown>),
      } as DisplayMediaStreamOptions);

      // Stop video track immediately so we only record clean tab audio
      displayStream.getVideoTracks().forEach((vt) => {
        try {
          vt.stop();
        } catch {
          // ignore
        }
      });

      const audioTracks = displayStream.getAudioTracks();
      if (audioTracks.length === 0) {
        displayStream.getTracks().forEach((t) => t.stop());
        return false;
      }

      const audioOnlyStream = new MediaStream(audioTracks);
      discardLiveCapture();
      manualRecordingRequestedRef.current = true;
      externalStreamRef.current = audioOnlyStream;
      externalCaptureCleanupRef.current = attachExternalAudioStreamToRecorder(audioOnlyStream);

      const preferredMime = getBestMediaRecorderMimeType();
      const options: MediaRecorderOptions = preferredMime
        ? { mimeType: preferredMime, audioBitsPerSecond: 256_000 }
        : { audioBitsPerSecond: 256_000 };
      const recorder = new MediaRecorder(audioOnlyStream, options);
      recorderMimeRef.current = recorder.mimeType || preferredMime || 'audio/webm';
      recordedChunksRef.current = [];
      recorderInstanceKeyRef.current = instanceKeyRef.current;
      setRecordedElapsedSec(0);
      setRecordedBytes(0);

      recorder.ondataavailable = (evt) => {
        if (evt.data && evt.data.size > 0) {
          recordedChunksRef.current.push(evt.data);
          setRecordedBytes((prev) => prev + evt.data.size);
        }
      };

      audioTracks[0].onended = () => {
        if (mediaRecorderRef.current?.state === 'recording' && activeSessionSnapshotRef.current.track) {
          void handleAutoCaptureFinalize(
            activeSessionSnapshotRef.current.track,
            activeSessionSnapshotRef.current.mode,
            Math.max(1, activeSessionSnapshotRef.current.duration),
            true,
            'auto'
          );
        }
      };

      recorder.start(500);
      mediaRecorderRef.current = recorder;
      setIsLiveRecording(true);
      setIsRecordingPaused(false);
      setRecordingModeLabel('tab_audio');
      setCaptureBanner(null);
      return true;
    } catch {
      return false;
    }
  }, [discardLiveCapture, handleAutoCaptureFinalize]);

  const handleToggleRecording = useCallback(() => {
    if (!track) return;
    if (isLiveRecording) {
      if (instanceKeyRef.current) {
        capturedSessionKeysRef.current.add(instanceKeyRef.current);
      }
      void handleAutoCaptureFinalize(
        track,
        mode,
        Math.max(recordedElapsedSec, duration),
        true,
        'auto'
      );
      return;
    }

    // Enable auto-save to IndexedDB and start live recording immediately
    if (!autoRecordSettings.autoRecordToOffline) {
      updateAutoRecordSettings({ autoRecordToOffline: true });
    }

    if (isNativeAudioMode) {
      const el = audioRef.current;
      if (el && el.paused) {
        if (sameOriginAudioReadyRef.current) {
          attachMediaElementToAnalyser(el);
        }
        el.play()
          .then(() => {
            setIsPlaying(true);
            void ensureLiveCaptureStarted(true);
          })
          .catch(() => {
            setIsPlaying(false);
          });
      } else {
        void ensureLiveCaptureStarted(true);
      }
    } else {
      // For YouTube / SoundCloud streams: attempt Tab Audio on supporting desktops, or instant server capture on phones/tablets
      void (async () => {
        const startedTabCapture = await startTabAudioLiveCapture();
        if (!startedTabCapture) {
          if (instanceKeyRef.current) {
            capturedSessionKeysRef.current.add(instanceKeyRef.current);
          }
          await handleAutoCaptureFinalize(track, mode, duration, true, false);
        }
      })();
    }
  }, [
    track,
    mode,
    duration,
    isLiveRecording,
    recordedElapsedSec,
    isNativeAudioMode,
    autoRecordSettings.autoRecordToOffline,
    updateAutoRecordSettings,
    ensureLiveCaptureStarted,
    startTabAudioLiveCapture,
    handleAutoCaptureFinalize,
  ]);

  // Keep native audio, YouTube & SoundCloud volume/mute synced
  useEffect(() => {
    const el = audioRef.current;
    if (el) {
      el.volume = muted ? 0 : volume;
    }
    if (isYoutubeFullMode && activeYoutubeVideoId) {
      sendYtCommand(muted ? 'mute' : 'unMute');
      sendYtCommand('setVolume', [Math.round((muted ? 0 : volume) * 100)]);
    }
    if (isSoundCloudWidgetMode && activeSoundCloudPermalink) {
      sendScCommand('setVolume', Math.round((muted ? 0 : volume) * 100));
    }
  }, [
    volume,
    muted,
    isYoutubeFullMode,
    activeYoutubeVideoId,
    isSoundCloudWidgetMode,
    activeSoundCloudPermalink,
    sendYtCommand,
    sendScCommand,
  ]);

  // Replay YouTube or SoundCloud stream from 0 when playNonce increments on same track (Repeat One)
  useEffect(() => {
    if (!playNonce) return;
    if (isYoutubeFullMode && activeYoutubeVideoId) {
      setCurrentTime(0);
      sendYtCommand('seekTo', [0, true]);
      sendYtCommand('playVideo');
      setIsPlaying(true);
    } else if (isSoundCloudWidgetMode && activeSoundCloudPermalink) {
      setCurrentTime(0);
      sendScCommand('seekTo', 0);
      sendScCommand('play');
      setIsPlaying(true);
    }
  }, [playNonce, isYoutubeFullMode, activeYoutubeVideoId, isSoundCloudWidgetMode, activeSoundCloudPermalink, sendYtCommand, sendScCommand]);

  // Listen to SoundCloud Widget postMessage events
  useEffect(() => {
    if (!isSoundCloudWidgetMode || !activeSoundCloudPermalink) return;
    setCurrentTime(0);
    setDuration(track?.durationSec && track.durationSec > 0 ? track.durationSec : 180);
    setIsPlaying(true);

    const onScMessage = (e: MessageEvent) => {
      if (typeof e.origin === 'string' && !e.origin.includes('soundcloud.com')) return;
      if (typeof e.data !== 'string') return;
      try {
        const msg = JSON.parse(e.data) as {
          method?: string;
          value?: { currentPosition?: number } | number;
        };
        if (msg.method === 'playProgress' && typeof msg.value === 'object' && msg.value) {
          if (typeof msg.value.currentPosition === 'number' && !isScrubbing) {
            setCurrentTime(msg.value.currentPosition / 1000);
          }
        } else if (msg.method === 'getDuration' && typeof msg.value === 'number' && msg.value > 0) {
          setDuration(msg.value / 1000);
        } else if (msg.method === 'play') {
          setIsPlaying(true);
        } else if (msg.method === 'pause') {
          setIsPlaying(false);
        } else if (msg.method === 'finish') {
          setIsPlaying(false);
          triggerEndedOnce();
        }
      } catch {
        // ignore non-JSON widget messages
      }
    };

    window.addEventListener('message', onScMessage);
    return () => window.removeEventListener('message', onScMessage);
  }, [isSoundCloudWidgetMode, activeSoundCloudPermalink, track?.durationSec, isScrubbing, triggerEndedOnce]);

  // Listen to YouTube IFrame API postMessage events for real-time timecode, duration & play state
  useEffect(() => {
    if (!isYoutubeFullMode || !activeYoutubeVideoId) return;

    setCurrentTime(0);
    setDuration(track?.durationSec && track.durationSec > 0 ? track.durationSec : 180);
    setIsPlaying(true);

    const onMessage = (e: MessageEvent) => {
      if (
        typeof e.origin === 'string' &&
        !e.origin.includes('youtube.com') &&
        !e.origin.includes('youtube-nocookie.com')
      ) {
        return;
      }
      if (typeof e.data !== 'string') return;
      try {
        const parsed = JSON.parse(e.data) as {
          event?: string;
          info?: {
            currentTime?: number;
            duration?: number;
            playerState?: number;
          };
        };
        if (parsed.event === 'infoDelivery' && parsed.info) {
          if (typeof parsed.info.currentTime === 'number' && !isScrubbing) {
            setCurrentTime(parsed.info.currentTime);
          }
          if (typeof parsed.info.duration === 'number' && parsed.info.duration > 0) {
            setDuration(parsed.info.duration);
          }
          if (typeof parsed.info.playerState === 'number') {
            if (parsed.info.playerState === 1) {
              setIsPlaying(true);
            } else if (parsed.info.playerState === 2) {
              setIsPlaying(false);
            } else if (parsed.info.playerState === 0) {
              setIsPlaying(false);
              triggerEndedOnce();
            }
          }
        }
      } catch {
        // Ignore non-JSON iframe messages
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [isYoutubeFullMode, activeYoutubeVideoId, track?.durationSec, isScrubbing, triggerEndedOnce]);

  const handleTogglePlayPause = useCallback(() => {
    if (!track) return;
    if (isNativeAudioMode) {
      const el = audioRef.current;
      if (!el) return;
      if (isPlaying) {
        el.pause();
        setIsPlaying(false);
      } else {
        const currentSrc = el.src || '';
        const isSameOriginPlay =
          currentSrc.startsWith('blob:') ||
          currentSrc.startsWith('data:') ||
          currentSrc.startsWith('/') ||
          (typeof window !== 'undefined' && currentSrc.startsWith(window.location.origin));
        if (isSameOriginPlay) {
          attachMediaElementToAnalyser(el);
        }
        void ensureStudioAudioResumed();
        el.play()
          .then(() => setIsPlaying(true))
          .catch(() => setIsPlaying(false));
      }
    } else if (isYoutubeFullMode) {
      if (isPlaying) {
        sendYtCommand('pauseVideo');
        setIsPlaying(false);
      } else {
        sendYtCommand('playVideo');
        setIsPlaying(true);
      }
    } else if (isSoundCloudWidgetMode) {
      if (isPlaying) {
        sendScCommand('pause');
        setIsPlaying(false);
      } else {
        sendScCommand('play');
        setIsPlaying(true);
      }
    }
  }, [
    track,
    isNativeAudioMode,
    isPlaying,
    isYoutubeFullMode,
    isSoundCloudWidgetMode,
    sendYtCommand,
    sendScCommand,
  ]);

  const commitSeek = useCallback((targetSec: number) => {
    setCurrentTime(targetSec);
    if (isNativeAudioMode && audioRef.current) {
      audioRef.current.currentTime = targetSec;
    } else if (isYoutubeFullMode) {
      sendYtCommand('seekTo', [targetSec, true]);
    } else if (isSoundCloudWidgetMode) {
      sendScCommand('seekTo', Math.round(targetSec * 1000));
    }
  }, [isNativeAudioMode, isYoutubeFullMode, isSoundCloudWidgetMode, sendYtCommand, sendScCommand]);

  useEffect(() => {
    if (!seekRequest) return;
    commitSeek(seekRequest.timeSec);
  }, [seekRequest?.nonce, seekRequest?.timeSec, commitSeek]);

  // Publish live recorder + player snapshot for DiscoverTab Recording Studio section
  useEffect(() => {
    if (!playerState || !track) {
      resetRecorderBridgeState();
      return;
    }
    publishRecorderBridgeState({
      track,
      mode,
      provider: effectiveProvider,
      isPlaying,
      currentTime: isScrubbing ? scrubTime : currentTime,
      duration,
      isLiveRecording,
      isRecordingPaused,
      recordedElapsedSec,
      recordedBytes,
      visualizerBars,
      captureBanner,
      recordingModeLabel,
      captureFormat,
    });
  }, [
    playerState,
    track,
    mode,
    effectiveProvider,
    isPlaying,
    isScrubbing,
    scrubTime,
    currentTime,
    duration,
    isLiveRecording,
    isRecordingPaused,
    recordedElapsedSec,
    recordedBytes,
    visualizerBars,
    captureBanner,
    recordingModeLabel,
    captureFormat,
  ]);

  useEffect(() => {
    return subscribeRecorderCommands((cmd) => {
      if (cmd === 'toggleRecord') {
        handleToggleRecording();
      } else if (cmd === 'saveFullNow' && track) {
        if (instanceKeyRef.current) {
          capturedSessionKeysRef.current.add(instanceKeyRef.current);
        }
        void handleAutoCaptureFinalize(track, mode, Math.max(recordedElapsedSec, duration), true, 'auto');
      } else if (cmd === 'discard') {
        discardLiveCapture();
      } else if (cmd === 'togglePlayPause') {
        handleTogglePlayPause();
      } else if (cmd === 'dismissBanner') {
        setCaptureBanner(null);
      }
    });
  }, [
    track,
    mode,
    duration,
    recordedElapsedSec,
    handleToggleRecording,
    handleAutoCaptureFinalize,
    discardLiveCapture,
    handleTogglePlayPause,
  ]);

  if (!playerState || !track) {
    return (
      <audio
        ref={audioRef}
        crossOrigin="anonymous"
        className="hidden"
      />
    );
  }

  const displayedTime = isScrubbing ? scrubTime : currentTime;
  const maxDuration = Math.max(1, duration);
  const canSwitchPreview = Boolean(track.previewUrl || track.fullAudioUrl);
  const hasQueue = queue.length > 1;
  const nextTrack =
    queue.length > 1 && queueIndex + 1 < queue.length
      ? queue[queueIndex + 1]
      : repeatMode === 'all' && queue.length > 1
      ? queue[0]
      : null;
  const canGoNext =
    queue.length > 1 && (shuffleOn || repeatMode !== 'off' || queueIndex + 1 < queue.length);

  const handlePreviousClick = () => {
    if (displayedTime > 3 || (!hasQueue && repeatMode !== 'all')) {
      commitSeek(0);
      return;
    }
    onPrevious();
  };

  return (
    <>
      <audio
        ref={audioRef}
        crossOrigin="anonymous"
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          const dur = el.duration;
          const cur = el.currentTime;
          if (!isScrubbing) setCurrentTime(cur);

          // Trigger crossfade 4 seconds before track end if queue has next track
          const hasQueueNext = queue.length > 1 && (queueIndex + 1 < queue.length || repeatMode === 'all');
          if (
            isNativeAudioMode &&
            hasQueueNext &&
            !crossfading &&
            dur > 6 &&
            cur >= dur - 4 &&
            dur - cur > 0.2
          ) {
            setCrossfading(true);
            // Snapshot live recording BEFORE crossfade volume ramp reduces output gain
            if (!preCrossfadeBlobPromiseRef.current && mediaRecorderRef.current) {
              preCrossfadeBlobPromiseRef.current = stopAndCollectRecordedBlob();
            }
            // Fade out current audio element over 3.5 seconds
            const startVol = muted ? 0 : volume;
            const steps = 20;
            const stepMs = 175;
            let currentStep = 0;
            const fadeInterval = window.setInterval(() => {
              currentStep++;
              const ratio = 1 - currentStep / steps;
              if (audioRef.current) {
                audioRef.current.volume = Math.max(0, startVol * ratio);
              }
              if (currentStep >= steps) {
                window.clearInterval(fadeInterval);
                if (audioRef.current) audioRef.current.pause();
                triggerEndedOnce();
              }
            }, stepMs);
          }
        }}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
            setDuration(e.currentTarget.duration);
          }
        }}
        onPlay={() => {
          setIsPlaying(true);
          setIsRecordingPaused(false);
          void ensureLiveCaptureStarted(manualRecordingRequestedRef.current);
        }}
        onPause={() => {
          setIsPlaying(false);
          if (mediaRecorderRef.current?.state === 'recording') {
            try {
              mediaRecorderRef.current.pause();
              setIsRecordingPaused(true);
            } catch {
              // ignore pause failure
            }
          }
        }}
        onEnded={() => {
          if (!crossfading) {
            setIsPlaying(false);
            triggerEndedOnce();
          }
        }}
        className="hidden"
      />

      <audio
        ref={audioNextRef}
        crossOrigin="anonymous"
        className="hidden"
      />

      <div
        className={`fixed left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1rem)] sm:w-[calc(100%-1.5rem)] max-w-[1220px] transition-all ${
          isMobileAppLayout ? 'bottom-[74px]' : 'bottom-3'
        }`}
      >
        {/* Expandable Up Next Queue Drawer (Spotify / Boomplay Style) */}
        {queueExpanded && queue.length > 0 && (
          <div className="mb-2 rounded-xl bg-[#13161B]/95 backdrop-blur-md border border-[#2A313E] shadow-2xl p-3 space-y-2 max-h-[260px] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#232833] pb-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                <ListMusic className="w-4 h-4 text-amber-400" />
                <span>{queueLabel || 'Play Queue'} ({queueIndex + 1} / {queue.length})</span>
                {shuffleOn && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-mono">
                    SHUFFLE
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setQueueExpanded(false)}
                className="text-xs text-slate-400 hover:text-slate-100 flex items-center gap-1"
              >
                <span>Close</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-1">
              {queue.map((qTrack, idx) => {
                const isCurrent = idx === queueIndex;
                const isNext = !isCurrent && nextTrack?.id === qTrack.id && idx === (queueIndex + 1) % queue.length;
                return (
                  <button
                    key={`${qTrack.id}_${idx}`}
                    type="button"
                    onClick={() => onSelectQueueIndex?.(idx)}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-3 transition-colors ${
                      isCurrent
                        ? 'bg-[#1B2028] border-amber-500/50 text-amber-300'
                        : 'bg-[#0B0D10] border-[#232833] text-slate-300 hover:border-amber-500/30 hover:text-slate-100'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono text-[10px] text-slate-500 w-5 shrink-0 tabular-nums">
                        {isCurrent ? '▶' : `${idx + 1}.`}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">{qTrack.title}</div>
                        <div className="text-[11px] text-slate-400 truncate">{qTrack.artist}</div>
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-slate-500 shrink-0">
                      {isCurrent ? 'NOW PLAYING' : isNext ? 'UP NEXT' : formatSec(qTrack.durationSec)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Persistent Expandable Omnichannel Stream Drawer (YouTube Music Video + Music Lyrics Video & SoundCloud Song) */}
        {mode === 'full' &&
          (activeYoutubeVideoId || youtubeVersions.length > 0 || activeSoundCloudPermalink) && (
            <div
              className={
                videoExpanded
                  ? 'mb-2 rounded-xl bg-[#13161B] border border-[#2A313E] shadow-2xl p-3 space-y-2.5'
                  : 'w-0 h-0 overflow-hidden opacity-0 pointer-events-none absolute'
              }
            >
              {videoExpanded && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232833] pb-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(activeYoutubeVideoId || youtubeVersions.length > 0) && (
                      <button
                        type="button"
                        onClick={() => {
                          onSwitchStreamProvider?.('youtube');
                          if (!activeYoutubeVideoId && youtubeVersions[0]) {
                            onSelectYoutubeVersion(youtubeVersions[0].videoId);
                          }
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                          effectiveProvider === 'youtube'
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-[#0B0D10] text-slate-300 border border-[#232833] hover:text-white'
                        }`}
                      >
                        Full Song · YouTube (Video &amp; Lyrics)
                      </button>
                    )}

                    {activeSoundCloudPermalink && (
                      <button
                        type="button"
                        onClick={() => onSwitchStreamProvider?.('soundcloud')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                          effectiveProvider === 'soundcloud'
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-[#0B0D10] text-slate-300 border border-[#232833] hover:text-white'
                        }`}
                      >
                        SoundCloud Song
                      </button>
                    )}

                    {track.fullAudioUrl && (
                      <button
                        type="button"
                        onClick={() => onSwitchStreamProvider?.('audio')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                          effectiveProvider === 'audio'
                            ? 'bg-cyan-400 text-slate-950'
                            : 'bg-[#0B0D10] text-slate-300 border border-[#232833] hover:text-white'
                        }`}
                      >
                        Direct Full Audio
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setVideoExpanded(false)}
                    className="text-xs text-slate-400 hover:text-slate-100 flex items-center gap-1 ml-auto"
                  >
                    <span>Minimize</span>
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Active YouTube Full Song Stream (Music Video & Music Lyrics Video Selector) */}
              {(isYoutubeFullMode || (videoExpanded && effectiveProvider === 'youtube')) &&
                (activeYoutubeVideoId || youtubeVersions[0]?.videoId) && (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                    <div className="md:col-span-6 aspect-video rounded-lg overflow-hidden bg-black border border-[#232833]">
                      <iframe
                        ref={ytIframeRef}
                        key={activeYoutubeVideoId || youtubeVersions[0]?.videoId}
                        title={`${track.title} persistent stream`}
                        src={`https://www.youtube.com/embed/${
                          activeYoutubeVideoId || youtubeVersions[0]?.videoId
                        }?autoplay=1&rel=0&enablejsapi=1&origin=${encodeURIComponent(
                          window.location.origin
                        )}`}
                        onLoad={() => {
                          ytIframeRef.current?.contentWindow?.postMessage(
                            JSON.stringify({ event: 'listening', id: 1 }),
                            '*'
                          );
                          sendYtCommand(muted ? 'mute' : 'unMute');
                          sendYtCommand('setVolume', [Math.round((muted ? 0 : volume) * 100)]);
                        }}
                        className="w-full h-full"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    </div>

                    {videoExpanded && (
                      <div className="md:col-span-6 flex flex-col gap-2 max-h-[220px]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-mono text-slate-400 uppercase">
                            YouTube · Music Video &amp; Lyrics
                          </span>
                          <div className="flex items-center gap-1 bg-[#0B0D10] p-0.5 rounded border border-[#232833] text-[10px] font-mono">
                            {(
                              [
                                { id: 'all', label: 'All' },
                                { id: 'music_video', label: 'Music Video' },
                                { id: 'lyrics_video', label: 'Music Lyrics' },
                              ] as const
                            ).map((tab) => (
                              <button
                                key={tab.id}
                                type="button"
                                onClick={() => setYtCategoryFilter(tab.id)}
                                className={`px-2 py-0.5 rounded transition-colors ${
                                  ytCategoryFilter === tab.id
                                    ? 'bg-emerald-500 text-slate-950 font-bold'
                                    : 'text-slate-400 hover:text-slate-100'
                                }`}
                              >
                                {tab.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-1.5 overflow-y-auto pr-1">
                          {youtubeVersions
                            .filter((ver) => {
                              if (ytCategoryFilter === 'all') return true;
                              if (ver.category) return ver.category === ytCategoryFilter;
                              const isLyric = /lyric/i.test(ver.title);
                              return ytCategoryFilter === 'lyrics_video' ? isLyric : !isLyric;
                            })
                            .map((ver) => {
                              const selected =
                                ver.videoId === (activeYoutubeVideoId || youtubeVersions[0]?.videoId);
                              const isLyrics =
                                ver.category === 'lyrics_video' || /lyric/i.test(ver.title);
                              return (
                                <button
                                  key={ver.videoId}
                                  type="button"
                                  onClick={() => {
                                    onSwitchStreamProvider?.('youtube');
                                    onSelectYoutubeVersion(ver.videoId);
                                  }}
                                  className={`w-full text-left px-2.5 py-1.5 rounded border text-xs transition-colors ${
                                    selected
                                      ? 'bg-[#1B2028] border-emerald-500/50 text-emerald-200'
                                      : 'bg-[#0B0D10] border-[#232833] text-slate-300 hover:border-amber-500/40'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-medium truncate">{ver.title}</span>
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[9px] font-mono shrink-0 ${
                                        isLyrics
                                          ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                                          : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                      }`}
                                    >
                                      {isLyrics ? 'LYRICS' : 'VIDEO'}
                                    </span>
                                  </div>
                                  <div className="text-[10px] font-mono text-slate-500 flex justify-between mt-0.5">
                                    <span className="truncate">{ver.channel}</span>
                                    <span>{ver.durationLabel}</span>
                                  </div>
                                </button>
                              );
                            })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

              {/* Active SoundCloud Widget Stream */}
              {isSoundCloudWidgetMode && activeSoundCloudPermalink && (
                <iframe
                  ref={scIframeRef}
                  key={activeSoundCloudPermalink}
                  title={`${track.title} SoundCloud stream`}
                  height={166}
                  allow="autoplay"
                  src={`https://w.soundcloud.com/player/?url=${encodeURIComponent(
                    activeSoundCloudPermalink
                  )}&color=%23f59e0b&auto_play=true&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=false`}
                  onLoad={() => {
                    sendScCommand('addEventListener', 'playProgress');
                    sendScCommand('addEventListener', 'play');
                    sendScCommand('addEventListener', 'pause');
                    sendScCommand('addEventListener', 'finish');
                    sendScCommand('getDuration');
                    sendScCommand('setVolume', Math.round((muted ? 0 : volume) * 100));
                  }}
                  className="w-full rounded-lg border border-[#232833] bg-[#0B0D10]"
                />
              )}
            </div>
          )}

        {/* Floating Bottom Console Player Bar */}
        <div className="rounded-xl bg-[#13161B]/95 backdrop-blur-md border border-[#2A313E] shadow-2xl px-3.5 py-2.5 flex flex-col md:flex-row md:items-center gap-3">
          {/* Left: Cover Art & Track Info */}
          <div className="flex items-center gap-3 min-w-0 md:w-[270px] shrink-0">
            <div className="w-11 h-11 rounded-lg bg-[#0B0D10] border border-[#232833] overflow-hidden shrink-0 flex items-center justify-center">
              {track.coverUrl ? (
                <img
                  src={track.coverUrl}
                  alt={track.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <Disc3 className="w-5 h-5 text-amber-400" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-display font-bold text-slate-100 truncate">
                  {track.title}
                </span>
                {activeTab !== 'discover' && (
                  <button
                    type="button"
                    onClick={onOpenDiscover}
                    title="Return to Discover tab"
                    className="text-[10px] font-mono text-amber-400 hover:underline shrink-0 flex items-center gap-0.5"
                  >
                    <ExternalLink className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
              <div className="text-[11px] text-slate-400 truncate flex items-center gap-1">
                <span>{track.artist}</span>
                <span>·</span>
                <span className={mode === 'full' ? 'text-emerald-400' : 'text-amber-400'}>
                  {isSoundCloudWidgetMode
                    ? 'SoundCloud'
                    : mode === 'full'
                    ? 'Full Song'
                    : '30s Preview'}
                </span>
                {karaokeMode && (
                  <span className="px-1.5 py-0.5 rounded bg-purple-500/25 text-purple-300 text-[9px] font-mono font-bold shrink-0">
                    {isNativeAudioMode ? 'KARAOKE · VOCALS HIDDEN' : 'KARAOKE LYRICS'}
                  </span>
                )}
                {!isAlreadyOfflinePlayback &&
                  (autoRecordSettings.autoRecordToOffline || autoRecordSettings.autoExportToPc) && (
                    <span
                      title={
                        isLiveRecording
                          ? `Live recording audio stream — saves to Offline Library & device (.${captureFormatUpper}) on completion`
                          : `Auto-capture armed — saves verified .${captureFormatUpper} to Offline Library & device`
                      }
                      className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold inline-flex items-center gap-1 shrink-0 ${
                        isLiveRecording
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                          : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isLiveRecording ? 'bg-rose-400 animate-pulse' : 'bg-emerald-400'
                        }`}
                      />
                      <span>{isLiveRecording ? `REC · ${captureFormatUpper}` : `AUTO-${captureFormatUpper}`}</span>
                    </span>
                  )}
                {nextTrack && (
                  <span className="text-slate-500 truncate"> · Up Next: {nextTrack.title}</span>
                )}
              </div>
            </div>
          </div>

          {/* Center: Shuffle / Prev / Play / Next / Repeat + Scrub Bar + Mode Toggle */}
          <div className="flex-1 flex items-center gap-2.5 min-w-0">
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onToggleShuffle}
                disabled={!hasQueue}
                title={shuffleOn ? 'Shuffle On' : 'Shuffle Off'}
                aria-label="Toggle shuffle"
                className={`p-1.5 rounded-full transition-colors disabled:opacity-30 ${
                  shuffleOn
                    ? 'text-emerald-400 bg-emerald-500/15'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-[#1B2028]'
                }`}
              >
                <Shuffle className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={handlePreviousClick}
                title="Previous track (or restart if > 3s)"
                aria-label="Previous track"
                className="p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-[#1B2028] transition-colors"
              >
                <SkipBack className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={handleTogglePlayPause}
                disabled={loadingFullStream}
                aria-label={isPlaying ? 'Pause floating player' : 'Play floating player'}
                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 disabled:opacity-50 ${
                  mode === 'full'
                    ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                }`}
              >
                {loadingFullStream ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-4 h-4" />
                ) : (
                  <Play className="w-4 h-4 ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={onNext}
                disabled={!canGoNext}
                title="Next song in queue"
                aria-label="Next track"
                className="p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-[#1B2028] transition-colors disabled:opacity-30"
              >
                <SkipForward className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onToggleRepeat}
                title={
                  repeatMode === 'one'
                    ? 'Repeat Current Song (On)'
                    : repeatMode === 'all'
                    ? 'Repeat Queue (All)'
                    : 'Repeat Off'
                }
                aria-label={`Repeat mode: ${repeatMode}`}
                className={`p-1.5 rounded-full transition-colors ${
                  repeatMode !== 'off'
                    ? 'text-amber-400 bg-amber-500/15'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-[#1B2028]'
                }`}
              >
                {repeatMode === 'one' ? (
                  <Repeat1 className="w-3.5 h-3.5" />
                ) : (
                  <Repeat className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            <div className="flex-1 flex items-center gap-2.5 min-w-0">
              <span className="font-mono text-[11px] text-slate-400 tabular-nums w-10 text-right shrink-0">
                {formatSec(displayedTime)}
              </span>
              <input
                type="range"
                min={0}
                max={maxDuration}
                step={0.2}
                value={Math.min(displayedTime, maxDuration)}
                onPointerDown={() => setIsScrubbing(true)}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setScrubTime(val);
                  if (!isScrubbing) {
                    commitSeek(val);
                  } else if (isNativeAudioMode && audioRef.current) {
                    audioRef.current.currentTime = val;
                    setCurrentTime(val);
                  }
                }}
                onPointerUp={(e) => {
                  const val = Number((e.currentTarget as HTMLInputElement).value);
                  setIsScrubbing(false);
                  commitSeek(val);
                }}
                onKeyUp={(e) => {
                  const val = Number((e.currentTarget as HTMLInputElement).value);
                  setIsScrubbing(false);
                  commitSeek(val);
                }}
                aria-label="Scrub track position"
                className="studio-slider flex-1 min-w-0"
              />
              <span className="font-mono text-[11px] text-slate-400 tabular-nums w-10 shrink-0">
                {formatSec(maxDuration)}
              </span>
            </div>

            {track.source !== 'catalog' && (
              <div className="hidden sm:flex items-center rounded-lg bg-[#0B0D10] border border-[#232833] p-0.5 text-[11px] shrink-0">
                <button
                  type="button"
                  onClick={() => onSwitchMode('preview')}
                  disabled={!canSwitchPreview}
                  className={`px-2 py-1 rounded transition-colors disabled:opacity-35 ${
                    mode === 'preview'
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  Preview
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchMode('full')}
                  className={`px-2 py-1 rounded transition-colors flex items-center gap-1 ${
                    mode === 'full'
                      ? 'bg-emerald-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <Radio className="w-3 h-3" />
                  <span>Full</span>
                </button>
              </div>
            )}
          </div>

          {/* Right: Volume + Video Drawer Toggle + Dismiss */}
          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? 'Unmute player' : 'Mute player'}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#1B2028] transition-colors"
            >
              {muted || volume === 0 ? (
                <VolumeX className="w-4 h-4 text-rose-400" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => {
                const v = Number(e.target.value);
                setVolume(v);
                if (v > 0 && muted) setMuted(false);
              }}
              aria-label="Player volume"
              className="studio-slider w-16 hidden sm:block"
            />

            {/* Interactive Recording Toggle + Auto-Save Settings Popover */}
            <div className="relative flex items-center rounded-lg border border-[#232833] bg-[#0B0D10]">
              <button
                type="button"
                onClick={handleToggleRecording}
                aria-pressed={isLiveRecording}
                title={
                  isLiveRecording
                    ? 'Stop active MediaRecorder session & save stream to IndexedDB'
                    : 'Start Recording live stream to IndexedDB Offline Library'
                }
                aria-label={isLiveRecording ? 'Stop Recording' : 'Start Recording'}
                className={`px-2.5 py-1.5 rounded-l-lg text-[11px] font-mono font-semibold flex items-center gap-1.5 transition-colors ${
                  isLiveRecording
                    ? 'bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
                    : autoRecordSettings.autoRecordToOffline
                    ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                    : 'text-slate-300 hover:text-white hover:bg-[#1B2028]'
                }`}
              >
                {isLiveRecording ? (
                  <Square className="w-3 h-3 fill-rose-400 text-rose-400 animate-pulse" />
                ) : (
                  <CircleDot
                    className={`w-3.5 h-3.5 ${
                      autoRecordSettings.autoRecordToOffline ? 'text-emerald-400' : 'text-slate-400'
                    }`}
                  />
                )}
                <span>
                  {isLiveRecording
                    ? `Stop (${formatSec(recordedElapsedSec)})`
                    : 'Recording'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowAutoSaveModal((v) => !v);
                  setShowPitchModal(false);
                }}
                title="Recording & IndexedDB Auto-Save Options"
                aria-label="Recording & IndexedDB Auto-Save Options"
                className="px-1.5 py-1.5 rounded-r-lg border-l border-[#232833] text-slate-400 hover:text-slate-100 hover:bg-[#1B2028] transition-colors"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>

              {showAutoSaveModal && (
                <div className="absolute bottom-full right-0 mb-3 w-80 max-w-[calc(100vw-2rem)] rounded-xl bg-[#13161B] border border-[#2A313E] p-4 shadow-2xl space-y-3 z-50">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-amber-400">
                      Auto-Record &amp; Format Sync
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAutoSaveModal(false)}
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-100"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Records every played online song (YouTube, SoundCloud, Mdundo &amp; Web) into your Offline Library &amp; device Downloads.
                  </p>

                  <div className="space-y-1.5">
                    <div className="text-[10px] font-mono uppercase text-slate-400">
                      Save Music Format
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {AUTO_RECORD_FORMAT_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateAutoRecordSettings({ captureFormat: opt.id })}
                          className={`min-h-[40px] px-2 py-1.5 rounded-lg border text-xs font-mono font-bold transition-colors touch-manipulation ${
                            captureFormat === opt.id
                              ? 'bg-amber-500 border-amber-400 text-slate-950'
                              : 'bg-[#0B0D10] border-[#232833] text-slate-300 hover:border-amber-500/40'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex items-center justify-between gap-2 min-h-[44px] px-2.5 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] cursor-pointer touch-manipulation">
                    <span className="text-xs text-slate-200 flex items-center gap-1.5">
                      <HardDrive className="w-3.5 h-3.5 text-amber-400" />
                      <span>Auto-Save to Offline Library</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={autoRecordSettings.autoRecordToOffline}
                      onChange={(e) =>
                        updateAutoRecordSettings({ autoRecordToOffline: e.target.checked })
                      }
                      className="accent-amber-500 w-4 h-4"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-2 min-h-[44px] px-2.5 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] cursor-pointer touch-manipulation">
                    <span className="text-xs text-slate-200 flex items-center gap-1.5">
                      <Download className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Auto-Download (.{captureFormatUpper})</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={autoRecordSettings.autoExportToPc}
                      onChange={(e) =>
                        updateAutoRecordSettings({ autoExportToPc: e.target.checked })
                      }
                      className="accent-emerald-500 w-4 h-4"
                    />
                  </label>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowAutoSaveModal(false);
                        handleToggleRecording();
                      }}
                      className={`flex-1 min-h-[44px] py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors touch-manipulation ${
                        isLiveRecording
                          ? 'bg-rose-500 hover:bg-rose-400 text-slate-950'
                          : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                      }`}
                    >
                      {isLiveRecording ? (
                        <>
                          <Square className="w-3 h-3 fill-current" />
                          <span>Stop &amp; Save</span>
                        </>
                      ) : (
                        <>
                          <CircleDot className="w-3.5 h-3.5" />
                          <span>Start Capture</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowAutoSaveModal(false);
                        if (instanceKeyRef.current) {
                          capturedSessionKeysRef.current.add(instanceKeyRef.current);
                        }
                        void handleAutoCaptureFinalize(track, mode, duration, true);
                      }}
                      className="min-h-[44px] py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1 transition-colors touch-manipulation"
                      title={`Save full song as .${captureFormatUpper} now`}
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Save .{captureFormatUpper}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Speed & Pitch Control Modal/Button */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowPitchModal((v) => !v);
                  setShowAutoSaveModal(false);
                }}
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-mono font-semibold flex items-center gap-1 transition-colors ${
                  playbackSpeed !== 1.0 || pitchShift !== 0
                    ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                    : 'bg-[#0B0D10] border-[#232833] text-slate-300 hover:text-white'
                }`}
                title="Playback Speed & Pitch Shift"
              >
                <span>{playbackSpeed}x</span>
                {pitchShift !== 0 && <span>({pitchShift > 0 ? `+${pitchShift}` : pitchShift}st)</span>}
              </button>

              {showPitchModal && (
                <div className="absolute bottom-full right-0 mb-3 w-64 rounded-xl bg-[#13161B] border border-[#2A313E] p-4 shadow-2xl space-y-4 z-50">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-amber-400">Speed &amp; Pitch Control</span>
                    <button
                      type="button"
                      onClick={() => setShowPitchModal(false)}
                      className="text-slate-400 hover:text-slate-100"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Playback Speed Slider (0.5x to 2x) */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[11px] font-mono text-slate-300">
                      <span>Speed</span>
                      <span className="text-amber-400">{playbackSpeed.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.0}
                      step={0.05}
                      value={playbackSpeed}
                      onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                      className="studio-slider w-full"
                    />
                    <div className="flex justify-between text-[9px] font-mono text-slate-500">
                      <button type="button" onClick={() => setPlaybackSpeed(0.5)} className="hover:text-amber-300">0.5x</button>
                      <button type="button" onClick={() => setPlaybackSpeed(1.0)} className="hover:text-amber-300">1.0x</button>
                      <button type="button" onClick={() => setPlaybackSpeed(1.5)} className="hover:text-amber-300">1.5x</button>
                      <button type="button" onClick={() => setPlaybackSpeed(2.0)} className="hover:text-amber-300">2.0x</button>
                    </div>
                  </div>

                  {/* Pitch Shift Slider (-12 to +12 semitones) */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[11px] font-mono text-slate-300">
                      <span>Pitch Shift</span>
                      <span className="text-amber-400">{pitchShift > 0 ? `+${pitchShift} st` : `${pitchShift} st`}</span>
                    </div>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={1}
                      value={pitchShift}
                      onChange={(e) => setPitchShift(Number(e.target.value))}
                      className="studio-slider w-full"
                    />
                    <div className="flex justify-between text-[9px] font-mono text-slate-500">
                      <button type="button" onClick={() => setPitchShift(-12)} className="hover:text-amber-300">-12</button>
                      <button type="button" onClick={() => setPitchShift(0)} className="hover:text-amber-300">0</button>
                      <button type="button" onClick={() => setPitchShift(12)} className="hover:text-amber-300">+12</button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {queue.length > 1 && (
              <button
                type="button"
                onClick={() => setQueueExpanded((v) => !v)}
                className={`px-2 py-1.5 rounded-lg border text-[11px] font-mono flex items-center gap-1 transition-colors ${
                  queueExpanded
                    ? 'bg-[#1B2028] border-amber-500/50 text-amber-300'
                    : 'bg-[#0B0D10] border-[#232833] text-slate-300 hover:text-white'
                }`}
                title="View Up Next queue"
              >
                <ListMusic className="w-3.5 h-3.5" />
                <span className="hidden md:inline">{queueIndex + 1}/{queue.length}</span>
              </button>
            )}

            {mode === 'full' &&
              (activeYoutubeVideoId ||
                youtubeVersions.length > 0 ||
                activeSoundCloudPermalink) && (
              <button
                type="button"
                onClick={() => setVideoExpanded((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium flex items-center gap-1 transition-colors ${
                  videoExpanded
                    ? 'bg-[#1B2028] border-emerald-500/50 text-emerald-300'
                    : 'bg-[#0B0D10] border-[#232833] text-slate-300 hover:text-white'
                }`}
                title="Show or hide Stream Drawer (SoundCloud & YouTube Video / Lyrics)"
              >
                <Tv className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Stream</span>
                {videoExpanded ? (
                  <ChevronDown className="w-3 h-3" />
                ) : (
                  <ChevronUp className="w-3 h-3" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                discardLiveCapture();
                if (audioRef.current) audioRef.current.pause();
                setIsPlaying(false);
                setVideoExpanded(false);
                onClose();
              }}
              aria-label="Close persistent audio player"
              title="Stop & close player"
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-[#1B2028] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Active MediaRecorder Live Session Visualizer */}
        {isLiveRecording && (
          <div className="mt-1.5 rounded-lg px-3 py-2 border border-rose-500/40 bg-[#13161B]/95 backdrop-blur-md flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`w-2 h-2 rounded-full ${
                    isRecordingPaused ? 'bg-amber-400' : 'bg-rose-500 animate-pulse'
                  }`}
                />
                <span className="text-[11px] font-mono font-bold text-rose-300">
                  {isRecordingPaused ? 'REC PAUSED' : 'RECORDING STREAM'}
                </span>
              </div>

              {/* Real-time Web Audio AnalyserNode Frequency Visualizer */}
              <div
                className="flex items-end gap-0.5 h-5 px-2 py-0.5 rounded bg-[#0B0D10] border border-[#232833] shrink-0"
                aria-hidden="true"
              >
                {visualizerBars.map((pct, idx) => (
                  <span
                    key={idx}
                    className={`w-1 rounded-sm transition-all duration-75 ${
                      isRecordingPaused
                        ? 'bg-amber-400/50'
                        : pct > 75
                        ? 'bg-rose-400'
                        : 'bg-emerald-400'
                    }`}
                    style={{ height: `${pct}%` }}
                  />
                ))}
              </div>

              <div className="text-[11px] font-mono text-slate-300 tabular-nums truncate">
                <span>{formatSec(recordedElapsedSec)}</span>
                <span className="text-slate-500"> / {formatSec(maxDuration)}</span>
                <span className="text-slate-500 mx-1.5">·</span>
                <span className="text-amber-300">
                  {recordedBytes > 1024 * 1024
                    ? `${(recordedBytes / (1024 * 1024)).toFixed(2)} MB`
                    : `${Math.max(1, Math.round(recordedBytes / 1024))} KB`}
                </span>
                <span className="text-slate-500 ml-1.5 hidden md:inline">→ IndexedDB</span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="w-24 sm:w-32 h-1.5 rounded-full bg-[#0B0D10] border border-[#232833] overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-rose-500 via-amber-400 to-emerald-400 transition-all duration-200"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.max(4, Math.round((recordedElapsedSec / maxDuration) * 100))
                    )}%`,
                  }}
                />
              </div>

              <button
                type="button"
                onClick={handleToggleRecording}
                className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
              >
                <Square className="w-2.5 h-2.5 fill-current" />
                <span>Stop &amp; Save</span>
              </button>

              <button
                type="button"
                onClick={discardLiveCapture}
                title="Discard current recording without saving"
                className="px-2 py-1 rounded bg-[#0B0D10] hover:bg-rose-950/50 border border-[#232833] text-[11px] text-slate-400 hover:text-rose-300 transition-colors"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {/* IndexedDB Auto-Save Progress & Export Strip */}
        {captureBanner && (
          <div
            className={`mt-1.5 rounded-lg px-3 py-2 border text-[11px] flex flex-wrap items-center justify-between gap-2 backdrop-blur-md ${
              captureBanner.status === 'saved'
                ? 'bg-emerald-950/90 border-emerald-500/45 text-emerald-200'
                : captureBanner.status === 'error'
                ? 'bg-rose-950/90 border-rose-500/45 text-rose-200'
                : 'bg-[#13161B]/95 border-amber-500/45 text-amber-200'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              {captureBanner.status === 'saving' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              )}
              <span className="truncate">{captureBanner.message}</span>
              {captureBanner.status === 'saving' && (
                <div className="hidden md:flex items-center gap-1 text-[10px] font-mono shrink-0 ml-2">
                  {(
                    [
                      { id: 'resolving', label: '1.Capture' },
                      { id: 'encoding', label: `2.${(captureBanner.format || captureFormat).toUpperCase()}` },
                      { id: 'saving_idb', label: '3.Offline DB' },
                      { id: 'exporting', label: '4.Download' },
                    ] as const
                  ).map((step) => {
                    const order = ['resolving', 'encoding', 'saving_idb', 'exporting'];
                    const activeIdx = captureBanner.stage
                      ? order.indexOf(captureBanner.stage)
                      : 0;
                    const stepIdx = order.indexOf(step.id);
                    const done = stepIdx < activeIdx;
                    const active = stepIdx === activeIdx;
                    return (
                      <span
                        key={step.id}
                        className={`px-1.5 py-0.5 rounded ${
                          active
                            ? 'bg-amber-500 text-slate-950 font-bold'
                            : done
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-[#0B0D10] text-slate-500'
                        }`}
                      >
                        {step.label}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {captureBanner.blob && captureBanner.fileName && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (captureBanner.blob && captureBanner.fileName) {
                        triggerFileDownload(captureBanner.blob, captureBanner.fileName);
                      }
                    }}
                    className="min-h-[34px] px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold inline-flex items-center gap-1 transition-colors touch-manipulation"
                  >
                    <Download className="w-3 h-3" />
                    <span>
                      Download .{(captureBanner.format || captureFormat).toUpperCase()}
                    </span>
                  </button>
                  {canShareAudioFiles() && (
                    <button
                      type="button"
                      onClick={() => {
                        if (captureBanner.blob && captureBanner.fileName) {
                          void saveOrShareAudioBlob(
                            captureBanner.blob,
                            captureBanner.fileName,
                            true
                          );
                        }
                      }}
                      className="min-h-[34px] px-2.5 py-1 rounded bg-[#0B0D10] hover:bg-[#1B2028] border border-emerald-500/40 text-emerald-300 font-semibold inline-flex items-center gap-1 transition-colors touch-manipulation"
                    >
                      <Share2 className="w-3 h-3" />
                      <span>Share / Save</span>
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={() => setCaptureBanner(null)}
                aria-label="Dismiss capture status"
                className="min-w-[32px] min-h-[32px] flex items-center justify-center text-slate-400 hover:text-slate-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
