import { safeApiFetch } from '../services/apiClient';
import { logOAuthEvent, recordPendingOAuthAttempt } from './socialOAuthLogger';

export type OAuthSocialPlatform =
  | 'instagram'
  | 'x'
  | 'tiktok'
  | 'youtube'
  | 'facebook'
  | 'whatsapp'
  | 'spotify';

export type OAuthTokenStatus = 'active' | 'expiring_soon' | 'expired' | 'disconnected';

export interface OAuthSecretRequirementStatus {
  envName: string;
  configured: boolean;
  optionalForPublicId?: boolean;
}

export type OAuthAuthMode = 'authorization_code' | 'pkce_public' | 'token_fragment';
export type OAuthClientIdSource = 'server_env' | 'firebase_vault' | 'user_client_id' | 'none';

export interface SocialOAuthIntegrationStatus {
  platform: OAuthSocialPlatform;
  providerName: string;
  configured: boolean;
  hasClientSecret?: boolean;
  hasApiKey?: boolean;
  apiKeyHint?: string;
  clientIdSource?: OAuthClientIdSource;
  savedPublicClientId?: string;
  authMode?: OAuthAuthMode;
  requiredSecrets?: OAuthSecretRequirementStatus[];
  missingEnvVars: string[];
  redirectUri: string;
  devRedirectUri?: string;
  sharedRedirectUri?: string;
  developerPortalUrl?: string;
  scopes: string[];
  tokenStatus: OAuthTokenStatus;
  connectedAt: number | null;
  expiresAt: number | null;
  lastRefreshedAt: number | null;
  hasRefreshToken: boolean;
}

export interface StoredOAuthTokenRecord {
  connectedAt: number;
  expiresAt: number;
  lastRefreshedAt?: number;
}

const STORAGE_RECORDS_KEY = 'sounddeck_social_oauth_records';
const STORAGE_CONNECTED_KEY = 'sounddeck_social_oauth_connected';
const STORAGE_PUBLIC_CLIENT_IDS_KEY = 'sounddeck_social_public_client_ids';
export const OAUTH_UPDATED_EVENT = 'sounddeck-oauth-updated';

const STORAGE_SYNCED_META_KEY = 'sounddeck_social_oauth_synced_meta';

export interface SyncedTrackMetadata {
  id: string;
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
  previewUrl?: string;
  externalUrl?: string;
  albumArtUrl?: string;
  popularity?: number;
  source?: 'top_tracks' | 'recently_played';
}

export interface SyncedSocialContentItem {
  id: string;
  platform: OAuthSocialPlatform;
  title: string;
  caption: string;
  mediaType?: string;
  mediaUrl?: string;
  permalink?: string;
  publishedAt?: string;
}

export interface SyncedOAuthMetadataPayload {
  ok?: boolean;
  platform: OAuthSocialPlatform;
  connected: boolean;
  syncedAt: number;
  profile?: {
    externalId?: string;
    displayName?: string;
    handle?: string;
    profileUrl?: string;
    avatarUrl?: string;
    pageName?: string;
    followersCount?: number;
  };
  tracks?: SyncedTrackMetadata[];
  sharedContent?: SyncedSocialContentItem[];
  warning?: string;
}

export const OAUTH_PLATFORM_LIST: readonly OAuthSocialPlatform[] = [
  'spotify',
  'instagram',
  'facebook',
  'whatsapp',
  'x',
  'tiktok',
  'youtube',
];

export function isTrustedOAuthOrigin(origin: string): boolean {
  if (!origin) return false;
  if (typeof window !== 'undefined' && origin === window.location.origin) return true;
  return origin.endsWith('.run.app') || origin.includes('localhost');
}

export function loadStoredOAuthRecords(): Partial<
  Record<OAuthSocialPlatform, StoredOAuthTokenRecord>
