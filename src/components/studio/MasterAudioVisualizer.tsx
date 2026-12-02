import { useEffect, useRef, useState } from 'react';
import { Activity, BarChart3, ChevronDown, ChevronUp, Maximize2, Minimize2, Waves } from 'lucide-react';
import {
  getMasterPlaybackMetadata,
  getStudioAnalyser,
  subscribeMasterPlaybackMetadata,
  type MasterTrackMetadata,
} from '../../audio/studioAudio';

export type VisualizerMode = 'hybrid' | 'spectrum' | 'waveform';

interface MasterAudioVisualizerProps {
  bpm?: number;
  artist?: string;
  title?: string;
  className?: string;
}

const MODE_OPTIONS: { id: VisualizerMode; label: string; icon: typeof Waves }[] = [
  { id: 'hybrid', label: 'Dual Scope', icon: Activity },
  { id: 'spectrum', label: 'Spectrum', icon: BarChart3 },
  { id: 'waveform', label: 'Waveform', icon: Waves },
];

function fitCanvasTextWithEllipsis(
  ctx2d: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (maxWidth <= 24) return '';
  if (ctx2d.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = text.slice(0, mid) + ellipsis;
    if (ctx2d.measureText(candidate).width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? text.slice(0, lo) + ellipsis : ellipsis;
}

export function MasterAudioVisualizer({
  bpm = 112,
  artist = 'Studio Producer',
  title = 'Midnight Studio Session',
  className = '',
}: MasterAudioVisualizerProps) {
  const [mode, setMode] = useState<VisualizerMode>('hybrid');
  const [collapsed, setCollapsed] = useState(false);
  const [expandedHeight, setExpandedHeight] = useState(false);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Direct DOM refs for 60fps telemetry without triggering React re-renders
  const statusBadgeRef = useRef<HTMLSpanElement | null>(null);
  const statusDotRef = useRef<HTMLSpanElement | null>(null);
  const peakDbRef = useRef<HTMLSpanElement | null>(null);
  const lowMeterRef = useRef<HTMLDivElement | null>(null);
  const midMeterRef = useRef<HTMLDivElement | null>(null);
  const highMeterRef = useRef<HTMLDivElement | null>(null);

  // Live metadata refs synced from props + active audio playback bus
  const fallbackMetaRef = useRef<{ artist: string; title: string }>({ artist, title });
  const livePlaybackMetaRef = useRef<MasterTrackMetadata | null>(getMasterPlaybackMetadata());
  const lastTrackSignatureRef = useRef<string>('');
  const trackFlashUntilRef = useRef<number>(0);

  useEffect(() => {
    fallbackMetaRef.current = {
      artist: artist.trim() || 'Studio Producer',
      title: title.trim() || 'Midnight Studio Session',
    };
  }, [artist, title]);

  useEffect(() => {
    return subscribeMasterPlaybackMetadata((meta) => {
      livePlaybackMetaRef.current = meta;
    });
  }, []);

  // Persistent typed arrays & animation smoothing buffers
  const freqDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const timeDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const smoothedBarsRef = useRef<Float32Array>(new Float32Array(48));
  const peakHoldRef = useRef<Float32Array>(new Float32Array(48));
  const lastUiTextUpdateRef = useRef<number>(0);

  useEffect(() => {
    if (collapsed) return;

    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    if (!canvas || !wrapper) return;

    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;

    let width = Math.max(240, wrapper.clientWidth);
    let height = Math.max(64, wrapper.clientHeight);
    let dpr = Math.min(2, window.devicePixelRatio || 1);

    const syncCanvasSize = () => {
      if (!wrapper || !canvas) return;
      width = Math.max(240, wrapper.clientWidth);
      height = Math.max(64, wrapper.clientHeight);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    syncCanvasSize();
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncCanvasSize) : null;
    resizeObserver?.observe(wrapper);

    let rafId = 0;

    const drawFrame = (nowMs: number) => {
      const analyser = getStudioAnalyser();
      const barCount = smoothedBarsRef.current.length;
      const smoothed = smoothedBarsRef.current;
      const peakHold = peakHoldRef.current;

      let peakAmp = 0;
      let hasLiveSignal = false;
      let lowEnergy = 0;
      let midEnergy = 0;
      let highEnergy = 0;

      if (analyser) {
        const binCount = analyser.frequencyBinCount;
        const fftLen = analyser.fftSize;

        if (!freqDataRef.current || freqDataRef.current.length !== binCount) {
          freqDataRef.current = new Uint8Array(new ArrayBuffer(binCount));
        }
        if (!timeDataRef.current || timeDataRef.current.length !== fftLen) {
          timeDataRef.current = new Uint8Array(new ArrayBuffer(fftLen));
        }

        const freqData = freqDataRef.current;
        const timeData = timeDataRef.current;
        analyser.getByteFrequencyData(freqData);
        analyser.getByteTimeDomainData(timeData);

        let freqEnergySum = 0;
        for (let i = 0; i < freqData.length; i++) {
          freqEnergySum += freqData[i];
        }

        for (let i = 0; i < timeData.length; i++) {
          const amp = Math.abs((timeData[i] - 128) / 128);
          if (amp > peakAmp) peakAmp = amp;
        }

        hasLiveSignal = freqEnergySum > 18 || peakAmp > 0.008;

        // Resample frequency bins across 48 visual bars & compute Low/Mid/High bands
        const usableBins = Math.max(1, Math.floor(binCount * 0.85));
        for (let b = 0; b < barCount; b++) {
          const binFloat = (b / barCount) * usableBins;
          const idx0 = Math.min(binCount - 1, Math.floor(binFloat));
          const idx1 = Math.min(binCount - 1, idx0 + 1);
          const frac = binFloat - idx0;
          const rawNorm = (freqData[idx0] * (1 - frac) + freqData[idx1] * frac) / 255;

          // Subtle high-frequency visual compensation so cymbals/air register clearly
          const tilt = 1 + (b / barCount) * 0.28;
          const target = Math.min(1, rawNorm * tilt);

          if (target >= smoothed[b]) {
            smoothed[b] = smoothed[b] + (target - smoothed[b]) * 0.55;
          } else {
            smoothed[b] = Math.max(0, smoothed[b] * 0.86);
          }

          if (smoothed[b] >= peakHold[b]) {
            peakHold[b] = smoothed[b];
          } else {
            peakHold[b] = Math.max(smoothed[b], peakHold[b] - 0.0075);
          }
        }

        // Low, Mid, High energy readouts
        const lowEnd = Math.min(binCount, Math.max(4, Math.floor(binCount * 0.16)));
        const midEnd = Math.min(binCount, Math.max(lowEnd + 4, Math.floor(binCount * 0.52)));
        let lSum = 0;
        let mSum = 0;
        let hSum = 0;
        for (let i = 0; i < lowEnd; i++) lSum += freqData[i];
        for (let i = lowEnd; i < midEnd; i++) mSum += freqData[i];
        for (let i = midEnd; i < binCount; i++) hSum += freqData[i];
        lowEnergy = Math.min(1, lSum / (Math.max(1, lowEnd) * 255));
        midEnergy = Math.min(1, mSum / (Math.max(1, midEnd - lowEnd) * 255));
        highEnergy = Math.min(1, hSum / (Math.max(1, binCount - midEnd) * 255));
      } else {
        for (let b = 0; b < barCount; b++) {
          smoothed[b] *= 0.84;
          peakHold[b] = Math.max(smoothed[b], peakHold[b] - 0.008);
        }
      }

      // Resolve active track metadata for the canvas overlay
      const liveMeta = livePlaybackMetaRef.current;
      const fallbackMeta = fallbackMetaRef.current;
      const activeMeta =
        liveMeta && (liveMeta.isPlaying || Date.now() - liveMeta.updatedAtMs < 4000)
          ? liveMeta
          : {
              artist: fallbackMeta.artist,
              title: fallbackMeta.title,
              source: 'Studio Session',
              isPlaying: hasLiveSignal,
            };
      const isActivelyPlaying = Boolean(activeMeta.isPlaying || hasLiveSignal);
      const trackLabel = `${activeMeta.artist} - ${activeMeta.title}`;

      if (trackLabel !== lastTrackSignatureRef.current) {
        lastTrackSignatureRef.current = trackLabel;
        trackFlashUntilRef.current = nowMs + 750;
      }
      const flashRatio =
        trackFlashUntilRef.current > nowMs
          ? Math.max(0, Math.min(1, (trackFlashUntilRef.current - nowMs) / 750))
          : 0;

      // Draw onto HiDPI canvas
      ctx2d.save();
      ctx2d.scale(dpr, dpr);

      // Deep studio oscilloscope backdrop
      const bgGrad = ctx2d.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, '#07090F');
      bgGrad.addColorStop(1, '#0B0F19');
      ctx2d.fillStyle = bgGrad;
      ctx2d.fillRect(0, 0, width, height);

      // Subtle reference dB / time grid
      ctx2d.strokeStyle = 'rgba(148, 163, 184, 0.07)';
      ctx2d.lineWidth = 1;
      const hRows = 4;
      for (let r = 1; r < hRows; r++) {
        const gy = Math.round((height / hRows) * r) + 0.5;
        ctx2d.beginPath();
        ctx2d.moveTo(0, gy);
        ctx2d.lineTo(width, gy);
        ctx2d.stroke();
      }
      const vCols = 8;
      for (let c = 1; c < vCols; c++) {
        const gx = Math.round((width / vCols) * c) + 0.5;
        ctx2d.beginPath();
        ctx2d.moveTo(gx, 0);
        ctx2d.lineTo(gx, height);
        ctx2d.stroke();
      }

      // Spectrum Bars (rendered in 'spectrum' and 'hybrid' modes)
      if (mode === 'spectrum' || mode === 'hybrid') {
        const padX = 6;
        const padTop = 8;
        const padBottom = 6;
        const usableW = Math.max(10, width - padX * 2);
        const usableH = Math.max(16, height - padTop - padBottom);
        const gap = Math.max(1.5, Math.min(4, usableW / (barCount * 4.5)));
        const barW = Math.max(2, (usableW - gap * (barCount - 1)) / barCount);

        const barGrad = ctx2d.createLinearGradient(0, padTop + usableH, 0, padTop);
        if (mode === 'hybrid') {
          barGrad.addColorStop(0, 'rgba(147, 51, 234, 0.36)');
          barGrad.addColorStop(0.55, 'rgba(56, 189, 248, 0.45)');
          barGrad.addColorStop(0.86, 'rgba(52, 211, 153, 0.52)');
          barGrad.addColorStop(1, 'rgba(251, 191, 36, 0.68)');
        } else {
          barGrad.addColorStop(0, '#7c3aed');
          barGrad.addColorStop(0.5, '#0ea5e9');
          barGrad.addColorStop(0.84, '#10b981');
          barGrad.addColorStop(1, '#f59e0b');
        }

        for (let b = 0; b < barCount; b++) {
          const val = smoothed[b];
          const x = padX + b * (barW + gap);
          const idleFloor = 2;
          const barH = Math.max(idleFloor, val * usableH);
          const y = padTop + usableH - barH;

          ctx2d.fillStyle = val > 0.01 ? barGrad : 'rgba(51, 65, 85, 0.4)';
          ctx2d.beginPath();
          ctx2d.roundRect(x, y, barW, barH, [2, 2, 0, 0]);
          ctx2d.fill();

          const pVal = peakHold[b];
          if (pVal > 0.03) {
            const capY = Math.max(padTop, padTop + usableH - pVal * usableH - 2);
            ctx2d.fillStyle = pVal > 0.85 ? '#fbbf24' : '#7dd3fc';
            ctx2d.fillRect(x, capY, barW, 2);
          }
        }
      }

      // Master Time-Domain Oscilloscope (rendered in 'waveform' and 'hybrid' modes)
      if (mode === 'waveform' || mode === 'hybrid') {
        const timeData = timeDataRef.current;
        const midY = height / 2;

        ctx2d.strokeStyle = 'rgba(148, 163, 184, 0.16)';
        ctx2d.lineWidth = 1;
        ctx2d.beginPath();
        ctx2d.moveTo(0, midY);
        ctx2d.lineTo(width, midY);
        ctx2d.stroke();

        ctx2d.save();
        ctx2d.lineJoin = 'round';
        ctx2d.lineCap = 'round';

        const traceGrad = ctx2d.createLinearGradient(0, 0, width, 0);
        traceGrad.addColorStop(0, '#c084fc');
        traceGrad.addColorStop(0.45, '#38bdf8');
        traceGrad.addColorStop(0.8, '#34d399');
        traceGrad.addColorStop(1, '#fbbf24');

        ctx2d.beginPath();
        if (timeData && timeData.length > 0 && hasLiveSignal) {
          const sliceW = width / (timeData.length - 1);
          const ampScale = height * 0.44;
          for (let i = 0; i < timeData.length; i++) {
            const sample = (timeData[i] - 128) / 128;
            const x = i * sliceW;
            const y = midY + sample * ampScale;
            if (i === 0) {
              ctx2d.moveTo(x, y);
            } else {
              const prevSample = (timeData[i - 1] - 128) / 128;
              const prevX = (i - 1) * sliceW;
              const prevY = midY + prevSample * ampScale;
              const cx = (prevX + x) * 0.5;
              const cy = (prevY + y) * 0.5;
              ctx2d.quadraticCurveTo(prevX, prevY, cx, cy);
            }
          }
          const lastSample = (timeData[timeData.length - 1] - 128) / 128;
          ctx2d.lineTo(width, midY + lastSample * ampScale);
        } else {
          ctx2d.moveTo(0, midY);
          ctx2d.lineTo(width, midY);
        }

        if (hasLiveSignal) {
          ctx2d.strokeStyle = 'rgba(56, 189, 248, 0.28)';
          ctx2d.lineWidth = mode === 'waveform' ? 6 : 4;
          ctx2d.stroke();
        }

        ctx2d.strokeStyle = hasLiveSignal ? traceGrad : 'rgba(100, 116, 139, 0.55)';
        ctx2d.lineWidth = mode === 'waveform' ? 2.2 : 1.75;
        ctx2d.stroke();
        ctx2d.restore();
      }

      // Dynamic Canvas Metadata Overlay: "Artist - Title"
      ctx2d.save();
      const isCompactW = width < 420;
      const fontPx = isCompactW ? 11 : 12;
      const metaFont = `600 ${fontPx}px Inter, system-ui, -apple-system, sans-serif`;
      const tagFont = `600 9px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx2d.font = metaFont;

      const sourceLabel = (activeMeta.source || 'Studio Session').toUpperCase();
      ctx2d.font = tagFont;
      const showRightSourceBadge = width >= 460;
      const sourceTextW = showRightSourceBadge ? ctx2d.measureText(sourceLabel).width + 18 : 0;

      ctx2d.font = metaFont;
      const badgeX = 10;
      const badgeY = 8;
      const badgeH = isCompactW ? 22 : 24;
      const dotAreaW = 18;
      const rightPad = 10;
      const maxBadgeW = Math.max(120, width - 20 - (showRightSourceBadge ? sourceTextW + 10 : 0));
      const maxTextW = Math.max(60, maxBadgeW - dotAreaW - rightPad);

      const displayLabel = fitCanvasTextWithEllipsis(ctx2d, trackLabel, maxTextW);
      const measuredLabelW = ctx2d.measureText(displayLabel).width;
      const badgeW = Math.min(maxBadgeW, Math.ceil(dotAreaW + measuredLabelW + rightPad));

      // Overlay backdrop card
      ctx2d.fillStyle = isActivelyPlaying
        ? 'rgba(7, 11, 20, 0.82)'
        : 'rgba(9, 12, 20, 0.72)';
      ctx2d.beginPath();
      ctx2d.roundRect(badgeX, badgeY, badgeW, badgeH, 6);
      ctx2d.fill();

      // Dynamic border (highlights smoothly when track changes or signal peaks)
      const borderAlpha = isActivelyPlaying
        ? Math.min(0.85, 0.35 + peakAmp * 0.45 + flashRatio * 0.45)
        : Math.min(0.55, 0.18 + flashRatio * 0.35);
      ctx2d.strokeStyle =
        flashRatio > 0.05
          ? `rgba(52, 211, 153, ${borderAlpha.toFixed(2)})`
          : isActivelyPlaying
          ? `rgba(56, 189, 248, ${borderAlpha.toFixed(2)})`
          : `rgba(148, 163, 184, ${borderAlpha.toFixed(2)})`;
      ctx2d.lineWidth = 1;
      ctx2d.stroke();

      // Pulsing playback indicator dot on canvas
      const dotX = badgeX + 10;
      const dotY = badgeY + badgeH / 2;
      const pulse = isActivelyPlaying ? 0.55 + 0.45 * Math.sin(nowMs * 0.008) : 0.4;
      if (isActivelyPlaying) {
        ctx2d.fillStyle = `rgba(52, 211, 153, ${(0.22 + peakAmp * 0.35).toFixed(2)})`;
        ctx2d.beginPath();
        ctx2d.arc(dotX, dotY, 4.5 + peakAmp * 2.2, 0, Math.PI * 2);
        ctx2d.fill();
      }
      ctx2d.fillStyle = isActivelyPlaying
        ? `rgba(52, 211, 153, ${pulse.toFixed(2)})`
        : 'rgba(148, 163, 184, 0.65)';
      ctx2d.beginPath();
      ctx2d.arc(dotX, dotY, 2.7, 0, Math.PI * 2);
      ctx2d.fill();

      // Render "Artist - Title" text onto the canvas
      ctx2d.font = metaFont;
      ctx2d.textBaseline = 'middle';
      ctx2d.fillStyle = isActivelyPlaying ? '#F8FAFC' : '#CBD5E1';
      ctx2d.fillText(displayLabel, badgeX + dotAreaW, dotY + 0.5);

      // Render compact active playback source badge on top-right of canvas
      if (showRightSourceBadge) {
        ctx2d.font = tagFont;
        const srcBadgeW = Math.ceil(ctx2d.measureText(sourceLabel).width + 14);
        const srcBadgeX = width - srcBadgeW - 10;
        const srcBadgeY = 8;
        ctx2d.fillStyle = 'rgba(7, 11, 20, 0.76)';
        ctx2d.beginPath();
        ctx2d.roundRect(srcBadgeX, srcBadgeY, srcBadgeW, badgeH, 6);
        ctx2d.fill();
        ctx2d.strokeStyle = isActivelyPlaying
          ? 'rgba(52, 211, 153, 0.35)'
          : 'rgba(148, 163, 184, 0.16)';
        ctx2d.stroke();
        ctx2d.fillStyle = isActivelyPlaying ? '#6EE7B7' : '#94A3B8';
        ctx2d.textBaseline = 'middle';
        ctx2d.fillText(sourceLabel, srcBadgeX + 7, srcBadgeY + badgeH / 2 + 0.5);
      }

      ctx2d.restore();
      ctx2d.restore();

      // Throttle lightweight DOM telemetry text updates (~12 Hz)
      if (nowMs - lastUiTextUpdateRef.current > 80) {
        lastUiTextUpdateRef.current = nowMs;
        if (peakDbRef.current) {
          if (hasLiveSignal && peakAmp > 0.001) {
            const db = Math.max(-60, Math.min(0, Math.round(20 * Math.log10(peakAmp))));
            peakDbRef.current.textContent = `${db > -1 ? '0.0' : db} dBFS`;
            peakDbRef.current.className =
              db > -3
                ? 'font-mono text-[11px] font-semibold text-amber-300 tabular-nums'
                : 'font-mono text-[11px] font-semibold text-sky-300 tabular-nums';
          } else {
            peakDbRef.current.textContent = '-∞ dBFS';
            peakDbRef.current.className = 'font-mono text-[11px] text-slate-500 tabular-nums';
          }
        }
        if (statusBadgeRef.current) {
          statusBadgeRef.current.textContent = hasLiveSignal ? 'MASTER LIVE' : 'STANDBY';
        }
        if (statusDotRef.current) {
          statusDotRef.current.className = hasLiveSignal
            ? 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse'
            : 'w-2 h-2 rounded-full bg-slate-600';
        }
        if (lowMeterRef.current) {
          lowMeterRef.current.style.width = `${Math.round(lowEnergy * 100)}%`;
        }
        if (midMeterRef.current) {
          midMeterRef.current.style.width = `${Math.round(midEnergy * 100)}%`;
        }
        if (highMeterRef.current) {
          highMeterRef.current.style.width = `${Math.round(highEnergy * 100)}%`;
        }
      }

      rafId = window.requestAnimationFrame(drawFrame);
    };

    rafId = window.requestAnimationFrame(drawFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
    };
  }, [mode, collapsed, expandedHeight]);

  return (
    <div className={`rounded-xl bg-[#090B11] border border-slate-800/80 overflow-hidden ${className}`}>
      {/* Compact Header Strip */}
      <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/70 bg-[#0B0E16]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-1.5">
            <span ref={statusDotRef} className="w-2 h-2 rounded-full bg-slate-600" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-200">
              Master Output Analyzer
            </span>
          </div>
          <span
            ref={statusBadgeRef}
            className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 font-mono text-[10px] text-slate-400"
          >
            STANDBY
          </span>
          <span className="hidden sm:inline font-mono text-[10px] text-slate-500 tabular-nums">
            Web Audio AnalyserNode · {bpm} BPM
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Live Low/Mid/High Energy Bars + Peak Readout */}
          {!collapsed && (
            <div className="hidden md:flex items-center gap-2.5 pr-2 border-r border-slate-800">
              <div className="flex items-center gap-1 text-[10px] font-mono text-slate-400">
                <span>L</span>
                <div className="w-8 h-1.5 rounded-full bg-slate-900 overflow-hidden">
                  <div ref={lowMeterRef} className="h-full bg-purple-500 transition-[width] duration-75 w-0" />
                </div>
              </div>
              <div className="flex items-center gap-1 text-[10px] font-mono text-slate-400">
                <span>M</span>
                <div className="w-8 h-1.5 rounded-full bg-slate-900 overflow-hidden">
                  <div ref={midMeterRef} className="h-full bg-sky-400 transition-[width] duration-75 w-0" />
                </div>
              </div>
              <div className="flex items-center gap-1 text-[10px] font-mono text-slate-400">
                <span>H</span>
                <div className="w-8 h-1.5 rounded-full bg-slate-900 overflow-hidden">
                  <div ref={highMeterRef} className="h-full bg-emerald-400 transition-[width] duration-75 w-0" />
                </div>
              </div>
              <span ref={peakDbRef} className="font-mono text-[11px] text-slate-500 tabular-nums min-w-[60px] text-right">
                -∞ dBFS
              </span>
            </div>
          )}

          {/* Mode Selector */}
          {!collapsed && (
            <div className="flex items-center bg-[#07090E] rounded-lg p-0.5 border border-slate-800/80">
              {MODE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = mode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMode(opt.id)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 transition-colors ${
                      active
                        ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span className="hidden sm:inline">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Size & Collapse Controls */}
          {!collapsed && (
            <button
              type="button"
              onClick={() => setExpandedHeight((v) => !v)}
              title={expandedHeight ? 'Compact analyzer height' : 'Expand analyzer height'}
              aria-label={expandedHeight ? 'Compact analyzer height' : 'Expand analyzer height'}
              className="p-1.5 rounded-md bg-[#07090E] hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-slate-200 transition-colors"
            >
              {expandedHeight ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            title={collapsed ? 'Show Audio Visualizer' : 'Minimize Audio Visualizer'}
            aria-label={collapsed ? 'Show Audio Visualizer' : 'Minimize Audio Visualizer'}
            className="p-1.5 rounded-md bg-[#07090E] hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-slate-200 transition-colors"
          >
            {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Live Canvas Output */}
      {!collapsed && (
        <div
          ref={wrapperRef}
          className={`w-full transition-[height] duration-200 ${
            expandedHeight ? 'h-36 sm:h-44' : 'h-24 sm:h-28'
          }`}
        >
          <canvas
            ref={canvasRef}
            aria-label="Master audio output frequency and waveform visualizer"
            className="w-full h-full block"
          />
        </div>
      )}
    </div>
  );
}
