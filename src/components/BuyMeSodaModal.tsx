import { useEffect, useMemo, useState } from 'react';
import {
  X,
  CupSoda,
  ExternalLink,
  Heart,
  Smartphone,
  ShieldCheck,
  CheckCircle2,
  Sparkles,
  RefreshCw,
  Clock,
} from 'lucide-react';
import { type User } from 'firebase/auth';
import { createSodaSupportPledge, type CreatorProfile } from '../firebase';
import { safeApiFetch } from '../services/apiClient';
import { normalizeKenyanMpesaPhone, MPESA_PHONE_HINT } from '../utils/mpesaPhone';

export type SupportHubTab = 'buymesoda' | 'mpesa';

interface BuyMeSodaModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  creators: CreatorProfile[];
  initialRecipient?: {
    handle: string;
    name: string;
    role: 'artist' | 'creator' | 'dj' | 'owner';
  };
  initialTab?: SupportHubTab;
  onOpenAuth: () => void;
}

const SODA_TIERS = [
  { count: 1, label: 'Classic Craft Soda', price: 3 },
  { count: 3, label: 'Studio Session Pack', price: 9 },
  { count: 5, label: 'Mastering Crate', price: 15 },
];

const MPESA_TIERS = [
  { kes: 50, sodas: 1, label: '1 Soda Tip' },
  { kes: 150, sodas: 3, label: 'Session Pack' },
  { kes: 350, sodas: 5, label: 'Studio Boost' },
  { kes: 750, sodas: 10, label: 'Owner / Pro Pack' },
];

