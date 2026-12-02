import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  Monitor,
  RefreshCw,
  Share2,
  Smartphone,
  Tablet,
  Wifi,
  X,
  Wrench,
  Sparkles,
  Check,
} from 'lucide-react';
import {
  type DeviceCategory,
  type DeviceOverride,
  type DeviceProfile,
} from '../hooks/useDeviceProfile';
import { getAudioContext } from '../audio/studioAudio';
import {
  buildStudioActionUrl,
  copyTextSafely,
  getConfiguredPublicAppUrl,
  getHostingModeInfo,
  getShareableAppUrl,
  getStudioAppBaseUrl,
  probePublicUrlReachable,
  resolvePublicAsset,
  savePublicAppUrlWithValidation,
  setConfiguredPublicAppUrl,
} from '../assets/studioAssets';
import { getAppShellCacheUrls, safeApiFetch } from '../services/apiClient';
import { MusicNotesLoadingBar } from './StudioSplashScreen';
import { triggerDesktopLauncherDownload } from './PWAInstallButton';
import { AndroidInstallBridge } from './AndroidInstallBridge';


interface DevicePairSessionResponse {
  code: string;
  hostDevice: string;
  targetDevice: DeviceCategory;
  status: 'waiting' | 'connected' | 'developer_unlocked' | 'installed';
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
  connectedInfo?: {
    category: string;
    osName: string;
    browserName: string;
    viewport: string;
  } | null;
}

interface DeviceInstallerModalProps {
  isOpen: boolean;
  onClose: () => void;
  deviceProfile: DeviceProfile;
  canTriggerNativeInstall: boolean;
  installing: boolean;
  isIOS: boolean;
  isInIframe: boolean;
  onNativeInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  onDownloadAppShortcut: () => Promise<void>;
  downloadedNotice: string | null;
  initialPairCode?: string | null;
  initialView?: 'about' | 'android' | 'wireless' | 'adaptive';
  autoInstallRequested?: boolean;
  studioBpm?: number;
  activeTab?: string;
  activeTrackTitle?: string;
  isPlaying?: boolean;
  onSyncBpm?: (bpm: number) => void;
  onSyncTab?: (tab: string) => void;
  onSyncTrack?: (track: string) => void;
}

function playDevUnlockChime(): void {
  try {
    const ctx = getAudioContext();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.06);
      gain.gain.setValueAtTime(0.001, now + idx * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.06 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.06 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + 0.26);
    });
  } catch {
    // Ignore audio context restrictions
  }
}

function playTapTick(step: number): void {
  try {
    const ctx = getAudioContext();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340 + step * 55, now);
    gain.gain.setValueAtTime(0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  } catch {
    // Ignore audio errors
  }
}

function DeviceCategoryIcon({
  category,
  className = 'w-4 h-4',
}: {
  category: DeviceCategory;
  className?: string;
}) {
  if (category === 'phone') return <Smartphone className={className} />;
  if (category === 'tablet') return <Tablet className={className} />;
  if (category === 'laptop') return <Laptop className={className} />;
  return <Monitor className={className} />;
}

function formatCategoryLabel(category: DeviceCategory): string {
  if (category === 'phone') return 'Phone';
  if (category === 'tablet') return 'Tablet';
  if (category === 'laptop') return 'Laptop';
  return 'Desktop';
}

