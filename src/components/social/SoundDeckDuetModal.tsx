import { useEffect, useRef, useState } from 'react';
import { Columns, Camera, Square, RotateCcw, Send, X, Sparkles } from 'lucide-react';
import type { SoundDeckSocialPost } from '../../services/sounddeckSocial';
import { formatDurationClock, parseVideoMeta } from '../../services/videoStudio';

interface SoundDeckDuetModalProps {
  isOpen: boolean;
  sourcePost: SoundDeckSocialPost | null;
  onClose: () => void;
  onPublishDuet: (payload: {
    sourcePost: SoundDeckSocialPost;
    recordedBlob: Blob;
    durationSec: number;
    caption: string;
  }) => Promise<void>;
}

export function SoundDeckDuetModal({
  isOpen,
  sourcePost,
  onClose,
  onPublishDuet,
}: SoundDeckDuetModalProps) {
  const [status, setStatus] = useState<'idle' | 'recording' | 'review'>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [caption, setCaption] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedPreviewUrl, setRecordedPreviewUrl] = useState('');

  const sourceVideoRef = useRef<HTMLVideoElement | null>(null);
  const rightLiveRef = useRef<HTMLVideoElement | null>(null);
  const rightReviewRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const sourceVideoMeta = parseVideoMeta(sourcePost?.videoMetaJson);

  useEffect(() => {
    if (isOpen && sourcePost) {
      setCaption(
        `Duet / Remix with ${sourcePost.authorName}: reacting & adding my take!`
      );
      setErrorMsg('');
    }
    return () => {
      cleanupStream();
    };
  }, [isOpen, sourcePost]);

  const cleanupStream = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const handleClose = () => {
    cleanupStream();
    if (recordedPreviewUrl) URL.revokeObjectURL(recordedPreviewUrl);
    setRecordedBlob(null);
    setRecordedPreviewUrl('');
    setStatus('idle');
    setElapsedSec(0);
    onClose();
  };

  const startDuetRecording = async () => {
    setErrorMsg('');
    chunksRef.current = [];
    setElapsedSec(0);
    if (recordedPreviewUrl) {
      URL.revokeObjectURL(recordedPreviewUrl);
      setRecordedPreviewUrl('');
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: true,
      });
      streamRef.current = stream;
      if (rightLiveRef.current) {
        rightLiveRef.current.srcObject = stream;
        await rightLiveRef.current.play().catch(() => {});
      }

      if (sourceVideoRef.current) {
        sourceVideoRef.current.currentTime = 0;
        await sourceVideoRef.current.play().catch(() => {});
      }

      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
        ? 'video/webm;codecs=vp8,opus'
        : 'video/webm';
      const mr = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1_200_000 });
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'video/webm' });
        setRecordedBlob(blob);
        setRecordedPreviewUrl(URL.createObjectURL(blob));
        setStatus('review');
        cleanupStream();
        if (sourceVideoRef.current) {
          sourceVideoRef.current.pause();
        }
      };

      recorderRef.current = mr;
      mr.start(1000);
      setStatus('recording');
      timerRef.current = window.setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      cleanupStream();
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Camera or microphone access denied. Allow permissions to record a Duet.'
      );
    }
  };

  const stopDuetRecording = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      cleanupStream();
    }
  };

  const handlePublish = async () => {
    if (!sourcePost || !recordedBlob) return;
    setPublishing(true);
    setErrorMsg('');
    try {
      await onPublishDuet({
        sourcePost,
        recordedBlob,
        durationSec: Math.max(1, elapsedSec),
        caption: caption.trim() || `Duet with ${sourcePost.authorName}`,
      });
      handleClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to publish split-screen Duet.');
    } finally {
      setPublishing(false);
    }
  };

  if (!isOpen || !sourcePost) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Split-Screen Duet & Remix Studio"
    >
      <div className="w-full max-w-4xl rounded-2xl bg-[#13161B] border border-[#232833] overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-[#232833]">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-slate-100 flex items-center gap-2">
              <Columns className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Split-Screen Duet &amp; Remix · {sourcePost.authorName}</span>
            </h3>
            <p className="text-[11px] text-slate-400 truncate">
              Sing, duet, stitch, react, or harmonize live alongside the original creator clip.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close Duet Studio"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-[#1B2028]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 flex-1 overflow-y-auto space-y-4">
          {errorMsg && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
              {errorMsg}
            </div>
          )}

          {/* Split-screen stage */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Left: Original Clip */}
            <div className="relative rounded-xl border border-[#232833] bg-black overflow-hidden aspect-[4/5] sm:aspect-video flex items-center justify-center">
              {sourceVideoMeta?.embedUrl && sourceVideoMeta.embedProvider !== 'direct' ? (
                <iframe
                  src={sourceVideoMeta.embedUrl}
                  title={sourcePost.title || sourcePost.authorName}
                  allow="autoplay; encrypted-media"
                  className="w-full h-full border-0"
                />
              ) : sourcePost.mediaType === 'video' && sourcePost.mediaUrl ? (
                <video
                  ref={sourceVideoRef}
                  src={sourcePost.mediaUrl}
                  poster={sourcePost.mediaPosterUrl}
                  controls={status === 'review'}
                  playsInline
                  className="w-full h-full object-cover"
                />
              ) : sourcePost.mediaUrl ? (
                <img
                  src={sourcePost.mediaUrl}
                  alt={sourcePost.title || sourcePost.authorName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="p-5 text-center space-y-2">
                  <Sparkles className="w-8 h-8 text-amber-400 mx-auto" />
                  <p className="text-xs font-semibold text-slate-100 line-clamp-3">
                    {sourcePost.title || sourcePost.body}
                  </p>
                </div>
              )}
              <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-black/75 text-[11px] font-medium text-amber-300">
                Original · {sourcePost.authorName}
              </div>
            </div>

            {/* Right: User Duet Response */}
            <div className="relative rounded-xl border border-amber-500/40 bg-black overflow-hidden aspect-[4/5] sm:aspect-video flex items-center justify-center">
              {status === 'review' && recordedPreviewUrl ? (
                <video
                  ref={rightReviewRef}
                  src={recordedPreviewUrl}
                  controls
                  autoPlay
                  playsInline
                  onPlay={() => {
                    if (sourceVideoRef.current) {
                      sourceVideoRef.current.currentTime = rightReviewRef.current?.currentTime || 0;
                      void sourceVideoRef.current.play().catch(() => {});
                    }
                  }}
                  onPause={() => {
                    sourceVideoRef.current?.pause();
                  }}
                  className="w-full h-full object-cover"
                />
              ) : (
                <video
                  ref={rightLiveRef}
                  muted
                  playsInline
                  className="w-full h-full object-cover"
                />
              )}

              {status === 'idle' && (
                <div className="absolute inset-0 bg-black/55 flex flex-col items-center justify-center gap-2 p-4 text-center pointer-events-none">
                  <Camera className="w-8 h-8 text-amber-400" />
                  <p className="text-xs font-semibold text-slate-100">Your Duet Side</p>
                  <p className="text-[11px] text-slate-400">
                    Press Start Duet to record alongside {sourcePost.authorName}
                  </p>
                </div>
              )}

              {status === 'recording' && (
                <div className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded bg-black/75 border border-rose-500/50 text-xs font-mono text-white flex items-center gap-1.5 tabular-nums">
                  <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                  <span>{formatDurationClock(elapsedSec)}</span>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">
              Duet Caption
            </label>
            <input
              type="text"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={300}
              placeholder="Write a caption for your split-screen remix..."
              className="w-full px-3.5 py-2 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
            />
          </div>
        </div>

        <div className="px-4 sm:px-5 py-3.5 border-t border-[#232833] bg-[#0B0D10] flex flex-wrap items-center justify-between gap-2">
          {status === 'idle' && (
            <>
              <span className="text-xs text-slate-400">
                Both streams appear side by side in the global feed &amp; Cinema Watch.
              </span>
              <button
                type="button"
                onClick={() => void startDuetRecording()}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold flex items-center gap-2"
              >
                <Camera className="w-4 h-4" />
                <span>Start Duet Recording</span>
              </button>
            </>
          )}

          {status === 'recording' && (
            <button
              type="button"
              onClick={stopDuetRecording}
              className="ml-auto min-h-[44px] px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-2"
            >
              <Square className="w-4 h-4 fill-current" />
              <span>Stop &amp; Preview Duet ({formatDurationClock(elapsedSec)})</span>
            </button>
          )}

          {status === 'review' && (
            <div className="w-full flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  if (recordedPreviewUrl) URL.revokeObjectURL(recordedPreviewUrl);
                  setRecordedBlob(null);
                  setRecordedPreviewUrl('');
                  setElapsedSec(0);
                  setStatus('idle');
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-300 flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Re-record</span>
              </button>

              <button
                type="button"
                disabled={publishing}
                onClick={() => void handlePublish()}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold flex items-center gap-2"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{publishing ? 'Uploading & Publishing...' : 'Publish Split-Screen Duet'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
