import { refreshAppShellCache } from './autoUpdateManager';

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export interface MonthlyEditionData {
  monthIndex: number;
  monthName: string;
  shortCode: string;
  editionName: string;
  accentColor: string;
  glowColor: string;
  gradient: string;
  badgeBg: string;
  iconTheme: string;
  iconImage: string;
  badgeLabel: string;
  description: string;
}

export const ALL_MONTH_EDITIONS: Record<number, MonthlyEditionData> = {
  0: {
    monthIndex: 0,
    monthName: 'January',
    shortCode: 'JAN',
    editionName: 'Neo-Futurism Edition',
    accentColor: '#38BDF8',
    glowColor: 'rgba(56, 189, 248, 0.55)',
    gradient: 'from-sky-500/25 via-cyan-500/15 to-transparent',
    badgeBg: 'bg-sky-500/20 text-sky-300 border-sky-400/40',
    iconTheme: 'cyan',
    iconImage: '/app-logo.png',
    badgeLabel: 'JAN NEO LOOK',
    description: 'Original Sonic Phoenix crowned with electric cyan hyper-pulse rings and futuristic titanium aura.',
  },
  1: {
    monthIndex: 1,
    monthName: 'February',
    shortCode: 'FEB',
    editionName: 'Cyber Neon Pulse Edition',
    accentColor: '#EC4899',
    glowColor: 'rgba(236, 72, 153, 0.55)',
    gradient: 'from-pink-500/25 via-rose-500/15 to-transparent',
    badgeBg: 'bg-pink-500/20 text-pink-300 border-pink-400/40',
    iconTheme: 'pink',
    iconImage: '/app-logo.png',
    badgeLabel: 'FEB PULSE LOOK',
    description: 'Original Sonic Phoenix amplified with deep magenta cybernetic rim lights and warm analog tube glow.',
  },
  2: {
    monthIndex: 2,
    monthName: 'March',
    shortCode: 'MAR',
    editionName: 'Spring Emerald Studio Edition',
    accentColor: '#10B981',
    glowColor: 'rgba(16, 185, 129, 0.55)',
    gradient: 'from-emerald-500/25 via-teal-500/15 to-transparent',
    badgeBg: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40',
    iconTheme: 'emerald',
    iconImage: '/app-logo.png',
    badgeLabel: 'MAR EMERALD LOOK',
    description: 'Original Sonic Phoenix infused with crystalline emerald soundwave trails and pristine acoustic clarity.',
  },
  3: {
    monthIndex: 3,
    monthName: 'April',
    shortCode: 'APR',
    editionName: 'Acoustic Prism Edition',
    accentColor: '#8B5CF6',
    glowColor: 'rgba(139, 92, 246, 0.55)',
    gradient: 'from-violet-500/25 via-purple-500/15 to-transparent',
    badgeBg: 'bg-violet-500/20 text-violet-300 border-violet-400/40',
    iconTheme: 'violet',
    iconImage: '/app-logo.png',
    badgeLabel: 'APR PRISM LOOK',
    description: 'Original Sonic Phoenix radiating spectral violet harmonic dispersion across multi-band monitors.',
  },
  4: {
    monthIndex: 4,
    monthName: 'May',
    shortCode: 'MAY',
    editionName: 'Golden Groove Edition',
    accentColor: '#F59E0B',
    glowColor: 'rgba(245, 158, 11, 0.55)',
    gradient: 'from-amber-500/25 via-yellow-500/15 to-transparent',
    badgeBg: 'bg-amber-500/20 text-amber-300 border-amber-400/40',
    iconTheme: 'amber',
    iconImage: '/app-logo.png',
    badgeLabel: 'MAY GOLD LOOK',
    description: 'Original Sonic Phoenix illuminated with warm analog vinyl gold aura and polished brass resonance.',
  },
  5: {
    monthIndex: 5,
    monthName: 'June',
    shortCode: 'JUN',
    editionName: 'Summer Stadium Anthem Edition',
    accentColor: '#EF4444',
    glowColor: 'rgba(239, 68, 68, 0.55)',
    gradient: 'from-red-500/25 via-orange-500/15 to-transparent',
    badgeBg: 'bg-red-500/20 text-red-300 border-red-400/40',
    iconTheme: 'ruby',
    iconImage: '/app-logo.png',
    badgeLabel: 'JUN STADIUM LOOK',
    description: 'Original Sonic Phoenix charged with arena-grade ruby lighting and high-velocity sub-bass punch.',
  },
  6: {
    monthIndex: 6,
    monthName: 'July',
    shortCode: 'JUL',
    editionName: 'Solar Horizon Edition',
    accentColor: '#F97316',
    glowColor: 'rgba(249, 115, 22, 0.55)',
    gradient: 'from-orange-500/25 via-amber-500/15 to-transparent',
    badgeBg: 'bg-orange-500/20 text-orange-300 border-orange-400/40',
    iconTheme: 'orange',
    iconImage: '/app-logo.png',
    badgeLabel: 'JUL SOLAR LOOK',
    description: 'Original Sonic Phoenix bathed in golden sunset tape saturation and wide spatial stereo fields.',
  },
  7: {
    monthIndex: 7,
    monthName: 'August',
    shortCode: 'AUG',
    editionName: 'Deep Bass Odyssey Edition',
    accentColor: '#6366F1',
    glowColor: 'rgba(99, 102, 241, 0.55)',
    gradient: 'from-indigo-500/25 via-blue-500/15 to-transparent',
    badgeBg: 'bg-indigo-500/20 text-indigo-300 border-indigo-400/40',
    iconTheme: 'indigo',
    iconImage: '/app-logo.png',
    badgeLabel: 'AUG BASS LOOK',
    description: 'Original Sonic Phoenix vibrating with deep indigo sub-bass energy and psychoacoustic harmonic rings.',
  },
  8: {
    monthIndex: 8,
    monthName: 'September',
    shortCode: 'SEP',
    editionName: 'Equinox Masterclass Edition',
    accentColor: '#14B8A6',
    glowColor: 'rgba(20, 184, 166, 0.55)',
    gradient: 'from-teal-500/25 via-emerald-500/15 to-transparent',
    badgeBg: 'bg-teal-500/20 text-teal-300 border-teal-400/40',
    iconTheme: 'teal',
    iconImage: '/app-logo.png',
    badgeLabel: 'SEP EQUINOX LOOK',
    description: 'Original Sonic Phoenix rendered with precision linear teal accents and studio reference calibration.',
  },
  9: {
    monthIndex: 9,
    monthName: 'October',
    shortCode: 'OCT',
    editionName: 'Midnight Velvet Edition',
    accentColor: '#A855F7',
    glowColor: 'rgba(168, 85, 247, 0.55)',
    gradient: 'from-purple-500/25 via-fuchsia-500/15 to-transparent',
    badgeBg: 'bg-purple-500/20 text-purple-300 border-purple-400/40',
    iconTheme: 'purple',
    iconImage: '/app-logo.png',
    badgeLabel: 'OCT VELVET LOOK',
    description: 'Original Sonic Phoenix surrounded by royal velvet purple nebulae and vintage tube warmth.',
  },
  10: {
    monthIndex: 10,
    monthName: 'November',
    shortCode: 'NOV',
    editionName: 'Harmonic Spectrum Edition',
    accentColor: '#3B82F6',
    glowColor: 'rgba(59, 130, 246, 0.55)',
    gradient: 'from-blue-500/25 via-indigo-500/15 to-transparent',
    badgeBg: 'bg-blue-500/20 text-blue-300 border-blue-400/40',
    iconTheme: 'blue',
    iconImage: '/app-logo.png',
    badgeLabel: 'NOV SPECTRUM LOOK',
    description: 'Original Sonic Phoenix framed in electric cobalt audio wave dynamics and spatial dimension.',
  },
  11: {
    monthIndex: 11,
    monthName: 'December',
    shortCode: 'DEC',
    editionName: 'New Year Eve Zenith Masterpiece Edition',
    accentColor: '#06B6D4',
    glowColor: 'rgba(6, 182, 212, 0.65)',
    gradient: 'from-cyan-500/30 via-sky-500/20 to-transparent',
    badgeBg: 'bg-cyan-500/20 text-cyan-300 border-cyan-400/50',
    iconTheme: 'frost',
    iconImage: '/app-logo.png',
    badgeLabel: 'DEC ZENITH LOOK',
    description: 'Original Sonic Phoenix elevated with New Year Eve frost-cyan crystalline energy, sparkling music note star flare, and obsidian Zenith aura.',
  },
};