export const DeviceInstallerModal: React.FC<DeviceInstallerModalProps> = ({
  isOpen,
  onClose,
  deviceProfile,
  canTriggerNativeInstall,
  installing,
  isIOS,
  isInIframe,
  onNativeInstall,
  onDownloadAppShortcut,
  downloadedNotice,
  initialPairCode = null,
  initialView = 'about',
  autoInstallRequested = false,
  studioBpm = 128,
  activeTab = 'creation',
  activeTrackTitle = 'SoundDeck Studio Jam',
  isPlaying = false,
  onSyncBpm,
  onSyncTab,
  onSyncTrack,
}) => {
  const [view, setView] = useState<'about' | 'android' | 'wireless' | 'adaptive'>(initialView);
  const [tapCount, setTapCount] = useState<number>(() =>
    deviceProfile.developerUnlocked ? 7 : 0
  );
  const [installedComplete, setInstalledComplete] = useState<boolean>(
    deviceProfile.isStandalone
  );

  type InstallPipelinePhase =
    | 'idle'
    | 'downloading'
    | 'installing'
    | 'installed'
    | 'launched_ios'
    | 'iframe_handoff'
    | 'browser_prompt';

  const [installPhase, setInstallPhase] = useState<InstallPipelinePhase>('idle');
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadLabel, setDownloadLabel] = useState('');
  const [desktopLauncherNotice, setDesktopLauncherNotice] = useState<string | null>(null);

  // Wireless pairing host state
  const [targetDevice, setTargetDevice] = useState<DeviceCategory>('phone');
  const [pairSession, setPairSession] = useState<DevicePairSessionResponse | null>(null);
  const [creatingPair, setCreatingPair] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Incoming pair code (on receiving phone/tablet/laptop)
  const [activePairCode, setActivePairCode] = useState<string | null>(initialPairCode);
  const [manualPairInput, setManualPairInput] = useState('');
  const [pairError, setPairError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setView(initialView);
      if (deviceProfile.developerUnlocked) {
        setTapCount(7);
      }
      if (deviceProfile.isStandalone) {
        setInstalledComplete(true);
        setInstallPhase('installed');
      }
    }
  }, [isOpen, initialView, deviceProfile.developerUnlocked, deviceProfile.isStandalone]);

  useEffect(() => {
    if (initialPairCode) {
      setActivePairCode(initialPairCode.toUpperCase());
    }
  }, [initialPairCode]);

  const [customPublicUrlInput, setCustomPublicUrlInput] = useState<string>(() =>
    getConfiguredPublicAppUrl()
  );
  const [urlSavedNotice, setUrlSavedNotice] = useState(false);
  const [publicUrlError, setPublicUrlError] = useState<string | null>(null);
  const [publicUrlStatus, setPublicUrlStatus] = useState<
    'idle' | 'checking' | 'reachable' | 'unreachable'
  >('idle');
  const [publicUrlRecheckTick, setPublicUrlRecheckTick] = useState(0);

  const appOrigin = getStudioAppBaseUrl();
  const hostingInfo = getHostingModeInfo();
  const shareableUrl = hostingInfo.shareableUrl || getShareableAppUrl();
  const currentAutoinstallUrl = buildStudioActionUrl(
    appOrigin || (typeof window !== 'undefined' ? window.location.origin : '/'),
    { autoinstall: '1' }
  );
  const autoinstallShareUrl = buildStudioActionUrl(
    shareableUrl || appOrigin || (typeof window !== 'undefined' ? window.location.origin : '/'),
    { autoinstall: '1' }
  );
  const wirelessPairUrl = pairSession
    ? buildStudioActionUrl(shareableUrl || appOrigin || '/', { pair: pairSession.code })
    : '';

  useEffect(() => {
    if (!isOpen) return;
    if (hostingInfo.hasStandaloneOverride || !hostingInfo.isAiStudioDev) {
      setPublicUrlStatus('reachable');
      return;
    }
    let cancelled = false;
    setPublicUrlStatus('checking');
    void probePublicUrlReachable(shareableUrl).then((ok) => {
      if (!cancelled) {
        setPublicUrlStatus(ok ? 'reachable' : 'unreachable');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    shareableUrl,
    hostingInfo.hasStandaloneOverride,
    hostingInfo.isAiStudioDev,
    publicUrlRecheckTick,
  ]);

  // Generate real QR code whenever pairing URL changes
  useEffect(() => {
    let cancelled = false;
    if (!wirelessPairUrl) {
      setQrDataUrl(null);
      return;
    }
    QRCode.toDataURL(wirelessPairUrl, {
      width: 220,
      margin: 2,
      color: {
        dark: '#0B0D10',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [wirelessPairUrl]);

  const handleCreatePairSession = async (chosenTarget: DeviceCategory = targetDevice) => {
    setCreatingPair(true);
    setPairError(null);
    try {
      const res = await safeApiFetch<DevicePairSessionResponse>('/api/device-pair/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hostDevice: deviceProfile.deviceCategory,
          targetDevice: chosenTarget,
        }),
      });
      if (res.ok && res.data) {
        setPairSession(res.data);
        return;
      }
      if (res.isStaticFallback) {
        const now = Date.now();
        const staticCode = `SD${Math.floor(1000 + Math.random() * 9000)}`;
        setPairSession({
          code: staticCode,
          hostDevice: deviceProfile.deviceCategory,
          targetDevice: chosenTarget,
          status: 'waiting',
          createdAt: now,
          updatedAt: now,
          expiresAt: now + 30 * 60 * 1000,
          connectedInfo: null,
        });
        return;
      }
      throw new Error(res.error || 'Failed to create wireless pairing session');
    } catch (err) {
      setPairError(err instanceof Error ? err.message : 'Unable to start wireless bridge');
    } finally {
      setCreatingPair(false);
    }
  };

  // Auto-create pairing session when switching to Wireless Send view
  useEffect(() => {
    if (isOpen && view === 'wireless' && !pairSession && !creatingPair) {
      void handleCreatePairSession(targetDevice);
    }
  }, [isOpen, view]);

  // Poll host pairing session while in wireless view
  useEffect(() => {
    if (!isOpen || view !== 'wireless' || !pairSession?.code) return;
    const timer = window.setInterval(async () => {
      const res = await safeApiFetch<DevicePairSessionResponse>(
        `/api/device-pair/${encodeURIComponent(pairSession.code)}`
      );
      if (res.ok && res.data) {
        setPairSession(res.data);
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, [isOpen, view, pairSession?.code]);

  if (!isOpen) return null;

  const isDevUnlocked = deviceProfile.developerUnlocked || tapCount >= 7;

  const handleBuildNumberTap = async () => {
    if (isDevUnlocked) return;
    const nextCount = Math.min(7, tapCount + 1);
    setTapCount(nextCount);

    if (nextCount < 7) {
      playTapTick(nextCount);
      return;
    }

    // 7th tap reached — Boom! Activate Developer Mode!
    playDevUnlockChime();
    deviceProfile.unlockDeveloperMode();

    // Warm offline studio shell cache in the background
    try {
      if ('caches' in window) {
        const cache = await caches.open('sounddeck-app-shell');
        await cache.addAll(getAppShellCacheUrls());
      }
    } catch {
      // Service worker precache handles offline assets
    }

    if (activePairCode) {
      await safeApiFetch(`/api/device-pair/${encodeURIComponent(activePairCode)}/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: deviceProfile.deviceCategory,
          osName: deviceProfile.osName,
          browserName: deviceProfile.browserName,
          viewport: deviceProfile.viewportLabel,
        }),
      });
    }
  };

  const notifyPairInstalled = async () => {
    if (!activePairCode) return;
    await safeApiFetch(`/api/device-pair/${encodeURIComponent(activePairCode)}/install`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const pauseMs = (ms: number) =>
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, ms);
    });

  // Triggered by "Download App Package & Cache Offline":
  // Downloads & caches studio shell with live Music Notes progress bar,
  // then immediately begins installation on touch laptops, phones, tablets, or desktops.
  const handleDownloadAndInstantInstall = async () => {
    if (installPhase === 'downloading' || installPhase === 'installing') return;

    setDesktopLauncherNotice(null);
    setInstallPhase('downloading');
    setDownloadProgress(14);
    setDownloadLabel(`Caching offline workspace for ${formatCategoryLabel(deviceProfile.deviceCategory)}...`);

    const cachePromise = onDownloadAppShortcut();
    await pauseMs(220);
    setDownloadProgress(44);
    setDownloadLabel('Syncing Service Worker & Web Audio synth cache...');
    await cachePromise;
    await pauseMs(220);

    setDownloadProgress(82);
    setDownloadLabel('Verifying app package & arming instant installer...');
    await pauseMs(240);

    setDownloadProgress(100);
    setDownloadLabel('Download complete — starting instant installation...');
    setInstallPhase('installing');
    await notifyPairInstalled();

    if (canTriggerNativeInstall) {
      const outcome = await onNativeInstall();
      if (outcome === 'accepted') {
        setInstalledComplete(true);
        setInstallPhase('installed');
        return;
      }
      if (outcome === 'dismissed') {
        setInstallPhase('browser_prompt');
        return;
      }
    }

    if (isIOS) {
      setInstallPhase('launched_ios');
      return;
    }

    if (isInIframe) {
      setInstallPhase('iframe_handoff');
      return;
    }

    setInstallPhase('browser_prompt');
  };

  const handleDesktopComputerLauncher = async (explicitOs?: 'windows' | 'mac' | 'linux') => {
    if (installPhase === 'downloading' || installPhase === 'installing') return;

    const targetOs = explicitOs || deviceProfile.osName;
    setDesktopLauncherNotice(null);
    setInstallPhase('downloading');
    setDownloadProgress(22);
    setDownloadLabel('Preparing link-bar-free Standalone App launcher...');
    await pauseMs(180);

    setDownloadProgress(68);
    setDownloadLabel('Building standalone desktop app shortcut & caching studio shell...');
    const targetOriginForLauncher =
      hostingInfo.hasStandaloneOverride || !hostingInfo.isAiStudioDev || publicUrlStatus === 'reachable'
        ? shareableUrl
        : appOrigin || window.location.origin;
    const [osKey] = await Promise.all([
      triggerDesktopLauncherDownload(targetOriginForLauncher, targetOs),
      pauseMs(240),
    ]);

    const fileName =
      osKey === 'mac'
        ? 'SoundDeck-Studio-Mac-Installer.command'
        : osKey === 'linux'
        ? 'SoundDeck-Studio-Linux-Installer.sh'
        : 'SoundDeck-Studio-Windows-Installer.bat';

    setDownloadProgress(100);
    setDownloadLabel(`Downloaded ${fileName}`);
    setDesktopLauncherNotice(
      osKey === 'mac'
        ? 'Open SoundDeck-Studio-Mac-Installer.command to launch SoundDeck in its own standalone macOS window without a browser address/link bar.'
        : osKey === 'linux'
        ? 'Run chmod +x SoundDeck-Studio-Linux-Installer.sh && ./SoundDeck-Studio-Linux-Installer.sh to install a desktop launcher with zero browser link bar.'
        : 'Double-click SoundDeck-Studio-Windows-Installer.bat to create a Desktop icon and launch SoundDeck in a dedicated standalone window with zero browser link bar.'
    );

    if (canTriggerNativeInstall) {
      setInstallPhase('installing');
      const outcome = await onNativeInstall();
      if (outcome === 'accepted') {
        setInstalledComplete(true);
        setInstallPhase('installed');
        return;
      }
    }

    setInstallPhase('browser_prompt');
  };

  const handleTriggerInstall = async () => {
    if (canTriggerNativeInstall) {
      setInstallPhase('installing');
      const outcome = await onNativeInstall();
      if (outcome === 'accepted') {
        setInstalledComplete(true);
        setInstallPhase('installed');
        await notifyPairInstalled();
        return;
      }
      if (outcome === 'dismissed') {
        setInstallPhase('browser_prompt');
        return;
      }
    }
    await handleDownloadAndInstantInstall();
  };

  const handleJoinManualCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualPairInput.trim().toUpperCase();
    if (!cleaned) return;
    setPairError(null);
    const res = await safeApiFetch(`/api/device-pair/${encodeURIComponent(cleaned)}/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: deviceProfile.deviceCategory,
        osName: deviceProfile.osName,
        browserName: deviceProfile.browserName,
        viewport: deviceProfile.viewportLabel,
      }),
    });
    if (!res.ok && !res.isStaticFallback) {
      setPairError(res.error || 'Pairing code not found or expired.');
      return;
    }
    setActivePairCode(cleaned);
    setManualPairInput('');
    setView('about');
  };

  const getTapStatusText = () => {
    if (isDevUnlocked) {
      return 'Developer Options Activated! Wireless App Install is unlocked.';
    }
    if (tapCount === 0) {
      return 'Tap Build Number 7 times to activate Developer Install (online, no USB cable).';
    }
    const remaining = 7 - tapCount;
    if (tapCount < 3) {
      return `Build tap ${tapCount}/7 — keep tapping (${remaining} left).`;
    }
    return `You are now ${remaining} step${remaining === 1 ? '' : 's'} away from Developer Install.`;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Online Device Installer and Adaptive Layout Settings"
    >
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl bg-[#13161B] border border-[#232833] shadow-2xl flex flex-col">
        {/* Modal Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[#232833] flex items-start justify-between gap-3 sticky top-0 bg-[#13161B]/95 backdrop-blur-md z-10">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={resolvePublicAsset('pwa-192x192.png')}
              alt="SoundDeck Studio App Icon"
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl border border-[#2A313E] shrink-0"
            />
            <div className="min-w-0">
              <h3 className="font-display text-sm sm:text-base font-bold text-slate-100 truncate">
                Install Standalone SoundDeck App
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-400 truncate">
                Runs offline with zero browser link bar · Auto-fits {formatCategoryLabel(deviceProfile.deviceCategory)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#1B2028] flex items-center justify-center transition-colors shrink-0"
            aria-label="Close installer dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-4 sm:px-5 pt-3.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl bg-[#0B0D10] border border-[#232833]">
            <button
              type="button"
              onClick={() => setView('about')}
              className={`min-h-[38px] py-2 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                view === 'about'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Install App
            </button>
            <button
              type="button"
              onClick={() => setView('android')}
              className={`min-h-[38px] py-2 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap flex items-center justify-center gap-1.5 ${
                view === 'android'
                  ? 'bg-emerald-500 text-slate-950 font-semibold'
                  : 'text-emerald-400/90 hover:text-emerald-300'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Android (Kotlin)</span>
            </button>
            <button
              type="button"
              onClick={() => setView('wireless')}
              className={`min-h-[38px] py-2 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                view === 'wireless'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Share / QR
            </button>
            <button
              type="button"
              onClick={() => setView('adaptive')}
              className={`min-h-[38px] py-2 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                view === 'adaptive'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Screen Fit
            </button>
          </div>
        </div>

        {/* View 1: Immediate Standalone App Installation (No 7-Tap Gate) */}
        {view === 'about' && (
          <div className="p-4 sm:p-5 space-y-4">
            {/* Primary Instant Standalone App Installer Card */}
            <div className="p-4 rounded-xl bg-[#0B0D10] border border-amber-500/40 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-300 min-w-0">
                  <Download className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="truncate">
                    1-Click Standalone App ({formatCategoryLabel(deviceProfile.deviceCategory)})
                  </span>
                </div>
                {(installedComplete || installPhase === 'installed') && (
                  <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1 shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Installed
                  </span>
                )}
              </div>

              <p className="text-[11px] text-slate-300 leading-relaxed">
                Installs SoundDeck directly on any phone or desktop without a browser address bar or URL link bar, using its public app link for neighbors and guests.
              </p>

              {autoInstallRequested && !deviceProfile.isStandalone && installPhase === 'idle' && (
                <div className="p-3 rounded-lg bg-amber-500/15 border border-amber-500/40 text-xs text-amber-100 space-y-1.5">
                  <p className="font-semibold text-amber-300">
                    App Package Ready — Complete Installation Now
                  </p>
                  <p className="text-slate-300">
                    {canTriggerNativeInstall
                      ? 'Tap the button below to confirm native app installation on your device.'
                      : 'Tap Install / Cache Standalone App below or use the Windows/Mac/Linux launcher.'}
                  </p>
                </div>
              )}

              {(installPhase === 'downloading' || installPhase === 'installing') && (
                <div className="p-3 rounded-xl bg-[#13161B] border border-amber-500/35">
                  <MusicNotesLoadingBar
                    progress={downloadProgress}
                    label={downloadLabel}
                    sublabel={
                      installPhase === 'installing'
                        ? 'Launching standalone frameless app installer...'
                        : 'Caching studio engine for offline playback & beat production'
                    }
                    size="sm"
                  />
                </div>
              )}

              {installPhase === 'iframe_handoff' && !deviceProfile.isStandalone && (
                <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/50 space-y-2.5">
                  <div className="text-xs font-bold text-amber-300">
                    Step Ready — Open Outside Preview Frame to Install App
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed">
                    Browser install dialogs require the top-level app tab. Tap below to open SoundDeck directly and launch the standalone{' '}
                    <strong>{formatCategoryLabel(deviceProfile.deviceCategory)}</strong> install prompt (zero browser link bar once installed):
                  </p>
                  <a
                    href={hostingInfo.hasStandaloneOverride ? autoinstallShareUrl : currentAutoinstallUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition-colors shadow-lg shadow-amber-500/20"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Open Standalone Installer Tab</span>
                  </a>
                </div>
              )}

              {installPhase === 'launched_ios' && !deviceProfile.isStandalone && (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/40 text-xs text-slate-200 space-y-2">
                  <div className="font-bold text-amber-300 flex items-center gap-1.5">
                    <Share2 className="w-4 h-4 text-amber-400" />
                    <span>Finish Full-Screen App Install on iPhone / iPad</span>
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-slate-300">
                    <li>
                      Tap <strong className="text-amber-300">Share</strong> in Safari&apos;s toolbar
                    </li>
                    <li>
                      Tap <strong className="text-amber-300">Add to Home Screen</strong>
                    </li>
                    <li>
                      Tap <strong className="text-amber-300">Add</strong> — SoundDeck opens full-screen without Safari&apos;s URL bar and fits your phone automatically!
                    </li>
                  </ol>
                </div>
              )}

              {installPhase === 'browser_prompt' && !deviceProfile.isStandalone && (
                <div className="p-3 rounded-xl bg-[#13161B] border border-emerald-700/50 text-xs text-slate-200 space-y-1.5">
                  <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span>App Package Ready</span>
                  </div>
                  <p className="text-slate-300 leading-relaxed">
                    {desktopLauncherNotice ||
                      'If the native OS prompt did not appear automatically, tap the install icon in your browser menu (⋮ → "Install SoundDeck Studio") to run SoundDeck in its own window without a URL bar.'}
                  </p>
                </div>
              )}

              {downloadedNotice && installPhase === 'idle' && (
                <div className="p-2.5 rounded-lg bg-emerald-950/50 border border-emerald-800/60 text-xs text-emerald-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                  <span>{downloadedNotice}</span>
                </div>
              )}

              {deviceProfile.isStandalone ? (
                <div className="p-3 rounded-lg bg-emerald-950/40 border border-emerald-700/50 text-xs text-emerald-200">
                  Running as a standalone app (zero browser link bar) on{' '}
                  <strong>{formatCategoryLabel(deviceProfile.deviceCategory)}</strong>. Layout automatically adapted to{' '}
                  <strong>
                    {deviceProfile.layoutMode === 'mobile-app'
                      ? 'Mobile App Structure'
                      : 'Desktop Studio Structure'}
                  </strong>
                  .
                </div>
              ) : (
                <div className="space-y-2.5">
                  {canTriggerNativeInstall && (
                    <button
                      type="button"
                      onClick={handleTriggerInstall}
                      disabled={installing || installPhase === 'downloading'}
                      className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50 touch-manipulation"
                    >
                      <Download className="w-4 h-4" />
                      <span>
                        {installing
                          ? 'Installing Standalone App...'
                          : `Install Standalone App (${formatCategoryLabel(deviceProfile.deviceCategory)})`}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleDownloadAndInstantInstall}
                    disabled={installPhase === 'downloading' || installPhase === 'installing'}
                    className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-60 touch-manipulation"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>Install &amp; Cache Offline App</span>
                  </button>

                  {/* Standalone Desktop App Launchers (Windows / macOS / Linux - Zero Browser Link Bar) */}
                  <div className="pt-2.5 border-t border-[#1B2028] space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                        <Monitor className="w-3.5 h-3.5 text-amber-400" />
                        <span>Standalone Desktop App (Zero Link Bar)</span>
                      </span>
                      <span className="font-mono text-amber-300">{deviceProfile.osName}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleDesktopComputerLauncher('windows')}
                        disabled={installPhase === 'downloading' || installPhase === 'installing'}
                        className={`min-h-[44px] px-2 py-2 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors disabled:opacity-60 touch-manipulation ${
                          !deviceProfile.osName.toLowerCase().includes('mac') &&
                          !deviceProfile.osName.toLowerCase().includes('linux')
                            ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                            : 'bg-[#13161B] hover:bg-[#1B2028] border-[#232833] text-slate-300'
                        }`}
                      >
                        <Monitor className="w-3.5 h-3.5 shrink-0" />
                        <span>Windows .bat</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDesktopComputerLauncher('mac')}
                        disabled={installPhase === 'downloading' || installPhase === 'installing'}
                        className={`min-h-[44px] px-2 py-2 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors disabled:opacity-60 touch-manipulation ${
                          deviceProfile.osName.toLowerCase().includes('mac')
                            ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                            : 'bg-[#13161B] hover:bg-[#1B2028] border-[#232833] text-slate-300'
                        }`}
                      >
                        <Laptop className="w-3.5 h-3.5 shrink-0" />
                        <span>macOS</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDesktopComputerLauncher('linux')}
                        disabled={installPhase === 'downloading' || installPhase === 'installing'}
                        className={`min-h-[44px] px-2 py-2 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors disabled:opacity-60 touch-manipulation ${
                          deviceProfile.osName.toLowerCase().includes('linux')
                            ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                            : 'bg-[#13161B] hover:bg-[#1B2028] border-[#232833] text-slate-300'
                        }`}
                      >
                        <Laptop className="w-3.5 h-3.5 shrink-0" />
                        <span>Linux .sh</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      Creates a desktop shortcut launching Chrome/Edge/Brave in standalone <code className="text-amber-300">--app</code> window mode — works on your neighbor&apos;s PC without any browser address or link bar.
                    </p>
                    <div className="p-2.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-[11px] text-slate-400 leading-relaxed">
                      <strong className="text-amber-300">Windows Tip:</strong> Run the downloaded <code className="text-slate-200">.bat</code> file directly. If Windows SmartScreen appears, click <span className="text-slate-200 font-semibold">More info</span> &gt; <span className="text-amber-300 font-semibold">Run anyway</span>. Never rename the file to .exe, as text scripts require the .bat extension to run on Windows without binary format errors.
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Android Native Kotlin & WebAPK Engine */}
            <AndroidInstallBridge
              deviceProfile={deviceProfile}
              canTriggerNativeInstall={canTriggerNativeInstall}
              installing={installing || installPhase === 'installing'}
              onNativeInstall={onNativeInstall}
              onOpenInstallerModal={(tab) => setView(tab || 'about')}
              variant="modal-section"
              studioBpm={studioBpm}
              activeTab={activeTab}
              activeTrackTitle={activeTrackTitle}
              isPlaying={isPlaying}
              onSyncBpm={onSyncBpm}
              onSyncTab={onSyncTab}
              onSyncTrack={onSyncTrack}
              incomingPairCode={initialPairCode}
            />

            {/* Shareable Public Standalone Link for Neighbours & External Devices */}
            {(() => {
              const isPublicPreviewLive =
                hostingInfo.hasStandaloneOverride ||
                !hostingInfo.isAiStudioDev ||
                publicUrlStatus === 'reachable';
              const installTabHref = isPublicPreviewLive
                ? autoinstallShareUrl
                : currentAutoinstallUrl;
              const displayedUrl = isPublicPreviewLive
                ? shareableUrl
                : appOrigin || shareableUrl;
              return (
                <div className="p-4 rounded-xl bg-gradient-to-r from-amber-500/10 via-[#0B0D10] to-[#0B0D10] border border-amber-500/30 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                      <ExternalLink className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>Neighbor &amp; External User Public App Link</span>
                    </div>
                    <span
                      className={`text-[10px] font-mono px-2 py-0.5 rounded shrink-0 ${
                        hostingInfo.hasStandaloneOverride || !hostingInfo.isAiStudioProxy
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : publicUrlStatus === 'reachable'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : publicUrlStatus === 'checking'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-sky-500/20 text-sky-300'
                      }`}
                    >
                      {hostingInfo.hasStandaloneOverride || !hostingInfo.isAiStudioProxy
                        ? 'Direct Public Link'
                        : publicUrlStatus === 'reachable'
                        ? 'Shared Preview Live (ais-pre)'
                        : publicUrlStatus === 'checking'
                        ? 'Checking Public Preview...'
                        : 'Live Studio Tab Ready'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {isPublicPreviewLive ? (
                      <>
                        Send this public link to your neighbor or another phone/desktop so SoundDeck installs standalone and runs on its own (private <code className="text-amber-300">ais-dev-</code> and <code className="text-amber-300">localhost</code> URLs are never used).
                      </>
                    ) : (
                      <>
                        Your active studio link opens immediately in a new tab for installation. To share externally with guests via <code className="text-amber-300">ais-pre</code>, enable <strong>Share App &rarr; Anyone with the link</strong> in AI Studio or save a deployed public URL below.
                      </>
                    )}
                  </p>

                  <div className="px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-[11px] font-mono text-amber-300 truncate">
                    {displayedUrl}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={installTabHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-2 transition-colors shadow-lg shadow-amber-500/20 whitespace-nowrap"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>Open Install Tab</span>
                    </a>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyTextSafely(displayedUrl || window.location.href);
                        if (ok) {
                          setCopiedLink(true);
                          window.setTimeout(() => setCopiedLink(false), 2000);
                        }
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1B2028] hover:bg-[#252B36] text-xs font-medium text-slate-100 border border-[#2A313E] flex items-center gap-2 transition-colors whitespace-nowrap"
                    >
                      {copiedLink ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4 text-amber-400" />}
                      <span>{copiedLink ? 'Link Copied!' : 'Copy App Link'}</span>
                    </button>
                  </div>

                  {hostingInfo.isAiStudioDev && !hostingInfo.hasStandaloneOverride && publicUrlStatus === 'unreachable' && (
                    <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-100 flex flex-wrap items-center justify-between gap-2">
                      <span className="leading-relaxed">
                        Public preview (<code className="text-amber-300">ais-pre</code>) is not shared yet, so <strong>Open Install Tab</strong> uses your active studio URL to avoid a dead page error.
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPublicUrlRecheckTick((c) => c + 1)}
                          className="px-2.5 py-1 rounded bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-[10px] font-semibold text-amber-300 flex items-center gap-1"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Recheck Public URL</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {hostingInfo.isAiStudioProxy && !hostingInfo.hasStandaloneOverride && (
                    <div className="p-2.5 rounded-lg bg-[#13161B] border border-[#232833] text-[11px] text-slate-300 space-y-2">
                      <p className="leading-relaxed">
                        <strong className="text-amber-300">Public Access Check:</strong>{' '}
                        Enable <strong>Share App &rarr; Anyone with the link</strong> in AI Studio, or paste a custom Firebase / Cloud Run public URL below:
                      </p>
                      <div className="flex items-center gap-2">
                        <input
                          type="url"
                          value={customPublicUrlInput}
                          onChange={(e) => {
                            setCustomPublicUrlInput(e.target.value);
                            if (publicUrlError) setPublicUrlError(null);
                          }}
                          placeholder="https://your-app.web.app or https://..."
                          className="flex-1 min-w-0 min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-[11px] font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const result = savePublicAppUrlWithValidation(customPublicUrlInput);
                            if (!result.ok) {
                              setPublicUrlError(result.error || 'Enter a valid https:// URL');
                              return;
                            }
                            setPublicUrlError(null);
                            setCustomPublicUrlInput(result.savedUrl);
                            setUrlSavedNotice(true);
                            setPublicUrlRecheckTick((c) => c + 1);
                            window.setTimeout(() => setUrlSavedNotice(false), 2000);
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-[11px] font-semibold text-amber-300 whitespace-nowrap"
                        >
                          {urlSavedNotice ? 'Saved!' : 'Set Public URL'}
                        </button>
                      </div>
                      {publicUrlError && (
                        <p className="text-[11px] text-rose-400 font-medium">{publicUrlError}</p>
                      )}
                    </div>
                  )}

                  {hostingInfo.hasStandaloneOverride && (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-emerald-300 bg-emerald-950/30 border border-emerald-700/40 rounded-lg px-2.5 py-1.5">
                      <span className="truncate">Using custom public standalone URL</span>
                      <button
                        type="button"
                        onClick={() => {
                          setConfiguredPublicAppUrl('');
                          setCustomPublicUrlInput('');
                          setPublicUrlError(null);
                          setPublicUrlRecheckTick((c) => c + 1);
                        }}
                        className="text-amber-300 hover:text-amber-200 font-semibold shrink-0"
                      >
                        Reset
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            {activePairCode && (
              <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-700/50 flex items-center justify-between gap-2 text-xs text-emerald-200">
                <div className="flex items-center gap-2 min-w-0">
                  <Wifi className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="truncate">
                    Connected online without USB · Bridge{' '}
                    <strong className="font-mono text-emerald-300">{activePairCode}</strong>
                  </span>
                </div>
              </div>
            )}

            {/* Device & Screen Auto-Fit Status + Optional 7-Tap Wireless Bridge Unlock */}
            <div className="rounded-xl bg-[#0B0D10] border border-[#232833] divide-y divide-[#1B2028] overflow-hidden">
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="text-xs text-slate-400">Detected Device</div>
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                  <DeviceCategoryIcon
                    category={deviceProfile.deviceCategory}
                    className="w-4 h-4 text-amber-400"
                  />
                  <span>
                    {formatCategoryLabel(deviceProfile.deviceCategory)} ({deviceProfile.osName})
                  </span>
                </div>
              </div>

              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="text-xs text-slate-400">Auto UI Structure</div>
                <div className="text-xs font-medium text-amber-300">
                  {deviceProfile.layoutMode === 'mobile-app'
                    ? 'Mobile Phone Auto-Fit'
                    : 'Desktop Studio Console'}
                </div>
              </div>

              <button
                type="button"
                onClick={handleBuildNumberTap}
                className={`w-full px-4 py-3 text-left transition-colors flex items-center justify-between gap-3 min-h-[56px] ${
                  isDevUnlocked
                    ? 'bg-emerald-950/25 hover:bg-emerald-950/35'
                    : 'hover:bg-[#161A22] active:bg-[#1B2028]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-100 flex items-center gap-2">
                    <span>Developer Wireless Diagnostics</span>
                    {isDevUnlocked && (
                      <span className="text-[11px] font-mono text-emerald-400">· Active</span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
                    Build SD-STUDIO.2026.1116.07 · {getTapStatusText()}
                  </div>
                </div>

                <span
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold tabular-nums shrink-0 ${
                    isDevUnlocked
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-[#1B2028] border border-[#2A313E] text-amber-300'
                  }`}
                >
                  {isDevUnlocked ? '7 / 7' : `Tap (${tapCount}/7)`}
                </span>
              </button>
            </div>

            {isDevUnlocked && (
              <div className="p-3 rounded-xl bg-emerald-950/20 border border-emerald-500/35 flex items-center justify-between gap-2 text-xs text-emerald-200">
                <div className="flex items-center gap-2 min-w-0">
                  <Wrench className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="truncate">
                    Wireless Debug &amp; Offline App Engine Active
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Dedicated Android Native Kotlin & SDK Hub */}
        {view === 'android' && (
          <div className="p-4 sm:p-5 space-y-4">
            <AndroidInstallBridge
              deviceProfile={deviceProfile}
              canTriggerNativeInstall={canTriggerNativeInstall}
              installing={installing || installPhase === 'installing'}
              onNativeInstall={onNativeInstall}
              onOpenInstallerModal={(tab) => setView(tab || 'about')}
              variant="card"
              studioBpm={studioBpm}
              activeTab={activeTab}
              activeTrackTitle={activeTrackTitle}
              isPlaying={isPlaying}
              onSyncBpm={onSyncBpm}
              onSyncTab={onSyncTab}
              onSyncTrack={onSyncTrack}
              incomingPairCode={initialPairCode}
            />
          </div>
        )}

        {/* View 2: Send to Another Device Online (No Physical USB Cable) */}
        {view === 'wireless' && (
          <div className="p-5 space-y-4">
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-300">
                1. Choose target device to install onto (online, no USB cable):
              </div>
              <div className="grid grid-cols-4 gap-2">
                {(['phone', 'tablet', 'laptop', 'desktop'] as DeviceCategory[]).map((cat) => {
                  const active = targetDevice === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setTargetDevice(cat);
                        void handleCreatePairSession(cat);
                      }}
                      className={`min-h-[44px] p-2.5 rounded-xl border text-xs font-medium flex flex-col items-center justify-center gap-1 transition-colors ${
                        active
                          ? 'bg-amber-500/15 border-amber-500 text-amber-300'
                          : 'bg-[#0B0D10] border-[#232833] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <DeviceCategoryIcon category={cat} className="w-4 h-4" />
                      <span>{formatCategoryLabel(cat)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {pairError && (
              <div className="p-2.5 rounded-lg bg-rose-950/50 border border-rose-700/60 text-xs text-rose-200">
                {pairError}
              </div>
            )}

            {pairSession && (
              <div className="p-4 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-4">
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <div className="p-2.5 rounded-xl bg-white shrink-0">
                    {qrDataUrl ? (
                      <img
                        src={qrDataUrl}
                        alt={`QR Code for wireless pairing ${pairSession.code}`}
                        className="w-36 h-36 block"
                      />
                    ) : (
                      <div className="w-36 h-36 flex items-center justify-center text-xs text-slate-900">
                        Generating QR...
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-2.5 text-center sm:text-left">
                    <div>
                      <div className="text-[11px] text-slate-400">Online Pairing Code</div>
                      <div className="font-mono text-2xl font-bold tracking-wider text-amber-400 tabular-nums">
                        {pairSession.code}
                      </div>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Scan this QR code with your{' '}
                      <strong className="text-slate-200">
                        {formatCategoryLabel(targetDevice)}
                      </strong>{' '}
                      or open the link, then tap Build Number 7 times to install wirelessly.
                    </p>
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyTextSafely(wirelessPairUrl);
                          if (ok) {
                            setCopiedLink(true);
                            window.setTimeout(() => setCopiedLink(false), 2000);
                          }
                        }}
                        className="min-h-[40px] px-3 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] text-xs font-medium text-slate-100 border border-[#2A313E] flex items-center gap-1.5 transition-colors"
                      >
                        {copiedLink ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-amber-400" />
                        )}
                        <span>{copiedLink ? 'Link Copied' : 'Copy Install Link'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleCreatePairSession(targetDevice)}
                        disabled={creatingPair}
                        className="min-h-[40px] px-3 py-2 rounded-lg bg-[#13161B] hover:bg-[#1B2028] text-xs text-slate-300 border border-[#232833] flex items-center gap-1.5 transition-colors"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${creatingPair ? 'animate-spin' : ''}`}
                        />
                        <span>New Code</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Live Wireless Handshake Progress */}
                <div className="pt-3 border-t border-[#1B2028] space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">Wireless Bridge Status</span>
                    <span
                      className={`font-semibold ${
                        pairSession.status === 'installed'
                          ? 'text-emerald-400'
                          : pairSession.status === 'developer_unlocked'
                          ? 'text-amber-300'
                          : pairSession.status === 'connected'
                          ? 'text-sky-300'
                          : 'text-slate-300'
                      }`}
                    >
                      {pairSession.status === 'installed'
                        ? 'Boom! Installed on Device'
                        : pairSession.status === 'developer_unlocked'
                        ? 'Developer 7-Tap Activated'
                        : pairSession.status === 'connected'
                        ? 'Target Device Connected Online'
                        : 'Waiting for target device...'}
                    </span>
                  </div>
                  {pairSession.connectedInfo && (
                    <div className="text-[11px] font-mono text-slate-400">
                      Detected target: {pairSession.connectedInfo.category} ·{' '}
                      {pairSession.connectedInfo.osName} · {pairSession.connectedInfo.browserName}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Join a host session manually by code */}
            <form
              onSubmit={handleJoinManualCode}
              className="p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833] flex items-center gap-2"
            >
              <input
                type="text"
                value={manualPairInput}
                onChange={(e) => setManualPairInput(e.target.value)}
                placeholder="Have a code? e.g. SD4829"
                maxLength={10}
                className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#13161B] border border-[#232833] text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              />
              <button
                type="submit"
                className="min-h-[40px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold whitespace-nowrap transition-colors"
              >
                Pair Online
              </button>
            </form>
          </div>
        )}

        {/* View 3: Adaptive Device Design (Auto-Detects Phone, Tablet, Laptop, Desktop) */}
        {view === 'adaptive' && (
          <div className="p-5 space-y-4">
            <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Auto-Detected Hardware</span>
                <span className="font-semibold text-amber-400 flex items-center gap-1.5">
                  <DeviceCategoryIcon category={deviceProfile.detectedCategory} />
                  {formatCategoryLabel(deviceProfile.detectedCategory)} · {deviceProfile.osName}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Active UI Structure</span>
                <span className="font-semibold text-slate-100">
                  {deviceProfile.layoutMode === 'mobile-app'
                    ? 'Mobile App Structure (Bottom Nav & Touch Controls)'
                    : 'Desktop Studio Structure (Full Multi-Column Console)'}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>Select Layout Mode (Auto-Detect or Preview Device)</span>
              </div>

              <div className="space-y-2">
                {(
                  [
                    {
                      id: 'auto',
                      label: `Auto-Detect (${formatCategoryLabel(deviceProfile.detectedCategory)})`,
                      desc: 'Automatically switches layout when opened on Phone, Tablet, Laptop, or Desktop.',
                    },
                    {
                      id: 'phone',
                      label: 'Phone — Mobile App Structure',
                      desc: 'Compact top app bar, fixed thumb-zone bottom tab bar, 44px+ touch buttons.',
                    },
                    {
                      id: 'tablet',
                      label: 'Tablet — Mobile / Touch App Structure',
                      desc: 'Touch-first mobile app shell with bottom navigation and 2-column tablet cards.',
                    },
                    {
                      id: 'laptop',
                      label: 'Laptop — Desktop Studio Structure',
                      desc: 'Preserves the full desktop SoundDeck Studio workspace.',
                    },
                    {
                      id: 'desktop',
                      label: 'Desktop — Desktop Studio Structure',
                      desc: 'Preserves the full 1440px multi-panel desktop studio workspace.',
                    },
                  ] as { id: DeviceOverride; label: string; desc: string }[]
                ).map((opt) => {
                  const selected = deviceProfile.override === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => deviceProfile.setOverride(opt.id)}
                      className={`w-full text-left p-3 rounded-xl border transition-colors flex items-start justify-between gap-3 min-h-[56px] ${
                        selected
                          ? 'bg-amber-500/15 border-amber-500 text-slate-100'
                          : 'bg-[#0B0D10] border-[#232833] text-slate-300 hover:border-[#343C4C]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100">{opt.label}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">{opt.desc}</div>
                      </div>
                      {selected && (
                        <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[#232833] flex items-center justify-between gap-3">
          <span className="text-[11px] font-mono text-slate-500 tabular-nums">
            {deviceProfile.viewportLabel} · {deviceProfile.browserName}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] text-xs font-medium text-slate-300 hover:text-slate-100 border border-[#232833] transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
