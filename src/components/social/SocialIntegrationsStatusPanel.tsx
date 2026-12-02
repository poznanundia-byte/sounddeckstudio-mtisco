import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Disc3,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Instagram,
  KeyRound,
  Lock,
  MessageCircle,
  Music2,
  RefreshCw,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Youtube,
} from 'lucide-react';
import {
  auth,
  deleteOAuthVaultCredential,
  saveOAuthVaultCredential,
  type CreatorPrivateInfo,
  type CreatorProfile,
  type SocialAppLinkRecord,
  type SocialSyncConfig,
} from '../../firebase';
import { copyTextSafely } from '../../assets/studioAssets';
import {
  OAUTH_PLATFORM_LIST,
  OAUTH_UPDATED_EVENT,
  clearOAuthVaultSession,
  computeRecordStatus,
  fetchOAuthSyncedMetadata,
  fetchServerOAuthStatus,
  formatTokenTtl,
  isTrustedOAuthOrigin,
  loadLastSyncedMetadataMap,
  loadStoredOAuthRecords,
  loadStoredPublicClientIds,
  openOAuthProviderPopup,
  platformToVaultSuite,
  refreshOrGetOAuthReauth,
  removePendingSealedVaultEnvelope,
  saveLastSyncedMetadata,
  savePendingSealedVaultEnvelope,
  savePublicOAuthClientId,
  saveStoredOAuthRecord,
  sealOAuthCredentialsForVault,
  type OAuthAuthMode,
  type OAuthClientIdSource,
  type OAuthSecretRequirementStatus,
  type OAuthSocialPlatform,
  type OAuthTokenStatus,
  type RefreshOAuthResult,
  type SocialOAuthIntegrationStatus,
  type StoredOAuthTokenRecord,
  type SyncedOAuthMetadataPayload,
} from '../../utils/socialOAuthClient';
import {
  logOAuthEvent,
  verifyClientOAuthState,
} from '../../utils/socialOAuthLogger';

interface SocialIntegrationsStatusPanelProps {
  profile?: CreatorProfile | null;
  privateInfo: CreatorPrivateInfo | null;
  socialSyncConfig: SocialSyncConfig;
  socialAppLinks: SocialAppLinkRecord[];
  onNotify?: (msg: string) => void;
  onOpenSocialSync: () => void;
  onMetadataSynced?: (
    platform: OAuthSocialPlatform,
    data: SyncedOAuthMetadataPayload
  ) => Promise<void> | void;
}

interface MergedIntegrationRow {
  platform: OAuthSocialPlatform;
  label: string;
  providerName: string;
  handleOrTarget: string;
  hasActiveIntegration: boolean;
  configured: boolean;
  hasClientSecret: boolean;
  hasApiKey: boolean;
  apiKeyHint?: string;
  clientIdSource: OAuthClientIdSource;
  savedPublicClientId?: string;
  authMode?: OAuthAuthMode;
  requiredSecrets: OAuthSecretRequirementStatus[];
  missingEnvVars: string[];
  redirectUri: string;
  devRedirectUri: string;
  sharedRedirectUri: string;
  developerPortalUrl: string;
  scopes: string[];
  tokenStatus: OAuthTokenStatus;
  connectedAt: number | null;
  expiresAt: number | null;
  lastRefreshedAt: number | null;
  hasRefreshToken: boolean;
}

const PLATFORM_META: Record<
  OAuthSocialPlatform,
  {
    label: string;
    providerName: string;
    accentText: string;
    defaultScopes: string[];
    defaultMissingEnv: string[];
    developerPortalUrl: string;
  }
> = {
  instagram: {
    label: 'Instagram',
    providerName: 'Instagram (Meta)',
    accentText: 'text-pink-400',
    defaultScopes: ['instagram_basic', 'instagram_content_publish', 'pages_show_list'],
    defaultMissingEnv: ['META_APP_ID', 'META_APP_SECRET'],
    developerPortalUrl: 'https://developers.facebook.com/apps/',
  },
  x: {
    label: 'X (Twitter)',
    providerName: 'X (Twitter)',
    accentText: 'text-slate-100',
    defaultScopes: ['tweet.read', 'tweet.write', 'users.read', 'offline.access'],
    defaultMissingEnv: ['X_CLIENT_ID', 'X_CLIENT_SECRET'],
    developerPortalUrl: 'https://developer.x.com/en/portal/dashboard',
  },
  tiktok: {
    label: 'TikTok',
    providerName: 'TikTok',
    accentText: 'text-cyan-400',
    defaultScopes: ['user.info.basic', 'video.list', 'video.upload', 'video.publish'],
    defaultMissingEnv: ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'],
    developerPortalUrl: 'https://developers.tiktok.com/apps/',
  },
  youtube: {
    label: 'YouTube',
    providerName: 'YouTube (Google)',
    accentText: 'text-rose-400',
    defaultScopes: ['youtube.readonly', 'youtube.upload', 'youtube.force-ssl'],
    defaultMissingEnv: ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET'],
    developerPortalUrl: 'https://console.cloud.google.com/apis/credentials',
  },
  facebook: {
    label: 'Facebook',
    providerName: 'Facebook (Meta)',
    accentText: 'text-sky-400',
    defaultScopes: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'],
    defaultMissingEnv: ['META_APP_ID', 'META_APP_SECRET'],
    developerPortalUrl: 'https://developers.facebook.com/apps/',
  },
  whatsapp: {
    label: 'WhatsApp',
    providerName: 'WhatsApp Business (Meta)',
    accentText: 'text-emerald-400',
    defaultScopes: ['whatsapp_business_management', 'whatsapp_business_messaging'],
    defaultMissingEnv: ['META_APP_ID', 'META_APP_SECRET'],
    developerPortalUrl: 'https://developers.facebook.com/apps/',
  },
  spotify: {
    label: 'Spotify',
    providerName: 'Spotify',
    accentText: 'text-green-400',
    defaultScopes: ['user-read-private', 'user-top-read', 'user-read-recently-played', 'playlist-read-private'],
    defaultMissingEnv: ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET'],
    developerPortalUrl: 'https://developer.spotify.com/dashboard',
  },
};

function getPublicIdPlaceholder(platform: OAuthSocialPlatform): string {
  switch (platform) {
    case 'spotify':
      return 'Paste Spotify Client ID';
    case 'instagram':
    case 'facebook':
    case 'whatsapp':
      return 'Paste Meta App ID (Facebook, Instagram & WhatsApp)';
    case 'x':
      return 'Paste X OAuth 2.0 Client ID';
    case 'youtube':
      return 'Paste Google / YouTube OAuth Client ID';
    case 'tiktok':
      return 'Paste TikTok Client Key';
  }
}

function getPublicIdHelperCopy(platform: OAuthSocialPlatform): string {
  if (platform === 'spotify' || platform === 'x') {
    return 'Enter Client ID + Client Secret for full authorization_code & refresh_token syncing (encrypted with AES-256-GCM to Firebase), or Client ID alone for PKCE.';
  }
  if (platform === 'tiktok') {
    return 'Enter both TikTok Client Key and Client Secret below — encrypted on the server with AES-256-GCM and stored in Firebase for full OAuth syncing.';
  }
  if (platform === 'youtube') {
    return 'Enter Google Client ID + Client Secret for offline refresh tokens and live channel sync (encrypted with AES-256-GCM).';
  }
  return 'Enter Meta App ID + App Secret once to enable long-lived 60-day OAuth sync across Instagram, Facebook & WhatsApp.';
}

function PlatformIcon({ platform, className }: { platform: OAuthSocialPlatform; className?: string }) {
  switch (platform) {
    case 'instagram':
      return <Instagram className={className} />;
    case 'x':
      return (
        <span className={`font-display font-bold text-sm leading-none inline-flex items-center justify-center ${className || ''}`}>
          𝕏
        </span>
      );
    case 'tiktok':
      return <Music2 className={className} />;
    case 'youtube':
      return <Youtube className={className} />;
    case 'facebook':
      return <Share2 className={className} />;
    case 'whatsapp':
      return <MessageCircle className={className} />;
    case 'spotify':
      return <Disc3 className={className} />;
  }
}