export function BuyMeSodaModal({
  isOpen,
  onClose,
  user,
  creators,
  initialRecipient,
  initialTab = 'buymesoda',
  onOpenAuth,
}: BuyMeSodaModalProps) {
  const [activeHubTab, setActiveHubTab] = useState<SupportHubTab>(initialTab);
  const [selectedHandle, setSelectedHandle] = useState(
    initialRecipient?.handle || 'sounddeck-owner'
  );
  const [selectedRole, setSelectedRole] = useState<'artist' | 'creator' | 'dj' | 'owner'>(
    initialRecipient?.role || 'owner'
  );
  const [sodaCount, setSodaCount] = useState(1);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // M-Pesa Support Hub state
  const [mpesaAmountKes, setMpesaAmountKes] = useState<number>(150);
  const [mpesaCustomKes, setMpesaCustomKes] = useState<string>('');
  const [mpesaPhone, setMpesaPhone] = useState<string>('');
  const [mpesaNote, setMpesaNote] = useState<string>('');
  const [mpesaSubmitting, setMpesaSubmitting] = useState(false);
  const [mpesaShortcode, setMpesaShortcode] = useState<string>('174379');
  const [mpesaEnvironment, setMpesaEnvironment] = useState<'sandbox' | 'production'>('sandbox');
  const [mpesaReceipt, setMpesaReceipt] = useState<{
    message: string;
    checkoutRequestId?: string;
    amount: number;
    shortcode: string;
    phoneNumber?: string;
    recipientHandle?: string;
    status?: 'pending' | 'confirmed' | 'cancelled' | 'failed';
    mpesaReceiptNumber?: string | null;
    completedAt?: number;
  } | null>(null);
  const [mpesaCheckingStatus, setMpesaCheckingStatus] = useState(false);
  const [mpesaHistory, setMpesaHistory] = useState<
    Array<{
      checkoutRequestId: string;
      phoneNumber: string;
      amount: number;
      recipientHandle: string;
      status: 'pending' | 'confirmed' | 'cancelled' | 'failed';
      mpesaReceiptNumber?: string | null;
      resultDesc?: string;
      createdAt: number;
    }>
  >([]);
  const [mpesaHistoryStats, setMpesaHistoryStats] = useState<{
    confirmedTotalKes: number;
    confirmedCount: number;
    isAdmin: boolean;
  }>({ confirmedTotalKes: 0, confirmedCount: 0, isAdmin: false });
  const [loadingMpesaHistory, setLoadingMpesaHistory] = useState(false);

  const loadMpesaHistory = async () => {
    if (!user) return;
    setLoadingMpesaHistory(true);
    try {
      const res = await safeApiFetch<{
        success?: boolean;
        isAdmin?: boolean;
        confirmedTotalKes?: number;
        confirmedCount?: number;
        transactions?: Array<{
          checkoutRequestId: string;
          phoneNumber: string;
          amount: number;
          recipientHandle: string;
          status: 'pending' | 'confirmed' | 'cancelled' | 'failed';
          mpesaReceiptNumber?: string | null;
          resultDesc?: string;
          createdAt: number;
        }>;
      }>(`/api/mpesa/transactions?handle=${encodeURIComponent(selectedHandle)}`);
      if (res.ok && res.data?.success) {
        setMpesaHistory(Array.isArray(res.data.transactions) ? res.data.transactions : []);
        setMpesaHistoryStats({
          confirmedTotalKes: Number(res.data.confirmedTotalKes) || 0,
          confirmedCount: Number(res.data.confirmedCount) || 0,
          isAdmin: Boolean(res.data.isAdmin),
        });
      }
    } finally {
      setLoadingMpesaHistory(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setActiveHubTab(initialTab);
    setSelectedHandle(initialRecipient?.handle || 'sounddeck-owner');
    setSelectedRole(initialRecipient?.role || 'owner');
    setReceipt(null);
    setMpesaReceipt(null);
    setErrorMsg(null);
  }, [isOpen, initialTab, initialRecipient?.handle, initialRecipient?.role]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void safeApiFetch<{ configured?: boolean; shortcode?: string; environment?: 'sandbox' | 'production' }>(
      '/api/mpesa/status',
      { skipBotShield: true }
    ).then((res) => {
      if (!cancelled && res.ok && res.data) {
        if (res.data.shortcode) setMpesaShortcode(res.data.shortcode);
        if (res.data.environment) setMpesaEnvironment(res.data.environment);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || activeHubTab !== 'mpesa' || !user) return;
    void loadMpesaHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, activeHubTab, user?.uid, selectedHandle]);

  // Automatically fetch and update M-Pesa STK Push payment status until completed
  useEffect(() => {
    const checkoutId = mpesaReceipt?.checkoutRequestId;
    if (!isOpen || activeHubTab !== 'mpesa' || !checkoutId || mpesaReceipt?.status !== 'pending') {
      return;
    }

    let cancelled = false;
    let attempts = 0;
    const maxAttempts = 45;

    const pollStatus = async () => {
      if (cancelled || attempts >= maxAttempts) return;
      attempts += 1;
      setMpesaCheckingStatus(true);
      try {
        const res = await safeApiFetch<{
          success?: boolean;
          stillProcessing?: boolean;
          transaction?: {
            status?: 'pending' | 'confirmed' | 'cancelled' | 'failed';
            resultDesc?: string;
            mpesaReceiptNumber?: string | null;
            phoneNumber?: string;
            amount?: number;
            recipientHandle?: string;
          };
        }>(`/api/mpesa/query/${encodeURIComponent(checkoutId)}`, {
          skipBotShield: true,
          timeoutMs: 20000,
        });

        if (cancelled) return;
        if (res.ok && res.data?.transaction) {
          const tx = res.data.transaction;
          const nextStatus = tx.status || 'pending';
          if (nextStatus !== 'pending') {
            setMpesaReceipt((prev) =>
              prev && prev.checkoutRequestId === checkoutId
                ? {
                    ...prev,
                    status: nextStatus,
                    mpesaReceiptNumber: tx.mpesaReceiptNumber || prev.mpesaReceiptNumber,
                    phoneNumber: tx.phoneNumber || prev.phoneNumber,
                    amount: tx.amount || prev.amount,
                    recipientHandle: tx.recipientHandle || prev.recipientHandle,
                    message:
                      tx.resultDesc ||
                      (nextStatus === 'confirmed'
                        ? 'Your M-Pesa STK Push payment has been confirmed.'
                        : prev.message),
                    completedAt: nextStatus === 'confirmed' ? Date.now() : prev.completedAt,
                  }
                : prev
            );
            if (user) {
              void loadMpesaHistory();
            }
          }
        }
      } finally {
        if (!cancelled) {
          setMpesaCheckingStatus(false);
        }
      }
    };

    const initialTimer = window.setTimeout(() => void pollStatus(), 2500);
    const intervalId = window.setInterval(() => {
      if (attempts < maxAttempts) {
        void pollStatus();
      }
    }, 3500);

    return () => {
      cancelled = true;
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, activeHubTab, mpesaReceipt?.checkoutRequestId, mpesaReceipt?.status, user?.uid]);

  const recipients = useMemo(() => {
    const base = [
      {
        handle: 'sounddeck-owner',
        name: 'Webapp Owner · SoundDeck Studio',
        role: 'owner' as const,
      },
      ...creators
        .filter((c) => c.buyMeSodaHandle && c.buyMeSodaHandle.trim().length > 0)
        .map((c) => ({
          handle: c.buyMeSodaHandle!.trim(),
          name: `${c.displayName} (${c.role})`,
          role: c.role,
        })),
    ];
    if (
      initialRecipient?.handle &&
      !base.some((r) => r.handle === initialRecipient.handle)
    ) {
      base.push({
        handle: initialRecipient.handle,
        name: `${initialRecipient.name} (${initialRecipient.role})`,
        role: initialRecipient.role,
      });
    }
    return base;
  }, [creators, initialRecipient]);

  if (!isOpen) return null;

  const amountUsd = sodaCount * 3;
  const externalBuyMeSodaUrl = `https://www.buymesoda.com/${encodeURIComponent(selectedHandle)}`;
  const effectiveMpesaKes = mpesaCustomKes.trim()
    ? Math.max(1, Math.round(Number(mpesaCustomKes) || 0))
    : mpesaAmountKes;

  const handleRecordSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setReceipt(null);

    if (!user) {
      onOpenAuth();
      return;
    }

    setSubmitting(true);
    try {
      await createSodaSupportPledge({
        supporterId: user.uid,
        supporterName: user.displayName || user.email || 'Studio Member',
        recipientHandle: selectedHandle,
        recipientRole: selectedRole,
        sodaCount,
        amountUsd,
        message,
      });
      setReceipt(
        `Pledged ${sodaCount} soda${sodaCount > 1 ? 's' : ''} ($${amountUsd}) to @${selectedHandle}. Complete your tip directly on BuymeSoda below.`
      );
      setMessage('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save pledge.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMpesaSupportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setMpesaReceipt(null);

    const normalizedPhone = normalizeKenyanMpesaPhone(mpesaPhone);
    if (!normalizedPhone) {
      setErrorMsg(MPESA_PHONE_HINT);
      return;
    }
    if (!Number.isFinite(effectiveMpesaKes) || effectiveMpesaKes < 1) {
      setErrorMsg('Please enter a valid M-Pesa support amount in KES.');
      return;
    }

    setMpesaSubmitting(true);
    try {
      const res = await safeApiFetch<{
        success?: boolean;
        darajaLive?: boolean;
        error?: string;
        customerMessage?: string;
        checkoutRequestId?: string;
        shortcode?: string;
        amount?: number;
        phoneNumber?: string;
      }>('/api/mpesa/stk-push', {
        method: 'POST',
        timeoutMs: 30000,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber: normalizedPhone,
          amount: effectiveMpesaKes,
          accountReference: selectedHandle.slice(0, 12),
          transactionDesc: `Soda @${selectedHandle}`.slice(0, 13),
        }),
      });

      if (!res.ok || !res.data?.success) {
        throw new Error(res.data?.error || res.error || 'Unable to initiate M-Pesa STK Push.');
      }

      if (user?.uid) {
        try {
          await createSodaSupportPledge({
            supporterId: user.uid,
            supporterName: user.displayName || user.email || 'Studio Member',
            recipientHandle: selectedHandle,
            recipientRole: selectedRole,
            sodaCount: Math.max(1, Math.min(100, Math.round(effectiveMpesaKes / 50))),
            amountUsd: Math.max(1, Math.min(1000, Math.round(effectiveMpesaKes / 130))),
            message: mpesaNote.trim()
              ? `[M-Pesa ${effectiveMpesaKes} KES] ${mpesaNote.trim()}`.slice(0, 280)
              : `M-Pesa Support Hub tip (${effectiveMpesaKes} KES via Shortcode ${res.data.shortcode || mpesaShortcode})`,
          });
        } catch {
          // Pledge logging is optional if user is unverified; STK push succeeded
        }
      }

      setMpesaReceipt({
        message:
          res.data.customerMessage ||
          `M-Pesa STK Push sent for ${effectiveMpesaKes} KES to ${normalizedPhone}. Enter your M-Pesa PIN to complete.`,
        checkoutRequestId: res.data.checkoutRequestId,
        amount: res.data.amount || effectiveMpesaKes,
        shortcode: res.data.shortcode || mpesaShortcode,
        phoneNumber: res.data.phoneNumber || normalizedPhone,
        recipientHandle: selectedHandle,
        status: 'pending',
        mpesaReceiptNumber: null,
      });
      setMpesaNote('');
      if (user) {
        void loadMpesaHistory();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach M-Pesa Support Hub.');
    } finally {
      setMpesaSubmitting(false);
    }
  };

  const handleCheckMpesaStatus = async (checkoutRequestId?: string) => {
    if (!checkoutRequestId) return;
    setMpesaCheckingStatus(true);
    try {
      const res = await safeApiFetch<{
        success?: boolean;
        stillProcessing?: boolean;
        transaction?: {
          status?: 'pending' | 'confirmed' | 'cancelled' | 'failed';
          resultDesc?: string;
          mpesaReceiptNumber?: string | null;
          phoneNumber?: string;
          amount?: number;
          recipientHandle?: string;
        };
      }>(`/api/mpesa/query/${encodeURIComponent(checkoutRequestId)}`, {
        skipBotShield: true,
        timeoutMs: 20000,
      });
      if (res.ok && res.data?.transaction) {
        const tx = res.data.transaction;
        const nextStatus = tx.status;
        setMpesaReceipt((prev) =>
          prev
            ? {
                ...prev,
                status: nextStatus || prev.status,
                mpesaReceiptNumber: tx.mpesaReceiptNumber || prev.mpesaReceiptNumber,
                phoneNumber: tx.phoneNumber || prev.phoneNumber,
                amount: tx.amount || prev.amount,
                recipientHandle: tx.recipientHandle || prev.recipientHandle,
                message: tx.resultDesc || prev.message,
                completedAt:
                  nextStatus === 'confirmed' ? prev.completedAt || Date.now() : prev.completedAt,
              }
            : prev
        );
        if (user) {
          void loadMpesaHistory();
        }
      }
    } finally {
      setMpesaCheckingStatus(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="BuymeSoda and M-Pesa Creator and Owner Support"
    >
      <div className="w-full max-w-lg rounded-xl bg-[#13161B] border border-[#232833] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#232833] shrink-0">
          <div className="flex items-center gap-2.5">
            {activeHubTab === 'mpesa' ? (
              <Smartphone className="w-5 h-5 text-emerald-400" />
            ) : (
              <CupSoda className="w-5 h-5 text-amber-400" />
            )}
            <h2 className="font-display text-lg font-semibold text-slate-100">
              {activeHubTab === 'mpesa' ? 'M-Pesa Support Hub' : 'BuymeSoda Support Hub'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#1B2028] transition-colors"
            aria-label="Close Support Hub modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Submenu Switcher inside BuymeSoda Support Hub */}
        <div className="px-6 pt-4 pb-2 bg-[#0B0D10]/70 border-b border-[#232833] shrink-0">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#0B0D10] border border-[#232833]">
            <button
              type="button"
              onClick={() => {
                setActiveHubTab('buymesoda');
                setErrorMsg(null);
              }}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                activeHubTab === 'buymesoda'
                  ? 'bg-amber-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <CupSoda className="w-3.5 h-3.5" />
              <span>BuymeSoda Support Hub</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveHubTab('mpesa');
                setErrorMsg(null);
              }}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                activeHubTab === 'mpesa'
                  ? 'bg-emerald-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>M-Pesa Support Hub</span>
            </button>
          </div>
        </div>

        <div className="overflow-y-auto flex-1">
          {activeHubTab === 'buymesoda' ? (
            <form onSubmit={handleRecordSupport} className="p-6 space-y-5">
              <p className="text-xs text-slate-400 leading-relaxed">
                Fuel independent artists, content creators, DJs, and the SoundDeck Studio webapp owner with BuymeSoda tips.
              </p>

              {errorMsg && (
                <div className="p-3 rounded-lg bg-red-950/50 border border-red-800/60 text-xs text-red-200">
                  {errorMsg}
                </div>
              )}

              {receipt && (
                <div className="p-3 rounded-lg bg-emerald-950/50 border border-emerald-800/60 text-xs text-emerald-200 space-y-2">
                  <p>{receipt}</p>
                  <a
                    href={externalBuyMeSodaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 font-semibold text-amber-400 hover:underline"
                  >
                    <span>Open @{selectedHandle} on BuymeSoda</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Recipient</label>
                <select
                  value={selectedHandle}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedHandle(val);
                    const found = recipients.find((r) => r.handle === val);
                    if (found) setSelectedRole(found.role);
                  }}
                  className="w-full px-3 py-2.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                >
                  {recipients.map((r) => (
                    <option key={r.handle} value={r.handle}>
                      {r.name} (@{r.handle})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Choose Soda Pack</label>
                <div className="grid grid-cols-3 gap-2">
                  {SODA_TIERS.map((tier) => (
                    <button
                      key={tier.count}
                      type="button"
                      onClick={() => setSodaCount(tier.count)}
                      className={`p-3 rounded-lg border text-left transition-colors ${
                        sodaCount === tier.count
                          ? 'bg-amber-500/15 border-amber-500 text-slate-100'
                          : 'bg-[#0B0D10] border-[#232833] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <div className="font-mono text-sm font-bold text-amber-400 tabular-nums">
                        ${tier.price}
                      </div>
                      <div className="text-xs font-medium mt-0.5">
                        {tier.count} Soda{tier.count > 1 ? 's' : ''}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{tier.label}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Shoutout Note (Optional)</label>
                <input
                  type="text"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  maxLength={280}
                  placeholder="Love the new mix and beat pack!"
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-3 pt-1">
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  <Heart className="w-4 h-4" />
                  <span>
                    {user
                      ? submitting
                        ? 'Logging Support...'
                        : `Support ($${amountUsd})`
                      : 'Sign In to Log & Support'}
                  </span>
                </button>
                <a
                  href={externalBuyMeSodaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2.5 px-4 rounded-lg bg-[#1B2028] hover:bg-[#252B36] text-slate-100 text-sm font-medium border border-[#2A313E] flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  <span>Visit BuymeSoda</span>
                  <ExternalLink className="w-4 h-4 text-amber-400" />
                </a>
              </div>
            </form>
          ) : mpesaReceipt?.status === 'confirmed' ? (
            <div className="p-6 space-y-5">
              <div className="text-center space-y-3 pt-2">
                <div className="mx-auto w-16 h-16 rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center text-emerald-400 shadow-lg">
                  <CheckCircle2 className="w-9 h-9" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-display text-xl font-bold text-slate-100">
                    Transaction Success
                  </h3>
                  <p className="text-xs text-emerald-300 leading-relaxed max-w-sm mx-auto">
                    {mpesaReceipt.message || 'Your M-Pesa STK Push payment was completed and confirmed.'}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-[#0B0D10] border border-emerald-500/35 p-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#232833]">
                  <span className="text-slate-400">Amount Paid</span>
                  <span className="font-mono text-base font-bold text-emerald-400 tabular-nums">
                    {mpesaReceipt.amount.toLocaleString()} KES
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Recipient</span>
                  <span className="font-semibold text-slate-100">
                    @{mpesaReceipt.recipientHandle || selectedHandle}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Paybill / Shortcode</span>
                  <span className="font-mono text-slate-200">{mpesaReceipt.shortcode}</span>
                </div>
                {mpesaReceipt.phoneNumber && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Sender Phone</span>
                    <span className="font-mono text-slate-200">{mpesaReceipt.phoneNumber}</span>
                  </div>
                )}
                {mpesaReceipt.mpesaReceiptNumber && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">M-Pesa Receipt #</span>
                    <span className="font-mono font-bold text-emerald-300">
                      {mpesaReceipt.mpesaReceiptNumber}
                    </span>
                  </div>
                )}
                {mpesaReceipt.checkoutRequestId && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400 shrink-0">Checkout Ref</span>
                    <span className="font-mono text-[11px] text-slate-300 truncate max-w-[230px]">
                      {mpesaReceipt.checkoutRequestId}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#232833]">
                  <span className="text-slate-400">Status</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-semibold uppercase text-[10px]">
                    Confirmed
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setMpesaReceipt(null);
                    setErrorMsg(null);
                  }}
                  className="flex-1 py-2.5 px-4 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Send Another Support Tip
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 py-2.5 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition-colors whitespace-nowrap"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleMpesaSupportSubmit} className="p-6 space-y-4">
              <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                <div className="text-xs text-emerald-200 leading-relaxed">
                  Send instant KES support directly via <span className="font-semibold text-emerald-300">Safaricom Daraja M-Pesa STK Push</span>{' '}
                  <span className="text-emerald-300/80">
                    ({mpesaEnvironment === 'production' ? 'Live Production' : 'Sandbox Test Mode'})
                  </span>.
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-[#0B0D10] border border-emerald-500/40 text-emerald-300 text-[11px] font-mono font-semibold shrink-0">
                  Shortcode {mpesaShortcode}
                </span>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-lg bg-red-950/50 border border-red-800/60 text-xs text-red-200">
                  {errorMsg}
                </div>
              )}

              {mpesaReceipt && (
                <div className="p-4 rounded-xl bg-emerald-950/50 border border-emerald-700/60 text-xs text-emerald-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-semibold text-emerald-300">
                      <Clock className="w-4 h-4 shrink-0 text-amber-300" />
                      <span>
                        {mpesaReceipt.status === 'cancelled'
                          ? `M-Pesa Payment Cancelled (${mpesaReceipt.amount} KES)`
                          : mpesaReceipt.status === 'failed'
                          ? `M-Pesa Payment Not Completed (${mpesaReceipt.amount} KES)`
                          : `Awaiting M-Pesa PIN (${mpesaReceipt.amount} KES)`}
                      </span>
                    </div>
                    {mpesaReceipt.checkoutRequestId && (
                      <button
                        type="button"
                        disabled={mpesaCheckingStatus}
                        onClick={() => void handleCheckMpesaStatus(mpesaReceipt.checkoutRequestId)}
                        className="px-2.5 py-1 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-emerald-500/40 text-[11px] font-semibold text-emerald-300 inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${mpesaCheckingStatus ? 'animate-spin' : ''}`} />
                        <span>{mpesaCheckingStatus ? 'Checking...' : 'Check Status'}</span>
                      </button>
                    )}
                  </div>
                  <p className="text-slate-200 leading-relaxed">{mpesaReceipt.message}</p>
                  {mpesaReceipt.status === 'pending' && (
                    <div className="text-[11px] text-amber-300/90">
                      Checking payment confirmation automatically every few seconds...
                    </div>
                  )}
                  {mpesaReceipt.checkoutRequestId && (
                    <div className="text-[11px] font-mono text-emerald-300/80 break-all">
                      Ref: {mpesaReceipt.checkoutRequestId} · Paybill {mpesaReceipt.shortcode}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Creator / Owner Recipient</label>
                <select
                  value={selectedHandle}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedHandle(val);
                    const found = recipients.find((r) => r.handle === val);
                    if (found) setSelectedRole(found.role);
                  }}
                  className="w-full px-3 py-2.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                >
                  {recipients.map((r) => (
                    <option key={r.handle} value={r.handle}>
                      {r.name} (@{r.handle})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Choose M-Pesa Support Tier (KES)</label>
                <div className="grid grid-cols-2 gap-2">
                  {MPESA_TIERS.map((tier) => (
                    <button
                      key={tier.kes}
                      type="button"
                      onClick={() => {
                        setMpesaAmountKes(tier.kes);
                        setMpesaCustomKes('');
                      }}
                      className={`p-2.5 rounded-lg border text-left transition-colors ${
                        !mpesaCustomKes && mpesaAmountKes === tier.kes
                          ? 'bg-emerald-500/15 border-emerald-500 text-slate-100'
                          : 'bg-[#0B0D10] border-[#232833] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <div className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                        {tier.kes} KES
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{tier.label}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5">Custom Amount (KES)</label>
                  <input
                    type="number"
                    min={10}
                    max={150000}
                    value={mpesaCustomKes}
                    onChange={(e) => setMpesaCustomKes(e.target.value)}
                    placeholder="e.g. 200"
                    className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-sm text-slate-100 focus:outline-none focus:border-emerald-500 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5">Safaricom M-Pesa Phone</label>
                  <input
                    type="tel"
                    value={mpesaPhone}
                    onChange={(e) => setMpesaPhone(e.target.value)}
                    placeholder="07XXXXXXXX, 01XXXXXXXX, +254..."
                    className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-sm text-slate-100 focus:outline-none focus:border-emerald-500 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Shoutout Note (Optional)</label>
                <input
                  type="text"
                  value={mpesaNote}
                  onChange={(e) => setMpesaNote(e.target.value)}
                  maxLength={200}
                  placeholder="Supporting the creator and SoundDeck Studio!"
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <button
                type="submit"
                disabled={mpesaSubmitting}
                className="w-full py-3 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4" />
                <span>
                  {mpesaSubmitting
                    ? 'Sending M-Pesa STK Push...'
                    : `Send ${effectiveMpesaKes} KES via M-Pesa`}
                </span>
              </button>

              <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>
                  Safaricom Daraja STK Push · Shortcode {mpesaShortcode} ({mpesaEnvironment})
                </span>
              </div>

              {user && (
                <div className="pt-3 border-t border-[#232833] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-slate-200">
                        {mpesaHistoryStats.isAdmin
                          ? 'Receiver Ledger · Incoming M-Pesa Payments'
                          : 'Your M-Pesa Activity'}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Confirmed: {mpesaHistoryStats.confirmedTotalKes.toLocaleString()} KES ({mpesaHistoryStats.confirmedCount})
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={loadingMpesaHistory}
                      onClick={() => void loadMpesaHistory()}
                      className="px-2.5 py-1 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-[11px] text-slate-300 inline-flex items-center gap-1"
                    >
                      <RefreshCw className={`w-3 h-3 ${loadingMpesaHistory ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>
                  </div>

                  {mpesaHistory.length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      No M-Pesa STK requests recorded in this session yet.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                      {mpesaHistory.slice(0, 8).map((tx) => (
                        <div
                          key={tx.checkoutRequestId}
                          className="p-2.5 rounded-lg bg-[#0B0D10] border border-[#232833] flex items-center justify-between gap-2 text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-200 truncate">
                              {tx.amount} KES → @{tx.recipientHandle}
                            </div>
                            <div className="text-slate-500 font-mono truncate">
                              {tx.phoneNumber}
                              {tx.mpesaReceiptNumber ? ` · ${tx.mpesaReceiptNumber}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className={`px-2 py-0.5 rounded font-semibold uppercase text-[10px] ${
                                tx.status === 'confirmed'
                                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                  : tx.status === 'pending'
                                  ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                                  : 'bg-red-500/15 text-red-300 border border-red-500/30'
                              }`}
                            >
                              {tx.status}
                            </span>
                            {tx.status === 'pending' && (
                              <button
                                type="button"
                                onClick={() => void handleCheckMpesaStatus(tx.checkoutRequestId)}
                                className="px-1.5 py-0.5 rounded bg-[#1B2028] text-slate-300 hover:text-white text-[10px]"
                              >
                                Verify
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
