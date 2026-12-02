import type { User } from 'firebase/auth';
import {
  DEFAULT_SOCIAL_SYNC_CONFIG,
  createScheduledSocialPost,
  deleteScheduledSocialPost,
  getPrivateInfo,
  getSocialSyncConfigOnce,
  getUserSocialAppLinksOnce,
  updateScheduledSocialPost,
  type AutoPostProvider,
  type ScheduledSocialPostStatus,
  type SocialAppLinkRecord,
  type SocialSyncConfig,
} from '../firebase';
import { getShareableAppUrl } from '../assets/studioAssets';
import { safeApiFetch } from '../services/apiClient';

export interface AutoPostDeliveryEntry {
  id: string;
  timestampMs: number;
  projectTitle: string;
  action: 'created' | 'updated' | 'published' | 'test';
  provider: AutoPostProvider;
  webhookHost: string;
  targets: string[];
  ok: boolean;
  status?: number;
  message: string;
}

export interface ScheduledPostItem {
  id: string;
  ownerKey: string;
  projectId: string;
  projectTitle: string;
  action: 'created' | 'updated' | 'published' | 'test';
  category?: string;
  genre?: string;
  bpm: number;
  musicalKey?: string;
  summary?: string;
  provider: AutoPostProvider;
  webhookUrl: string;
  targets: string[];
  authorName?: string;
  scheduledForMs: number;
  status: ScheduledSocialPostStatus;
  resultMessage?: string;
  dispatchedAtMs?: number;
  createdAtMs: number;
  updatedAtMs: number;
}

const LOGS_STORAGE_KEY = 'sounddeck_autopost_logs';
const SCHEDULED_STORAGE_KEY = 'sounddeck_scheduled_posts';
const SYNC_CONFIG_STORAGE_KEY = 'sounddeck_social_sync_config';
const APP_LINKS_STORAGE_KEY = 'sounddeck_social_app_links';

const logListeners = new Set<(logs: AutoPostDeliveryEntry[]) => void>();
const scheduledListeners = new Set<(items: ScheduledPostItem[]) => void>();

export function getSchedulerOwnerKey(user: User | null): string {
  return user?.uid || 'local_creator';
}

export function loadAutoPostLogs(): AutoPostDeliveryEntry[] {
  try {
    const raw = localStorage.getItem(LOGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AutoPostDeliveryEntry[]) : [];
  } catch {
    return [];
  }
}

