import { useEffect, useMemo, useRef, useState } from 'react';
import { computeWaveformPeaks, type DeckId } from '../../audio/virtualDjEngine';

export interface StackedWaveDeckInfo {
  id: DeckId;
  title: string;
  baseBpm: number;
  pitchPct: number;
  playing: boolean;
  loopBeats: number | null;
  loopStartSec: number | null;
  hotCues: (number | null)[];
  buffer: AudioBuffer | null;
}

interface VdjStackedWaveformsProps {
  deckA: StackedWaveDeckInfo;
  deckB: StackedWaveDeckInfo;
  crossfader: number;
  getDeckPositionSec: (id: DeckId) => number;
  onSeekDeck: (id: DeckId, targetSec: number) => void;
  onPhaseAlign: (id: DeckId) => void;
}

export function VdjStackedWaveforms({
  deckA,
  deckB,
  crossfader,
  getDeckPositionSec,
  onSeekDeck,
  onPhaseAlign,
}: VdjStackedWaveformsProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [zoomWindowSec, setZoomWindowSec] = useState<number>(8);
  const dragRef = useRef<{ deck: DeckId | null; startX: number; startPos: number }>({
    deck: null,
    startX: 0,
    startPos: 0,
  });

  const peaksA = useMemo(
    () => (deckA.buffer ? computeWaveformPeaks(deckA.buffer, 540) : []),
    [deckA.buffer]
  );
  const peaksB = useMemo(
    () => (deckB.buffer ? computeWaveformPeaks(deckB.buffer, 540) : []),
    [deckB.buffer]
  );

  useEffect(() => {
    let rafId = 0;

    const renderWaveforms = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          const halfH = Math.floor(h / 2);
          const centerX = w / 2;

          ctx.fillStyle = '#0D0E11';
          ctx.fillRect(0, 0, w, h);

          // Center divider line between Deck A & Deck B waveforms
          ctx.fillStyle = '#23262E';
          ctx.fillRect(0, halfH - 1, w, 2);

          const drawStrip = (
            deck: StackedWaveDeckInfo,
            peaks: ReturnType<typeof computeWaveformPeaks>,
            topY: number,
            bandH: number,
            isDeckA: boolean
          ) => {
            const posSec = getDeckPositionSec(deck.id);
            const dur = deck.buffer?.duration || 12;
            const liveBpm = deck.baseBpm * (1 + deck.pitchPct / 100);
            const beatSec = 60 / Math.max(40, liveBpm);
            const pxPerSec = w / zoomWindowSec;

            // Active loop highlight
            if (deck.loopBeats && deck.loopStartSec !== null) {
              const loopEnd = deck.loopStartSec + deck.loopBeats * (60 / Math.max(40, deck.baseBpm));
              const lx1 = centerX + (deck.loopStartSec - posSec) * pxPerSec;
              const lx2 = centerX + (loopEnd - posSec) * pxPerSec;
              ctx.fillStyle = isDeckA ? 'rgba(56, 189, 248, 0.16)' : 'rgba(239, 68, 68, 0.16)';
              ctx.fillRect(lx1, topY, Math.max(2, lx2 - lx1), bandH);
            }

            // Beatgrid ticks along top of track
            const startWindowSec = posSec - zoomWindowSec / 2;
            const endWindowSec = posSec + zoomWindowSec / 2;
            const firstBeatIdx = Math.floor(startWindowSec / beatSec);
            const lastBeatIdx = Math.ceil(endWindowSec / beatSec);

            for (let bIdx = firstBeatIdx; bIdx <= lastBeatIdx; bIdx++) {
              const bTime = bIdx * beatSec;
              const bx = centerX + (bTime - posSec) * pxPerSec;
              const isDownbeat = ((bIdx % 4) + 4) % 4 === 0;
              ctx.strokeStyle = isDownbeat ? 'rgba(239, 68, 68, 0.72)' : 'rgba(148, 163, 184, 0.2)';
              ctx.lineWidth = isDownbeat ? 1.5 : 1;
              ctx.beginPath();
              ctx.moveTo(bx, topY + 2);
              ctx.lineTo(bx, topY + (isDownbeat ? bandH : 12));
              ctx.stroke();

              if (isDownbeat) {
                ctx.fillStyle = '#EF4444';
                ctx.fillRect(bx - 1.5, topY + 1, 3, 5);
              }
            }

            // Waveform bars (Deck A cyan/blue gradient, Deck B crimson/red gradient)
            if (peaks.length > 0 && deck.buffer) {
              const barStep = 3;
              const baselineY = isDeckA ? topY + bandH - 4 : topY + 4;
              for (let x = 0; x < w; x += barStep) {
                const secAtX = posSec + (x - centerX) / pxPerSec;
                const wrapped = ((secAtX % dur) + dur) % dur;
                const bucketIdx = Math.min(
                  peaks.length - 1,
                  Math.max(0, Math.floor((wrapped / dur) * peaks.length))
                );
                const pk = peaks[bucketIdx];
                const amp = Math.max(0.06, Math.min(1, pk.peak * 0.85 + pk.low * 0.25));
                const barHeight = amp * (bandH - 12);

                if (isDeckA) {
                  ctx.fillStyle = secAtX < posSec ? '#0E7490' : '#22D3EE';
                  ctx.fillRect(x, baselineY - barHeight, 2, barHeight);
                  ctx.fillStyle = secAtX < posSec ? '#155E75' : '#A5F3FC';
                  ctx.fillRect(x, baselineY - barHeight * 0.42, 2, barHeight * 0.35);
                } else {
                  ctx.fillStyle = secAtX < posSec ? '#991B1B' : '#DC2626';
                  ctx.fillRect(x, baselineY, 2, barHeight);
                  ctx.fillStyle = secAtX < posSec ? '#7F1D1D' : '#FCA5A5';
                  ctx.fillRect(x, baselineY + barHeight * 0.12, 2, barHeight * 0.35);
                }
              }
            } else {
              // Empty flat grid line
              ctx.fillStyle = '#1E2129';
              ctx.fillRect(0, isDeckA ? topY + bandH - 3 : topY + 2, w, 1);
            }

            // Hotcue vertical flags
            deck.hotCues.forEach((cue, idx) => {
              if (cue === null) return;
              const cx = centerX + (cue - posSec) * pxPerSec;
              if (cx < -12 || cx > w + 12) return;
              ctx.fillStyle = isDeckA ? '#22D3EE' : '#F59E0B';
              ctx.fillRect(cx, topY, 2, bandH);
              ctx.fillRect(cx, topY + (isDeckA ? 2 : bandH - 13), 13, 11);
              ctx.fillStyle = '#090A0D';
              ctx.font = 'bold 9px monospace';
              ctx.fillText(String(idx + 1), cx + 3, topY + (isDeckA ? 11 : bandH - 4));
            });
          };

          drawStrip(deckA, peaksA, 0, halfH - 1, true);
          drawStrip(deckB, peaksB, halfH + 1, halfH - 1, false);

          // Exact VirtualDJ Center White Playhead Needle + Triangle
          ctx.fillStyle = '#F8FAFC';
          ctx.fillRect(centerX - 1, 0, 2, h);
          ctx.beginPath();
          ctx.moveTo(centerX - 6, 0);
          ctx.lineTo(centerX + 6, 0);
          ctx.lineTo(centerX, 7);
          ctx.closePath();
          ctx.fill();
        }
      }

      rafId = window.requestAnimationFrame(renderWaveforms);
    };

    rafId = window.requestAnimationFrame(renderWaveforms);
    return () => window.cancelAnimationFrame(rafId);
  }, [deckA, deckB, peaksA, peaksB, zoomWindowSec, getDeckPositionSec]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const isTop = e.clientY - rect.top < rect.height / 2;
    const deckId: DeckId = isTop ? 'A' : 'B';
    dragRef.current = {
      deck: deckId,
      startX: e.clientX,
      startPos: getDeckPositionSec(deckId),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { deck, startX, startPos } = dragRef.current;
    if (!deck) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pxPerSec = rect.width / zoomWindowSec;
    const deltaSec = (startX - e.clientX) / pxPerSec;
    onSeekDeck(deck, startPos + deltaSec);
  };

  const handlePointerUp = () => {
    dragRef.current.deck = null;
  };

  return (
    <div className="w-full bg-[#0D0E11] border-x border-b border-[#2C2E33] flex items-stretch select-none">
      {/* Left vertical scratch/crossfade micro rail matching Screenshot 1 */}
      <div className="w-7 bg-[#15171B] border-r border-[#262830] flex flex-col items-center justify-between py-1.5 px-1">
        <span className="text-[8px] font-mono text-cyan-400 font-bold">A</span>
        <div className="w-2 flex-1 my-1 rounded bg-[#0A0B0E] border border-[#2A2D35] relative overflow-hidden">
          <div
            className="absolute left-0 right-0 h-2 bg-red-500 rounded-sm"
            style={{ top: `${Math.round(crossfader * 78)}%` }}
          />
        </div>
        <span className="text-[8px] font-mono text-red-400 font-bold">B</span>
      </div>

      {/* Main Continuous Dual Stacked Waveform Canvas */}
      <div className="relative flex-1 min-w-0">
        <canvas
          ref={canvasRef}
          width={1200}
          height={96}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-full h-[88px] block cursor-ew-resize touch-none"
          title="Drag either waveform horizontally to scrub or beatmatch"
        />

        {/* Subtle overlay actions in corners */}
        <div className="absolute top-1 left-2 flex items-center gap-1.5 pointer-events-auto">
          <span className="px-1.5 py-0.5 rounded bg-black/70 border border-cyan-500/40 text-[9px] font-mono text-cyan-300 truncate max-w-[180px]">
            A · {deckA.buffer ? deckA.title : 'Empty'}
          </span>
        </div>

        <div className="absolute bottom-1 left-2 flex items-center gap-1.5 pointer-events-auto">
          <span className="px-1.5 py-0.5 rounded bg-black/70 border border-red-500/40 text-[9px] font-mono text-red-300 truncate max-w-[180px]">
            B · {deckB.buffer ? deckB.title : 'Empty'}
          </span>
        </div>

        <div className="absolute top-1 right-2 flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoomWindowSec((z) => (z === 8 ? 16 : z === 16 ? 4 : 8))}
            className="px-1.5 py-0.5 rounded bg-black/75 border border-[#383A42] text-[9px] font-mono text-slate-300 hover:text-white"
            title="Cycle waveform zoom"
          >
            {zoomWindowSec}s
          </button>
          <button
            type="button"
            onClick={() => onPhaseAlign('B')}
            className="px-1.5 py-0.5 rounded bg-black/75 border border-amber-500/40 text-[9px] font-mono text-amber-300 hover:bg-amber-500/20"
            title="Phase-lock Deck B beats onto Deck A beatgrid"
          >
            GRID LOCK
          </button>
        </div>
      </div>
    </div>
  );
}