> {
  try {
    const raw = localStorage.getItem(STORAGE_RECORDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<
        Record<OAuthSocialPlatform, StoredOAuthTokenRecord>
      >;
      if (parsed && typeof parsed === 'object') return parsed;
    }
    // Migrate legacy boolean map if present
    const legacyRaw = localStorage.getItem(STORAGE_CONNECTED_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as Record<string, boolean>;
      const migrated: Partial<Record<OAuthSocialPlatform, StoredOAuthTokenRecord>> = {};
      const now = Date.now();
      for (const plat of OAUTH_PLATFORM_LIST) {
        if (legacy?.[plat]) {
          migrated[plat] = {
            connectedAt: now,
            lastRefreshedAt: now,
            expiresAt: now + 7 * 24 * 60 * 60 * 1000,
          };
        }
      }
      return migrated;
    }
  } catch {
    // ignore
  }
  return {};
}

export function saveStoredOAuthRecord(
  platform: OAuthSocialPlatform,
  record: StoredOAuthTokenRecord | null
): Partial<Record<OAuthSocialPlatform, StoredOAuthTokenRecord>> {
  const current = loadStoredOAuthRecords();
  const next = { ...current };
  if (record) {
    next[platform] = record;
  } else {
    delete next[platform];
  }
  try {
    localStorage.setItem(STORAGE_RECORDS_KEY, JSON.stringify(next));
    const legacyBoolMap: Record<string, boolean> = {};
    for (const plat of OAUTH_PLATFORM_LIST) {
      const rec = next[plat];
      legacyBoolMap[plat] = Boolean(rec && rec.expiresAt > Date.now());
    }
    localStorage.setItem(STORAGE_CONNECTED_KEY, JSON.stringify(legacyBoolMap));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(OAUTH_UPDATED_EVENT, { detail: { platform } }));
    }
  } catch {
    // ignore storage quota
  }
  return next;
}

export function computeRecordStatus(
  record?: StoredOAuthTokenRecord | null,
  hasActiveIntegration?: boolean
): OAuthTokenStatus {
  const now = Date.now();
  if (record && Number.isFinite(record.expiresAt)) {
    if (record.expiresAt <= now) return 'expired';
    if (record.expiresAt - now < 24 * 60 * 60 * 1000) return 'expiring_soon';
    return 'active';
  }
  return hasActiveIntegration ? 'expired' : 'disconnected';
}

