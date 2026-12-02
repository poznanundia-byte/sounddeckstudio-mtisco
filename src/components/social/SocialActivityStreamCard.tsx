import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Disc3,
  ExternalLink,
  Instagram,
  MessageCircle,
  Radio,
  RefreshCw,
  Send,
  Share2,
  Webhook,
} from 'lucide-react';
import { copyTextSafely } from '../../assets/studioAssets';
import {
  OAUTH_UPDATED_EVENT,
  fetchSocialActivityStream,
  sendWebhookActivityEvent,
  type OAuthSocialPlatform,
  type SocialActivityStreamItem,
  type SocialActivityStreamPlatform,
  type SocialActivityStreamResponse,
  type SyncedOAuthMetadataPayload,
} from '../../utils/socialOAuthClient';

interface SocialActivityStreamCardProps {
  user: User | null;
  activeTrackTitle?: string;
  studioBpm?: number;
  creatorName?: string;
  syncSpotifyEnabled: boolean;
  syncMetaEnabled: boolean;
  syncedMetadataMap: Partial<Record<OAuthSocialPlatform, SyncedOAuthMetadataPayload>>;
  handles: {
    facebook?: string;
    instagram?: string;
    whatsapp?: string;
    spotify?: string;
  };
  onMetadataSynced?: (
    platform: OAuthSocialPlatform,
    data: SyncedOAuthMetadataPayload
  ) => Promise<void> | void;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
  onOpenAuth: () => void;
}

type StreamFilter = 'all' | 'song_release' | 'shared_content';

function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function StreamPlatformIcon({
  platform,
  className,
}: {
  platform: SocialActivityStreamPlatform;
  className?: string;
}) {
  switch (platform) {
    case 'spotify':
      return <Disc3 className={className} />;
    case 'instagram':
      return <Instagram className={className} />;
    case 'whatsapp':
      return <MessageCircle className={className} />;
    case 'facebook':
    case 'meta':
      return <Share2 className={className} />;
  }
}

function getPlatformMeta(platform: SocialActivityStreamPlatform): {
  label: string;
  accent: string;
} {
  switch (platform) {
    case 'spotify':
      return { label: 'Spotify', accent: 'text-green-400' };
    case 'instagram':
      return { label: 'Instagram', accent: 'text-pink-400' };
    case 'whatsapp':
      return { label: 'WhatsApp', accent: 'text-emerald-400' };
    case 'facebook':
      return { label: 'Facebook', accent: 'text-sky-400' };
    case 'meta':
      return { label: 'Meta', accent: 'text-sky-400' };
  }
}

