import { safeApiFetch } from '../services/apiClient';
import type {
  OAuthSocialPlatform,
  OAuthTokenStatus,
  SocialOAuthIntegrationStatus,
} from './socialOAuthClient';

export type OAuthDebugLevel = 'info' | 'success' | 'warn' | 'error';

export type OAuthStateCheckStatus =
  | 'matched'
  | 'mismatch'
  | 'missing_state'
  | 'unknown_or_expired_state'
  | 'platform_mismatch'
  | 'not_checked';

export interface OAuthDebugLogEntry {
  id: string;
  timestamp: number;
  source: 'client' | 'server';
  platform: OAuthSocialPlatform;
  stage: string;
  level: OAuthDebugLevel;
  summary: string;
  errorCode?: string;
  errorDescription?: string;
  stateExpected?: string;
  stateReceived?: string;
  stateStatus?: OAuthStateCheckStatus;
  stateMatched?: boolean | null;
  expectedPlatform?: string;
  codePresent?: boolean;
  fragmentUsed?: boolean;
  redirectUri?: string;
  configured?: boolean;
  missingEnvVars?: string[];
  exchangeHttpStatus?: number | null;
  queryKeys?: string[];
}

export interface PendingOAuthAttempt {
  platform: OAuthSocialPlatform;
  state: string;
  redirectUri: string;
  startedAt: number;
}

export interface PlatformConnectionDebugSummary {
  platform: OAuthSocialPlatform;
  debugHealth: 'healthy' | 'warning' | 'error' | 'unconfigured' | 'idle';
  debugLabel: string;
  tokenStatus: OAuthTokenStatus;
  configured: boolean;
  missingEnvVars: string[];
  redirectUri: string;
  stateStatus: OAuthStateCheckStatus;
  stateExpectedPrefix?: string;
  stateReceivedPrefix?: string;
  codeStatus: 'received' | 'missing' | 'not_run';
  lastErrorCode?: string;
  lastErrorDescription?: string;
  lastSummary: string;
  lastEventAt: number | null;
  eventCount: number;
}

const DEBUG_LOGS_STORAGE_KEY = 'sounddeck_social_oauth_debug_logs';
const PENDING_ATTEMPTS_KEY = 'sounddeck_social_oauth_pending_attempts';
export const OAUTH_DEBUG_UPDATED_EVENT = 'sounddeck-oauth-debug-updated';

function maskNonce(val?: string | null): string | undefined {
  const clean = (val || '').trim();
  if (!clean) return undefined;
  return clean.length > 8 ? `${clean.slice(0, 8)}...` : clean;
}

export function loadOAuthDebugLogs(): OAuthDebugLogEntry[] {
  try {
    const raw = localStorage.getItem(DEBUG_LOGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (item): item is OAuthDebugLogEntry =>
          Boolean(item && typeof item === 'object' && typeof item.platform === 'string')
      );
    }
  } catch {
    // ignore corrupted storage
  }
  return [];
}