export function formatTokenTtl(expiresAt: number | null): string {
  if (!expiresAt) return 'No active token';
  const diffMs = expiresAt - Date.now();
  if (diffMs <= 0) return 'Expired';
  const totalMins = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${mins}m left`;
  return `${Math.max(1, mins)}m left`;
}

export function sanitizePublicClientIdClient(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .replace(/[^a-zA-Z0-9._:-]/g, '')
    .slice(0, 128);
}

export function loadStoredPublicClientIds(): Partial<Record<OAuthSocialPlatform, string>> {
  try {
    const raw = localStorage.getItem(STORAGE_PUBLIC_CLIENT_IDS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Partial<Record<OAuthSocialPlatform, string>> = {};
    for (const plat of OAUTH_PLATFORM_LIST) {
      const cleaned = sanitizePublicClientIdClient(parsed[plat]);
      if (cleaned) out[plat] = cleaned;
    }
    return out;
  } catch {
    return {};
  }
}

export function getEffectivePublicClientId(platform: OAuthSocialPlatform): string | undefined {
  const map = loadStoredPublicClientIds();
  if (map[platform]) return map[platform];
  if (platform === 'instagram' || platform === 'facebook' || platform === 'whatsapp') {
    return map.instagram || map.facebook || map.whatsapp;
  }
  return undefined;
}

export function saveStoredPublicClientIdLocal(
  platform: OAuthSocialPlatform,
  clientId: string
): Partial<Record<OAuthSocialPlatform, string>> {
  const cleanId = sanitizePublicClientIdClient(clientId);
  const current = loadStoredPublicClientIds();
  const next = { ...current };
  const targetPlatforms: OAuthSocialPlatform[] =
    platform === 'instagram' || platform === 'facebook' || platform === 'whatsapp'
      ? ['instagram', 'facebook', 'whatsapp']
      : [platform];

  for (const plat of targetPlatforms) {
    if (cleanId) {
      next[plat] = cleanId;
    } else {
      delete next[plat];
    }
  }
  try {
    localStorage.setItem(STORAGE_PUBLIC_CLIENT_IDS_KEY, JSON.stringify(next));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(OAUTH_UPDATED_EVENT, { detail: { platform } }));
    }
  } catch {
    // ignore storage quota
  }
  return next;
}

export interface SavePublicClientIdResult {
  ok: boolean;
  platform: OAuthSocialPlatform;
  appliedPlatforms: OAuthSocialPlatform[];
  configured: boolean;
  hasClientSecret?: boolean;
  hasApiKey?: boolean;
  apiKeyHint?: string;
  clientIdSource?: OAuthClientIdSource;
  savedPublicClientId?: string;
  requiredSecrets?: OAuthSecretRequirementStatus[];
  missingEnvVars?: string[];
  error?: string;
  isStaticFallback?: boolean;
}

export async function savePublicOAuthClientId(
  platform: OAuthSocialPlatform,
  clientId: string
): Promise<SavePublicClientIdResult> {
  const cleanId = sanitizePublicClientIdClient(clientId);
  saveStoredPublicClientIdLocal(platform, cleanId);
  const targetPlatforms: OAuthSocialPlatform[] =
    platform === 'instagram' || platform === 'facebook' || platform === 'whatsapp'
      ? ['instagram', 'facebook', 'whatsapp']
      : [platform];

  const res = await safeApiFetch<{
    ok?: boolean;
    platform?: OAuthSocialPlatform;
    appliedPlatforms?: OAuthSocialPlatform[];
    configured?: boolean;
    hasClientSecret?: boolean;
    hasApiKey?: boolean;
    apiKeyHint?: string;
    clientIdSource?: OAuthClientIdSource;
    savedPublicClientId?: string;
    requiredSecrets?: OAuthSecretRequirementStatus[];
    missingEnvVars?: string[];
  }>(`/api/social/oauth/${platform}/client-id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId: cleanId }),
  });

  if (res.ok && res.data) {
    return {
      ok: Boolean(res.data.ok ?? true),
      platform,
      appliedPlatforms: res.data.appliedPlatforms || targetPlatforms,
      configured: Boolean(res.data.configured),
      hasClientSecret: res.data.hasClientSecret,
      hasApiKey: res.data.hasApiKey,
      apiKeyHint: res.data.apiKeyHint,
      clientIdSource: res.data.clientIdSource,
      savedPublicClientId: res.data.savedPublicClientId,
      requiredSecrets: res.data.requiredSecrets,
      missingEnvVars: res.data.missingEnvVars,
    };
  }

  return {
    ok: false,
    platform,
    appliedPlatforms: targetPlatforms,
    configured: Boolean(cleanId && platform !== 'tiktok'),
    savedPublicClientId: cleanId || undefined,
    error: res.error || 'Failed to persist public Client ID on backend.',
    isStaticFallback: res.isStaticFallback,
  };
}

export async function fetchServerOAuthStatus(): Promise<
  SocialOAuthIntegrationStatus[] | null
> {
  const res = await safeApiFetch<{
    integrations?: SocialOAuthIntegrationStatus[];
  }>('/api/social/oauth/status');
  if (res.ok && Array.isArray(res.data?.integrations)) {
    return res.data.integrations;
  }
  return null;
}

export function loadLastSyncedMetadataMap(): Partial<
  Record<OAuthSocialPlatform, SyncedOAuthMetadataPayload>
