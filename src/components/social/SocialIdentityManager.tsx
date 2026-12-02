import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Disc3,
  Download,
  ExternalLink,
  Instagram,
  Link2,
  MessageCircle,
  RefreshCw,
  Save,
  Share2,
  ShieldCheck,
  Webhook,
} from 'lucide-react';
import type {
  CreatorPrivateInfo,
  CreatorProfile,
  SaveSocialAppLinkInput,
  SocialAppLinkRecord,
  SocialSyncConfig,
} from '../../firebase';
import {
  OAUTH_UPDATED_EVENT,
  computeRecordStatus,
  fetchOAuthSyncedMetadata,
  fetchServerOAuthStatus,
  formatTokenTtl,
  isTrustedOAuthOrigin,
  loadLastSyncedMetadataMap,
  loadStoredOAuthRecords,
  openOAuthProviderPopup,
  refreshOrGetOAuthReauth,
  saveLastSyncedMetadata,
  saveStoredOAuthRecord,
  type OAuthSocialPlatform,
  type OAuthTokenStatus,
  type SocialOAuthIntegrationStatus,
  type StoredOAuthTokenRecord,
  type SyncedOAuthMetadataPayload,
} from '../../utils/socialOAuthClient';
import { SocialActivityStreamCard } from './SocialActivityStreamCard';
import { SocialIntegrationHealthPanel } from './SocialIntegrationHealthPanel';

type ManagedIdentityPlatform = 'facebook' | 'instagram' | 'whatsapp' | 'spotify';
type IdentityFilter = 'all' | 'meta' | 'spotify';

