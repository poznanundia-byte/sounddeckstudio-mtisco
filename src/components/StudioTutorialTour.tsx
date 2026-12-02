import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Music,
  SlidersHorizontal,
  Disc3,
  Compass,
  Users,
  HardDrive,
  UserCircle2,
  X,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';

interface StudioTutorialTourProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateTab?: (tab: 'social' | 'creation' | 'daw' | 'vdj' | 'discover' | 'offline' | 'admin') => void;
  onOpenAuth?: () => void;
}

interface TourStep {
  title: string;
  subtitle: string;
  description: string;
  highlights: string[];
  icon: typeof Music;
  tabId?: 'social' | 'creation' | 'daw' | 'vdj' | 'discover' | 'offline';
  badge: string;
  actionType?: 'open_auth';
}

const TOUR_STEPS: TourStep[] = [
  {
    title: 'Welcome to SoundDeck Studio',
    subtitle: 'All-in-One Web Music Production, Mixing & DJ Suite',
    description:
      'Produce beats, arrange multitrack projects, mix live on dual Virtual DJ decks, connect with fans in Social Hub, and install offline across phone, tablet, laptop, and desktop.',
    highlights: [
      'Header Metronome, Time Signature & Tap Tempo',
      'Press ⌘K / Ctrl+K anytime for Quick Command Palette',
      'You can skip this tutorial anytime using the Skip button below',
    ],
    icon: Sparkles,
    badge: 'Overview',
  },
  {
    title: 'Account & Social Profile Studio',
    subtitle: 'Build Your Artist Identity While Registering',
    description:
      'Open Register / Sign In in the top bar to sign in with Email, Google, or Global SMS—with your Social Profile card right beside it to upload a photo, bio, banner theme, music genres, location, and social handles.',
    highlights: [
      'Upload & crop your circular profile picture or paste an image URL',
      'Pick from 5 cover themes and up to 8 genre tags',
      'Link Instagram, TikTok, YouTube & BuymeSoda handles',
    ],
    icon: UserCircle2,
    badge: 'Profile & Auth',
    actionType: 'open_auth',
  },
  {
    title: 'Music Creation & Beat Pads',
    subtitle: 'Craft Beats, Custom Samples & AI Lyrics',
    description:
      'Trigger responsive drum pads, record live mic/instrument takes, generate custom loops and lyrics, and align vocal cadence directly to your global studio BPM.',
    highlights: [
      '16-pad velocity sampler with Discover sample chopping',
      'Interactive 3D Mastering Stage visualizer',
      'Cloud project save & instant DAW stem handoff',
    ],
    icon: Music,
    tabId: 'creation',
    badge: 'Music Creation',
  },
  {
    title: 'Pro Multitrack DAW & Effects',
    subtitle: 'Arrange, Edit Piano Roll & Master Stems',
    description:
      'Build full songs on the multitrack timeline with an integrated MIDI Piano Roll, vocal intelligence pitch/timing tools, channel EQ & reverb racks, and WAV/MP3 export.',
    highlights: [
      'Multi-track lane mixer with mute, solo & pan',
      'Synced to global beat signature (4/4, 3/4, 6/8)',
      'Master bus limiter & instant bounce export',
    ],
    icon: SlidersHorizontal,
    tabId: 'daw',
    badge: 'DAW Tab',
  },
  {
    title: 'Virtual DJ Console & Crossfader',
    subtitle: 'Live Dual-Deck Mixing & Vinyl Scratching',
    description:
      'Load tracks onto Decks A & B, scrub responsive vinyl platters, lock tempo sync, trigger hot cues, and swipe horizontally on touch devices to crossfade seamlessly.',
    highlights: [
      'Camelot harmonic key detection & BPM lock',
      'Dual 3-band EQ, filter knobs & live FX rack',
      'Touch-friendly crossfader & cue monitoring',
    ],
    icon: Disc3,
    tabId: 'vdj',
    badge: 'Virtual DJ',
  },
  {
    title: 'Global Discover & Auto-Recorder',
    subtitle: 'Stream Catalog, Rip Loops & Karaoke Mode',
    description:
      'Search global tracks, preview or stream full versions in the persistent floating player, chop slices straight onto your beat pads, or save tracks to your offline vault.',
    highlights: [
      'Persistent mini-player keeps playing across all tabs',
      'One-click Send Slice to Drum Pad & Offline Save',
      'Synced Karaoke lyric view while streaming',
    ],
    icon: Compass,
    tabId: 'discover',
    badge: 'Discover Tab',
  },
  {
    title: 'Social Hub, Comments & BuymeSoda',
    subtitle: 'Publish Campaigns, Discuss Drops & Tip Creators',
    description:
      'Launch omnichannel drop campaigns across Instagram, TikTok, WhatsApp, and YouTube, post comments on creator campaigns, and receive fan tips directly via BuymeSoda.',
    highlights: [
      'Live campaign comment threads with creators & fans',
      'Public Creator Directory powered by Social Profiles',
      'Direct BuymeSoda support pledges for artists & owner',
    ],
    icon: Users,
    tabId: 'social',
    badge: 'Social Hub',
  },
  {
    title: 'Offline Library & Device Installer',
    subtitle: 'Take Your Studio Anywhere — Zero Internet Required',
    description:
      'Manage cached tracks in IndexedDB, pair wireless devices via QR code, or install SoundDeck Studio as a native-feel PWA or desktop launcher with automatic monthly upgrades.',
    highlights: [
      'Works offline with IndexedDB audio storage',
      'Adaptive layouts for Phone, Tablet, Laptop & Desktop',
      'Wireless QR pairing & quick app launcher download',
    ],
    icon: HardDrive,
    tabId: 'offline',
    badge: 'Offline & App',
  },
];

