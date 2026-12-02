import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Disc3,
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
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  Youtube,
} from 'lucide-react';
import {
  deleteOAuthVaultCredential,
  saveOAuthVaultCredential,
  subscribeOAuthVaultCredentials,
  updateOAuthVaultOrchestrationStatus,
  type OAuthVaultCredentialRecord,
  type OAuthVaultSuite,
} from '../../firebase';
import { copyTextSafely } from '../../assets/studioAssets';
import {
  OAUTH_UPDATED_EVENT,
  clearOAuthVaultSession,
  fetchServerOAuthStatus,
  formatTokenTtl,
  isTrustedOAuthOrigin,
  loadPendingSealedVaultEnvelopes,
  loadStoredOAuthRecords,
  openOAuthProviderPopup,
  orchestrateFirebaseOAuthVault,
  refreshOrGetOAuthReauth,
  removePendingSealedVaultEnvelope,
  savePendingSealedVaultEnvelope,
  saveStoredOAuthRecord,
  sealOAuthCredentialsForVault,
  type OAuthSocialPlatform,
  type PendingSealedVaultEntry,
  type SocialOAuthIntegrationStatus,
  type StoredOAuthTokenRecord,
} from '../../utils/socialOAuthClient';
import {
  OAUTH_DEBUG_UPDATED_EVENT,
  loadOAuthDebugLogs,
  type OAuthDebugLogEntry,
} from '../../utils/socialOAuthLogger';

interface SocialIntegrationHealthPanelProps {
  user: User | null;
  onStatusChanged?: () => void;
  onOpenAuth: () => void;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

type DynamicConnectionState = 'connected' | 'expired' | 'error';

interface SuiteHealthSummary {
  suite: OAuthVaultSuite;
  shortLabel: string;
  title: string;
  subtitle: string;
  idLabel: string;
  secretLabel: string;
  apiKeyLabel: string;
  portalLabel: string;
  developerPortalUrl: string;
  primaryPlatform: OAuthSocialPlatform;
  platforms: OAuthSocialPlatform[];
  state: DynamicConnectionState;
  stateLabel: string;
  detailLine: string;
  errorReason?: string;
  expiresAt: number | null;
  configured: boolean;
  hasClientSecret: boolean;
  hasApiKey: boolean;
  apiKeyHint?: string;
  credentialSourceLabel: string;
  vaultRecord?: OAuthVaultCredentialRecord;
  pendingRecord?: PendingSealedVaultEntry;
  devRedirectUri: string;
  sharedRedirectUri: string;
}

const ALL_VAULT_SUITES: OAuthVaultSuite[] = ['spotify', 'meta', 'youtube', 'x', 'tiktok'];

function getDefaultRedirectUris(platform: OAuthSocialPlatform) {
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://sounddeck.studio';
  const callbackPath = `/api/social/oauth/${platform}/callback`;
  return {
    dev: `${origin.replace(/^(https?:\/\/)ais-pre-/i, '$1ais-dev-')}${callbackPath}`,
    shared: `${origin.replace(/^(https?:\/\/)ais-dev-/i, '$1ais-pre-')}${callbackPath}`,
  };
}

function SuiteIcon({ suite, className = 'w-4 h-4' }: { suite: OAuthVaultSuite; className?: string }) {
  if (suite === 'spotify') return <Disc3 className={`${className} text-green-400`} />;
  if (suite === 'youtube') return <Youtube className={`${className} text-rose-400`} />;
  if (suite === 'tiktok') return <Music2 className={`${className} text-cyan-400`} />;
  if (suite === 'x') {
    return (
      <span className="font-mono text-xs font-bold leading-none text-slate-100" aria-hidden="true">
        X
      </span>
    );
  }
  return <Share2 className={`${className} text-sky-400`} />;
}

export function SocialIntegrationHealthPanel({
  user,
  onStatusChanged,
  onOpenAuth,
  onNotify,
  onError,
}: SocialIntegrationHealthPanelProps) {
  const [serverStatuses, setServerStatuses] = useState<SocialOAuthIntegrationStatus[] | null>(null);
  const [localRecords, setLocalRecords] = useState<
    Partial<Record<OAuthSocialPlatform, StoredOAuthTokenRecord>>
  >(() => loadStoredOAuthRecords());
  const [debugLogs, setDebugLogs] = useState<OAuthDebugLogEntry[]>(() => loadOAuthDebugLogs());
  const [vaultRecords, setVaultRecords] = useState<
    Partial<Record<OAuthVaultSuite, OAuthVaultCredentialRecord>>
  >({});
  const [pendingEnvelopes, setPendingEnvelopes] = useState<
    Partial<Record<OAuthVaultSuite, PendingSealedVaultEntry>>
  >(() => loadPendingSealedVaultEnvelopes());
  const [recentErrorBySuite, setRecentErrorBySuite] = useState<
    Partial<Record<OAuthVaultSuite, string>>
  >({});

  const [checkingHealth, setCheckingHealth] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [activeSuite, setActiveSuite] = useState<OAuthVaultSuite>('spotify');
  const [clientIdInput, setClientIdInput] = useState('');
  const [clientSecretInput, setClientSecretInput] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showClientId, setShowClientId] = useState(false);
  const [showClientSecret, setShowClientSecret] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [autoLaunchOAuth, setAutoLaunchOAuth] = useState(true);
  const [savingVault, setSavingVault] = useState(false);
  const [orchestratingSuite, setOrchestratingSuite] = useState<OAuthVaultSuite | null>(null);
  const [deletingSuite, setDeletingSuite] = useState<OAuthVaultSuite | null>(null);
  const [copiedUriKey, setCopiedUriKey] = useState<string | null>(null);

  const hydratedVaultKeysRef = useRef<Set<string>>(new Set());