interface SocialIdentityManagerProps {
  user: User | null;
  profile?: CreatorProfile | null;
  privateInfo: CreatorPrivateInfo | null;
  socialSyncConfig: SocialSyncConfig;
  socialAppLinks: SocialAppLinkRecord[];
  activeTrackTitle?: string;
  studioBpm?: number;
  onUpdateSyncConfig: (nextConfig: SocialSyncConfig) => Promise<void>;
  onSaveIdentityHandles: (patch: {
    facebookPage: string;
    instagramHandle: string;
    whatsappNumber: string;
    spotifyHandle: string;
  }) => Promise<void>;
  onAddSocialAppLink: (input: SaveSocialAppLinkInput) => Promise<void>;
  onUpdateSocialAppLink: (
    linkId: string,
    patch: Partial<SaveSocialAppLinkInput>
  ) => Promise<void>;
  onMetadataSynced?: (
    platform: OAuthSocialPlatform,
    data: SyncedOAuthMetadataPayload
  ) => Promise<void> | void;
  onJumpToWebhookRelay?: () => void;
  onOpenAuth: () => void;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

interface ManagedPlatformSpec {
  id: ManagedIdentityPlatform;
  suite: 'Meta' | 'Spotify';
  name: string;
  subtitle: string;
  placeholder: string;
  maxLength: number;
  syncScopeLabel: string;
  releasePermissionLabel: string;
  accentText: string;
}

const MANAGED_PLATFORMS: ManagedPlatformSpec[] = [
  {
    id: 'facebook',
    suite: 'Meta',
    name: 'Facebook',
    subtitle: 'Creator Page & Video Drops',
    placeholder: 'facebook.com/yourpage or Page Name',
    maxLength: 120,
    syncScopeLabel: 'Sync public posts & page activity',
    releasePermissionLabel: 'Auto-post new studio releases',
    accentText: 'text-sky-400',
  },
  {
    id: 'instagram',
    suite: 'Meta',
    name: 'Instagram',
    subtitle: 'Reels, Stories & Artist Bio',
    placeholder: '@your.ig.handle',
    maxLength: 80,
    syncScopeLabel: 'Sync reels, captions & profile metadata',
    releasePermissionLabel: 'Auto-post new studio releases',
    accentText: 'text-pink-400',
  },
  {
    id: 'whatsapp',
    suite: 'Meta',
    name: 'WhatsApp',
    subtitle: 'VIP Fan Broadcast & Promo Pool',
    placeholder: '+15550109988 or broadcast group',
    maxLength: 40,
    syncScopeLabel: 'Sync fan broadcast & status activity',
    releasePermissionLabel: 'Auto-post new studio releases',
    accentText: 'text-emerald-400',
  },
  {
    id: 'spotify',
    suite: 'Spotify',
    name: 'Spotify',
    subtitle: 'Artist Catalog & Track Metadata',
    placeholder: 'open.spotify.com/artist/... or handle',
    maxLength: 120,
    syncScopeLabel: 'Sync artist profile & track metadata',
    releasePermissionLabel: 'Auto-post new studio releases',
    accentText: 'text-green-400',
  },
];

function IdentityIcon({
  platform,
  className,
}: {
  platform: ManagedIdentityPlatform;
  className?: string;
}) {
  switch (platform) {
    case 'facebook':
      return <Share2 className={className} />;
    case 'instagram':
      return <Instagram className={className} />;
    case 'whatsapp':
      return <MessageCircle className={className} />;
    case 'spotify':
      return <Disc3 className={className} />;
  }
}

function IdentitySwitch({
  checked,
  disabled,
  label,
  onToggle,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className="min-w-[48px] min-h-[48px] inline-flex items-center justify-center rounded-lg hover:bg-[#1B2028] active:scale-95 transition-all disabled:opacity-50 shrink-0"
    >
      <span
        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200 ${
          checked ? 'bg-amber-500' : 'bg-[#252B36]'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-[#0B0D10] shadow transition-transform duration-200 ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </span>
    </button>
  );
}

export function SocialIdentityManager({
  user,
  profile,
  privateInfo,
  socialSyncConfig,
  socialAppLinks,
  activeTrackTitle,
  studioBpm,
  onUpdateSyncConfig,
  onSaveIdentityHandles,
  onAddSocialAppLink,
  onUpdateSocialAppLink,
  onMetadataSynced,
  onJumpToWebhookRelay,
  onOpenAuth,
  onNotify,
  onError,
}: SocialIdentityManagerProps) {
  const [filter, setFilter] = useState<IdentityFilter>('all');
  const [serverStatuses, setServerStatuses] = useState<SocialOAuthIntegrationStatus[] | null>(null);
  const [localRecords, setLocalRecords] = useState<
    Partial<Record<OAuthSocialPlatform, StoredOAuthTokenRecord>>
  >(() => loadStoredOAuthRecords());
  const [syncedMetadataMap, setSyncedMetadataMap] = useState<
    Partial<Record<OAuthSocialPlatform, SyncedOAuthMetadataPayload>>
  >(() => loadLastSyncedMetadataMap());

  const [fbDraft, setFbDraft] = useState(privateInfo?.facebookPage || '');
  const [igDraft, setIgDraft] = useState(
    privateInfo?.instagramHandle || profile?.instagramHandle || ''
  );
  const [waDraft, setWaDraft] = useState(privateInfo?.whatsappNumber || '');
  const [spDraft, setSpDraft] = useState(
    privateInfo?.spotifyHandle || profile?.spotifyHandle || socialSyncConfig.spotifyHandle || ''
  );

  const [savingHandles, setSavingHandles] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [busyAuthPlatform, setBusyAuthPlatform] = useState<ManagedIdentityPlatform | null>(null);
  const [syncingPlatform, setSyncingPlatform] = useState<ManagedIdentityPlatform | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);

  useEffect(() => {
    setFbDraft(privateInfo?.facebookPage || '');
    setIgDraft(privateInfo?.instagramHandle || profile?.instagramHandle || '');
    setWaDraft(privateInfo?.whatsappNumber || '');
    setSpDraft(
      privateInfo?.spotifyHandle || profile?.spotifyHandle || socialSyncConfig.spotifyHandle || ''
    );
  }, [
    privateInfo?.facebookPage,
    privateInfo?.instagramHandle,
    privateInfo?.whatsappNumber,
    privateInfo?.spotifyHandle,
    profile?.instagramHandle,
    profile?.spotifyHandle,
    socialSyncConfig.spotifyHandle,
  ]);

  const loadStatuses = useCallback(async () => {
    setLocalRecords(loadStoredOAuthRecords());
    const fetched = await fetchServerOAuthStatus();
    if (fetched) {
      setServerStatuses(fetched);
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
    }
  }, []);

  useEffect(() => {
    void loadStatuses();
  }, [loadStatuses]);

  useEffect(() => {
    const onOAuthUpdated = () => {
      setLocalRecords(loadStoredOAuthRecords());
      setSyncedMetadataMap(loadLastSyncedMetadataMap());
    };

    const onMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      const payload = event.data as {
        type?: string;
        platform?: string;
        connectedAt?: number;
        expiresAt?: number;
        syncedMetadata?: SyncedOAuthMetadataPayload | null;
      } | null;
      if (!payload || typeof payload !== 'object') return;
      if (payload.type === 'SOCIAL_OAUTH_CONNECTED' && payload.platform) {
        const plat = payload.platform.toLowerCase() as OAuthSocialPlatform;
        if (
          plat === 'facebook' ||
          plat === 'instagram' ||
          plat === 'whatsapp' ||
          plat === 'spotify'
        ) {
          const now = Date.now();
          setLocalRecords(
            saveStoredOAuthRecord(plat, {
              connectedAt: Number(payload.connectedAt) || now,
              lastRefreshedAt: now,
              expiresAt: Number(payload.expiresAt) || now + 7 * 24 * 60 * 60 * 1000,
            })
          );
          if (payload.syncedMetadata && payload.syncedMetadata.connected) {
            setSyncedMetadataMap(saveLastSyncedMetadata(plat, payload.syncedMetadata));
          }
          void loadStatuses();
        }
      }
    };

    window.addEventListener(OAUTH_UPDATED_EVENT, onOAuthUpdated);
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener(OAUTH_UPDATED_EVENT, onOAuthUpdated);
      window.removeEventListener('message', onMessage);
    };
  }, [loadStatuses]);