> {
  try {
    const raw = localStorage.getItem(STORAGE_SYNCED_META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<
      Record<OAuthSocialPlatform, SyncedOAuthMetadataPayload>
    >;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveLastSyncedMetadata(
  platform: OAuthSocialPlatform,
  data: SyncedOAuthMetadataPayload
): Partial<Record<OAuthSocialPlatform, SyncedOAuthMetadataPayload>> {
  const next = {
    ...loadLastSyncedMetadataMap(),
    [platform]: data,
  };
  try {
    localStorage.setItem(STORAGE_SYNCED_META_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota
  }
  return next;
}

export async function fetchOAuthSyncedMetadata(
  platform: OAuthSocialPlatform
): Promise<SyncedOAuthMetadataPayload> {
  const res = await safeApiFetch<SyncedOAuthMetadataPayload>(
    `/api/social/oauth/${platform}/metadata`
  );
  if (res.ok && res.data) {
    if (res.data.connected) {
      saveLastSyncedMetadata(platform, res.data);
    }
    return res.data;
  }
  return {
    ok: false,
    platform,
    connected: false,
    syncedAt: Date.now(),
    warning: res.isStaticFallback
      ? 'Metadata sync requires the SoundDeck backend server.'
      : res.error || 'Failed to sync provider metadata.',
  };
}

export interface RefreshOAuthResult {
  platform: OAuthSocialPlatform;
  refreshed: boolean;
  requiresReauth: boolean;
  configured: boolean;
  hasClientSecret?: boolean;
  hasApiKey?: boolean;
  apiKeyHint?: string;
  clientIdSource?: OAuthClientIdSource;
  savedPublicClientId?: string;
  authMode?: OAuthAuthMode;
  authUrl?: string;
  state?: string;
  redirectUri: string;
  devRedirectUri?: string;
  sharedRedirectUri?: string;
  developerPortalUrl?: string;
  scopes: string[];
  requiredSecrets?: OAuthSecretRequirementStatus[];
  missingEnvVars: string[];
  connectedAt?: number;
  expiresAt?: number;
  lastRefreshedAt?: number;
  isStaticFallback?: boolean;
}

export async function refreshOrGetOAuthReauth(
  platform: OAuthSocialPlatform
): Promise<RefreshOAuthResult> {
  const publicClientId = getEffectivePublicClientId(platform);
  const res = await safeApiFetch<{
    ok?: boolean;
    refreshed?: boolean;
    requiresReauth?: boolean;
    configured?: boolean;
    hasClientSecret?: boolean;
    clientIdSource?: OAuthClientIdSource;
    savedPublicClientId?: string;
    authMode?: OAuthAuthMode;
    authUrl?: string;
    state?: string;
    redirectUri?: string;
    devRedirectUri?: string;
    sharedRedirectUri?: string;
    developerPortalUrl?: string;
    scopes?: string[];
    requiredSecrets?: OAuthSecretRequirementStatus[];
    missingEnvVars?: string[];
    connectedAt?: number;
    expiresAt?: number;
    lastRefreshedAt?: number;
  }>(`/api/social/oauth/${platform}/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      platform,
      ...(publicClientId ? { clientId: publicClientId } : {}),
    }),
  });

  const fallbackRedirect =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/social/oauth/${platform}/callback`
      : `/api/social/oauth/${platform}/callback`;

  if (res.ok && res.data) {
    if (res.data.refreshed && res.data.expiresAt) {
      saveStoredOAuthRecord(platform, {
        connectedAt: res.data.connectedAt || Date.now(),
        expiresAt: res.data.expiresAt,
        lastRefreshedAt: res.data.lastRefreshedAt || Date.now(),
      });
      logOAuthEvent({
        platform,
        stage: 'token_refreshed',
        level: 'success',
        summary: 'Token silently refreshed via server refresh_token grant',
        redirectUri: res.data.redirectUri || fallbackRedirect,
        configured: true,
      });
    } else if (res.data.configured && res.data.authUrl) {
      recordPendingOAuthAttempt(platform, {
        state: res.data.state,
        redirectUri: res.data.redirectUri || fallbackRedirect,
        authUrl: res.data.authUrl,
      });
    } else {
      logOAuthEvent({
        platform,
        stage: 'refresh_blocked',
        level: 'warn',
        summary: `OAuth credentials missing (${
          (res.data.missingEnvVars || []).join(', ') || 'unconfigured'
        })`,
        errorCode: 'oauth_not_configured',
        errorDescription: 'Provide a Public Client ID or configure AI Studio Secrets on the server.',
        redirectUri: res.data.redirectUri || fallbackRedirect,
        configured: false,
        missingEnvVars: res.data.missingEnvVars,
      });
    }

    return {
      platform,
      refreshed: Boolean(res.data.refreshed),
      requiresReauth: Boolean(res.data.requiresReauth),
      configured: Boolean(res.data.configured),
      hasClientSecret: res.data.hasClientSecret,
      clientIdSource: res.data.clientIdSource,
      savedPublicClientId: res.data.savedPublicClientId,
      authMode: res.data.authMode,
      authUrl: res.data.authUrl,
      state: res.data.state,
      redirectUri: res.data.redirectUri || fallbackRedirect,
      devRedirectUri: res.data.devRedirectUri,
      sharedRedirectUri: res.data.sharedRedirectUri,
      developerPortalUrl: res.data.developerPortalUrl,
      scopes: Array.isArray(res.data.scopes) ? res.data.scopes : [],
      requiredSecrets: Array.isArray(res.data.requiredSecrets)
        ? res.data.requiredSecrets
        : undefined,
      missingEnvVars: Array.isArray(res.data.missingEnvVars)
        ? res.data.missingEnvVars
        : [],
      connectedAt: res.data.connectedAt,
      expiresAt: res.data.expiresAt,
      lastRefreshedAt: res.data.lastRefreshedAt,
    };
  }

  const missing =
    platform === 'spotify'
      ? ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET']
      : platform === 'x'
      ? ['X_CLIENT_ID', 'X_CLIENT_SECRET']
      : platform === 'tiktok'
      ? ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET']
      : platform === 'youtube'
      ? ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET']
      : ['META_APP_ID', 'META_APP_SECRET'];

  logOAuthEvent({
    platform,
    stage: 'refresh_request_failed',
    level: 'error',
    summary: res.isStaticFallback
      ? 'Backend API unavailable in static fallback mode'
      : res.error || 'Failed to contact /api/social/oauth refresh endpoint',
    errorCode: res.isStaticFallback ? 'static_fallback' : 'refresh_endpoint_error',
    errorDescription: res.error,
    redirectUri: fallbackRedirect,
    configured: false,
    missingEnvVars: missing,
  });

  return {
    platform,
    refreshed: false,
    requiresReauth: true,
    configured: false,
    redirectUri: fallbackRedirect,
    scopes: [],
    missingEnvVars: missing,
    isStaticFallback: res.isStaticFallback,
  };
}

export async function initiateOAuthHandshake(
  platform: OAuthSocialPlatform
): Promise<{
  platform: OAuthSocialPlatform;
  configured: boolean;
  hasClientSecret?: boolean;
  hasApiKey?: boolean;
  apiKeyHint?: string;
  clientIdSource?: OAuthClientIdSource;
  savedPublicClientId?: string;
  authMode?: OAuthAuthMode;
  authUrl?: string;
  state?: string;
  redirectUri: string;
  devRedirectUri?: string;
  sharedRedirectUri?: string;
  developerPortalUrl?: string;
  scopes: string[];
  requiredSecrets?: OAuthSecretRequirementStatus[];
  missingEnvVars: string[];
  isStaticFallback?: boolean;
}> {
  const fallbackRedirect =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/social/oauth/${platform}/callback`
      : `/api/social/oauth/${platform}/callback`;

  const publicClientId = getEffectivePublicClientId(platform);
  const urlPath = publicClientId
    ? `/api/social/oauth/${platform}/url?clientId=${encodeURIComponent(publicClientId)}`
    : `/api/social/oauth/${platform}/url`;

  const res = await safeApiFetch<{
    configured?: boolean;
    hasClientSecret?: boolean;
    clientIdSource?: OAuthClientIdSource;
    savedPublicClientId?: string;
    authMode?: OAuthAuthMode;
    authUrl?: string;
    state?: string;
    redirectUri?: string;
    devRedirectUri?: string;
    sharedRedirectUri?: string;
    developerPortalUrl?: string;
    scopes?: string[];
    requiredSecrets?: OAuthSecretRequirementStatus[];
    missingEnvVars?: string[];
  }>(urlPath);

  if (res.ok && res.data) {
    const redirectUri = res.data.redirectUri || fallbackRedirect;
    const missingEnvVars = Array.isArray(res.data.missingEnvVars)
      ? res.data.missingEnvVars
      : [];

    if (res.data.configured && res.data.authUrl) {
      recordPendingOAuthAttempt(platform, {
        state: res.data.state,
        redirectUri,
        authUrl: res.data.authUrl,
      });
    } else {
      logOAuthEvent({
        platform,
        stage: 'retry_blocked',
        level: 'warn',
        summary: `Manual Retry blocked: missing ${
          missingEnvVars.join(', ') || 'OAuth Client ID / server credentials'
        }`,
        errorCode: 'oauth_not_configured',
        errorDescription: 'Provide a Public Client ID or configure server OAuth secrets.',
        redirectUri,
        configured: false,
        missingEnvVars,
      });
    }

    return {
      platform,
      configured: Boolean(res.data.configured),
      hasClientSecret: res.data.hasClientSecret,
      clientIdSource: res.data.clientIdSource,
      savedPublicClientId: res.data.savedPublicClientId,
      authMode: res.data.authMode,
      authUrl: res.data.authUrl,
      state: res.data.state,
      redirectUri,
      devRedirectUri: res.data.devRedirectUri,
      sharedRedirectUri: res.data.sharedRedirectUri,
      developerPortalUrl: res.data.developerPortalUrl,
      scopes: Array.isArray(res.data.scopes) ? res.data.scopes : [],
      requiredSecrets: Array.isArray(res.data.requiredSecrets)
        ? res.data.requiredSecrets
        : undefined,
      missingEnvVars,
    };
  }

  const missing =
    platform === 'spotify'
      ? ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET']
      : platform === 'x'
      ? ['X_CLIENT_ID', 'X_CLIENT_SECRET']
      : platform === 'tiktok'
      ? ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET']
      : platform === 'youtube'
      ? ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET']
      : ['META_APP_ID', 'META_APP_SECRET'];

  logOAuthEvent({
    platform,
    stage: 'retry_failed',
    level: 'error',
    summary: res.isStaticFallback
      ? 'Manual Retry unavailable in static fallback mode'
      : res.error || 'Failed to request fresh OAuth authorization URL',
    errorCode: res.isStaticFallback ? 'static_fallback' : 'url_endpoint_error',
    errorDescription: res.error,
    redirectUri: fallbackRedirect,
    configured: false,
    missingEnvVars: missing,
  });

  return {
    platform,
    configured: false,
    redirectUri: fallbackRedirect,
    scopes: [],
    missingEnvVars: missing,
    isStaticFallback: res.isStaticFallback,
  };
}

export function openOAuthProviderPopup(
  platform: OAuthSocialPlatform,
  authUrl: string
): boolean {
  const w = 540;
  const h = 680;
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - w) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - h) / 2));
  const popup = window.open(
    authUrl,
    `sounddeck_oauth_${platform}`,
    `width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=yes`
  );
  if (!popup) {
    logOAuthEvent({
      platform,
      stage: 'popup_blocked',
      level: 'error',
      summary: 'Browser blocked OAuth authorization popup window',
      errorCode: 'popup_blocked',
      errorDescription: 'window.open returned null. Allow popups for SoundDeck.',
    });
  }
  return Boolean(popup);
}

export type SocialActivityStreamPlatform =
  | 'spotify'
  | 'meta'
  | 'facebook'
  | 'instagram'
  | 'whatsapp';

export type SocialActivityKind = 'song_release' | 'shared_content';
export type SocialActivitySource = 'webhook' | 'oauth_sync' | 'omnichannel';

export interface SocialActivityStreamItem {
  id: string;
  kind: SocialActivityKind;
  platform: SocialActivityStreamPlatform;
  source: SocialActivitySource;
  title: string;
  subtitle?: string;
  body: string;
  authorName: string;
  authorHandle?: string;
  album?: string;
  bpm?: number;
  mediaUrl?: string;
  externalUrl?: string;
  createdAtIso: string;
}

export interface SocialActivityStreamResponse {
  syncedAt: string;
  verifyTokenHint: string;
  webhookUrls: {
    meta: string;
    spotify: string;
    instagram: string;
    facebook: string;
    whatsapp: string;
  };
  counts: {
    total: number;
    songReleases: number;
    sharedContent: number;
  };
  items: SocialActivityStreamItem[];
}

export async function fetchSocialActivityStream(options?: {
  platform?: string;
  kind?: string;
  limit?: number;
}): Promise<{
  ok: boolean;
  data: SocialActivityStreamResponse | null;
  error?: string;
  isStaticFallback?: boolean;
}> {
  const params = new URLSearchParams();
  if (options?.platform && options.platform !== 'all') params.set('platform', options.platform);
  if (options?.kind && options.kind !== 'all') params.set('kind', options.kind);
  if (options?.limit) params.set('limit', String(options.limit));
  const qs = params.toString();
  const res = await safeApiFetch<SocialActivityStreamResponse>(
    `/api/social/activity-stream${qs ? `?${qs}` : ''}`
  );
  if (res.ok && res.data) {
    return { ok: true, data: res.data };
  }
  return {
    ok: false,
    data: null,
    error: res.isStaticFallback
      ? 'Live webhook listener requires the SoundDeck backend server.'
      : res.error || 'Failed to load activity stream.',
    isStaticFallback: res.isStaticFallback,
  };
}

export async function sendWebhookActivityEvent(
  platform: SocialActivityStreamPlatform,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; error?: string }> {
  const res = await safeApiFetch<{ received?: boolean }>(
    `/api/social/webhook/${encodeURIComponent(platform)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  return {
    ok: Boolean(res.ok && res.data?.received),
    error: res.error,
  };
}

export type OAuthVaultSuite = 'spotify' | 'meta' | 'youtube' | 'x' | 'tiktok';

export function platformToVaultSuite(platform: OAuthSocialPlatform): OAuthVaultSuite {
  if (platform === 'spotify') return 'spotify';
  if (platform === 'youtube') return 'youtube';
  if (platform === 'x') return 'x';
  if (platform === 'tiktok') return 'tiktok';
  return 'meta';
}

export interface SealedOAuthVaultResponse {
  ok: boolean;
  providerSuite: OAuthVaultSuite;
  encryptedPayload?: string;
  iv?: string;
  authTag?: string;
  keyVersion?: string;
  clientIdHint?: string;
  hasClientSecret?: boolean;
  hasApiKey?: boolean;
  apiKeyHint?: string;
  configured?: boolean;
  authMode?: OAuthAuthMode;
  redirectUri?: string;
  devRedirectUri?: string;
  sharedRedirectUri?: string;
  error?: string;
  isStaticFallback?: boolean;
}

export interface PendingSealedVaultEntry {
  providerSuite: OAuthVaultSuite;
  encryptedPayload: string;
  iv: string;
  authTag: string;
  keyVersion: string;
  clientIdHint: string;
  hasClientSecret: boolean;
  hasApiKey?: boolean;
  apiKeyHint?: string;
  savedAtMs: number;
}

const STORAGE_PENDING_VAULT_KEY = 'sounddeck_pending_oauth_vault_envelopes';

export function loadPendingSealedVaultEnvelopes(): Partial<
  Record<OAuthVaultSuite, PendingSealedVaultEntry>
> {
  try {
    const raw = sessionStorage.getItem(STORAGE_PENDING_VAULT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<Record<OAuthVaultSuite, PendingSealedVaultEntry>>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function savePendingSealedVaultEnvelope(entry: PendingSealedVaultEntry): void {
  try {
    const cur = loadPendingSealedVaultEnvelopes();
    cur[entry.providerSuite] = entry;
    sessionStorage.setItem(STORAGE_PENDING_VAULT_KEY, JSON.stringify(cur));
  } catch {
    // ignore storage errors
  }
}

export function removePendingSealedVaultEnvelope(suite: OAuthVaultSuite): void {
  try {
    const cur = loadPendingSealedVaultEnvelopes();
    delete cur[suite];
    sessionStorage.setItem(STORAGE_PENDING_VAULT_KEY, JSON.stringify(cur));
  } catch {
    // ignore storage errors
  }
}

export async function validateOAuthCredentialsFormatServer(input: {
  providerSuite: OAuthVaultSuite;
  clientId?: string;
  clientSecret?: string;
  apiKey?: string;
}): Promise<{
  ok: boolean;
  valid: boolean;
  summary?: string;
  error?: string;
  isStaticFallback?: boolean;
}> {
  const res = await safeApiFetch<{
    ok?: boolean;
    valid?: boolean;
    summary?: string;
    error?: string;
  }>('/api/social/oauth/credentials/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      providerSuite: input.providerSuite,
      clientId: input.clientId || '',
      clientSecret: input.clientSecret || '',
      apiKey: input.apiKey || '',
    }),
  });
  if (res.ok && res.data) {
    return {
      ok: true,
      valid: Boolean(res.data.valid),
      summary: res.data.summary,
    };
  }
  return {
    ok: false,
    valid: false,
    error: res.error,
    isStaticFallback: res.isStaticFallback,
  };
}

export async function sealOAuthCredentialsForVault(input: {
  providerSuite: OAuthVaultSuite;
  clientId?: string;
  clientSecret?: string;
  apiKey?: string;
  strictFormat?: boolean;
}): Promise<SealedOAuthVaultResponse> {
  const res = await safeApiFetch<SealedOAuthVaultResponse>(
    '/api/social/oauth/credentials/seal',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        providerSuite: input.providerSuite,
        clientId: input.clientId || '',
        clientSecret: input.clientSecret || '',
        apiKey: input.apiKey || '',
        ...(input.strictFormat ? { strictFormat: true } : {}),
      }),
    }
  );
  if (res.ok && res.data?.ok) {
    return res.data;
  }
  return {
    ok: false,
    providerSuite: input.providerSuite,
    error: res.isStaticFallback
      ? 'Encrypting and orchestrating OAuth secrets requires the SoundDeck backend server.'
      : res.error || 'Failed to seal OAuth credentials.',
    isStaticFallback: res.isStaticFallback,
  };
}

export interface OrchestrateOAuthVaultResponse {
  ok: boolean;
  providerSuite: OAuthVaultSuite;
  configured?: boolean;
  hasClientSecret?: boolean;
  hasApiKey?: boolean;
  apiKeyHint?: string;
  clientIdHint?: string;
  authMode?: OAuthAuthMode;
  authUrl?: string;
  state?: string;
  redirectUri?: string;
  devRedirectUri?: string;
  sharedRedirectUri?: string;
  error?: string;
  isStaticFallback?: boolean;
}

export async function orchestrateFirebaseOAuthVault(input: {
  providerSuite: OAuthVaultSuite;
  platform?: OAuthSocialPlatform;
  encryptedPayload: string;
  iv: string;
  authTag: string;
  issueAuthUrl?: boolean;
}): Promise<OrchestrateOAuthVaultResponse> {
  const res = await safeApiFetch<OrchestrateOAuthVaultResponse>(
    '/api/social/oauth/credentials/orchestrate',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }
  );
  if (res.ok && res.data?.ok) {
    return res.data;
  }
  return {
    ok: false,
    providerSuite: input.providerSuite,
    error: res.isStaticFallback
      ? 'OAuth token orchestration requires the SoundDeck backend server.'
      : res.error || 'Failed to orchestrate encrypted Firebase OAuth credentials.',
    isStaticFallback: res.isStaticFallback,
  };
}

export async function clearOAuthVaultSession(
  providerSuite: OAuthVaultSuite
): Promise<{ ok: boolean }> {
  const res = await safeApiFetch<{ ok?: boolean }>(
    '/api/social/oauth/credentials/clear',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerSuite }),
    }
  );
  return { ok: Boolean(res.ok && res.data?.ok) };
}


