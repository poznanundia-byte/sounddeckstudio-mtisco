import { useEffect, useRef, useState } from 'react';
import {
  Upload,
  SplitSquareHorizontal,
  Download,
  Plus,
  Play,
  Sparkles,
  Activity,
  X,
} from 'lucide-react';
import { useWorkerHeartbeat } from '../../hooks/useWorkerHeartbeat';
import {
  clearMasterPlaybackMetadata,
  getAudioContext,
  getStudioMasterNode,
  setMasterPlaybackMetadata,
} from '../../audio/studioAudio';
import {
  encodeAudioBufferToWavStreamed,
  triggerFileDownload,
  type WavStreamProgress,
} from '../../audio/exportEncoders';
import {
  readFileAsArrayBufferStreamed,
  splitAudioWithGeminiAndWorker,
  type StemSplitPreset,
  type StemSplitProgress,
} from '../../audio/fastStemSplitter';

interface StemSeparationPanelProps {
  onImportSeparatedStems: (stems: { label: string; buffer: AudioBuffer }[]) => void;
}

interface SeparatedStemOutput {
  key: 'vocals' | 'drums' | 'bass' | 'other';
  label: string;
  buffer: AudioBuffer;
}

export function StemSeparationPanel({ onImportSeparatedStems }: StemSeparationPanelProps) {
  const [fileName, setFileName] = useState('');
  const [preset, setPreset] = useState<StemSplitPreset>('balanced');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<StemSplitProgress | null>(null);
  const [exportProgress, setExportProgress] = useState<{
    stemLabel: string;
    detail: WavStreamProgress;
  } | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [engineSummary, setEngineSummary] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [stems, setStems] = useState<SeparatedStemOutput[]>([]);
  const abortControllerRef = useRef<AbortController | null>(null);

  const activeHeartbeatSignature = running
    ? `split:${progress?.percent ?? 0}:${progress?.stage ?? ''}:${progress?.chunkIndex ?? 0}`
    : exportProgress
    ? `wav:${exportProgress.stemLabel}:${exportProgress.detail.percent}:${exportProgress.detail.chunkIndex}`
    : null;

  const heartbeat = useWorkerHeartbeat(
    running || Boolean(exportProgress),
    activeHeartbeatSignature,
    running ? 'stem_extraction' : 'stem_wav_export',
    5000
  );

  useEffect(() => {
    if (!running) {
      setElapsedSec(0);
      return;
    }
    const start = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 250);
    return () => window.clearInterval(timer);
  }, [running]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleCancelOperation = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  };

  const handleUploadAndSeparate = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setFileName(file.name);
    setErrorMsg(null);
    setEngineSummary(null);
    setStems([]);
    setRunning(true);
    setProgress({
      percent: 2,
      stage: 'Streaming audio file chunks...',
      activeStem: 'prepare',
    });

    try {
      const ctx = getAudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const arrayBuffer = await readFileAsArrayBufferStreamed(
        file,
        (fp) => {
          setProgress({
            percent: Math.max(2, Math.min(12, Math.round(fp.percent * 0.12))),
            stage: fp.stage,
            activeStem: 'prepare',
            chunkIndex: fp.chunkIndex,
            totalChunks: fp.totalChunks,
          });
        },
        controller.signal
      );

      setProgress({
        percent: 14,
        stage: 'Decoding streamed audio buffer in native engine...',
        activeStem: 'prepare',
      });
      const decodedBuffer = await ctx.decodeAudioData(arrayBuffer);

      const result = await splitAudioWithGeminiAndWorker(ctx, decodedBuffer, {
        preset,
        trackName: file.name.replace(/\.[^/.]+$/, ''),
        useGeminiTuning: true,
        basePercent: 16,
        chunkDurationSec: 6,
        signal: controller.signal,
        onProgress: (p) => setProgress(p),
      });

      setStems([
        { key: 'vocals', label: 'Vocals', buffer: result.vocals },
        { key: 'drums', label: 'Drums', buffer: result.drums },
        { key: 'bass', label: 'Bass', buffer: result.bass },
        { key: 'other', label: 'Other Instruments', buffer: result.other },
      ]);
      setEngineSummary(
        `Separated in ${(result.durationMs / 1000).toFixed(2)}s via ${result.engineLabel} (${result.detectedStyle})`
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorMsg('Stem separation cancelled.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Stem separation error.');
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setRunning(false);
      setProgress(null);
    }
  };

  const handleDownloadStemWav = async (stem: SeparatedStemOutput) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setErrorMsg(null);
    setExportProgress({
      stemLabel: stem.label,
      detail: {
        percent: 5,
        chunkIndex: 1,
        totalChunks: 1,
        bytesWritten: 0,
        totalBytes: stem.buffer.length * 4,
      },
    });

    try {
      const blob = await encodeAudioBufferToWavStreamed(
        stem.buffer,
        16,
        (wp) => setExportProgress({ stemLabel: stem.label, detail: wp }),
        controller.signal
      );
      triggerFileDownload(blob, `${stem.key}-stem.wav`);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setErrorMsg(err instanceof Error ? err.message : 'WAV export failed.');
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setExportProgress(null);
    }
  };

  return (
    <div className="rounded-xl bg-[#0F1219] border border-slate-800/80 p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
        <div className="flex items-center gap-2.5">
          <SplitSquareHorizontal className="w-5 h-5 text-sky-400" />
          <div>
            <h4 className="font-display text-base font-semibold text-slate-100">
              AI Stem Separation (Vocals · Drums · Bass · Other)
            </h4>
            <p className="text-[11px] text-slate-400">
              Chunked ReadableStream processing + Gemini Spectral AI crossover tuning (zero UI lock)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={preset}
            disabled={running}
            onChange={(e) => setPreset(e.target.value as StemSplitPreset)}
            aria-label="Stem separation mode"
            className="px-2.5 py-2 rounded-lg bg-[#090B10] border border-slate-700 text-xs text-slate-200"
          >
            <option value="balanced">Balanced 4-Stem</option>
            <option value="vocal_focus">Vocal Focus</option>
            <option value="club_drums">Drums &amp; Bass</option>
            <option value="instrumental">Wide Instrumental</option>
          </select>

          <label
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 whitespace-nowrap ${
              running
                ? 'cursor-not-allowed bg-slate-800/70 text-slate-300 border border-slate-700'
                : 'cursor-pointer bg-gradient-to-r from-cyan-500 to-sky-500 text-slate-950 font-bold'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>
              {running ? `Streaming (${progress?.percent ?? 0}%)...` : 'Upload Mix to Separate'}
            </span>
            <input
              type="file"
              accept="audio/*"
              disabled={running}
              onChange={handleUploadAndSeparate}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {running && progress && (
        <div
          className={`p-3.5 rounded-lg bg-[#090B10] border space-y-2 transition-colors ${
            heartbeat.isStillProcessing
              ? 'border-amber-400/70 shadow-[0_0_16px_rgba(251,191,36,0.18)]'
              : 'border-cyan-500/35'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
            <span className="text-cyan-300 flex items-center gap-1.5 min-w-0">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{progress.stage}</span>
            </span>
            <div className="flex items-center gap-2.5 shrink-0">
              {heartbeat.isStillProcessing ? (
                <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/50 text-amber-300 text-[10px] font-semibold flex items-center gap-1.5 animate-pulse">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping" />
                  <span>Still Processing... ({heartbeat.secondsSinceProgress}s)</span>
                </span>
              ) : (
                <span
                  className="text-[10px] text-emerald-400/90 flex items-center gap-1 tabular-nums"
                  title="WebWorker heartbeat active"
                >
                  <Activity
                    className={`w-3 h-3 ${heartbeat.workerAlive ? 'animate-pulse text-emerald-400' : 'text-slate-500'}`}
                  />
                  <span>#{heartbeat.heartbeatSeq}</span>
                </span>
              )}
              {progress.chunkIndex !== undefined && progress.totalChunks !== undefined && (
                <span className="text-slate-400 tabular-nums">
                  chunk {progress.chunkIndex}/{progress.totalChunks}
                </span>
              )}
              <span className="text-slate-400 tabular-nums">{elapsedSec}s</span>
              <span className="text-emerald-300 font-bold tabular-nums">{progress.percent}%</span>
              <button
                type="button"
                onClick={handleCancelOperation}
                className="px-2 py-0.5 rounded bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-[10px] font-semibold flex items-center gap-1"
                title="Cancel stream extraction"
              >
                <X className="w-3 h-3" />
                <span>Cancel</span>
              </button>
            </div>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-150 ${
                heartbeat.isStillProcessing
                  ? 'bg-gradient-to-r from-amber-400 via-cyan-400 to-amber-300 animate-pulse'
                  : 'bg-gradient-to-r from-cyan-400 via-sky-400 to-emerald-400'
              }`}
              style={{ width: `${Math.max(4, Math.min(100, progress.percent))}%` }}
            />
          </div>
        </div>
      )}

      {exportProgress && (
        <div
          className={`p-3 rounded-lg bg-[#090B10] border space-y-1.5 transition-colors ${
            heartbeat.isStillProcessing ? 'border-amber-400/75' : 'border-amber-500/35'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
            <span className="text-amber-300 truncate">
              Streaming {exportProgress.stemLabel} WAV chunks ({exportProgress.detail.chunkIndex}/
              {exportProgress.detail.totalChunks})...
            </span>
            <div className="flex items-center gap-2">
              {heartbeat.isStillProcessing && (
                <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/50 text-amber-300 text-[10px] font-semibold animate-pulse">
                  Still Processing...
                </span>
              )}
              <span className="text-emerald-300 font-bold tabular-nums">
                {exportProgress.detail.percent}%
              </span>
              <button
                type="button"
                onClick={handleCancelOperation}
                className="px-2 py-0.5 rounded bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-[10px]"
              >
                Cancel
              </button>
            </div>
          </div>
          <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div
              className={`h-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-150 ${
                heartbeat.isStillProcessing ? 'animate-pulse' : ''
              }`}
              style={{ width: `${Math.max(5, Math.min(100, exportProgress.detail.percent))}%` }}
            />
          </div>
        </div>
      )}

      {engineSummary && (
        <div className="text-[11px] font-mono text-emerald-300 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>{engineSummary}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-lg bg-red-950/50 border border-red-800 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      {stems.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-300 font-medium">
              Separated Stems for {fileName}
            </span>
            <button
              type="button"
              onClick={() => {
                const valid = stems.map((s) => ({ label: s.label, buffer: s.buffer }));
                if (valid.length > 0) onImportSeparatedStems(valid);
              }}
              className="px-3 py-1.5 rounded-lg bg-purple-600/25 hover:bg-purple-600/40 border border-purple-500/40 text-purple-200 text-xs font-semibold flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Import All Stems to DAW Tracks</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {stems.map((st) => (
              <div
                key={st.key}
                className="p-3 rounded-lg bg-[#090B10] border border-slate-800 flex items-center justify-between gap-2"
              >
                <div>
                  <div className="text-xs font-semibold text-slate-100">{st.label}</div>
                  <div className="text-[10px] font-mono text-slate-400">
                    {st.buffer.duration.toFixed(1)}s WAV
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const ctx = getAudioContext();
                      const src = ctx.createBufferSource();
                      src.buffer = st.buffer;
                      src.connect(getStudioMasterNode(ctx));
                      src.onended = () => clearMasterPlaybackMetadata('Stem Preview');
                      setMasterPlaybackMetadata({
                        artist: fileName ? fileName.replace(/\.[^/.]+$/, '') : 'Stem Separation',
                        title: st.label,
                        source: 'Stem Preview',
                        isPlaying: true,
                      });
                      src.start();
                    }}
                    className="p-1.5 rounded bg-[#151923] hover:bg-slate-800 text-sky-300"
                    title={`Play ${st.label}`}
                  >
                    <Play className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(exportProgress)}
                    onClick={() => void handleDownloadStemWav(st)}
                    className="p-1.5 rounded bg-[#151923] hover:bg-slate-800 text-slate-300 disabled:opacity-40"
                    title={`Stream Download ${st.label} WAV`}
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
