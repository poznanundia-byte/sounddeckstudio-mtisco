import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Monitor,
  Video,
  Square,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  Check,
  X,
  FlipHorizontal,
} from 'lucide-react';
import { formatDurationClock } from '../../services/videoStudio';

export type RecorderMode = 'short_9_16' | 'long_16_9' | 'screen_pip';

interface SoundDeckVideoRecorderModalProps {
  isOpen: boolean;
  initialMode?: RecorderMode;
  onClose: () => void;
  onUseRecording: (result: {
    blob: Blob;
    previewUrl: string;
    durationSec: number;
    mode: RecorderMode;
    openInCapCut?: boolean;
  }) => void;
}

export function SoundDeckVideoRecorderModal({
  isOpen,
  initialMode = 'long_16_9',
  onClose,
  onUseRecording,
}: SoundDeckVideoRecorderModalProps) {
  const [mode, setMode] = useState<RecorderMode>(initialMode);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [status, setStatus] = useState<'idle' | 'recording' | 'paused' | 'review'>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedPreviewUrl, setRecordedPreviewUrl] = useState<string>('');

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const canvasPreviewRef = useRef<HTMLCanvasElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamsRef = useRef<MediaStream[]>([]);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setErrorMsg('');
    }
    return () => {
      cleanupAllStreams();
    };
  }, [isOpen, initialMode]);

  useEffect(() => {
    if (!isOpen && recordedPreviewUrl) {
      URL.revokeObjectURL(recordedPreviewUrl);
      setRecordedPreviewUrl('');
      setRecordedBlob(null);
      setStatus('idle');
      setElapsedSec(0);
    }
  }, [isOpen, recordedPreviewUrl]);

  const cleanupAllStreams = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    streamsRef.current.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    streamsRef.current = [];
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  };

  const stopRecording = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const mr = mediaRecorderRef.current;
    if (mr && mr.state !== 'inactive') {
      mr.stop();
    } else {
      cleanupAllStreams();
    }
  };

  const togglePauseRecording = () => {
    const mr = mediaRecorderRef.current;
    if (!mr) return;
    if (mr.state === 'recording') {
      mr.pause();
      setStatus('paused');
    } else if (mr.state === 'paused') {
      mr.resume();
      setStatus('recording');
    }
  };

  const startRecording = async () => {
    setErrorMsg('');
    if (recordedPreviewUrl) {
      URL.revokeObjectURL(recordedPreviewUrl);
      setRecordedPreviewUrl('');
    }
    setRecordedBlob(null);
    setElapsedSec(0);
    chunksRef.current = [];
    cleanupAllStreams();

    try {
      let recordStream: MediaStream;

      if (mode === 'screen_pip') {
        if (!navigator.mediaDevices?.getDisplayMedia) {
          setErrorMsg('Screen recording is not supported on this browser/device.');
          return;
        }
        const screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
          audio: true,
        });
        streamsRef.current.push(screenStream);

        let camStream: MediaStream | null = null;
        try {
          camStream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 480 }, height: { ideal: 360 }, facingMode },
            audio: true,
          });
          streamsRef.current.push(camStream);
        } catch {
          // Proceed with screen only if camera/mic denied
        }

        const screenVideo = document.createElement('video');
        screenVideo.srcObject = screenStream;
        screenVideo.muted = true;
        screenVideo.playsInline = true;
        await screenVideo.play();

        let camVideo: HTMLVideoElement | null = null;
        if (camStream && camStream.getVideoTracks().length > 0) {
          camVideo = document.createElement('video');
          camVideo.srcObject = camStream;
          camVideo.muted = true;
          camVideo.playsInline = true;
          await camVideo.play();
        }

        const canvas = canvasPreviewRef.current || document.createElement('canvas');
        canvas.width = 1280;
        canvas.height = 720;
        const ctx = canvas.getContext('2d');

        const drawFrame = () => {
          if (ctx) {
            ctx.fillStyle = '#0B0D10';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            if (screenVideo.readyState >= 2) {
              ctx.drawImage(screenVideo, 0, 0, canvas.width, canvas.height);
            }
            if (camVideo && camVideo.readyState >= 2) {
              const pipW = 240;
              const pipH = 160;
              const margin = 24;
              const px = canvas.width - pipW - margin;
              const py = canvas.height - pipH - margin;
              ctx.save();
              ctx.beginPath();
              ctx.roundRect(px, py, pipW, pipH, 16);
              ctx.clip();
              ctx.drawImage(camVideo, px, py, pipW, pipH);
              ctx.restore();
              ctx.strokeStyle = '#F59E0B';
              ctx.lineWidth = 3;
              ctx.beginPath();
              ctx.roundRect(px, py, pipW, pipH, 16);
              ctx.stroke();
            }
          }
          rafRef.current = requestAnimationFrame(drawFrame);
        };
        drawFrame();

        const canvasStream = canvas.captureStream(30);
        const audioTracks: MediaStreamTrack[] = [];
        const audioCtx = new AudioContext();
        audioCtxRef.current = audioCtx;
        const dest = audioCtx.createMediaStreamDestination();
        if (screenStream.getAudioTracks().length > 0) {
          audioCtx.createMediaStreamSource(screenStream).connect(dest);
        }
        if (camStream && camStream.getAudioTracks().length > 0) {
          audioCtx.createMediaStreamSource(camStream).connect(dest);
        }
        dest.stream.getAudioTracks().forEach((t) => audioTracks.push(t));
        recordStream = new MediaStream([...canvasStream.getVideoTracks(), ...audioTracks]);

        screenStream.getVideoTracks()[0]?.addEventListener('ended', () => {
          stopRecording();
        });
      } else {
        const isShort = mode === 'short_9_16';
        const mediaStream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: isShort ? 720 : 1280 },
            height: { ideal: isShort ? 1280 : 720 },
            facingMode,
          },
          audio: true,
        });
        streamsRef.current.push(mediaStream);
        recordStream = mediaStream;
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = mediaStream;
          await liveVideoRef.current.play().catch(() => {});
        }
      }

      const preferredTypes = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
        'video/mp4',
      ];
      const supportedMime =
        typeof MediaRecorder !== 'undefined'
          ? preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || ''
          : '';

      const recorder = supportedMime
        ? new MediaRecorder(recordStream, { mimeType: supportedMime, videoBitsPerSecond: 1_800_000 })
        : new MediaRecorder(recordStream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const mime = recorder.mimeType || 'video/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        const url = URL.createObjectURL(blob);
        setRecordedBlob(blob);
        setRecordedPreviewUrl(url);
        setStatus('review');
        cleanupAllStreams();
      };

      mediaRecorderRef.current = recorder;
      recorder.start(1000);
      setStatus('recording');

      timerRef.current = window.setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      cleanupAllStreams();
      setStatus('idle');
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Camera, microphone, or screen access was denied. Please grant permissions to record.'
      );
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="SoundDeck Creator Video & Screen Recorder"
    >
      <div className="w-full max-w-3xl rounded-2xl bg-[#13161B] border border-[#232833] overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-[#232833]">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-slate-100 flex items-center gap-2">
              <Video className="w-4 h-4 text-amber-400 shrink-0" />
              <span>SoundDeck Studio Recorder</span>
            </h3>
            <p className="text-[11px] text-slate-400">
              Record unlimited long-form episodes, vertical 9:16 talent reels, or Screen + Facecam walkthroughs.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              cleanupAllStreams();
              onClose();
            }}
            aria-label="Close studio recorder"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-[#1B2028]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Selector */}
        <div className="px-4 sm:px-5 pt-3 flex items-center gap-2 flex-wrap">
          {(
            [
              { id: 'long_16_9', label: 'Long Video (16:9)', icon: Video },
              { id: 'short_9_16', label: 'Short Reel (9:16)', icon: Camera },
              { id: 'screen_pip', label: 'Screen + Facecam PiP', icon: Monitor },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={status === 'recording' || status === 'paused'}
                onClick={() => setMode(item.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-colors disabled:opacity-50 ${
                  active
                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                    : 'bg-[#0B0D10] text-slate-300 border-[#232833] hover:bg-[#1B2028]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}

          {mode !== 'screen_pip' && status === 'idle' && (
            <button
              type="button"
              onClick={() => setFacingMode((f) => (f === 'user' ? 'environment' : 'user'))}
              className="ml-auto min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-300 hover:text-white flex items-center gap-1.5"
            >
              <FlipHorizontal className="w-3.5 h-3.5 text-amber-400" />
              <span>{facingMode === 'user' ? 'Front Cam' : 'Rear Cam'}</span>
            </button>
          )}
        </div>

        {/* Preview Stage */}
        <div className="p-4 sm:p-5 flex-1 overflow-y-auto space-y-3">
          {errorMsg && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
              {errorMsg}
            </div>
          )}

          <div
            className={`relative mx-auto bg-black rounded-xl border border-[#232833] overflow-hidden flex items-center justify-center ${
              mode === 'short_9_16' ? 'max-w-[300px] aspect-[9/16]' : 'w-full aspect-video'
            }`}
          >
            {status === 'review' && recordedPreviewUrl ? (
              <video
                src={recordedPreviewUrl}
                controls
                autoPlay
                playsInline
                className="w-full h-full object-contain bg-black"
              />
            ) : mode === 'screen_pip' ? (
              <canvas
                ref={canvasPreviewRef}
                className="w-full h-full object-contain"
              />
            ) : (
              <video
                ref={liveVideoRef}
                muted
                playsInline
                className="w-full h-full object-cover"
              />
            )}

            {status === 'idle' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center bg-black/50 pointer-events-none">
                <Camera className="w-10 h-10 text-amber-400/80" />
                <p className="text-sm font-semibold text-slate-100">
                  {mode === 'screen_pip'
                    ? 'Ready to capture Screen + Webcam PiP'
                    : mode === 'short_9_16'
                    ? 'Ready to film a vertical 9:16 Short Reel'
                    : 'Ready to film an unlimited 16:9 Long Video'}
                </p>
                <p className="text-xs text-slate-400 max-w-sm">
                  Press Start Recording below. Pause &amp; resume anytime during long sessions.
                </p>
              </div>
            )}

            {(status === 'recording' || status === 'paused') && (
              <div className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-black/75 border border-rose-500/50 text-xs font-mono text-white flex items-center gap-2 tabular-nums">
                <span
                  className={`w-2 h-2 rounded-full ${
                    status === 'recording' ? 'bg-rose-500 animate-pulse' : 'bg-amber-400'
                  }`}
                />
                <span>{status === 'paused' ? 'PAUSED' : 'REC'}</span>
                <span>{formatDurationClock(elapsedSec)}</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer Transport Controls */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-[#232833] bg-[#0B0D10] flex flex-wrap items-center justify-between gap-2">
          {status === 'idle' && (
            <>
              <span className="text-xs text-slate-400">
                High-bitrate WebM/MP4 capture saved directly to creator studio.
              </span>
              <button
                type="button"
                onClick={() => void startRecording()}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold flex items-center gap-2"
              >
                <Camera className="w-4 h-4" />
                <span>Start Recording</span>
              </button>
            </>
          )}

          {(status === 'recording' || status === 'paused') && (
            <div className="w-full flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={togglePauseRecording}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-xs font-semibold text-slate-200 flex items-center gap-2"
              >
                {status === 'paused' ? <Play className="w-4 h-4 text-emerald-400" /> : <Pause className="w-4 h-4 text-amber-400" />}
                <span>{status === 'paused' ? 'Resume' : 'Pause'}</span>
              </button>

              <button
                type="button"
                onClick={stopRecording}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-2"
              >
                <Square className="w-4 h-4 fill-current" />
                <span>Finish &amp; Review ({formatDurationClock(elapsedSec)})</span>
              </button>
            </div>
          )}

          {status === 'review' && recordedBlob && (
            <div className="w-full flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  if (recordedPreviewUrl) URL.revokeObjectURL(recordedPreviewUrl);
                  setRecordedBlob(null);
                  setRecordedPreviewUrl('');
                  setElapsedSec(0);
                  setStatus('idle');
                }}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-300 flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retake</span>
              </button>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() =>
                    onUseRecording({
                      blob: recordedBlob,
                      previewUrl: recordedPreviewUrl,
                      durationSec: Math.max(1, elapsedSec),
                      mode,
                      openInCapCut: true,
                    })
                  }
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#13161B] hover:bg-[#1B2028] border border-amber-500/40 text-amber-300 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  <span>Edit in CapCut Studio</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUseRecording({
                      blob: recordedBlob,
                      previewUrl: recordedPreviewUrl,
                      durationSec: Math.max(1, elapsedSec),
                      mode,
                      openInCapCut: false,
                    })
                  }
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>Use in Composer &amp; Publish</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
