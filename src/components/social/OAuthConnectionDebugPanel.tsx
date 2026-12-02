import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bug,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Disc3,
  ExternalLink,
  Instagram,
  MessageCircle,
  Music2,
  Play,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  Youtube,
} from 'lucide-react';
import { copyTextSafely } from '../../assets/studioAssets';
import {
  OAUTH_PLATFORM_LIST,
  OAUTH_UPDATED_EVENT,
  computeRecordStatus,
  fetchServerOAuthStatus,
  initiateOAuthHandshake,
  loadStoredOAuthRecords,
  openOAuthProviderPopup,
  refreshOrGetOAuthReauth,
  type OAuthSocialPlatform,
  type SocialOAuthIntegrationStatus,
  type StoredOAuthTokenRecord,
} from '../../utils/socialOAuthClient';
import {
  OAUTH_DEBUG_UPDATED_EVENT,
  buildPlatformDebugSummary,
  clearOAuthDebugLogs,
  clearServerOAuthDebugLogs,
  fetchServerOAuthDebugLogs,
  formatOAuthDebugReport,
  loadOAuthDebugLogs,
  logOAuthEvent,
  type OAuthDebugLogEntry,
  type PlatformConnectionDebugSummary,
} from '../../utils/socialOAuthLogger';

interface OAuthConnectionDebugPanelProps {
  onNotify?: (msg: string) => void;
}

const PLATFORM_NAMES: Record<OAuthSocialPlatform, string> = {
  spotify: 'Spotify',
  instagram: 'Instagram',
  x: 'X (Twitter)',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  facebook: 'Facebook',
  whatsapp: 'WhatsApp',
};