function persistOAuthDebugLogs(entries: OAuthDebugLogEntry[]) {
  try {
    localStorage.setItem(DEBUG_LOGS_STORAGE_KEY, JSON.stringify(entries.slice(0, 120)));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(OAUTH_DEBUG_UPDATED_EVENT));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function logOAuthEvent(
  entry: Omit<OAuthDebugLogEntry, 'id' | 'timestamp' | 'source'> & {
    source?: 'client' | 'server';
    timestamp?: number;
  }
): OAuthDebugLogEntry {
  const now = entry.timestamp ?? Date.now();
  const existing = loadOAuthDebugLogs();
  const recentDup = existing.find(
    (item) =>
      item.platform === entry.platform &&
      item.stage === entry.stage &&
      item.summary === entry.summary &&
      Math.abs(now - item.timestamp) < 1500
  );
  if (recentDup) {
    return recentDup;
  }

  const full: OAuthDebugLogEntry = {
    id: `cli_oauth_${now}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: now,
    source: entry.source ?? 'client',
    ...entry,
    stateExpected: maskNonce(entry.stateExpected),
    stateReceived: maskNonce(entry.stateReceived),
  };

  const next = [full, ...existing].slice(0, 120);
  persistOAuthDebugLogs(next);
  return full;
}

export function clearOAuthDebugLogs(): void {
  try {
    localStorage.removeItem(DEBUG_LOGS_STORAGE_KEY);
    sessionStorage.removeItem(PENDING_ATTEMPTS_KEY);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(OAUTH_DEBUG_UPDATED_EVENT));
    }
  } catch {
    // ignore
  }
}

function loadPendingAttempts(): Partial<Record<OAuthSocialPlatform, PendingOAuthAttempt>> {
  try {
    const raw = sessionStorage.getItem(PENDING_ATTEMPTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<
        Record<OAuthSocialPlatform, PendingOAuthAttempt>
      >;
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore
  }
  return {};
}

export function recordPendingOAuthAttempt(
  platform: OAuthSocialPlatform,
  params: { state?: string; redirectUri: string; authUrl?: string }
): void {
  const cleanState = (params.state || '').trim();
  const existing = loadPendingAttempts();
  if (cleanState) {
    existing[platform] = {
      platform,
      state: cleanState,
      redirectUri: params.redirectUri,
      startedAt: Date.now(),
    };
    try {
      sessionStorage.setItem(PENDING_ATTEMPTS_KEY, JSON.stringify(existing));
    } catch {
      // ignore
    }
  }

  logOAuthEvent({
    platform,
    stage: 'auth_initiated',
    level: 'info',
    summary: cleanState
      ? `Prepared OAuth flow with state nonce (${maskNonce(cleanState)})`
      : 'Prepared OAuth flow',
    stateExpected: cleanState || undefined,
    stateStatus: cleanState ? 'not_checked' : undefined,
    redirectUri: params.redirectUri,
    configured: Boolean(params.authUrl),
  });
}

export function verifyClientOAuthState(
  platform: OAuthSocialPlatform,
  receivedState?: string | null,
  serverStateStatus?: string | null,
  serverStateMatched?: boolean | null
): {
  stateStatus: OAuthStateCheckStatus;
  stateMatched: boolean;
  stateExpected?: string;
  stateReceived?: string;
  mismatchDetail?: string;
} {
  const attempts = loadPendingAttempts();
  const pending = attempts[platform];
  const cleanReceived = (receivedState || '').trim();
  const cleanExpected = (pending?.state || '').trim();

  // Consume pending attempt once evaluated
  if (pending) {
    delete attempts[platform];
    try {
      sessionStorage.setItem(PENDING_ATTEMPTS_KEY, JSON.stringify(attempts));
    } catch {
      // ignore
    }
  }

  if (serverStateStatus === 'platform_mismatch') {
    return {
      stateStatus: 'platform_mismatch',
      stateMatched: false,
      stateExpected: cleanExpected || undefined,
      stateReceived: cleanReceived || undefined,
      mismatchDetail: 'Callback state nonce belonged to a different social platform.',
    };
  }

  if (!cleanReceived) {
    return {
      stateStatus: 'missing_state',
      stateMatched: false,
      stateExpected: cleanExpected || undefined,
      mismatchDetail: cleanExpected
        ? `Expected state ${maskNonce(cleanExpected)}, but callback returned no state parameter.`
        : 'Callback returned no state parameter.',
    };
  }

  if (cleanExpected) {
    if (cleanExpected !== cleanReceived) {
      return {
        stateStatus: 'mismatch',
        stateMatched: false,
        stateExpected: cleanExpected,
        stateReceived: cleanReceived,
        mismatchDetail: `Client state mismatch: expected ${maskNonce(
          cleanExpected
        )}, received ${maskNonce(cleanReceived)}.`,
      };
    }
    return {
      stateStatus: 'matched',
      stateMatched: true,
      stateExpected: cleanExpected,
      stateReceived: cleanReceived,
    };
  }

  if (serverStateMatched === false && serverStateStatus) {
    const normalized =
      serverStateStatus === 'unknown_or_expired_state'
        ? 'unknown_or_expired_state'
        : 'mismatch';
    return {
      stateStatus: normalized,
      stateMatched: false,
      stateReceived: cleanReceived,
      mismatchDetail: `Server state validation reported: ${serverStateStatus}.`,
    };
  }

  if (serverStateMatched === true) {
    return {
      stateStatus: 'matched',
      stateMatched: true,
      stateReceived: cleanReceived,
    };
  }

  return {
    stateStatus: 'not_checked',
    stateMatched: true,
    stateReceived: cleanReceived,
  };
}

export async function fetchServerOAuthDebugLogs(): Promise<OAuthDebugLogEntry[]> {
  const res = await safeApiFetch<{
    serverLogs?: Array<{
      id: string;
      timestamp: number;
      platform: OAuthSocialPlatform;
      stage: string;
      outcome: 'ok' | 'warn' | 'error';
      summary: string;
      errorCode?: string;
      errorDescription?: string;
      stateReceived?: string;
      stateStatus?: OAuthStateCheckStatus;
      stateMatched?: boolean | null;
      expectedPlatform?: string;
      codePresent?: boolean;
      fragmentUsed?: boolean;
      redirectUri?: string;
      configured?: boolean;
      missingEnvVars?: string[];
      tokenExchangeStatus?: number;
      queryKeys?: string[];
    }>;
  }>('/api/social/oauth/debug');

  if (!res.ok || !Array.isArray(res.data?.serverLogs)) {
    return [];
  }

  return res.data.serverLogs.map((item) => ({
    id: item.id,
    timestamp: item.timestamp,
    source: 'server',
    platform: item.platform,
    stage: item.stage,
    level: item.outcome === 'ok' ? 'success' : item.outcome === 'warn' ? 'warn' : 'error',
    summary: item.summary,
    errorCode: item.errorCode,
    errorDescription: item.errorDescription,
    stateReceived: item.stateReceived,
    stateStatus: item.stateStatus,
    stateMatched: item.stateMatched,
    expectedPlatform: item.expectedPlatform,
    codePresent: item.codePresent,
    fragmentUsed: item.fragmentUsed,
    redirectUri: item.redirectUri,
    configured: item.configured,
    missingEnvVars: item.missingEnvVars,
    exchangeHttpStatus: item.tokenExchangeStatus ?? null,
    queryKeys: item.queryKeys,
  }));
}

export async function clearServerOAuthDebugLogs(): Promise<boolean> {
  const res = await safeApiFetch<{ ok?: boolean }>('/api/social/oauth/debug/clear', {
    method: 'POST',
  });
  return Boolean(res.ok && res.data?.ok);
}

export function buildPlatformDebugSummary(
  platform: OAuthSocialPlatform,
  mergedLogs: OAuthDebugLogEntry[],
  serverStatus?: SocialOAuthIntegrationStatus,
  localTokenStatus?: OAuthTokenStatus
): PlatformConnectionDebugSummary {
  const platformLogs = mergedLogs
    .filter((l) => l.platform === platform)
    .sort((a, b) => b.timestamp - a.timestamp);

  const latest = platformLogs[0];
  const latestWithError = platformLogs.find(
    (l) => l.level === 'error' || l.errorCode || l.errorDescription
  );
  const latestWithState = platformLogs.find(
    (l) => l.stateStatus && l.stateStatus !== 'not_checked'
  );
  const latestWithCode = platformLogs.find((l) => typeof l.codePresent === 'boolean');

  const configured = serverStatus?.configured ?? latest?.configured ?? false;
  const missingEnvVars = serverStatus?.missingEnvVars ?? latest?.missingEnvVars ?? [];
  const redirectUri =
    serverStatus?.redirectUri ||
    latest?.redirectUri ||
    (typeof window !== 'undefined'
      ? `${window.location.origin}/api/social/oauth/${platform}/callback`
      : `/api/social/oauth/${platform}/callback`);

  const tokenStatus = localTokenStatus ?? serverStatus?.tokenStatus ?? 'disconnected';

  let debugHealth: PlatformConnectionDebugSummary['debugHealth'] = 'idle';
  let debugLabel = 'Idle · No Events';

  if (latest?.level === 'error' || (latestWithError && (!latest || latestWithError.timestamp >= latest.timestamp))) {
    debugHealth = 'error';
    debugLabel =
      latestWithError?.errorCode === 'missing_authorization_code'
        ? 'Missing Auth Code'
        : latestWithError?.errorCode === 'state_mismatch' ||
          latestWithState?.stateStatus === 'mismatch' ||
          latestWithState?.stateStatus === 'platform_mismatch'
        ? 'State Mismatch'
        : 'OAuth Error';
  } else if (
    latest?.level === 'warn' ||
    latestWithState?.stateStatus === 'mismatch' ||
    latestWithState?.stateStatus === 'missing_state' ||
    latestWithState?.stateStatus === 'unknown_or_expired_state'
  ) {
    debugHealth = 'warning';
    debugLabel =
      latest?.errorCode === 'missing_authorization_code'
        ? 'Callback Missing Code'
        : 'Warning · Check Config';
  } else if (tokenStatus === 'active' || latest?.level === 'success') {
    debugHealth = 'healthy';
    debugLabel = tokenStatus === 'active' ? 'Healthy · Verified' : 'OK · Ready';
  } else if (!configured && missingEnvVars.length > 0) {
    debugHealth = 'unconfigured';
    debugLabel = 'Awaiting OAuth Keys';
  }

  return {
    platform,
    debugHealth,
    debugLabel,
    tokenStatus,
    configured,
    missingEnvVars,
    redirectUri,
    stateStatus: latestWithState?.stateStatus || 'not_checked',
    stateExpectedPrefix: latestWithState?.stateExpected,
    stateReceivedPrefix: latestWithState?.stateReceived,
    codeStatus:
      latestWithCode?.codePresent === true
        ? 'received'
        : latestWithCode?.codePresent === false
        ? 'missing'
        : 'not_run',
    lastErrorCode: latestWithError?.errorCode,
    lastErrorDescription: latestWithError?.errorDescription,
    lastSummary:
      latest?.summary ||
      (configured
        ? 'OAuth endpoint configured; no callback trace recorded yet.'
        : `Missing ${missingEnvVars.join(', ') || 'OAuth credentials'} in server Secrets.`),
    lastEventAt: latest?.timestamp ?? null,
    eventCount: platformLogs.length,
  };
}

export function formatOAuthDebugReport(
  summaries: PlatformConnectionDebugSummary[],
  logs: OAuthDebugLogEntry[]
): string {
  return JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      origin: typeof window !== 'undefined' ? window.location.origin : 'server',
      platformSummaries: summaries,
      recentEvents: logs.slice(0, 40),
    },
    null,
    2
  );
}
