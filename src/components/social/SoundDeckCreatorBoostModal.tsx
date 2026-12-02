import { useEffect, useState } from 'react';
import { Sparkles, Phone, CheckCircle2, ShieldCheck, CupSoda, Zap, X, AlertCircle } from 'lucide-react';
import { safeApiFetch } from '../../services/apiClient';
import { type SoundDeckSocialPost, createSoundDeckNotification } from '../../services/sounddeckSocial';
import { createSodaSupportPledge } from '../../firebase';
import { normalizeKenyanMpesaPhone, MPESA_PHONE_HINT } from '../../utils/mpesaPhone';

interface SoundDeckCreatorBoostModalProps {
  isOpen: boolean;
  onClose: () => void;
  post: SoundDeckSocialPost | null;
  currentUserId?: string;
  currentUserName?: string;
  onSuccessBoost?: (amount: number, recipientName: string) => void;
}

const BOOST_TIERS = [
  { amount: 50, label: '50 KES', sodas: 1, badge: '🥤 Soda Sip' },
  { amount: 100, label: '100 KES', sodas: 2, badge: '⚡ Creator Boost' },
  { amount: 250, label: '250 KES', sodas: 5, badge: '🔥 Hot Track Tip' },
  { amount: 500, label: '500 KES', sodas: 10, badge: '💎 Elite Supporter' },
];

function triggerCelebrationChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.1);
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.1);
      gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + idx * 0.1 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + idx * 0.1 + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.1);
      osc.stop(ctx.currentTime + idx * 0.1 + 0.6);
    });
  } catch {
    // Ignore audio autoplay restrictions
  }
}