function saveAutoPostLogs(logs: AutoPostDeliveryEntry[]): void {
  const trimmed = logs.slice(0, 20);
  try {
    localStorage.setItem(LOGS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota
  }
  logListeners.forEach((cb) => cb(trimmed));
}

export function appendAutoPostLog(entry: AutoPostDeliveryEntry): void {
  const existing = loadAutoPostLogs();
  if (existing.some((item) => item.id === entry.id)) return;
  saveAutoPostLogs([entry, ...existing]);
}

export function clearAutoPostLogs(): void {
  saveAutoPostLogs([]);
}

export function subscribeAutoPostLogs(
  cb: (logs: AutoPostDeliveryEntry[]) => void
): () => void {
  logListeners.add(cb);
  cb(loadAutoPostLogs());
  return () => {
    logListeners.delete(cb);
  };
}

export function loadLocalScheduledPosts(ownerKey?: string): ScheduledPostItem[] {
  try {
    const raw = localStorage.getItem(SCHEDULED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const items = parsed as ScheduledPostItem[];
    const filtered = ownerKey ? items.filter((item) => item.ownerKey === ownerKey) : items;
    return filtered.sort((a, b) => a.scheduledForMs - b.scheduledForMs);
  } catch {
    return [];
  }
}

function saveLocalScheduledPosts(items: ScheduledPostItem[]): void {
  const sorted = [...items]
    .sort((a, b) => a.scheduledForMs - b.scheduledForMs)
    .slice(0, 60);
  try {
    localStorage.setItem(SCHEDULED_STORAGE_KEY, JSON.stringify(sorted));
  } catch {
    // ignore quota errors
  }
  scheduledListeners.forEach((cb) => cb(sorted));
}

export function subscribeLocalScheduledPosts(
  cb: (items: ScheduledPostItem[]) => void,
  ownerKey?: string
): () => void {
  scheduledListeners.add(cb);
  cb(loadLocalScheduledPosts(ownerKey));
  return () => {
    scheduledListeners.delete(cb);
  };
}

function upsertLocalScheduledPost(item: ScheduledPostItem): void {
  const existing = loadLocalScheduledPosts();
  const idx = existing.findIndex((x) => x.id === item.id);
  if (idx >= 0) {
    existing[idx] = item;
  } else {
    existing.push(item);
  }
  saveLocalScheduledPosts(existing);
}

function removeLocalScheduledPost(id: string): void {
  const remaining = loadLocalScheduledPosts().filter((item) => item.id !== id);
  saveLocalScheduledPosts(remaining);
}

export function clearCompletedScheduledPosts(ownerKey?: string): void {
  const remaining = loadLocalScheduledPosts().filter(
    (item) =>
      (ownerKey && item.ownerKey !== ownerKey) ||
      item.status === 'pending'
  );
  saveLocalScheduledPosts(remaining);
}

function readLocalSyncConfig(): SocialSyncConfig {
  try {
    const raw = localStorage.getItem(SYNC_CONFIG_STORAGE_KEY);
    return raw ? { ...DEFAULT_SOCIAL_SYNC_CONFIG, ...JSON.parse(raw) } : DEFAULT_SOCIAL_SYNC_CONFIG;
  } catch {
    return DEFAULT_SOCIAL_SYNC_CONFIG;
  }
}

function readLocalAppLinks(): SocialAppLinkRecord[] {
  try {
    const raw = localStorage.getItem(APP_LINKS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SocialAppLinkRecord[]) : [];
  } catch {
    return [];
  }
}

function extractWebhookHost(urlStr: string): string {
  try {
    return new URL(urlStr).hostname;
  } catch {
    return 'webhook';
  }
}

export function buildProjectShareUrl(projectId?: string, title?: string): string {
  const baseUrl =
    getShareableAppUrl() || (typeof window !== 'undefined' ? window.location.origin : '');
  try {
    const url = new URL(
      baseUrl,
      typeof window !== 'undefined' ? window.location.href : 'https://localhost/'
    );
    url.searchParams.set('tab', 'social');
    if (projectId) url.searchParams.set('project', projectId);
    if (title) url.searchParams.set('track', title);
    return url.toString();
  } catch {
    return baseUrl;
  }
}

async function resolveSyndicationContext(params: {
  user: User | null;
  overrideConfig?: SocialSyncConfig;
  overrideAppLinks?: SocialAppLinkRecord[];
  overrideHandles?: Record<string, string>;
}): Promise<{
  config: SocialSyncConfig;
  appLinks: SocialAppLinkRecord[];
  platformHandles: Record<string, string>;
  primaryWebhookUrl: string;
  extraAppWebhooks: Array<{ label: string; platform: string; webhookUrl: string }>;
  mergedTargets: string[];
}> {
  let config = params.overrideConfig || readLocalSyncConfig();
  let appLinks = params.overrideAppLinks || readLocalAppLinks();
  const platformHandles: Record<string, string> = { ...(params.overrideHandles || {}) };

  if (params.user && !params.overrideConfig) {
    try {
      const remoteConfig = await getSocialSyncConfigOnce(params.user.uid);
      if (remoteConfig) config = remoteConfig;
    } catch {
      // fall back to local cache
    }
  }

  if (params.user && !params.overrideAppLinks) {
    try {
      appLinks = await getUserSocialAppLinksOnce(params.user.uid);
    } catch {
      // fall back to local cache
    }
  }

  if (params.user && !params.overrideHandles) {
    try {
      const priv = await getPrivateInfo(params.user.uid);
      if (priv) {
        if (priv.instagramHandle) platformHandles.instagram = priv.instagramHandle;
        if (priv.whatsappNumber) platformHandles.whatsapp = priv.whatsappNumber;
        if (priv.tiktokHandle) platformHandles.tiktok = priv.tiktokHandle;
        if (priv.facebookPage) platformHandles.facebook = priv.facebookPage;
        if (priv.youtubeChannel) platformHandles.youtube = priv.youtubeChannel;
        if (priv.spotifyHandle) platformHandles.spotify = priv.spotifyHandle;
      }
    } catch {
      // non-blocking
    }
  }

  const primaryWebhookUrl = (config.autoPostWebhookUrl || '').trim();
  const extraAppWebhooks = appLinks
    .filter((l) => l.enabled && l.autoReceiveOnPost && l.webhookUrl && l.webhookUrl.trim())
    .map((l) => ({
      label: l.label,
      platform: l.platform,
      webhookUrl: l.webhookUrl!.trim(),
    }));

  for (const link of appLinks) {
    if (link.enabled && !platformHandles[link.platform]) {
      platformHandles[link.platform] = link.handleOrUrl;
    }
  }

  const mergedTargets = Array.from(
    new Set([
      ...(config.autoPostSyndicateTargets || []),
      ...appLinks.filter((l) => l.enabled && l.autoReceiveOnPost).map((l) => l.platform),
    ])
  ).slice(0, 15);

  return {
    config,
    appLinks,
    platformHandles,
    primaryWebhookUrl,
    extraAppWebhooks,
    mergedTargets,
  };
}

export interface TriggerProjectSyndicationParams {
  user: User | null;
  projectId?: string;
  title: string;
  action: 'created' | 'updated' | 'published' | 'test';
  category?: string;
  genre?: string;
  bpm?: number;
  musicalKey?: string;
  summary?: string;
  authorName?: string;
  overrideConfig?: SocialSyncConfig;
  overrideAppLinks?: SocialAppLinkRecord[];
  overrideHandles?: Record<string, string>;
  forceManual?: boolean;
}

export async function triggerAutoPostProjectSyndication(
  params: TriggerProjectSyndicationParams
): Promise<{
  triggered: boolean;
  ok: boolean;
  scheduled?: boolean;
  scheduledForMs?: number;
  message: string;
  deliveries?: Array<{ label: string; platform: string; ok: boolean; status?: number; message: string }>;
}> {
  const {
    config,
    platformHandles,
    primaryWebhookUrl,
    extraAppWebhooks,
    mergedTargets,
  } = await resolveSyndicationContext(params);

  if (!params.forceManual && !config.autoPostEnabled) {
    return {
      triggered: false,
      ok: false,
      message: 'Auto-Post is paused.',
    };
  }

  if (!primaryWebhookUrl && extraAppWebhooks.length === 0) {
    const msg = 'Auto-Post is enabled, but no external Zapier/IFTTT or app webhook URL is set yet.';
    return { triggered: false, ok: false, message: msg };
  }

  // When Scheduled Date & Time mode is active on Auto-Post saves, queue instead of firing immediately
  if (
    !params.forceManual &&
    config.autoPostScheduleMode === 'scheduled' &&
    typeof config.autoPostScheduledForMs === 'number' &&
    config.autoPostScheduledForMs > Date.now()
  ) {
    const scheduledRes = await scheduleProjectWebhookPost({
      ...params,
      scheduledForMs: config.autoPostScheduledForMs,
      existingId: `auto_${(params.projectId || 'session').replace(/[^a-zA-Z0-9_-]/g, '')}_${config.autoPostScheduledForMs}`,
    });
    return {
      triggered: scheduledRes.ok,
      ok: scheduledRes.ok,
      scheduled: true,
      scheduledForMs: config.autoPostScheduledForMs,
      message: scheduledRes.message,
    };
  }

  const shareUrl = buildProjectShareUrl(params.projectId, params.title);

  const res = await safeApiFetch<{
    ok?: boolean;
    deliveries?: Array<{ label: string; platform: string; ok: boolean; status?: number; message: string }>;
    error?: string;
  }>('/api/social/syndicate-project', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      webhookUrl: primaryWebhookUrl,
      extraWebhookUrls: extraAppWebhooks,
      provider: config.autoPostProvider || 'zapier',
      project: {
        id: params.projectId || 'live_session',
        title: params.title,
        action: params.action,
        category: params.category || 'song',
        genre: params.genre || 'Afrobeat',
        bpm: params.bpm || 112,
        musicalKey: params.musicalKey || 'A minor',
        summary: params.summary || '',
      },
      targets: mergedTargets,
      platformHandles,
      authorName: params.authorName || params.user?.displayName || 'SoundDeck Creator',
      shareUrl,
    }),
  });

  const deliveries = res.data?.deliveries || [];
  const primaryDelivery = deliveries[0];
  const anyOk = Boolean(res.ok && (res.data?.ok ?? deliveries.some((d) => d.ok)));
  const summaryMessage =
    primaryDelivery?.message ||
    res.error ||
    (anyOk ? 'Webhook syndicated successfully.' : 'Webhook dispatch failed.');

  const entry: AutoPostDeliveryEntry = {
    id: `ap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestampMs: Date.now(),
    projectTitle: params.title,
    action: params.action,
    provider: config.autoPostProvider || 'zapier',
    webhookHost: primaryWebhookUrl
      ? extractWebhookHost(primaryWebhookUrl)
      : extraAppWebhooks[0]
      ? extractWebhookHost(extraAppWebhooks[0].webhookUrl)
      : 'webhook',
    targets: mergedTargets,
    ok: anyOk,
    status: primaryDelivery?.status,
    message: summaryMessage,
  };

  appendAutoPostLog(entry);

  return {
    triggered: true,
    ok: anyOk,
    message: summaryMessage,
    deliveries,
  };
}

export interface ScheduleProjectWebhookParams extends TriggerProjectSyndicationParams {
  scheduledForMs: number;
  existingId?: string;
}

export async function scheduleProjectWebhookPost(
  params: ScheduleProjectWebhookParams
): Promise<{ ok: boolean; item?: ScheduledPostItem; message: string }> {
  const {
    config,
    platformHandles,
    primaryWebhookUrl,
    extraAppWebhooks,
    mergedTargets,
  } = await resolveSyndicationContext(params);

  if (!primaryWebhookUrl && extraAppWebhooks.length === 0) {
    return {
      ok: false,
      message: 'Enter an HTTPS webhook URL from Zapier, IFTTT, Make, or n8n before scheduling.',
    };
  }

  if (!Number.isFinite(params.scheduledForMs) || params.scheduledForMs <= 0) {
    return {
      ok: false,
      message: 'Choose a valid future date and time.',
    };
  }

  const ownerKey = getSchedulerOwnerKey(params.user);
  const scheduleId = (
    params.existingId ||
    `sched_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  )
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 128);

  const shareUrl = buildProjectShareUrl(params.projectId, params.title);
  const effectiveWebhookUrl = primaryWebhookUrl || extraAppWebhooks[0]?.webhookUrl || '';

  const res = await safeApiFetch<{
    ok?: boolean;
    item?: {
      id: string;
      status: ScheduledSocialPostStatus;
      dispatchedAtMs?: number;
      resultMessage?: string;
    };
    error?: string;
  }>('/api/social/scheduled-posts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: scheduleId,
      ownerKey,
      scheduledForMs: Math.round(params.scheduledForMs),
      webhookUrl: primaryWebhookUrl,
      extraWebhookUrls: extraAppWebhooks,
      provider: config.autoPostProvider || 'zapier',
      project: {
        id: params.projectId || 'live_session',
        title: params.title,
        action: params.action,
        category: params.category || 'song',
        genre: params.genre || 'Afrobeat',
        bpm: params.bpm || 112,
        musicalKey: params.musicalKey || 'A minor',
        summary: params.summary || '',
      },
      targets: mergedTargets,
      platformHandles,
      authorName: params.authorName || params.user?.displayName || 'SoundDeck Creator',
      shareUrl,
    }),
  });

  if (!res.ok) {
    return {
      ok: false,
      message: res.error || 'Could not schedule post on webhook server.',
    };
  }

  const serverStatus = res.data?.item?.status || 'pending';
  const serverMessage = res.data?.item?.resultMessage;
  const now = Date.now();

  const item: ScheduledPostItem = {
    id: scheduleId,
    ownerKey,
    projectId: params.projectId || 'live_session',
    projectTitle: params.title,
    action: params.action,
    category: params.category || 'song',
    genre: params.genre || 'Afrobeat',
    bpm: Math.min(240, Math.max(40, Math.round(params.bpm || 112))),
    musicalKey: params.musicalKey || 'A minor',
    summary: params.summary || '',
    provider: config.autoPostProvider || 'zapier',
    webhookUrl: effectiveWebhookUrl,
    targets: mergedTargets,
    authorName: params.authorName || params.user?.displayName || 'SoundDeck Creator',
    scheduledForMs: Math.round(params.scheduledForMs),
    status: serverStatus,
    resultMessage: serverMessage,
    dispatchedAtMs: res.data?.item?.dispatchedAtMs,
    createdAtMs: now,
    updatedAtMs: now,
  };

  upsertLocalScheduledPost(item);

  // Persist in Firestore if user is authenticated (non-blocking fallback if unverified)
  if (params.user && params.user.emailVerified) {
    try {
      await createScheduledSocialPost(params.user.uid, scheduleId, {
        projectId: item.projectId,
        projectTitle: item.projectTitle,
        action: item.action,
        category: item.category,
        genre: item.genre,
        bpm: item.bpm,
        musicalKey: item.musicalKey,
        summary: item.summary,
        provider: item.provider,
        webhookUrl: item.webhookUrl,
        targets: item.targets,
        authorName: item.authorName,
        scheduledForMs: item.scheduledForMs,
      });
      if (serverStatus !== 'pending') {
        await updateScheduledSocialPost(params.user.uid, scheduleId, {
          status: serverStatus,
          resultMessage: serverMessage,
          dispatchedAtMs: item.dispatchedAtMs,
        });
      }
    } catch {
      // Local + backend scheduler remain active even if Firestore write rejects
    }
  }

  if (serverStatus === 'sent' || serverStatus === 'failed') {
    appendAutoPostLog({
      id: `schedlog_${scheduleId}`,
      timestampMs: item.dispatchedAtMs || Date.now(),
      projectTitle: item.projectTitle,
      action: item.action,
      provider: item.provider,
      webhookHost: extractWebhookHost(item.webhookUrl),
      targets: item.targets,
      ok: serverStatus === 'sent',
      message: serverMessage || (serverStatus === 'sent' ? 'Scheduled post dispatched.' : 'Scheduled dispatch failed.'),
    });
  }

  const formattedTime = new Date(item.scheduledForMs).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return {
    ok: true,
    item,
    message:
      serverStatus === 'sent'
        ? `Dispatched "${item.projectTitle}" immediately.`
        : `Scheduled "${item.projectTitle}" for ${formattedTime}.`,
  };
}

