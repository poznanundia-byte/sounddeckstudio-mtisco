import React, { useEffect, useMemo, useState } from 'react';
import { type User } from 'firebase/auth';
import {
  Activity,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Fingerprint,
  Globe2,
  KeyRound,
  Lock,
  LogIn,
  MailCheck,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Unlock,
  UserCheck,
  UserPlus,
  Users,
  AlertTriangle,
  FileText,
  Shield,
  XCircle,
  Ban,
  Trash2,
  PlusCircle,
  CupSoda,
} from 'lucide-react';
import {
  isVerifiedStudioAdminUser,
  reloadCurrentUser,
  resendFirebaseEmailVerification,
  subscribeAdminAllUserProfiles,
  subscribeAdminUserMetrics,
  subscribeAdminSodaSupports,
  subscribeAuditLogs,
  recordAuditLog,
  subscribeIpBlocklist,
  addIpToBlocklist,
  removeIpFromBlocklist,
  type CreatorProfile,
  type UserAccountMetricRecord,
  type AuditLogRecord,
  type IpBlocklistRecord,
  type AdminPasskeySummary,
  type SodaSupportRecord,
} from '../../firebase';
import { safeApiFetch } from '../../services/apiClient';
import {
  copyTextSafely,
  getConfiguredPublicAppUrl,
  getHostingModeInfo,
  getShareableAppUrl,
  probePublicUrlReachable,
  savePublicAppUrlWithValidation,
  setConfiguredPublicAppUrl,
} from '../../assets/studioAssets';

interface AdminTabProps {
  user: User | null;
  onOpenSocialHub?: () => void;
}

interface MergedAdminUserRow {
  uid: string;
  displayName: string;
  email?: string;
  phone?: string;
  role: string;
  authProvider: 'google' | 'password' | 'phone' | 'unknown';
  emailVerified: boolean;
  loginCount: number;
  browserName: string;
  deviceCategory: string;
  accountCreatedAtMs: number | null;
  lastLoginAtMs: number | null;
  source: 'telemetry' | 'profile_legacy';
}

type SortKey = 'lastLogin' | 'loginCount' | 'created' | 'name';
type ProviderFilter = 'all' | 'google' | 'password' | 'phone' | 'unknown';
type AdminSubTab = 'analytics' | 'audit' | 'blocklist' | 'passkeys' | 'mpesa';