export function SocialIntegrationsStatusPanel({
  profile,
  privateInfo,
  socialSyncConfig,
  socialAppLinks,
  onNotify,
  onOpenSocialSync,
  onMetadataSynced,
}: SocialIntegrationsStatusPanelProps) {
  const [serverStatuses, setServerStatuses] = useState<SocialOAuthIntegrationStatus[] | null>(null);
  const [localRecords, setLocalRecords] = useState<
    Partial<Record<OAuthSocialPlatform, StoredOAuthTokenRecord>>
  >(() => loadStoredOAuthRecords());
  const [localPublicIds, setLocalPublicIds] = useState<
    Partial<Record<OAuthSocialPlatform, string>>
  >(() => loadStoredPublicClientIds());
  const [publicIdDrafts, setPublicIdDrafts] = useState<
    Partial<Record<OAuthSocialPlatform, string>>
  >(() => loadStoredPublicClientIds());
  const [secretDrafts, setSecretDrafts] = useState<
    Partial<Record<OAuthSocialPlatform, string>>
  >({});
  const [apiKeyDrafts, setApiKeyDrafts] = useState<
    Partial<Record<OAuthSocialPlatform, string>>
  >({});
  const [revealSecretFor, setRevealSecretFor] = useState<
    Partial<Record<OAuthSocialPlatform, boolean>>
  >({});
  const [revealApiKeyFor, setRevealApiKeyFor] = useState<
    Partial<Record<OAuthSocialPlatform, boolean>>
  >({});
  const [savingClientIdFor, setSavingClientIdFor] = useState<OAuthSocialPlatform | null>(null);
  const [syncedMetadataMap, setSyncedMetadataMap] = useState<
    Partial<Record<OAuthSocialPlatform, SyncedOAuthMetadataPayload>>
  >(() => loadLastSyncedMetadataMap());
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [refreshingPlatform, setRefreshingPlatform] = useState<OAuthSocialPlatform | null>(null);
  const [syncingMetadataPlatform, setSyncingMetadataPlatform] = useState<OAuthSocialPlatform | null>(null);
  const [reauthQueue, setReauthQueue] = useState<RefreshOAuthResult[]>([]);
  const [highlightedPlatforms, setHighlightedPlatforms] = useState<OAuthSocialPlatform[]>([]);
  const [showReadinessPanel, setShowReadinessPanel] = useState(true);
  const [newlyReadyPlatforms, setNewlyReadyPlatforms] = useState<OAuthSocialPlatform[]>([]);
  const [copiedUriFor, setCopiedUriFor] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const prevConfiguredRef = useRef<Partial<Record<OAuthSocialPlatform, boolean>>>({});
  const syncedLocalIdsOnceRef = useRef(false);
  const readinessSectionRef = useRef<HTMLDivElement | null>(null);

  const loadStatuses = useCallback(
    async (opts?: { notifyNewlyReady?: boolean }): Promise<SocialOAuthIntegrationStatus[] | null> => {
      setLoadingStatus(true);
      setLocalRecords(loadStoredOAuthRecords());
      const storedPublicIds = loadStoredPublicClientIds();
      setLocalPublicIds(storedPublicIds);

      let fetched = await fetchServerOAuthStatus();

      // Re-sync cached browser public Client IDs to the server cookie if needed (e.g. after server restart or cleared cookie)
      if (fetched && !syncedLocalIdsOnceRef.current) {
        syncedLocalIdsOnceRef.current = true;
        const missingOnServer = fetched.filter(
          (item) => item.clientIdSource === 'none' && Boolean(storedPublicIds[item.platform])
        );
        if (missingOnServer.length > 0) {
          const syncedMetaAlready = new Set<string>();
          for (const item of missingOnServer) {
            const isMeta =
              item.platform === 'instagram' ||
              item.platform === 'facebook' ||
              item.platform === 'whatsapp';
            if (isMeta) {
              if (syncedMetaAlready.has('meta')) continue;
              syncedMetaAlready.add('meta');
            }
            const idVal = storedPublicIds[item.platform];
            if (idVal) {
              await savePublicOAuthClientId(item.platform, idVal);
            }
          }
          fetched = (await fetchServerOAuthStatus()) || fetched;
        }
      }

      if (fetched) {
        const newlyReady: OAuthSocialPlatform[] = [];
        for (const item of fetched) {
          const prevConfigured = prevConfiguredRef.current[item.platform];
          if (prevConfigured === false && item.configured) {
            newlyReady.push(item.platform);
          }
          prevConfiguredRef.current[item.platform] = item.configured;
        }
        setServerStatuses(fetched);
        setPublicIdDrafts((prev) => {
          const next = { ...prev };
          for (const item of fetched) {
            if (item.savedPublicClientId && !next[item.platform]) {
              next[item.platform] = item.savedPublicClientId;
            }
          }
          return next;
        });
        // Sync valid server cookie records into local cache
        for (const item of fetched) {
          if (item.connectedAt && item.expiresAt) {
            saveStoredOAuthRecord(item.platform, {
              connectedAt: item.connectedAt,
              expiresAt: item.expiresAt,
              lastRefreshedAt: item.lastRefreshedAt ?? item.connectedAt,
            });
          }
        }
        setLocalRecords(loadStoredOAuthRecords());
        if (newlyReady.length > 0) {
          setNewlyReadyPlatforms((prev) => Array.from(new Set([...prev, ...newlyReady])));
          setHighlightedPlatforms((prev) => prev.filter((p) => !newlyReady.includes(p)));
          if (opts?.notifyNewlyReady) {
            const labels = newlyReady.map((p) => PLATFORM_META[p].label).join(', ');
            onNotify?.(`OAuth Client ID ready for ${labels}. Click Authorize to complete sign-in.`);
          }
        }
      }
      setLoadingStatus(false);
      return fetched;
    },
    [onNotify]
  );

  useEffect(() => {
    void loadStatuses();
  }, [loadStatuses]);

  // Automatically re-check server secrets whenever user returns from AI Studio Secrets or Developer Portal
  useEffect(() => {
    const handleReturnCheck = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadStatuses({ notifyNewlyReady: true });
    };
    window.addEventListener('focus', handleReturnCheck);
    document.addEventListener('visibilitychange', handleReturnCheck);
    return () => {
      window.removeEventListener('focus', handleReturnCheck);
      document.removeEventListener('visibilitychange', handleReturnCheck);
    };
  }, [loadStatuses]);

  useEffect(() => {
    const onOAuthUpdated = () => {
      setLocalRecords(loadStoredOAuthRecords());
      setLocalPublicIds(loadStoredPublicClientIds());
    };
    const onMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      const payload = event.data as {
        type?: string;
        platform?: string;
        ok?: boolean;
        connectedAt?: number;
        expiresAt?: number;
        error?: string;
        errorCode?: string;
        stateReceived?: string;
        stateStatus?: string;
        stateMatched?: boolean | null;
        expectedPlatform?: string | null;
        codePresent?: boolean;
        fragmentUsed?: boolean;
        redirectUri?: string;
        exchangeHttpStatus?: number | null;
        queryKeys?: string[];
        syncedMetadata?: SyncedOAuthMetadataPayload | null;
      } | null;
      if (!payload || typeof payload !== 'object') return;

      if (payload.type === 'SOCIAL_OAUTH_CONNECTED' && payload.platform) {
        const plat = payload.platform.toLowerCase() as OAuthSocialPlatform;
        if (!OAUTH_PLATFORM_LIST.includes(plat)) return;

        const stateCheck = verifyClientOAuthState(
          plat,
          payload.stateReceived,
          payload.stateStatus,
          payload.stateMatched
        );

        if (!stateCheck.stateMatched && stateCheck.mismatchDetail) {
          logOAuthEvent({
            platform: plat,
            stage: 'state_mismatch',
            level: 'warn',
            summary: stateCheck.mismatchDetail,
            errorCode: 'state_mismatch',
            errorDescription: stateCheck.mismatchDetail,
            stateExpected: stateCheck.stateExpected,
            stateReceived: stateCheck.stateReceived,
            stateStatus: stateCheck.stateStatus,
            stateMatched: false,
            codePresent: payload.codePresent ?? true,
            fragmentUsed: payload.fragmentUsed,
            redirectUri: payload.redirectUri,
            exchangeHttpStatus: payload.exchangeHttpStatus,
            queryKeys: payload.queryKeys,
          });
        } else {
          logOAuthEvent({
            platform: plat,
            stage: 'connected',
            level: 'success',
            summary: `OAuth callback succeeded (${
              payload.fragmentUsed ? 'hash fragment' : 'auth code'
            }${stateCheck.stateStatus === 'matched' ? ', state verified' : ''})`,
            stateExpected: stateCheck.stateExpected,
            stateReceived: stateCheck.stateReceived,
            stateStatus: stateCheck.stateStatus,
            stateMatched: stateCheck.stateMatched,
            codePresent: payload.codePresent ?? true,
            fragmentUsed: payload.fragmentUsed,
            redirectUri: payload.redirectUri,
            exchangeHttpStatus: payload.exchangeHttpStatus,
            queryKeys: payload.queryKeys,
          });
        }

        const now = Date.now();
        const nextRec: StoredOAuthTokenRecord = {
          connectedAt: Number(payload.connectedAt) || now,
          lastRefreshedAt: now,
          expiresAt: Number(payload.expiresAt) || now + 7 * 24 * 60 * 60 * 1000,
        };
        setLocalRecords(saveStoredOAuthRecord(plat, nextRec));
        setReauthQueue((prev) => prev.filter((item) => item.platform !== plat));
        setHighlightedPlatforms((prev) => prev.filter((p) => p !== plat));
        setNewlyReadyPlatforms((prev) => prev.filter((p) => p !== plat));
        setStatusError(null);
        void loadStatuses();
        if (payload.syncedMetadata && payload.syncedMetadata.connected) {
          setSyncedMetadataMap(saveLastSyncedMetadata(plat, payload.syncedMetadata));
          void onMetadataSynced?.(plat, payload.syncedMetadata);
        }
        onNotify?.(`${PLATFORM_META[plat].label} OAuth token refreshed & active.`);
      } else if (payload.type === 'SOCIAL_OAUTH_ERROR' && payload.platform) {
        const plat = payload.platform.toLowerCase() as OAuthSocialPlatform;
        const stateCheck = OAUTH_PLATFORM_LIST.includes(plat)
          ? verifyClientOAuthState(
              plat,
              payload.stateReceived,
              payload.stateStatus,
              payload.stateMatched
            )
          : { stateStatus: 'not_checked' as const, stateMatched: false };

        const errText = payload.error || 'Authorization cancelled.';
        if (OAUTH_PLATFORM_LIST.includes(plat)) {
          logOAuthEvent({
            platform: plat,
            stage: 'callback_error',
            level: 'error',
            summary: `${payload.errorCode || 'oauth_error'}: ${errText}`,
            errorCode: payload.errorCode || 'oauth_error',
            errorDescription: stateCheck.mismatchDetail
              ? `${errText} (${stateCheck.mismatchDetail})`
              : errText,
            stateExpected: stateCheck.stateExpected,
            stateReceived: stateCheck.stateReceived,
            stateStatus: stateCheck.stateStatus,
            stateMatched: stateCheck.stateMatched,
            expectedPlatform: payload.expectedPlatform || undefined,
            codePresent: payload.codePresent ?? false,
            fragmentUsed: payload.fragmentUsed,
            redirectUri: payload.redirectUri,
            exchangeHttpStatus: payload.exchangeHttpStatus,
            queryKeys: payload.queryKeys,
          });
        }

        setStatusError(
          `${PLATFORM_META[plat]?.label || plat.toUpperCase()} OAuth failed [${
            payload.errorCode || 'oauth_error'
          }]: ${errText}${
            stateCheck.mismatchDetail ? ` — ${stateCheck.mismatchDetail}` : ''
          }`
        );
      }
    };

    window.addEventListener(OAUTH_UPDATED_EVENT, onOAuthUpdated);
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener(OAUTH_UPDATED_EVENT, onOAuthUpdated);
      window.removeEventListener('message', onMessage);
    };
  }, [loadStatuses, onMetadataSynced, onNotify]);

  const integrations = useMemo<MergedIntegrationRow[]>(() => {
    const serverMap = new Map<OAuthSocialPlatform, SocialOAuthIntegrationStatus>();
    for (const item of serverStatuses || []) {
      serverMap.set(item.platform, item);
    }

    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://sounddeck.studio';

    return OAUTH_PLATFORM_LIST.map((platform) => {
      const meta = PLATFORM_META[platform];
      const serverItem = serverMap.get(platform);
      const localRec = localRecords[platform];

      const linkedApp = socialAppLinks.find(
        (l) => l.enabled && l.platform.toLowerCase() === platform
      );

      let syncEnabled = false;
      let handleOrTarget = '';
      if (platform === 'instagram') {
        syncEnabled = Boolean(socialSyncConfig.instagramEnabled);
        handleOrTarget = privateInfo?.instagramHandle?.trim() || linkedApp?.handleOrUrl || '';
      } else if (platform === 'x') {
        syncEnabled =
          Boolean(linkedApp) ||
          socialSyncConfig.autoPostSyndicateTargets.includes('x');
        handleOrTarget = linkedApp?.handleOrUrl || '';
      } else if (platform === 'tiktok') {
        syncEnabled = Boolean(socialSyncConfig.tiktokEnabled);
        handleOrTarget = privateInfo?.tiktokHandle?.trim() || linkedApp?.handleOrUrl || '';
      } else if (platform === 'youtube') {
        syncEnabled = Boolean(socialSyncConfig.youtubeEnabled);
        handleOrTarget =
          privateInfo?.youtubeChannel?.trim() ||
          socialSyncConfig.youtubeChannel?.trim() ||
          linkedApp?.handleOrUrl ||
          '';
      } else if (platform === 'facebook') {
        syncEnabled = Boolean(socialSyncConfig.facebookEnabled);
        handleOrTarget = privateInfo?.facebookPage?.trim() || linkedApp?.handleOrUrl || '';
      } else if (platform === 'whatsapp') {
        syncEnabled = Boolean(socialSyncConfig.whatsappEnabled);
        handleOrTarget = privateInfo?.whatsappNumber?.trim() || linkedApp?.handleOrUrl || '';
      } else if (platform === 'spotify') {
        syncEnabled = Boolean(profile?.spotifyHandle?.trim() || privateInfo?.spotifyHandle?.trim());
        handleOrTarget =
          profile?.spotifyHandle?.trim() ||
          privateInfo?.spotifyHandle?.trim() ||
          linkedApp?.handleOrUrl ||
          '';
      }

      const hasActiveIntegration = Boolean(syncEnabled || handleOrTarget || linkedApp);

      const mergedRecord: StoredOAuthTokenRecord | null =
        serverItem?.connectedAt && serverItem?.expiresAt
          ? {
              connectedAt: serverItem.connectedAt,
              expiresAt: serverItem.expiresAt,
              lastRefreshedAt: serverItem.lastRefreshedAt ?? serverItem.connectedAt,
            }
          : localRec || null;

      const tokenStatus = computeRecordStatus(mergedRecord, hasActiveIntegration);
      const fallbackActive = `${origin}/api/social/oauth/${platform}/callback`;
      const fallbackDev = `${origin.replace(/^(https?:\/\/)ais-pre-/i, '$1ais-dev-')}/api/social/oauth/${platform}/callback`;
      const fallbackShared = `${origin.replace(/^(https?:\/\/)ais-dev-/i, '$1ais-pre-')}/api/social/oauth/${platform}/callback`;

      const defaultSecrets: OAuthSecretRequirementStatus[] = meta.defaultMissingEnv.map(
        (envName, idx) => ({
          envName,
          configured: Boolean(
            serverItem &&
              !serverItem.missingEnvVars.includes(envName) &&
              serverItem.configured
          ),
          optionalForPublicId: idx === 1 && platform !== 'tiktok',
        })
      );

      const savedPublicClientId =
        serverItem?.savedPublicClientId || localPublicIds[platform] || undefined;
      const clientIdSource: OAuthClientIdSource =
        serverItem?.clientIdSource || (savedPublicClientId ? 'user_client_id' : 'none');

      return {
        platform,
        label: meta.label,
        providerName: serverItem?.providerName || meta.providerName,
        handleOrTarget,
        hasActiveIntegration,
        configured: serverItem
          ? serverItem.configured
          : Boolean(savedPublicClientId && platform !== 'tiktok'),
        hasClientSecret: Boolean(serverItem?.hasClientSecret),
        hasApiKey: Boolean(serverItem?.hasApiKey),
        apiKeyHint: serverItem?.apiKeyHint,
        clientIdSource,
        savedPublicClientId,
        authMode: serverItem?.authMode,
        requiredSecrets:
          serverItem?.requiredSecrets && serverItem.requiredSecrets.length > 0
            ? serverItem.requiredSecrets
            : defaultSecrets,
        missingEnvVars: serverItem?.missingEnvVars || meta.defaultMissingEnv,
        redirectUri: serverItem?.redirectUri || fallbackActive,
        devRedirectUri: serverItem?.devRedirectUri || fallbackDev,
        sharedRedirectUri: serverItem?.sharedRedirectUri || fallbackShared,
        developerPortalUrl: serverItem?.developerPortalUrl || meta.developerPortalUrl,
        scopes: serverItem?.scopes || meta.defaultScopes,
        tokenStatus,
        connectedAt: mergedRecord?.connectedAt ?? null,
        expiresAt: mergedRecord?.expiresAt ?? null,
        lastRefreshedAt: mergedRecord?.lastRefreshedAt ?? null,
        hasRefreshToken: Boolean(serverItem?.hasRefreshToken),
      };
    });
  }, [
    localPublicIds,
    localRecords,
    privateInfo,
    profile?.spotifyHandle,
    serverStatuses,
    socialAppLinks,
    socialSyncConfig,
  ]);

  const counts = useMemo(() => {
    let active = 0;
    let expiringSoon = 0;
    let expired = 0;
    let disconnected = 0;
    for (const item of integrations) {
      if (item.tokenStatus === 'active') active += 1;
      else if (item.tokenStatus === 'expiring_soon') expiringSoon += 1;
      else if (item.tokenStatus === 'expired') expired += 1;
      else disconnected += 1;
    }
    return { active, expiringSoon, expired, disconnected };
  }, [integrations]);

  const handleRefreshSingle = async (platform: OAuthSocialPlatform) => {
    setRefreshingPlatform(platform);
    setStatusError(null);
    try {
      const result = await refreshOrGetOAuthReauth(platform);
      if (result.refreshed && result.expiresAt) {
        setLocalRecords(loadStoredOAuthRecords());
        void loadStatuses();
        onNotify?.(`${PLATFORM_META[platform].label} OAuth token silently refreshed.`);
        return;
      }

      if (result.configured && result.authUrl) {
        const opened = openOAuthProviderPopup(platform, result.authUrl);
        setReauthQueue((prev) => [result, ...prev.filter((i) => i.platform !== platform)]);
        setNewlyReadyPlatforms((prev) => prev.filter((p) => p !== platform));
        if (!opened) {
          setStatusError(
            `Browser blocked the ${PLATFORM_META[platform].label} OAuth popup. Click "Authorize in Popup" below to continue.`
          );
        } else {
          onNotify?.(`Opened ${PLATFORM_META[platform].label} OAuth authorization popup.`);
        }
      } else {
        setShowReadinessPanel(true);
        setHighlightedPlatforms((prev) =>
          prev.includes(platform) ? prev : [platform, ...prev]
        );
        readinessSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        onNotify?.(
          `${PLATFORM_META[platform].label} needs a Public Client ID / App ID below (or server secrets in AI Studio Secrets) before connecting.`
        );
      }
    } finally {
      setRefreshingPlatform(null);
    }
  };

  const handleSyncMetadata = async (platform: OAuthSocialPlatform) => {
    setSyncingMetadataPlatform(platform);
    setStatusError(null);
    try {
      const result = await fetchOAuthSyncedMetadata(platform);
      if (result.connected) {
        setSyncedMetadataMap(saveLastSyncedMetadata(platform, result));
        await onMetadataSynced?.(platform, result);
        const trackCount = result.tracks?.length || 0;
        const postCount = result.sharedContent?.length || 0;
        onNotify?.(
          `Synced ${PLATFORM_META[platform].label} metadata (${trackCount} tracks, ${postCount} shared items) to SoundDeck.`
        );
      } else {
        setStatusError(
          result.warning ||
            `Could not sync ${PLATFORM_META[platform].label} metadata. Connect OAuth first.`
        );
      }
    } finally {
      setSyncingMetadataPlatform(null);
    }
  };

  const handleRefreshAllExpired = async () => {
    setRefreshingAll(true);
    setStatusError(null);
    try {
      const needsRefresh = integrations.filter(
        (item) => item.tokenStatus === 'expired' || item.tokenStatus === 'expiring_soon'
      );
      const targets =
        needsRefresh.length > 0
          ? needsRefresh
          : integrations.filter((item) => item.hasActiveIntegration);

      if (targets.length === 0) {
        onNotify?.('No active social integrations found. Enable a channel in Social Sync first.');
        return;
      }

      const results = await Promise.all(
        targets.map((item) => refreshOrGetOAuthReauth(item.platform))
      );

      let silentCount = 0;
      const popupRequired: RefreshOAuthResult[] = [];
      const needsEnvConfig: RefreshOAuthResult[] = [];

      for (const res of results) {
        if (res.refreshed) {
          silentCount += 1;
        } else if (res.configured && res.authUrl) {
          popupRequired.push(res);
        } else {
          needsEnvConfig.push(res);
        }
      }

      setLocalRecords(loadStoredOAuthRecords());
      if (popupRequired.length > 0) {
        setReauthQueue(popupRequired);
        const first = popupRequired[0];
        if (first.authUrl) {
          const opened = openOAuthProviderPopup(first.platform, first.authUrl);
          if (!opened) {
            setStatusError(
              `Popup blocked for ${PLATFORM_META[first.platform].label}. Use the OAuth Re-Authentication Queue below to authorize each expired connection.`
            );
          }
        }
      } else {
        setReauthQueue([]);
      }

      if (needsEnvConfig.length > 0) {
        setShowReadinessPanel(true);
        setHighlightedPlatforms(needsEnvConfig.map((item) => item.platform));
      } else {
        setHighlightedPlatforms([]);
      }

      if (silentCount > 0) {
        void loadStatuses();
      }

      const parts: string[] = [];
      if (silentCount > 0) parts.push(`${silentCount} refreshed silently`);
      if (popupRequired.length > 0) {
        parts.push(`${popupRequired.length} launched OAuth popup`);
      }
      if (needsEnvConfig.length > 0) {
        parts.push(`${needsEnvConfig.length} waiting for Public Client ID`);
      }
      onNotify?.(`OAuth Sync Check: ${parts.join(', ')}.`);
    } finally {
      setRefreshingAll(false);
    }
  };

  const handleLaunchQueuedPopup = (item: RefreshOAuthResult) => {
    if (!item.authUrl) return;
    setStatusError(null);
    const opened = openOAuthProviderPopup(item.platform, item.authUrl);
    if (!opened) {
      setStatusError(
        `Popup blocked for ${PLATFORM_META[item.platform].label}. Please allow popups for SoundDeck.`
      );
    }
  };

  const handleCopyRedirect = async (key: string, uri: string) => {
    const ok = await copyTextSafely(uri);
    if (ok) {
      setCopiedUriFor(key);
      window.setTimeout(() => setCopiedUriFor(null), 1800);
    }
  };

  const handleCopyAllSetupBundle = async () => {
    const lines = integrations.map((item) => {
      const secrets = item.missingEnvVars.length
        ? item.missingEnvVars.join(' & ')
        : PLATFORM_META[item.platform].defaultMissingEnv.join(' & ');
      return [
        `${item.providerName}`,
        `  Developer Console: ${item.developerPortalUrl}`,
        `  Dev Callback URI:  ${item.devRedirectUri}`,
        `  Shared Callback:   ${item.sharedRedirectUri}`,
        `  AI Studio Secrets: ${secrets}`,
      ].join('\n');
    });
    const ok = await copyTextSafely(lines.join('\n\n'));
    if (ok) {
      setCopiedUriFor('all_bundle');
      window.setTimeout(() => setCopiedUriFor(null), 2000);
      onNotify?.('Copied all Dev & Shared Callback URIs and AI Studio Secret names to clipboard.');
    }
  };

  const handleCheckSecretsAndAutoLaunch = async () => {
    const latest = await loadStatuses({ notifyNewlyReady: false });
    const readyToConnect = (latest || []).filter(
      (item) => item.configured && item.tokenStatus !== 'active'
    );
    if (readyToConnect.length > 0) {
      await handleRefreshSingle(readyToConnect[0].platform);
      if (readyToConnect.length > 1) {
        const queued: RefreshOAuthResult[] = [];
        for (const extra of readyToConnect.slice(1)) {
          const res = await refreshOrGetOAuthReauth(extra.platform);
          if (res.configured && res.authUrl) queued.push(res);
        }
        if (queued.length > 0) {
          setReauthQueue((prev) => {
            const seen = new Set(prev.map((p) => p.platform));
            return [...prev, ...queued.filter((q) => !seen.has(q.platform))];
          });
        }
      }
    } else {
      onNotify?.('Server re-checked. Paste your Public Client ID / App ID below (or add secrets in AI Studio Secrets), then click Connect OAuth.');
    }
  };

  const handleSavePublicClientId = async (
    platform: OAuthSocialPlatform,
    overrideValue?: string,
    autoConnect?: boolean
  ) => {
    const rawDraft = overrideValue !== undefined ? overrideValue : publicIdDrafts[platform] || '';
    const trimmed = rawDraft.trim();
    const trimmedSecret = (secretDrafts[platform] || '').trim();
    const trimmedApiKey = (apiKeyDrafts[platform] || '').trim();
    if (overrideValue === undefined && !trimmed && !trimmedSecret && !trimmedApiKey) {
      setStatusError(
        `Enter a Client ID / App ID, Client Secret, or API Key for ${PLATFORM_META[platform].label}.`
      );
      return;
    }

    setSavingClientIdFor(platform);
    setStatusError(null);
    const suite = platformToVaultSuite(platform);
    const isMeta =
      platform === 'instagram' || platform === 'facebook' || platform === 'whatsapp';
    const appliedPlatforms: OAuthSocialPlatform[] = isMeta
      ? ['instagram', 'facebook', 'whatsapp']
      : [platform];

    try {
      if (overrideValue === '' && !trimmed && !trimmedSecret && !trimmedApiKey) {
        await Promise.all([
          savePublicOAuthClientId(platform, ''),
          clearOAuthVaultSession(suite),
          auth.currentUser?.uid
            ? deleteOAuthVaultCredential(auth.currentUser.uid, suite).catch(() => {})
            : Promise.resolve(),
        ]);
        removePendingSealedVaultEnvelope(suite);
        setLocalPublicIds(loadStoredPublicClientIds());
        setPublicIdDrafts((prev) => {
          const next = { ...prev };
          for (const p of appliedPlatforms) delete next[p];
          return next;
        });
        setSecretDrafts((prev) => {
          const next = { ...prev };
          for (const p of appliedPlatforms) delete next[p];
          return next;
        });
        setApiKeyDrafts((prev) => {
          const next = { ...prev };
          for (const p of appliedPlatforms) delete next[p];
          return next;
        });
        await loadStatuses({ notifyNewlyReady: false });
        onNotify?.(`Cleared OAuth & API credentials for ${PLATFORM_META[platform].label}.`);
        return;
      }

      if (trimmedSecret || trimmedApiKey) {
        const sealed = await sealOAuthCredentialsForVault({
          providerSuite: suite,
          clientId: trimmed,
          clientSecret: trimmedSecret,
          apiKey: trimmedApiKey,
        });
        if (
          !sealed.ok ||
          !sealed.encryptedPayload ||
          !sealed.iv ||
          !sealed.authTag ||
          !sealed.keyVersion ||
          !sealed.clientIdHint
        ) {
          setStatusError(
            sealed.error || `Failed to encrypt ${PLATFORM_META[platform].label} credentials.`
          );
          return;
        }
        if (auth.currentUser?.uid) {
          await saveOAuthVaultCredential(auth.currentUser.uid, suite, {
            encryptedPayload: sealed.encryptedPayload,
            iv: sealed.iv,
            authTag: sealed.authTag,
            keyVersion: sealed.keyVersion,
            clientIdHint: sealed.clientIdHint,
            hasClientSecret: Boolean(sealed.hasClientSecret),
            hasApiKey: Boolean(sealed.hasApiKey),
            orchestrationStatus: 'configured',
            lastError: '',
          });
          removePendingSealedVaultEnvelope(suite);
        } else {
          savePendingSealedVaultEnvelope({
            providerSuite: suite,
            encryptedPayload: sealed.encryptedPayload,
            iv: sealed.iv,
            authTag: sealed.authTag,
            keyVersion: sealed.keyVersion,
            clientIdHint: sealed.clientIdHint,
            hasClientSecret: Boolean(sealed.hasClientSecret),
            hasApiKey: Boolean(sealed.hasApiKey),
            apiKeyHint: sealed.apiKeyHint,
            savedAtMs: Date.now(),
          });
        }
        setSecretDrafts((prev) => {
          const next = { ...prev };
          for (const p of appliedPlatforms) delete next[p];
          return next;
        });
        setApiKeyDrafts((prev) => {
          const next = { ...prev };
          for (const p of appliedPlatforms) delete next[p];
          return next;
        });
        await loadStatuses({ notifyNewlyReady: false });
        const savedParts: string[] = [];
        if (trimmed || sealed.configured) savedParts.push('Client ID');
        if (sealed.hasClientSecret) savedParts.push('Client Secret');
        if (sealed.hasApiKey) savedParts.push('API Key');
        onNotify?.(
          isMeta
            ? `Encrypted Meta ${savedParts.join(' + ')} activated for Instagram, Facebook & WhatsApp!`
            : `Encrypted ${PLATFORM_META[platform].label} ${savedParts.join(' + ')} activated for syncing!`
        );
        if (autoConnect !== false && sealed.configured) {
          await handleRefreshSingle(platform);
        }
        return;
      }

      const result = await savePublicOAuthClientId(platform, trimmed);
      const updatedMap = loadStoredPublicClientIds();
      setLocalPublicIds(updatedMap);
      setPublicIdDrafts((prev) => {
        const next = { ...prev };
        for (const p of result.appliedPlatforms) {
          if (result.savedPublicClientId) {
            next[p] = result.savedPublicClientId;
          } else {
            delete next[p];
          }
        }
        return next;
      });

      await loadStatuses({ notifyNewlyReady: false });

      if (isMeta) {
        onNotify?.('Saved Meta App ID for Instagram, Facebook & WhatsApp. Add App Secret or API Key too for full sync, then click Connect OAuth.');
      } else if (platform === 'tiktok' && !result.hasClientSecret) {
        onNotify?.('Saved TikTok Client Key. Enter your TikTok Client Secret in the encrypted field below to activate.');
      } else {
        onNotify?.(`Saved ${PLATFORM_META[platform].label} Client ID. Click Connect OAuth to authorize.`);
      }

      if (autoConnect && result.configured) {
        await handleRefreshSingle(platform);
      }
    } finally {
      setSavingClientIdFor(null);
    }
  };

  const expiredOrExpiringCount = counts.expired + counts.expiringSoon;
  const configuredCount = useMemo(
    () => integrations.filter((item) => item.configured).length,
    [integrations]
  );

  return (
    <div className="rounded-xl bg-[#13161B] border border-[#232833] p-5 space-y-5">
      {/* Header Row — Zero-Pill Inline Telemetry Typography */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="space-y-1.5">
          <h3 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Social Integrations &amp; OAuth Token Health</span>
          </h3>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono tabular-nums text-slate-400">
            <span className="text-emerald-400 font-medium">{counts.active} Active</span>
            <span aria-hidden="true">·</span>
            <span className={expiredOrExpiringCount > 0 ? 'text-rose-400 font-medium' : 'text-slate-400'}>
              {expiredOrExpiringCount} Needs Re-Auth
            </span>
            <span aria-hidden="true">·</span>
            <span className={configuredCount === integrations.length ? 'text-emerald-400' : 'text-amber-400'}>
              {configuredCount}/{integrations.length} OAuth Ready
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Paste your Spotify, Meta, X, YouTube, or TikTok Client ID, Client Secret, or API Key directly below to sync — optional secrets remain encrypted via AES-256-GCM to Firebase.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenSocialSync}
            className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] text-slate-200 text-xs font-medium border border-[#2A313E] flex items-center gap-1.5 transition-all active:scale-95 whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
            <span>Sync Settings</span>
          </button>
          <button
            type="button"
            onClick={handleRefreshAllExpired}
            disabled={refreshingAll}
            className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshingAll || loadingStatus ? 'animate-spin' : ''}`} />
            <span>{refreshingAll ? 'Checking OAuth...' : 'Refresh Tokens'}</span>
          </button>
        </div>
      </div>

      {statusError && (
        <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-700/60 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{statusError}</span>
        </div>
      )}

      {/* Newly Ready Secrets Detected Banner */}
      {newlyReadyPlatforms.length > 0 && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Server OAuth Secrets Auto-Detected for{' '}
                {newlyReadyPlatforms.map((p) => PLATFORM_META[p].label).join(', ')}
              </span>
            </div>
            <p className="text-[11px] text-slate-300">
              Credentials are active on the backend. Launch sign-in now to authorize and sync profile metadata.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {newlyReadyPlatforms.map((plat) => (
              <button
                key={`ready_launch_${plat}`}
                type="button"
                onClick={() => handleRefreshSingle(plat)}
                className="min-h-[44px] sm:min-h-[36px] px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 whitespace-nowrap"
              >
                <PlatformIcon platform={plat} className="w-3.5 h-3.5" />
                <span>Authorize {PLATFORM_META[plat].label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Interactive OAuth Re-Authentication Popup Queue */}
      {reauthQueue.length > 0 && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/40 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
              <KeyRound className="w-4 h-4 text-amber-400" />
              <span className="tabular-nums">OAuth Authorization Queue ({reauthQueue.length} pending)</span>
            </div>
            <button
              type="button"
              onClick={() => setReauthQueue([])}
              className="text-[11px] text-slate-400 hover:text-slate-200"
            >
              Dismiss
            </button>
          </div>
          <p className="text-[11px] text-slate-300">
            Complete each provider&apos;s OAuth popup consent window to store or renew active access tokens.
          </p>
          <div className="flex flex-wrap gap-2">
            {reauthQueue.map((item) => (
              <button
                key={`queue_${item.platform}`}
                type="button"
                onClick={() => handleLaunchQueuedPopup(item)}
                className="min-h-[44px] sm:min-h-[36px] px-3.5 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-amber-500/50 text-amber-300 text-xs font-medium flex items-center gap-1.5 transition-all active:scale-95 whitespace-nowrap"
              >
                <PlatformIcon platform={item.platform} className="w-3.5 h-3.5" />
                <span>Authorize {PLATFORM_META[item.platform].label} in Popup</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Auto-Populated OAuth Redirect URIs & Server Readiness Section */}
      <div
        ref={readinessSectionRef}
        className="border-t border-[#232833] pt-4 space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowReadinessPanel((prev) => !prev)}
            className="flex items-center gap-2 text-left text-xs font-semibold text-slate-100 hover:text-amber-300 transition-colors"
          >
            <KeyRound className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Auto-Populated OAuth Callback URIs &amp; Server Readiness</span>
            {showReadinessPanel ? (
              <ChevronUp className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            )}
          </button>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyAllSetupBundle}
              className="min-h-[40px] sm:min-h-[32px] px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-slate-200 text-[11px] font-medium flex items-center gap-1.5 transition-all active:scale-95 whitespace-nowrap"
            >
              {copiedUriFor === 'all_bundle' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-300">All Setup URIs Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                  <span>Copy All Redirect URIs</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleCheckSecretsAndAutoLaunch}
              disabled={loadingStatus}
              className="min-h-[40px] sm:min-h-[32px] px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-amber-500/40 text-amber-300 text-[11px] font-medium flex items-center gap-1.5 transition-all active:scale-95 disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`w-3 h-3 ${loadingStatus ? 'animate-spin' : ''}`} />
              <span>Re-Check Secrets &amp; Launch</span>
            </button>
          </div>
        </div>

        {showReadinessPanel && (
          <div className="space-y-3">
            <p className="text-[11px] text-slate-400 leading-relaxed">
              1) Open each <span className="text-slate-200 font-medium">Developer Console</span> and add the exact <span className="text-slate-200 font-medium">Dev</span> &amp; <span className="text-slate-200 font-medium">Shared</span> Callback URIs below to Valid Redirect URIs. 2) Paste your <span className="text-slate-200 font-medium">Client ID / App ID</span>, <span className="text-slate-200 font-medium">Client Secret</span>, and/or <span className="text-slate-200 font-medium">API Key</span> in the encrypted fields below and click <span className="text-slate-200 font-medium">Save &amp; Seal Keys</span>. 3) Authorize in OAuth or click <span className="text-slate-200 font-medium">Sync Data</span>.
            </p>

            <div className="divide-y divide-[#1E232D] border border-[#232833] rounded-xl bg-[#0B0D10] overflow-hidden">
              {integrations.map((item) => {
                const meta = PLATFORM_META[item.platform];
                const isHighlighted = highlightedPlatforms.includes(item.platform);
                const draftValue = publicIdDrafts[item.platform] ?? '';
                const hasSavedPublicId = Boolean(item.savedPublicClientId);
                const hasDraftSecret = Boolean((secretDrafts[item.platform] || '').trim());
                const hasDraftApiKey = Boolean((apiKeyDrafts[item.platform] || '').trim());
                const hasAnyDraft = Boolean(draftValue.trim() || hasDraftSecret || hasDraftApiKey);
                const isSavingPublicId = savingClientIdFor === item.platform;
                const readyLabel = !item.configured && !item.hasApiKey
                  ? 'Needs Client ID or API Key'
                  : item.clientIdSource === 'firebase_vault'
                  ? item.hasClientSecret && item.hasApiKey
                    ? 'Firebase Vault Ready (ID + Secret + API Key)'
                    : item.hasClientSecret
                    ? 'Firebase Vault Ready (ID + Secret)'
                    : item.hasApiKey
                    ? 'Firebase Vault Ready (API Key)'
                    : 'Firebase Vault Ready (ID Sealed)'
                  : item.clientIdSource === 'server_env' && item.hasClientSecret
                  ? item.hasApiKey
                    ? 'Server Secrets + API Key Ready'
                    : 'Server Secrets Ready'
                  : item.hasApiKey && !item.configured
                  ? 'API Key Active · Direct Sync'
                  : item.authMode === 'pkce_public'
                  ? 'Client ID Ready · PKCE'
                  : item.authMode === 'token_fragment'
                  ? 'Client ID Ready · Token Sync'
                  : 'OAuth Ready';

                return (
                  <div
                    key={`setup_${item.platform}`}
                    className={`p-3.5 space-y-2.5 transition-colors ${
                      isHighlighted ? 'bg-amber-500/[0.06]' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <PlatformIcon
                          platform={item.platform}
                          className={`w-4 h-4 shrink-0 ${meta.accentText}`}
                        />
                        <span className="text-xs font-semibold text-slate-100">
                          {item.providerName}
                        </span>
                        <span className="text-slate-600" aria-hidden="true">
                          ·
                        </span>
                        <span
                          className={`text-[11px] font-medium ${
                            item.configured || item.hasApiKey ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          {readyLabel}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <a
                          href={item.developerPortalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#2A313E] text-[11px] text-slate-200 font-medium inline-flex items-center gap-1 transition-all active:scale-95 whitespace-nowrap"
                        >
                          <span>Developer Console</span>
                          <ExternalLink className="w-3 h-3 text-slate-400" />
                        </a>
                        {item.configured && (
                          <button
                            type="button"
                            onClick={() => handleRefreshSingle(item.platform)}
                            disabled={refreshingPlatform === item.platform || refreshingAll}
                            className="min-h-[36px] px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-semibold inline-flex items-center gap-1 transition-all active:scale-95 whitespace-nowrap disabled:opacity-60"
                          >
                            <span>Connect OAuth</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Client ID + Encrypted Client Secret + Encrypted API Key Inputs */}
                    {item.clientIdSource === 'server_env' && item.hasClientSecret && item.hasApiKey ? (
                      <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-emerald-500/[0.06] border border-emerald-500/25 text-[11px] text-emerald-300">
                        <span className="flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Client ID, Secret &amp; API Key configured via Server Environment Secrets</span>
                        </span>
                      </div>
                    ) : (
                      <div className="p-2.5 rounded-lg bg-[#13161B] border border-[#232833] space-y-2">
                        {(item.clientIdSource === 'firebase_vault' || item.hasApiKey) && (
                          <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-emerald-500/[0.06] border border-emerald-500/25 text-[11px] text-emerald-300">
                            <span className="flex items-center gap-1.5">
                              <Lock className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                Sealed in Vault:{' '}
                                {[
                                  item.configured ? 'Client ID' : null,
                                  item.hasClientSecret ? 'Client Secret' : null,
                                  item.hasApiKey ? `API Key (${item.apiKeyHint || 'active'})` : null,
                                ]
                                  .filter(Boolean)
                                  .join(' + ')}
                              </span>
                            </span>
                            <button
                              type="button"
                              disabled={isSavingPublicId}
                              onClick={() => handleSavePublicClientId(item.platform, '')}
                              className="px-2 py-0.5 rounded bg-[#0B0D10] hover:bg-rose-950/60 border border-[#2A313E] text-[10px] text-rose-300 transition-all active:scale-95 disabled:opacity-50"
                            >
                              Clear Keys
                            </button>
                          </div>
                        )}
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 items-center">
                          <div className="lg:col-span-4 flex items-center gap-1.5 min-w-0">
                            <label
                              htmlFor={`public_client_id_${item.platform}`}
                              className="text-[11px] font-medium text-slate-300 shrink-0 w-20"
                            >
                              Client ID
                            </label>
                            <input
                              id={`public_client_id_${item.platform}`}
                              type="text"
                              value={draftValue}
                              onChange={(e) => {
                                const val = e.target.value;
                                const isMeta =
                                  item.platform === 'instagram' ||
                                  item.platform === 'facebook' ||
                                  item.platform === 'whatsapp';
                                setPublicIdDrafts((prev) =>
                                  isMeta
                                    ? {
                                        ...prev,
                                        instagram: val,
                                        facebook: val,
                                        whatsapp: val,
                                      }
                                    : { ...prev, [item.platform]: val }
                                );
                              }}
                              placeholder={getPublicIdPlaceholder(item.platform)}
                              autoComplete="off"
                              spellCheck={false}
                              className="w-full flex-1 min-w-0 min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#0B0D10] border border-[#2A313E] focus:border-amber-500/60 focus:outline-none text-[11px] font-mono text-slate-100 placeholder:text-slate-500"
                            />
                          </div>

                          <div className="lg:col-span-3 relative flex items-center gap-1.5 min-w-0">
                            <label
                              htmlFor={`vault_secret_${item.platform}`}
                              className="text-[11px] font-medium text-amber-300/90 shrink-0 w-16 flex items-center gap-1"
                            >
                              <Lock className="w-3 h-3 shrink-0" />
                              <span>Secret</span>
                            </label>
                            <div className="relative flex-1 min-w-0 flex items-center">
                              <input
                                id={`vault_secret_${item.platform}`}
                                type={revealSecretFor[item.platform] ? 'text' : 'password'}
                                value={secretDrafts[item.platform] || ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  const isMeta =
                                    item.platform === 'instagram' ||
                                    item.platform === 'facebook' ||
                                    item.platform === 'whatsapp';
                                  setSecretDrafts((prev) =>
                                    isMeta
                                      ? {
                                          ...prev,
                                          instagram: val,
                                          facebook: val,
                                          whatsapp: val,
                                        }
                                      : { ...prev, [item.platform]: val }
                                  );
                                }}
                                placeholder={
                                  item.hasClientSecret
                                    ? '•••• (rotate)'
                                    : 'Client Secret'
                                }
                                autoComplete="new-password"
                                spellCheck={false}
                                className="w-full min-h-[38px] pl-2.5 pr-9 py-1.5 rounded-lg bg-[#0B0D10] border border-[#2A313E] focus:border-amber-500/60 focus:outline-none text-[11px] font-mono text-slate-100 placeholder:text-slate-500"
                              />
                              <button
                                type="button"
                                aria-label={`Toggle ${item.label} Client Secret visibility`}
                                onClick={() =>
                                  setRevealSecretFor((prev) => ({
                                    ...prev,
                                    [item.platform]: !prev[item.platform],
                                  }))
                                }
                                className="absolute right-1 min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-400 hover:text-slate-200"
                              >
                                {revealSecretFor[item.platform] ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>

                          <div className="lg:col-span-3 relative flex items-center gap-1.5 min-w-0">
                            <label
                              htmlFor={`vault_apikey_${item.platform}`}
                              className="text-[11px] font-medium text-emerald-300/90 shrink-0 w-16 flex items-center gap-1"
                            >
                              <KeyRound className="w-3 h-3 shrink-0" />
                              <span>API Key</span>
                            </label>
                            <div className="relative flex-1 min-w-0 flex items-center">
                              <input
                                id={`vault_apikey_${item.platform}`}
                                type={revealApiKeyFor[item.platform] ? 'text' : 'password'}
                                value={apiKeyDrafts[item.platform] || ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  const isMeta =
                                    item.platform === 'instagram' ||
                                    item.platform === 'facebook' ||
                                    item.platform === 'whatsapp';
                                  setApiKeyDrafts((prev) =>
                                    isMeta
                                      ? {
                                          ...prev,
                                          instagram: val,
                                          facebook: val,
                                          whatsapp: val,
                                        }
                                      : { ...prev, [item.platform]: val }
                                  );
                                }}
                                placeholder={
                                  item.hasApiKey
                                    ? `${item.apiKeyHint || 'API-••'} (rotate)`
                                    : `${item.label} API Key`
                                }
                                autoComplete="new-password"
                                spellCheck={false}
                                className="w-full min-h-[38px] pl-2.5 pr-9 py-1.5 rounded-lg bg-[#0B0D10] border border-[#2A313E] focus:border-amber-500/60 focus:outline-none text-[11px] font-mono text-slate-100 placeholder:text-slate-500"
                              />
                              <button
                                type="button"
                                aria-label={`Toggle ${item.label} API Key visibility`}
                                onClick={() =>
                                  setRevealApiKeyFor((prev) => ({
                                    ...prev,
                                    [item.platform]: !prev[item.platform],
                                  }))
                                }
                                className="absolute right-1 min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-400 hover:text-slate-200"
                              >
                                {revealApiKeyFor[item.platform] ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>

                          <div className="lg:col-span-2 flex items-center gap-1.5 justify-end">
                            <button
                              type="button"
                              disabled={isSavingPublicId || !hasAnyDraft}
                              onClick={() => handleSavePublicClientId(item.platform)}
                              className="min-h-[40px] sm:min-h-[38px] px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-amber-500/40 text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1 transition-all active:scale-95 disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              {isSavingPublicId ? (
                                <span>Sealing...</span>
                              ) : hasSavedPublicId &&
                                draftValue.trim() === item.savedPublicClientId &&
                                !hasDraftSecret &&
                                !hasDraftApiKey ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-400" />
                                  <span>Saved</span>
                                </>
                              ) : hasDraftSecret || hasDraftApiKey ? (
                                <span>Save &amp; Seal</span>
                              ) : (
                                <span>Save ID</span>
                              )}
                            </button>
                            {(hasSavedPublicId || item.hasApiKey) && (
                              <button
                                type="button"
                                disabled={isSavingPublicId}
                                onClick={() => handleSavePublicClientId(item.platform, '')}
                                className="min-h-[40px] sm:min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#2A313E] text-slate-400 hover:text-slate-200 text-[11px] font-medium transition-all active:scale-95 disabled:opacity-50 whitespace-nowrap shrink-0"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="text-[10px] text-slate-400 leading-relaxed">
                          {getPublicIdHelperCopy(item.platform)} You can also enter an API Key for direct API-key metadata sync.
                        </p>
                      </div>
                    )}

                    {/* Individual AI Studio Secret Readiness & 1-Click Copy Secret Name */}
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                      <span className="text-slate-500 font-sans">Credentials &amp; Secrets:</span>
                      {item.requiredSecrets.map((sec) => {
                        const copyKey = `secret_${item.platform}_${sec.envName}`;
                        const wasCopied = copiedUriFor === copyKey;
                        const statusLabel = wasCopied
                          ? '· Copied'
                          : sec.configured
                          ? '· Set'
                          : sec.optionalForPublicId
                          ? '· Optional'
                          : '· Needed';

                        return (
                          <button
                            key={copyKey}
                            type="button"
                            onClick={() => {
                              void handleCopyRedirect(copyKey, sec.envName);
                              onNotify?.(
                                sec.optionalForPublicId
                                  ? `Copied optional secret key name "${sec.envName}". Add it in AI Studio Secrets for refresh tokens, or use the Public Client ID box above.`
                                  : `Copied secret key name "${sec.envName}". Add it in AI Studio Secrets or enter the Public Client ID above.`
                              );
                            }}
                            className={`min-h-[32px] px-2 py-1 rounded border text-[11px] inline-flex items-center gap-1.5 transition-all active:scale-95 ${
                              sec.configured
                                ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                                : sec.optionalForPublicId
                                ? 'bg-[#13161B] hover:bg-[#1B2028] border-[#232833] text-slate-400'
                                : 'bg-[#13161B] hover:bg-[#1B2028] border-[#2A313E] text-amber-300'
                            }`}
                            title={`Click to copy variable name ${sec.envName}`}
                          >
                            {wasCopied ? (
                              <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                            ) : sec.configured ? (
                              <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                            ) : (
                              <Copy className="w-3 h-3 text-slate-400 shrink-0" />
                            )}
                            <span>{sec.envName}</span>
                            <span className="text-[10px] opacity-80">{statusLabel}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[10px] font-mono text-slate-500 shrink-0 w-12">
                          Dev
                        </span>
                        <code className="flex-1 text-[10px] font-mono text-slate-300 bg-[#13161B] border border-[#232833] rounded px-2 py-1.5 truncate select-all">
                          {item.devRedirectUri}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopyRedirect(`${item.platform}_dev`, item.devRedirectUri)}
                          className="min-h-[32px] px-2 py-1 rounded bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-[10px] text-slate-200 flex items-center gap-1 shrink-0 transition-all active:scale-95 whitespace-nowrap"
                        >
                          {copiedUriFor === `${item.platform}_dev` ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[10px] font-mono text-slate-500 shrink-0 w-12">
                          Shared
                        </span>
                        <code className="flex-1 text-[10px] font-mono text-slate-300 bg-[#13161B] border border-[#232833] rounded px-2 py-1.5 truncate select-all">
                          {item.sharedRedirectUri}
                        </code>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyRedirect(`${item.platform}_shared`, item.sharedRedirectUri)
                          }
                          className="min-h-[32px] px-2 py-1 rounded bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-[10px] text-slate-200 flex items-center gap-1 shrink-0 transition-all active:scale-95 whitespace-nowrap"
                        >
                          {copiedUriFor === `${item.platform}_shared` ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Platform Status Cards — Unboxed Typographic Status + Tactile >=44px Mobile Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {integrations.map((item) => {
          const meta = PLATFORM_META[item.platform];
          const isBusy = refreshingPlatform === item.platform || refreshingAll;

          let statusTextClass = 'text-slate-400';
          let badgeLabel = 'Not Connected';
          let actionLabel = item.configured ? 'Connect OAuth' : 'View Setup';

          if (item.tokenStatus === 'active') {
            statusTextClass = 'text-emerald-400';
            badgeLabel = 'Active';
            actionLabel = 'Refresh';
          } else if (item.tokenStatus === 'expiring_soon') {
            statusTextClass = 'text-amber-400';
            badgeLabel = 'Expiring Soon';
            actionLabel = 'Re-Authenticate';
          } else if (item.tokenStatus === 'expired') {
            statusTextClass = 'text-rose-400';
            badgeLabel = 'Token Expired';
            actionLabel = 'Re-Authenticate';
          }

          return (
            <div
              key={item.platform}
              className={`rounded-xl bg-[#0B0D10] border p-4 space-y-3 transition-colors ${
                item.tokenStatus === 'expired'
                  ? 'border-rose-500/40'
                  : item.tokenStatus === 'active'
                  ? 'border-emerald-500/30'
                  : 'border-[#232833]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-[#13161B] border border-[#232833] flex items-center justify-center shrink-0">
                    <PlatformIcon platform={item.platform} className={`w-4 h-4 ${meta.accentText}`} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-100 truncate">
                      {item.label}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {item.handleOrTarget || (item.hasActiveIntegration ? 'Enabled via Social Sync' : 'No handle linked')}
                    </div>
                  </div>
                </div>

                <span
                  className={`text-[11px] font-medium shrink-0 inline-flex items-center gap-1 ${statusTextClass}`}
                >
                  {item.tokenStatus === 'active' && <CheckCircle2 className="w-3.5 h-3.5" />}
                  {item.tokenStatus === 'expiring_soon' && <Clock className="w-3.5 h-3.5" />}
                  {item.tokenStatus === 'expired' && <AlertTriangle className="w-3.5 h-3.5" />}
                  <span>{badgeLabel}</span>
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-400 pt-2 border-t border-[#1A1F29]">
                <span className="truncate">
                  {item.expiresAt
                    ? formatTokenTtl(item.expiresAt)
                    : item.hasApiKey && !item.configured
                    ? `API Key (${item.apiKeyHint || 'ready'})`
                    : item.configured
                    ? item.hasApiKey
                      ? 'OAuth + API Key ready'
                      : item.clientIdSource === 'user_client_id'
                      ? 'Client ID ready'
                      : 'Secrets ready'
                    : item.hasActiveIntegration
                    ? 'Client ID or API Key needed'
                    : 'Needs Client ID or API Key'}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {(item.platform === 'spotify' ||
                    item.platform === 'instagram' ||
                    item.platform === 'facebook' ||
                    item.platform === 'whatsapp' ||
                    item.platform === 'youtube' ||
                    item.platform === 'x') &&
                    (item.tokenStatus === 'active' ||
                      item.tokenStatus === 'expiring_soon' ||
                      item.hasApiKey) && (
                      <button
                        type="button"
                        disabled={syncingMetadataPlatform === item.platform || isBusy}
                        onClick={() => handleSyncMetadata(item.platform)}
                        className="min-h-[44px] sm:min-h-[34px] px-2.5 py-1.5 rounded-lg text-[11px] font-sans font-medium bg-[#13161B] hover:bg-[#1B2028] text-amber-300 border border-amber-500/40 flex items-center gap-1 transition-all active:scale-95 disabled:opacity-50 shrink-0 whitespace-nowrap"
                        title="Fetch live profile, tracks & shared content into SoundDeck"
                      >
                        <Download
                          className={`w-3 h-3 ${
                            syncingMetadataPlatform === item.platform ? 'animate-pulse' : ''
                          }`}
                        />
                        <span>
                          {syncingMetadataPlatform === item.platform ? 'Syncing...' : 'Sync Data'}
                        </span>
                      </button>
                    )}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleRefreshSingle(item.platform)}
                    className={`min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-lg text-[11px] font-sans font-semibold flex items-center gap-1 transition-all active:scale-95 disabled:opacity-50 shrink-0 whitespace-nowrap ${
                      item.tokenStatus === 'expired' || item.tokenStatus === 'expiring_soon'
                        ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                        : 'bg-[#1B2028] hover:bg-[#252B36] text-slate-200 border border-[#2A313E]'
                    }`}
                  >
                    <RefreshCw className={`w-3 h-3 ${refreshingPlatform === item.platform ? 'animate-spin' : ''}`} />
                    <span>{actionLabel}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Synced Spotify Songs & Meta Shared Content Strip */}
      {Object.values(syncedMetadataMap).some(
        (entry) =>
          entry?.connected &&
          ((entry.tracks && entry.tracks.length > 0) ||
            (entry.sharedContent && entry.sharedContent.length > 0))
      ) && (
        <div className="p-4 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-slate-100">
                Synced Spotify Song Metadata &amp; Meta Shared Content
              </h4>
              <p className="text-[11px] text-slate-400">
                Pulled via server OAuth callback and linked to your SoundDeck profile &amp; studio catalog.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {syncedMetadataMap.spotify?.connected &&
              (syncedMetadataMap.spotify.tracks || []).length > 0 && (
                <div className="p-3 rounded-lg bg-[#13161B] border border-green-500/25 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-green-300 flex items-center gap-1.5">
                      <Disc3 className="w-3.5 h-3.5" />
                      <span>
                        Spotify · {syncedMetadataMap.spotify.profile?.displayName || 'Connected'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        syncedMetadataMap.spotify &&
                        onMetadataSynced?.('spotify', syncedMetadataMap.spotify)
                      }
                      className="px-2 py-1 rounded bg-green-500/15 hover:bg-green-500/25 border border-green-500/35 text-[10px] font-medium text-green-200"
                    >
                      Save Tracks to Profile
                    </button>
                  </div>
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                    {syncedMetadataMap.spotify.tracks?.slice(0, 5).map((trk) => (
                      <div
                        key={`sp_trk_${trk.id}`}
                        className="flex items-center justify-between gap-2 p-2 rounded bg-[#0B0D10] border border-[#232833] text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {trk.albumArtUrl && (
                            <img
                              src={trk.albumArtUrl}
                              alt={trk.title}
                              className="w-8 h-8 rounded object-cover shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="font-medium text-slate-100 truncate">{trk.title}</div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {trk.artist}
                              {trk.album ? ` · ${trk.album}` : ''}
                            </div>
                          </div>
                        </div>
                        {trk.externalUrl && (
                          <a
                            href={trk.externalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 rounded bg-[#1B2028] hover:bg-[#252B36] text-slate-300 shrink-0"
                            title="Open on Spotify"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

            {(['instagram', 'facebook', 'whatsapp'] as const).map((metaPlat) => {
              const metaEntry = syncedMetadataMap[metaPlat];
              if (!metaEntry?.connected || !(metaEntry.sharedContent || []).length) return null;
              return (
                <div
                  key={`meta_sync_${metaPlat}`}
                  className="p-3 rounded-lg bg-[#13161B] border border-[#232833] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                      <PlatformIcon platform={metaPlat} className="w-3.5 h-3.5" />
                      <span>
                        {PLATFORM_META[metaPlat].label} ·{' '}
                        {metaEntry.profile?.handle || metaEntry.profile?.displayName || 'Synced'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onMetadataSynced?.(metaPlat, metaEntry)}
                      className="px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-[10px] font-medium text-amber-200"
                    >
                      Save Posts to Campaigns
                    </button>
                  </div>
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                    {metaEntry.sharedContent?.slice(0, 5).map((item) => (
                      <div
                        key={`meta_item_${item.id}`}
                        className="flex items-center justify-between gap-2 p-2 rounded bg-[#0B0D10] border border-[#232833] text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-100 truncate">{item.title}</div>
                          <div className="text-[10px] text-slate-400 truncate">{item.caption}</div>
                        </div>
                        {item.permalink && (
                          <a
                            href={item.permalink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 rounded bg-[#1B2028] hover:bg-[#252B36] text-slate-300 shrink-0"
                            title="Open post"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