  const refreshHealthState = useCallback(async () => {
    setCheckingHealth(true);
    try {
      setLocalRecords(loadStoredOAuthRecords());
      setDebugLogs(loadOAuthDebugLogs());
      setPendingEnvelopes(loadPendingSealedVaultEnvelopes());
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
    } finally {
      setCheckingHealth(false);
    }
  }, []);

  useEffect(() => {
    void refreshHealthState();
  }, [refreshHealthState]);

  // Subscribe to owner-scoped encrypted vault credentials in Firestore for all 5 suites
  useEffect(() => {
    if (!user?.uid) {
      setVaultRecords({});
      hydratedVaultKeysRef.current.clear();
      return;
    }

    const unsub = subscribeOAuthVaultCredentials(user.uid, (records) => {
      setVaultRecords(records);
    });
    return unsub;
  }, [user?.uid]);

  // Flush any sealed ciphertext envelopes created prior to sign-in into Firestore automatically
  useEffect(() => {
    if (!user?.uid) return;
    const pending = loadPendingSealedVaultEnvelopes();
    const entries = Object.values(pending).filter(
      (e): e is PendingSealedVaultEntry => Boolean(e?.encryptedPayload)
    );
    if (entries.length === 0) return;

    let cancelled = false;
    const flush = async () => {
      for (const entry of entries) {
        if (cancelled) return;
        try {
          await saveOAuthVaultCredential(user.uid, entry.providerSuite, {
            encryptedPayload: entry.encryptedPayload,
            iv: entry.iv,
            authTag: entry.authTag,
            keyVersion: entry.keyVersion,
            clientIdHint: entry.clientIdHint,
            hasClientSecret: entry.hasClientSecret,
            hasApiKey: Boolean(entry.hasApiKey),
            orchestrationStatus: 'configured',
            lastError: '',
          });
          removePendingSealedVaultEnvelope(entry.providerSuite);
        } catch {
          // Keep queued if write fails
        }
      }
      if (!cancelled) {
        setPendingEnvelopes(loadPendingSealedVaultEnvelopes());
      }
    };
    void flush();
    return () => {
      cancelled = true;
    };
  }, [user?.uid]);

