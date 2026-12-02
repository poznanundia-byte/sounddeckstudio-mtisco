import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Disc3,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Music2,
  Share2,
  ShieldCheck,
  Trash2,
  Youtube,
} from 'lucide-react';
import {
  deleteOAuthVaultCredential,
  saveOAuthVaultCredential,
  subscribeOAuthVaultCredentials,
  type OAuthVaultCredentialRecord,
  type OAuthVaultSuite,
} from '../../firebase';
import {
  CREDENTIAL_SERVICE_LIST,
  CREDENTIAL_SERVICE_SPECS,
  stripSurroundingQuotes,
  validateCredentialSuite,
  type CredentialFieldKind,
  type FieldValidationResult,
} from '../../utils/credentialValidation';
import {
  OAUTH_UPDATED_EVENT,
  clearOAuthVaultSession,
  sealOAuthCredentialsForVault,
  validateOAuthCredentialsFormatServer,
} from '../../utils/socialOAuthClient';

interface SocialApiCredentialsPanelProps {
  user: User | null;
  onOpenAuth: () => void;
  onStatusChanged?: () => void;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

function ServiceSuiteIcon({
  suite,
  className = 'w-4 h-4',
}: {
  suite: OAuthVaultSuite;
  className?: string;
}) {
  if (suite === 'spotify') return <Disc3 className={`${className} text-emerald-400`} />;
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

export function SocialApiCredentialsPanel({
  user,
  onOpenAuth,
  onStatusChanged,
  onNotify,
  onError,
}: SocialApiCredentialsPanelProps) {
  const [activeSuite, setActiveSuite] = useState<OAuthVaultSuite>('spotify');
  const [vaultRecords, setVaultRecords] = useState<
    Partial<Record<OAuthVaultSuite, OAuthVaultCredentialRecord>>
  >({});

  const [clientIdDraft, setClientIdDraft] = useState('');
  const [clientSecretDraft, setClientSecretDraft] = useState('');
  const [apiKeyDraft, setApiKeyDraft] = useState('');

  const [revealClientId, setRevealClientId] = useState(false);
  const [revealClientSecret, setRevealClientSecret] = useState(false);
  const [revealApiKey, setRevealApiKey] = useState(false);

  const [verifying, setVerifying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [clearingSuite, setClearingSuite] = useState<OAuthVaultSuite | null>(null);
  const [verificationFeedback, setVerificationFeedback] = useState<{
    suite: OAuthVaultSuite;
    valid: boolean;
    message: string;
    checkedAt: number;
  } | null>(null);

  useEffect(() => {
    if (!user?.uid) {
      setVaultRecords({});
      return;
    }
    const unsub = subscribeOAuthVaultCredentials(user.uid, (records) => {
      setVaultRecords(records);
    });
    return unsub;
  }, [user?.uid]);

  const activeSpec = CREDENTIAL_SERVICE_SPECS[activeSuite];
  const savedRecord = vaultRecords[activeSuite];

  const liveValidation = useMemo(
    () =>
      validateCredentialSuite(
        activeSuite,
        {
          clientId: clientIdDraft,
          clientSecret: clientSecretDraft,
          apiKey: apiKeyDraft,
        },
        {
          requirePairOrExistingSecret: true,
          hasExistingClientId: Boolean(savedRecord?.clientIdHint),
          hasExistingClientSecret: Boolean(savedRecord?.hasClientSecret),
        }
      ),
    [
      activeSuite,
      apiKeyDraft,
      clientIdDraft,
      clientSecretDraft,
      savedRecord?.clientIdHint,
      savedRecord?.hasClientSecret,
    ]
  );

  const savedSuitesCount = useMemo(
    () => CREDENTIAL_SERVICE_LIST.filter((s) => Boolean(vaultRecords[s.suite])).length,
    [vaultRecords]
  );

  const handleSelectSuite = (suite: OAuthVaultSuite) => {
    setActiveSuite(suite);
    setClientIdDraft('');
    setClientSecretDraft('');
    setApiKeyDraft('');
    setRevealClientId(false);
    setRevealClientSecret(false);
    setRevealApiKey(false);
    setVerificationFeedback(null);
  };

  const handleFieldChange = (field: CredentialFieldKind, raw: string) => {
    const cleaned = stripSurroundingQuotes(raw);
    if (field === 'clientId') setClientIdDraft(cleaned);
    else if (field === 'clientSecret') setClientSecretDraft(cleaned);
    else setApiKeyDraft(cleaned);
    setVerificationFeedback(null);
  };

  const handleVerifyKeyFormat = async (): Promise<boolean> => {
    if (!liveValidation.hasAnyInput) {
      const msg = `Paste a ${activeSpec.clientId.label} and ${activeSpec.clientSecret.label} first to verify their format.`;
      setVerificationFeedback({
        suite: activeSuite,
        valid: false,
        message: msg,
        checkedAt: Date.now(),
      });
      onError(msg);
      return false;
    }

    if (!liveValidation.valid) {
      setVerificationFeedback({
        suite: activeSuite,
        valid: false,
        message: liveValidation.summary,
        checkedAt: Date.now(),
      });
      onError(liveValidation.summary);
      return false;
    }

    setVerifying(true);
    try {
      const serverCheck = await validateOAuthCredentialsFormatServer({
        providerSuite: activeSuite,
        clientId: liveValidation.fields.clientId.normalizedValue,
        clientSecret: liveValidation.fields.clientSecret.normalizedValue,
        apiKey: liveValidation.fields.apiKey.normalizedValue,
      });

      if (serverCheck.ok && !serverCheck.valid) {
        const errMsg = serverCheck.summary || 'Key format failed server validation.';
        setVerificationFeedback({
          suite: activeSuite,
          valid: false,
          message: errMsg,
          checkedAt: Date.now(),
        });
        onError(errMsg);
        return false;
      }

      const successMsg =
        serverCheck.summary ||
        `${activeSpec.shortLabel} credential format verified. Ready to encrypt & save to your Firebase profile.`;
      setVerificationFeedback({
        suite: activeSuite,
        valid: true,
        message: successMsg,
        checkedAt: Date.now(),
      });
      onNotify(successMsg);
      return true;
    } finally {
      setVerifying(false);
    }
  };

  const handleSaveToFirebaseProfile = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!liveValidation.hasAnyInput || !liveValidation.valid) {
      setVerificationFeedback({
        suite: activeSuite,
        valid: false,
        message: liveValidation.summary,
        checkedAt: Date.now(),
      });
      onError(liveValidation.summary);
      return;
    }

    if (!user?.uid) {
      onError(
        `Sign in to save encrypted ${activeSpec.shortLabel} credentials to your Firebase user profile.`
      );
      onOpenAuth();
      return;
    }

    setSaving(true);
    try {
      const sealed = await sealOAuthCredentialsForVault({
        providerSuite: activeSuite,
        clientId: liveValidation.fields.clientId.normalizedValue,
        clientSecret: liveValidation.fields.clientSecret.normalizedValue,
        apiKey: liveValidation.fields.apiKey.normalizedValue,
        strictFormat: true,
      });

      if (
        !sealed.ok ||
        !sealed.encryptedPayload ||
        !sealed.iv ||
        !sealed.authTag ||
        !sealed.keyVersion ||
        !sealed.clientIdHint
      ) {
        const errMsg =
          sealed.error ||
          `Format verification or encryption failed for ${activeSpec.shortLabel}.`;
        setVerificationFeedback({
          suite: activeSuite,
          valid: false,
          message: errMsg,
          checkedAt: Date.now(),
        });
        onError(errMsg);
        return;
      }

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

      setClientIdDraft('');
      setClientSecretDraft('');
      setApiKeyDraft('');
      setRevealClientId(false);
      setRevealClientSecret(false);
      setRevealApiKey(false);

      const savedMessage = `Verified & encrypted ${activeSpec.shortLabel} credentials saved to your Firebase user profile (${sealed.clientIdHint}).`;
      setVerificationFeedback({
        suite: activeSuite,
        valid: true,
        message: savedMessage,
        checkedAt: Date.now(),
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(OAUTH_UPDATED_EVENT, { detail: { suite: activeSuite } }));
      }
      onStatusChanged?.();
      onNotify(savedMessage);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : `Could not save ${activeSpec.shortLabel} credentials to Firebase.`;
      setVerificationFeedback({
        suite: activeSuite,
        valid: false,
        message: msg,
        checkedAt: Date.now(),
      });
      onError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleClearSavedCredential = async (suite: OAuthVaultSuite) => {
    setClearingSuite(suite);
    try {
      const tasks: Promise<unknown>[] = [clearOAuthVaultSession(suite)];
      if (user?.uid && vaultRecords[suite]) {
        tasks.push(deleteOAuthVaultCredential(user.uid, suite));
      }
      await Promise.all(tasks);
      setVerificationFeedback(null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(OAUTH_UPDATED_EVENT, { detail: { suite } }));
      }
      onStatusChanged?.();
      onNotify(
        `Removed saved encrypted ${CREDENTIAL_SERVICE_SPECS[suite].shortLabel} credentials from your Firebase profile.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to remove saved credentials.');
    } finally {
      setClearingSuite(null);
    }
  };

  const renderValidationStatusRow = (
    fieldRes: FieldValidationResult,
    ruleSummary: string
  ) => {
    if (!fieldRes.provided) {
      return (
        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
          <span className="truncate">Expected: {ruleSummary}</span>
          <span className="font-mono tabular-nums text-slate-500 shrink-0">0 chars</span>
        </div>
      );
    }

    return (
      <div className="space-y-1">
        <div
          className={`flex items-center justify-between gap-2 text-[11px] ${
            fieldRes.valid ? 'text-emerald-400' : 'text-rose-400'
          }`}
        >
          <span className="inline-flex items-center gap-1 min-w-0">
            {fieldRes.valid ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="truncate">{fieldRes.message}</span>
          </span>
          <span className="font-mono tabular-nums shrink-0">{fieldRes.length} chars</span>
        </div>
      </div>
    );
  };

  const activeFieldChecks = [
    ...liveValidation.fields.clientId.checks.map((c) => ({
      ...c,
      scope: 'Client ID',
    })),
    ...liveValidation.fields.clientSecret.checks.map((c) => ({
      ...c,
      scope: 'Client Secret',
    })),
    ...liveValidation.fields.apiKey.checks.map((c) => ({
      ...c,
      scope: 'API Key',
    })),
  ];

  return (
    <section
      aria-label="Social & API Credentials"
      className="rounded-xl bg-[#13161B] border border-[#232833] overflow-hidden"
    >
      {/* Panel Header */}
      <div className="p-5 border-b border-[#232833] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h3 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Social &amp; API Credentials</span>
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {savedSuitesCount}/5 services in Firebase · AES-256-GCM encrypted vault
            </span>
          </div>
          <p className="text-xs text-slate-400 max-w-2xl">
            Paste your Spotify, Meta, YouTube, X, or TikTok Client ID and Client Secret below. Keys are masked at rest, verified against each provider&apos;s format specification, encrypted with AES-256-GCM, and saved strictly to your Firebase user profile.
          </p>
        </div>

        <a
          href={activeSpec.developerPortalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 self-start lg:self-auto active:scale-95 transition-all whitespace-nowrap shrink-0"
        >
          <span>{activeSpec.portalName}</span>
          <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </a>
      </div>

      {/* Interactive Service Selector Tabs */}
      <div className="px-5 py-3 bg-[#0B0D10] border-b border-[#232833] flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Select developer service for API credentials"
          className="flex flex-wrap items-center gap-1.5"
        >
          {CREDENTIAL_SERVICE_LIST.map((spec) => {
            const isSelected = activeSuite === spec.suite;
            const rec = vaultRecords[spec.suite];
            return (
              <button
                key={spec.suite}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => handleSelectSuite(spec.suite)}
                className={`min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-2 border active:scale-95 transition-all whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'bg-amber-500 border-amber-500 text-slate-950 font-semibold'
                    : 'bg-[#13161B] hover:bg-[#1B2028] border-[#232833] text-slate-300 hover:text-slate-100'
                }`}
              >
                <ServiceSuiteIcon
                  suite={spec.suite}
                  className={`w-3.5 h-3.5 shrink-0 ${isSelected ? '!text-slate-950' : ''}`}
                />
                <span>{spec.shortLabel}</span>
                {rec && (
                  <CheckCircle2
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isSelected ? 'text-slate-950' : 'text-emerald-400'
                    }`}
                    aria-label="Saved in Firebase profile"
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="text-xs font-mono text-slate-400 inline-flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>Ciphertext-only persistence</span>
        </div>
      </div>

      <form onSubmit={(e) => void handleSaveToFirebaseProfile(e)} className="p-5 space-y-5">
        {/* Firebase Sign-In Notice if Unauthenticated */}
        {!user && (
          <div className="p-3.5 rounded-lg bg-[#0B0D10] border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="text-slate-200 min-w-0">
              Sign in with your creator account so validated, encrypted credentials can be stored in your Firebase user profile.
            </div>
            <button
              type="button"
              onClick={onOpenAuth}
              className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold whitespace-nowrap shrink-0 active:scale-95 transition-all"
            >
              Sign In to Firebase
            </button>
          </div>
        )}

        {/* Saved Firebase User Profile Entry Summary */}
        {savedRecord && (
          <div className="p-3.5 rounded-lg bg-[#0B0D10] border border-emerald-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Saved in Your Firebase Profile · {activeSpec.name}</span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>ID Hint: {savedRecord.clientIdHint}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {savedRecord.hasClientSecret ? 'Client Secret: Sealed' : 'Client Secret: Not set'}
                </span>
                {savedRecord.hasApiKey && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>API Key: Sealed</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>{savedRecord.keyVersion}</span>
              </div>
            </div>

            <button
              type="button"
              disabled={clearingSuite === activeSuite}
              onClick={() => void handleClearSavedCredential(activeSuite)}
              className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-lg bg-[#13161B] hover:bg-rose-950/60 border border-[#232833] hover:border-rose-500/40 text-xs font-medium text-rose-300 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-95 transition-all disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>{clearingSuite === activeSuite ? 'Removing...' : 'Clear Saved Keys'}</span>
            </button>
          </div>
        )}

        {/* Encrypted Text Inputs */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Client ID / App ID Input */}
          <div className="space-y-2 min-w-0">
            <label
              htmlFor="cred_panel_client_id"
              className="flex items-center justify-between gap-2 text-xs font-medium text-slate-200"
            >
              <span className="truncate">{activeSpec.clientId.label}</span>
              <span className="text-[11px] font-mono text-slate-500 shrink-0">Encrypted</span>
            </label>
            <div className="relative flex items-center">
              <input
                id="cred_panel_client_id"
                type={revealClientId ? 'text' : 'password'}
                value={clientIdDraft}
                onChange={(e) => handleFieldChange('clientId', e.target.value)}
                placeholder={
                  savedRecord?.clientIdHint
                    ? `Update (${savedRecord.clientIdHint})`
                    : activeSpec.clientId.placeholder
                }
                autoComplete="off"
                spellCheck={false}
                data-lpignore="true"
                className={`w-full min-h-[46px] pl-3.5 pr-11 py-2.5 rounded-lg bg-[#0B0D10] border text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none transition-colors ${
                  clientIdDraft
                    ? liveValidation.fields.clientId.valid
                      ? 'border-emerald-500/60 focus:border-emerald-400'
                      : 'border-rose-500/70 focus:border-rose-400'
                    : 'border-[#232833] focus:border-amber-500'
                }`}
              />
              <button
                type="button"
                onClick={() => setRevealClientId((prev) => !prev)}
                aria-label={revealClientId ? 'Hide Client ID' : 'Reveal Client ID'}
                className="absolute right-1.5 min-w-[36px] min-h-[36px] rounded-md text-slate-400 hover:text-slate-100 flex items-center justify-center"
              >
                {revealClientId ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {renderValidationStatusRow(
              liveValidation.fields.clientId,
              activeSpec.clientId.formatSummary
            )}
          </div>

          {/* Client Secret Input */}
          <div className="space-y-2 min-w-0">
            <label
              htmlFor="cred_panel_client_secret"
              className="flex items-center justify-between gap-2 text-xs font-medium text-slate-200"
            >
              <span className="truncate">{activeSpec.clientSecret.label}</span>
              <span className="text-[11px] font-mono text-slate-500 shrink-0">Encrypted</span>
            </label>
            <div className="relative flex items-center">
              <input
                id="cred_panel_client_secret"
                type={revealClientSecret ? 'text' : 'password'}
                value={clientSecretDraft}
                onChange={(e) => handleFieldChange('clientSecret', e.target.value)}
                placeholder={
                  savedRecord?.hasClientSecret
                    ? '•••••••••••• (saved — paste to rotate)'
                    : activeSpec.clientSecret.placeholder
                }
                autoComplete="off"
                spellCheck={false}
                data-lpignore="true"
                className={`w-full min-h-[46px] pl-3.5 pr-11 py-2.5 rounded-lg bg-[#0B0D10] border text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none transition-colors ${
                  clientSecretDraft
                    ? liveValidation.fields.clientSecret.valid
                      ? 'border-emerald-500/60 focus:border-emerald-400'
                      : 'border-rose-500/70 focus:border-rose-400'
                    : 'border-[#232833] focus:border-amber-500'
                }`}
              />
              <button
                type="button"
                onClick={() => setRevealClientSecret((prev) => !prev)}
                aria-label={revealClientSecret ? 'Hide Client Secret' : 'Reveal Client Secret'}
                className="absolute right-1.5 min-w-[36px] min-h-[36px] rounded-md text-slate-400 hover:text-slate-100 flex items-center justify-center"
              >
                {revealClientSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {renderValidationStatusRow(
              liveValidation.fields.clientSecret,
              activeSpec.clientSecret.formatSummary
            )}
          </div>

          {/* API Key Input */}
          <div className="space-y-2 min-w-0">
            <label
              htmlFor="cred_panel_api_key"
              className="flex items-center justify-between gap-2 text-xs font-medium text-slate-200"
            >
              <span className="truncate">{activeSpec.apiKey.label}</span>
              <span className="text-[11px] font-mono text-slate-500 shrink-0">Encrypted</span>
            </label>
            <div className="relative flex items-center">
              <input
                id="cred_panel_api_key"
                type={revealApiKey ? 'text' : 'password'}
                value={apiKeyDraft}
                onChange={(e) => handleFieldChange('apiKey', e.target.value)}
                placeholder={
                  savedRecord?.hasApiKey
                    ? '•••••••••••• (saved — paste to rotate)'
                    : activeSpec.apiKey.placeholder
                }
                autoComplete="off"
                spellCheck={false}
                data-lpignore="true"
                className={`w-full min-h-[46px] pl-3.5 pr-11 py-2.5 rounded-lg bg-[#0B0D10] border text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none transition-colors ${
                  apiKeyDraft
                    ? liveValidation.fields.apiKey.valid
                      ? 'border-emerald-500/60 focus:border-emerald-400'
                      : 'border-rose-500/70 focus:border-rose-400'
                    : 'border-[#232833] focus:border-amber-500'
                }`}
              />
              <button
                type="button"
                onClick={() => setRevealApiKey((prev) => !prev)}
                aria-label={revealApiKey ? 'Hide API Key' : 'Reveal API Key'}
                className="absolute right-1.5 min-w-[36px] min-h-[36px] rounded-md text-slate-400 hover:text-slate-100 flex items-center justify-center"
              >
                {revealApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {renderValidationStatusRow(
              liveValidation.fields.apiKey,
              activeSpec.apiKey.formatSummary
            )}
          </div>
        </div>

        {/* Key Format Validation Verification Matrix */}
        <div className="p-4 rounded-lg bg-[#0B0D10] border border-[#232833] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-200">
              Key Format Validation Check
            </div>
            <div
              className={`text-xs font-mono ${
                !liveValidation.hasAnyInput
                  ? 'text-slate-400'
                  : liveValidation.valid
                  ? 'text-emerald-400'
                  : 'text-rose-400'
              }`}
            >
              {!liveValidation.hasAnyInput
                ? `Awaiting ${activeSpec.shortLabel} keys`
                : liveValidation.valid
                ? 'All Format Checks Passed'
                : 'Format Verification Failed'}
            </div>
          </div>

          {liveValidation.crossFieldErrors.length > 0 && liveValidation.hasAnyInput && (
            <div className="p-2.5 rounded-lg bg-rose-950/35 border border-rose-500/35 text-xs text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{liveValidation.crossFieldErrors[0]}</span>
            </div>
          )}

          {activeFieldChecks.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {activeFieldChecks.map((check) => (
                <div
                  key={`${check.scope}_${check.id}`}
                  className="px-3 py-2 rounded-lg bg-[#13161B] border border-[#232833] flex items-center gap-2 text-xs"
                >
                  {check.passed ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  )}
                  <span
                    className={`truncate ${
                      check.passed ? 'text-slate-200' : 'text-rose-300'
                    }`}
                  >
                    {check.scope}: {check.label}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-slate-400">
              Format rules for <span className="text-slate-200 font-medium">{activeSpec.name}</span>: Client ID ({activeSpec.clientId.formatSummary}) · Client Secret ({activeSpec.clientSecret.formatSummary}).
            </div>
          )}

          {verificationFeedback && verificationFeedback.suite === activeSuite && (
            <div
              role="status"
              className={`p-2.5 rounded-lg border text-xs flex items-start gap-2 ${
                verificationFeedback.valid
                  ? 'bg-emerald-950/35 border-emerald-500/35 text-emerald-300'
                  : 'bg-rose-950/35 border-rose-500/35 text-rose-300'
              }`}
            >
              {verificationFeedback.valid ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{verificationFeedback.message}</span>
            </div>
          )}
        </div>

        {/* Form Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-slate-400">
            Plaintext values are cleared from memory right after AES-256-GCM sealing and Firebase profile storage.
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={verifying || saving}
              onClick={() => void handleVerifyKeyFormat()}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-95 transition-all disabled:opacity-50"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{verifying ? 'Verifying...' : 'Verify Key Format'}</span>
            </button>

            <button
              type="submit"
              disabled={saving || verifying}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-95 transition-all disabled:opacity-50"
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>
                {saving
                  ? 'Encrypting & Saving...'
                  : user
                  ? 'Validate & Save to Firebase Profile'
                  : 'Sign In & Save Credentials'}
              </span>
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