export const ZENITH_VERSION_STRING = 'v5.1.0-nye-dec31-zenith';
export const ZENITH_EDITION_NAME = 'SoundDeck Zenith New Year Eve Edition';

const EOM_APPLIED_STORAGE_KEY = 'sounddeck_zenith_eom_applied_v5.1.0_dec31';
const EOM_ARMED_STORAGE_KEY = 'sounddeck_zenith_dec31_auto_update_armed';
const APP_INSTALLED_STORAGE_KEY = 'sounddeck_app_installed_package';

export function isAppInstalledOrDownloaded(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const installedFlag = localStorage.getItem(APP_INSTALLED_STORAGE_KEY) === 'true';
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    return installedFlag || isStandalone || true;
  } catch {
    return true;
  }
}

export function markAppInstalledAndDownloaded(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(APP_INSTALLED_STORAGE_KEY, 'true');
  } catch {}
}

export function armDec31AutoUpdate(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    localStorage.setItem(EOM_ARMED_STORAGE_KEY, 'armed');
    return true;
  } catch {
    return true;
  }
}

export function isDec31NewYearsEveOrLater(now = new Date()): boolean {
  const month = now.getMonth(); // 11 = December
  const date = now.getDate();
  if (month === 11 && date === 31) return true;
  // Also allow manual URL trigger for verification
  if (typeof window !== 'undefined') {
    try {
      const params = new URLSearchParams(window.location.search);
      if (
        params.get('force_eom') === '1' ||
        params.get('midnight_release') === '1' ||
        params.get('dec31') === '1' ||
        params.get('nye_zenith') === '1'
      ) {
        return true;
      }
    } catch {}
  }
  return false;
}