  // Auto-hydrate sealed Firebase credentials into server orchestrator httpOnly session cookie once per revision
  useEffect(() => {
    if (!user?.uid) return;
    let cancelled = false;

    const hydrate = async () => {
      let hydratedAny = false;
      for (const suite of ALL_VAULT_SUITES) {
        const rec = vaultRecords[suite];
        if (!rec?.encryptedPayload || !rec?.iv || !rec?.authTag) continue;
        const fingerprint = `${suite}:${rec.updatedAtMs}:${rec.iv}`;
        if (hydratedVaultKeysRef.current.has(fingerprint)) continue;
        hydratedVaultKeysRef.current.add(fingerprint);

        const res = await orchestrateFirebaseOAuthVault({
          providerSuite: suite,
          encryptedPayload: rec.encryptedPayload,
          iv: rec.iv,
          authTag: rec.authTag,
          issueAuthUrl: false,
        });
        if (cancelled) return;
        if (res.ok) {
          hydratedAny = true;
        } else if (!res.isStaticFallback && res.error) {
          setRecentErrorBySuite((prev) => ({ ...prev, [suite]: res.error }));
          void updateOAuthVaultOrchestrationStatus(user.uid, suite, 'error', res.error).catch(
            () => {}
          );
        }
      }
      if (hydratedAny && !cancelled) {
        void refreshHealthState();
        onStatusChanged?.();
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [onStatusChanged, refreshHealthState, user?.uid, vaultRecords]);

  // Listen for OAuth popup results & debug log updates
  useEffect(() => {
    const onOAuthEvent = () => {
      setLocalRecords(loadStoredOAuthRecords());
      setDebugLogs(loadOAuthDebugLogs());
      setPendingEnvelopes(loadPendingSealedVaultEnvelopes());
      void refreshHealthState();
    };

    const onWindowMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      const payload = event.data as {
        type?: string;
        platform?: string;
        error?: string;
        errorCode?: string;
        connectedAt?: number;
        expiresAt?: number;
      } | null;
      if (!payload || typeof payload !== 'object' || !payload.platform) return;

      const plat = payload.platform.toLowerCase();
      const suite: OAuthVaultSuite | null =
        plat === 'spotify'
          ? 'spotify'
          : plat === 'youtube'
          ? 'youtube'
          : plat === 'x'
          ? 'x'
          : plat === 'tiktok'
          ? 'tiktok'
          : plat === 'facebook' || plat === 'instagram' || plat === 'whatsapp'
          ? 'meta'
          : null;
      if (!suite) return;

      if (payload.type === 'SOCIAL_OAUTH_CONNECTED') {
        setRecentErrorBySuite((prev) => {
          const next = { ...prev };
          delete next[suite];
          return next;
        });
        if (user?.uid && vaultRecords[suite]) {
          void updateOAuthVaultOrchestrationStatus(user.uid, suite, 'connected', '').catch(() => {});
        }
        void refreshHealthState();
      } else if (payload.type === 'SOCIAL_OAUTH_ERROR') {
        const errMsg =
          payload.error ||
          payload.errorCode ||
          `${suite.toUpperCase()} OAuth handshake returned an error.`;
        setRecentErrorBySuite((prev) => ({ ...prev, [suite]: errMsg }));
        if (user?.uid && vaultRecords[suite]) {
          void updateOAuthVaultOrchestrationStatus(user.uid, suite, 'error', errMsg).catch(() => {});
        }
        void refreshHealthState();
      }
    };

    window.addEventListener(OAUTH_UPDATED_EVENT, onOAuthEvent);
    window.addEventListener(OAUTH_DEBUG_UPDATED_EVENT, onOAuthEvent);
    window.addEventListener('message', onWindowMessage);
    return () => {
      window.removeEventListener(OAUTH_UPDATED_EVENT, onOAuthEvent);
      window.removeEventListener(OAUTH_DEBUG_UPDATED_EVENT, onOAuthEvent);
      window.removeEventListener('message', onWindowMessage);
    };
  }, [refreshHealthState, user?.uid, vaultRecords]);

  const suiteSummaries = useMemo<SuiteHealthSummary[]>(() => {
    const serverMap = new Map<OAuthSocialPlatform, SocialOAuthIntegrationStatus>();
    for (const item of serverStatuses || []) {
      serverMap.set(item.platform, item);
    }

    const specs: Array<{
      suite: OAuthVaultSuite;
      shortLabel: string;
      title: string;
      subtitle: string;
      idLabel: string;
      secretLabel: string;
      apiKeyLabel: string;
      portalLabel: string;
      developerPortalUrl: string;
      primaryPlatform: OAuthSocialPlatform;
      platforms: OAuthSocialPlatform[];
    }> = [
      {
        suite: 'spotify',
        shortLabel: 'Spotify',
        title: 'Spotify OAuth',
        subtitle: 'Artist Profile, Top Tracks & Release Catalog',
        idLabel: 'Spotify Client ID',
        secretLabel: 'Spotify Client Secret',
        apiKeyLabel: 'Spotify API Key / App Token',
        portalLabel: 'Spotify Developer Dashboard (Settings)',
        developerPortalUrl: 'https://developer.spotify.com/dashboard',
        primaryPlatform: 'spotify',
        platforms: ['spotify'],
      },
      {
        suite: 'meta',
        shortLabel: 'Meta (FB · IG · WA)',
        title: 'Meta Omnichannel OAuth',
        subtitle: 'Facebook Pages · Instagram Graph · WhatsApp Business',
        idLabel: 'Meta App ID / Client ID',
        secretLabel: 'Meta App Secret / Client Secret',
        apiKeyLabel: 'Meta Graph / API Key',
        portalLabel: 'Meta for Developers (Facebook Login Settings)',
        developerPortalUrl: 'https://developers.facebook.com/apps/',
        primaryPlatform: 'instagram',
        platforms: ['instagram', 'facebook', 'whatsapp'],
      },
      {
        suite: 'youtube',
        shortLabel: 'YouTube',
        title: 'YouTube (Google) OAuth',
        subtitle: 'Channel Profile, Uploads & Video Sync',
        idLabel: 'Google / YouTube Client ID',
        secretLabel: 'Google / YouTube Client Secret',
        apiKeyLabel: 'YouTube Data API Key',
        portalLabel: 'Google Cloud Credentials Console',
        developerPortalUrl: 'https://console.cloud.google.com/apis/credentials',
        primaryPlatform: 'youtube',
        platforms: ['youtube'],
      },
      {
        suite: 'x',
        shortLabel: 'X (Twitter)',
        title: 'X (Twitter) OAuth 2.0',
        subtitle: 'Creator Handle, Followers & Post Feed Sync',
        idLabel: 'X OAuth 2.0 Client ID',
        secretLabel: 'X OAuth 2.0 Client Secret',
        apiKeyLabel: 'X API Key / Bearer Token',
        portalLabel: 'X Developer Portal (User Authentication Settings)',
        developerPortalUrl: 'https://developer.x.com/en/portal/dashboard',
        primaryPlatform: 'x',
        platforms: ['x'],
      },
      {
        suite: 'tiktok',
        shortLabel: 'TikTok',
        title: 'TikTok Open API OAuth',
        subtitle: 'Creator Profile & Video Release Sync',
        idLabel: 'TikTok Client Key',
        secretLabel: 'TikTok Client Secret',
        apiKeyLabel: 'TikTok API Key',
        portalLabel: 'TikTok for Developers (Login Kit Settings)',
        developerPortalUrl: 'https://developers.tiktok.com/apps/',
        primaryPlatform: 'tiktok',
        platforms: ['tiktok'],
      },
    ];

    return specs.map((spec) => {
      const vaultRec = vaultRecords[spec.suite];
      const pendingRec = pendingEnvelopes[spec.suite];
      const serverItems = spec.platforms
        .map((p) => serverMap.get(p))
        .filter((v): v is SocialOAuthIntegrationStatus => Boolean(v));
      const primaryServer = serverMap.get(spec.primaryPlatform) || serverItems[0];

      const now = Date.now();
      let activeExpiresAt: number | null = null;
      let expiredExpiresAt: number | null = null;
      for (const p of spec.platforms) {
        const srv = serverMap.get(p);
        const loc = localRecords[p];
        const exp = srv?.expiresAt ?? loc?.expiresAt ?? null;
        if (exp && exp > now) {
          if (!activeExpiresAt || exp > activeExpiresAt) activeExpiresAt = exp;
        } else if (exp && exp <= now) {
          if (!expiredExpiresAt || exp > expiredExpiresAt) expiredExpiresAt = exp;
        }
      }

      const suiteLogs = debugLogs.filter((entry) => spec.platforms.includes(entry.platform));
      const latestLog = suiteLogs[0];
      const latestLogIsError =
        latestLog &&
        latestLog.level === 'error' &&
        (!activeExpiresAt ||
          latestLog.timestamp > (localRecords[spec.primaryPlatform]?.lastRefreshedAt || 0));

      const explicitError =
        recentErrorBySuite[spec.suite] ||
        vaultRec?.lastError ||
        (latestLogIsError ? latestLog.errorDescription || latestLog.summary : undefined);

      const configured = Boolean(
        vaultRec?.encryptedPayload ||
          pendingRec?.encryptedPayload ||
          serverItems.some((s) => s.configured)
      );
      const hasClientSecret = Boolean(
        vaultRec?.hasClientSecret ||
          pendingRec?.hasClientSecret ||
          serverItems.some((s) => s.hasClientSecret)
      );
      const hasApiKey = Boolean(
        vaultRec?.hasApiKey ||
          pendingRec?.hasApiKey ||
          serverItems.some((s) => s.hasApiKey)
      );
      const apiKeyHint = primaryServer?.apiKeyHint || pendingRec?.apiKeyHint;

      let state: DynamicConnectionState = 'expired';
      let stateLabel = 'Expired';
      let detailLine = 'Awaiting OAuth token orchestration';

      if (explicitError) {
        state = 'error';
        stateLabel = 'Error';
        detailLine = explicitError;
      } else if (activeExpiresAt) {
        state = 'connected';
        const isSoon = activeExpiresAt - now < 24 * 60 * 60 * 1000;
        stateLabel = isSoon ? 'Connected · Expiring Soon' : 'Connected';
        detailLine = `Live token · ${formatTokenTtl(activeExpiresAt)}`;
      } else if (expiredExpiresAt) {
        state = 'expired';
        stateLabel = 'Expired';
        detailLine = hasApiKey
          ? 'API Key active · OAuth user token expired (re-auth if needed)'
          : 'Token expired — re-authorize or refresh OAuth session';
      } else if (hasApiKey && !configured) {
        state = 'connected';
        stateLabel = 'API Key Active';
        detailLine = 'Encrypted API Key sealed — ready for live API sync & catalog lookups';
      } else if (vaultRec || pendingRec || configured) {
        state = vaultRec?.orchestrationStatus === 'error' ? 'error' : hasApiKey ? 'connected' : 'expired';
        stateLabel =
          vaultRec?.orchestrationStatus === 'error'
            ? 'Error'
            : hasApiKey
            ? 'API Key Ready'
            : 'Expired';
        detailLine = hasClientSecret
          ? hasApiKey
            ? 'ID + Secret + API Key sealed — Sync Data or Connect OAuth'
            : 'Full ID + Secret sealed — click Connect / Re-Auth to activate token'
          : hasApiKey
          ? 'API Key sealed — ready for live data sync'
          : 'Client ID active — add Client Secret or API Key in Auto-Sync Setup';
      } else {
        state = 'expired';
        stateLabel = 'Expired';
        detailLine = `Click Auto-Sync Setup to add ${spec.shortLabel} Client ID, Secret or API Key`;
      }

      let credentialSourceLabel = 'No credentials sealed';
      if (primaryServer?.clientIdSource === 'server_env') {
        credentialSourceLabel = primaryServer.hasClientSecret
          ? hasApiKey
            ? 'Server Env Secrets + API Key'
            : 'Server Environment Secrets'
          : hasApiKey
          ? 'Server Client ID + API Key'
          : 'Server Client ID';
      } else if (vaultRec) {
        credentialSourceLabel = `Firebase Vault (${vaultRec.clientIdHint}) · AES-256-GCM`;
      } else if (pendingRec) {
        credentialSourceLabel = `Sealed Session (${pendingRec.clientIdHint}) · Sign in to persist`;
      } else if (primaryServer?.clientIdSource === 'firebase_vault') {
        credentialSourceLabel = primaryServer.hasClientSecret
          ? hasApiKey
            ? 'Encrypted Session (ID + Secret + API Key)'
            : 'Encrypted Orchestrator Session (ID + Secret)'
          : hasApiKey
          ? 'Encrypted API Key Session'
          : 'Encrypted Orchestrator Session';
      } else if (primaryServer?.clientIdSource === 'user_client_id') {
        credentialSourceLabel = hasApiKey ? 'Public Client ID + API Key' : 'Public Client ID';
      } else if (hasApiKey) {
        credentialSourceLabel = `API Key Active (${apiKeyHint || 'API-••••'})`;
      }

      const fallbackUris = getDefaultRedirectUris(spec.primaryPlatform);
      return {
        suite: spec.suite,
        shortLabel: spec.shortLabel,
        title: spec.title,
        subtitle: spec.subtitle,
        idLabel: spec.idLabel,
        secretLabel: spec.secretLabel,
        apiKeyLabel: spec.apiKeyLabel,
        portalLabel: spec.portalLabel,
        developerPortalUrl: primaryServer?.developerPortalUrl || spec.developerPortalUrl,
        primaryPlatform: spec.primaryPlatform,
        platforms: spec.platforms,
        state,
        stateLabel,
        detailLine,
        errorReason: explicitError,
        expiresAt: activeExpiresAt ?? expiredExpiresAt,
        configured,
        hasClientSecret,
        hasApiKey,
        apiKeyHint,
        credentialSourceLabel,
        vaultRecord: vaultRec,
        pendingRecord: pendingRec,
        devRedirectUri: primaryServer?.devRedirectUri || fallbackUris.dev,
        sharedRedirectUri: primaryServer?.sharedRedirectUri || fallbackUris.shared,
      };
    });
  }, [debugLogs, localRecords, pendingEnvelopes, recentErrorBySuite, serverStatuses, vaultRecords]);

  const activeSuiteSummary = useMemo(
    () => suiteSummaries.find((s) => s.suite === activeSuite) || suiteSummaries[0],
    [activeSuite, suiteSummaries]
  );

  const handleOpenSetup = (suite?: OAuthVaultSuite) => {
    if (suite) setActiveSuite(suite);
    setClientIdInput('');
    setClientSecretInput('');
    setApiKeyInput('');
    setShowClientId(false);
    setShowClientSecret(false);
    setShowApiKey(false);
    setSetupOpen(true);
  };

  const handleCopyUri = async (key: string, uri: string) => {
    const ok = await copyTextSafely(uri);
    if (ok) {
      setCopiedUriKey(key);
      window.setTimeout(() => setCopiedUriKey(null), 1800);
      onNotify('Copied OAuth Redirect URI to clipboard.');
    }
  };

  const handleLaunchOrchestrationForSuite = async (suite: OAuthVaultSuite) => {
    const summary = suiteSummaries.find((s) => s.suite === suite);
    if (!summary) return;
    setOrchestratingSuite(suite);
    try {
      const sealedSource = summary.vaultRecord || summary.pendingRecord;
      if (sealedSource) {
        const orch = await orchestrateFirebaseOAuthVault({
          providerSuite: suite,
          platform: summary.primaryPlatform,
          encryptedPayload: sealedSource.encryptedPayload,
          iv: sealedSource.iv,
          authTag: sealedSource.authTag,
          issueAuthUrl: true,
        });
        if (!orch.ok) {
          const msg = orch.error || `Failed to orchestrate ${summary.shortLabel} vault credentials.`;
          setRecentErrorBySuite((prev) => ({ ...prev, [suite]: msg }));
          if (user?.uid && summary.vaultRecord) {
            void updateOAuthVaultOrchestrationStatus(user.uid, suite, 'error', msg).catch(() => {});
          }
          onError(msg);
          return;
        }
        if (orch.authUrl) {
          const opened = openOAuthProviderPopup(summary.primaryPlatform, orch.authUrl);
          if (!opened) {
            onError(`Popup blocked for ${summary.title}. Allow popups for SoundDeck and retry.`);
          } else {
            onNotify(`Launched ${summary.title} full OAuth sign-in using encrypted credentials.`);
          }
          return;
        }
      }

      const res = await refreshOrGetOAuthReauth(summary.primaryPlatform);
      if (res.refreshed) {
        setRecentErrorBySuite((prev) => {
          const next = { ...prev };
          delete next[suite];
          return next;
        });
        if (user?.uid && summary.vaultRecord) {
          void updateOAuthVaultOrchestrationStatus(user.uid, suite, 'connected', '').catch(() => {});
        }
        void refreshHealthState();
        onStatusChanged?.();
        onNotify(`${summary.title} access token refreshed cleanly.`);
        return;
      }

      if (res.configured && res.authUrl) {
        const opened = openOAuthProviderPopup(summary.primaryPlatform, res.authUrl);
        if (!opened) {
          onError(`Popup blocked for ${summary.title}. Allow popups for SoundDeck and retry.`);
        } else {
          onNotify(`Opened ${summary.title} OAuth consent window.`);
        }
        return;
      }

      handleOpenSetup(suite);
      onNotify(`Enter your ${summary.shortLabel} Client ID & Client Secret in Auto-Sync Setup to connect.`);
    } finally {
      setOrchestratingSuite(null);
    }
  };

  const handleSaveSealedCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedId = clientIdInput.trim();
    const trimmedSecret = clientSecretInput.trim();
    const trimmedApiKey = apiKeyInput.trim();
    const targetSummary = activeSuiteSummary;

    if (!trimmedId && !trimmedSecret && !trimmedApiKey) {
      onError(
        `Enter your ${targetSummary?.idLabel || 'Client ID'}, Client Secret, or ${
          targetSummary?.apiKeyLabel || 'API Key'
        }.`
      );
      return;
    }

    if (
      activeSuite === 'tiktok' &&
      trimmedId &&
      !trimmedSecret &&
      !trimmedApiKey &&
      !targetSummary?.hasClientSecret
    ) {
      onError('TikTok OAuth requires both Client Key and Client Secret (or provide an API Key).');
      return;
    }

    setSavingVault(true);
    try {
      const sealed = await sealOAuthCredentialsForVault({
        providerSuite: activeSuite,
        clientId: trimmedId,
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
        const errMsg = sealed.error || 'Failed to encrypt credentials on the server.';
        setRecentErrorBySuite((prev) => ({ ...prev, [activeSuite]: errMsg }));
        onError(errMsg);
        return;
      }

      let savedToFirestore = false;
      if (user?.uid) {
        await saveOAuthVaultCredential(user.uid, activeSuite, {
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
        removePendingSealedVaultEnvelope(activeSuite);
        savedToFirestore = true;
      } else {
        savePendingSealedVaultEnvelope({
          providerSuite: activeSuite,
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

      setRecentErrorBySuite((prev) => {
        const next = { ...prev };
        delete next[activeSuite];
        return next;
      });

      setClientIdInput('');
      setClientSecretInput('');
      setApiKeyInput('');
      setShowClientId(false);
      setShowClientSecret(false);
      setShowApiKey(false);

      await refreshHealthState();
      onStatusChanged?.();

      const suiteName = targetSummary?.shortLabel || activeSuite.toUpperCase();
      const savedKinds: string[] = [];
      if (trimmedId || sealed.configured) savedKinds.push('Client ID');
      if (sealed.hasClientSecret) savedKinds.push('Client Secret');
      if (sealed.hasApiKey) savedKinds.push('API Key');
      const kindLabel = savedKinds.length > 0 ? savedKinds.join(' + ') : 'Credentials';

      if (savedToFirestore) {
        onNotify(
          `Encrypted ${suiteName} ${kindLabel} saved to Firebase & activated for syncing.`
        );
      } else {
        onNotify(
          `Encrypted ${suiteName} ${kindLabel} activated on server! Sign in anytime to persist across sessions.`
        );
      }

      const canIssueOAuthUrl = Boolean(sealed.configured);
      if (autoLaunchOAuth && canIssueOAuthUrl) {
        const targetPlat = targetSummary?.primaryPlatform || 'spotify';
        const orch = await orchestrateFirebaseOAuthVault({
          providerSuite: activeSuite,
          platform: targetPlat,
          encryptedPayload: sealed.encryptedPayload,
          iv: sealed.iv,
          authTag: sealed.authTag,
          issueAuthUrl: true,
        });
        if (orch.ok && orch.authUrl) {
          const opened = openOAuthProviderPopup(targetPlat, orch.authUrl);
          if (!opened) {
            onError('Popup blocked by browser. Click "Connect / Re-Auth" once popups are allowed.');
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save encrypted credentials.';
      setRecentErrorBySuite((prev) => ({ ...prev, [activeSuite]: msg }));
      onError(msg);
    } finally {
      setSavingVault(false);
    }
  };

  const handleDeleteVaultEntry = async (suite: OAuthVaultSuite) => {
    setDeletingSuite(suite);
    try {
      const tasks: Promise<unknown>[] = [clearOAuthVaultSession(suite)];
      if (user?.uid && vaultRecords[suite]) {
        tasks.push(deleteOAuthVaultCredential(user.uid, suite));
      }
      await Promise.all(tasks);
      removePendingSealedVaultEnvelope(suite);
      setRecentErrorBySuite((prev) => {
        const next = { ...prev };
        delete next[suite];
        return next;
      });
      await refreshHealthState();
      onStatusChanged?.();
      onNotify(`Removed encrypted ${suite.toUpperCase()} credentials.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to remove vault credentials.');
    } finally {
      setDeletingSuite(null);
    }
  };

  const connectedTotal = suiteSummaries.filter((s) => s.state === 'connected').length;
  const errorTotal = suiteSummaries.filter((s) => s.state === 'error').length;
  const expiredTotal = suiteSummaries.filter((s) => s.state === 'expired').length;

  return (
    <div
      aria-label="Social Integration Health"
      className="rounded-xl bg-[#13161B] border border-[#232833] overflow-hidden"
    >
      {/* Panel Header */}
      <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#232833]">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h4 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Social Integration Health</span>
            </h4>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono tabular-nums text-slate-400">
              <span className={connectedTotal > 0 ? 'text-emerald-400 font-medium' : 'text-slate-400'}>
                {connectedTotal} Connected
              </span>
              <span aria-hidden="true">·</span>
              <span className={expiredTotal > 0 ? 'text-amber-400 font-medium' : 'text-slate-400'}>
                {expiredTotal} Expired
              </span>
              <span aria-hidden="true">·</span>
              <span className={errorTotal > 0 ? 'text-rose-400 font-medium' : 'text-slate-400'}>
                {errorTotal} Error
              </span>
            </div>
          </div>
          <p className="text-xs text-slate-400 max-w-2xl">
            Add your Developer Client ID, Client Secret, or API Key for Spotify, Meta, YouTube, X, or TikTok to unlock authorization-code OAuth + direct API key syncing encrypted via AES-256-GCM to Firebase.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={checkingHealth}
            onClick={() => void refreshHealthState()}
            className="min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-slate-200 flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-400 ${checkingHealth ? 'animate-spin' : ''}`} />
            <span>{checkingHealth ? 'Checking...' : 'Check Health'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (setupOpen) {
                setSetupOpen(false);
              } else {
                handleOpenSetup(activeSuite);
              }
            }}
            className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition-all whitespace-nowrap"
          >
            <KeyRound className="w-3.5 h-3.5 shrink-0" />
            <span>Auto-Sync Setup</span>
          </button>
        </div>
      </div>

      {/* Dynamic Health Cards for All 5 Developer App Suites */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-px bg-[#232833]">
        {suiteSummaries.map((summary) => {
          const isOrchestrating = orchestratingSuite === summary.suite;
          const statusColor =
            summary.state === 'connected'
              ? 'text-emerald-400'
              : summary.state === 'error'
              ? 'text-rose-400'
              : 'text-amber-400';

          const StatusIcon =
            summary.state === 'connected'
              ? CheckCircle2
              : summary.state === 'error'
              ? ShieldAlert
              : Clock;

          return (
            <div key={summary.suite} className="p-4 sm:p-5 space-y-3 bg-[#0B0D10]">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-[#13161B] border border-[#232833] flex items-center justify-center shrink-0">
                    <SuiteIcon suite={summary.suite} className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-sm font-semibold text-slate-100 truncate">
                      {summary.title}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">{summary.subtitle}</div>
                  </div>
                </div>

                {/* Unboxed Inline Status Indicator (Zero-Pill Rule) */}
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 ${statusColor}`}
                >
                  <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>{summary.stateLabel}</span>
                </span>
              </div>

              <div className="space-y-1 text-xs">
                <div
                  className={`font-mono text-[11px] ${
                    summary.state === 'error' ? 'text-rose-300' : 'text-slate-300'
                  }`}
                >
                  {summary.detailLine}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Lock className="w-3 h-3 text-amber-400/80 shrink-0" />
                    <span>{summary.credentialSourceLabel}</span>
                  </span>
                  {(summary.configured || summary.hasApiKey) && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-mono ${
                          summary.hasClientSecret || summary.hasApiKey
                            ? 'text-emerald-300/90'
                            : 'text-amber-300/90'
                        }`}
                      >
                        {summary.configured && summary.hasClientSecret && summary.hasApiKey
                          ? 'ID + Secret + API Key'
                          : summary.configured && summary.hasClientSecret
                          ? 'ID + Secret Full Harness'
                          : summary.configured && summary.hasApiKey
                          ? 'Client ID + API Key'
                          : summary.hasApiKey
                          ? 'API Key Active'
                          : 'Client ID Only'}
                      </span>
                    </>
                  )}
                </div>

                {summary.suite === 'meta' && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <Share2 className="w-3 h-3 text-sky-400" />
                      <span>Facebook</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Instagram className="w-3 h-3 text-pink-400" />
                      <span>Instagram</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessageCircle className="w-3 h-3 text-emerald-400" />
                      <span>WhatsApp</span>
                    </span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isOrchestrating}
                  onClick={() => void handleLaunchOrchestrationForSuite(summary.suite)}
                  className={`min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-50 whitespace-nowrap ${
                    summary.state === 'connected'
                      ? 'bg-[#13161B] hover:bg-[#1B2028] border border-[#2A313E] text-slate-200'
                      : 'bg-[#1B2028] hover:bg-[#252B36] border border-amber-500/40 text-amber-300'
                  }`}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isOrchestrating ? 'animate-spin' : ''}`} />
                  <span>
                    {isOrchestrating
                      ? 'Orchestrating...'
                      : summary.state === 'connected'
                      ? 'Refresh OAuth'
                      : summary.state === 'error'
                      ? 'Retry OAuth'
                      : 'Connect / Re-Auth'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenSetup(summary.suite)}
                  className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-300 inline-flex items-center gap-1.5 active:scale-95 transition-all whitespace-nowrap"
                >
                  <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                  <span>
                    {summary.vaultRecord || summary.pendingRecord || summary.hasApiKey
                      ? 'Update ID / Secret / Key'
                      : 'Add ID, Secret & API Key'}
                  </span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Expandable Auto-Sync Setup Encrypted Credential Vault Form */}
      {setupOpen && activeSuiteSummary && (
        <div className="border-t border-[#232833] bg-[#0B0D10] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Auto-Sync Setup · Client ID, Client Secret &amp; API Key Vault</span>
              </div>
              <p className="text-xs text-slate-400">
                Enter any combination of <span className="text-slate-200 font-medium">Client ID</span>,{' '}
                <span className="text-slate-200 font-medium">Client Secret</span>, and{' '}
                <span className="text-slate-200 font-medium">API Key</span> below. Credentials are sealed with{' '}
                <span className="font-mono text-slate-300">AES-256-GCM</span> for server-side OAuth code exchange, API-key data lookups, and metadata syncing.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSetupOpen(false)}
              className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-300 inline-flex items-center gap-1 self-start sm:self-auto active:scale-95 transition-all"
            >
              <X className="w-3.5 h-3.5" />
              <span>Close</span>
            </button>
          </div>

          {/* Suite Selector Tabs (All 5 Suites) */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Select OAuth platform for Auto-Sync Setup"
              className="flex flex-wrap items-center gap-1 bg-[#13161B] border border-[#232833] rounded-lg p-1"
            >
              {suiteSummaries.map((s) => (
                <button
                  key={s.suite}
                  type="button"
                  role="tab"
                  aria-selected={activeSuite === s.suite}
                  onClick={() => handleOpenSetup(s.suite)}
                  className={`min-h-[40px] px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 active:scale-95 transition-all whitespace-nowrap ${
                    activeSuite === s.suite
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <SuiteIcon
                    suite={s.suite}
                    className={`w-3.5 h-3.5 ${activeSuite === s.suite ? '!text-slate-950' : ''}`}
                  />
                  <span>{s.shortLabel}</span>
                </button>
              ))}
            </div>

            <a
              href={activeSuiteSummary.developerPortalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#2A313E] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 active:scale-95 transition-all"
            >
              <span>Open {activeSuiteSummary.shortLabel} Developer Portal</span>
              <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
            </a>
          </div>

          {!user && (
            <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="text-amber-200">
                Credentials activate immediately on the server now. Sign in with Google to also sync your encrypted vault permanently across Firebase sessions.
              </div>
              <button
                type="button"
                onClick={onOpenAuth}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold whitespace-nowrap active:scale-95 transition-all self-start sm:self-auto"
              >
                Sign In to Sync Vault
              </button>
            </div>
          )}

          {(activeSuiteSummary.vaultRecord || activeSuiteSummary.pendingRecord) && (
            <div className="p-3 rounded-lg bg-emerald-500/[0.06] border border-emerald-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="space-y-0.5">
                <div className="text-emerald-300 font-medium flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {activeSuiteSummary.vaultRecord
                      ? `Encrypted Credentials Active in Firebase (${activeSuiteSummary.vaultRecord.keyVersion})`
                      : 'Encrypted Credentials Active on Server Session (Sign in to save permanently to Firebase)'}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-slate-400">
                  Key Hint:{' '}
                  {activeSuiteSummary.vaultRecord?.clientIdHint ||
                    activeSuiteSummary.pendingRecord?.clientIdHint}{' '}
                  ·{' '}
                  {activeSuiteSummary.hasClientSecret && activeSuiteSummary.hasApiKey
                    ? 'Secret + API Key Sealed · Full OAuth & Direct API Harness'
                    : activeSuiteSummary.hasClientSecret
                    ? 'Client Secret Sealed · Full Authorization Code & Refresh Harness'
                    : activeSuiteSummary.hasApiKey
                    ? 'API Key Sealed · Direct Provider Sync Enabled'
                    : 'Public Client ID Only'}
                </div>
              </div>
              <button
                type="button"
                disabled={deletingSuite === activeSuite}
                onClick={() => void handleDeleteVaultEntry(activeSuite)}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#13161B] hover:bg-rose-950/60 border border-[#2A313E] hover:border-rose-500/40 text-xs text-rose-300 inline-flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-50 self-start sm:self-auto"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingSuite === activeSuite ? 'Removing...' : 'Clear Credentials'}</span>
              </button>
            </div>
          )}

          <form onSubmit={(e) => void handleSaveSealedCredentials(e)} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Encrypted Client ID Field */}
              <div className="space-y-1.5">
                <label
                  htmlFor="vault_client_id_input"
                  className="flex items-center justify-between text-xs font-medium text-slate-200 gap-2"
                >
                  <span className="truncate">{activeSuiteSummary.idLabel}</span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono text-amber-300/90 shrink-0">
                    <Lock className="w-3 h-3" />
                    <span>Encrypted</span>
                  </span>
                </label>
                <div className="relative flex items-center">
                  <input
                    id="vault_client_id_input"
                    type={showClientId ? 'text' : 'password'}
                    value={clientIdInput}
                    onChange={(e) => setClientIdInput(e.target.value)}
                    placeholder={
                      activeSuiteSummary.vaultRecord
                        ? `Enter ID to update (${activeSuiteSummary.vaultRecord.clientIdHint})`
                        : `Paste ${activeSuiteSummary.idLabel}`
                    }
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full min-h-[44px] pl-3 pr-11 py-2 rounded-lg bg-[#13161B] border border-[#2A313E] focus:border-amber-500 focus:outline-none text-xs font-mono text-slate-100 placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowClientId((prev) => !prev)}
                    aria-label={showClientId ? 'Mask Client ID' : 'Reveal Client ID draft'}
                    className="absolute right-1.5 min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-200"
                  >
                    {showClientId ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Encrypted Client Secret Field */}
              <div className="space-y-1.5">
                <label
                  htmlFor="vault_client_secret_input"
                  className="flex items-center justify-between text-xs font-medium text-slate-200 gap-2"
                >
                  <span className="truncate">{activeSuiteSummary.secretLabel}</span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono text-amber-300/90 shrink-0">
                    <Lock className="w-3 h-3" />
                    <span>Encrypted</span>
                  </span>
                </label>
                <div className="relative flex items-center">
                  <input
                    id="vault_client_secret_input"
                    type={showClientSecret ? 'text' : 'password'}
                    value={clientSecretInput}
                    onChange={(e) => setClientSecretInput(e.target.value)}
                    placeholder={
                      activeSuiteSummary.hasClientSecret
                        ? '•••••••••••••••• (enter new secret to rotate)'
                        : `Paste ${activeSuiteSummary.secretLabel}`
                    }
                    autoComplete="new-password"
                    spellCheck={false}
                    className="w-full min-h-[44px] pl-3 pr-11 py-2 rounded-lg bg-[#13161B] border border-[#2A313E] focus:border-amber-500 focus:outline-none text-xs font-mono text-slate-100 placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowClientSecret((prev) => !prev)}
                    aria-label={showClientSecret ? 'Mask Client Secret' : 'Reveal Client Secret draft'}
                    className="absolute right-1.5 min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-200"
                  >
                    {showClientSecret ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {/* Encrypted API Key Field */}
              <div className="space-y-1.5">
                <label
                  htmlFor="vault_api_key_input"
                  className="flex items-center justify-between text-xs font-medium text-slate-200 gap-2"
                >
                  <span className="truncate">{activeSuiteSummary.apiKeyLabel}</span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono text-amber-300/90 shrink-0">
                    <Lock className="w-3 h-3" />
                    <span>Encrypted</span>
                  </span>
                </label>
                <div className="relative flex items-center">
                  <input
                    id="vault_api_key_input"
                    type={showApiKey ? 'text' : 'password'}
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder={
                      activeSuiteSummary.hasApiKey
                        ? `${activeSuiteSummary.apiKeyHint || 'API-••••'} (enter key to rotate)`
                        : `Paste ${activeSuiteSummary.apiKeyLabel}`
                    }
                    autoComplete="new-password"
                    spellCheck={false}
                    className="w-full min-h-[44px] pl-3 pr-11 py-2 rounded-lg bg-[#13161B] border border-[#2A313E] focus:border-amber-500 focus:outline-none text-xs font-mono text-slate-100 placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey((prev) => !prev)}
                    aria-label={showApiKey ? 'Mask API Key' : 'Reveal API Key draft'}
                    className="absolute right-1.5 min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-200"
                  >
                    {showApiKey ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Required Redirect URIs Reference */}
            <div className="p-3 rounded-lg bg-[#13161B] border border-[#232833] space-y-2">
              <div className="text-[11px] font-medium text-slate-300">
                Add these exact Valid OAuth Redirect URIs inside your {activeSuiteSummary.portalLabel}:
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[10px] font-mono text-slate-500 shrink-0 w-12">Dev</span>
                  <code className="flex-1 text-[10px] font-mono text-slate-300 bg-[#0B0D10] border border-[#232833] rounded px-2 py-1.5 truncate select-all">
                    {activeSuiteSummary.devRedirectUri}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyUri(`${activeSuite}_dev`, activeSuiteSummary.devRedirectUri)
                    }
                    className="min-h-[32px] px-2 py-1 rounded bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-[10px] text-slate-200 inline-flex items-center gap-1 shrink-0 active:scale-95"
                  >
                    {copiedUriKey === `${activeSuite}_dev` ? (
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
                  <span className="text-[10px] font-mono text-slate-500 shrink-0 w-12">Shared</span>
                  <code className="flex-1 text-[10px] font-mono text-slate-300 bg-[#0B0D10] border border-[#232833] rounded px-2 py-1.5 truncate select-all">
                    {activeSuiteSummary.sharedRedirectUri}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyUri(
                        `${activeSuite}_shared`,
                        activeSuiteSummary.sharedRedirectUri
                      )
                    }
                    className="min-h-[32px] px-2 py-1 rounded bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-[10px] text-slate-200 inline-flex items-center gap-1 shrink-0 active:scale-95"
                  >
                    {copiedUriKey === `${activeSuite}_shared` ? (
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

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoLaunchOAuth}
                  onChange={(e) => setAutoLaunchOAuth(e.target.checked)}
                  className="w-4 h-4 rounded border-[#2A313E] bg-[#13161B] text-amber-500 focus:ring-amber-500"
                />
                <span>Launch full OAuth sync sign-in immediately after saving</span>
              </label>

              <button
                type="submit"
                disabled={savingVault}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-95 transition-all disabled:opacity-50 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {savingVault
                    ? 'Encrypting & Activating...'
                    : user
                    ? 'Encrypt, Save to Firebase & Sync'
                    : 'Encrypt, Activate & Sync'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