  const rows = useMemo(() => {
    const serverMap = new Map<OAuthSocialPlatform, SocialOAuthIntegrationStatus>();
    for (const item of serverStatuses || []) {
      serverMap.set(item.platform, item);
    }

    return MANAGED_PLATFORMS.map((spec) => {
      const serverItem = serverMap.get(spec.id);
      const localRec = localRecords[spec.id];
      const linkedApp = socialAppLinks.find((l) => l.platform === spec.id);
      const syncedMeta = syncedMetadataMap[spec.id];

      const draftHandle =
        spec.id === 'facebook'
          ? fbDraft
          : spec.id === 'instagram'
          ? igDraft
          : spec.id === 'whatsapp'
          ? waDraft
          : spDraft;

      const resolvedIdentity =
        draftHandle.trim() ||
        linkedApp?.handleOrUrl?.trim() ||
        syncedMeta?.profile?.handle ||
        syncedMeta?.profile?.displayName ||
        '';

      const channelSyncEnabled =
        spec.id === 'facebook'
          ? Boolean(socialSyncConfig.facebookEnabled)
          : spec.id === 'instagram'
          ? Boolean(socialSyncConfig.instagramEnabled)
          : spec.id === 'whatsapp'
          ? Boolean(socialSyncConfig.whatsappEnabled)
          : socialSyncConfig.spotifyEnabled !== false;

      const permissionSyncEnabled =
        spec.id === 'spotify'
          ? socialSyncConfig.syncSpotifyMetadata !== false
          : socialSyncConfig.syncMetaPublicActivity !== false;

      const releaseAutoPostTargetEnabled =
        socialSyncConfig.autoPostSyndicateTargets.includes(spec.id) ||
        Boolean(linkedApp?.enabled && linkedApp?.autoReceiveOnPost);

      const hasActiveIdentity = Boolean(
        resolvedIdentity || (linkedApp && linkedApp.enabled) || syncedMeta?.connected
      );

      const mergedRecord: StoredOAuthTokenRecord | null =
        serverItem?.connectedAt && serverItem?.expiresAt
          ? {
              connectedAt: serverItem.connectedAt,
              expiresAt: serverItem.expiresAt,
              lastRefreshedAt: serverItem.lastRefreshedAt ?? serverItem.connectedAt,
            }
          : localRec || null;

      const tokenStatus: OAuthTokenStatus = computeRecordStatus(mergedRecord, hasActiveIdentity);

      return {
        spec,
        serverItem,
        linkedApp,
        syncedMeta,
        draftHandle,
        resolvedIdentity,
        channelSyncEnabled,
        permissionSyncEnabled,
        releaseAutoPostTargetEnabled,
        hasActiveIdentity,
        tokenStatus,
        expiresAt: mergedRecord?.expiresAt ?? null,
      };
    });
  }, [
    fbDraft,
    igDraft,
    localRecords,
    serverStatuses,
    socialAppLinks,
    socialSyncConfig,
    spDraft,
    syncedMetadataMap,
    waDraft,
  ]);

  const visibleRows = useMemo(() => {
    if (filter === 'meta') return rows.filter((r) => r.spec.suite === 'Meta');
    if (filter === 'spotify') return rows.filter((r) => r.spec.suite === 'Spotify');
    return rows;
  }, [filter, rows]);