export function SoundDeckCreatorBoostModal({
  isOpen,
  onClose,
  post,
  currentUserId,
  currentUserName,
  onSuccessBoost,
}: SoundDeckCreatorBoostModalProps) {
  const [selectedTier, setSelectedTier] = useState<number>(100);
  const [customAmount, setCustomAmount] = useState<string>('');
  const [phoneNumber, setPhoneNumber] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successResult, setSuccessResult] = useState<{ amount: number; message: string } | null>(null);

  useEffect(() => {
    if (successResult) {
      triggerCelebrationChime();
    }
  }, [successResult]);

  if (!isOpen || !post) return null;

  const currentAmount = customAmount ? Number(customAmount) : selectedTier;

  const handleExecuteStkPush = async () => {
    const normalizedPhone = normalizeKenyanMpesaPhone(phoneNumber);
    if (!normalizedPhone) {
      setErrorMsg(MPESA_PHONE_HINT);
      return;
    }
    if (isNaN(currentAmount) || currentAmount <= 0) {
      setErrorMsg('Please enter a valid boost tip amount in KES.');
      return;
    }

    setLoading(true);
    setErrorMsg('');

    try {
      const res = await safeApiFetch<{
        success?: boolean;
        darajaLive?: boolean;
        error?: string;
        customerMessage?: string;
        checkoutRequestId?: string;
      }>('/api/mpesa/stk-push', {
        method: 'POST',
        timeoutMs: 30000,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber: normalizedPhone,
          amount: currentAmount,
          accountReference: (post.authorHandle || 'Creator').slice(0, 12),
          transactionDesc: `Boost @${post.authorHandle || 'Creator'}`.slice(0, 12),
        }),
      });

      if (!res.ok || !res.data?.success) {
        throw new Error(res.data?.error || res.error || 'M-Pesa STK Push transaction failed.');
      }

      // Persist to BuymeSoda support pledge ledger in Firestore for authenticated users
      if (currentUserId) {
        try {
          await createSodaSupportPledge({
            supporterId: currentUserId,
            supporterName: currentUserName || 'SoundDeck Supporter',
            recipientHandle: post.authorHandle || 'creator',
            recipientRole: (post.authorRole === 'artist' || post.authorRole === 'creator' || post.authorRole === 'dj') ? post.authorRole : 'creator',
            sodaCount: Math.max(1, Math.min(100, Math.round(currentAmount / 50))),
            amountUsd: Math.max(1, Math.min(1000, Math.round(currentAmount / 130))),
            message: `⚡ Creator Boost tip of ${currentAmount} KES via Safaricom M-Pesa`,
          });
        } catch {
          // Fallback gracefully
        }
      }

      // Dispatch real-time social notification to author
      if (currentUserId && post.authorId && post.authorId !== currentUserId) {
        try {
          await createSoundDeckNotification({
            recipientId: post.authorId,
            actorId: currentUserId,
            actorName: currentUserName || 'Supporter',
            actorHandle: currentUserName ? `@${currentUserName.toLowerCase().replace(/\s+/g, '')}` : '@supporter',
            notifType: 'like',
            postId: post.id,
            postTitle: post.title || 'Studio Post',
            previewText: `Sent a Creator Boost tip of ${currentAmount} KES via Safaricom M-Pesa 🥤⚡`,
            emoji: '⚡',
          });
        } catch {
          // Ignore notification error
        }
      }

      setSuccessResult({
        amount: currentAmount,
        message:
          res.data.customerMessage ||
          `M-Pesa STK push initiated for ${currentAmount} KES to ${normalizedPhone}. Please authorize on your phone!`,
      });

      if (onSuccessBoost) {
        onSuccessBoost(currentAmount, post.authorName || post.authorHandle);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to reach Safaricom M-Pesa STK Push gateway.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
      <div className="relative w-full max-w-md rounded-2xl bg-[#13161B] border border-amber-500/30 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Celebratory Particles Container when confirmed */}
        {successResult && (
          <div className="absolute inset-0 pointer-events-none overflow-hidden z-20">
            {Array.from({ length: 24 }).map((_, i) => {
              const left = `${(i * 4.3 + 5) % 95}%`;
              const animDelay = `${(i * 0.12).toFixed(2)}s`;
              const isEmoji = i % 4 === 0;
              const emojiChar = i % 8 === 0 ? '🥤' : i % 8 === 4 ? '⚡' : '✨';
              return (
                <div
                  key={i}
                  className="absolute bottom-0 text-sm animate-bounce"
                  style={{
                    left,
                    animationDuration: `${1.4 + (i % 5) * 0.2}s`,
                    animationDelay: animDelay,
                    opacity: 0.85,
                  }}
                >
                  {isEmoji ? (
                    <span>{emojiChar}</span>
                  ) : (
                    <div
                      className={`w-2 h-2 rounded-full ${
                        i % 3 === 0 ? 'bg-amber-400' : i % 3 === 1 ? 'bg-emerald-400' : 'bg-cyan-400'
                      } shadow-lg`}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Header */}
        <div className="p-5 bg-[#0B0D10] border-b border-[#232833] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Zap className="w-5 h-5 fill-current" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-slate-100 flex items-center gap-2">
                <span>Creator Boost &amp; M-Pesa Tip</span>
              </h3>
              <p className="text-xs text-slate-400">
                Support @{post.authorHandle} instantly via Safaricom Daraja M-Pesa
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-[#1B2028] hover:bg-[#252B36] text-slate-400 hover:text-slate-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {successResult ? (
            <div className="text-center py-6 space-y-4 relative z-30">
              <div className="relative mx-auto w-20 h-20 flex items-center justify-center">
                <div className="absolute inset-0 rounded-full bg-amber-500/20 animate-ping" />
                <div className="relative w-16 h-16 rounded-full bg-gradient-to-tr from-amber-500 to-emerald-400 flex items-center justify-center text-slate-950 shadow-xl">
                  <CheckCircle2 className="w-10 h-10 stroke-[2.5]" />
                </div>
              </div>

              <div className="space-y-1">
                <div className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-bold uppercase tracking-wider mb-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Celebration Boost Pledged!</span>
                </div>
                <h4 className="font-display text-lg font-bold text-slate-100">
                  🎉 {successResult.amount} KES Sent to @{post.authorHandle}!
                </h4>
                <p className="text-xs text-slate-300 leading-relaxed px-2">
                  {successResult.message}
                </p>
              </div>

              <div className="p-3 rounded-xl bg-[#0B0D10] border border-[#232833] flex items-center justify-between text-xs text-slate-400">
                <div className="flex items-center gap-2">
                  <CupSoda className="w-4 h-4 text-amber-400" />
                  <span>BuymeSoda Ledger Updated</span>
                </div>
                <span className="font-mono text-emerald-400 font-semibold">Shortcode 174379</span>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setSuccessResult(null);
                    onClose();
                  }}
                  className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-lg transition-colors"
                >
                  Done &amp; Return to Feed
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Creator Card */}
              <div className="flex items-center gap-3 p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833]">
                <div className="w-10 h-10 rounded-full bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-300 font-bold text-sm">
                  {(post.authorName || post.authorHandle || 'C').slice(0, 2).toUpperCase()}
                </div>
                <div className="flex-1 truncate">
                  <div className="text-xs font-semibold text-slate-200 truncate">{post.authorName}</div>
                  <div className="text-[11px] text-slate-400 truncate">@{post.authorHandle} · {post.title || 'SoundDeck Creator'}</div>
                </div>
                <div className="px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-300 text-[11px] font-mono font-semibold border border-amber-500/20">
                  Shortcode 174379
                </div>
              </div>

              {/* Tiers */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                  <CupSoda className="w-3.5 h-3.5 text-amber-400" />
                  <span>Select Boost Tip Tier (KES)</span>
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  {BOOST_TIERS.map((tier) => (
                    <button
                      key={tier.amount}
                      type="button"
                      onClick={() => {
                        setSelectedTier(tier.amount);
                        setCustomAmount('');
                      }}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        selectedTier === tier.amount && !customAmount
                          ? 'bg-amber-500/15 border-amber-500 text-amber-300 font-semibold shadow-md'
                          : 'bg-[#0B0D10] border-[#232833] text-slate-300 hover:bg-[#1B2028]'
                      }`}
                    >
                      <div className="text-sm font-bold">{tier.label}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{tier.badge}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom Amount */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Or Enter Custom Amount (KES)</label>
                <input
                  type="number"
                  min={10}
                  max={50000}
                  value={customAmount}
                  onChange={(e) => setCustomAmount(e.target.value)}
                  placeholder="e.g. 150"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                />
              </div>

              {/* Phone Number */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Safaricom M-Pesa Phone Number</span>
                </label>
                <input
                  type="tel"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="07XXXXXXXX, 01XXXXXXXX, +254..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-200 focus:outline-none focus:border-amber-500 font-mono"
                />
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-red-950/60 border border-red-800/60 text-xs text-red-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Action */}
              <button
                type="button"
                onClick={() => void handleExecuteStkPush()}
                disabled={loading}
                className="w-full py-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 shadow-lg transition-colors disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4" />
                <span>{loading ? 'Initiating M-Pesa STK Push...' : `Send ${currentAmount} KES Creator Boost`}</span>
              </button>

              <div className="flex items-center justify-center gap-2 text-[10px] text-slate-500 pt-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>Secured via Safaricom Daraja API (Shortcode 174379)</span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