export function SocialActivityStreamCard({
  user,
  activeTrackTitle = 'Midnight Studio Loop',
  studioBpm = 112,
  creatorName = 'SoundDeck Creator',
  syncSpotifyEnabled,
  syncMetaEnabled,
  syncedMetadataMap,
  handles,
  onMetadataSynced,
  onNotify,
  onError,
  onOpenAuth,
}: SocialActivityStreamCardProps) {
  const [filter, setFilter] = useState<StreamFilter>('all');
  const [streamData, setStreamData] = useState<SocialActivityStreamResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showListeners, setShowListeners] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [testingTarget, setTestingTarget] = useState<'spotify' | 'meta' | null>(null);
  const [savingItemId, setSavingItemId] = useState<string | null>(null);
  const [savedItemIds, setSavedItemIds] = useState<Record<string, boolean>>({});
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  const loadStream = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    const res = await fetchSocialActivityStream({ limit: 30 });
    if (res.ok && res.data) {
      setStreamData(res.data);
      setLoadError(null);
    } else {
      setLoadError(res.error || 'Could not reach webhook listener.');
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void loadStream(false);

    const onUpdated = () => {
      void loadStream(false);
    };
    const onFocus = () => {
      if (typeof document === 'undefined' || !document.hidden) {
        void loadStream(false);
      }
    };

    window.addEventListener(OAUTH_UPDATED_EVENT, onUpdated);
    window.addEventListener('focus', onFocus);
    const interval = window.setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        void loadStream(false);
      }
    }, 30_000);

    return () => {
      window.removeEventListener(OAUTH_UPDATED_EVENT, onUpdated);
      window.removeEventListener('focus', onFocus);
      window.clearInterval(interval);
    };
  }, [loadStream]);

  // Combine live backend webhook stream + any locally cached OAuth metadata items not yet on server memory
  const combinedItems = useMemo(() => {
    const map = new Map<string, SocialActivityStreamItem>();
    for (const item of streamData?.items || []) {
      map.set(item.id, item);
    }

    const spotifyMeta = syncedMetadataMap.spotify;
    if (spotifyMeta?.connected && Array.isArray(spotifyMeta.tracks)) {
      for (const trk of spotifyMeta.tracks) {
        const id = `sp_oauth_${trk.id}`;
        if (!map.has(id)) {
          map.set(id, {
            id,
            kind: 'song_release',
            platform: 'spotify',
            source: 'oauth_sync',
            title: trk.title,
            subtitle: trk.album ? `${trk.artist} · ${trk.album}` : trk.artist,
            body: trk.album
              ? `Synced from Spotify (${trk.album})`
              : 'Synced from connected Spotify profile',
            authorName: trk.artist,
            authorHandle: spotifyMeta.profile?.handle,
            album: trk.album,
            mediaUrl: trk.albumArtUrl,
            externalUrl: trk.externalUrl,
            createdAtIso: new Date(spotifyMeta.syncedAt || Date.now()).toISOString(),
          });
        }
      }
    }

    for (const plat of ['instagram', 'facebook', 'whatsapp'] as const) {
      const metaPayload = syncedMetadataMap[plat];
      if (metaPayload?.connected && Array.isArray(metaPayload.sharedContent)) {
        for (const content of metaPayload.sharedContent) {
          const id = `meta_oauth_${plat}_${content.id}`;
          if (!map.has(id)) {
            map.set(id, {
              id,
              kind: 'shared_content',
              platform: plat,
              source: 'oauth_sync',
              title: content.title,
              subtitle:
                metaPayload.profile?.pageName ||
                metaPayload.profile?.handle ||
                plat.toUpperCase(),
              body: content.caption,
              authorName: metaPayload.profile?.displayName || 'Meta Creator',
              authorHandle: metaPayload.profile?.handle,
              mediaUrl: content.mediaUrl,
              externalUrl: content.permalink,
              createdAtIso:
                content.publishedAt || new Date(metaPayload.syncedAt || Date.now()).toISOString(),
            });
          }
        }
      }
    }

    return Array.from(map.values())
      .filter((item) => {
        if (item.platform === 'spotify' && !syncSpotifyEnabled) return false;
        if (
          (item.platform === 'meta' ||
            item.platform === 'facebook' ||
            item.platform === 'instagram' ||
            item.platform === 'whatsapp') &&
          !syncMetaEnabled
        ) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          new Date(b.createdAtIso).getTime() - new Date(a.createdAtIso).getTime()
      );
  }, [streamData, syncedMetadataMap, syncSpotifyEnabled, syncMetaEnabled]);

  const counts = useMemo(() => {
    const songReleases = combinedItems.filter((i) => i.kind === 'song_release').length;
    const sharedContent = combinedItems.filter((i) => i.kind === 'shared_content').length;
    return {
      total: combinedItems.length,
      songReleases,
      sharedContent,
    };
  }, [combinedItems]);

  const visibleItems = useMemo(() => {
    if (filter === 'all') return combinedItems;
    return combinedItems.filter((item) => item.kind === filter);
  }, [combinedItems, filter]);

  const fallbackOrigin =
    typeof window !== 'undefined' ? window.location.origin : '';
  const metaWebhookUrl =
    streamData?.webhookUrls?.meta || `${fallbackOrigin}/api/social/webhook/meta`;
  const spotifyWebhookUrl =
    streamData?.webhookUrls?.spotify || `${fallbackOrigin}/api/social/webhook/spotify`;

  const handleCopyValue = async (key: string, value: string, label: string) => {
    const ok = await copyTextSafely(value);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
      onNotify(`Copied ${label} to clipboard.`);
    } else {
      onError(`Could not copy ${label}.`);
    }
  };

  const handleSendTestWebhook = async (target: 'spotify' | 'meta') => {
    setTestingTarget(target);
    try {
      if (target === 'spotify') {
        const res = await sendWebhookActivityEvent('spotify', {
          trackTitle: activeTrackTitle || 'Midnight Studio Loop',
          artist: creatorName || 'SoundDeck Creator',
          album: 'SoundDeck Studio Sessions',
          bpm: studioBpm || 112,
          authorHandle: handles.spotify || '@sounddeck.studio',
          body: `Public track release webhook received for "${
            activeTrackTitle || 'Midnight Studio Loop'
          }" (${studioBpm || 112} BPM).`,
          externalUrl:
            handles.spotify && handles.spotify.startsWith('http')
              ? handles.spotify
              : 'https://open.spotify.com/',
        });
        if (!res.ok) {
          onError(res.error || 'Spotify webhook test failed.');
          return;
        }
        await loadStream(true);
        onNotify('Spotify release webhook received and added to Activity Stream.');
      } else {
        const igHandle = handles.instagram?.trim();
        const fbPage = handles.facebook?.trim();
        const useInstagram = Boolean(igHandle);
        const res = await sendWebhookActivityEvent('meta', {
          object: useInstagram ? 'instagram' : 'page',
          entry: [
            {
              id: 'sounddeck_meta_webhook',
              time: Math.floor(Date.now() / 1000),
              changes: [
                {
                  field: useInstagram ? 'media' : 'feed',
                  value: {
                    title: `${useInstagram ? 'Instagram Reel' : 'Facebook Page Share'} · ${
                      activeTrackTitle || 'Midnight Studio Loop'
                    }`,
                    message: `Shared studio update for "${
                      activeTrackTitle || 'Midnight Studio Loop'
                    }" (${studioBpm || 112} BPM) via ${
                      useInstagram ? igHandle : fbPage || 'Meta Creator Page'
                    }.`,
                    from: {
                      name: creatorName || 'SoundDeck Creator',
                      username: (igHandle || fbPage || 'sounddeck.studio').replace(/^@/, ''),
                    },
                    permalink_url: useInstagram
                      ? 'https://www.instagram.com/'
                      : 'https://www.facebook.com/',
                  },
                },
              ],
            },
          ],
        });
        if (!res.ok) {
          onError(res.error || 'Meta webhook test failed.');
          return;
        }
        await loadStream(true);
        onNotify('Meta public activity webhook received and added to Activity Stream.');
      }
    } finally {
      setTestingTarget(null);
    }
  };

  const handleSaveToProfile = async (item: SocialActivityStreamItem) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    if (!onMetadataSynced) return;
    setSavingItemId(item.id);
    try {
      const targetPlatform: OAuthSocialPlatform =
        item.platform === 'meta' ? 'facebook' : item.platform;
      if (item.kind === 'song_release' || targetPlatform === 'spotify') {
        await onMetadataSynced('spotify', {
          platform: 'spotify',
          connected: true,
          syncedAt: Date.now(),
          profile: {
            displayName: item.authorName,
            handle: item.authorHandle,
            profileUrl: item.externalUrl,
          },
          tracks: [
            {
              id: item.id,
              title: item.title,
              artist: item.authorName,
              album: item.album || 'Studio Release',
              externalUrl: item.externalUrl,
              albumArtUrl: item.mediaUrl,
            },
          ],
        });
      } else {
        await onMetadataSynced(targetPlatform, {
          platform: targetPlatform,
          connected: true,
          syncedAt: Date.now(),
          profile: {
            displayName: item.authorName,
            handle: item.authorHandle,
            profileUrl: item.externalUrl,
          },
          sharedContent: [
            {
              id: item.id,
              platform: targetPlatform,
              title: item.title,
              caption: item.body,
              mediaUrl: item.mediaUrl,
              permalink: item.externalUrl,
              publishedAt: item.createdAtIso,
            },
          ],
        });
      }
      setSavedItemIds((prev) => ({ ...prev, [item.id]: true }));
    } finally {
      setSavingItemId(null);
    }
  };

  const sourceLabel = (source: SocialActivityStreamItem['source']) => {
    switch (source) {
      case 'webhook':
        return 'Webhook Event';
      case 'oauth_sync':
        return 'OAuth Sync';
      case 'omnichannel':
        return 'Public Feed';
    }
  };

  return (
    <div
      aria-label="Activity Stream"
      className="rounded-xl bg-[#13161B] border border-[#232833] overflow-hidden"
    >
      {/* Card Header */}
      <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#232833]">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h4 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
              <Radio className="w-4 h-4 text-amber-400" />
              <span>Activity Stream</span>
            </h4>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              Meta &amp; Spotify Webhooks · {counts.songReleases} release(s) · {counts.sharedContent} shared item(s)
            </span>
          </div>
          <p className="text-xs text-slate-400 max-w-2xl">
            Live public song releases from Spotify and shared posts/reels from Meta webhooks. Save any incoming item directly into your SoundDeck studio projects or campaigns.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Stream Category Filter Tabs */}
          <div
            role="tablist"
            aria-label="Filter webhook activity stream"
            className="inline-flex items-center bg-[#0B0D10] border border-[#232833] rounded-lg p-1"
          >
            {(
              [
                { id: 'all', label: `All (${counts.total})` },
                { id: 'song_release', label: `Song Releases (${counts.songReleases})` },
                { id: 'shared_content', label: `Shared Content (${counts.sharedContent})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filter === tab.id}
                onClick={() => setFilter(tab.id)}
                className={`min-h-[40px] px-3 py-1.5 rounded-md text-xs font-medium active:scale-95 transition-all whitespace-nowrap tabular-nums ${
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
            onClick={() => setShowListeners((v) => !v)}
            className="min-h-[44px] px-3 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-200 flex items-center gap-1.5 active:scale-95 transition-all whitespace-nowrap"
          >
            <Webhook className="w-3.5 h-3.5 text-amber-400" />
            <span>Webhook Listeners</span>
            {showListeners ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadStream(true)}
            className="min-h-[44px] px-3.5 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-slate-100 flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-amber-400 ${refreshing ? 'animate-spin' : ''}`}
            />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Expandable Backend Webhook Endpoint Configuration & Live Test Bar */}
      {showListeners && (
        <div className="p-4 bg-[#0B0D10] border-b border-[#232833] space-y-3">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {/* Meta Webhook Endpoint */}
            <div className="p-3 rounded-lg bg-[#13161B] border border-[#232833] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-sky-400 flex items-center gap-1.5">
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Meta App Webhook Listener (FB · IG · WA)</span>
                </span>
                <span className="text-[11px] font-mono text-slate-400">
                  Verify Token: {streamData?.verifyTokenHint || 'sounddeck_social_verify'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 min-w-0 px-2.5 py-2 rounded bg-[#0B0D10] border border-[#232833] text-[11px] font-mono text-slate-300 truncate">
                  {metaWebhookUrl}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyValue('meta_wh', metaWebhookUrl, 'Meta webhook URL')}
                  className="min-h-[44px] px-3 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-slate-200 flex items-center gap-1.5 active:scale-95 transition-all shrink-0"
                >
                  {copiedKey === 'meta_wh' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>{copiedKey === 'meta_wh' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[11px] text-slate-400">
                  Supports Meta Graph challenge &amp; entry.changes payloads.
                </span>
                <button
                  type="button"
                  disabled={testingTarget !== null}
                  onClick={() => void handleSendTestWebhook('meta')}
                  className="min-h-[44px] px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-sky-300 flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-50 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{testingTarget === 'meta' ? 'Sending...' : 'Test Meta Webhook'}</span>
                </button>
              </div>
            </div>

            {/* Spotify Webhook Endpoint */}
            <div className="p-3 rounded-lg bg-[#13161B] border border-[#232833] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-green-400 flex items-center gap-1.5">
                  <Disc3 className="w-3.5 h-3.5" />
                  <span>Spotify Release Webhook Listener</span>
                </span>
                <span className="text-[11px] font-mono text-slate-400">
                  POST track / album JSON
                </span>
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 min-w-0 px-2.5 py-2 rounded bg-[#0B0D10] border border-[#232833] text-[11px] font-mono text-slate-300 truncate">
                  {spotifyWebhookUrl}
                </code>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyValue('spotify_wh', spotifyWebhookUrl, 'Spotify webhook URL')
                  }
                  className="min-h-[44px] px-3 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-slate-200 flex items-center gap-1.5 active:scale-95 transition-all shrink-0"
                >
                  {copiedKey === 'spotify_wh' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>{copiedKey === 'spotify_wh' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[11px] text-slate-400">
                  Ingests Spotify release/track payloads into this live stream.
                </span>
                <button
                  type="button"
                  disabled={testingTarget !== null}
                  onClick={() => void handleSendTestWebhook('spotify')}
                  className="min-h-[44px] px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-green-300 flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-50 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {testingTarget === 'spotify' ? 'Sending...' : 'Test Spotify Webhook'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sync Permission Notice if paused */}
      {(!syncSpotifyEnabled || !syncMetaEnabled) && (
        <div className="px-5 py-2.5 bg-[#0B0D10]/70 border-b border-[#232833] text-xs text-amber-300 flex items-center gap-2">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>
            {!syncSpotifyEnabled && !syncMetaEnabled
              ? 'Spotify and Meta activity sync permissions are currently paused in Social Identity Manager above.'
              : !syncSpotifyEnabled
              ? 'Spotify track metadata sync is currently paused above; Spotify items are hidden.'
              : 'Meta public activity sync is currently paused above; Facebook/Instagram/WhatsApp items are hidden.'}
          </span>
        </div>
      )}

      {/* Error State */}
      {loadError && !loading && (
        <div className="px-5 py-3 bg-red-950/30 border-b border-[#232833] flex items-center justify-between gap-3 text-xs text-red-200">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{loadError}</span>
          </span>
          <button
            type="button"
            onClick={() => void loadStream(true)}
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-slate-100 active:scale-95 transition-all shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading ? (
        <div className="p-5 space-y-3">
          <div className="h-16 rounded-lg bg-[#0B0D10] animate-pulse" />
          <div className="h-16 rounded-lg bg-[#0B0D10] animate-pulse" />
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="p-6 text-center space-y-3">
          <p className="text-xs text-slate-400 max-w-lg mx-auto">
            {filter === 'song_release'
              ? 'No public Spotify song releases received yet. Pull Metadata from a connected Spotify OAuth account or open Webhook Listeners to send a test release webhook.'
              : filter === 'shared_content'
              ? 'No Meta public shared posts received yet. Share a campaign from Social Hub, sync Meta OAuth, or test the Meta webhook listener.'
              : 'No webhook or synced activity items match your active sync permissions yet.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={testingTarget !== null}
              onClick={() =>
                void handleSendTestWebhook(filter === 'shared_content' ? 'meta' : 'spotify')
              }
              className="min-h-[44px] px-3.5 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-amber-300 inline-flex items-center gap-1.5 active:scale-95 transition-all"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {filter === 'shared_content'
                  ? 'Send Test Meta Webhook'
                  : 'Send Test Spotify Release'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowListeners(true)}
              className="min-h-[44px] px-3.5 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-300 inline-flex items-center gap-1.5 active:scale-95 transition-all"
            >
              <Webhook className="w-3.5 h-3.5 text-slate-400" />
              <span>View Webhook URLs</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-[#232833]">
          {visibleItems.map((item) => {
            const platMeta = getPlatformMeta(item.platform);
            const showThumb = Boolean(item.mediaUrl && !brokenImages[item.id]);
            const isSaving = savingItemId === item.id;
            const isSaved = Boolean(savedItemIds[item.id]);

            return (
              <div
                key={item.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#171B22]/60 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="w-11 h-11 rounded-lg bg-[#0B0D10] border border-[#232833] overflow-hidden flex items-center justify-center shrink-0 mt-0.5">
                    {showThumb ? (
                      <img
                        src={item.mediaUrl}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenImages((prev) => ({ ...prev, [item.id]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <StreamPlatformIcon
                        platform={item.platform}
                        className={`w-4 h-4 ${platMeta.accent}`}
                      />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-sm font-semibold text-slate-100 truncate">
                        {item.title}
                      </span>
                      {item.externalUrl && (
                        <a
                          href={item.externalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-amber-400 hover:text-amber-300 inline-flex items-center gap-1 shrink-0"
                          title={`Open on ${platMeta.label}`}
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>

                    <div className="text-xs font-mono text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums">
                      <span className={platMeta.accent}>
                        {item.kind === 'song_release' ? 'Song Release' : 'Shared Content'}
                      </span>
                      <span>· {platMeta.label}</span>
                      <span>· {sourceLabel(item.source)}</span>
                      <span>· {item.authorName}</span>
                      {item.authorHandle && <span>({item.authorHandle})</span>}
                      {item.album && <span>· {item.album}</span>}
                      {item.bpm && <span>· {item.bpm} BPM</span>}
                      <span>· {formatRelativeTime(item.createdAtIso)}</span>
                    </div>

                    <p className="text-xs text-slate-300 line-clamp-2">{item.body}</p>
                  </div>
                </div>

                {onMetadataSynced && (
                  <div className="flex items-center gap-2 shrink-0 sm:pl-2">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void handleSaveToProfile(item)}
                      className="min-h-[44px] px-3.5 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-50 whitespace-nowrap"
                    >
                      {isSaved ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <BookmarkPlus className="w-3.5 h-3.5 text-amber-400" />
                      )}
                      <span>
                        {isSaving
                          ? 'Saving...'
                          : isSaved
                          ? 'Saved'
                          : item.kind === 'song_release'
                          ? 'Save Release'
                          : 'Save to Campaigns'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