export const StudioTutorialTour: React.FC<StudioTutorialTourProps> = ({
  isOpen,
  onClose,
  onNavigateTab,
  onOpenAuth,
}) => {
  const [currentStepIdx, setCurrentStepIdx] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setCurrentStepIdx(0);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const step = TOUR_STEPS[currentStepIdx];
  const Icon = step.icon;
  const isLast = currentStepIdx === TOUR_STEPS.length - 1;

  const handleNext = () => {
    if (isLast) {
      onClose();
    } else {
      const nextIdx = currentStepIdx + 1;
      setCurrentStepIdx(nextIdx);
      if (TOUR_STEPS[nextIdx]?.tabId && onNavigateTab) {
        onNavigateTab(TOUR_STEPS[nextIdx].tabId!);
      }
    }
  };

  const handlePrev = () => {
    if (currentStepIdx > 0) {
      const prevIdx = currentStepIdx - 1;
      setCurrentStepIdx(prevIdx);
      if (TOUR_STEPS[prevIdx]?.tabId && onNavigateTab) {
        onNavigateTab(TOUR_STEPS[prevIdx].tabId!);
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-[130] bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="SoundDeck Studio Guided Tour"
    >
      <div className="relative w-full max-w-2xl rounded-3xl bg-[#11141B] border border-amber-500/50 p-6 sm:p-8 space-y-5 shadow-[0_0_60px_rgba(245,158,11,0.3)] overflow-hidden">
        {/* Ambient glow */}
        <div className="absolute -right-20 -top-20 w-52 h-52 bg-amber-500/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -left-20 -bottom-20 w-52 h-52 bg-purple-500/15 rounded-full blur-3xl pointer-events-none" />

        {/* Header Controls */}
        <div className="flex items-center justify-between gap-3 relative z-10">
          <div className="flex items-center gap-2">
            <span className="px-3 py-1 rounded-full bg-amber-500/20 border border-amber-500/40 text-[11px] font-mono font-bold text-amber-300">
              {step.badge} ({currentStepIdx + 1} of {TOUR_STEPS.length})
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-semibold text-slate-300 flex items-center gap-1.5 transition-colors"
          >
            <span>Skip Tour</span>
            <X className="w-4 h-4 text-amber-400" />
          </button>
        </div>

        {/* Step Content */}
        <div className="space-y-4 relative z-10 text-center sm:text-left flex flex-col sm:flex-row items-center sm:items-start gap-5">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-500/25 to-purple-500/25 border border-amber-400/50 flex items-center justify-center shrink-0 shadow-[0_0_20px_rgba(245,158,11,0.4)]">
            <Icon className="w-8 h-8 text-amber-300" />
          </div>
          <div className="space-y-2 flex-1">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-100 tracking-tight">
              {step.title}
            </h2>
            <div className="text-xs font-semibold text-amber-400">{step.subtitle}</div>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed pt-0.5">
              {step.description}
            </p>
            <ul className="space-y-1.5 pt-2 text-left">
              {step.highlights.map((item) => (
                <li
                  key={item}
                  className="text-xs text-slate-300 flex items-start gap-2 bg-[#0B0D10]/70 border border-[#232833] rounded-lg px-3 py-1.5"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 mt-1.5 shrink-0" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            {step.actionType === 'open_auth' && onOpenAuth && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAuth();
                  }}
                  className="min-h-[38px] px-4 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-semibold text-amber-300 transition-colors"
                >
                  Open Register &amp; Social Profile Studio
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Step Indicators */}
        <div className="flex items-center justify-center gap-1.5 pt-1 relative z-10">
          {TOUR_STEPS.map((s, idx) => (
            <button
              key={s.badge}
              type="button"
              onClick={() => {
                setCurrentStepIdx(idx);
                if (TOUR_STEPS[idx].tabId && onNavigateTab) {
                  onNavigateTab(TOUR_STEPS[idx].tabId!);
                }
              }}
              className={`h-2 rounded-full transition-all ${
                idx === currentStepIdx ? 'w-8 bg-amber-400' : 'w-2 bg-slate-700 hover:bg-slate-500'
              }`}
              aria-label={`Go to step ${idx + 1}: ${s.title}`}
            />
          ))}
        </div>

        {/* Footer Navigation Buttons */}
        <div className="flex items-center justify-between gap-3 pt-4 border-t border-[#232833] relative z-10">
          <button
            type="button"
            disabled={currentStepIdx === 0}
            onClick={handlePrev}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors disabled:opacity-40"
          >
            <ChevronLeft className="w-4 h-4 text-amber-400" />
            <span>Previous</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-300 hover:text-slate-100 transition-colors"
            >
              Skip
            </button>
            <button
              type="button"
              onClick={handleNext}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors shadow-lg shadow-amber-500/25"
            >
              <span>{isLast ? 'Get Started' : 'Next'}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