function base64UrlToUint8Array(b64url: string): Uint8Array<ArrayBuffer> {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  const raw = window.atob(padded);
  const buffer = new ArrayBuffer(raw.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

function bufferToBase64Url(buf: ArrayBuffer | ArrayBufferView | null | undefined): string {
  if (!buf) return '';
  const bytes =
    buf instanceof ArrayBuffer
      ? new Uint8Array(buf)
      : new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function formatDateTime(ms: number | null): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  try {
    return new Date(ms).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
  }
}

function formatProviderLabel(p: MergedAdminUserRow['authProvider']): string {
  if (p === 'google') return 'Google';
  if (p === 'password') return 'Email / Password';
  if (p === 'phone') return 'Phone SMS';
  return 'Legacy Profile';
}

export const AdminTab: React.FC<AdminTabProps> = ({ user, onOpenSocialHub }) => {
  const isVerifiedAdmin = isVerifiedStudioAdminUser(user);
  // In-memory only admin session token bound to signed-in Google account & WebAuthn Passkey
  const [adminSessionToken, setAdminSessionToken] = useState<string | null>(null);
  const isUnlocked = Boolean(isVerifiedAdmin && adminSessionToken);

  const [adminActiveSubTab, setAdminActiveSubTab] = useState<AdminSubTab>('analytics');
  const [passkeyStatusLoading, setPasskeyStatusLoading] = useState<boolean>(false);
  const [passkeyBusy, setPasskeyBusy] = useState<boolean>(false);
  const [hasEnrolledPasskey, setHasEnrolledPasskey] = useState<boolean>(false);
  const [enrolledPasskeys, setEnrolledPasskeys] = useState<AdminPasskeySummary[]>([]);
  const [passkeyRpId, setPasskeyRpId] = useState<string>('');
  const [passkeyLabelInput, setPasskeyLabelInput] = useState<string>('Studio Owner Google Passkey');
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  const [passkeyNotice, setPasskeyNotice] = useState<string | null>(null);
  const [iframePasskeyBlocked, setIframePasskeyBlocked] = useState<boolean>(false);
  const [lockoutSecondsRemaining, setLockoutSecondsRemaining] = useState<number>(0);

  const webAuthnSupported =
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.credentials);

  const loadPasskeyStatus = async (sessionOverride?: string | null) => {
    if (!isVerifiedAdmin || !user) return;
    setPasskeyStatusLoading(true);
    try {
      const headers: Record<string, string> = {};
      const activeTok = sessionOverride !== undefined ? sessionOverride : adminSessionToken;
      if (activeTok) headers['X-Admin-Session'] = activeTok;

      const res = await safeApiFetch<{
        ok?: boolean;
        rpId?: string;
        hasEnrolledPasskey?: boolean;
        passkeys?: AdminPasskeySummary[];
        sessionUnlocked?: boolean;
        lockout?: { locked: boolean; retryAfterSec: number };
      }>('/api/admin/auth/status', { headers });

      if (res.ok && res.data) {
        setPasskeyRpId(res.data.rpId || '');
        setHasEnrolledPasskey(Boolean(res.data.hasEnrolledPasskey));
        setEnrolledPasskeys(Array.isArray(res.data.passkeys) ? res.data.passkeys : []);
        if (activeTok && !res.data.sessionUnlocked) {
          setAdminSessionToken(null);
        }
        if (res.data.lockout?.locked && res.data.lockout.retryAfterSec > 0) {
          setLockoutSecondsRemaining(res.data.lockout.retryAfterSec);
        } else {
          setLockoutSecondsRemaining(0);
        }
      } else if (res.isStaticFallback) {
        setPasskeyError(
          'Passkey Admin verification requires the Node/Express full-stack server running with your verified Google account.'
        );
      }
    } finally {
      setPasskeyStatusLoading(false);
    }
  };

  // Clear admin session if Google account changes or signs out
  useEffect(() => {
    setAdminSessionToken(null);
    setPasskeyError(null);
    setPasskeyNotice(null);
    setIframePasskeyBlocked(false);
    if (isVerifiedAdmin && user) {
      void loadPasskeyStatus(null);
    } else {
      setHasEnrolledPasskey(false);
      setEnrolledPasskeys([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, isVerifiedAdmin]);

  // Lockout countdown tick
  useEffect(() => {
    if (lockoutSecondsRemaining <= 0) return;
    const interval = window.setInterval(() => {
      setLockoutSecondsRemaining((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [lockoutSecondsRemaining]);

  const handleEnrollPasskey = async () => {
    if (!isVerifiedAdmin || !user) return;
    if (!webAuthnSupported) {
      setPasskeyError('This browser does not support WebAuthn / Google Passkeys. Open Studio in Chrome, Firefox, Edge, or Safari.');
      return;
    }
    setPasskeyBusy(true);
    setPasskeyError(null);
    setPasskeyNotice(null);
    setIframePasskeyBlocked(false);

    try {
      const optRes = await safeApiFetch<{
        challenge: string;
        rp: { name: string; id: string };
        user: { id: string; name: string; displayName: string };
        pubKeyCredParams: PublicKeyCredentialParameters[];
        timeout: number;
        attestation: AttestationConveyancePreference;
        authenticatorSelection: AuthenticatorSelectionCriteria;
        excludeCredentials?: { id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }[];
        error?: string;
      }>('/api/admin/passkey/register/options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });

      if (!optRes.ok || !optRes.data) {
        throw new Error(optRes.error || 'Unable to start Google Passkey enrollment.');
      }

      const opts = optRes.data;
      const publicKeyOptions: PublicKeyCredentialCreationOptions = {
        challenge: base64UrlToUint8Array(opts.challenge),
        rp: opts.rp,
        user: {
          id: base64UrlToUint8Array(opts.user.id),
          name: opts.user.name,
          displayName: opts.user.displayName,
        },
        pubKeyCredParams: opts.pubKeyCredParams,
        timeout: opts.timeout || 120000,
        attestation: opts.attestation || 'none',
        authenticatorSelection: opts.authenticatorSelection,
        excludeCredentials: (opts.excludeCredentials || []).map((c) => ({
          id: base64UrlToUint8Array(c.id),
          type: 'public-key',
          ...(c.transports ? { transports: c.transports } : {}),
        })),
      };

      const credential = (await navigator.credentials.create({
        publicKey: publicKeyOptions,
      })) as PublicKeyCredential | null;

      if (!credential) {
        throw new Error('Passkey creation was cancelled.');
      }

      const attResponse = credential.response as AuthenticatorAttestationResponse;
      const transports =
        typeof attResponse.getTransports === 'function' ? attResponse.getTransports() : ['internal'];
      const rawPubKey =
        typeof attResponse.getPublicKey === 'function' ? attResponse.getPublicKey() : null;

      const verifyRes = await safeApiFetch<{
        ok?: boolean;
        credentialId?: string;
        label?: string;
        adminSessionToken?: string;
        error?: string;
      }>('/api/admin/passkey/register/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: credential.id,
          rawId: bufferToBase64Url(credential.rawId),
          label: passkeyLabelInput.trim() || `Google Passkey (${user.email})`,
          response: {
            clientDataJSON: bufferToBase64Url(attResponse.clientDataJSON),
            attestationObject: bufferToBase64Url(attResponse.attestationObject),
            transports,
            ...(rawPubKey ? { publicKeySpkiBase64: bufferToBase64Url(rawPubKey) } : {}),
          },
        }),
      });

      if (!verifyRes.ok || !verifyRes.data?.adminSessionToken) {
        throw new Error(verifyRes.error || 'Server could not verify Passkey registration.');
      }

      setAdminSessionToken(verifyRes.data.adminSessionToken);
      setPasskeyNotice(`Google Passkey "${verifyRes.data.label}" enrolled and linked to ${user.email}.`);
      await loadPasskeyStatus(verifyRes.data.adminSessionToken);
      void recordAuditLog({
        uid: user.uid,
        email: user.email || undefined,
        success: true,
        action: 'admin_passkey_enrolled',
      });
    } catch (err) {
      const domName = (err as { name?: string })?.name || '';
      const rawMsg = err instanceof Error ? err.message : 'Passkey registration failed.';
      const blockedByFrame =
        domName === 'SecurityError' ||
        (domName === 'NotAllowedError' &&
          typeof window !== 'undefined' &&
          window.self !== window.top);
      if (blockedByFrame) {
        setIframePasskeyBlocked(true);
        setPasskeyError(
          'Your browser blocked Passkey creation inside the embedded AI Studio preview frame. Click "Open Studio in Full Tab" below to enroll your Google Passkey directly.'
        );
      } else {
        setPasskeyError(rawMsg);
      }
      void recordAuditLog({
        uid: user.uid,
        email: user.email || undefined,
        success: false,
        action: 'admin_passkey_enroll_failed',
      });
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handlePasskeyUnlock = async () => {
    if (!isVerifiedAdmin || !user) return;
    if (!webAuthnSupported) {
      setPasskeyError('This browser does not support WebAuthn / Google Passkeys.');
      return;
    }
    if (lockoutSecondsRemaining > 0) {
      setPasskeyError(`Security lockout active. Try again in ${lockoutSecondsRemaining} seconds.`);
      return;
    }

    setPasskeyBusy(true);
    setPasskeyError(null);
    setPasskeyNotice(null);
    setIframePasskeyBlocked(false);

    try {
      const optRes = await safeApiFetch<{
        challenge: string;
        rpId: string;
        timeout: number;
        userVerification: UserVerificationRequirement;
        allowCredentials: { id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }[];
        locked?: boolean;
        retryAfterSec?: number;
        needsRegistration?: boolean;
        error?: string;
      }>('/api/admin/passkey/login/options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });

      if (optRes.data?.needsRegistration) {
        setHasEnrolledPasskey(false);
        setPasskeyError('No Passkey is enrolled yet for this Google account. Enroll one below.');
        return;
      }

      if (!optRes.ok || !optRes.data) {
        if (optRes.data?.locked && optRes.data.retryAfterSec) {
          setLockoutSecondsRemaining(optRes.data.retryAfterSec);
        }
        throw new Error(optRes.error || 'Could not start Passkey sign-in.');
      }

      const opts = optRes.data;
      const assertion = (await navigator.credentials.get({
        publicKey: {
          challenge: base64UrlToUint8Array(opts.challenge),
          rpId: opts.rpId,
          timeout: opts.timeout || 120000,
          userVerification: opts.userVerification || 'required',
          allowCredentials: (opts.allowCredentials || []).map((c) => ({
            id: base64UrlToUint8Array(c.id),
            type: 'public-key',
            ...(c.transports ? { transports: c.transports } : {}),
          })),
        },
      })) as PublicKeyCredential | null;

      if (!assertion) {
        throw new Error('Passkey verification was cancelled.');
      }

      const assertRes = assertion.response as AuthenticatorAssertionResponse;
      const verifyRes = await safeApiFetch<{
        ok?: boolean;
        adminSessionToken?: string;
        label?: string;
        locked?: boolean;
        retryAfterSec?: number;
        error?: string;
      }>('/api/admin/passkey/login/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: assertion.id,
          rawId: bufferToBase64Url(assertion.rawId),
          response: {
            clientDataJSON: bufferToBase64Url(assertRes.clientDataJSON),
            authenticatorData: bufferToBase64Url(assertRes.authenticatorData),
            signature: bufferToBase64Url(assertRes.signature),
            userHandle: assertRes.userHandle ? bufferToBase64Url(assertRes.userHandle) : null,
          },
        }),
      });

      if (!verifyRes.ok || !verifyRes.data?.adminSessionToken) {
        if (verifyRes.data?.locked && verifyRes.data.retryAfterSec) {
          setLockoutSecondsRemaining(verifyRes.data.retryAfterSec);
        }
        throw new Error(verifyRes.error || 'Passkey verification failed.');
      }

      setAdminSessionToken(verifyRes.data.adminSessionToken);
      setLockoutSecondsRemaining(0);
      await loadPasskeyStatus(verifyRes.data.adminSessionToken);
      void recordAuditLog({
        uid: user.uid,
        email: user.email || undefined,
        success: true,
        action: 'admin_passkey_unlock_success',
      });
    } catch (err) {
      const domName = (err as { name?: string })?.name || '';
      const rawMsg = err instanceof Error ? err.message : 'Passkey authentication failed.';
      const blockedByFrame =
        domName === 'SecurityError' ||
        (domName === 'NotAllowedError' &&
          typeof window !== 'undefined' &&
          window.self !== window.top);
      if (blockedByFrame) {
        setIframePasskeyBlocked(true);
        setPasskeyError(
          'Your browser blocked Passkey prompt inside the embedded preview frame. Use "Open Studio in Full Tab" below to authenticate securely with your Google Passkey.'
        );
      } else {
        setPasskeyError(rawMsg);
      }
      void recordAuditLog({
        uid: user.uid,
        email: user.email || undefined,
        success: false,
        action: 'admin_passkey_unlock_failed',
      });
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleRevokePasskey = async (credentialId: string) => {
    if (!adminSessionToken) return;
    setPasskeyBusy(true);
    setPasskeyError(null);
    setPasskeyNotice(null);
    try {
      const res = await safeApiFetch<{ ok?: boolean; error?: string }>('/api/admin/passkey/revoke', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Session': adminSessionToken,
        },
        body: JSON.stringify({ credentialId }),
      });
      if (!res.ok) {
        throw new Error(res.error || 'Could not remove Passkey.');
      }
      setPasskeyNotice('Passkey removed from your Google account.');
      await loadPasskeyStatus();
    } catch (err) {
      setPasskeyError(err instanceof Error ? err.message : 'Passkey removal failed.');
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleLockAdminSession = async () => {
    const token = adminSessionToken;
    setAdminSessionToken(null);
    setPasskeyError(null);
    setPasskeyNotice(null);
    if (token) {
      await safeApiFetch('/api/admin/session/logout', {
        method: 'POST',
        headers: { 'X-Admin-Session': token },
      }).catch(() => {});
    }
  };
  const [metrics, setMetrics] = useState<UserAccountMetricRecord[]>([]);
  const [profiles, setProfiles] = useState<CreatorProfile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [blocklist, setBlocklist] = useState<IpBlocklistRecord[]>([]);
  const [adminSodaSupports, setAdminSodaSupports] = useState<SodaSupportRecord[]>([]);
  const [mpesaLedgerRows, setMpesaLedgerRows] = useState<
    Array<{
      checkoutRequestId: string;
      phoneNumber: string;
      amount: number;
      recipientHandle: string;
      status: 'pending' | 'confirmed' | 'cancelled' | 'failed';
      mpesaReceiptNumber: string | null;
      resultDesc: string;
      shortcode: string;
      environment: 'sandbox' | 'production';
      createdAt: number;
    }>
  >([]);
  const [mpesaSummary, setMpesaSummary] = useState<{
    confirmedTotalKes: number;
    confirmedCount: number;
    pendingCount: number;
    environment: 'sandbox' | 'production';
    shortcode: string;
  }>({
    confirmedTotalKes: 0,
    confirmedCount: 0,
    pendingCount: 0,
    environment: 'sandbox',
    shortcode: '174379',
  });
  const [loadingMpesaLedger, setLoadingMpesaLedger] = useState(false);
  const [queryingCheckoutId, setQueryingCheckoutId] = useState<string | null>(null);
  const [loadingTelemetry, setLoadingTelemetry] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);

  // IP Blocklist management inputs
  const [newIpInput, setNewIpInput] = useState('');
  const [newIpReasonInput, setNewIpReasonInput] = useState('');
  const [blocklistNotice, setBlocklistNotice] = useState<string | null>(null);
  const [blockingAction, setBlockingAction] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [auditSearchQuery, setAuditSearchQuery] = useState('');
  const [providerFilter, setProviderFilter] = useState<ProviderFilter>('all');
  const [auditStatusFilter, setAuditStatusFilter] = useState<'all' | 'success' | 'failed'>('all');
  const [sortBy, setSortBy] = useState<SortKey>('lastLogin');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [customPublicUrlInput, setCustomPublicUrlInput] = useState<string>(() =>
    getConfiguredPublicAppUrl()
  );
  const [publicUrlNotice, setPublicUrlNotice] = useState(false);
  const [publicUrlError, setPublicUrlError] = useState<string | null>(null);
  const [publicPreviewReachable, setPublicPreviewReachable] = useState(true);

  // Verification gate actions if admin signed up with unverified email/password
  const [verifyingAction, setVerifyingAction] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);

  const loadAdminMpesaLedger = async () => {
    if (!isUnlocked || !isVerifiedAdmin) return;
    setLoadingMpesaLedger(true);
    try {
      const res = await safeApiFetch<{
        success?: boolean;
        environment?: 'sandbox' | 'production';
        shortcode?: string;
        confirmedTotalKes?: number;
        confirmedCount?: number;
        pendingCount?: number;
        transactions?: typeof mpesaLedgerRows;
      }>('/api/mpesa/transactions');
      if (res.ok && res.data?.success) {
        setMpesaLedgerRows(Array.isArray(res.data.transactions) ? res.data.transactions : []);
        setMpesaSummary({
          confirmedTotalKes: Number(res.data.confirmedTotalKes) || 0,
          confirmedCount: Number(res.data.confirmedCount) || 0,
          pendingCount: Number(res.data.pendingCount) || 0,
          environment: res.data.environment || 'sandbox',
          shortcode: res.data.shortcode || '174379',
        });
      }
    } finally {
      setLoadingMpesaLedger(false);
    }
  };

  const handleQueryMpesaTransaction = async (checkoutRequestId: string) => {
    setQueryingCheckoutId(checkoutRequestId);
    try {
      await safeApiFetch(`/api/mpesa/query/${encodeURIComponent(checkoutRequestId)}`, {
        skipBotShield: true,
        timeoutMs: 20000,
      });
      await loadAdminMpesaLedger();
    } finally {
      setQueryingCheckoutId(null);
    }
  };

  useEffect(() => {
    if (!isUnlocked || !isVerifiedAdmin) {
      setMetrics([]);
      setProfiles([]);
      setAuditLogs([]);
      setBlocklist([]);
      setAdminSodaSupports([]);
      setMpesaLedgerRows([]);
      setLoadingTelemetry(false);
      return;
    }

    setLoadingTelemetry(true);
    setSyncError(null);
    void loadAdminMpesaLedger();

    let unsubMetrics: (() => void) | undefined;
    let unsubProfiles: (() => void) | undefined;
    let unsubAudit: (() => void) | undefined;
    let unsubBlocklist: (() => void) | undefined;
    let unsubSodaSupports: (() => void) | undefined;

    try {
      unsubMetrics = subscribeAdminUserMetrics((rows) => {
        setMetrics(rows);
        setLoadingTelemetry(false);
      });
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to read login telemetry.');
      setLoadingTelemetry(false);
    }

    try {
      unsubProfiles = subscribeAdminAllUserProfiles((rows) => {
        setProfiles(rows);
      });
    } catch {}

    try {
      unsubAudit = subscribeAuditLogs((rows) => {
        setAuditLogs(rows);
      });
    } catch {}

    try {
      unsubBlocklist = subscribeIpBlocklist((rows) => {
        setBlocklist(rows);
      });
    } catch {}

    try {
      unsubSodaSupports = subscribeAdminSodaSupports((rows) => {
        setAdminSodaSupports(rows);
      });
    } catch {}

    return () => {
      unsubMetrics?.();
      unsubProfiles?.();
      unsubAudit?.();
      unsubBlocklist?.();
      unsubSodaSupports?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isUnlocked, isVerifiedAdmin]);

  const mergedUsers = useMemo<MergedAdminUserRow[]>(() => {
    const map = new Map<string, MergedAdminUserRow>();

    for (const prof of profiles) {
      map.set(prof.uid, {
        uid: prof.uid,
        displayName: prof.displayName || 'Creator',
        role: prof.role || 'creator',
        authProvider: 'unknown',
        emailVerified: false,
        loginCount: 1,
        browserName: 'Unknown',
        deviceCategory: 'Unknown',
        accountCreatedAtMs: null,
        lastLoginAtMs: null,
        source: 'profile_legacy',
      });
    }

    for (const m of metrics) {
      const existing = map.get(m.uid);
      map.set(m.uid, {
        uid: m.uid,
        displayName: m.displayName || existing?.displayName || 'Studio User',
        email: m.email,
        phone: m.phone,
        role: m.role || existing?.role || 'listener',
        authProvider: m.authProvider || 'unknown',
        emailVerified: Boolean(m.emailVerified),
        loginCount: Math.max(1, m.loginCount || 1),
        browserName: m.browserName || 'Web Browser',
        deviceCategory: m.deviceCategory || 'desktop',
        accountCreatedAtMs: m.accountCreatedAtMs || null,
        lastLoginAtMs: m.lastLoginAtMs || null,
        source: 'telemetry',
      });
    }

    return Array.from(map.values());
  }, [metrics, profiles]);

  const stats = useMemo(() => {
    const now = Date.now();
    const dayAgo = now - 24 * 60 * 60 * 1000;
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;

    let totalLogins = 0;
    let verifiedCount = 0;
    let active24h = 0;
    let newLast7d = 0;
    const providerCounts: Record<ProviderFilter, number> = {
      all: mergedUsers.length,
      google: 0,
      password: 0,
      phone: 0,
      unknown: 0,
    };
    const browserMap: Record<string, number> = {};
    const deviceMap: Record<string, number> = {};

    for (const u of mergedUsers) {
      totalLogins += u.loginCount;
      if (u.emailVerified) verifiedCount += 1;
      if (u.lastLoginAtMs && u.lastLoginAtMs >= dayAgo) active24h += 1;
      if (u.accountCreatedAtMs && u.accountCreatedAtMs >= weekAgo) newLast7d += 1;
      providerCounts[u.authProvider] = (providerCounts[u.authProvider] || 0) + 1;
      if (u.browserName && u.browserName !== 'Unknown') {
        browserMap[u.browserName] = (browserMap[u.browserName] || 0) + 1;
      }
      if (u.deviceCategory && u.deviceCategory !== 'Unknown') {
        deviceMap[u.deviceCategory] = (deviceMap[u.deviceCategory] || 0) + 1;
      }
    }

    const topBrowsers = Object.entries(browserMap).sort((a, b) => b[1] - a[1]);
    const topDevices = Object.entries(deviceMap).sort((a, b) => b[1] - a[1]);

    return {
      totalAccounts: mergedUsers.length,
      totalLogins,
      verifiedCount,
      active24h,
      newLast7d,
      providerCounts,
      topBrowsers,
      topDevices,
    };
  }, [mergedUsers]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedUsers
      .filter((u) => {
        if (providerFilter !== 'all' && u.authProvider !== providerFilter) return false;
        if (!q) return true;
        return (
          u.displayName.toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q) ||
          (u.phone || '').toLowerCase().includes(q) ||
          u.uid.toLowerCase().includes(q) ||
          u.role.toLowerCase().includes(q) ||
          u.browserName.toLowerCase().includes(q) ||
          u.deviceCategory.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'loginCount') return b.loginCount - a.loginCount;
        if (sortBy === 'created') return (b.accountCreatedAtMs || 0) - (a.accountCreatedAtMs || 0);
        if (sortBy === 'name') return (a.displayName ?? '').localeCompare(b.displayName ?? '');
        return (b.lastLoginAtMs || 0) - (a.lastLoginAtMs || 0);
      });
  }, [mergedUsers, searchQuery, providerFilter, sortBy]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearchQuery.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (auditStatusFilter === 'success' && !log.success) return false;
      if (auditStatusFilter === 'failed' && log.success) return false;
      if (!q) return true;
      return (
        log.uid.toLowerCase().includes(q) ||
        (log.email || '').toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        (log.ipAddress || '').toLowerCase().includes(q) ||
        (log.userAgent || '').toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditSearchQuery, auditStatusFilter]);

  const hostingInfo = getHostingModeInfo();
  const shareableUrl = hostingInfo.shareableUrl || getShareableAppUrl();

  useEffect(() => {
    if (hostingInfo.hasStandaloneOverride || !hostingInfo.isAiStudioDev) {
      setPublicPreviewReachable(true);
      return;
    }
    let cancelled = false;
    void probePublicUrlReachable(shareableUrl).then((ok) => {
      if (!cancelled) {
        setPublicPreviewReachable(ok);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [shareableUrl, hostingInfo.hasStandaloneOverride, hostingInfo.isAiStudioDev]);

  const effectiveAdminTabUrl =
    hostingInfo.hasStandaloneOverride || !hostingInfo.isAiStudioDev || publicPreviewReachable
      ? shareableUrl
      : hostingInfo.currentOrigin || shareableUrl;

  const handleCopyShareUrl = async () => {
    const ok = await copyTextSafely(effectiveAdminTabUrl);
    if (ok) {
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'UID',
      'Display Name',
      'Email',
      'Phone',
      'Role',
      'Auth Provider',
      'Email Verified',
      'Login Count',
      'Browser',
      'Device',
      'Account Created',
      'Last Login',
    ];
    const escapeCell = (val: string | number | boolean | undefined | null) => {
      const s = String(val ?? '');
      return `"${s.replace(/"/g, '""')}"`;
    };
    const lines = [
      headers.map(escapeCell).join(','),
      ...filteredUsers.map((u) =>
        [
          u.uid,
          u.displayName,
          u.email || '',
          u.phone || '',
          u.role,
          formatProviderLabel(u.authProvider),
          u.emailVerified ? 'Yes' : 'No',
          u.loginCount,
          u.browserName,
          u.deviceCategory,
          formatDateTime(u.accountCreatedAtMs),
          formatDateTime(u.lastLoginAtMs),
        ]
          .map(escapeCell)
          .join(',')
      ),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sounddeck-users-report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportAuditCsv = () => {
    const headers = ['Timestamp', 'UID', 'Email', 'Status', 'Action', 'IP Address', 'User Agent'];
    const escapeCell = (val: string | number | boolean | undefined | null) => {
      const s = String(val ?? '');
      return `"${s.replace(/"/g, '""')}"`;
    };
    const lines = [
      headers.map(escapeCell).join(','),
      ...filteredAuditLogs.map((l) =>
        [
          formatDateTime(l.createdAtMs),
          l.uid,
          l.email || '',
          l.success ? 'Success' : 'Failed',
          l.action,
          l.ipAddress || 'client-browser',
          l.userAgent || '',
        ]
          .map(escapeCell)
          .join(',')
      ),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sounddeck-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleAddIpBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newIpInput.trim()) return;
    setBlockingAction(true);
    setBlocklistNotice(null);
    try {
      await addIpToBlocklist(
        newIpInput,
        newIpReasonInput,
        user?.email || 'Verified Admin'
      );
      setNewIpInput('');
      setNewIpReasonInput('');
      setBlocklistNotice('IP address successfully added to blocklist and persisted to Firestore.');
    } catch (err) {
      setBlocklistNotice(err instanceof Error ? err.message : 'Failed to add IP to blocklist.');
    } finally {
      setBlockingAction(false);
    }
  };

  const handleRemoveIpBlock = async (id: string) => {
    try {
      await removeIpFromBlocklist(id);
      setBlocklistNotice('IP address removed from blocklist.');
    } catch (err) {
      setBlocklistNotice(err instanceof Error ? err.message : 'Failed to remove IP.');
    }
  };

  const handleResendVerification = async () => {
    if (!user) return;
    setVerifyingAction(true);
    setVerifyNotice(null);
    try {
      await resendFirebaseEmailVerification(user);
      setVerifyNotice(`Verification link sent to ${user.email}. Click it, then tap Reload Status.`);
    } catch (err) {
      setVerifyNotice(err instanceof Error ? err.message : 'Unable to send verification email right now.');
    } finally {
      setVerifyingAction(false);
    }
  };

  const handleReloadStatus = async () => {
    if (!user) return;
    setVerifyingAction(true);
    setVerifyNotice(null);
    try {
      const updated = await reloadCurrentUser(user);
      if (updated.emailVerified) {
        setVerifyNotice('Email verified! Reloading admin telemetry...');
      } else {
        setVerifyNotice('Verification not yet confirmed by Firebase. You can also sign in with Google.');
      }
    } catch (err) {
      setVerifyNotice(err instanceof Error ? err.message : 'Could not reload account status.');
    } finally {
      setVerifyingAction(false);
    }
  };

  // Step 1: Verify Google / Firebase Admin Account & Email Verification BEFORE showing Passkey Gate
  if (!isVerifiedAdmin) {
    return (
      <section className="rounded-2xl bg-[#13161B] border border-amber-500/40 p-6 sm:p-8 space-y-4 max-w-2xl mx-auto">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5 text-amber-400" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-100">
              Verified Studio Owner Google Account Required
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
              {user?.email
                ? `Signed in as ${user.email}, but Firebase requires a verified Google email on the authorized owner allowlist before Passkey authentication can proceed.`
                : 'Sign in with an authorized, verified Google account to access Passkey Admin authentication.'}
            </p>
          </div>
        </div>

        {verifyNotice && (
          <div className="p-3 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-amber-200">
            {verifyNotice}
          </div>
        )}

        {user && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={verifyingAction}
              onClick={handleResendVerification}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-2 transition-colors disabled:opacity-50"
            >
              <MailCheck className="w-4 h-4" />
              <span>Send Verification Email</span>
            </button>
            <button
              type="button"
              disabled={verifyingAction}
              onClick={handleReloadStatus}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0B0D10] hover:bg-[#1B2028] text-slate-100 text-xs font-medium border border-[#232833] flex items-center gap-2 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 text-amber-400 ${verifyingAction ? 'animate-spin' : ''}`} />
              <span>I Verified — Reload Status</span>
            </button>
          </div>
        )}
      </section>
    );
  }

  // Step 2: Require Google-Account-Bound WebAuthn Passkey Verification
  if (!isUnlocked) {
    const isLockedOut = lockoutSecondsRemaining > 0;
    const standalonePasskeyUrl = getShareableAppUrl() || (typeof window !== 'undefined' ? window.location.href : '');
    return (
      <section className="max-w-xl mx-auto rounded-2xl bg-[#13161B] border border-amber-500/50 p-6 sm:p-8 space-y-6 shadow-2xl relative overflow-hidden">
        <div className="absolute -right-12 -top-12 w-36 h-36 bg-amber-500/10 rounded-full blur-2xl pointer-events-none" />

        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/50 flex items-center justify-center shrink-0">
            <Fingerprint className="w-6 h-6 text-amber-400" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[10px] font-mono font-semibold text-amber-300 uppercase tracking-wide">
                Passkey Hardware / Biometric Gate
              </span>
              <span className="text-[10px] font-mono text-emerald-400 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Linked to {user?.email}</span>
              </span>
            </div>
            <h2 className="font-display text-xl font-bold text-slate-100">
              Google-Account Passkey Authentication
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              Legacy passwords and birthday recovery questions have been permanently removed. Unlock the Admin Console using a cryptographic Passkey (FIDO2 / Google Password Manager / Device Biometrics) bound directly to your verified Google account.
            </p>
          </div>
        </div>

        {passkeyError && (
          <div className="p-3.5 rounded-xl bg-red-950/60 border border-red-800/80 text-xs text-red-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <div className="leading-relaxed">{passkeyError}</div>
          </div>
        )}

        {passkeyNotice && (
          <div className="p-3.5 rounded-xl bg-emerald-950/50 border border-emerald-700/60 text-xs text-emerald-200 flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div className="leading-relaxed">{passkeyNotice}</div>
          </div>
        )}

        {isLockedOut && (
          <div className="p-3.5 rounded-xl bg-amber-950/50 border border-amber-700/60 text-xs text-amber-200 flex items-center justify-between">
            <span>Security lockdown active due to multiple invalid Passkey checks.</span>
            <span className="font-mono font-bold text-amber-400 tabular-nums">
              {lockoutSecondsRemaining}s
            </span>
          </div>
        )}

        {iframePasskeyBlocked && (
          <div className="p-4 rounded-xl bg-[#0B0D10] border border-amber-500/40 space-y-3">
            <p className="text-xs text-slate-300 leading-relaxed">
              Embedded preview iframes restrict <code className="text-amber-300 font-mono">navigator.credentials</code> for phishing protection. Open the full standalone Studio tab to sign in with your Google Passkey:
            </p>
            <a
              href={standalonePasskeyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold items-center gap-2 transition-colors"
            >
              <ExternalLink className="w-4 h-4" />
              <span>Open Studio in Full Tab for Google Passkey</span>
            </a>
          </div>
        )}

        {passkeyStatusLoading ? (
          <div className="p-4 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-400 flex items-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-amber-400" />
            <span>Checking enrolled Google Passkeys for {user?.email}...</span>
          </div>
        ) : hasEnrolledPasskey ? (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-300 space-y-1">
              <div className="font-semibold text-slate-100">
                {enrolledPasskeys.length} Passkey{enrolledPasskeys.length === 1 ? '' : 's'} registered to {user?.email}
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                Domain Relying Party: {passkeyRpId || 'current studio host'} · User Verification Required
              </div>
            </div>

            <button
              type="button"
              disabled={passkeyBusy || isLockedOut || !webAuthnSupported}
              onClick={handlePasskeyUnlock}
              className="w-full min-h-[46px] py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors disabled:opacity-50 shadow-lg shadow-amber-500/20"
            >
              {passkeyBusy ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Fingerprint className="w-4 h-4" />
              )}
              <span>{passkeyBusy ? 'Verifying Passkey...' : 'Unlock Admin with Google Passkey'}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-amber-500/30 text-xs text-slate-300 space-y-1.5">
              <div className="font-semibold text-amber-300">
                First-Time Passkey Setup for {user?.email}
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                No Passkey is registered yet for this verified Google account. Enroll one using your device fingerprint, Face ID, PIN, or Google Password Manager — nobody else can recover or bypass it.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-300">
                Passkey Device Label
              </label>
              <input
                type="text"
                value={passkeyLabelInput}
                onChange={(e) => setPasskeyLabelInput(e.target.value)}
                maxLength={64}
                placeholder="e.g. Pixel / Chrome Google Passkey"
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
              />
            </div>

            <button
              type="button"
              disabled={passkeyBusy || !webAuthnSupported}
              onClick={handleEnrollPasskey}
              className="w-full min-h-[46px] py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors disabled:opacity-50 shadow-lg shadow-amber-500/20"
            >
              {passkeyBusy ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Fingerprint className="w-4 h-4" />
              )}
              <span>{passkeyBusy ? 'Enrolling Passkey...' : 'Enroll Google Account Passkey'}</span>
            </button>
          </div>
        )}
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Banner & Sub-Tab Switcher */}
      <section className="rounded-2xl bg-[#13161B] border border-amber-500/35 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-500/15 border border-amber-500/40 text-[11px] font-mono font-semibold text-amber-300">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>OWNER PRIVATE CONSOLE (PASSKEY VERIFIED)</span>
            </span>
            <span className="text-[11px] font-mono text-emerald-400 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Google Account + FIDO2 Passkey Active</span>
            </span>
          </div>

          <div className="flex items-center gap-2 pt-1 flex-wrap">
            <button
              type="button"
              onClick={() => setAdminActiveSubTab('analytics')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                adminActiveSubTab === 'analytics'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-[#0B0D10] text-slate-300 border border-[#232833] hover:text-slate-100'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Users &amp; Metrics</span>
            </button>
            <button
              type="button"
              onClick={() => setAdminActiveSubTab('audit')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                adminActiveSubTab === 'audit'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-[#0B0D10] text-slate-300 border border-[#232833] hover:text-slate-100'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Audit Logs ({auditLogs.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setAdminActiveSubTab('blocklist')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                adminActiveSubTab === 'blocklist'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-[#0B0D10] text-slate-300 border border-[#232833] hover:text-slate-100'
              }`}
            >
              <Ban className="w-3.5 h-3.5 text-red-400" />
              <span>IP Blocklist ({blocklist.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setAdminActiveSubTab('passkeys')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                adminActiveSubTab === 'passkeys'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-[#0B0D10] text-slate-300 border border-[#232833] hover:text-slate-100'
              }`}
            >
              <Fingerprint className="w-3.5 h-3.5" />
              <span>Google Passkeys ({enrolledPasskeys.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAdminActiveSubTab('mpesa');
                void loadAdminMpesaLedger();
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                adminActiveSubTab === 'mpesa'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-[#0B0D10] text-slate-300 border border-[#232833] hover:text-slate-100'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
              <span>M-Pesa &amp; Support Receipts ({mpesaLedgerRows.length})</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleLockAdminSession}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors"
          >
            <Lock className="w-4 h-4 text-amber-400" />
            <span>Lock Admin</span>
          </button>
          {onOpenSocialHub && (
            <button
              type="button"
              onClick={onOpenSocialHub}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors"
            >
              <Globe2 className="w-4 h-4 text-amber-400" />
              <span>Omnichannel Desk</span>
            </button>
          )}
          {adminActiveSubTab === 'analytics' ? (
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredUsers.length === 0}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>Export CSV ({filteredUsers.length})</span>
            </button>
          ) : adminActiveSubTab === 'audit' ? (
            <button
              type="button"
              onClick={handleExportAuditCsv}
              disabled={filteredAuditLogs.length === 0}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>Export Audit CSV ({filteredAuditLogs.length})</span>
            </button>
          ) : null}
        </div>
      </section>

      {adminActiveSubTab === 'analytics' ? (
        <>
          {/* Public Cross-Browser Share Bar */}
          <section className="rounded-xl bg-[#0B0D10] border border-[#232833] p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5 flex-wrap">
                  <Globe2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Universal Cross-Browser Webapp Link (Opera Mini, Chrome, Edge, Firefox, Safari)</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    {hostingInfo.hasStandaloneOverride || !hostingInfo.isAiStudioProxy
                      ? 'Standalone Zero-Cookie URL'
                      : 'Shared AI Studio Link (ais-pre)'}
                  </span>
                </div>
                <div className="text-xs font-mono text-amber-300 truncate">{effectiveAdminTabUrl}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyShareUrl}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#2A313E] text-xs font-medium text-slate-100 flex items-center gap-1.5 transition-colors"
                >
                  {copiedUrl ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-amber-400" />
                  )}
                  <span>{copiedUrl ? 'Copied!' : 'Copy Link'}</span>
                </button>
                <a
                  href={effectiveAdminTabUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-semibold text-amber-300 flex items-center gap-1.5 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open This Tab</span>
                </a>
              </div>
            </div>

            <div className="pt-2 border-t border-[#1B2028] flex flex-col md:flex-row md:items-center gap-2 text-[11px]">
              <span className="text-slate-400 shrink-0">
                Optional Standalone URL (GitHub Pages / Firebase Hosting — bypasses all AI Studio cookies):
              </span>
              <div className="flex flex-1 items-center gap-2 min-w-0">
                <input
                  type="url"
                  value={customPublicUrlInput}
                  onChange={(e) => {
                    setCustomPublicUrlInput(e.target.value);
                    if (publicUrlError) setPublicUrlError(null);
                  }}
                  placeholder="https://username.github.io/repo/ or https://project.web.app"
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={() => {
                    const result = savePublicAppUrlWithValidation(customPublicUrlInput);
                    if (!result.ok) {
                      setPublicUrlError(result.error || 'Enter a valid https:// URL');
                      return;
                    }
                    setPublicUrlError(null);
                    setCustomPublicUrlInput(result.savedUrl);
                    setPublicUrlNotice(true);
                    window.setTimeout(() => setPublicUrlNotice(false), 2000);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-amber-300 shrink-0"
                >
                  {publicUrlNotice ? 'Saved!' : 'Save Public URL'}
                </button>
                {hostingInfo.hasStandaloneOverride && (
                  <button
                    type="button"
                    onClick={() => {
                      setConfiguredPublicAppUrl('');
                      setCustomPublicUrlInput('');
                      setPublicUrlError(null);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-400 hover:text-slate-200 shrink-0"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>
            {publicUrlError && (
              <p className="text-[11px] text-rose-400 font-medium">{publicUrlError}</p>
            )}
          </section>

          {syncError && (
            <div className="p-3.5 rounded-xl bg-red-950/50 border border-red-800/60 text-xs text-red-200">
              {syncError}
            </div>
          )}

          {/* KPI Metrics Grid */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="rounded-xl bg-[#13161B] border border-[#232833] p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Total Accounts Created</span>
                <UserPlus className="w-4 h-4 text-amber-400" />
              </div>
              <div className="font-mono text-2xl sm:text-3xl font-bold text-slate-100 tabular-nums">
                {loadingTelemetry ? '—' : stats.totalAccounts}
              </div>
              <div className="text-[11px] text-emerald-400 font-mono tabular-nums">
                +{stats.newLast7d} new in last 7d
              </div>
            </div>

            <div className="rounded-xl bg-[#13161B] border border-[#232833] p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Total Logins Recorded</span>
                <LogIn className="w-4 h-4 text-sky-400" />
              </div>
              <div className="font-mono text-2xl sm:text-3xl font-bold text-slate-100 tabular-nums">
                {loadingTelemetry ? '—' : stats.totalLogins}
              </div>
              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                Cumulative sessions tracked
              </div>
            </div>

            <div className="rounded-xl bg-[#13161B] border border-[#232833] p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Verified Accounts</span>
                <UserCheck className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="font-mono text-2xl sm:text-3xl font-bold text-slate-100 tabular-nums">
                {loadingTelemetry ? '—' : stats.verifiedCount}
              </div>
              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                {stats.totalAccounts > 0
                  ? `${Math.round((stats.verifiedCount / stats.totalAccounts) * 100)}% verified`
                  : '0% verified'}
              </div>
            </div>

            <div className="rounded-xl bg-[#13161B] border border-[#232833] p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Active Last 24h</span>
                <Activity className="w-4 h-4 text-purple-400" />
              </div>
              <div className="font-mono text-2xl sm:text-3xl font-bold text-slate-100 tabular-nums">
                {loadingTelemetry ? '—' : stats.active24h}
              </div>
              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                Unique signed-in users
              </div>
            </div>
          </section>

          {/* Auth Method & Browser Breakdown */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl bg-[#13161B] border border-[#232833] p-4 space-y-3">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-amber-400" />
                <span>Sign-Up / Login Methods</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { key: 'google', label: 'Google', count: stats.providerCounts.google },
                    { key: 'password', label: 'Email', count: stats.providerCounts.password },
                    { key: 'phone', label: 'Phone SMS', count: stats.providerCounts.phone },
                    { key: 'unknown', label: 'Legacy', count: stats.providerCounts.unknown },
                  ] as const
                ).map((item) => (
                  <div
                    key={item.key}
                    className="p-2.5 rounded-lg bg-[#0B0D10] border border-[#232833] space-y-0.5"
                  >
                    <div className="text-[11px] text-slate-400">{item.label}</div>
                    <div className="font-mono text-base font-bold text-slate-100 tabular-nums">
                      {item.count}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-[#13161B] border border-[#232833] p-4 space-y-3">
              <div className="text-xs font-semibold text-slate-200 flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-amber-400" />
                <span>Browsers &amp; Devices Seen</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {stats.topBrowsers.length === 0 && stats.topDevices.length === 0 ? (
                  <span className="text-xs text-slate-500">
                    Browser &amp; device counts appear as users sign in or create accounts.
                  </span>
                ) : (
                  <>
                    {stats.topBrowsers.map(([browser, count]) => (
                      <span
                        key={`b-${browser}`}
                        className="px-2.5 py-1 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs font-mono text-slate-200"
                      >
                        {browser}: <strong className="text-amber-300">{count}</strong>
                      </span>
                    ))}
                    {stats.topDevices.map(([dev, count]) => (
                      <span
                        key={`d-${dev}`}
                        className="px-2.5 py-1 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs font-mono text-sky-300 capitalize"
                      >
                        {dev}: <strong>{count}</strong>
                      </span>
                    ))}
                  </>
                )}
              </div>
            </div>
          </section>

          {/* Searchable User Directory */}
          <section className="rounded-2xl bg-[#13161B] border border-[#232833] overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#232833] flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-amber-400" />
                <h3 className="font-display text-base font-semibold text-slate-100">
                  Registered Users &amp; Login History ({filteredUsers.length})
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search name, email, phone, browser..."
                    className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <select
                  value={providerFilter}
                  onChange={(e) => setProviderFilter(e.target.value as ProviderFilter)}
                  aria-label="Filter by sign-in method"
                  className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                >
                  <option value="all">All Methods</option>
                  <option value="google">Google</option>
                  <option value="password">Email / Password</option>
                  <option value="phone">Phone SMS</option>
                  <option value="unknown">Legacy Profiles</option>
                </select>

                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                  aria-label="Sort users"
                  className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                >
                  <option value="lastLogin">Sort: Recent Login</option>
                  <option value="loginCount">Sort: Most Logins</option>
                  <option value="created">Sort: Account Created</option>
                  <option value="name">Sort: Name A–Z</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[760px]">
                <thead>
                  <tr className="bg-[#0B0D10] border-b border-[#232833] text-[11px] font-mono uppercase tracking-wider text-slate-400">
                    <th className="py-3 px-4">User / Account</th>
                    <th className="py-3 px-4">Contact</th>
                    <th className="py-3 px-4">Method &amp; Status</th>
                    <th className="py-3 px-4 text-right">Logins</th>
                    <th className="py-3 px-4">Browser / Device</th>
                    <th className="py-3 px-4">Created</th>
                    <th className="py-3 px-4">Last Login</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1D222B] text-xs">
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 px-4 text-center text-slate-500">
                        {loadingTelemetry
                          ? 'Loading verified user account telemetry...'
                          : 'No matching accounts found yet.'}
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((row) => (
                      <tr key={row.uid} className="hover:bg-[#171B22] transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-100">{row.displayName}</div>
                          <div className="text-[11px] font-mono text-slate-500 flex items-center gap-1.5">
                            <span className="uppercase text-amber-400">{row.role}</span>
                            <span>·</span>
                            <span>{row.uid.slice(0, 10)}…</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-300">
                          <div>{row.email || '—'}</div>
                          {row.phone && <div className="text-slate-400">{row.phone}</div>}
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-slate-200 font-medium">
                            {formatProviderLabel(row.authProvider)}
                          </div>
                          <div
                            className={`text-[11px] font-mono ${
                              row.emailVerified ? 'text-emerald-400' : 'text-slate-500'
                            }`}
                          >
                            {row.emailVerified ? 'Verified' : 'Pending / Legacy'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-amber-300 tabular-nums">
                          {row.loginCount}
                        </td>
                        <td className="py-3 px-4 text-[11px] text-slate-300 capitalize">
                          {row.browserName} · {row.deviceCategory}
                        </td>
                        <td className="py-3 px-4 text-[11px] font-mono text-slate-400 whitespace-nowrap">
                          {formatDateTime(row.accountCreatedAtMs)}
                        </td>
                        <td className="py-3 px-4 text-[11px] font-mono text-slate-300 whitespace-nowrap">
                          {formatDateTime(row.lastLoginAtMs)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : adminActiveSubTab === 'audit' ? (
        /* Audit Logs Section */
        <section className="rounded-2xl bg-[#13161B] border border-[#232833] overflow-hidden space-y-4">
          <div className="p-4 sm:p-5 border-b border-[#232833] flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-amber-400" />
              <div>
                <h3 className="font-display text-base font-semibold text-slate-100">
                  Authentication &amp; Security Audit Logs ({filteredAuditLogs.length})
                </h3>
                <p className="text-xs text-slate-400">
                  Real-time tracking of every successful and failed login attempt, user UID, timestamp, and IP address.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={auditSearchQuery}
                  onChange={(e) => setAuditSearchQuery(e.target.value)}
                  placeholder="Search UID, email, action, IP..."
                  className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>

              <select
                value={auditStatusFilter}
                onChange={(e) => setAuditStatusFilter(e.target.value as 'all' | 'success' | 'failed')}
                aria-label="Filter audit status"
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-200 focus:outline-none focus:border-amber-500"
              >
                <option value="all">All Statuses</option>
                <option value="success">Successful Only</option>
                <option value="failed">Failed Only</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto px-4 pb-4">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="bg-[#0B0D10] border-b border-[#232833] text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">User / UID</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">IP Address</th>
                  <th className="py-3 px-4">Client / Device</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D222B] text-xs">
                {filteredAuditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 px-4 text-center text-slate-500">
                      {loadingTelemetry
                        ? 'Loading audit logs...'
                        : 'No matching audit log events found.'}
                    </td>
                  </tr>
                ) : (
                  filteredAuditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-[#171B22] transition-colors">
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                        {formatDateTime(log.createdAtMs)}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px]">
                        <div className="text-slate-100 font-semibold">{log.email || '—'}</div>
                        <div className="text-slate-500">{log.uid}</div>
                      </td>
                      <td className="py-3 px-4">
                        {log.success ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-[11px] font-mono font-semibold text-emerald-300">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Success</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-500/15 border border-red-500/40 text-[11px] font-mono font-semibold text-red-300">
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Failed</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-amber-300 uppercase tracking-wide text-[11px]">
                        {log.action}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-300 text-[11px]">
                        {log.ipAddress || 'client-browser'}
                      </td>
                      <td className="py-3 px-4 text-slate-400 text-[11px] truncate max-w-[200px]">
                        {log.userAgent || '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : adminActiveSubTab === 'blocklist' ? (
        /* IP Blocklist Management Section */
        <section className="rounded-2xl bg-[#13161B] border border-[#232833] p-5 sm:p-6 space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[#232833] pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/40 flex items-center justify-center text-red-400">
                <Ban className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display text-base font-semibold text-slate-100">
                  IP Address Blocklist Management ({blocklist.length})
                </h3>
                <p className="text-xs text-slate-400">
                  Manually input and persist malicious or unauthorized IP addresses to the <code className="text-amber-300 font-mono">ip_blocklist</code> collection in Firestore to automatically prevent them from accessing the application.
                </p>
              </div>
            </div>
          </div>

          {blocklistNotice && (
            <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-amber-500/40 text-xs text-amber-200">
              {blocklistNotice}
            </div>
          )}

          <form onSubmit={handleAddIpBlock} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end p-4 rounded-xl bg-[#0B0D10] border border-[#232833]">
            <div className="md:col-span-4 space-y-1.5">
              <label className="block text-xs font-medium text-slate-300">IP Address (IPv4 / IPv6)</label>
              <input
                type="text"
                required
                value={newIpInput}
                onChange={(e) => setNewIpInput(e.target.value)}
                placeholder="e.g. 192.168.1.100"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#13161B] border border-[#232833] text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="md:col-span-6 space-y-1.5">
              <label className="block text-xs font-medium text-slate-300">Reason for Blocking (Optional)</label>
              <input
                type="text"
                value={newIpReasonInput}
                onChange={(e) => setNewIpReasonInput(e.target.value)}
                placeholder="e.g. Brute-force bot activity / unauthorized scraping"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#13161B] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={blockingAction}
                className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 shadow-md shadow-red-600/20"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Block IP</span>
              </button>
            </div>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[700px]">
              <thead>
                <tr className="bg-[#0B0D10] border-b border-[#232833] text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-4">Blocked IP Address</th>
                  <th className="py-3 px-4">Reason</th>
                  <th className="py-3 px-4">Blocked By</th>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D222B] text-xs">
                {blocklist.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 px-4 text-center text-slate-500">
                      No IP addresses currently in blocklist.
                    </td>
                  </tr>
                ) : (
                  blocklist.map((item) => (
                    <tr key={item.id} className="hover:bg-[#171B22] transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-red-400">
                        {item.ipAddress}
                      </td>
                      <td className="py-3 px-4 text-slate-300">
                        {item.reason || 'No reason specified'}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-400 text-[11px]">
                        {item.blockedBy}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-400 text-[11px] whitespace-nowrap">
                        {formatDateTime(item.createdAtMs)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleRemoveIpBlock(item.id)}
                          className="px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-red-950/50 border border-[#232833] hover:border-red-800 text-xs text-red-300 flex items-center gap-1.5 ml-auto transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Unblock</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : adminActiveSubTab === 'mpesa' ? (
        <section className="rounded-2xl bg-[#13161B] border border-[#232833] p-5 sm:p-6 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[#232833] pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
                <Smartphone className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display text-base font-semibold text-slate-100">
                  M-Pesa Support Hub &amp; Receiver Receipts
                </h3>
                <p className="text-xs text-slate-400">
                  Shortcode <span className="font-mono text-emerald-300">{mpesaSummary.shortcode}</span> ·{' '}
                  <span className="font-semibold text-slate-200">
                    {mpesaSummary.environment === 'production'
                      ? 'Daraja Production (Live Real Money)'
                      : 'Daraja Sandbox (Test Mode — no real KES settled until MPESA_ENV=production)'}
                  </span>
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={loadingMpesaLedger}
              onClick={() => void loadAdminMpesaLedger()}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingMpesaLedger ? 'animate-spin' : ''}`} />
              <span>Refresh Ledger</span>
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl bg-[#0B0D10] border border-[#232833] p-4">
              <div className="text-[11px] text-slate-400">Confirmed Received</div>
              <div className="text-xl font-bold font-mono text-emerald-400 mt-1">
                {mpesaSummary.confirmedTotalKes.toLocaleString()} KES
              </div>
            </div>
            <div className="rounded-xl bg-[#0B0D10] border border-[#232833] p-4">
              <div className="text-[11px] text-slate-400">Confirmed Payments</div>
              <div className="text-xl font-bold font-mono text-slate-100 mt-1">
                {mpesaSummary.confirmedCount}
              </div>
            </div>
            <div className="rounded-xl bg-[#0B0D10] border border-[#232833] p-4">
              <div className="text-[11px] text-slate-400">Awaiting PIN</div>
              <div className="text-xl font-bold font-mono text-amber-400 mt-1">
                {mpesaSummary.pendingCount}
              </div>
            </div>
            <div className="rounded-xl bg-[#0B0D10] border border-[#232833] p-4">
              <div className="text-[11px] text-slate-400">Firestore Support Pledges</div>
              <div className="text-xl font-bold font-mono text-slate-100 mt-1">
                {adminSodaSupports.length}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl bg-[#0B0D10] border border-[#232833]">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#232833] text-slate-400">
                  <th className="py-3 px-4 font-semibold">Recipient</th>
                  <th className="py-3 px-4 font-semibold">Sender Phone</th>
                  <th className="py-3 px-4 font-semibold">Amount</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">M-Pesa Receipt / Ref</th>
                  <th className="py-3 px-4 font-semibold">Time</th>
                  <th className="py-3 px-4 font-semibold text-right">Daraja Check</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D222B]">
                {mpesaLedgerRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 px-4 text-center text-slate-500">
                      No M-Pesa STK Push requests recorded yet.
                    </td>
                  </tr>
                ) : (
                  mpesaLedgerRows.map((row) => (
                    <tr key={row.checkoutRequestId} className="hover:bg-[#13161B]">
                      <td className="py-3 px-4 font-medium text-slate-200">@{row.recipientHandle}</td>
                      <td className="py-3 px-4 font-mono text-slate-300">{row.phoneNumber}</td>
                      <td className="py-3 px-4 font-mono font-semibold text-emerald-400">
                        {row.amount} KES
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                            row.status === 'confirmed'
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                              : row.status === 'pending'
                              ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                              : 'bg-red-500/15 text-red-300 border border-red-500/30'
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-300">
                        {row.mpesaReceiptNumber || row.checkoutRequestId}
                      </td>
                      <td className="py-3 px-4 text-slate-400 whitespace-nowrap">
                        {formatDateTime(row.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={queryingCheckoutId === row.checkoutRequestId}
                          onClick={() => void handleQueryMpesaTransaction(row.checkoutRequestId)}
                          className="px-2.5 py-1 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-[11px] text-emerald-300 disabled:opacity-50"
                        >
                          {queryingCheckoutId === row.checkoutRequestId ? 'Querying...' : 'Verify'}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {adminSodaSupports.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <CupSoda className="w-3.5 h-3.5 text-amber-400" />
                <span>Incoming Firestore Support Pledges ({adminSodaSupports.length})</span>
              </h4>
              <div className="divide-y divide-[#1D222B] rounded-xl bg-[#0B0D10] border border-[#232833] max-h-60 overflow-y-auto">
                {adminSodaSupports.slice(0, 30).map((s) => (
                  <div key={s.id} className="p-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-200 truncate">
                        {s.supporterName} → @{s.recipientHandle} ({s.recipientRole})
                      </div>
                      {s.message && <div className="text-[11px] text-slate-400 truncate">{s.message}</div>}
                    </div>
                    <div className="font-mono text-amber-300 font-semibold shrink-0">
                      {s.sodaCount} soda{s.sodaCount > 1 ? 's' : ''} (${s.amountUsd})
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      ) : (
        /* Google-Account-Linked Passkey Management Section */
        <section className="rounded-2xl bg-[#13161B] border border-[#232833] p-5 sm:p-6 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[#232833] pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
                <Fingerprint className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display text-base font-semibold text-slate-100">
                  Google-Account Passkeys ({enrolledPasskeys.length})
                </h3>
                <p className="text-xs text-slate-400">
                  Cryptographic WebAuthn / FIDO2 passkeys bound exclusively to <span className="text-amber-300 font-mono">{user?.email}</span>.
                </p>
              </div>
            </div>
          </div>

          {passkeyError && (
            <div className="p-3.5 rounded-xl bg-red-950/60 border border-red-800/80 text-xs text-red-200">
              {passkeyError}
            </div>
          )}
          {passkeyNotice && (
            <div className="p-3.5 rounded-xl bg-emerald-950/50 border border-emerald-700/60 text-xs text-emerald-200">
              {passkeyNotice}
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3 p-4 rounded-xl bg-[#0B0D10] border border-[#232833]">
            <div className="flex-1 space-y-1.5">
              <label className="block text-xs font-medium text-slate-300">
                Enroll Backup Passkey Label
              </label>
              <input
                type="text"
                value={passkeyLabelInput}
                onChange={(e) => setPasskeyLabelInput(e.target.value)}
                maxLength={64}
                placeholder="e.g. Android Google Password Manager Passkey"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#13161B] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
              />
            </div>
            <button
              type="button"
              disabled={passkeyBusy || !webAuthnSupported}
              onClick={handleEnrollPasskey}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 shrink-0"
            >
              <Fingerprint className="w-4 h-4" />
              <span>{passkeyBusy ? 'Enrolling...' : 'Add Backup Passkey'}</span>
            </button>
          </div>

          <div className="divide-y divide-[#1D222B] rounded-xl bg-[#0B0D10] border border-[#232833] overflow-hidden">
            {enrolledPasskeys.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No enrolled passkeys loaded.
              </div>
            ) : (
              enrolledPasskeys.map((pk) => (
                <div
                  key={pk.credentialId}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs font-semibold text-slate-100 flex items-center gap-2 flex-wrap">
                      <span>{pk.label}</span>
                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-300">
                        {pk.backedUp ? 'Google Cloud Synced' : pk.deviceType}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 truncate">
                      ID: {pk.credentialId.slice(0, 18)}… · Enrolled {formatDateTime(pk.createdAtMs)} · Last used {formatDateTime(pk.lastUsedAtMs)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={passkeyBusy}
                    onClick={() => handleRevokePasskey(pk.credentialId)}
                    className="px-3 py-1.5 rounded-lg bg-[#13161B] hover:bg-red-950/50 border border-[#232833] hover:border-red-800 text-xs text-red-300 flex items-center gap-1.5 shrink-0 transition-colors disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Revoke</span>
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      )}
    </div>
  );
};
