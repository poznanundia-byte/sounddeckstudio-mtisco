import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  CupSoda,
  UserCircle2,
  Music,
  Disc3,
  Box,
  Clock4,
  Smartphone,
  Tablet,
  Laptop,
  Monitor,
  Users,
  SlidersHorizontal,
  Compass,
  HardDrive,
  Search,
  ShieldCheck,
  HelpCircle,
  Link2,
  ZoomIn,
  ZoomOut,
  Sparkles,
} from 'lucide-react';
import {
  auth,
  getCreatorProfile,
  getPrivateInfo,
  getLocalProfileBackup,
  isStudioAdminUser,
  recordUserAuthEvent,
  resolveGoogleRedirectSignIn,
  subscribeUserProjects,
  subscribeUserCampaigns,
  subscribePublicCreators,
  subscribeMySodaSupports,
  subscribeUserPadAssignments,
  savePadSampleAssignment,
  removePadSampleAssignment,
  type CreatorProfile,
  type CreatorPrivateInfo,
  type SavedMusicProject,
  type SavedSocialCampaign,
  type SodaSupportRecord,
  type PadSampleAssignment,
  type PasskeySessionInfo,
} from './firebase';
import {
  type DrumPadId,
  type BeatSignature,
  type GlobalGrooveStyle,
  BEAT_SIGNATURE_CONFIG,
  getAudioContext,
  isWebAudioSupported,
  getStudioMasterNode,
  setStudioMasterGain,
  triggerMetronomeClick,
  renderDiscoverSampleSlice,
  renderGrooveBuffer,
  audioBufferToWavBlob,
  sliceAudioBuffer,
  encodeAudioBufferSliceToBase64Wav,
  decodeBase64WavToBuffer,
  snapAudioBufferToGrid,
} from './audio/studioAudio';
import { DISCOVER_CATALOG_TRACKS, type DiscoverCatalogTrack } from './audio/discoverCatalog';
import { getOfflineAudioBlob } from './audio/offlineLibraryDb';
import {
  type GlobalSearchTrack,
  type YoutubeMatchItem,
  type PersistentPlayerState,
  type RepeatMode,
} from './types/discoverPlayer';
import { AuthModal } from './components/AuthModal';
import { BuyMeSodaModal, type SupportHubTab } from './components/BuyMeSodaModal';
import {
  PWAInstallButton,
  PWAInstallBanner,
  triggerAppLauncherDownload,
  cacheStudioOfflineAssets,
} from './components/PWAInstallButton';
import { DeviceInstallerModal } from './components/DeviceInstallerModal';
import { AndroidInstallBridge } from './components/AndroidInstallBridge';
import { DeviceBatteryIndicator } from './components/DeviceBatteryIndicator';
import { PerformanceMonitorWidget } from './components/PerformanceMonitorWidget';
import { OfflineIndicator } from './components/OfflineIndicator';
import { MusicCreationTab } from './components/tabs/MusicCreationTab';
import { OfflineLibraryTab } from './components/tabs/OfflineLibraryTab';
import { StudioChatBot } from './components/StudioChatBot';
import { GlobalAiChatBox } from './components/GlobalAiChatBox';
import { PersistentAudioPlayer } from './components/PersistentAudioPlayer';
import { AudioOutputControl } from './components/AudioOutputControl';
import { preloadRecaptchaScript } from './services/recaptchaSecurity';
import { checkBackendAvailability, safeApiFetch } from './services/apiClient';
import {
  STUDIO_IMAGES,
  resolvePublicAsset,
  buildStudioActionUrl,
  getShareableAppUrl,
} from './assets/studioAssets';
import { type IncomingSharePayload } from './components/social/GoogleSocialBridgePanel';
import {
  subscribeSoundDeckStories,
  type SoundDeckSocialStory,
} from './services/sounddeckSocial';
import {
  readSeenStoryIdsMap,
  writeSeenStoryIdsMap,
} from './components/social/SoundDeckSocialTypes';
import { StudioCommandPalette } from './components/StudioCommandPalette';
import { StudioSplashScreen, MusicNotesLoadingBar } from './components/StudioSplashScreen';
import { useDeviceProfile } from './hooks/useDeviceProfile';
import { useStudioLink, isValidIpv4 } from './hooks/useStudioLink';
import { StudioLinkModal } from './components/StudioLinkModal';
import { usePWAInstall } from './hooks/usePWAInstall';
import {
  checkAndExecuteEndOfMonthUpgrade,
  getEndOfMonthCountdownInfo,
  markAppInstalledAndDownloaded,
  getCurrentMonthlyEditionInfo,
  type ZenithUpgradeNotice,
} from './services/endOfMonthUpdate';
import { ZenithUpgradeModal } from './components/ZenithUpgradeModal';
import { MonthlyBrandIcon } from './components/MonthlyBrandIcon';
import { MonthlyIconShowcaseModal } from './components/MonthlyIconShowcaseModal';
import { StudioTutorialTour } from './components/StudioTutorialTour';
import { PadAdsrsModal, DEFAULT_PAD_GROUPS, type PadAdsrSettings, type PadGroupConfig } from './components/studio/PadAdsrsModal';
import { useSocialCall } from './hooks/useSocialCall';
import { SoundDeckCallModal } from './components/social/SoundDeckCallModal';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>
) {
  return lazy<T>(async () => {
    const delaysMs = [250, 700];
    let lastError: unknown;
    for (let attempt = 0; attempt <= delaysMs.length; attempt += 1) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (attempt < delaysMs.length) {
          await new Promise((resolve) => window.setTimeout(resolve, delaysMs[attempt]));
        }
      }
    }
    throw lastError;
  });
}

const SocialHubTab = lazyWithRetry(() =>
  import('./components/tabs/SocialHubTab').then((m) => ({ default: m.SocialHubTab }))
);
const DawTab = lazyWithRetry(() =>
  import('./components/tabs/DawTab').then((m) => ({ default: m.DawTab }))
);
const VirtualDjTab = lazyWithRetry(() =>
  import('./components/tabs/VirtualDjTab').then((m) => ({ default: m.VirtualDjTab }))
);
const DiscoverTab = lazyWithRetry(() =>
  import('./components/tabs/DiscoverTab').then((m) => ({ default: m.DiscoverTab }))
);
const StudioStage3D = lazyWithRetry(() =>
  import('./components/StudioStage3D').then((m) => ({ default: m.StudioStage3D }))
);
const AdminTab = lazyWithRetry(() =>
  import('./components/tabs/AdminTab').then((m) => ({ default: m.AdminTab }))
);

type TabId = 'social' | 'creation' | 'daw' | 'vdj' | 'discover' | 'offline' | 'admin';

const TABS: { id: TabId; label: string }[] = [
  { id: 'social', label: 'SoundDeck Social' },
  { id: 'creation', label: 'Music Creation' },
  { id: 'daw', label: 'DAW' },
  { id: 'vdj', label: 'Virtual DJ' },
  { id: 'discover', label: 'Discover' },
  { id: 'offline', label: 'Offline Library' },
];