export async function dispatchScheduledPostNow(
  user: User | null,
  item: ScheduledPostItem,
  appLinks?: SocialAppLinkRecord[]
): Promise<{ ok: boolean; message: string }> {
  const res = await safeApiFetch<{
    ok?: boolean;
    item?: {
      id: string;
      status: ScheduledSocialPostStatus;
      dispatchedAtMs?: number;
      resultMessage?: string;
    };
    error?: string;
  }>(`/api/social/scheduled-posts/${encodeURIComponent(item.id)}/dispatch-now`, {
    method: 'POST',
  });

  let ok = Boolean(res.ok && res.data?.ok);
  let status: ScheduledSocialPostStatus = res.data?.item?.status || (ok ? 'sent' : 'failed');
  let resultMessage = res.data?.item?.resultMessage || res.error || '';
  let dispatchedAtMs = res.data?.item?.dispatchedAtMs || Date.now();

  // If the backend restarted and doesn't have this job in memory, push directly through /api/social/syndicate-project
  if (!res.ok && res.status === 404) {
    const directRes = await triggerAutoPostProjectSyndication({
      user,
      projectId: item.projectId,
      title: item.projectTitle,
      action: item.action,
      category: item.category,
      genre: item.genre,
      bpm: item.bpm,
      musicalKey: item.musicalKey,
      summary: item.summary,
      authorName: item.authorName,
      overrideConfig: {
        ...DEFAULT_SOCIAL_SYNC_CONFIG,
        autoPostEnabled: true,
        autoPostProvider: item.provider,
        autoPostWebhookUrl: item.webhookUrl,
        autoPostSyndicateTargets: item.targets,
      },
      overrideAppLinks: appLinks,
      forceManual: true,
    });
    ok = directRes.ok;
    status = directRes.ok ? 'sent' : 'failed';
    resultMessage = directRes.message;
    dispatchedAtMs = Date.now();
  } else {
    appendAutoPostLog({
      id: `schedlog_${item.id}`,
      timestampMs: dispatchedAtMs,
      projectTitle: item.projectTitle,
      action: item.action,
      provider: item.provider,
      webhookHost: extractWebhookHost(item.webhookUrl),
      targets: item.targets,
      ok,
      message: resultMessage || (ok ? 'Scheduled post dispatched.' : 'Scheduled dispatch failed.'),
    });
  }

  const updated: ScheduledPostItem = {
    ...item,
    status,
    resultMessage: resultMessage || (ok ? 'Dispatched to webhook.' : 'Dispatch failed.'),
    dispatchedAtMs,
    updatedAtMs: Date.now(),
  };
  upsertLocalScheduledPost(updated);

  if (user && user.emailVerified) {
    try {
      await updateScheduledSocialPost(user.uid, item.id, {
        status: updated.status,
        resultMessage: updated.resultMessage,
        dispatchedAtMs: updated.dispatchedAtMs,
      });
    } catch {
      // non-fatal
    }
  }

  return {
    ok,
    message: updated.resultMessage || 'Scheduled post processed.',
  };
}