  const summary = useMemo(() => {
    const connectedCount = rows.filter(
      (r) => r.hasActiveIdentity || r.tokenStatus === 'active' || r.tokenStatus === 'expiring_soon'
    ).length;
    const oauthActiveCount = rows.filter(
      (r) => r.tokenStatus === 'active' || r.tokenStatus === 'expiring_soon'
    ).length;
    const autoPostTargetsCount = rows.filter((r) => r.releaseAutoPostTargetEnabled).length;
    return { connectedCount, oauthActiveCount, autoPostTargetsCount };
  }, [rows]);

  const setDraftForPlatform = (platform: ManagedIdentityPlatform, value: string) => {
    if (platform === 'facebook') setFbDraft(value);
    else if (platform === 'instagram') setIgDraft(value);
    else if (platform === 'whatsapp') setWaDraft(value);
    else setSpDraft(value);
  };

  const handleSaveAllHandles = async () => {
    if (!user) {
      onOpenAuth();
      return;
    }
    setSavingHandles(true);
    try {
      await Promise.all([
        onSaveIdentityHandles({
          facebookPage: fbDraft.trim().slice(0, 120),
          instagramHandle: igDraft.trim().slice(0, 80),
          whatsappNumber: waDraft.trim().slice(0, 40),
          spotifyHandle: spDraft.trim().slice(0, 120),
        }),
        onUpdateSyncConfig({
          ...socialSyncConfig,
          spotifyHandle: spDraft.trim().slice(0, 120),
        }),
      ]);
      onNotify('Meta & Spotify account identities saved to your SoundDeck profile.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save connected identities.');
    } finally {
      setSavingHandles(false);
    }
  };

