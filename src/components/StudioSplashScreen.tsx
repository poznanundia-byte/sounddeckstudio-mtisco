import React, { useEffect, useState } from 'react';
import { Music, Play } from 'lucide-react';
import { resolvePublicAsset } from '../assets/studioAssets';
import { MonthlyBrandIcon } from './MonthlyBrandIcon';

interface MusicNotesLoadingBarProps {
  progress: number;
  label?: string;
  sublabel?: string;
  size?: 'sm' | 'lg';
}

const STAFF_NOTES = [
  { glyph: '♩', offsetY: 10 },
  { glyph: '♪', offsetY: -4 },
  { glyph: '♫', offsetY: 4 },
  { glyph: '♬', offsetY: -10 },
  { glyph: '♩', offsetY: 6 },
  { glyph: '♪', offsetY: -6 },
  { glyph: '♫', offsetY: 8 },
  { glyph: '♬', offsetY: -8 },
  { glyph: '♪', offsetY: 2 },
  { glyph: '♫', offsetY: -5 },
  { glyph: '♩', offsetY: 9 },
  { glyph: '♬', offsetY: -9 },
  { glyph: '♫', offsetY: 0 },
  { glyph: '♬', offsetY: -4 },
];

export const MusicNotesLoadingBar: React.FC<MusicNotesLoadingBarProps> = ({
  progress,
  label = 'Loading SoundDeck Studio...',
  sublabel,
  size = 'lg',
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(progress)));
  const noteCount = STAFF_NOTES.length;

  return (
    <div className="w-full space-y-2.5" role="progressbar" aria-valuenow={clamped} aria-valuemin={0} aria-valuemax={100}>
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="font-medium text-slate-200 truncate">{label}</span>
        <span className="font-mono font-bold text-amber-400 tabular-nums shrink-0">
          {clamped}%
        </span>
      </div>

      {/* 5-Line Musical Staff Loading Track with Igniting Notes & Center Branded Spinner */}
      <div
        className={`relative w-full rounded-xl bg-[#0B0D10]/90 border border-amber-500/35 overflow-hidden shadow-inner ${
          size === 'lg' ? 'h-16 px-3 sm:px-4' : 'h-12 px-2.5'
        } flex items-center`}
      >
        {/* Subtle 5-Line Staff Wireframe */}
        <div className="absolute inset-x-3 inset-y-2.5 flex flex-col justify-between pointer-events-none" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((lineIdx) => (
            <div key={lineIdx} className="w-full h-px bg-slate-700/45" />
          ))}
        </div>

        {/* GPU-Accelerated Progress Energy Beam */}
        <div
          className="absolute inset-y-0 left-0 w-full origin-left transition-transform duration-150 ease-out pointer-events-none"
          style={{ transform: `scaleX(${clamped / 100})` }}
          aria-hidden="true"
        >
          <div className="w-full h-full bg-gradient-to-r from-amber-600/25 via-amber-500/35 to-amber-300/45" />
          <div className="absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-amber-300/70 to-transparent" />
          <div className="absolute inset-0 splash-beam-shimmer bg-gradient-to-r from-transparent via-white/20 to-transparent" />
        </div>

        {/* Treble Clef Anchor + Sequential Animated Music Notes */}
        <div className="relative z-10 w-full flex items-center justify-between gap-1">
          <span
            className={`font-serif font-bold text-amber-400 shrink-0 select-none ${
              size === 'lg' ? 'text-2xl mr-1 drop-shadow-[0_0_10px_rgba(245,158,11,0.7)]' : 'text-lg mr-0.5'
            }`}
            aria-hidden="true"
          >
            𝄞
          </span>

          <div className="flex-1 flex items-center justify-between gap-0.5 sm:gap-1 px-2">
            {STAFF_NOTES.map((item, idx) => {
              const threshold = Math.round(((idx + 0.5) / noteCount) * 100);
              const lit = clamped >= threshold;
              const isLead =
                lit && (idx === noteCount - 1 || clamped < Math.round(((idx + 1.5) / noteCount) * 100));

              return (
                <div
                  key={idx}
                  className="relative flex-1 flex items-center justify-center"
                  style={{ transform: `translateY(${size === 'lg' ? item.offsetY : Math.round(item.offsetY * 0.65)}px)` }}
                >
                  {isLead && clamped > 0 && clamped < 100 && (
                    <span
                      aria-hidden="true"
                      className="absolute w-7 h-7 rounded-full bg-amber-400/35 blur-[2px] animate-ping"
                    />
                  )}
                  <span
                    className={`font-bold select-none transition-opacity duration-150 ${
                      size === 'lg' ? 'text-lg sm:text-xl' : 'text-sm sm:text-base'
                    } ${
                      lit
                        ? 'text-amber-300 music-note-ignited opacity-100'
                        : 'text-slate-600 opacity-50'
                    }`}
                  >
                    {item.glyph}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* High-Resolution Branded Loading Spinner with Pulsing SoundDeck Studio Logo in Center */}
        <div
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-30 flex items-center justify-center pointer-events-none"
          aria-hidden="true"
        >
          <div className="relative flex items-center justify-center w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-[#0B0D10]/90 border border-amber-400/60 shadow-[0_0_20px_rgba(245,158,11,0.5)]">
            {/* Spinning Gradient Ring */}
            <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-amber-400 border-r-amber-300 animate-spin" />
            {/* Pulsing Branded Studio Logo in Center */}
            <img
              src={resolvePublicAsset('app-logo.png')}
              alt="SoundDeck Studio logo"
              className="w-6 h-6 sm:w-7 sm:h-7 rounded-md object-cover animate-logo-pulse"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          </div>
        </div>
      </div>

      {sublabel && (
        <div className="text-[11px] text-slate-400 text-center truncate">{sublabel}</div>
      )}
    </div>
  );
};

interface StudioSplashScreenProps {
  onComplete: () => void;
}

const FLOATING_NOTES = [
  { glyph: '♪', left: '8%', delay: '0s', dur: '3.2s' },
  { glyph: '♫', left: '16%', delay: '0.6s', dur: '3.8s' },
  { glyph: '♬', left: '24%', delay: '1.2s', dur: '3.1s' },
  { glyph: '♩', left: '34%', delay: '0.3s', dur: '3.6s' },
  { glyph: '♫', left: '66%', delay: '0.8s', dur: '3.4s' },
  { glyph: '♬', left: '76%', delay: '0.2s', dur: '3.9s' },
  { glyph: '♪', left: '84%', delay: '1.1s', dur: '3.0s' },
  { glyph: '♩', left: '91%', delay: '0.5s', dur: '3.5s' },
];

const EQ_BARS = [
  0.35, 0.58, 0.82, 0.48, 0.94, 0.72, 0.41, 0.88, 0.65, 1.0,
  0.76, 0.52, 0.91, 0.68, 0.85, 0.44, 0.95, 0.61, 0.78, 0.54,
];

export const StudioSplashScreen: React.FC<StudioSplashScreenProps> = ({ onComplete }) => {
  const [progress, setProgress] = useState(6);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const start = performance.now();
    const totalDurationMs = 2150;
    let rafId = 0;
    let exitTimer: number | null = null;

    const tick = (now: number) => {
      const elapsed = now - start;
      const ratio = Math.min(1, elapsed / totalDurationMs);
      // Dramatic ease-out curve hitting 100% smoothly
      const eased = 1 - Math.pow(1 - ratio, 2.2);
      const nextPct = Math.max(6, Math.min(100, Math.round(6 + eased * 94)));
      setProgress(nextPct);

      if (ratio < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        setExiting(true);
        exitTimer = window.setTimeout(() => {
          onComplete();
        }, 420);
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      if (exitTimer !== null) window.clearTimeout(exitTimer);
    };
  }, [onComplete]);

  const stageLabel =
    progress < 32
      ? 'Igniting Studio Audio Engine & Web Audio DSP...'
      : progress < 65
      ? 'Syncing Beat Pads, Multi-Track DAW & Virtual DJ...'
      : progress < 94
      ? 'Preparing Offline Vault & Discovery Stream Recorder...'
      : 'Session Armed — Entering SoundDeck Studio';

  const handleSkip = () => {
    if (exiting) return;
    setProgress(100);
    setExiting(true);
    window.setTimeout(() => onComplete(), 260);
  };

  return (
    <div
      className={`fixed inset-0 z-[100] bg-[#050608] text-slate-100 flex flex-col items-center justify-center p-5 overflow-hidden transition-all duration-500 ${
        exiting ? 'opacity-0 scale-105 pointer-events-none' : 'opacity-100 scale-100'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="SoundDeck Studio Splash Screen"
    >
      {/* Extreme Acoustic Stage Spotlights & Ambient Aura */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(245, 158, 11, 0.22) 0%, rgba(217, 70, 239, 0.06) 35%, rgba(5, 6, 8, 0.98) 74%)',
        }}
        aria-hidden="true"
      />
      <div
        className="absolute -inset-x-20 top-0 h-full splash-light-sweep bg-gradient-to-r from-transparent via-amber-400/15 to-transparent pointer-events-none"
        aria-hidden="true"
      />

      {/* Rising Floating Musical Notes across Stage */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        {FLOATING_NOTES.map((note, idx) => (
          <span
            key={idx}
            className="absolute bottom-12 text-2xl sm:text-3xl font-bold text-amber-400/70 drop-shadow-[0_0_12px_rgba(245,158,11,0.55)] splash-note-float"
            style={{
              left: note.left,
              animationDelay: note.delay,
              animationDuration: note.dur,
            }}
          >
            {note.glyph}
          </span>
        ))}
      </div>

      {/* Main Center Stage Anchor */}
      <div className="relative z-10 w-full max-w-xl flex flex-col items-center text-center gap-6">
        {/* Concentric Sub-Bass Shockwaves & Counter-Rotating Harmonic Orbits */}
        <div className="relative w-44 h-44 sm:w-48 sm:h-48 flex items-center justify-center">
          <div
            className="absolute inset-2 rounded-full border border-amber-400/50 splash-shockwave"
            aria-hidden="true"
          />
          <div
            className="absolute inset-2 rounded-full border border-rose-500/40 splash-shockwave-delayed"
            aria-hidden="true"
          />

          <div
            className="absolute inset-0 rounded-full border border-dashed border-amber-500/45 splash-orbit flex items-start justify-center"
            aria-hidden="true"
          >
            <span className="-mt-3 text-amber-300 text-base font-bold drop-shadow-[0_0_8px_rgba(245,158,11,0.9)]">
              ♫
            </span>
          </div>

          <div
            className="absolute inset-3 rounded-full border border-slate-600/50 splash-orbit-reverse flex items-end justify-center"
            aria-hidden="true"
          >
            <span className="-mb-3 text-rose-400 text-sm font-bold drop-shadow-[0_0_8px_rgba(244,63,94,0.85)]">
              ♬
            </span>
          </div>

          {/* Center Emblem Container with Monthly Brand Icon */}
          <div className="relative flex items-center justify-center">
            <MonthlyBrandIcon size="xl" interactive={false} />
          </div>
        </div>

        {/* Display Brand Headline */}
        <div className="space-y-2">
          <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-50">
            SoundDeck <span className="text-amber-400">Studio</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 max-w-md mx-auto">
            Create beats, mix live decks, discover global tracks, and save sessions offline across every screen.
          </p>
        </div>

        {/* Stereo Spectrum Equalizer Flame Strip */}
        <div
          className="flex items-end justify-center gap-1 sm:gap-1.5 h-10 w-full max-w-sm px-2"
          aria-hidden="true"
        >
          {EQ_BARS.map((peak, idx) => (
            <span
              key={idx}
              className="flex-1 rounded-t-full bg-gradient-to-t from-amber-600 via-amber-400 to-rose-300 splash-eq-bar"
              style={{
                height: `${Math.round(peak * 100)}%`,
                animationDelay: `${(idx % 7) * 0.08}s`,
              }}
            />
          ))}
        </div>

        {/* Music Notes Progress Bar */}
        <div className="w-full max-w-lg px-1">
          <MusicNotesLoadingBar
            progress={progress}
            label={stageLabel}
            sublabel="Full Web Audio Synth · Live Stream Recorder · Offline Cache"
            size="lg"
          />
        </div>

        <button
          type="button"
          onClick={handleSkip}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#13161B] hover:bg-[#1B2028] border border-[#2A313E] hover:border-amber-500/50 text-xs font-semibold text-slate-200 inline-flex items-center gap-2 transition-colors"
        >
          <Play className="w-3.5 h-3.5 text-amber-400 fill-current" />
          <span>Enter Studio Now</span>
        </button>
      </div>
    </div>
  );
};
