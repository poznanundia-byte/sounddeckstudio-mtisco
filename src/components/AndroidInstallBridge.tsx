import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Layers,
  Music,
  Pause,
  Play,
  QrCode,
  Radio,
  RefreshCw,
  Share2,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  Wifi,
  Zap,
} from 'lucide-react';
import QRCode from 'qrcode';
import { copyTextSafely } from '../assets/studioAssets';
import { safeApiFetch } from '../services/apiClient';
import { type DeviceProfile } from '../hooks/useDeviceProfile';
import {
  buildAndroidChromeIntentUrl,
  buildAndroidPairingUrl,
  detectAndroidEnvironment,
  generateAndroidKotlinProjectFiles,
  resolveAndroidCanonicalUrl,
  triggerAndroidProjectDownload,
  type AndroidPairSession,
  type AndroidProjectFile,
  type DevicePairSyncData,
} from '../utils/androidInstallBridge';

export interface AndroidInstallBridgeProps {
  deviceProfile?: DeviceProfile;
  canTriggerNativeInstall?: boolean;
  installing?: boolean;
  onNativeInstall?: () => Promise<'accepted' | 'dismissed' | 'unavailable' | void>;
  onOpenInstallerModal?: (view?: 'about' | 'android' | 'wireless' | 'adaptive') => void;
  onNotify?: (msg: string) => void;
  onError?: (msg: string) => void;
  variant?: 'card' | 'banner' | 'modal-section' | 'compact';
  className?: string;
  // Session synchronization props
  studioBpm?: number;
  activeTab?: string;
  activeTrackTitle?: string;
  isPlaying?: boolean;
  onSyncBpm?: (bpm: number) => void;
  onSyncTab?: (tab: string) => void;
  onSyncTrack?: (track: string) => void;
  incomingPairCode?: string | null;
}