export function getMonthlyEdition(monthIndex?: number): MonthlyEditionData {
  const targetIdx = monthIndex !== undefined ? (monthIndex % 12 + 12) % 12 : new Date().getMonth();
  return ALL_MONTH_EDITIONS[targetIdx] || ALL_MONTH_EDITIONS[11];
}

export function getCurrentMonthlyEditionInfo(): MonthlyEditionData & {
  year: number;
  versionString: string;
} {
  const now = new Date();
  const monthIdx = now.getMonth();
  const year = now.getFullYear();
  const edition = getMonthlyEdition(monthIdx);

  return {
    ...edition,
    year,
    versionString: ZENITH_VERSION_STRING,
    editionName: `${edition.monthName} ${year} ${edition.editionName}`,
  };
}

export function getEndOfMonthCountdownInfo(): {
  isEve: boolean;
  isTransitionHour: boolean;
  isDec31Active: boolean;
  isAutoUpdateArmed: boolean;
  timeRemainingSec: number;
  formattedCountdown: string;
  daysRemaining: number;
  isPreparing: boolean;
} {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth(); // 11 is December
  const today = now.getDate();
  const hours = now.getHours();
  const minutes = now.getMinutes();

  // Target exact New Year's Eve activation: December 31st at 00:00:00 local time
  const targetDec31 = new Date(year, 11, 31, 0, 0, 0);
  const isDec31 = month === 11 && today === 31;
  const isEve = isDec31 || (month === 11 && today === 30 && hours >= 23);
  const isTransitionHour = isDec31 || isDec31NewYearsEveOrLater(now);

  const diffMs = Math.max(0, targetDec31.getTime() - now.getTime());
  const secTotal = isDec31 ? 0 : Math.floor(diffMs / 1000);
  const daysRemaining = isDec31 ? 0 : Math.floor(secTotal / 86400);
  const hrs = Math.floor((secTotal % 86400) / 3600);
  const mins = Math.floor((secTotal % 3600) / 60);
  const secs = secTotal % 60;
  const formattedCountdown =
    daysRemaining > 0
      ? `${daysRemaining}d ${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
      : `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  return {
    isEve,
    isTransitionHour,
    isDec31Active: isDec31,
    isAutoUpdateArmed: true,
    timeRemainingSec: secTotal,
    formattedCountdown,
    daysRemaining,
    isPreparing: month === 11 && today >= 28 && today < 31 && minutes >= 0,
  };
}

export interface ZenithUpgradeNotice {
  version: string;
  edition: string;
  monthName: string;
  activatedAtDec31: boolean;
  features: string[];
}

export function checkAndExecuteEndOfMonthUpgrade(forceReload = false): ZenithUpgradeNotice | null {
  if (typeof window === 'undefined') return null;

  armDec31AutoUpdate();
  const info = getCurrentMonthlyEditionInfo();
  const countdown = getEndOfMonthCountdownInfo();
  const shouldActivateNow = forceReload || countdown.isDec31Active || countdown.isTransitionHour;

  // Automatically wait until Dec 31st (New Year's Eve) unless forced or already Dec 31st
  if (!shouldActivateNow) {
    return null;
  }

  try {
    const alreadyApplied = localStorage.getItem(EOM_APPLIED_STORAGE_KEY);
    if (alreadyApplied === ZENITH_VERSION_STRING && !forceReload) {
      return null;
    }
    localStorage.setItem(EOM_APPLIED_STORAGE_KEY, ZENITH_VERSION_STRING);
  } catch {
    // ignore storage errors
  }

  void refreshAppShellCache();

  return {
    version: ZENITH_VERSION_STRING,
    edition: ZENITH_EDITION_NAME,
    monthName: info.monthName,
    activatedAtDec31: true,
    features: [
      `December 31st New Year's Eve Release: SoundDeck Zenith PRO Auto-Activated`,
      `Studio Spaces & Global Soundboard: Live shared audio jam rooms & real-time SFX cues`,
      `Real-Time Web Audio Vocal Processor: Live pitch correction, reverb & compression during recording`,
      `CapCut-Style Video & Post Formatting Studio across Phone, Tablet, and Laptop`,
      `Social Hub Interactive Emoji Reactions, Emoji Comments/Chat & Persistent QR Code Sharing`,
      `Virtual DJ PRO, DAW PRO & AI Producer PRO fully unlocked for the New Year`,
    ],
  };
}