export async function cancelScheduledProjectPost(
  user: User | null,
  scheduleId: string
): Promise<void> {
  removeLocalScheduledPost(scheduleId);
  await safeApiFetch(`/api/social/scheduled-posts/${encodeURIComponent(scheduleId)}`, {
    method: 'DELETE',
  });
  if (user && user.emailVerified) {
    try {
      await deleteScheduledSocialPost(user.uid, scheduleId);
    } catch {
      // non-fatal
    }
  }
}

export async function syncScheduledPostsWithServer(
  user: User | null,
  appLinks?: SocialAppLinkRecord[]
): Promise<ScheduledPostItem[]> {
  const ownerKey = getSchedulerOwnerKey(user);
  const res = await safeApiFetch<{
    items?: Array<{
      id: string;
      status: ScheduledSocialPostStatus;
      scheduledForMs: number;
      dispatchedAtMs?: number;
      resultMessage?: string;
    }>;
  }>(`/api/social/scheduled-posts?ownerKey=${encodeURIComponent(ownerKey)}`);

  const localItems = loadLocalScheduledPosts(ownerKey);
  if (!res.ok || !Array.isArray(res.data?.items)) {
    return localItems;
  }

  const serverMap = new Map(res.data.items.map((row) => [row.id, row]));
  const updatedList: ScheduledPostItem[] = [];

  for (const item of localItems) {
    const serverRow = serverMap.get(item.id);
    if (serverRow && serverRow.status !== item.status) {
      const nextItem: ScheduledPostItem = {
        ...item,
        status: serverRow.status,
        dispatchedAtMs: serverRow.dispatchedAtMs ?? item.dispatchedAtMs,
        resultMessage: serverRow.resultMessage ?? item.resultMessage,
        updatedAtMs: Date.now(),
      };
      updatedList.push(nextItem);

      if (serverRow.status === 'sent' || serverRow.status === 'failed') {
        appendAutoPostLog({
          id: `schedlog_${item.id}`,
          timestampMs: serverRow.dispatchedAtMs || Date.now(),
          projectTitle: item.projectTitle,
          action: item.action,
          provider: item.provider,
          webhookHost: extractWebhookHost(item.webhookUrl),
          targets: item.targets,
          ok: serverRow.status === 'sent',
          message:
            serverRow.resultMessage ||
            (serverRow.status === 'sent'
              ? 'Scheduled post syndicated via server worker.'
              : 'Scheduled post dispatch failed.'),
        });
      }

      if (user && user.emailVerified && (item.status === 'pending' || item.status === 'failed')) {
        try {
          await updateScheduledSocialPost(user.uid, item.id, {
            status: nextItem.status,
            resultMessage: nextItem.resultMessage,
            dispatchedAtMs: nextItem.dispatchedAtMs,
          });
        } catch {
          // ignore
        }
      }
    } else if (!serverRow && item.status === 'pending') {
      // Server restarted or doesn't hold this job yet: re-register or dispatch if due!
      if (item.scheduledForMs <= Date.now()) {
        await dispatchScheduledPostNow(user, item, appLinks);
        const refreshed = loadLocalScheduledPosts(ownerKey).find((x) => x.id === item.id);
        if (refreshed) updatedList.push(refreshed);
      } else {
        await safeApiFetch('/api/social/scheduled-posts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: item.id,
            ownerKey,
            scheduledForMs: item.scheduledForMs,
            webhookUrl: item.webhookUrl,
            provider: item.provider,
            project: {
              id: item.projectId,
              title: item.projectTitle,
              action: item.action,
              category: item.category,
              genre: item.genre,
              bpm: item.bpm,
              musicalKey: item.musicalKey,
              summary: item.summary,
            },
            targets: item.targets,
            authorName: item.authorName || 'SoundDeck Creator',
            shareUrl: buildProjectShareUrl(item.projectId, item.projectTitle),
          }),
        });
        updatedList.push(item);
      }
    } else {
      updatedList.push(item);
    }
  }

  // Merge back any items for other ownerKeys safely
  const otherOwnerItems = loadLocalScheduledPosts().filter((i) => i.ownerKey !== ownerKey);
  saveLocalScheduledPosts([...otherOwnerItems, ...updatedList]);
  return updatedList.sort((a, b) => a.scheduledForMs - b.scheduledForMs);
}