export const AndroidInstallBridge: React.FC<AndroidInstallBridgeProps> = ({
  deviceProfile,
  canTriggerNativeInstall = false,
  installing = false,
  onNativeInstall,
  onOpenInstallerModal,
  onNotify,
  onError,
  variant = 'card',
  className = '',
  studioBpm = 128,
  activeTab = 'creation',
  activeTrackTitle = 'SoundDeck Studio Jam',
  isPlaying = false,
  onSyncBpm,
  onSyncTab,
  onSyncTrack,
  incomingPairCode = null,
}) => {
  const env = useMemo(() => detectAndroidEnvironment(), []);
  const canonicalUrl = useMemo(() => resolveAndroidCanonicalUrl(), []);
  const intentUrl = useMemo(() => buildAndroidChromeIntentUrl(canonicalUrl), [canonicalUrl]);
  const kotlinFiles = useMemo(() => generateAndroidKotlinProjectFiles(canonicalUrl), [canonicalUrl]);

  // Download & Inspector state
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [downloadedZipName, setDownloadedZipName] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCodeKey, setCopiedCodeKey] = useState<string | null>(null);
  const [showCodeInspector, setShowCodeInspector] = useState(false);
  const [selectedFileIndex, setSelectedFileIndex] = useState(5); // default to MainActivity.kt

  // Dynamic Pairing & Cross-Device Sync State
  const [pairSession, setPairSession] = useState<AndroidPairSession | null>(null);
  const [pairingQrUrl, setPairingQrUrl] = useState<string | null>(null);
  const [generatingPair, setGeneratingPair] = useState(false);
  const [syncingState, setSyncingState] = useState(false);
  const [copiedPairUrl, setCopiedPairUrl] = useState(false);
  const [copiedPairCode, setCopiedPairCode] = useState(false);
  const [lastSyncNotice, setLastSyncNotice] = useState<string | null>(null);
  const [activeSyncTab, setActiveSyncTab] = useState<'pairing' | 'neighbor' | 'kotlin'>(
    'pairing'
  );
  const [syncLog, setSyncLog] = useState<
    Array<{ msg: string; timestamp: string; isOutbound: boolean }>
  >([]);

  // Polling ref
  const pollTimerRef = useRef<number | null>(null);
  const lastProcessedSyncRef = useRef<number>(0);

  // Effective pairing code (either from incoming prop, URL param, or current session)
  const effectivePairCode = useMemo(() => {
    if (incomingPairCode) return incomingPairCode.trim().toUpperCase();
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search).get('pair');
      if (p) return p.trim().toUpperCase();
    }
    return pairSession?.code || null;
  }, [incomingPairCode, pairSession?.code]);

  const pairingUrl = useMemo(() => {
    if (!effectivePairCode) return canonicalUrl;
    return buildAndroidPairingUrl(effectivePairCode, canonicalUrl);
  }, [effectivePairCode, canonicalUrl]);

  // Create or refresh dynamic pairing session
  const createOrRefreshPairSession = useCallback(async () => {
    setGeneratingPair(true);
    try {
      const initialSync: DevicePairSyncData = {
        activeTab,
        activeTrackTitle,
        bpm: studioBpm,
        isPlaying,
        volume: 85,
        syncSource: 'host',
        action: 'Handshake initialized',
        syncedAt: Date.now(),
      };

      const res = await safeApiFetch<AndroidPairSession>('/api/device-pair/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hostDevice: deviceProfile?.deviceCategory || 'desktop',
          targetDevice: 'phone',
          sessionSync: initialSync,
        }),
      });

      let session: AndroidPairSession;
      if (res.ok && res.data) {
        session = res.data;
      } else {
        // Resilient fallback for offline/static environments
        const now = Date.now();
        const code = `SD${Math.floor(1000 + Math.random() * 9000)}`;
        session = {
          code,
          hostDevice: deviceProfile?.deviceCategory || 'desktop',
          targetDevice: 'phone',
          status: 'waiting',
          createdAt: now,
          updatedAt: now,
          expiresAt: now + 30 * 60 * 1000,
          connectedInfo: null,
          sessionSync: initialSync,
        };
      }

      setPairSession(session);
      const urlToEncode = buildAndroidPairingUrl(session.code, canonicalUrl);
      const qrData = await QRCode.toDataURL(urlToEncode, {
        width: 240,
        margin: 2,
        color: {
          dark: '#0B0D10',
          light: '#FFFFFF',
        },
      });
      setPairingQrUrl(qrData);

      const timeStr = new Date().toLocaleTimeString();
      setSyncLog((prev) => [
        {
          msg: `Pairing session generated [${session.code}] · Ready for mobile scan`,
          timestamp: timeStr,
          isOutbound: true,
        },
        ...prev.slice(0, 7),
      ]);
      onNotify?.(`Dynamic pairing code ${session.code} ready.`);
    } catch {
      onError?.('Could not initialize pairing session.');
    } finally {
      setGeneratingPair(false);
    }
  }, [activeTab, activeTrackTitle, studioBpm, isPlaying, deviceProfile, canonicalUrl, onNotify, onError]);

  // Push session sync to server / paired device
  const handlePushSync = useCallback(
    async (override?: Partial<DevicePairSyncData>) => {
      const code = effectivePairCode;
      if (!code) {
        await createOrRefreshPairSession();
        return;
      }
      setSyncingState(true);
      try {
        const payload: DevicePairSyncData = {
          activeTab: override?.activeTab ?? activeTab,
          activeTrackTitle: override?.activeTrackTitle ?? activeTrackTitle,
          bpm: override?.bpm ?? studioBpm,
          isPlaying: override?.isPlaying ?? isPlaying,
          volume: override?.volume ?? 85,
          syncSource: env.isAndroid ? 'mobile' : 'host',
          action: override?.action || 'Session parameters synchronized',
          syncedAt: Date.now(),
        };

        const res = await safeApiFetch<AndroidPairSession>(
          `/api/device-pair/${encodeURIComponent(code)}/sync`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }
        );

        if (res.ok && res.data) {
          setPairSession(res.data);
        }

        const timeStr = new Date().toLocaleTimeString();
        setLastSyncNotice(`Synced at ${timeStr}`);
        setSyncLog((prev) => [
          {
            msg: `Synced: ${payload.bpm} BPM · "${payload.activeTrackTitle}" · ${payload.activeTab?.toUpperCase()}`,
            timestamp: timeStr,
            isOutbound: true,
          },
          ...prev.slice(0, 7),
        ]);
        onNotify?.('Session state synchronized with paired Android device!');
      } catch {
        onError?.('Could not transmit session sync update.');
      } finally {
        setSyncingState(false);
      }
    },
    [effectivePairCode, activeTab, activeTrackTitle, studioBpm, isPlaying, env.isAndroid, createOrRefreshPairSession, onNotify, onError]
  );

  // Initialize pairing on mount if in card/modal mode
  useEffect(() => {
    if (variant === 'card' || variant === 'modal-section') {
      if (!pairSession && !generatingPair) {
        void createOrRefreshPairSession();
      }
    }
  }, [variant, pairSession, generatingPair, createOrRefreshPairSession]);

  // Real-time polling for paired device connection & incoming sync updates
  useEffect(() => {
    const code = effectivePairCode;
    if (!code) return;

    let isMounted = true;
    const pollInterval = 2500;

    const poll = async () => {
      try {
        const res = await safeApiFetch<AndroidPairSession>(
          `/api/device-pair/${encodeURIComponent(code)}`
        );
        if (isMounted && res.ok && res.data) {
          const remote = res.data;
          setPairSession((prev) => {
            if (prev?.status === 'waiting' && remote.status === 'connected') {
              const target = remote.connectedInfo?.osName || 'Android Mobile Device';
              onNotify?.(`Connected with ${target}! Ready for real-time session sync.`);
            }
            return remote;
          });

          // Check if remote device pushed an inbound sync
          const remoteSync = remote.sessionSync;
          if (
            remoteSync &&
            remoteSync.syncedAt &&
            remoteSync.syncedAt > lastProcessedSyncRef.current
          ) {
            lastProcessedSyncRef.current = remoteSync.syncedAt;
            // If the incoming update was from the opposite source, apply it
            const mySource = env.isAndroid ? 'mobile' : 'host';
            if (remoteSync.syncSource && remoteSync.syncSource !== mySource) {
              if (remoteSync.bpm && onSyncBpm && remoteSync.bpm !== studioBpm) {
                onSyncBpm(remoteSync.bpm);
              }
              if (remoteSync.activeTab && onSyncTab && remoteSync.activeTab !== activeTab) {
                onSyncTab(remoteSync.activeTab);
              }
              if (
                remoteSync.activeTrackTitle &&
                onSyncTrack &&
                remoteSync.activeTrackTitle !== activeTrackTitle
              ) {
                onSyncTrack(remoteSync.activeTrackTitle);
              }

              const timeStr = new Date(remoteSync.syncedAt).toLocaleTimeString();
              setLastSyncNotice(`Remote update applied at ${timeStr}`);
              setSyncLog((prev) => [
                {
                  msg: `Inbound Sync from ${remoteSync.syncSource}: ${remoteSync.bpm || studioBpm} BPM`,
                  timestamp: timeStr,
                  isOutbound: false,
                },
                ...prev.slice(0, 7),
              ]);
            }
          }
        }
      } catch {
        // Ignore transient poll errors
      }
    };

    pollTimerRef.current = window.setInterval(() => {
      void poll();
    }, pollInterval);

    return () => {
      isMounted = false;
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
      }
    };
  }, [effectivePairCode, env.isAndroid, onNotify, onSyncBpm, onSyncTab, onSyncTrack, studioBpm, activeTab, activeTrackTitle]);

  const handleNativeWebApkInstall = async () => {
    if (onNativeInstall && canTriggerNativeInstall) {
      const outcome = await onNativeInstall();
      if (outcome === 'accepted') {
        onNotify?.('Native Android WebAPK installed to your phone home screen & app drawer!');
        return;
      }
      if (outcome === 'dismissed') {
        return;
      }
    }

    if (env.isAndroid && env.isInIframe) {
      window.location.href = intentUrl;
      return;
    }

    if (onOpenInstallerModal) {
      onOpenInstallerModal('android');
    } else {
      window.open(canonicalUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const handleDownloadKotlinProject = async () => {
    setDownloadingZip(true);
    setDownloadedZipName(null);
    try {
      const fileName = await triggerAndroidProjectDownload(canonicalUrl);
      setDownloadedZipName(fileName);
      onNotify?.(
        'Downloaded SoundDeck Studio native Android Kotlin project (.zip) with Android SDK 35 & Gradle!'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to download Android Kotlin project';
      onError?.(msg);
    } finally {
      setDownloadingZip(false);
    }
  };

  const handleCopyPairLink = async () => {
    const ok = await copyTextSafely(pairingUrl);
    if (ok) {
      setCopiedPairUrl(true);
      onNotify?.('Copied dynamic pairing link with cross-device sync tokens.');
      window.setTimeout(() => setCopiedPairUrl(false), 2000);
    }
  };

  const handleCopyPairCode = async () => {
    if (!pairSession?.code) return;
    const ok = await copyTextSafely(pairSession.code);
    if (ok) {
      setCopiedPairCode(true);
      onNotify?.(`Copied pair code [${pairSession.code}].`);
      window.setTimeout(() => setCopiedPairCode(false), 2000);
    }
  };

  const handleCopyStaticLink = async () => {
    const ok = await copyTextSafely(canonicalUrl);
    if (ok) {
      setCopiedLink(true);
      onNotify?.('Copied canonical public install link for neighbours & Android devices.');
      window.setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  const handleCopyCode = async (file: AndroidProjectFile) => {
    const ok = await copyTextSafely(file.content);
    if (ok) {
      setCopiedCodeKey(file.name);
      onNotify?.(`Copied ${file.name} to clipboard.`);
      window.setTimeout(() => setCopiedCodeKey(null), 2000);
    }
  };

  const activeFile = kotlinFiles[selectedFileIndex] || kotlinFiles[0];
  const isConnected = pairSession?.status === 'connected' || pairSession?.status === 'installed';

  // -------------------------------------------------------------
  // Compact Variant (Header / Action strips)
  // -------------------------------------------------------------
  if (variant === 'compact') {
    return (
      <div className={`inline-flex items-center gap-2 ${className}`}>
        <button
          type="button"
          onClick={() => void handleNativeWebApkInstall()}
          disabled={installing}
          className="min-h-[44px] sm:min-h-[38px] px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 active:scale-95 transition-all shadow-md shadow-emerald-500/20 whitespace-nowrap shrink-0"
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          <span>{installing ? 'Installing Android App...' : 'Android Native Install'}</span>
        </button>
        {onOpenInstallerModal && (
          <button
            type="button"
            onClick={() => onOpenInstallerModal('android')}
            title="Dynamic Cross-Device Pairing"
            className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-emerald-500/40 text-emerald-300 text-xs font-medium inline-flex items-center gap-1.5 active:scale-95 transition-all whitespace-nowrap shrink-0"
          >
            <QrCode className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Pair &amp; Sync</span>
          </button>
        )}
      </div>
    );
  }

  // -------------------------------------------------------------
  // Banner Variant (Top of landing / main workspace)
  // -------------------------------------------------------------
  if (variant === 'banner') {
    return (
      <div
        className={`rounded-xl bg-[#13161B] border border-emerald-500/40 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${className}`}
      >
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
            <Smartphone className="w-5 h-5 text-emerald-400" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs sm:text-sm font-semibold text-slate-100 flex items-center gap-2 flex-wrap">
              <span>Android Native App &amp; Dynamic Cross-Device Sync</span>
              <span className="text-[11px] font-mono text-emerald-400">WebAPK · SDK 35 · Live QR</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed truncate">
              Mints a native APK onto Android devices with zero browser link bar, or pair your phone with dynamic QR for live session sync.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleNativeWebApkInstall()}
            disabled={installing}
            className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 active:scale-95 transition-all whitespace-nowrap shadow-md shadow-emerald-500/20"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{installing ? 'Installing...' : 'Install Native Android'}</span>
          </button>
          {onOpenInstallerModal && (
            <button
              type="button"
              onClick={() => onOpenInstallerModal('android')}
              className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-medium inline-flex items-center gap-1.5 active:scale-95 transition-all whitespace-nowrap"
            >
              <QrCode className="w-3.5 h-3.5 text-emerald-400" />
              <span>Pair Mobile (QR &amp; Sync)</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleDownloadKotlinProject()}
            disabled={downloadingZip}
            className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] text-slate-200 text-xs font-medium border border-[#232833] inline-flex items-center gap-1.5 active:scale-95 transition-all whitespace-nowrap"
          >
            <FileCode2 className="w-3.5 h-3.5 text-amber-400" />
            <span>{downloadingZip ? 'Building ZIP...' : 'Kotlin SDK .zip'}</span>
          </button>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // Full Card & Modal-Section Variant (Rich Dynamic QR & Live Sync)
  // -------------------------------------------------------------
  return (
    <div
      aria-label="Android Native Install Bridge & Dynamic Cross-Device Sync"
      className={`rounded-xl bg-[#13161B] border border-[#232833] overflow-hidden space-y-4 ${className}`}
    >
      {/* Top Header */}
      <div className="p-4 sm:p-5 border-b border-[#232833] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h4 className="font-display text-sm sm:text-base font-semibold text-slate-100 flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Android Native App Bridge &amp; Session Sync</span>
            </h4>
            <span className="text-xs font-mono text-emerald-400 flex items-center gap-1.5">
              <span className="relative flex h-2 w-2">
                <span
                  className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                    isConnected ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                <span
                  className={`relative inline-flex rounded-full h-2 w-2 ${
                    isConnected ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
              </span>
              <span>
                {isConnected
                  ? 'Paired & Synchronized'
                  : 'WebAPK · SDK 35 · Dynamic QR Pairing'}
              </span>
            </span>
          </div>
          <p className="text-xs text-slate-400 max-w-2xl leading-relaxed">
            Install SoundDeck directly as a native Android app without browser URL bars, or scan the dynamic QR code to pair your phone and synchronize beats, BPM, and studio sessions in real time.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowCodeInspector((prev) => !prev)}
            className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 active:scale-95 transition-all"
          >
            <Code2 className="w-3.5 h-3.5 text-amber-400" />
            <span>{showCodeInspector ? 'Hide Kotlin Code' : 'View Kotlin Code'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleDownloadKotlinProject()}
            disabled={downloadingZip}
            className="min-h-[44px] sm:min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-amber-300 inline-flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloadingZip ? 'Packaging .zip...' : 'Download Kotlin Project'}</span>
          </button>
        </div>
      </div>

      <div className="px-4 sm:px-5 pb-5 space-y-4">
        {/* Android Native Architectural Status Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="p-2.5 rounded-lg bg-[#0B0D10] border border-[#232833] space-y-1">
            <div className="text-[11px] text-slate-400">Target Android SDK</div>
            <div className="font-semibold text-slate-100 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>API 35 (Android 15)</span>
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-[#0B0D10] border border-[#232833] space-y-1">
            <div className="text-[11px] text-slate-400">Session Sync Status</div>
            <div className="font-semibold text-slate-100 flex items-center gap-1.5 truncate">
              <Radio
                className={`w-3.5 h-3.5 shrink-0 ${
                  isConnected ? 'text-emerald-400 animate-pulse' : 'text-amber-400'
                }`}
              />
              <span className={isConnected ? 'text-emerald-300' : 'text-amber-300'}>
                {isConnected ? 'Active Pairing Link' : 'Ready to Pair'}
              </span>
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-[#0B0D10] border border-[#232833] space-y-1">
            <div className="text-[11px] text-slate-400">Installation Engine</div>
            <div className="font-semibold text-slate-100 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>Native WebAPK / Intent</span>
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-[#0B0D10] border border-[#232833] space-y-1">
            <div className="text-[11px] text-slate-400">App Frame Style</div>
            <div className="font-semibold text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>Zero Browser Link Bar</span>
            </div>
          </div>
        </div>

        {/* 1-Click Android Native Install Action */}
        <div className="p-4 rounded-xl bg-gradient-to-r from-emerald-500/10 via-[#0B0D10] to-[#0B0D10] border border-emerald-500/35 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs sm:text-sm font-semibold text-emerald-300 flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-emerald-400" />
                <span>One-Click Native Android Installation</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {env.isAndroid
                  ? `Detected Android device (${env.browserName}) — install directly to your OS app drawer without a URL bar.`
                  : 'Works on your phone, tablet, or neighbor\'s Android device. Installs directly as a standalone app.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleNativeWebApkInstall()}
                disabled={installing}
                className="min-h-[46px] px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center gap-2 active:scale-95 transition-all shadow-lg shadow-emerald-500/20 whitespace-nowrap"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>{installing ? 'Installing Android App...' : 'Install Native Android App'}</span>
              </button>
            </div>
          </div>

          {env.isAndroid && (
            <div className="pt-2 border-t border-[#1F2530] flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-400 text-[11px]">
                Chrome Intent deep link triggers native Android OS package installer directly:
              </span>
              <a
                href={intentUrl}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-emerald-500/30 text-emerald-300 font-medium inline-flex items-center gap-1.5 text-xs active:scale-95 transition-all"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Launch via Chrome Intent</span>
              </a>
            </div>
          )}

          {downloadedZipName && (
            <div className="p-2.5 rounded-lg bg-emerald-950/40 border border-emerald-600/50 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                Downloaded <strong>{downloadedZipName}</strong>. Open in Android Studio or compile with <code className="text-amber-300">./gradlew assembleRelease</code>.
              </span>
            </div>
          )}
        </div>

        {/* ------------------------------------------------------------- */}
        {/* DYNAMIC PAIRING & CROSS-DEVICE SESSION SYNCHRONIZATION CARD    */}
        {/* ------------------------------------------------------------- */}
        <div className="p-4 sm:p-5 rounded-xl bg-[#0B0D10] border border-emerald-500/40 space-y-4 shadow-lg shadow-black/40">
          {/* Card Header & Mode Switcher */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1E232E] pb-3.5">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-emerald-400 animate-pulse shrink-0" />
                <h5 className="text-xs sm:text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <span>Dynamic Cross-Device Mobile Pairing &amp; Session Sync</span>
                </h5>
                {isConnected ? (
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-emerald-500/20 border border-emerald-500/40 text-emerald-300">
                    PAIRED &amp; SYNCED
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-amber-500/20 border border-amber-500/40 text-amber-300">
                    SCAN TO BIND
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Point any Android camera at this dynamic QR code to bind your mobile device to this webapp session. Instantly mirrors BPM, active track, and beat pads without logging in twice.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void createOrRefreshPairSession()}
                disabled={generatingPair}
                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#2A313E] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 active:scale-95 transition-all"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-amber-400 ${generatingPair ? 'animate-spin' : ''}`}
                />
                <span>{generatingPair ? 'Refreshing...' : 'New QR Code'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handlePushSync()}
                disabled={syncingState}
                className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 active:scale-95 transition-all shadow-md shadow-emerald-500/20"
              >
                <Zap className={`w-3.5 h-3.5 ${syncingState ? 'animate-bounce' : ''}`} />
                <span>{syncingState ? 'Syncing...' : 'Sync Session Now'}</span>
              </button>
            </div>
          </div>

          {/* Dynamic QR & Cross-Device Controls Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left Column: Dynamic QR Code Box */}
            <div className="lg:col-span-5 p-4 rounded-xl bg-[#13161B] border border-[#232833] flex flex-col items-center text-center space-y-3">
              <div className="relative p-2.5 bg-white rounded-xl shadow-xl shadow-black/60 inline-block">
                {pairingQrUrl ? (
                  <img
                    src={pairingQrUrl}
                    alt={`Dynamic Pairing QR code for session ${pairSession?.code || ''}`}
                    className="w-48 h-48 sm:w-52 sm:h-52 object-contain"
                  />
                ) : (
                  <div className="w-48 h-48 sm:w-52 sm:h-52 flex items-center justify-center bg-slate-100 text-slate-500 text-xs font-mono">
                    Generating dynamic QR...
                  </div>
                )}
                {isConnected && (
                  <div className="absolute inset-0 bg-emerald-950/80 backdrop-blur-[2px] rounded-xl flex flex-col items-center justify-center p-3 text-center space-y-1.5">
                    <CheckCircle2 className="w-10 h-10 text-emerald-400 animate-bounce" />
                    <span className="text-xs font-bold text-emerald-100">Mobile Device Paired!</span>
                    <span className="text-[11px] font-mono text-emerald-300">
                      {pairSession?.connectedInfo?.osName || 'Android'}
                    </span>
                  </div>
                )}
              </div>

              {/* Pair Code & Copy Actions */}
              <div className="w-full space-y-2">
                <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs">
                  <span className="text-slate-400 text-[11px]">Dynamic Session Code:</span>
                  <button
                    type="button"
                    onClick={() => void handleCopyPairCode()}
                    className="font-mono font-bold text-amber-300 hover:text-amber-200 flex items-center gap-1.5 tracking-wider"
                  >
                    <span>{pairSession?.code || 'SD....'}</span>
                    {copiedPairCode ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-amber-400" />
                    )}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyPairLink()}
                    className="flex-1 min-h-[40px] px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-slate-200 inline-flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                  >
                    {copiedPairUrl ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Share2 className="w-3.5 h-3.5 text-emerald-400" />
                    )}
                    <span>{copiedPairUrl ? 'Link Copied!' : 'Copy Pairing Link'}</span>
                  </button>
                  {env.isAndroid && (
                    <a
                      href={pairingUrl}
                      className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-amber-300 inline-flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Test Here</span>
                    </a>
                  )}
                </div>

                <div className="text-[11px] text-slate-400 flex items-center justify-center gap-1.5">
                  <Clock className="w-3 h-3 text-amber-400" />
                  <span>30-minute dynamic session lease · Auto-handshake</span>
                </div>
              </div>
            </div>

            {/* Right Column: Live Cross-Device Studio Synchronization Console */}
            <div className="lg:col-span-7 space-y-3.5">
              {/* Paired Device Target Badge */}
              <div className="p-3.5 rounded-xl bg-[#13161B] border border-[#232833] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Target Device Status</span>
                  </span>
                  <span
                    className={`font-mono text-[11px] px-2 py-0.5 rounded ${
                      isConnected
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {pairSession?.status?.toUpperCase() || 'WAITING'}
                  </span>
                </div>

                {isConnected && pairSession?.connectedInfo ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] text-slate-300 pt-1">
                    <div className="p-2 rounded-lg bg-[#0B0D10] border border-[#1F2530]">
                      <span className="text-slate-500 block text-[10px]">OS</span>
                      <strong className="text-slate-100 truncate block">
                        {pairSession.connectedInfo.osName}
                      </strong>
                    </div>
                    <div className="p-2 rounded-lg bg-[#0B0D10] border border-[#1F2530]">
                      <span className="text-slate-500 block text-[10px]">Browser</span>
                      <strong className="text-slate-100 truncate block">
                        {pairSession.connectedInfo.browserName}
                      </strong>
                    </div>
                    <div className="p-2 rounded-lg bg-[#0B0D10] border border-[#1F2530] col-span-2 sm:col-span-1">
                      <span className="text-slate-500 block text-[10px]">Viewport</span>
                      <strong className="text-amber-300 truncate block">
                        {pairSession.connectedInfo.viewport || 'Full Display'}
                      </strong>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Waiting for mobile camera scan. As soon as your Android phone opens the link, its specs and session pipeline will register here automatically.
                  </p>
                )}
              </div>

              {/* Synchronized Parameters Control Panel */}
              <div className="p-3.5 rounded-xl bg-[#13161B] border border-[#232833] space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-amber-400" />
                    <span>Live Studio Parameters (Cross-Device Broadcast)</span>
                  </span>
                  {lastSyncNotice && (
                    <span className="text-[11px] text-emerald-400 font-mono">
                      {lastSyncNotice}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {/* Studio BPM Sync */}
                  <div className="p-2.5 rounded-lg bg-[#0B0D10] border border-[#1F2530] flex items-center justify-between">
                    <div>
                      <span className="text-[11px] text-slate-400 block">Tempo / BPM</span>
                      <span className="font-mono font-bold text-amber-300 text-sm">
                        {studioBpm} BPM
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const next = Math.max(60, studioBpm - 5);
                          onSyncBpm?.(next);
                          void handlePushSync({ bpm: next, action: `Tempo set to ${next} BPM` });
                        }}
                        className="px-2 py-1 rounded bg-[#1B2028] hover:bg-[#252B36] text-xs font-mono text-slate-200"
                        title="Nudge BPM down"
                      >
                        -5
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = Math.min(220, studioBpm + 5);
                          onSyncBpm?.(next);
                          void handlePushSync({ bpm: next, action: `Tempo set to ${next} BPM` });
                        }}
                        className="px-2 py-1 rounded bg-[#1B2028] hover:bg-[#252B36] text-xs font-mono text-slate-200"
                        title="Nudge BPM up"
                      >
                        +5
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePushSync({ bpm: studioBpm })}
                        className="px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-[11px] font-semibold"
                      >
                        Push
                      </button>
                    </div>
                  </div>

                  {/* Active Track Sync */}
                  <div className="p-2.5 rounded-lg bg-[#0B0D10] border border-[#1F2530] flex items-center justify-between min-w-0">
                    <div className="min-w-0 pr-2">
                      <span className="text-[11px] text-slate-400 block truncate">Active Track</span>
                      <span className="font-semibold text-slate-100 text-xs truncate block">
                        {activeTrackTitle}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handlePushSync({ activeTrackTitle })}
                      className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-[11px] font-semibold shrink-0"
                    >
                      Sync Track
                    </button>
                  </div>
                </div>

                {/* Studio Tab Synchronizer */}
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] text-slate-400">
                    Switch Paired Mobile Mode:
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-1">
                    {[
                      { id: 'creation', label: 'Beat Pads' },
                      { id: 'vdj', label: 'DJ Deck' },
                      { id: 'daw', label: 'DAW' },
                      { id: 'social', label: 'Social Hub' },
                      { id: 'discover', label: 'Discover' },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          onSyncTab?.(tab.id);
                          void handlePushSync({
                            activeTab: tab.id,
                            action: `Switched studio mode to ${tab.label}`,
                          });
                        }}
                        className={`min-h-[34px] py-1 px-1.5 rounded-lg text-[11px] font-medium transition-colors truncate ${
                          activeTab === tab.id
                            ? 'bg-amber-500 text-slate-950 font-bold'
                            : 'bg-[#0B0D10] hover:bg-[#1B2028] text-slate-300 border border-[#1F2530]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Cross-Device Sync Heartbeat Log */}
              {syncLog.length > 0 && (
                <div className="p-3 rounded-xl bg-[#0B0D10] border border-[#1F2530] space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-400 flex items-center justify-between">
                    <span className="flex items-center gap-1">
                      <ArrowRightLeft className="w-3 h-3 text-emerald-400" />
                      <span>Live Sync Activity Stream</span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">
                      Heartbeat Active
                    </span>
                  </div>
                  <div className="space-y-1 max-h-24 overflow-y-auto font-mono text-[11px] pr-1">
                    {syncLog.map((item, idx) => (
                      <div
                        key={`${item.timestamp}-${idx}`}
                        className="flex items-center justify-between text-slate-300 gap-2 leading-relaxed"
                      >
                        <span className="truncate flex items-center gap-1.5">
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              item.isOutbound ? 'bg-emerald-400' : 'bg-sky-400'
                            }`}
                          />
                          <span>{item.msg}</span>
                        </span>
                        <span className="text-[10px] text-slate-500 shrink-0">
                          {item.timestamp}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Public Canonical Link for Neighbors */}
        <div className="p-4 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-2">
              <Share2 className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Public App Link for Neighbors &amp; Guests</span>
            </div>
            <span className="text-[11px] font-mono text-amber-300">
              Direct Public URL (No Localhost / Dev Links)
            </span>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            For users who just want to install the standalone app on their own phone or PC without binding to your live session.
          </p>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#13161B] border border-[#232833] text-xs font-mono text-amber-300 truncate">
              {canonicalUrl}
            </div>
            <button
              type="button"
              onClick={() => void handleCopyStaticLink()}
              className="min-h-[42px] px-3.5 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] text-xs font-medium text-slate-100 border border-[#2A313E] inline-flex items-center justify-center gap-1.5 active:scale-95 transition-all whitespace-nowrap"
            >
              {copiedLink ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-amber-400" />
              )}
              <span>{copiedLink ? 'Link Copied!' : 'Copy Neighbor Link'}</span>
            </button>
          </div>
        </div>

        {/* Expandable Kotlin Source Code Inspector */}
        {showCodeInspector && (
          <div className="p-4 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Code2 className="w-4 h-4 text-amber-400" />
                <span className="text-xs font-semibold text-slate-200">
                  Native Android Kotlin Project Structure
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyCode(activeFile)}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-300 inline-flex items-center gap-1.5 self-start sm:self-auto active:scale-95 transition-all"
              >
                {copiedCodeKey === activeFile.name ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-amber-400" />
                )}
                <span>
                  {copiedCodeKey === activeFile.name
                    ? 'Copied Code!'
                    : `Copy ${activeFile.name.split('/').pop()}`}
                </span>
              </button>
            </div>

            {/* File Switcher Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
              {kotlinFiles.map((file, idx) => {
                const shortName = file.name.split('/').pop() || file.name;
                const isSelected = selectedFileIndex === idx;
                return (
                  <button
                    key={file.name}
                    type="button"
                    onClick={() => setSelectedFileIndex(idx)}
                    className={`min-h-[36px] px-2.5 py-1 rounded-md text-[11px] font-mono whitespace-nowrap transition-colors shrink-0 ${
                      isSelected
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'bg-[#13161B] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {shortName}
                  </button>
                );
              })}
            </div>

            {/* Code Box */}
            <div className="rounded-lg bg-[#13161B] border border-[#1E232D] p-3 overflow-hidden">
              <div className="text-[11px] font-mono text-slate-500 pb-2 border-b border-[#232833]">
                {activeFile.name}
              </div>
              <pre className="text-[11px] font-mono text-slate-300 max-h-72 overflow-y-auto overflow-x-auto pt-2.5 whitespace-pre leading-relaxed">
                {activeFile.content}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