  const handleToggleChannelSync = async (platform: ManagedIdentityPlatform) => {
    setSavingKey(`channel_${platform}`);
    try {
      const nextConfig: SocialSyncConfig = { ...socialSyncConfig };
      if (platform === 'facebook') nextConfig.facebookEnabled = !socialSyncConfig.facebookEnabled;
      else if (platform === 'instagram') nextConfig.instagramEnabled = !socialSyncConfig.instagramEnabled;
      else if (platform === 'whatsapp') nextConfig.whatsappEnabled = !socialSyncConfig.whatsappEnabled;
      else nextConfig.spotifyEnabled = socialSyncConfig.spotifyEnabled === false;

      await onUpdateSyncConfig(nextConfig);

      const linkedApp = socialAppLinks.find((l) => l.platform === platform);
      if (linkedApp) {
        const nextEnabled =
          platform === 'facebook'
            ? nextConfig.facebookEnabled
            : platform === 'instagram'
            ? nextConfig.instagramEnabled
            : platform === 'whatsapp'
            ? nextConfig.whatsappEnabled
            : nextConfig.spotifyEnabled !== false;
        await onUpdateSocialAppLink(linkedApp.id, { enabled: nextEnabled });
      }
      onNotify(`Updated channel synchronization state for ${platform.toUpperCase()}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update channel sync toggle.');
    } finally {
      setSavingKey(null);
    }
  };

  const handleToggleSyncPermission = async (platform: ManagedIdentityPlatform) => {
    setSavingKey(`perm_${platform}`);
    try {
      if (platform === 'spotify') {
        const nextVal = socialSyncConfig.syncSpotifyMetadata === false;
        await onUpdateSyncConfig({
          ...socialSyncConfig,
          syncSpotifyMetadata: nextVal,
        });
        onNotify(
          nextVal
            ? 'Spotify song metadata & profile sync enabled.'
            : 'Spotify song metadata sync paused.'
        );
      } else {
        const nextVal = socialSyncConfig.syncMetaPublicActivity === false;
        await onUpdateSyncConfig({
          ...socialSyncConfig,
          syncMetaPublicActivity: nextVal,
        });
        onNotify(
          nextVal
            ? 'Meta public activity & media sync enabled across Facebook, Instagram & WhatsApp.'
            : 'Meta public activity sync paused.'
        );
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update sync permission.');
    } finally {
      setSavingKey(null);
    }
  };

  const handleToggleAutoPostRelease = async (platform: ManagedIdentityPlatform) => {
    setSavingKey(`autopost_${platform}`);
    try {
      const currentTargets = socialSyncConfig.autoPostSyndicateTargets || [];
      const linkedApp = socialAppLinks.find((l) => l.platform === platform);
      const currentlyEnabled =
        currentTargets.includes(platform) ||
        Boolean(linkedApp?.enabled && linkedApp?.autoReceiveOnPost);

      const nextEnabled = !currentlyEnabled;
      const nextTargets = nextEnabled
        ? Array.from(new Set([...currentTargets, platform])).slice(0, 15)
        : currentTargets.filter((t) => t !== platform);

      await onUpdateSyncConfig({
        ...socialSyncConfig,
        autoPostSyndicateTargets: nextTargets,
        ...(nextEnabled ? { autoPublishTracks: true } : {}),
      });

      if (linkedApp) {
        await onUpdateSocialAppLink(linkedApp.id, {
          autoReceiveOnPost: nextEnabled,
          ...(nextEnabled ? { enabled: true } : {}),
        });
      } else if (nextEnabled) {
        const row = rows.find((r) => r.spec.id === platform);
        const handle = row?.resolvedIdentity;
        if (handle) {
          await onAddSocialAppLink({
            platform,
            label: `${row.spec.name} Identity`,
            handleOrUrl: handle.slice(0, 300),
            preferredForm: 'both',
            autoReceiveOnPost: true,
            enabled: true,
          });
        }
      }

      onNotify(
        nextEnabled
          ? `${platform.toUpperCase()} enabled for new studio release auto-posting.`
          : `${platform.toUpperCase()} removed from new studio release auto-posting.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update release auto-posting permission.');
    } finally {
      setSavingKey(null);
    }
  };

  const handleToggleGlobalReleaseSwitch = async (
    field: 'autoPublishTracks' | 'autoPostEnabled' | 'includeSodaCard'
  ) => {
    setSavingKey(`global_${field}`);
    try {
      const nextVal = !socialSyncConfig[field];
      await onUpdateSyncConfig({
        ...socialSyncConfig,
        [field]: nextVal,
      });
      if (field === 'autoPostEnabled') {
        onNotify(
          nextVal
            ? socialSyncConfig.autoPostWebhookUrl.trim()
              ? 'Studio release webhook auto-posting enabled.'
              : 'Release webhook auto-posting enabled — add a webhook URL below if needed.'
            : 'Studio release webhook auto-posting paused.'
        );
      } else if (field === 'autoPublishTracks') {
        onNotify(
          nextVal
            ? 'New tracks will auto-publish to connected Meta & Spotify feeds.'
            : 'Auto-publish for new tracks paused.'
        );
      } else {
        onNotify(
          nextVal
            ? 'BuymeSoda support card included in synced release drops.'
            : 'BuymeSoda card omitted from synced release drops.'
        );
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update release automation setting.');
    } finally {
      setSavingKey(null);
    }
  };

  const handleConnectOrRefreshOAuth = async (platform: ManagedIdentityPlatform) => {
    setBusyAuthPlatform(platform);
    try {
      const result = await refreshOrGetOAuthReauth(platform);
      if (result.refreshed && result.expiresAt) {
        setLocalRecords(loadStoredOAuthRecords());
        void loadStatuses();
        onNotify(`${platform.toUpperCase()} OAuth session silently refreshed.`);
        return;
      }
      if (result.configured && result.authUrl) {
        const opened = openOAuthProviderPopup(platform, result.authUrl);
        if (!opened) {
          onError(
            `Browser blocked the ${platform.toUpperCase()} authorization popup. Allow popups for SoundDeck and try again.`
          );
        } else {
          onNotify(`Opened ${platform.toUpperCase()} OAuth window to connect your account.`);
        }
        return;
      }
      onNotify(
        `You can save your ${platform.toUpperCase()} handle inline right here, or add ${result.missingEnvVars.join(' / ')} on the server for direct OAuth popup sync.`
      );
    } finally {
      setBusyAuthPlatform(null);
    }
  };

  const handleSyncPlatformNow = async (platform: ManagedIdentityPlatform) => {
    setSyncingPlatform(platform);
    try {
      const result = await fetchOAuthSyncedMetadata(platform);
      if (result.connected) {
        setSyncedMetadataMap(saveLastSyncedMetadata(platform, result));
        await onMetadataSynced?.(platform, result);
        onNotify(
          `Synced ${platform.toUpperCase()} identity & ${
            platform === 'spotify'
              ? `${result.tracks?.length || 0} track(s)`
              : `${result.sharedContent?.length || 0} shared item(s)`
          } to SoundDeck.`
        );
      } else {
        onError(
          result.warning ||
            `Connect ${platform.toUpperCase()} OAuth first to pull live metadata.`
        );
      }
    } finally {
      setSyncingPlatform(null);
    }
  };

  const handleSyncAllConnected = async () => {
    setSyncingAll(true);
    try {
      const activeOAuth = rows.filter(
        (r) => r.tokenStatus === 'active' || r.tokenStatus === 'expiring_soon'
      );
      if (activeOAuth.length === 0) {
        onNotify(
          'No active Meta or Spotify OAuth sessions found yet. Connect an account or save handles below.'
        );
        return;
      }
      let syncedCount = 0;
      for (const item of activeOAuth) {
        const res = await fetchOAuthSyncedMetadata(item.spec.id);
        if (res.connected) {
          setSyncedMetadataMap(saveLastSyncedMetadata(item.spec.id, res));
          await onMetadataSynced?.(item.spec.id, res);
          syncedCount += 1;
        }
      }
      onNotify(`Synchronized live metadata across ${syncedCount} connected account(s).`);
    } finally {
      setSyncingAll(false);
    }
  };

  return (
    <section
      aria-label="Social Identity Manager"
      className="space-y-4"
    >
      <div className="rounded-xl bg-[#13161B] border border-[#232833] overflow-hidden">
      {/* Unified Header */}
      <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#232833]">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h3 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-400" />
              <span>Social Identity Manager</span>
            </h3>
            <span className="text-xs font-mono text-slate-400">
              Meta &amp; Spotify · {summary.connectedCount}/4 linked · {summary.oauthActiveCount} OAuth live · {summary.autoPostTargetsCount} auto-posting
            </span>
          </div>
          <p className="text-xs text-slate-400 max-w-2xl">
            Manage your connected Facebook, Instagram, WhatsApp, and Spotify identities in one place. Control metadata synchronization permissions and automatic release syndication when publishing from the studio.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Interactive Filter Tabs */}
          <div
            role="tablist"
            aria-label="Filter connected social identities"
            className="inline-flex items-center bg-[#0B0D10] border border-[#232833] rounded-lg p-1"
          >
            {(
              [
                { id: 'all', label: 'All (4)' },
                { id: 'meta', label: 'Meta (3)' },
                { id: 'spotify', label: 'Spotify (1)' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filter === tab.id}
                onClick={() => setFilter(tab.id)}
                className={`min-h-[40px] px-3 py-1.5 rounded-md text-xs font-medium active:scale-95 transition-all whitespace-nowrap ${
                  filter === tab.id
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={syncingAll}
            onClick={() => void handleSyncAllConnected()}
            className="min-h-[48px] px-3.5 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-slate-100 flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-amber-400 ${syncingAll ? 'animate-spin' : ''}`} />
            <span>{syncingAll ? 'Syncing...' : 'Sync All'}</span>
          </button>

          <button
            type="button"
            disabled={savingHandles}
            onClick={() => void handleSaveAllHandles()}
            className="min-h-[48px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-50 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{user ? (savingHandles ? 'Saving...' : 'Save Identities') : 'Sign In to Sync'}</span>
          </button>
        </div>
      </div>

      {/* Column Guide (Desktop) */}
      <div className="hidden lg:grid lg:grid-cols-12 gap-4 px-5 py-2.5 bg-[#0B0D10]/70 border-b border-[#232833] text-[11px] font-medium text-slate-400">
        <div className="lg:col-span-4">Connected Account &amp; OAuth State</div>
        <div className="lg:col-span-3">Identity Handle / Page URL</div>
        <div className="lg:col-span-3">Sync Permissions</div>
        <div className="lg:col-span-2 text-right">Release Auto-Post</div>
      </div>

      {/* Unified Hairline-Separated Identity Rows */}
      <div className="divide-y divide-[#232833]">
        {visibleRows.map((row) => {
          const { spec, syncedMeta, tokenStatus, expiresAt } = row;
          const isOAuthLive = tokenStatus === 'active' || tokenStatus === 'expiring_soon';
          const isAuthBusy = busyAuthPlatform === spec.id;
          const isSyncBusy = syncingPlatform === spec.id;

          const statusText =
            tokenStatus === 'active'
              ? `OAuth Active · ${formatTokenTtl(expiresAt)}`
              : tokenStatus === 'expiring_soon'
              ? `Expiring Soon · ${formatTokenTtl(expiresAt)}`
              : row.hasActiveIdentity
              ? 'Linked via handle · OAuth ready'
              : 'Not connected yet';

          const statusColor =
            tokenStatus === 'active'
              ? 'text-emerald-400'
              : tokenStatus === 'expiring_soon'
              ? 'text-amber-400'
              : row.hasActiveIdentity
              ? 'text-sky-400'
              : 'text-slate-500';

          const metadataSummary = syncedMeta?.connected
            ? spec.id === 'spotify'
              ? `${syncedMeta.profile?.displayName || 'Spotify Artist'} · ${
                  syncedMeta.tracks?.length || 0
                } synced track(s)`
              : `${syncedMeta.profile?.handle || syncedMeta.profile?.displayName || spec.name} · ${
                  syncedMeta.sharedContent?.length || 0
                } synced item(s)`
            : null;

          return (
            <div
              key={spec.id}
              className="px-5 py-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center hover:bg-[#171B22]/60 transition-colors"
            >
              {/* 1. Account & OAuth Actions */}
              <div className="lg:col-span-4 flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-lg bg-[#0B0D10] border border-[#232833] flex items-center justify-center shrink-0 mt-0.5">
                  <IdentityIcon platform={spec.id} className={`w-4 h-4 ${spec.accentText}`} />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-sm font-semibold text-slate-100">{spec.name}</span>
                    <span className="text-xs text-slate-500">· {spec.suite}</span>
                    {syncedMeta?.profile?.profileUrl && (
                      <a
                        href={syncedMeta.profile.profileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-amber-400 hover:text-amber-300 inline-flex items-center gap-0.5"
                        title={`Open ${spec.name} profile`}
                      >
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                  <div className={`text-xs font-mono truncate ${statusColor}`}>{statusText}</div>
                  {metadataSummary && (
                    <div className="text-xs text-slate-400 truncate">{metadataSummary}</div>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isAuthBusy}
                      onClick={() => void handleConnectOrRefreshOAuth(spec.id)}
                      className="min-h-[44px] px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-50"
                    >
                      <Link2 className={`w-3.5 h-3.5 ${isAuthBusy ? 'animate-pulse text-amber-400' : 'text-amber-400'}`} />
                      <span>
                        {isAuthBusy
                          ? 'Opening...'
                          : isOAuthLive
                          ? 'Refresh OAuth'
                          : 'Connect OAuth'}
                      </span>
                    </button>

                    {isOAuthLive && (
                      <button
                        type="button"
                        disabled={isSyncBusy}
                        onClick={() => void handleSyncPlatformNow(spec.id)}
                        className="min-h-[44px] px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-amber-300 inline-flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-50"
                      >
                        <Download className={`w-3.5 h-3.5 ${isSyncBusy ? 'animate-pulse' : ''}`} />
                        <span>{isSyncBusy ? 'Syncing...' : 'Pull Metadata'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* 2. Handle / URL Field */}
              <div className="lg:col-span-3 space-y-1">
                <label
                  htmlFor={`identity_handle_${spec.id}`}
                  className="block text-xs text-slate-400 lg:hidden"
                >
                  {spec.name} Handle or URL
                </label>
                <input
                  id={`identity_handle_${spec.id}`}
                  type="text"
                  value={row.draftHandle}
                  maxLength={spec.maxLength}
                  placeholder={spec.placeholder}
                  onChange={(e) => setDraftForPlatform(spec.id, e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
                />
                <div className="text-[11px] text-slate-500 truncate">{spec.subtitle}</div>
              </div>

              {/* 3. Synchronization Permissions */}
              <div className="lg:col-span-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-200">Account Sync Active</div>
                    <div className="text-[11px] text-slate-400 truncate">
                      Include {spec.name} in Social Hub feed sync
                    </div>
                  </div>
                  <IdentitySwitch
                    checked={row.channelSyncEnabled}
                    disabled={savingKey === `channel_${spec.id}`}
                    label={`Toggle ${spec.name} account sync`}
                    onToggle={() => void handleToggleChannelSync(spec.id)}
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-200">
                      {spec.id === 'spotify' ? 'Metadata Sync' : 'Activity Sync'}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">{spec.syncScopeLabel}</div>
                  </div>
                  <IdentitySwitch
                    checked={row.permissionSyncEnabled}
                    disabled={savingKey === `perm_${spec.id}`}
                    label={`Toggle ${spec.syncScopeLabel} for ${spec.name}`}
                    onToggle={() => void handleToggleSyncPermission(spec.id)}
                  />
                </div>
              </div>

              {/* 4. Auto-Posting for New Studio Releases */}
              <div className="lg:col-span-2 flex items-center justify-between lg:justify-end gap-3">
                <div className="lg:text-right">
                  <div className="text-xs font-medium text-slate-200">Release Auto-Post</div>
                  <div className="text-[11px] text-slate-400">
                    {row.releaseAutoPostTargetEnabled ? 'Enabled for new drops' : 'Manual only'}
                  </div>
                </div>
                <IdentitySwitch
                  checked={row.releaseAutoPostTargetEnabled}
                  disabled={savingKey === `autopost_${spec.id}`}
                  label={`Toggle ${spec.releasePermissionLabel} for ${spec.name}`}
                  onToggle={() => void handleToggleAutoPostRelease(spec.id)}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Unified Studio Release Automation Footer */}
      <div className="px-5 py-4 bg-[#0B0D10] border-t border-[#232833] flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
          <div className="flex items-center justify-between gap-3 px-3 py-1.5 rounded-lg bg-[#13161B] border border-[#232833]">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-100">Auto-Publish Releases</div>
              <div className="text-[11px] text-slate-400 truncate">
                Cross-post new tracks to enabled feeds
              </div>
            </div>
            <IdentitySwitch
              checked={Boolean(socialSyncConfig.autoPublishTracks)}
              disabled={savingKey === 'global_autoPublishTracks'}
              label="Toggle auto-publish for new studio tracks"
              onToggle={() => void handleToggleGlobalReleaseSwitch('autoPublishTracks')}
            />
          </div>

          <div className="flex items-center justify-between gap-3 px-3 py-1.5 rounded-lg bg-[#13161B] border border-[#232833]">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-100">Webhook Syndication</div>
              <div className="text-[11px] text-slate-400 truncate">
                {socialSyncConfig.autoPostWebhookUrl.trim()
                  ? 'Triggers on DAW project save'
                  : 'Needs webhook URL below'}
              </div>
            </div>
            <IdentitySwitch
              checked={Boolean(socialSyncConfig.autoPostEnabled)}
              disabled={savingKey === 'global_autoPostEnabled'}
              label="Toggle webhook auto-posting on new studio releases"
              onToggle={() => void handleToggleGlobalReleaseSwitch('autoPostEnabled')}
            />
          </div>

          <div className="flex items-center justify-between gap-3 px-3 py-1.5 rounded-lg bg-[#13161B] border border-[#232833]">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-100">BuymeSoda Support Tag</div>
              <div className="text-[11px] text-slate-400 truncate">
                Attach tip card to auto-posted drops
              </div>
            </div>
            <IdentitySwitch
              checked={Boolean(socialSyncConfig.includeSodaCard)}
              disabled={savingKey === 'global_includeSodaCard'}
              label="Toggle BuymeSoda support card on auto-posted releases"
              onToggle={() => void handleToggleGlobalReleaseSwitch('includeSodaCard')}
            />
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {socialSyncConfig.autoPostEnabled && !socialSyncConfig.autoPostWebhookUrl.trim() && onJumpToWebhookRelay && (
            <button
              type="button"
              onClick={onJumpToWebhookRelay}
              className="min-h-[48px] px-3.5 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-amber-500/40 text-xs font-medium text-amber-300 flex items-center gap-1.5 active:scale-95 transition-all whitespace-nowrap"
            >
              <Webhook className="w-3.5 h-3.5" />
              <span>Configure Webhook</span>
            </button>
          )}
          <div className="text-xs text-slate-400 flex items-center gap-1.5 px-2">
            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>{user ? 'Synced to Firebase' : 'Saved locally'}</span>
          </div>
        </div>
      </div>
      </div>

      {/* Social Integration Health Panel & Auto-Sync Encrypted Vault Setup */}
      <SocialIntegrationHealthPanel
        user={user}
        onStatusChanged={() => void loadStatuses()}
        onOpenAuth={onOpenAuth}
        onNotify={onNotify}
        onError={onError}
      />

      {/* Activity Stream Card — Meta & Spotify Webhook Listeners */}
      <SocialActivityStreamCard
        user={user}
        activeTrackTitle={activeTrackTitle}
        studioBpm={studioBpm}
        creatorName={profile?.displayName || user?.displayName || 'SoundDeck Creator'}
        syncSpotifyEnabled={socialSyncConfig.syncSpotifyMetadata !== false}
        syncMetaEnabled={socialSyncConfig.syncMetaPublicActivity !== false}
        syncedMetadataMap={syncedMetadataMap}
        handles={{
          facebook: fbDraft,
          instagram: igDraft,
          whatsapp: waDraft,
          spotify: spDraft,
        }}
        onMetadataSynced={onMetadataSynced}
        onNotify={onNotify}
        onError={onError}
        onOpenAuth={onOpenAuth}
      />
    </section>
  );
}