const HERO_IMG = STUDIO_IMAGES.heroBackdrop;
const DEFAULT_UI_ZOOM = 80;
const MIN_UI_ZOOM = 65;
const MAX_UI_ZOOM = 125;
const UI_ZOOM_STEP = 5;
const UI_ZOOM_STORAGE_KEY = 'sounddeck_ui_zoom_v1';

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = (localStorage.getItem('sounddeck_active_tab') || sessionStorage.getItem('sounddeck_active_tab')) as TabId;
        if (saved && ['creation', 'daw', 'vdj', 'discover', 'offline', 'admin', 'social'].includes(saved)) {
          return saved;
        }
      } catch {
        // fallback
      }
    }
    return 'creation';
  });

  useEffect(() => {
    try {
      localStorage.setItem('sounddeck_active_tab', activeTab);
      sessionStorage.setItem('sounddeck_active_tab', activeTab);
    } catch {
      // ignore storage quota errors
    }
  }, [activeTab]);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [sodaModalOpen, setSodaModalOpen] = useState(false);
  const [sodaModalTab, setSodaModalTab] = useState<SupportHubTab>('buymesoda');
  const [sodaRecipient, setSodaRecipient] = useState<{
    handle: string;
    name: string;
    role: 'artist' | 'creator' | 'dj' | 'owner';
  }>({
    handle: 'sounddeck-owner',
    name: 'Webapp Owner',
    role: 'owner',
  });

  const [user, setUser] = useState<User | null>(null);
  const [passkeySession, setPasskeySession] = useState<PasskeySessionInfo | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<CreatorProfile | null>(null);
  const [privateInfo, setPrivateInfo] = useState<CreatorPrivateInfo | null>(null);
  const [projects, setProjects] = useState<SavedMusicProject[]>([]);
  const [campaigns, setCampaigns] = useState<SavedSocialCampaign[]>([]);
  const [creators, setCreators] = useState<CreatorProfile[]>([]);
  const [liveSocialStories, setLiveSocialStories] = useState<SoundDeckSocialStory[]>([]);
  const [seenSocialStoryIds, setSeenSocialStoryIds] = useState<Record<string, boolean>>(() =>
    readSeenStoryIdsMap(undefined)
  );
  const [socialStoryOpenRequest, setSocialStoryOpenRequest] = useState<{
    mode: 'unseen' | 'composer';
    nonce: number;
  } | null>(null);
  const [mySodaSupports, setMySodaSupports] = useState<SodaSupportRecord[]>([]);
  const [padAssignments, setPadAssignments] = useState<PadSampleAssignment[]>([]);
  const [padSampleBuffers, setPadSampleBuffers] = useState<Partial<Record<DrumPadId, AudioBuffer>>>({});
  const [discoverCustomSamples, setDiscoverCustomSamples] = useState<
    { id: string; title: string; buffer: AudioBuffer }[]
  >([]);
  const [activeTrackTitle, setActiveTrackTitle] = useState('Midnight Studio Loop');
  const [studioBpm, setStudioBpm] = useState(112);
  const [stage3DOpen, setStage3DOpen] = useState(false);
  const [padAdsrs, setPadAdsrs] = useState<Record<string, PadAdsrSettings>>({});
  const [padGroups, setPadGroups] = useState<PadGroupConfig[]>(() => {
    try {
      const saved = typeof window !== 'undefined' ? window.localStorage.getItem('sounddeck_pad_groups_v1') : null;
      if (saved) {
        const parsed = JSON.parse(saved) as PadGroupConfig[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_PAD_GROUPS;
  });
  const [adsrModalOpen, setAdsrModalOpen] = useState(false);

  const handleStudioBpmChange = useCallback((nextBpm: number) => {
    setStudioBpm((prev) => (prev !== nextBpm ? nextBpm : prev));
  }, []);

  const handleActiveTrackChange = useCallback((title: string) => {
    setActiveTrackTitle((prev) => (prev !== title ? title : prev));
  }, []);

  const handlePlayerTimeUpdate = useCallback((t: number, d: number, p: boolean) => {
    setPlayerCurrentTime((prev) => (Math.abs(prev - t) > 0.05 ? t : prev));
    setPlayerDuration((prev) => (Math.abs(prev - d) > 0.25 ? d : prev));
    setPlayerIsPlaying((prev) => (prev !== p ? p : prev));
  }, []);

  const handleUpdatePadAdsr = useCallback((padId: DrumPadId, adsr: PadAdsrSettings) => {
    setPadAdsrs((prev) => ({ ...prev, [padId]: adsr }));
  }, []);

  const handleUpdatePadGroupAdsr = useCallback(
    (groupId: string, adsr: PadAdsrSettings) => {
      const targetGroup = padGroups.find((g) => g.id === groupId);
      if (!targetGroup) return;
      setPadAdsrs((prev) => {
        const next = { ...prev };
        targetGroup.padIds.forEach((padId) => {
          next[padId] = adsr;
        });
        return next;
      });
    },
    [padGroups]
  );

  const handleUpdatePadGroups = useCallback((nextGroups: PadGroupConfig[]) => {
    setPadGroups(nextGroups);
    try {
      window.localStorage.setItem('sounddeck_pad_groups_v1', JSON.stringify(nextGroups));
    } catch {
      // ignore storage quota errors
    }
  }, []);
  const [metronomeOn, setMetronomeOn] = useState(false);
  const [masterGain, setMasterGain] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem('sounddeck_master_gain');
      if (saved !== null) {
        const parsed = Number(saved);
        if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 3.0) return parsed;
      }
    } catch {
      // ignore storage failure
    }
    return 1.0;
  });
  const lastNonZeroMasterGainRef = useRef<number>(1.0);
  const [beatSignature, setBeatSignature] = useState<BeatSignature>('4/4');
  const [metronomeBeat, setMetronomeBeat] = useState(0);
  const [metronomePulse, setMetronomePulse] = useState(false);

  useEffect(() => {
    setStudioMasterGain(masterGain);
    if (masterGain > 0.01) {
      lastNonZeroMasterGainRef.current = masterGain;
    }
    try {
      window.localStorage.setItem('sounddeck_master_gain', String(masterGain));
    } catch {
      // ignore storage failure
    }
  }, [masterGain]);

  const handleToggleMuteMaster = useCallback(() => {
    setMasterGain((prev) => (prev <= 0.01 ? lastNonZeroMasterGainRef.current || 1.0 : 0));
  }, []);
  const [tapCount, setTapCount] = useState(0);
  const [tapFlash, setTapFlash] = useState(false);
  const [persistentPlayer, setPersistentPlayer] = useState<PersistentPlayerState | null>(null);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [shuffleOn, setShuffleOn] = useState(false);
  const [playerCurrentTime, setPlayerCurrentTime] = useState(0);
  const [playerDuration, setPlayerDuration] = useState(30);
  const [playerIsPlaying, setPlayerIsPlaying] = useState(false);
  const [seekRequest, setSeekRequest] = useState<{ timeSec: number; nonce: number } | null>(null);
  const [karaokeMode, setKaraokeMode] = useState(false);

  const deviceProfile = useDeviceProfile();
  const pwaInstall = usePWAInstall();
  const [splashVisible, setSplashVisible] = useState(true);
  const [autoInstallRequested, setAutoInstallRequested] = useState(false);
  const [deviceInstallerOpen, setDeviceInstallerOpen] = useState(false);
  const [deviceInstallerView, setDeviceInstallerView] = useState<'about' | 'android' | 'wireless' | 'adaptive'>('about');
  const [incomingPairCode, setIncomingPairCode] = useState<string | null>(null);
  const [downloadedNotice, setDownloadedNotice] = useState<string | null>(null);
  const [zenithUpgradeNotice, setZenithUpgradeNotice] = useState<ZenithUpgradeNotice | null>(null);
  const [monthlyIconModalOpen, setMonthlyIconModalOpen] = useState(false);
  const [previewMonthIndex, setPreviewMonthIndex] = useState<number | undefined>(undefined);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [studioLinkModalOpen, setStudioLinkModalOpen] = useState(false);
  const [uiZoom, setUiZoom] = useState<number>(() => {
    try {
      const saved =
        typeof window !== 'undefined' && window.localStorage
          ? window.localStorage.getItem(UI_ZOOM_STORAGE_KEY)
          : null;
      if (saved) {
        const parsed = Number(saved);
        if (Number.isFinite(parsed) && parsed >= MIN_UI_ZOOM && parsed <= MAX_UI_ZOOM) {
          return Math.round(parsed);
        }
      }
    } catch {
      // Ignore storage access errors
    }
    return DEFAULT_UI_ZOOM;
  });

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.style.fontSize = `${uiZoom}%`;
    }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(UI_ZOOM_STORAGE_KEY, String(uiZoom));
      }
    } catch {
      // Ignore storage errors
    }
  }, [uiZoom]);

  const handleZoomIn = useCallback(() => {
    setUiZoom((prev) => Math.min(MAX_UI_ZOOM, prev + UI_ZOOM_STEP));
  }, []);

  const handleZoomOut = useCallback(() => {
    setUiZoom((prev) => Math.max(MIN_UI_ZOOM, prev - UI_ZOOM_STEP));
  }, []);

  const handleResetZoom = useCallback(() => {
    setUiZoom(DEFAULT_UI_ZOOM);
  }, []);

  const [sharedCampaignId, setSharedCampaignId] = useState<string | null>(null);
  const [incomingSharePayload, setIncomingSharePayload] = useState<IncomingSharePayload | null>(null);
  const [initialSocialSpaceId, setInitialSocialSpaceId] = useState<string | null>(null);
  const [initialSocialProfileQuery, setInitialSocialProfileQuery] = useState<string | null>(null);

  const studioLink = useStudioLink({
    deviceLabel: `${profile?.displayName || deviceProfile.deviceCategory} (${deviceProfile.osName})`,
    studioBpm,
    activeTrackTitle,
    activeTab,
    onRemoteStudioSync: (payload) => {
      if (typeof payload.bpm === 'number' && payload.bpm >= 40 && payload.bpm <= 240) {
        setStudioBpm(payload.bpm);
      }
      if (typeof payload.activeTrackTitle === 'string' && payload.activeTrackTitle.trim()) {
        setActiveTrackTitle(payload.activeTrackTitle.trim().slice(0, 80));
      }
    },
  });

  const socialCall = useSocialCall({
    userId: user?.uid,
    displayName: profile?.displayName || user?.displayName || 'Creator',
    handle: `@${profile?.buyMeSodaHandle || 'sounddeck'}`,
    avatarUrl: profile?.avatarUrl || user?.photoURL || undefined,
  });

  useEffect(() => {
    const checkZenithRelease = () => {
      const countdown = getEndOfMonthCountdownInfo();
      if (countdown.isDec31Active || countdown.isTransitionHour) {
        const notice = checkAndExecuteEndOfMonthUpgrade();
        if (notice) {
          setZenithUpgradeNotice(notice);
        }
      } else {
        // Ensure Dec 31st trigger stays armed ahead of midnight on New Year's Eve
        checkAndExecuteEndOfMonthUpgrade();
      }
    };
    checkZenithRelease();
    const timer = window.setInterval(checkZenithRelease, 15000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (splashVisible || autoInstallRequested || sharedCampaignId) return;
    try {
      const seen = localStorage.getItem('sounddeck_tutorial_seen_v1');
      if (!seen) {
        setTutorialOpen(true);
      }
    } catch {
      // ignore storage access issues
    }
  }, [splashVisible, autoInstallRequested, sharedCampaignId]);

  const handleCloseTutorial = () => {
    setTutorialOpen(false);
    try {
      localStorage.setItem('sounddeck_tutorial_seen_v1', '1');
    } catch {
      // ignore storage access issues
    }
  };
  const isMobileAppLayout = deviceProfile.layoutMode === 'mobile-app';
  const autoInstallAttemptedRef = useRef(false);
  const studioBpmRef = useRef(112);
  const tapTimestampsRef = useRef<number[]>([]);
  const tapResetTimerRef = useRef<number | null>(null);
  const catalogBlobUrlRef = useRef<string | null>(null);
  const offlineBlobUrlRef = useRef<string | null>(null);
  const persistentPlayerRef = useRef<PersistentPlayerState | null>(null);
  const repeatModeRef = useRef<RepeatMode>('off');
  const shuffleOnRef = useRef<boolean>(false);
  const playNonceCounterRef = useRef(1);
  studioBpmRef.current = studioBpm;
  persistentPlayerRef.current = persistentPlayer;
  repeatModeRef.current = repeatMode;
  shuffleOnRef.current = shuffleOn;

  useEffect(() => {
    return () => {
      if (catalogBlobUrlRef.current) {
        URL.revokeObjectURL(catalogBlobUrlRef.current);
      }
      if (offlineBlobUrlRef.current) {
        URL.revokeObjectURL(offlineBlobUrlRef.current);
      }
    };
  }, []);

  type QueueContextArg = {
    queue: GlobalSearchTrack[];
    queueIndex: number;
    queueLabel?: string;
    playNonce?: number;
  };

  const hydrateYoutubeVersionsForTrack = async (track: GlobalSearchTrack) => {
    try {
      const q = `${track.artist} ${track.title}`.trim();
      const res = await safeApiFetch<{ versions?: YoutubeMatchItem[] }>(
        `/api/discover/full-track?q=${encodeURIComponent(q)}`
      );
      const versions = res.ok && res.data?.versions ? res.data.versions : [];
      if (versions.length > 0) {
        setPersistentPlayer((prev) =>
          prev && prev.track.id === track.id
            ? {
                ...prev,
                youtubeVersions: versions,
                activeYoutubeVideoId: prev.activeYoutubeVideoId || versions[0]?.videoId || null,
                loadingFullStream: false,
              }
            : prev
        );
      } else {
        setPersistentPlayer((prev) =>
          prev && prev.track.id === track.id ? { ...prev, loadingFullStream: false } : prev
        );
      }
    } catch {
      setPersistentPlayer((prev) =>
        prev && prev.track.id === track.id ? { ...prev, loadingFullStream: false } : prev
      );
    }
  };

  const resolveAndPlayFullStream = async (
    track: GlobalSearchTrack,
    cachedVersions?: YoutubeMatchItem[],
    queueContext?: QueueContextArg
  ) => {
    const queueFields = queueContext
      ? {
          queue: queueContext.queue,
          queueIndex: queueContext.queueIndex,
          queueLabel: queueContext.queueLabel,
          playNonce: queueContext.playNonce ?? playNonceCounterRef.current,
        }
      : { playNonce: playNonceCounterRef.current };

    const scPermalink = track.soundcloudPermalink || null;

    if (track.source === 'soundcloud' && scPermalink) {
      setPersistentPlayer({
        track,
        mode: 'full',
        youtubeVersions: cachedVersions || [],
        activeYoutubeVideoId: track.youtubeVideoId || cachedVersions?.[0]?.videoId || null,
        activeSoundCloudPermalink: scPermalink,
        activeStreamProvider: 'soundcloud',
        loadingFullStream: Boolean(track.soundcloudTrackId),
        ...queueFields,
      });

      if (!cachedVersions?.length) {
        void hydrateYoutubeVersionsForTrack(track);
      }

      if (track.soundcloudTrackId) {
        try {
          const res = await safeApiFetch<{ streamUrl?: string | null }>(
            `/api/discover/soundcloud-stream?trackId=${encodeURIComponent(
              String(track.soundcloudTrackId)
            )}`
          );
          const streamUrl = res.ok ? res.data?.streamUrl : null;
          setPersistentPlayer((prev) => {
            if (!prev || prev.track.id !== track.id) return prev;
            if (streamUrl) {
              return {
                ...prev,
                track: { ...prev.track, fullAudioUrl: streamUrl },
                activeSoundCloudPermalink: scPermalink,
                loadingFullStream: false,
              };
            }
            return { ...prev, loadingFullStream: false };
          });
        } catch {
          setPersistentPlayer((prev) =>
            prev && prev.track.id === track.id ? { ...prev, loadingFullStream: false } : prev
          );
        }
      }
      return;
    }

    if (track.youtubeVideoId) {
      setPersistentPlayer({
        track,
        mode: 'full',
        youtubeVersions: cachedVersions || [],
        activeYoutubeVideoId: track.youtubeVideoId,
        activeSoundCloudPermalink: scPermalink,
        activeStreamProvider: 'youtube',
        loadingFullStream: false,
        ...queueFields,
      });
      if (!cachedVersions?.length) {
        void hydrateYoutubeVersionsForTrack(track);
      }
      return;
    }

    setPersistentPlayer({
      track,
      mode: 'full',
      youtubeVersions: cachedVersions || [],
      activeYoutubeVideoId: cachedVersions?.[0]?.videoId || null,
      activeSoundCloudPermalink: scPermalink,
      activeStreamProvider: cachedVersions?.[0]?.videoId ? 'youtube' : scPermalink ? 'soundcloud' : 'youtube',
      loadingFullStream: true,
      ...queueFields,
    });

    await hydrateYoutubeVersionsForTrack(track);
  };

  const handlePlayDiscoverTrack = async (
    rawTrack: GlobalSearchTrack,
    requestedMode: 'preview' | 'full',
    cachedVersions?: YoutubeMatchItem[],
    queueContext?: QueueContextArg
  ) => {
    const nextNonce = queueContext?.playNonce ?? ++playNonceCounterRef.current;
    let track = rawTrack;

    // Prefer cached offline IndexedDB audio Blob when playing from Offline Library, offline, or without URL
    const isOfflineNow = typeof navigator !== 'undefined' && !navigator.onLine;
    if (
      queueContext?.queueLabel === 'Offline Library' ||
      isOfflineNow ||
      (!track.fullAudioUrl && !track.previewUrl && !track.youtubeVideoId && !track.soundcloudPermalink)
    ) {
      const cachedBlob = await getOfflineAudioBlob(track.id);
      if (cachedBlob) {
        if (offlineBlobUrlRef.current) {
          URL.revokeObjectURL(offlineBlobUrlRef.current);
        }
        const blobUrl = URL.createObjectURL(cachedBlob);
        offlineBlobUrlRef.current = blobUrl;
        track = {
          ...track,
          fullAudioUrl: blobUrl,
          previewUrl: blobUrl,
          youtubeVideoId: undefined,
          soundcloudPermalink: undefined,
        };
      }
    }

    const effectiveMode: 'preview' | 'full' =
      requestedMode === 'preview' && !track.previewUrl && !track.fullAudioUrl
        ? 'full'
        : requestedMode;

    const queueFields = queueContext
      ? {
          queue: queueContext.queue,
          queueIndex: queueContext.queueIndex,
          queueLabel: queueContext.queueLabel,
          playNonce: nextNonce,
        }
      : { playNonce: nextNonce };

    if (effectiveMode === 'preview' || track.fullAudioUrl) {
      setPersistentPlayer({
        track,
        mode: effectiveMode,
        youtubeVersions: cachedVersions || [],
        activeYoutubeVideoId: track.youtubeVideoId || cachedVersions?.[0]?.videoId || null,
        activeSoundCloudPermalink: track.soundcloudPermalink || null,
        activeStreamProvider: 'audio',
        loadingFullStream: false,
        ...queueFields,
      });
      if (effectiveMode === 'full' && track.source !== 'catalog' && !cachedVersions?.length) {
        void hydrateYoutubeVersionsForTrack(track);
      }
      return;
    }

    resolveAndPlayFullStream(track, cachedVersions, {
      queue: queueContext?.queue || [track],
      queueIndex: queueContext?.queueIndex ?? 0,
      queueLabel: queueContext?.queueLabel,
      playNonce: nextNonce,
    });
  };

  const handlePlayCatalogTrack = async (
    catalogTrack: DiscoverCatalogTrack,
    queueContext?: QueueContextArg
  ) => {
    const nextNonce = queueContext?.playNonce ?? ++playNonceCounterRef.current;
    const buf = await renderGrooveBuffer(catalogTrack.grooveStyle, catalogTrack.bpm, 4);
    const wavBlob = audioBufferToWavBlob(buf);
    if (catalogBlobUrlRef.current) {
      URL.revokeObjectURL(catalogBlobUrlRef.current);
    }
    const blobUrl = URL.createObjectURL(wavBlob);
    catalogBlobUrlRef.current = blobUrl;

    const syntheticTrack: GlobalSearchTrack = {
      id: catalogTrack.id,
      title: catalogTrack.title,
      artist: catalogTrack.artist,
      album: `${catalogTrack.genre} · ${catalogTrack.bpm} BPM`,
      genre: catalogTrack.genre,
      durationSec: Math.round(buf.duration),
      coverUrl: catalogTrack.coverUrl,
      previewUrl: blobUrl,
      source: 'catalog',
      score: 100,
    };

    const defaultCatalogQueue: GlobalSearchTrack[] = DISCOVER_CATALOG_TRACKS.map((c) => ({
      id: c.id,
      title: c.title,
      artist: c.artist,
      album: `${c.genre} · ${c.bpm} BPM`,
      genre: c.genre,
      durationSec: 16,
      coverUrl: c.coverUrl,
      previewUrl: c.id === catalogTrack.id ? blobUrl : '',
      source: 'catalog',
      score: 100,
    }));
    const defaultIndex = DISCOVER_CATALOG_TRACKS.findIndex((c) => c.id === catalogTrack.id);

    setPersistentPlayer({
      track: syntheticTrack,
      mode: 'preview',
      youtubeVersions: [],
      activeYoutubeVideoId: null,
      loadingFullStream: false,
      queue: queueContext?.queue || defaultCatalogQueue,
      queueIndex: queueContext?.queueIndex ?? (defaultIndex >= 0 ? defaultIndex : 0),
      queueLabel: queueContext?.queueLabel || 'Creator Releases',
      playNonce: nextNonce,
    });
  };

  const playQueueTrackAtIndex = (nextIndex: number) => {
    const current = persistentPlayerRef.current;
    if (!current?.queue || nextIndex < 0 || nextIndex >= current.queue.length) return;
    const target = current.queue[nextIndex];
    const nextNonce = ++playNonceCounterRef.current;
    const queueCtx: QueueContextArg = {
      queue: current.queue,
      queueIndex: nextIndex,
      queueLabel: current.queueLabel,
      playNonce: nextNonce,
    };

    if (target.source === 'catalog') {
      const cat = DISCOVER_CATALOG_TRACKS.find((c) => c.id === target.id);
      if (cat) {
        handlePlayCatalogTrack(cat, queueCtx);
        return;
      }
    }

    handlePlayDiscoverTrack(
      target,
      current.queueLabel === 'Offline Library' ? 'full' : current.mode,
      undefined,
      queueCtx
    );
  };

  const handleNextTrack = (isAutoAdvance = false) => {
    const current = persistentPlayerRef.current;
    if (!current) return;
    const queue = current.queue || [];
    const currentIndex = current.queueIndex ?? 0;
    const activeRepeat = repeatModeRef.current;
    const isShuffle = shuffleOnRef.current;

    if (isAutoAdvance && activeRepeat === 'one') {
      const replayNonce = ++playNonceCounterRef.current;
      setPersistentPlayer((prev) => (prev ? { ...prev, playNonce: replayNonce } : prev));
      return;
    }

    if (queue.length === 0) return;

    if (queue.length === 1) {
      if (activeRepeat === 'all' || activeRepeat === 'one') {
        const replayNonce = ++playNonceCounterRef.current;
        setPersistentPlayer((prev) => (prev ? { ...prev, playNonce: replayNonce } : prev));
      }
      return;
    }

    let nextIdx: number | null = null;
    if (isShuffle) {
      const candidates = queue
        .map((_, idx) => idx)
        .filter((idx) => idx !== currentIndex);
      if (candidates.length > 0) {
        nextIdx = candidates[Math.floor(Math.random() * candidates.length)];
      }
    } else if (currentIndex + 1 < queue.length) {
      nextIdx = currentIndex + 1;
    } else if (activeRepeat === 'all') {
      nextIdx = 0;
    }

    if (nextIdx !== null) {
      playQueueTrackAtIndex(nextIdx);
    }
  };

  const handlePreviousTrack = () => {
    const current = persistentPlayerRef.current;
    if (!current?.queue || current.queue.length === 0) return;
    const currentIndex = current.queueIndex ?? 0;
    if (currentIndex > 0) {
      playQueueTrackAtIndex(currentIndex - 1);
    } else if (repeatModeRef.current === 'all') {
      playQueueTrackAtIndex(current.queue.length - 1);
    } else {
      const replayNonce = ++playNonceCounterRef.current;
      setPersistentPlayer((prev) => (prev ? { ...prev, playNonce: replayNonce } : prev));
    }
  };

  const handleTapTempo = () => {
    const now = performance.now();
    const prevTaps = tapTimestampsRef.current;
    const isFreshSequence = prevTaps.length > 0 && now - prevTaps[prevTaps.length - 1] > 2000;
    const nextTaps = isFreshSequence ? [now] : [...prevTaps, now].slice(-4);
    tapTimestampsRef.current = nextTaps;
    setTapCount(nextTaps.length);

    if (nextTaps.length >= 2) {
      const totalElapsedMs = nextTaps[nextTaps.length - 1] - nextTaps[0];
      const avgIntervalMs = totalElapsedMs / (nextTaps.length - 1);
      if (avgIntervalMs > 0) {
        const computedBpm = Math.round(60000 / avgIntervalMs);
        const clampedBpm = Math.max(40, Math.min(240, computedBpm));
        setStudioBpm(clampedBpm);
      }
    }

    setTapFlash(true);
    window.setTimeout(() => setTapFlash(false), 110);

    if (tapResetTimerRef.current) {
      window.clearTimeout(tapResetTimerRef.current);
    }
    tapResetTimerRef.current = window.setTimeout(() => {
      tapTimestampsRef.current = [];
      setTapCount(0);
    }, 2200);
  };

  useEffect(() => {
    return () => {
      if (tapResetTimerRef.current) {
        window.clearTimeout(tapResetTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!metronomeOn) {
      setMetronomeBeat(0);
      setMetronomePulse(false);
      return;
    }
    if (!isWebAudioSupported()) {
      setMetronomeOn(false);
      return;
    }

    let ctx: AudioContext;
    let masterDest: AudioNode;
    try {
      ctx = getAudioContext();
      masterDest = getStudioMasterNode(ctx);
    } catch {
      setMetronomeOn(false);
      return;
    }
    const { beatsPerMeasure, subdivisionFactor } = BEAT_SIGNATURE_CONFIG[beatSignature];
    let nextNoteTime = ctx.currentTime + 0.04;
    let beatIndex = 0;
    const lookaheadMs = 25;
    const scheduleAheadSec = 0.1;
    const uiTimers: number[] = [];

    const scheduler = window.setInterval(() => {
      const currentBpm = Math.max(40, Math.min(240, studioBpmRef.current || 112));
      const secondsPerBeat = (60 / currentBpm) * subdivisionFactor;

      while (nextNoteTime < ctx.currentTime + scheduleAheadSec) {
        const beatInBar = beatIndex % beatsPerMeasure;
        const isFirstBeat = beatInBar === 0;
        triggerMetronomeClick(ctx, masterDest, nextNoteTime, isFirstBeat, 0.55);

        const delayMs = Math.max(0, (nextNoteTime - ctx.currentTime) * 1000);
        const capturedBeat = beatInBar + 1;
        const pulseMs = Math.min(130, Math.max(55, Math.round(secondsPerBeat * 320)));
        const tId = window.setTimeout(() => {
          setMetronomeBeat(capturedBeat);
          setMetronomePulse(true);
          const offId = window.setTimeout(() => {
            setMetronomePulse(false);
          }, pulseMs);
          uiTimers.push(offId);
        }, delayMs);
        uiTimers.push(tId);

        nextNoteTime += secondsPerBeat;
        beatIndex += 1;
      }
    }, lookaheadMs);

    return () => {
      window.clearInterval(scheduler);
      uiTimers.forEach((id) => window.clearTimeout(id));
    };
  }, [metronomeOn, beatSignature]);

  const refreshProfileData = async (uid: string) => {
    try {
      const [prof, priv] = await Promise.all([getCreatorProfile(uid), getPrivateInfo(uid)]);
      setProfile(prof ?? getLocalProfileBackup(uid));
      setPrivateInfo(priv);
    } catch {
      const fallback = getLocalProfileBackup(uid);
      if (fallback) setProfile(fallback);
    }
  };

  useEffect(() => {
    let authEpoch = 0;
    const unsubAuth = onAuthStateChanged(auth, async (currentUser) => {
      const epoch = ++authEpoch;
      if (currentUser) {
        try {
          if (typeof navigator === 'undefined' || navigator.onLine) {
            await currentUser.getIdToken();
          }
        } catch {
          // Proceed cleanly in offline-first mode if token refresh is unavailable
        }
        if (epoch !== authEpoch) return;
        setUser(currentUser);
        setAuthReady(true);
        refreshProfileData(currentUser.uid);
        void safeApiFetch('/api/auth/passkey/status');
        void recordUserAuthEvent(currentUser, {
          browserName: deviceProfile.browserName,
          deviceCategory: deviceProfile.deviceCategory,
        });
      } else {
        setUser(null);
        setAuthReady(true);
        setProfile(null);
        setPrivateInfo(null);
        setProjects([]);
        setCampaigns([]);
        setCreators([]);
        setLiveSocialStories([]);
        setMySodaSupports([]);
        setPadAssignments([]);
        setPadSampleBuffers({});
      }
    });
    return () => {
      authEpoch += 1;
      unsubAuth();
    };
  }, []);

  useEffect(() => {
    preloadRecaptchaScript();
    void checkBackendAvailability();

    // Sync localStorage and sessionStorage OAuth state on mount
    try {
      const localPending = localStorage.getItem('sounddeck_oauth_pending');
      const sessionPending = sessionStorage.getItem('sounddeck_oauth_pending');
      if (localPending === 'true' && !sessionPending) {
        sessionStorage.setItem('sounddeck_oauth_pending', 'true');
      } else if (sessionPending === 'true' && !localPending) {
        localStorage.setItem('sounddeck_oauth_pending', 'true');
        if (!localStorage.getItem('sounddeck_oauth_timestamp')) {
          localStorage.setItem('sounddeck_oauth_timestamp', String(Date.now()));
        }
      }
    } catch {}

    void resolveGoogleRedirectSignIn().then((redirectUser) => {
      if (redirectUser) {
        refreshProfileData(redirectUser.uid);
        void recordUserAuthEvent(redirectUser, {
          forceIncrement: true,
          eventKind: 'login',
          browserName: deviceProfile.browserName,
          deviceCategory: deviceProfile.deviceCategory,
        });
      }
    });
  }, []);

  // Global Ctrl+K / Cmd+K Command Palette shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Auto-connect if launched via online wireless pairing QR/link (?pair=SDXXXX)
  // or resume instant app install (?autoinstall=1)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);

    if (params.get('autoinstall') === '1') {
      setSplashVisible(false);
      setAutoInstallRequested(true);
      deviceProfile.unlockDeveloperMode();
      setDeviceInstallerView('about');
      setDeviceInstallerOpen(true);
      void cacheStudioOfflineAssets();
    }

    const tabParam = params.get('tab')?.trim().toLowerCase();
    const spaceParam = params.get('space')?.trim();
    const profileParam = params.get('profile')?.trim();
    const handleParam = params.get('handle')?.trim();
    const campaignParam = params.get('campaign')?.trim();
    const trackParam = params.get('track')?.trim();
    const shareTitle = params.get('title')?.trim();
    const shareText = params.get('text')?.trim();
    const shareUrl = params.get('url')?.trim();

    if (trackParam) {
      setActiveTrackTitle(trackParam.slice(0, 120));
    }
    if (spaceParam) {
      setInitialSocialSpaceId(spaceParam.slice(0, 128));
      setActiveTab('social');
      setSplashVisible(false);
    } else if (profileParam || handleParam) {
      setInitialSocialProfileQuery((handleParam || profileParam || '').slice(0, 80));
      setActiveTab('social');
      setSplashVisible(false);
    } else if (shareTitle || shareText || shareUrl) {
      setIncomingSharePayload({
        title: shareTitle?.slice(0, 120),
        text: shareText?.slice(0, 400),
        url: shareUrl?.slice(0, 300),
      });
      setActiveTab('social');
      setSplashVisible(false);
    } else if (campaignParam) {
      setSharedCampaignId(campaignParam);
      setActiveTab('social');
      setSplashVisible(false);
    } else if (
      tabParam === 'social' ||
      tabParam === 'creation' ||
      tabParam === 'daw' ||
      tabParam === 'vdj' ||
      tabParam === 'discover' ||
      tabParam === 'offline'
    ) {
      setActiveTab(tabParam);
    }

    const studioLinkIpParam = params.get('studioLink')?.trim();
    const studioLinkModeParam = params.get('mode')?.trim().toLowerCase();
    if (studioLinkIpParam && isValidIpv4(studioLinkIpParam)) {
      setStudioLinkModalOpen(true);
      setSplashVisible(false);
      if (studioLinkModeParam === 'broadcast') {
        void studioLink.startBroadcast(studioLinkIpParam);
      } else {
        void studioLink.scanForAddress(studioLinkIpParam, true);
      }
    }

    const pairParam = params.get('pair')?.trim().toUpperCase();
    if (!pairParam) return;

    setIncomingPairCode(pairParam);
    setDeviceInstallerView('about');
    setDeviceInstallerOpen(true);

    void safeApiFetch(`/api/device-pair/${encodeURIComponent(pairParam)}/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: deviceProfile.deviceCategory,
        osName: deviceProfile.osName,
        browserName: deviceProfile.browserName,
        viewport: deviceProfile.viewportLabel,
      }),
    });
  }, []);

  useEffect(() => {
    if (
      !autoInstallRequested ||
      !pwaInstall.isInstallable ||
      pwaInstall.isInstalled ||
      autoInstallAttemptedRef.current
    ) {
      return;
    }
    autoInstallAttemptedRef.current = true;
    void pwaInstall.install();
  }, [autoInstallRequested, pwaInstall.isInstallable, pwaInstall.isInstalled]);

  useEffect(() => {
    setSeenSocialStoryIds(readSeenStoryIdsMap(user?.uid));
  }, [user?.uid]);

  useEffect(() => {
    if (!authReady || !user) return;
    const unsubProj = subscribeUserProjects(user.uid, setProjects);
    const unsubCamp = subscribeUserCampaigns(user.uid, setCampaigns);
    const unsubCreators = subscribePublicCreators(setCreators);
    const unsubSoda = subscribeMySodaSupports(user.uid, setMySodaSupports);
    const unsubPads = subscribeUserPadAssignments(user.uid, setPadAssignments);
    const unsubStories = subscribeSoundDeckStories(setLiveSocialStories);
    return () => {
      unsubProj();
      unsubCamp();
      unsubCreators();
      unsubSoda();
      unsubPads();
      unsubStories();
    };
  }, [authReady, user]);

  const handleMarkSocialStorySeen = useCallback(
    (storyId: string) => {
      setSeenSocialStoryIds((prev) => {
        if (prev[storyId]) return prev;
        const next = { ...prev, [storyId]: true };
        writeSeenStoryIdsMap(user?.uid, next);
        return next;
      });
    },
    [user?.uid]
  );

  const unseenSocialStatusesCount = useMemo(() => {
    const now = Date.now();
    const activeStories = liveSocialStories.filter((s) => s.expiresAtMs > now);
    return activeStories.filter(
      (s) => (!user?.uid || s.authorId !== user.uid) && !seenSocialStoryIds[s.id]
    ).length;
  }, [liveSocialStories, user?.uid, seenSocialStoryIds]);

  const handleOpenSocialUnseenStatus = useCallback(() => {
    setActiveTab('social');
    setSocialStoryOpenRequest({ mode: 'unseen', nonce: Date.now() });
  }, []);

  // Hydrate AudioBuffers whenever Firestore padAssignments sync
  useEffect(() => {
    if (padAssignments.length === 0 || !isWebAudioSupported()) return;
    let cancelled = false;
    async function hydrateBuffers() {
      const nextMap: Partial<Record<DrumPadId, AudioBuffer>> = {};
      let ctx: AudioContext;
      try {
        ctx = getAudioContext();
      } catch {
        return;
      }
      await Promise.all(
        padAssignments.map(async (item) => {
          try {
            if (item.sourceType === 'custom_audio' && item.audioBase64) {
              nextMap[item.padId as DrumPadId] = await decodeBase64WavToBuffer(ctx, item.audioBase64);
            } else {
              nextMap[item.padId as DrumPadId] = await renderDiscoverSampleSlice(
                item.grooveStyle,
                item.bpm,
                item.sliceStartSec,
                item.sliceDurationSec
              );
            }
          } catch {
            // Skip malformed buffer without crashing hydration
          }
        })
      );
      if (!cancelled) {
        setPadSampleBuffers(nextMap);
      }
    }
    hydrateBuffers();
    return () => {
      cancelled = true;
    };
  }, [padAssignments]);

  const handleAssignSampleToPad = async (params: {
    padId: DrumPadId;
    sampleName: string;
    sourceType: 'catalog' | 'custom_audio';
    sourceTrackId: string;
    grooveStyle: GlobalGrooveStyle;
    bpm: number;
    sliceStartSec: number;
    sliceDurationSec: number;
    rawBuffer?: AudioBuffer;
  }): Promise<{ savedToCloud: boolean }> => {
    let hydratedBuffer: AudioBuffer;
    let audioBase64: string | undefined;

    if (params.sourceType === 'custom_audio' && params.rawBuffer) {
      hydratedBuffer = await sliceAudioBuffer(
        params.rawBuffer,
        params.sliceStartSec,
        params.sliceDurationSec
      );
      audioBase64 = await encodeAudioBufferSliceToBase64Wav(
        params.rawBuffer,
        params.sliceStartSec,
        Math.min(1.8, params.sliceDurationSec)
      );
    } else {
      hydratedBuffer = await renderDiscoverSampleSlice(
        params.grooveStyle,
        params.bpm,
        params.sliceStartSec,
        params.sliceDurationSec
      );
    }

    // Snap incoming sample buffer to project BPM and time signature grid
    hydratedBuffer = await snapAudioBufferToGrid(hydratedBuffer, params.bpm || 112, '4/4', 1);

    setPadSampleBuffers((prev) => ({ ...prev, [params.padId]: hydratedBuffer }));

    if (user) {
      await savePadSampleAssignment(user.uid, {
        padId: params.padId,
        sampleName: params.sampleName,
        sourceType: params.sourceType,
        sourceTrackId: params.sourceTrackId,
        grooveStyle: params.grooveStyle,
        bpm: params.bpm,
        sliceStartSec: params.sliceStartSec,
        sliceDurationSec: params.sliceDurationSec,
        audioBase64,
      });
      return { savedToCloud: true };
    }

    // Session-local assignment when signed out
    setPadAssignments((prev) => {
      const filtered = prev.filter((a) => a.padId !== params.padId);
      return [
        {
          id: `local_${params.padId}`,
          ownerId: 'local',
          padId: params.padId,
          sampleName: params.sampleName,
          sourceType: params.sourceType,
          sourceTrackId: params.sourceTrackId,
          grooveStyle: params.grooveStyle,
          bpm: params.bpm,
          sliceStartSec: params.sliceStartSec,
          sliceDurationSec: params.sliceDurationSec,
          audioBase64,
        },
        ...filtered,
      ];
    });
    return { savedToCloud: false };
  };

  const handleRemovePadAssignment = async (padId: DrumPadId) => {
    setPadSampleBuffers((prev) => {
      const copy = { ...prev };
      delete copy[padId];
      return copy;
    });
    if (user) {
      await removePadSampleAssignment(user.uid, padId);
    } else {
      setPadAssignments((prev) => prev.filter((a) => a.padId !== padId));
    }
  };

  const openSodaSupport = (
    recipient?: {
      handle: string;
      name: string;
      role: 'artist' | 'creator' | 'dj' | 'owner';
    },
    initialTab: SupportHubTab = 'buymesoda'
  ) => {
    if (recipient) {
      setSodaRecipient(recipient);
    } else {
      setSodaRecipient({
        handle: 'sounddeck-owner',
        name: 'Webapp Owner',
        role: 'owner',
      });
    }
    setSodaModalTab(initialTab);
    setSodaModalOpen(true);
  };

  const openDeviceInstaller = (
    initialView: 'about' | 'android' | 'wireless' | 'adaptive' = 'about'
  ) => {
    setDeviceInstallerView(initialView);
    setDeviceInstallerOpen(true);
  };

  const handleDownloadOfflinePackage = async () => {
    markAppInstalledAndDownloaded();
    triggerAppLauncherDownload(deviceProfile.deviceCategory);
    await cacheStudioOfflineAssets();
    setDownloadedNotice(
      `SoundDeck Studio installed for ${deviceProfile.deviceCategory} with offline cache ready.`
    );
  };

  const ActiveDeviceIcon =
    deviceProfile.deviceCategory === 'phone'
      ? Smartphone
      : deviceProfile.deviceCategory === 'tablet'
      ? Tablet
      : deviceProfile.deviceCategory === 'laptop'
      ? Laptop
      : Monitor;

  const isAdminUser = isStudioAdminUser(user);

  useEffect(() => {
    if (activeTab === 'admin' && !isAdminUser) {
      setActiveTab('creation');
    }
  }, [activeTab, isAdminUser]);

  const visibleTabs: { id: TabId; label: string }[] = isAdminUser
    ? [...TABS, { id: 'admin', label: 'Admin' }]
    : TABS;

  const mobileTabs: { id: TabId; shortLabel: string; icon: typeof Music }[] = [
    { id: 'social', shortLabel: 'Social', icon: Users },
    { id: 'creation', shortLabel: 'Create', icon: Music },
    { id: 'daw', shortLabel: 'DAW', icon: SlidersHorizontal },
    { id: 'vdj', shortLabel: 'DJ', icon: Disc3 },
    { id: 'discover', shortLabel: 'Discover', icon: Compass },
    { id: 'offline', shortLabel: 'Offline', icon: HardDrive },
  ];

  const visibleMobileTabs = isAdminUser
    ? [...mobileTabs, { id: 'admin' as TabId, shortLabel: 'Admin', icon: ShieldCheck }]
    : mobileTabs;

  return (
    <>
      {splashVisible && (
        <StudioSplashScreen onComplete={() => setSplashVisible(false)} />
      )}
      <div
        data-device-class={deviceProfile.deviceCategory}
        data-device-layout={deviceProfile.layoutMode}
        className="min-h-dvh w-full max-w-full overflow-x-clip bg-[#0B0D10] text-slate-100 flex flex-col pt-[env(safe-area-inset-top)]"
      >
      {isMobileAppLayout ? (
        /* PHONE & TABLET: Native Mobile App Compact Top App Bar (48px sticky header) */
        <header className="sticky top-0 z-30 h-12 w-full bg-[#0B0D10]/95 backdrop-blur-md border-b border-[#232833]">
          <div className="h-full max-w-5xl mx-auto px-2.5 sm:px-5 flex items-center justify-between gap-1.5 sm:gap-2 min-w-0">
            <div className="flex items-center gap-2 min-h-[44px] shrink-0">
              <MonthlyBrandIcon
                size="sm"
                monthIndex={previewMonthIndex}
                interactive
                onClick={() => setMonthlyIconModalOpen(true)}
              />
              <a
                href="#music-page"
                onClick={(e) => {
                  e.preventDefault();
                  setActiveTab('creation');
                }}
                className="font-display text-base font-bold tracking-tight text-slate-100 hover:text-cyan-300 transition-colors whitespace-nowrap"
              >
                <span>SoundDeck</span>
              </a>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {unseenSocialStatusesCount > 0 && (
                <button
                  type="button"
                  onClick={handleOpenSocialUnseenStatus}
                  aria-label={`${unseenSocialStatusesCount} new 24h statuses on SoundDeck Social`}
                  title={`${unseenSocialStatusesCount} new 24h statuses`}
                  className="min-h-[40px] px-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/45 text-emerald-300 text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 duration-100 whitespace-nowrap shrink-0 tabular-nums"
                >
                  <span
                    className="w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-emerald-400/35 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{unseenSocialStatusesCount}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setCommandPaletteOpen(true)}
                aria-label="Open Studio Quick Commands"
                className="min-h-[40px] min-w-[40px] px-2 rounded-xl bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-slate-300 flex items-center justify-center transition-all active:scale-95 duration-100"
              >
                <Search className="w-4 h-4 text-amber-400" />
              </button>
              <button
                type="button"
                onClick={() => setMetronomeOn((prev) => !prev)}
                aria-pressed={metronomeOn}
                aria-label={`Toggle metronome at ${studioBpm} BPM`}
                className={`min-h-[40px] px-2.5 rounded-xl border text-xs font-mono font-semibold flex items-center gap-1.5 transition-all active:scale-95 duration-100 tabular-nums ${
                  metronomeOn
                    ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                    : 'bg-[#13161B] border-[#232833] text-slate-300'
                }`}
              >
                <Clock4 className="w-3.5 h-3.5 text-amber-400" />
                <span>{studioBpm}</span>
              </button>

              {/* Compact Mobile/Tablet Master Volume (up to 300%) + Output Device Selector */}
              <AudioOutputControl
                masterGain={masterGain}
                onChangeMasterGain={setMasterGain}
                onToggleMute={handleToggleMuteMaster}
                compact
              />

              <DeviceBatteryIndicator />
              <PerformanceMonitorWidget onNotify={(msg) => console.log(msg)} />

              <button
                type="button"
                onClick={() => setStudioLinkModalOpen(true)}
                aria-label={
                  studioLink.hasPersistentBadge
                    ? `Studio Link ${studioLink.connectionState === 'connected' ? 'connected' : 'reconnecting'} to ${studioLink.targetIp}`
                    : 'Open WebRTC LAN Network Discovery'
                }
                title={
                  studioLink.hasPersistentBadge
                    ? `Studio Link · ${studioLink.targetIp}`
                    : 'WebRTC Studio Link (192.168.1.100)'
                }
                className={`min-h-[40px] px-2.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-all active:scale-95 duration-100 whitespace-nowrap shrink-0 ${
                  studioLink.hasPersistentBadge
                    ? studioLink.connectionState === 'connected'
                      ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-500/45 text-amber-300'
                    : 'bg-[#13161B] hover:bg-[#1B2028] border-[#232833] text-slate-200'
                }`}
              >
                {studioLink.hasPersistentBadge && (
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      studioLink.connectionState === 'connected' ? 'bg-emerald-400' : 'bg-amber-400'
                    }`}
                  />
                )}
                <Link2 className="w-3.5 h-3.5 text-current shrink-0" />
                <span>{studioLink.hasPersistentBadge ? 'Studio Link' : 'LAN'}</span>
              </button>

              <button
                type="button"
                onClick={() => openDeviceInstaller('about')}
                aria-label="Open wireless device installer and layout settings"
                className="min-h-[40px] px-2.5 rounded-xl bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-all active:scale-95 duration-100 whitespace-nowrap"
              >
                <ActiveDeviceIcon className="w-3.5 h-3.5 text-amber-400" />
                <span className="capitalize">
                  {pwaInstall.isInstalled ? deviceProfile.deviceCategory : 'Install'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setTutorialOpen(true)}
                aria-label="Open Studio Guided Tutorial"
                title="App Tutorial"
                className="min-h-[40px] min-w-[40px] px-2 rounded-xl bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-slate-300 flex items-center justify-center transition-all active:scale-95 duration-100"
              >
                <HelpCircle className="w-4 h-4 text-amber-400" />
              </button>

              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                aria-label={user || passkeySession ? 'Studio Profile' : 'Sign In'}
                className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-95 duration-100"
              >
                {profile?.avatarUrl ? (
                  <img
                    src={profile.avatarUrl}
                    alt={profile.displayName || 'Profile'}
                    className="w-5 h-5 rounded-full object-cover border border-slate-950/30"
                  />
                ) : (
                  <UserCircle2 className="w-4 h-4" />
                )}
                {deviceProfile.deviceCategory === 'tablet' && (
                  <span className="whitespace-nowrap">
                    {user
                      ? profile?.displayName || 'Profile'
                      : passkeySession
                      ? `${passkeySession.displayName} (Passkey)`
                      : 'Sign In'}
                  </span>
                )}
              </button>
            </div>
          </div>
        </header>
      ) : (
        /* DESKTOP & LAPTOP: Full 3-Zone Top Bar Contract (Preserved as-is) */
        <header className="sticky top-0 z-30 bg-[#0B0D10]/95 backdrop-blur-md border-b border-[#232833]">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 xl:gap-8">
            {/* Zone 1: Brand logo & wordmark with monthly edition preview */}
            <div className="flex items-center gap-2.5 shrink-0">
              <MonthlyBrandIcon
                size="sm"
                monthIndex={previewMonthIndex}
                showBadge={true}
                interactive
                onClick={() => setMonthlyIconModalOpen(true)}
              />
              <a
                href="#music-page"
                onClick={(e) => {
                  e.preventDefault();
                  setActiveTab('creation');
                }}
                className="font-display text-lg font-bold tracking-tight text-slate-100 hover:text-cyan-300 whitespace-nowrap shrink-0 transition-colors"
              >
                <span>SoundDeck Studio</span>
              </a>
            </div>

            {/* Zone 2: Concise single-line workspace tabs */}
            <nav className="hidden lg:flex items-center gap-4 xl:gap-6" aria-label="Music studio workspaces">
              {visibleTabs.map((tab) => {
                const isActive = activeTab === tab.id;
                const hasUnseenStatuses = tab.id === 'social' && unseenSocialStatusesCount > 0;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    aria-label={
                      hasUnseenStatuses
                        ? `${tab.label} (${unseenSocialStatusesCount} new statuses)`
                        : tab.label
                    }
                    className={`py-5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                      isActive
                        ? 'border-amber-500 text-amber-400'
                        : 'border-transparent text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {hasUnseenStatuses && (
                      <span
                        title={`${unseenSocialStatusesCount} new 24h creator statuses`}
                        className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-emerald-400 tabular-nums"
                      >
                        <span
                          aria-hidden="true"
                          className="w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-emerald-400/30"
                        />
                        {unseenSocialStatusesCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Zone 3: Global Metronome + Beat Signature + Tap Tempo + Primary Account CTA */}
            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center rounded-lg border border-[#232833] bg-[#13161B] shrink-0">
                <button
                  type="button"
                  onClick={() => setMetronomeOn((prev) => !prev)}
                  aria-pressed={metronomeOn}
                  aria-label={`Toggle global metronome at ${studioBpm} BPM in ${beatSignature}`}
                  className={`px-2.5 sm:px-3 py-2 rounded-l-lg text-xs font-medium border flex items-center gap-1.5 transition-all duration-100 ease-out motion-reduce:transform-none whitespace-nowrap shrink-0 tabular-nums ${
                    metronomeOn
                      ? metronomePulse
                        ? metronomeBeat === 1
                          ? 'scale-110 bg-amber-500/30 border-amber-300 text-amber-100 shadow-[0_0_16px_rgba(245,158,11,0.38)]'
                          : 'scale-105 bg-amber-500/25 border-amber-400 text-amber-200 shadow-[0_0_10px_rgba(245,158,11,0.22)]'
                        : 'scale-100 bg-amber-500/15 border-amber-500/50 text-amber-300'
                      : 'scale-100 bg-[#13161B] hover:bg-[#1B2028] border-transparent text-slate-300'
                  }`}
                >
                  <Clock4
                    className={`w-3.5 h-3.5 transition-transform duration-100 ${
                      metronomeOn
                        ? metronomePulse
                          ? 'text-amber-200 scale-115'
                          : 'text-amber-400 scale-100'
                        : 'text-slate-400 scale-100'
                    }`}
                  />
                  <span>
                    {metronomeOn
                      ? `Click ${metronomeBeat || 1}/${BEAT_SIGNATURE_CONFIG[beatSignature].beatsPerMeasure}`
                      : 'Click'}
                  </span>
                  <span className="font-mono text-[11px] opacity-80">{studioBpm} BPM</span>
                </button>

                <select
                  value={beatSignature}
                  onChange={(e) => setBeatSignature(e.target.value as BeatSignature)}
                  aria-label="Beat signature"
                  title="Change metronome beat signature"
                  className="px-2 py-2 bg-[#0F1217] hover:bg-[#1B2028] border-l border-[#232833] text-[11px] font-mono font-semibold text-amber-300 focus:outline-none focus:bg-[#1B2028] cursor-pointer shrink-0 tabular-nums"
                >
                  {(Object.keys(BEAT_SIGNATURE_CONFIG) as BeatSignature[]).map((sig) => (
                    <option key={sig} value={sig} className="bg-[#13161B] text-slate-100">
                      {sig}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={handleTapTempo}
                  aria-label="Tap tempo to set studio BPM from last 4 clicks"
                  title="Tap at a steady pace to set BPM from the last 4 clicks"
                  className={`px-2.5 py-2 rounded-r-lg border-l border-[#232833] text-[11px] font-mono font-semibold transition-all duration-100 whitespace-nowrap shrink-0 tabular-nums ${
                    tapFlash
                      ? 'bg-amber-500 text-slate-950 scale-95'
                      : tapCount > 0
                      ? 'bg-[#1B2028] text-amber-300 hover:bg-[#252B36]'
                      : 'bg-[#0F1217] text-slate-400 hover:text-slate-100 hover:bg-[#1B2028]'
                  }`}
                >
                  {tapCount > 0 ? `Tap ${tapCount}/4` : 'Tap'}
                </button>
              </div>

              {/* Global Master Volume (up to 300%) + Bluetooth/Wired Speaker Output Selector */}
              <AudioOutputControl
                masterGain={masterGain}
                onChangeMasterGain={setMasterGain}
                onToggleMute={handleToggleMuteMaster}
              />

              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                {profile?.avatarUrl ? (
                  <img
                    src={profile.avatarUrl}
                    alt={profile.displayName || 'Profile'}
                    className="w-5 h-5 rounded-full object-cover border border-slate-950/30"
                  />
                ) : (
                  <UserCircle2 className="w-4 h-4" />
                )}
                <span>
                  {user
                    ? profile?.displayName || user.displayName || 'Studio Profile'
                    : passkeySession
                    ? `${passkeySession.displayName} · Passkey`
                    : 'Register / Sign In'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setTutorialOpen(true)}
                title="Open App Guided Tutorial"
                aria-label="Open App Guided Tutorial"
                className="px-2.5 py-2 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-300 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <HelpCircle className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden xl:inline text-[11px] font-medium">Tour</span>
              </button>

              <div
                className="flex items-center rounded-lg border border-[#232833] bg-[#13161B] shrink-0"
                role="group"
                aria-label="Interface zoom controls"
              >
                <button
                  type="button"
                  onClick={handleZoomOut}
                  disabled={uiZoom <= MIN_UI_ZOOM}
                  title={`Zoom Out (${Math.max(MIN_UI_ZOOM, uiZoom - UI_ZOOM_STEP)}%)`}
                  aria-label="Zoom out interface"
                  className="px-2 py-2 rounded-l-lg text-slate-300 hover:text-amber-300 hover:bg-[#1B2028] disabled:opacity-40 transition-colors"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleResetZoom}
                  title={
                    uiZoom === DEFAULT_UI_ZOOM
                      ? `Current zoom ${uiZoom}% (Default)`
                      : `Reset zoom to ${DEFAULT_UI_ZOOM}% default`
                  }
                  aria-label={`Interface zoom ${uiZoom} percent. Click to reset to ${DEFAULT_UI_ZOOM} percent`}
                  className={`px-2 py-2 border-x border-[#232833] text-[11px] font-mono font-semibold tabular-nums transition-colors whitespace-nowrap ${
                    uiZoom === DEFAULT_UI_ZOOM
                      ? 'text-slate-300 hover:text-amber-300'
                      : 'text-amber-300 bg-amber-500/10 hover:bg-amber-500/20'
                  }`}
                >
                  {uiZoom}%
                </button>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  disabled={uiZoom >= MAX_UI_ZOOM}
                  title={`Zoom In (${Math.min(MAX_UI_ZOOM, uiZoom + UI_ZOOM_STEP)}%)`}
                  aria-label="Zoom in interface"
                  className="px-2 py-2 rounded-r-lg text-slate-300 hover:text-amber-300 hover:bg-[#1B2028] disabled:opacity-40 transition-colors"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setCommandPaletteOpen(true)}
                title="Open Quick Command Palette (Ctrl+K)"
                aria-label="Open Quick Command Palette"
                className="px-2.5 py-2 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-300 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Search className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden xl:inline font-mono text-[11px] text-slate-400">⌘K</span>
              </button>

              <button
                type="button"
                onClick={() => setStudioLinkModalOpen(true)}
                aria-label={
                  studioLink.hasPersistentBadge
                    ? `Studio Link ${studioLink.connectionState === 'connected' ? 'connected' : 'reconnecting'} to ${studioLink.targetIp}`
                    : 'Open WebRTC Network Discovery'
                }
                title={
                  studioLink.hasPersistentBadge
                    ? `Studio Link · ${studioLink.targetIp}`
                    : 'Connect local studio address (192.168.1.100) via WebRTC'
                }
                className={`px-2.5 py-2 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  studioLink.hasPersistentBadge
                    ? studioLink.connectionState === 'connected'
                      ? 'bg-emerald-500/15 hover:bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                      : 'bg-amber-500/15 hover:bg-amber-500/20 border-amber-500/45 text-amber-300'
                    : 'bg-[#13161B] hover:bg-[#1B2028] border-[#232833] text-slate-300'
                }`}
              >
                {studioLink.hasPersistentBadge && (
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      studioLink.connectionState === 'connected' ? 'bg-emerald-400' : 'bg-amber-400'
                    }`}
                  />
                )}
                <Link2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {studioLink.hasPersistentBadge
                    ? `Studio Link · ${studioLink.targetIp}`
                    : 'Studio Link'}
                </span>
              </button>

              <PWAInstallButton
                deviceProfile={deviceProfile}
                onOpenInstaller={() => openDeviceInstaller('about')}
              />
            </div>
          </div>

          {/* Narrow desktop fallback tab bar */}
          <nav
            className="lg:hidden flex items-center gap-2 px-4 py-2 border-t border-[#232833] overflow-x-auto"
            aria-label="Compact desktop navigation"
          >
            {visibleTabs.map((tab) => {
              const hasUnseenStatuses = tab.id === 'social' && unseenSocialStatusesCount > 0;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors flex items-center gap-1.5 ${
                    activeTab === tab.id
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-100 bg-[#13161B]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {hasUnseenStatuses && (
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-mono font-semibold tabular-nums ${
                        activeTab === tab.id ? 'text-slate-950' : 'text-emerald-400'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`w-1.5 h-1.5 rounded-full ${
                          activeTab === tab.id ? 'bg-slate-950' : 'bg-emerald-400'
                        }`}
                      />
                      {unseenSocialStatusesCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </header>
      )}

      {/* Main Music Page Workspace */}
      <main
        id="music-page"
        className={`flex-1 w-full max-w-full min-w-0 mx-auto ${
          isMobileAppLayout
            ? deviceProfile.deviceCategory === 'phone'
              ? 'px-3 pt-3 pb-24 space-y-3.5'
              : 'max-w-5xl px-5 pt-4 pb-24 space-y-5'
            : 'max-w-[1440px] px-4 sm:px-6 py-6 space-y-6'
        }`}
      >
        <PWAInstallBanner
          deviceProfile={deviceProfile}
          onOpenInstaller={(v) => openDeviceInstaller(v || 'about')}
        />

        {/* Dedicated Android Native Install Bridge Banner (Kotlin SDK & WebAPK) */}
        {deviceProfile.osName.toLowerCase().includes('android') && !deviceProfile.isStandalone && (
          <AndroidInstallBridge
            deviceProfile={deviceProfile}
            canTriggerNativeInstall={pwaInstall.isInstallable}
            installing={pwaInstall.installing}
            onNativeInstall={pwaInstall.install}
            onOpenInstallerModal={(v) => openDeviceInstaller(v || 'android')}
            variant="banner"
          />
        )}

        {isMobileAppLayout ? (
          /* PHONE & TABLET: Touch-First Mobile App Hero Card */
          <section className="rounded-2xl overflow-hidden border border-[#232833] bg-[#13161B] w-full min-w-0">
            <div
              className={
                deviceProfile.deviceCategory === 'tablet'
                  ? 'grid grid-cols-12 items-stretch min-w-0'
                  : 'flex flex-col min-w-0'
              }
            >
              <div
                className={
                  deviceProfile.deviceCategory === 'tablet'
                    ? 'col-span-7 p-5 flex flex-col justify-between space-y-4 min-w-0'
                    : 'p-4 space-y-3.5 min-w-0'
                }
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-amber-400">
                    <span className="truncate">
                      {deviceProfile.deviceCategory === 'tablet'
                        ? 'TABLET APP STUDIO'
                        : 'MOBILE APP STUDIO'}{' '}
                      · {studioBpm} BPM
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div
                        className="flex items-center rounded bg-[#0B0D10] border border-[#232833]"
                        role="group"
                        aria-label="Mobile interface zoom controls"
                      >
                        <button
                          type="button"
                          onClick={handleZoomOut}
                          disabled={uiZoom <= MIN_UI_ZOOM}
                          aria-label="Zoom out"
                          className="px-2 py-1 text-slate-300 hover:text-amber-300 disabled:opacity-40"
                        >
                          <ZoomOut className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={handleResetZoom}
                          aria-label={`Reset zoom to ${DEFAULT_UI_ZOOM}%`}
                          className="px-1.5 py-1 border-x border-[#232833] text-[10px] font-mono tabular-nums text-amber-300"
                        >
                          {uiZoom}%
                        </button>
                        <button
                          type="button"
                          onClick={handleZoomIn}
                          disabled={uiZoom >= MAX_UI_ZOOM}
                          aria-label="Zoom in"
                          className="px-2 py-1 text-slate-300 hover:text-amber-300 disabled:opacity-40"
                        >
                          <ZoomIn className="w-3 h-3" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={handleTapTempo}
                        className="px-2 py-1 rounded bg-[#0B0D10] border border-[#232833] text-amber-300 shrink-0"
                      >
                        {tapCount > 0 ? `Tap ${tapCount}/4` : 'Tap BPM'}
                      </button>
                    </div>
                  </div>
                  <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-100 leading-tight">
                    {activeTrackTitle}
                  </h1>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => openSodaSupport()}
                    className="min-h-[44px] px-3 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <CupSoda className="w-4 h-4 shrink-0" />
                    <span>BuymeSoda</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('vdj')}
                    className="min-h-[44px] px-3 py-2.5 rounded-xl bg-[#1B2028] hover:bg-[#252B36] text-slate-100 text-xs font-medium border border-[#2A313E] flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Disc3 className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>DJ Console</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('creation')}
                    className="min-h-[44px] px-3 py-2.5 rounded-xl bg-[#0B0D10] hover:bg-[#1B2028] text-slate-200 text-xs font-medium border border-[#232833] flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Music className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>Beat Pads</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStage3DOpen(true)}
                    className="min-h-[44px] px-3 py-2.5 rounded-xl bg-[#1B2028] hover:bg-[#252B36] text-amber-300 text-xs font-semibold border border-amber-500/40 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Box className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>3D Stage</span>
                  </button>
                </div>
              </div>

              {deviceProfile.deviceCategory === 'tablet' && (
                <div className="col-span-5 relative min-h-[180px] bg-[#0B0D10]">
                  <img
                    src={HERO_IMG}
                    alt="SoundDeck Studio mastering console"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover absolute inset-0"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-r from-[#13161B] via-[#13161B]/35 to-transparent" />
                </div>
              )}
            </div>
          </section>
        ) : (
          /* DESKTOP & LAPTOP: Full Studio Hero & BuymeSoda Support Strip (Preserved as-is) */
          <section className="relative rounded-xl overflow-hidden border border-[#232833] bg-[#13161B]">
            <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
              <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between space-y-5">
                <div className="space-y-2">
                  <div className="text-xs font-mono text-amber-400">
                    {profile?.role ? `${profile.role.toUpperCase()} WORKSPACE` : 'MUSIC PAGE'} · 5 INTEGRATED STUDIOS
                  </div>
                  <h1 className="font-display text-2xl sm:text-4xl font-bold text-slate-100 leading-tight max-w-xl">
                    Produce, Remix, Spin, and Share Your Sound
                  </h1>
                  <p className="text-sm text-slate-400 max-w-xl leading-relaxed">
                    Built for artists, content creators, and DJs — craft AI lyrics and beats, mix in the DAW and Virtual DJ booth, connect Social Hub &amp; Discover, and support creators via BuymeSoda.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => openSodaSupport()}
                    className="px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <CupSoda className="w-4 h-4" />
                    <span>Support on BuymeSoda</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('vdj')}
                    className="px-4 py-2.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] text-slate-100 text-xs font-medium border border-[#2A313E] flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <Disc3 className="w-4 h-4 text-amber-400" />
                    <span>Open DJ Console</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('creation')}
                    className="px-4 py-2.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] text-slate-300 text-xs font-medium border border-[#232833] flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <Music className="w-4 h-4 text-amber-400" />
                    <span>AI Lyrics &amp; Beat Pads</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStage3DOpen(true)}
                    className="px-4 py-2.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] text-amber-300 text-xs font-semibold border border-amber-500/40 flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <Box className="w-4 h-4 text-amber-400" />
                    <span>3D Mastering Stage</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openDeviceInstaller('wireless')}
                    className="px-4 py-2.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] text-slate-200 text-xs font-medium border border-[#232833] flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <ActiveDeviceIcon className="w-4 h-4 text-amber-400" />
                    <span>Wireless App Install</span>
                  </button>
                </div>
              </div>

              <div className="lg:col-span-5 relative min-h-[220px] bg-[#0B0D10]">
                <img
                  src={HERO_IMG}
                  alt="SoundDeck Studio mastering console"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover lg:absolute lg:inset-0"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
                <div className="absolute inset-0 bg-gradient-to-r from-[#13161B] via-[#13161B]/35 to-transparent lg:block hidden" />
                <div className="absolute inset-0 bg-gradient-to-t from-[#13161B] via-transparent to-transparent lg:hidden" />
              </div>
            </div>
          </section>
        )}

        {/* Active Workspace Tab Viewport */}
        <section aria-live="polite">
          <Suspense
            fallback={
              <div className="rounded-xl bg-[#13161B] border border-[#232833] p-6 sm:p-8 max-w-xl mx-auto">
                <MusicNotesLoadingBar
                  progress={72}
                  label="Loading studio workspace..."
                  size="sm"
                />
              </div>
            }
          >
            {activeTab === 'social' && (
              <SocialHubTab
                user={user}
                profile={profile}
                privateInfo={privateInfo}
                campaigns={campaigns}
                projects={projects}
                creators={creators}
                activeTrackTitle={activeTrackTitle}
                studioBpm={studioBpm}
                externalLiveStories={liveSocialStories}
                seenStoryIds={seenSocialStoryIds}
                onMarkStorySeen={handleMarkSocialStorySeen}
                storyOpenRequest={socialStoryOpenRequest}
                onOpenAuth={() => setAuthModalOpen(true)}
                onPrivateInfoSaved={() => user && refreshProfileData(user.uid)}
                onSupportCreator={(recipientName) =>
                  openSodaSupport(
                    recipientName
                      ? {
                          handle: recipientName,
                          name: recipientName,
                          role: profile?.role || 'creator',
                        }
                      : undefined
                  )
                }
                highlightedCampaignId={sharedCampaignId}
                incomingSharePayload={incomingSharePayload}
                onClearIncomingShare={() => setIncomingSharePayload(null)}
                initialSpaceId={initialSocialSpaceId}
                initialProfileQuery={initialSocialProfileQuery}
                onStartCall={(target, callType) => void socialCall.startCall(target, callType)}
              />
            )}

            {activeTab === 'creation' && (
              <MusicCreationTab
                user={user}
                artistName={profile?.displayName || user?.displayName || undefined}
                projects={projects}
                padAssignments={padAssignments}
                padSampleBuffers={padSampleBuffers}
                discoverCustomSamples={discoverCustomSamples}
                onAssignSampleToPad={handleAssignSampleToPad}
                onRemovePadAssignment={handleRemovePadAssignment}
                onOpenAuth={() => setAuthModalOpen(true)}
                onActiveTrackChange={handleActiveTrackChange}
                initialBpm={studioBpm}
                onBpmChange={handleStudioBpmChange}
                onOpen3DStage={() => setStage3DOpen(true)}
                padAdsrs={padAdsrs}
                padGroups={padGroups}
                onOpenAdsrModal={() => setAdsrModalOpen(true)}
              />
            )}

            {activeTab === 'daw' && (
              <DawTab initialBpm={studioBpm} initialBeatSignature={beatSignature} />
            )}

            {activeTab === 'vdj' && (
              <VirtualDjTab userRole={profile?.role} userEmail={user?.email ?? undefined} />
            )}

            {activeTab === 'discover' && (
              <DiscoverTab
                user={user}
                padAssignments={padAssignments}
                persistentPlayer={persistentPlayer}
                studioBpm={studioBpm}
                onBpmChange={handleStudioBpmChange}
                onEnableContinuousLoop={() =>
                  setRepeatMode((prev) => (prev === 'off' ? 'all' : prev))
                }
                onPlayGlobalTrack={handlePlayDiscoverTrack}
                onPlayCatalogTrack={handlePlayCatalogTrack}
                onAssignSampleToPad={handleAssignSampleToPad}
                onRegisterCustomSample={(sample) =>
                  setDiscoverCustomSamples((prev) => [
                    sample,
                    ...prev.filter((s) => s.id !== sample.id),
                  ])
                }
                onNavigateToCreation={() => setActiveTab('creation')}
                onOpenOfflineLibrary={() => setActiveTab('offline')}
                onOpenAuth={() => setAuthModalOpen(true)}
                onSupportCreator={(recipient) => openSodaSupport(recipient)}
                currentTime={playerCurrentTime}
                duration={playerDuration}
                isPlaying={playerIsPlaying}
                onSeekToTime={(timeSec) => setSeekRequest({ timeSec, nonce: Date.now() })}
                karaokeMode={karaokeMode}
                onToggleKaraoke={() => setKaraokeMode((v) => !v)}
                onShareTrackToSocial={(trackMeta) => {
                  const studioWorkspaceUrl =
                    trackMeta.workspaceUrl ||
                    buildStudioActionUrl(getShareableAppUrl(), {
                      tab: 'creation',
                      track: trackMeta.title,
                      artist: trackMeta.artist,
                    });
                  setActiveTrackTitle(trackMeta.title);
                  setIncomingSharePayload({
                    title:
                      trackMeta.headline ||
                      `Now Spinning: ${trackMeta.title} — ${trackMeta.artist}`,
                    text:
                      trackMeta.formattedPost ||
                      `${trackMeta.title} by ${trackMeta.artist}${trackMeta.genre ? ` · ${trackMeta.genre}` : ''}${trackMeta.bpm ? ` · ${trackMeta.bpm} BPM` : ''}\nOpen in SoundDeck Studio Workspace: ${studioWorkspaceUrl}`,
                    url: studioWorkspaceUrl,
                    trackTitle: trackMeta.title,
                    sourceLabel: 'Discover Tab',
                  });
                  if (trackMeta.navigateToSocial !== false) {
                    setActiveTab('social');
                  }
                }}
              />
            )}

            {activeTab === 'offline' && (
              <OfflineLibraryTab
                persistentPlayer={persistentPlayer}
                onPlayOfflineQueue={(queue, startIndex) =>
                  handlePlayDiscoverTrack(queue[startIndex], 'full', undefined, {
                    queue,
                    queueIndex: startIndex,
                    queueLabel: 'Offline Library',
                  })
                }
                onAssignSampleToPad={handleAssignSampleToPad}
                onNavigateToDiscover={() => setActiveTab('discover')}
                onNavigateToCreation={() => setActiveTab('creation')}
              />
            )}

            {activeTab === 'admin' && isAdminUser && (
              <AdminTab user={user} onOpenSocialHub={() => setActiveTab('social')} />
            )}
          </Suspense>
        </section>

        {/* Global AI Assistant Chatbox synced live with Studio AI Assistant */}
        <GlobalAiChatBox
          activeTab={activeTab === 'admin' ? 'social' : activeTab}
          bpm={studioBpm}
          beatSignature={beatSignature}
          activeTrackTitle={activeTrackTitle}
          projectCount={projects.length}
          creatorName={profile?.displayName || user?.displayName || undefined}
          creatorRole={profile?.role}
          nowPlayingTitle={persistentPlayer?.track?.title}
          onApplyBpm={handleStudioBpmChange}
          onNavigateTab={(tab) => setActiveTab(tab)}
        />

        {/* BuymeSoda & M-Pesa Community & Owner Support Ledger */}
        <section className="rounded-xl bg-[#13161B] border border-[#232833] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2 flex-wrap">
              <CupSoda className="w-4 h-4 text-amber-400" />
              <span>BuymeSoda &amp; M-Pesa Creator &amp; Webapp Owner Support</span>
            </h3>
            <p className="text-xs text-slate-400">
              {mySodaSupports.length > 0
                ? `You have logged ${mySodaSupports.length} support pledge${mySodaSupports.length > 1 ? 's' : ''} in SoundDeck Studio via BuymeSoda & M-Pesa.`
                : 'Tip your favorite artists, content creators, DJs, or support the webapp owner via BuymeSoda or instant Safaricom M-Pesa STK Push.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {creators.slice(0, 2).map((c) =>
              c.buyMeSodaHandle ? (
                <button
                  key={c.uid}
                  type="button"
                  onClick={() =>
                    openSodaSupport({
                      handle: c.buyMeSodaHandle!,
                      name: c.displayName,
                      role: c.role,
                    })
                  }
                  className="px-3.5 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] text-slate-200 text-xs border border-[#232833] transition-colors whitespace-nowrap"
                >
                  Tip {c.displayName}
                </button>
              ) : null
            )}
            <button
              type="button"
              onClick={() => openSodaSupport(undefined, 'mpesa')}
              className="px-4 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-semibold border border-emerald-500/40 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>M-Pesa Support Hub</span>
            </button>
            <button
              type="button"
              onClick={() => openSodaSupport(undefined, 'buymesoda')}
              className="px-4 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-xs font-semibold border border-amber-500/40 transition-colors whitespace-nowrap"
            >
              Buy Owner a Soda
            </button>
          </div>
        </section>
      </main>

      {!isMobileAppLayout && (
        <footer
          className={`border-t border-[#232833] bg-[#0B0D10] mt-10 ${
            persistentPlayer ? 'pb-24' : ''
          }`}
        >
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
            <div className="flex items-center gap-3">
              <span>SoundDeck Studio · Built for Artists, Content Creators, and DJs</span>
              <button
                type="button"
                onClick={() => setMonthlyIconModalOpen(true)}
                className="text-cyan-400 hover:text-cyan-300 hover:underline transition-colors flex items-center gap-1 font-medium cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                <span>Monthly Icon ({getCurrentMonthlyEditionInfo().badgeLabel})</span>
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => openDeviceInstaller('adaptive')}
                className="hover:text-amber-400 transition-colors"
              >
                Device Layout ({deviceProfile.deviceCategory})
              </button>
              <button
                type="button"
                onClick={() => openSodaSupport(undefined, 'buymesoda')}
                className="hover:text-amber-400 transition-colors"
              >
                BuymeSoda Support
              </button>
              <button
                type="button"
                onClick={() => openSodaSupport(undefined, 'mpesa')}
                className="hover:text-emerald-400 transition-colors"
              >
                M-Pesa Support Hub
              </button>
              <a
                href="https://www.audacityteam.org/"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-slate-300 transition-colors"
              >
                Audacity
              </a>
              <a
                href="https://www.virtualdj.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-slate-300 transition-colors"
              >
                VirtualDJ
              </a>
            </div>
          </div>
        </footer>
      )}

      {/* PHONE & TABLET: Fixed Bottom Native App Tab Bar (Compact 56px Thumb Zone) */}
      {isMobileAppLayout && (
        <nav
          className="fixed bottom-0 left-0 right-0 z-40 h-14 w-full max-w-full overflow-x-hidden pb-[env(safe-area-inset-bottom)] bg-[#0B0D10]/95 backdrop-blur-md border-t border-[#232833]"
          aria-label="Mobile app bottom navigation"
        >
          <div
            className={`grid ${
              visibleMobileTabs.length === 7 ? 'grid-cols-7' : 'grid-cols-6'
            } h-full max-w-2xl mx-auto min-w-0`}
          >
            {visibleMobileTabs.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const hasUnseenStatuses = item.id === 'social' && unseenSocialStatusesCount > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={
                    hasUnseenStatuses
                      ? `${item.shortLabel} (${unseenSocialStatusesCount} new statuses)`
                      : item.shortLabel
                  }
                  className={`relative min-h-[44px] flex flex-col items-center justify-center gap-1 transition-all active:scale-95 duration-100 ${
                    isActive ? 'text-amber-400' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-amber-400"
                    />
                  )}
                  <div className="relative">
                    <Icon className="w-5 h-5" />
                    {hasUnseenStatuses && (
                      <span
                        aria-hidden="true"
                        className="absolute -top-0.5 -right-1 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0B0D10]"
                      />
                    )}
                  </div>
                  <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">
                    {item.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        user={user}
        passkeySession={passkeySession}
        onPasskeySessionChange={setPasskeySession}
        profile={profile}
        privateInfo={privateInfo}
        onProfileSaved={() => user && refreshProfileData(user.uid)}
        onOpenTutorial={() => setTutorialOpen(true)}
      />

      <StudioTutorialTour
        isOpen={tutorialOpen}
        onClose={handleCloseTutorial}
        onNavigateTab={(tab) => setActiveTab(tab)}
        onOpenAuth={() => setAuthModalOpen(true)}
      />

      <BuyMeSodaModal
        isOpen={sodaModalOpen}
        onClose={() => setSodaModalOpen(false)}
        user={user}
        creators={creators}
        initialRecipient={sodaRecipient}
        initialTab={sodaModalTab}
        onOpenAuth={() => {
          setSodaModalOpen(false);
          setAuthModalOpen(true);
        }}
      />

      <DeviceInstallerModal
        isOpen={deviceInstallerOpen}
        onClose={() => setDeviceInstallerOpen(false)}
        deviceProfile={deviceProfile}
        canTriggerNativeInstall={pwaInstall.isInstallable}
        installing={pwaInstall.installing}
        isIOS={pwaInstall.isIOS}
        isInIframe={pwaInstall.isInIframe}
        onNativeInstall={pwaInstall.install}
        onDownloadAppShortcut={handleDownloadOfflinePackage}
        downloadedNotice={downloadedNotice}
        initialPairCode={incomingPairCode}
        initialView={deviceInstallerView}
        autoInstallRequested={autoInstallRequested}
      />

      <StudioLinkModal
        isOpen={studioLinkModalOpen}
        onClose={() => setStudioLinkModalOpen(false)}
        targetIp={studioLink.targetIp}
        onTargetIpChange={studioLink.setTargetIp}
        isTargetIpValid={studioLink.isTargetIpValid}
        isWebRtcSupported={studioLink.isWebRtcSupported}
        role={studioLink.role}
        connectionState={studioLink.connectionState}
        handshakeStage={studioLink.handshakeStage}
        signalingTransport={studioLink.signalingTransport}
        discoveredPeers={studioLink.discoveredPeers}
        iceSummary={studioLink.iceSummary}
        directProbe={studioLink.directProbe}
        connectedPeerLabel={studioLink.connectedPeerLabel}
        connectionMode={studioLink.connectionMode}
        persistedLink={studioLink.persistedLink}
        rttMs={studioLink.rttMs}
        lastSyncMessage={studioLink.lastSyncMessage}
        errorMessage={studioLink.errorMessage}
        studioBpm={studioBpm}
        activeTrackTitle={activeTrackTitle}
        onStartBroadcast={studioLink.startBroadcast}
        onScanForAddress={studioLink.scanForAddress}
        onConnectToPeer={studioLink.connectToPeer}
        onConnectLoopback={studioLink.connectLoopbackHandshake}
        onSendPing={studioLink.sendPing}
        onSyncStudioState={studioLink.syncStudioStateOverLink}
        onDisconnect={studioLink.disconnect}
      />

      <PadAdsrsModal
        isOpen={adsrModalOpen}
        onClose={() => setAdsrModalOpen(false)}
        padAdsrs={padAdsrs}
        onUpdatePadAdsr={handleUpdatePadAdsr}
        padGroups={padGroups}
        onUpdatePadGroupAdsr={handleUpdatePadGroupAdsr}
        onUpdatePadGroups={handleUpdatePadGroups}
        onNotify={() => {}}
      />

      {stage3DOpen && (
        <Suspense fallback={null}>
          <StudioStage3D
            isOpen={stage3DOpen}
            onClose={() => setStage3DOpen(false)}
            activeTrackTitle={activeTrackTitle}
            bpm={studioBpm}
          />
        </Suspense>
      )}

      <PersistentAudioPlayer
        playerState={persistentPlayer}
        activeTab={activeTab}
        repeatMode={repeatMode}
        shuffleOn={shuffleOn}
        isMobileAppLayout={isMobileAppLayout}
        karaokeMode={karaokeMode}
        onSwitchMode={(nextMode) => {
          if (!persistentPlayer) return;
          handlePlayDiscoverTrack(
            persistentPlayer.track,
            nextMode,
            persistentPlayer.youtubeVersions,
            persistentPlayer.queue
              ? {
                  queue: persistentPlayer.queue,
                  queueIndex: persistentPlayer.queueIndex ?? 0,
                  queueLabel: persistentPlayer.queueLabel,
                }
              : undefined
          );
        }}
        onSwitchStreamProvider={(provider) =>
          setPersistentPlayer((prev) =>
            prev ? { ...prev, activeStreamProvider: provider } : prev
          )
        }
        onSelectYoutubeVersion={(videoId) =>
          setPersistentPlayer((prev) =>
            prev ? { ...prev, activeYoutubeVideoId: videoId, activeStreamProvider: 'youtube' } : prev
          )
        }
        seekRequest={seekRequest}
        onToggleRepeat={() =>
          setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'))
        }
        onToggleShuffle={() => setShuffleOn((prev) => !prev)}
        onPrevious={handlePreviousTrack}
        onNext={() => handleNextTrack(false)}
        onEnded={() => handleNextTrack(true)}
        onSelectQueueIndex={(idx) => playQueueTrackAtIndex(idx)}
        onOpenDiscover={() => setActiveTab('discover')}
        onClose={() => setPersistentPlayer(null)}
        onTimeUpdate={handlePlayerTimeUpdate}
      />

      <StudioChatBot
        activeTab={activeTab === 'admin' ? 'social' : activeTab}
        bpm={studioBpm}
        beatSignature={beatSignature}
        activeTrackTitle={activeTrackTitle}
        projectCount={projects.length}
        creatorName={profile?.displayName || user?.displayName || undefined}
        creatorRole={profile?.role}
        nowPlayingTitle={persistentPlayer?.track?.title}
        onApplyBpm={handleStudioBpmChange}
        onNavigateTab={(tab) => setActiveTab(tab)}
        hidden={stage3DOpen}
        hasFloatingPlayer={Boolean(persistentPlayer)}
        isMobileAppLayout={isMobileAppLayout}
      />
      <StudioCommandPalette
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        activeTab={activeTab}
        studioBpm={studioBpm}
        metronomeOn={metronomeOn}
        isAdmin={isAdminUser}
        onSelectTab={(tab) => setActiveTab(tab)}
        onSetBpm={(nextBpm) => setStudioBpm(nextBpm)}
        onToggleMetronome={() => setMetronomeOn((prev) => !prev)}
        onOpenStage3D={() => setStage3DOpen(true)}
        onOpenInstaller={() => openDeviceInstaller('about')}
        onOpenAuth={() => setAuthModalOpen(true)}
        onOpenTutorial={() => setTutorialOpen(true)}
        uiZoom={uiZoom}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onResetZoom={handleResetZoom}
      />
      <OfflineIndicator isMobileAppLayout={isMobileAppLayout} />
      {zenithUpgradeNotice && (
        <ZenithUpgradeModal
          notice={zenithUpgradeNotice}
          onDismiss={() => setZenithUpgradeNotice(null)}
        />
      )}
      <MonthlyIconShowcaseModal
        isOpen={monthlyIconModalOpen}
        onClose={() => setMonthlyIconModalOpen(false)}
        activePreviewMonth={previewMonthIndex}
        onSelectPreviewMonth={setPreviewMonthIndex}
      />
      <SoundDeckCallModal
        activeCall={socialCall.activeCall}
        incomingCall={socialCall.incomingCall}
        callPhase={socialCall.callPhase}
        endedReason={socialCall.endedReason}
        localStream={socialCall.localStream}
        remoteStream={socialCall.remoteStream}
        micMuted={socialCall.micMuted}
        cameraOff={socialCall.cameraOff}
        facingMode={socialCall.facingMode}
        callDurationSec={socialCall.callDurationSec}
        callError={socialCall.callError}
        remoteParticipant={socialCall.remoteParticipant}
        remoteMuted={socialCall.remoteMuted}
        remoteCameraOff={socialCall.remoteCameraOff}
        masterGain={masterGain}
        onChangeMasterGain={setMasterGain}
        onAcceptIncoming={socialCall.acceptIncomingCall}
        onDeclineIncoming={socialCall.declineIncomingCall}
        onEndCall={socialCall.endActiveCall}
        onToggleMic={socialCall.toggleMic}
        onToggleCamera={socialCall.toggleCamera}
        onSwitchCamera={socialCall.switchCameraFacing}
        onClearError={socialCall.clearCallError}
      />
      </div>
    </>
  );
}