function DebugPlatformIcon({
  platform,
  className,
}: {
  platform: OAuthSocialPlatform;
  className?: string;
}) {
  switch (platform) {
    case 'instagram':
      return <Instagram className={className} />;
    case 'x':
      return (
        <span
          className={`font-display font-bold text-xs leading-none inline-flex items-center justify-center ${
            className || ''
          }`}
        >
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

export function OAuthConnectionDebugPanel({ onNotify }: OAuthConnectionDebugPanelProps) {
  const [expanded, setExpanded] = useState(true);
  const [clientLogs, setClientLogs] = useState<OAuthDebugLogEntry[]>(() =>
    loadOAuthDebugLogs()
  );
  const [serverLogs, setServerLogs] = useState<OAuthDebugLogEntry[]>([]);
  const [serverStatuses, setServerStatuses] = useState<
    SocialOAuthIntegrationStatus[] | null
  >(null);
  const [localRecords, setLocalRecords] = useState<
    Partial<Record<OAuthSocialPlatform, StoredOAuthTokenRecord>>
  >(() => loadStoredOAuthRecords());
  const [selectedPlatform, setSelectedPlatform] = useState<OAuthSocialPlatform | 'all'>('all');
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [loadingTrace, setLoadingTrace] = useState(false);
  const [probingPlatform, setProbingPlatform] = useState<OAuthSocialPlatform | null>(null);
  const [retryingPlatform, setRetryingPlatform] = useState<OAuthSocialPlatform | null>(null);
  const [retryFeedback, setRetryFeedback] = useState<{
    platform: OAuthSocialPlatform;
    type: 'blocked' | 'unconfigured';
    message: string;
    authUrl?: string;
    redirectUri: string;
    missingEnvVars?: string[];
  } | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);
  const [copiedUriPlatform, setCopiedUriPlatform] = useState<string | null>(null);

  const refreshDiagnostics = useCallback(async () => {
    setLoadingTrace(true);
    setClientLogs(loadOAuthDebugLogs());
    setLocalRecords(loadStoredOAuthRecords());
    try {
      const [srvLogs, srvStatuses] = await Promise.all([
        fetchServerOAuthDebugLogs(),
        fetchServerOAuthStatus(),
      ]);
      setServerLogs(srvLogs);
      if (srvStatuses) setServerStatuses(srvStatuses);
    } finally {
      setLoadingTrace(false);
    }
  }, []);

  useEffect(() => {
    void refreshDiagnostics();
  }, [refreshDiagnostics]);

  useEffect(() => {
    const onDebugUpdated = () => {
      setClientLogs(loadOAuthDebugLogs());
      void fetchServerOAuthDebugLogs().then(setServerLogs);
    };
    const onOAuthUpdated = () => {
      setLocalRecords(loadStoredOAuthRecords());
      void refreshDiagnostics();
    };
    window.addEventListener(OAUTH_DEBUG_UPDATED_EVENT, onDebugUpdated);
    window.addEventListener(OAUTH_UPDATED_EVENT, onOAuthUpdated);
    return () => {
      window.removeEventListener(OAUTH_DEBUG_UPDATED_EVENT, onDebugUpdated);
      window.removeEventListener(OAUTH_UPDATED_EVENT, onOAuthUpdated);
    };
  }, [refreshDiagnostics]);

  const mergedLogs = useMemo(() => {
    const all = [...clientLogs, ...serverLogs];
    all.sort((a, b) => b.timestamp - a.timestamp);
    return all;
  }, [clientLogs, serverLogs]);

  const platformSummaries = useMemo<PlatformConnectionDebugSummary[]>(() => {
    const srvMap = new Map<OAuthSocialPlatform, SocialOAuthIntegrationStatus>();
    for (const s of serverStatuses || []) {
      srvMap.set(s.platform, s);
    }
    return OAUTH_PLATFORM_LIST.map((platform) => {
      const srv = srvMap.get(platform);
      const localRec = localRecords[platform];
      const tokenStatus = srv?.connectedAt && srv?.expiresAt
        ? computeRecordStatus({
            connectedAt: srv.connectedAt,
            expiresAt: srv.expiresAt,
            lastRefreshedAt: srv.lastRefreshedAt ?? srv.connectedAt,
          })
        : localRec
        ? computeRecordStatus(localRec)
        : srv?.tokenStatus || 'disconnected';

      return buildPlatformDebugSummary(platform, mergedLogs, srv, tokenStatus);
    });
  }, [localRecords, mergedLogs, serverStatuses]);

  const filteredLogs = useMemo(() => {
    return mergedLogs.filter((entry) => {
      if (selectedPlatform !== 'all' && entry.platform !== selectedPlatform) {
        return false;
      }
      if (errorsOnly && entry.level !== 'error' && entry.level !== 'warn') {
        return false;
      }
      return true;
    });
  }, [errorsOnly, mergedLogs, selectedPlatform]);

  const summaryCounts = useMemo(() => {
    let errors = 0;
    let warnings = 0;
    let healthy = 0;
    for (const s of platformSummaries) {
      if (s.debugHealth === 'error') errors += 1;
      else if (s.debugHealth === 'warning') warnings += 1;
      else if (s.debugHealth === 'healthy') healthy += 1;
    }
    return { errors, warnings, healthy };
  }, [platformSummaries]);

  const handleRunProbe = async (platform: OAuthSocialPlatform) => {
    setProbingPlatform(platform);
    setSelectedPlatform(platform);
    try {
      const res = await refreshOrGetOAuthReauth(platform);
      await refreshDiagnostics();
      if (res.configured) {
        onNotify?.(
          `${PLATFORM_NAMES[platform]} Connection Debug: OAuth endpoint ready (state nonce issued).`
        );
      } else {
        onNotify?.(
          `${PLATFORM_NAMES[platform]} Connection Debug: missing ${res.missingEnvVars.join(
            ', '
          )} in server Secrets.`
        );
      }
    } finally {
      setProbingPlatform(null);
    }
  };

  const handleManualRetry = async (platform: OAuthSocialPlatform) => {
    setRetryingPlatform(platform);
    setSelectedPlatform(platform);
    setRetryFeedback(null);
    logOAuthEvent({
      platform,
      stage: 'manual_retry',
      level: 'info',
      summary: `Manual Retry triggered — re-initiating ${PLATFORM_NAMES[platform]} OAuth handshake`,
    });

    try {
      const handshake = await initiateOAuthHandshake(platform);
      await refreshDiagnostics();

      if (handshake.configured && handshake.authUrl) {
        const opened = openOAuthProviderPopup(platform, handshake.authUrl);
        if (!opened) {
          setRetryFeedback({
            platform,
            type: 'blocked',
            message: `Browser blocked the ${PLATFORM_NAMES[platform]} OAuth popup. Click below to launch the re-initiated OAuth handshake directly.`,
            authUrl: handshake.authUrl,
            redirectUri: handshake.redirectUri,
          });
          onNotify?.(
            `Popup blocked for ${PLATFORM_NAMES[platform]} Manual Retry. Use the direct launch button in Connection Debug.`
          );
        } else {
          onNotify?.(
            `Re-initiated ${PLATFORM_NAMES[platform]} OAuth handshake in popup (new state nonce issued).`
          );
        }
      } else {
        setRetryFeedback({
          platform,
          type: 'unconfigured',
          message: `Cannot launch ${PLATFORM_NAMES[platform]} OAuth popup yet: configure ${
            handshake.missingEnvVars.join(' & ') || 'OAuth credentials'
          } in AI Studio Secrets and whitelist the Callback URI below.`,
          redirectUri: handshake.redirectUri,
          missingEnvVars: handshake.missingEnvVars,
        });
        onNotify?.(
          `${PLATFORM_NAMES[platform]} Manual Retry requires ${handshake.missingEnvVars.join(
            ', '
          )} in server Secrets.`
        );
      }
    } finally {
      setRetryingPlatform(null);
    }
  };

  const handleClearAllLogs = async () => {
    clearOAuthDebugLogs();
    await clearServerOAuthDebugLogs();
    setClientLogs([]);
    setServerLogs([]);
    onNotify?.('Cleared OAuth Connection Debug trace logs.');
  };

  const handleCopyReport = async () => {
    const report = formatOAuthDebugReport(platformSummaries, filteredLogs);
    const ok = await copyTextSafely(report);
    if (ok) {
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 1800);
      onNotify?.('Copied OAuth Connection Debug diagnostic report.');
    }
  };

  const handleCopyUri = async (platform: string, uri: string) => {
    const ok = await copyTextSafely(uri);
    if (ok) {
      setCopiedUriPlatform(platform);
      window.setTimeout(() => setCopiedUriPlatform(null), 1600);
    }
  };

  return (
    <div className="rounded-xl bg-[#13161B] border border-[#232833] p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
              <Bug className="w-4 h-4 text-amber-400" />
              <span>Connection Debug</span>
            </h3>
            {summaryCounts.errors > 0 && (
              <span className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-[11px] font-mono text-rose-300">
                {summaryCounts.errors} Error{summaryCounts.errors > 1 ? 's' : ''}
              </span>
            )}
            {summaryCounts.warnings > 0 && (
              <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-[11px] font-mono text-amber-300">
                {summaryCounts.warnings} Warning{summaryCounts.warnings > 1 ? 's' : ''}
              </span>
            )}
            <span className="px-2 py-0.5 rounded bg-[#0B0D10] border border-[#232833] text-[11px] font-mono text-slate-400">
              {mergedLogs.length} Trace Event{mergedLogs.length === 1 ? '' : 's'}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Real-time OAuth callback diagnostics capturing provider errors, missing authorization codes, and state nonce verification per platform.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={refreshDiagnostics}
            disabled={loadingTrace}
            className="px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] text-slate-200 text-xs font-medium border border-[#2A313E] flex items-center gap-1.5 transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingTrace ? 'animate-spin' : ''}`} />
            <span>Refresh Trace</span>
          </button>
          <button
            type="button"
            onClick={handleCopyReport}
            className="px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] text-slate-200 text-xs font-medium border border-[#2A313E] flex items-center gap-1.5 transition-colors"
          >
            {copiedReport ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-amber-400" />
                <span>Copy Report</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleClearAllLogs}
            className="px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] text-slate-300 text-xs font-medium border border-[#2A313E] flex items-center gap-1.5 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5 text-slate-400" />
            <span>Clear</span>
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="px-2.5 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] text-slate-300 text-xs border border-[#232833] flex items-center gap-1 transition-colors"
          >
            <span>{expanded ? 'Collapse' : 'Expand'}</span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-4">
          {retryFeedback && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="text-xs font-semibold text-amber-200 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>
                    {PLATFORM_NAMES[retryFeedback.platform]} Manual Retry{' '}
                    {retryFeedback.type === 'blocked' ? 'Popup Blocked' : 'Setup Needed'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  {retryFeedback.message}
                </p>
                <code className="block text-[10px] font-mono text-amber-300 truncate">
                  Callback URI: {retryFeedback.redirectUri}
                </code>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {retryFeedback.type === 'blocked' && retryFeedback.authUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      if (retryFeedback.authUrl) {
                        const ok = openOAuthProviderPopup(
                          retryFeedback.platform,
                          retryFeedback.authUrl
                        );
                        if (ok) setRetryFeedback(null);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <span>Launch OAuth Popup</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setRetryFeedback(null)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] text-slate-300 text-[11px] border border-[#2A313E]"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Per-Platform Connection Debug Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {platformSummaries.map((item) => {
              const isSelected = selectedPlatform === item.platform;
              let healthStyle = 'bg-slate-800/70 border-slate-700 text-slate-400';
              let cardBorder = isSelected ? 'border-amber-500' : 'border-[#232833]';

              if (item.debugHealth === 'error') {
                healthStyle = 'bg-rose-500/15 border-rose-500/40 text-rose-300';
                if (!isSelected) cardBorder = 'border-rose-500/40';
              } else if (item.debugHealth === 'warning') {
                healthStyle = 'bg-amber-500/15 border-amber-500/40 text-amber-300';
                if (!isSelected) cardBorder = 'border-amber-500/35';
              } else if (item.debugHealth === 'healthy') {
                healthStyle = 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300';
              } else if (item.debugHealth === 'unconfigured') {
                healthStyle = 'bg-slate-800/80 border-amber-500/30 text-amber-200';
              }

              const stateBadgeText =
                item.stateStatus === 'matched'
                  ? 'Matched'
                  : item.stateStatus === 'mismatch'
                  ? 'Mismatch'
                  : item.stateStatus === 'platform_mismatch'
                  ? 'Cross-Platform Mismatch'
                  : item.stateStatus === 'missing_state'
                  ? 'Missing State'
                  : item.stateStatus === 'unknown_or_expired_state'
                  ? 'Unknown / Expired'
                  : 'Not Checked';

              const stateColor =
                item.stateStatus === 'matched'
                  ? 'text-emerald-300'
                  : item.stateStatus === 'not_checked'
                  ? 'text-slate-400'
                  : 'text-rose-300';

              const codeBadgeText =
                item.codeStatus === 'received'
                  ? 'Code Received'
                  : item.codeStatus === 'missing'
                  ? 'No Code (?code=)'
                  : 'Not Run';
              const codeColor =
                item.codeStatus === 'received'
                  ? 'text-emerald-300'
                  : item.codeStatus === 'missing'
                  ? 'text-rose-300'
                  : 'text-slate-400';

              return (
                <div
                  key={`dbg_${item.platform}`}
                  className={`rounded-xl bg-[#0B0D10] border p-3.5 space-y-2.5 transition-colors ${cardBorder}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedPlatform((prev) =>
                          prev === item.platform ? 'all' : item.platform
                        )
                      }
                      className="flex items-center gap-2 min-w-0 text-left group"
                    >
                      <div className="w-7 h-7 rounded-lg bg-[#13161B] border border-[#232833] flex items-center justify-center shrink-0">
                        <DebugPlatformIcon
                          platform={item.platform}
                          className="w-3.5 h-3.5 text-slate-200"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 group-hover:text-amber-300 transition-colors truncate">
                          {PLATFORM_NAMES[item.platform]}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500">
                          {item.eventCount} event{item.eventCount === 1 ? '' : 's'}
                        </div>
                      </div>
                    </button>

                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] font-mono font-medium inline-flex items-center gap-1 shrink-0 ${healthStyle}`}
                    >
                      {item.debugHealth === 'error' && <ShieldAlert className="w-3 h-3" />}
                      {item.debugHealth === 'warning' && <AlertTriangle className="w-3 h-3" />}
                      {item.debugHealth === 'healthy' && <ShieldCheck className="w-3 h-3" />}
                      {item.debugHealth === 'healthy' ||
                      item.debugHealth === 'warning' ||
                      item.debugHealth === 'error' ? null : (
                        <CheckCircle2 className="w-3 h-3 opacity-60" />
                      )}
                      <span>{item.debugLabel}</span>
                    </span>
                  </div>

                  {/* Diagnostic Telemetry Matrix */}
                  <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono bg-[#13161B] border border-[#1E232E] rounded-lg p-2">
                    <div className="min-w-0">
                      <div className="text-slate-500 uppercase">Secrets</div>
                      <div
                        className={`truncate ${
                          item.configured ? 'text-emerald-300' : 'text-amber-300'
                        }`}
                      >
                        {item.configured ? 'Ready' : 'Missing'}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-slate-500 uppercase">Auth Code</div>
                      <div className={`truncate ${codeColor}`}>{codeBadgeText}</div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-slate-500 uppercase">State</div>
                      <div className={`truncate ${stateColor}`}>{stateBadgeText}</div>
                    </div>
                  </div>

                  {/* Error / State Mismatch Details or Latest Summary */}
                  <div className="text-[11px] text-slate-300 leading-relaxed bg-[#13161B]/60 border border-[#1D222D] rounded-lg px-2.5 py-2 space-y-1">
                    {item.lastErrorCode && (
                      <div className="font-mono text-[10px] text-rose-300 break-words">
                        error={item.lastErrorCode}
                        {item.stateExpectedPrefix || item.stateReceivedPrefix
                          ? ` | exp=${item.stateExpectedPrefix || 'none'} got=${
                              item.stateReceivedPrefix || 'none'
                            }`
                          : ''}
                      </div>
                    )}
                    <p className="text-slate-300 break-words">
                      {item.lastErrorDescription || item.lastSummary}
                    </p>
                  </div>

                  {/* Redirect URI + Diagnostic Actions */}
                  <div className="space-y-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => handleCopyUri(item.platform, item.redirectUri)}
                      title={item.redirectUri}
                      className="w-full min-w-0 px-2 py-1 rounded bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-[10px] font-mono text-slate-400 flex items-center gap-1 truncate transition-colors"
                    >
                      {copiedUriPlatform === item.platform ? (
                        <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                      ) : (
                        <Copy className="w-3 h-3 shrink-0" />
                      )}
                      <span className="truncate">{item.redirectUri}</span>
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleRunProbe(item.platform)}
                        disabled={
                          probingPlatform === item.platform || retryingPlatform === item.platform
                        }
                        className="flex-1 px-2.5 py-1.5 rounded bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-[11px] font-medium text-slate-200 flex items-center justify-center gap-1 transition-colors disabled:opacity-50"
                      >
                        <Play className="w-2.5 h-2.5 text-slate-400" />
                        <span>
                          {probingPlatform === item.platform ? 'Checking...' : 'Run Check'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleManualRetry(item.platform)}
                        disabled={
                          retryingPlatform === item.platform || probingPlatform === item.platform
                        }
                        className={`flex-1 px-2.5 py-1.5 rounded text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors disabled:opacity-50 ${
                          item.debugHealth === 'error' ||
                          item.debugHealth === 'warning' ||
                          item.tokenStatus === 'expired'
                            ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                            : 'bg-[#1B2028] hover:bg-[#252B36] border border-amber-500/40 text-amber-300'
                        }`}
                      >
                        <RotateCcw
                          className={`w-3 h-3 ${
                            retryingPlatform === item.platform ? 'animate-spin' : ''
                          }`}
                        />
                        <span>
                          {retryingPlatform === item.platform ? 'Retrying...' : 'Manual Retry'}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Detailed OAuth Event Trace Log */}
          <div className="rounded-xl bg-[#0B0D10] border border-[#232833] overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-[#232833] flex flex-wrap items-center justify-between gap-2 bg-[#13161B]/70">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Terminal className="w-3.5 h-3.5 text-amber-400" />
                <span>OAuth Callback &amp; State Mismatch Log</span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedPlatform('all')}
                  className={`px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                    selectedPlatform === 'all'
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-[#1B2028] text-slate-300 hover:bg-[#252B36]'
                  }`}
                >
                  All
                </button>
                {OAUTH_PLATFORM_LIST.map((plat) => (
                  <button
                    key={`filter_${plat}`}
                    type="button"
                    onClick={() => setSelectedPlatform(plat)}
                    className={`px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                      selectedPlatform === plat
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-[#1B2028] text-slate-300 hover:bg-[#252B36]'
                    }`}
                  >
                    {plat === 'x' ? 'X' : PLATFORM_NAMES[plat]}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setErrorsOnly((v) => !v)}
                  className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors ${
                    errorsOnly
                      ? 'bg-rose-500/20 border-rose-500/50 text-rose-200'
                      : 'bg-[#1B2028] border-[#2A313E] text-slate-300 hover:bg-[#252B36]'
                  }`}
                >
                  Errors &amp; Warnings
                </button>
              </div>
            </div>

            {filteredLogs.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500 font-mono">
                No OAuth diagnostic events recorded{selectedPlatform !== 'all' ? ` for ${PLATFORM_NAMES[selectedPlatform]}` : ''}. Click <span className="text-amber-400">Run Check</span> on any card or <span className="text-amber-400">Refresh Tokens</span> above to capture a live trace.
              </div>
            ) : (
              <div className="divide-y divide-[#1A1F29] max-h-72 overflow-y-auto">
                {filteredLogs.slice(0, 40).map((log) => {
                  const badgeStyle =
                    log.level === 'error'
                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                      : log.level === 'warn'
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                      : log.level === 'success'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                      : 'bg-sky-500/15 text-sky-300 border-sky-500/35';

                  return (
                    <div
                      key={log.id}
                      className="px-3.5 py-2.5 text-xs space-y-1 hover:bg-[#13161B]/60 transition-colors"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                          <span className="text-slate-500">
                            {new Date(log.timestamp).toLocaleTimeString()}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-[#1B2028] text-slate-300 uppercase">
                            {log.source}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-[#1B2028] text-amber-300 uppercase">
                            {log.platform}
                          </span>
                          <span className={`px-1.5 py-0.5 rounded border uppercase ${badgeStyle}`}>
                            {log.stage}
                          </span>
                        </div>

                        {log.errorCode && (
                          <span className="font-mono text-[10px] text-rose-300">
                            code: {log.errorCode}
                          </span>
                        )}
                      </div>

                      <div className="text-slate-200 leading-snug break-words">
                        {log.summary}
                      </div>

                      {(log.errorDescription ||
                        log.stateStatus ||
                        typeof log.codePresent === 'boolean' ||
                        log.exchangeHttpStatus ||
                        (log.queryKeys && log.queryKeys.length > 0)) && (
                        <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10px] text-slate-400">
                          {typeof log.codePresent === 'boolean' && (
                            <span>
                              auth_code:{' '}
                              <span
                                className={
                                  log.codePresent ? 'text-emerald-300' : 'text-rose-300'
                                }
                              >
                                {log.codePresent ? 'present' : 'missing'}
                              </span>
                            </span>
                          )}
                          {log.stateStatus && (
                            <span>
                              state:{' '}
                              <span
                                className={
                                  log.stateStatus === 'matched'
                                    ? 'text-emerald-300'
                                    : log.stateStatus === 'not_checked'
                                    ? 'text-slate-300'
                                    : 'text-rose-300'
                                }
                              >
                                {log.stateStatus}
                              </span>
                              {log.stateExpected ? ` (exp:${log.stateExpected})` : ''}
                              {log.stateReceived ? ` (got:${log.stateReceived})` : ''}
                            </span>
                          )}
                          {log.fragmentUsed && <span className="text-amber-300">via #fragment</span>}
                          {log.exchangeHttpStatus && (
                            <span>exchange_http: {log.exchangeHttpStatus}</span>
                          )}
                          {log.queryKeys && log.queryKeys.length > 0 && (
                            <span>params: [{log.queryKeys.join(', ')}]</span>
                          )}
                          {log.errorDescription && log.errorDescription !== log.summary && (
                            <span className="text-rose-300 break-all">
                              detail: {log.errorDescription}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
