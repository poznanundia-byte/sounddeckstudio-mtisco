import { useState, useRef, useEffect, useMemo } from 'react';
import {
  X,
  Mail,
  Phone,
  Clock,
  ShieldCheck,
  ShieldAlert,
  UserCheck,
  Copy,
  Check,
  ExternalLink,
  ChevronDown,
  Search,
  RefreshCw,
  CheckCircle2,
  KeyRound,
  Globe2,
  Lock,
  Trash2,
  Eye,
  EyeOff,
  LogIn,
  UserPlus,
  Download,
  Upload,
  Camera,
  MapPin,
  Link2,
  Sparkles,
  Compass,
  Music2,
  Image as ImageIcon,
  Fingerprint,
  Smartphone,
} from 'lucide-react';
import {
  type MultiFactorResolver,
  type User,
} from 'firebase/auth';
import {
  signInWithGooglePopup,
  signInWithGoogleRedirectFallback,
  registerWithEmail,
  loginWithEmail,
  sendPasswordReset,
  clearPhoneRecaptcha,
  setupRecaptcha,
  sendSmsCode,
  verifySmsCode,
  linkPhoneToCurrentUser,
  startPhoneMfaEnrollment,
  extractMultiFactorResolver,
  getEnrolledMfaFactors,
  upsertCreatorProfile,
  upsertPrivateInfo,
  reloadCurrentUser,
  logoutUser,
  recordUserAuthEvent,
  subscribeUserPasskeys,
  type CreatorProfile,
  type CreatorPrivateInfo,
  type CreatorRole,
  type ProfileCoverTheme,
  type UserPasskeySummary,
  type PasskeySessionInfo,
} from '../firebase';
import { MonthlyBrandIcon } from './MonthlyBrandIcon';
import {
  GLOBAL_COUNTRY_DIAL_CODES,
  findCountryByDialCode,
  normalizeGlobalPhone,
  fetchVerificationCapabilities,
  verifyServerOtpCode,
  dispatchEmailVerificationCode,
  dispatchMfaSignInSms,
  verifyMfaSignInSms,
  completePhoneMfaEnrollment,
  removePhoneMfaFactor,
  verifyRecaptchaAction,
  type CountryDialCode,
  type VerificationCapabilities,
  type VerificationChallengeState,
  type VerificationPurpose,
} from '../services/universalVerification';
import {
  createInteractiveSecurityChallenge,
  generateAdaptiveShieldProof,
  getMaskedRecaptchaSiteKey,
  preloadRecaptchaScript,
  type HumanChallengePrompt,
  type RecaptchaExecutionResult,
} from '../services/recaptchaSecurity';
import {
  copyTextSafely,
  getShareableAppUrl,
  getStudioHostname,
  getStudioOrigin,
  resolvePublicAsset,
} from '../assets/studioAssets';
import { safeApiFetch } from '../services/apiClient';
import {
  isWebAuthnSupported,
  isWebAuthnIframeBlockedError,
  executeWebAuthnRegistration,
  executeWebAuthnAssertion,
  type ServerWebAuthnCreateOptions,
  type ServerWebAuthnGetOptions,
} from '../utils/webauthn';
import firebaseConfig from '../../firebase-applet-config.json';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  passkeySession?: PasskeySessionInfo | null;
  onPasskeySessionChange?: (session: PasskeySessionInfo | null) => void;
  profile: CreatorProfile | null;
  privateInfo?: CreatorPrivateInfo | null;
  onProfileSaved: () => void;
  onOpenTutorial?: () => void;
}

type AuthTab = 'passkey' | 'email' | 'google' | 'phone';

const COVER_THEMES: Record<
  ProfileCoverTheme,
  { label: string; gradient: string; swatch: string; ring: string }
> = {
  amber: {
    label: 'Sunset Gold',
    gradient: 'from-amber-500/40 via-orange-600/25 to-[#13161B]',
    swatch: 'bg-amber-500',
    ring: 'ring-amber-400',
  },
  violet: {
    label: 'Neon Studio',
    gradient: 'from-purple-600/45 via-fuchsia-500/25 to-[#13161B]',
    swatch: 'bg-purple-500',
    ring: 'ring-purple-400',
  },
  emerald: {
    label: 'Bass Mint',
    gradient: 'from-emerald-500/40 via-teal-600/25 to-[#13161B]',
    swatch: 'bg-emerald-500',
    ring: 'ring-emerald-400',
  },
  crimson: {
    label: 'Stage Red',
    gradient: 'from-rose-600/40 via-red-600/25 to-[#13161B]',
    swatch: 'bg-rose-500',
    ring: 'ring-rose-400',
  },
  midnight: {
    label: 'Midnight Vinyl',
    gradient: 'from-sky-500/35 via-indigo-700/25 to-[#13161B]',
    swatch: 'bg-sky-500',
    ring: 'ring-sky-400',
  },
};

const SUGGESTED_GENRES = [
  'Afrobeats',
  'Amapiano',
  'House',
  'Trap',
  'Gengetone',
  'Benga',
  'Drill',
  'Gospel',
  'Lo-Fi',
  'Dancehall',
  'R&B',
  'Hip-Hop',
];

const PENDING_PROFILE_STORAGE_KEY = 'sounddeck_pending_social_profile_v1';

async function compressAvatarFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  return await new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const size = 160;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Image canvas unavailable.'));
        return;
      }
      const minSide = Math.min(img.width, img.height);
      const sx = (img.width - minSide) / 2;
      const sy = (img.height - minSide) / 2;
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
      resolve(canvas.toDataURL('image/jpeg', 0.78));
    };
    img.onerror = () => reject(new Error('Invalid image file.'));
    img.src = dataUrl;
  });
}

function evaluatePasswordStrength(pwd: string): {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  barColor: string;
  textColor: string;
} {
  if (!pwd) {
    return { score: 0, label: 'Enter 6+ characters', barColor: 'bg-slate-700', textColor: 'text-slate-500' };
  }
  let score = 0;
  if (pwd.length >= 6) score++;
  if (pwd.length >= 10) score++;
  if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score++;
  if (/\d/.test(pwd) || /[^A-Za-z0-9]/.test(pwd)) score++;

  const clamped = Math.max(1, Math.min(4, score)) as 1 | 2 | 3 | 4;
  if (clamped === 1) {
    return { score: 1, label: 'Weak · Add uppercase & numbers', barColor: 'bg-red-500', textColor: 'text-red-400' };
  }
  if (clamped === 2) {
    return { score: 2, label: 'Fair · Longer password recommended', barColor: 'bg-amber-500', textColor: 'text-amber-400' };
  }
  if (clamped === 3) {
    return { score: 3, label: 'Good · Strong studio security', barColor: 'bg-emerald-500', textColor: 'text-emerald-400' };
  }
  return { score: 4, label: 'Strong · Maximum protection', barColor: 'bg-emerald-400', textColor: 'text-emerald-300' };
}

interface GlobalPhoneFieldProps {
  selectedCountry: CountryDialCode;
  rawPhoneInput: string;
  onSelectCountry: (country: CountryDialCode) => void;
  onChangePhoneInput: (value: string) => void;
  onSendCode: () => void;
  sending: boolean;
  cooldownSec: number;
  disabled?: boolean;
  sendLabel?: string;
}

function GlobalPhoneField({
  selectedCountry,
  rawPhoneInput,
  onSelectCountry,
  onChangePhoneInput,
  onSendCode,
  sending,
  cooldownSec,
  disabled,
  sendLabel = 'Send Code',
}: GlobalPhoneFieldProps) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!dropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [dropdownOpen]);

  const filteredCountries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return GLOBAL_COUNTRY_DIAL_CODES;
    return GLOBAL_COUNTRY_DIAL_CODES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.dialCode.includes(q) ||
        c.dialCode.slice(1).includes(q) ||
        c.iso.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const parsed = useMemo(
    () => normalizeGlobalPhone(rawPhoneInput, selectedCountry),
    [rawPhoneInput, selectedCountry]
  );

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs text-slate-400 flex items-center gap-1.5">
          <Globe2 className="w-3.5 h-3.5 text-amber-400" />
          <span>Global Phone Number (E.164 · All World Codes)</span>
        </label>
        <span className="text-[11px] font-mono text-slate-500">
          {selectedCountry.iso} ({selectedCountry.dialCode})
        </span>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex flex-1 min-w-0" ref={dropdownRef}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setDropdownOpen((o) => !o)}
            className="min-h-[42px] px-2.5 py-2 rounded-l-lg bg-[#161A22] hover:bg-[#1E2430] border border-r-0 border-[#232833] text-xs text-slate-100 flex items-center gap-1.5 shrink-0 transition-colors"
            aria-label="Select country dial code"
          >
            <span className="text-base leading-none">{selectedCountry.flag}</span>
            <span className="font-mono font-semibold text-amber-300">{selectedCountry.dialCode}</span>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          </button>

          <input
            type="tel"
            disabled={disabled}
            value={rawPhoneInput}
            onChange={(e) => {
              const val = e.target.value;
              const check = normalizeGlobalPhone(val, selectedCountry);
              if (
                (val.trim().startsWith('+') || val.trim().startsWith('00')) &&
                check.country.iso !== selectedCountry.iso
              ) {
                onSelectCountry(check.country);
                onChangePhoneInput(check.nationalNumber);
              } else {
                onChangePhoneInput(val);
              }
            }}
            placeholder={selectedCountry.example || '142590695'}
            className="flex-1 min-w-0 min-h-[42px] px-3 py-2 rounded-r-lg bg-[#0B0D10] border border-[#232833] text-sm text-slate-100 font-mono focus:outline-none focus:border-amber-500"
          />

          {dropdownOpen && (
            <div className="absolute left-0 top-full mt-1.5 z-50 w-72 rounded-xl bg-[#13161B] border border-[#2A313E] shadow-2xl overflow-hidden">
              <div className="p-2 border-b border-[#232833] flex items-center gap-2 bg-[#0B0D10]">
                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  type="text"
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search country, ISO, or +254..."
                  className="w-full bg-transparent text-xs text-slate-100 focus:outline-none placeholder:text-slate-500"
                />
              </div>
              <div className="max-h-56 overflow-y-auto divide-y divide-[#1D222B]">
                {filteredCountries.length === 0 ? (
                  <div className="px-3 py-4 text-xs text-slate-500 text-center">
                    No matching country code
                  </div>
                ) : (
                  filteredCountries.map((country) => {
                    const isSelected = country.iso === selectedCountry.iso;
                    return (
                      <button
                        key={`${country.iso}-${country.dialCode}`}
                        type="button"
                        onClick={() => {
                          onSelectCountry(country);
                          setDropdownOpen(false);
                          setSearchQuery('');
                        }}
                        className={`w-full px-3 py-2.5 text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                          isSelected
                            ? 'bg-amber-500/15 text-amber-200'
                            : 'text-slate-200 hover:bg-[#1B2028]'
                        }`}
                      >
                        <span className="flex items-center gap-2 truncate">
                          <span className="text-sm">{country.flag}</span>
                          <span className="truncate">{country.name}</span>
                        </span>
                        <span className="font-mono text-amber-400 shrink-0">{country.dialCode}</span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onSendCode}
          disabled={disabled || sending || cooldownSec > 0 || !parsed.isValid}
          className="min-h-[42px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50 transition-colors"
        >
          <Phone className="w-3.5 h-3.5" />
          <span>
            {sending ? 'Sending...' : cooldownSec > 0 ? `Resend (${cooldownSec}s)` : sendLabel}
          </span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        {rawPhoneInput.trim() ? (
          parsed.isValid ? (
            <span className="text-emerald-400 font-mono flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" />
              <span>E.164 Validated: {parsed.e164}</span>
            </span>
          ) : (
            <span className="text-amber-400">{parsed.error}</span>
          )
        ) : (
          <span className="text-slate-500">
            Format: {selectedCountry.dialCode}
            {selectedCountry.example || '712345678'} (or paste any +country number)
          </span>
        )}
      </div>
    </div>
  );
}

interface SmsVerificationProps {
  selectedCountry: CountryDialCode;
  rawPhoneInput: string;
  onSelectCountry: (country: CountryDialCode) => void;
  onChangePhoneInput: (value: string) => void;
  cooldownSec: number;
  onStartCooldown: (seconds: number) => void;
  verifiedPhoneBadge?: string | null;
  onClearMessages: () => void;
  onStatus: (message: string) => void;
  onError: (err: unknown) => void;
  onVerifiedUser: (verifiedUser: User, verifiedPhone: string) => Promise<void>;
}

export function SmsVerification({
  selectedCountry,
  rawPhoneInput,
  onSelectCountry,
  onChangePhoneInput,
  cooldownSec,
  onStartCooldown,
  verifiedPhoneBadge,
  onClearMessages,
  onStatus,
  onError,
  onVerifiedUser,
}: SmsVerificationProps) {
  const [otpCode, setOtpCode] = useState('');
  const [sendingSms, setSendingSms] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [sentToNumber, setSentToNumber] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number>(cooldownSec || 0);
  const lastAttemptedCodeRef = useRef<string>('');

  const parsed = useMemo(
    () => normalizeGlobalPhone(rawPhoneInput, selectedCountry),
    [rawPhoneInput, selectedCountry]
  );

  // Sync external cooldown changes into local countdown state
  useEffect(() => {
    if (cooldownSec > countdown) {
      setCountdown(cooldownSec);
    }
  }, [cooldownSec, countdown]);

  // 60-second countdown timer interval to prevent spam and manage carrier costs
  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setInterval(() => {
      setCountdown((prev) => {
        const next = prev <= 1 ? 0 : prev - 1;
        if (next === 0 && cooldownSec > 0) {
          onStartCooldown(0);
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [countdown, cooldownSec, onStartCooldown]);

  const effectiveCooldown = Math.max(cooldownSec, countdown);

  const handleSendSmsClick = async () => {
    if (!parsed.isValid) {
      onError(new Error(parsed.error || 'Enter a valid global phone number (e.g. +254142590695).'));
      return;
    }
    onClearMessages();
    setSendingSms(true);
    setSentToNumber(null);
    try {
      await sendSmsCode(parsed.e164);
      setSentToNumber(parsed.e164);
      setCountdown(60);
      onStartCooldown(60);
      onStatus(
        `SMS Verification Code Sent to ${parsed.e164} (${selectedCountry.name})! Check your phone SMS inbox and enter the 6-digit OTP code below (resend locked for 60s).`
      );
    } catch (err) {
      clearPhoneRecaptcha();
      onError(err);
    } finally {
      setSendingSms(false);
    }
  };

  const triggerVerification = async (targetCode: string) => {
    const cleanOtp = targetCode.trim().replace(/\D/g, '').slice(0, 6);
    if (cleanOtp.length < 6 || verifyingOtp || sendingSms) {
      return;
    }
    onClearMessages();
    setVerifyingOtp(true);
    try {
      const verifiedUser = await verifySmsCode(cleanOtp);
      const confirmedNumber = verifiedUser.phoneNumber || sentToNumber || parsed.e164;
      setOtpCode('');
      setSentToNumber(null);
      lastAttemptedCodeRef.current = '';
      await onVerifiedUser(verifiedUser, confirmedNumber);
    } catch (err) {
      lastAttemptedCodeRef.current = '';
      onError(err);
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleVerifyOtpClick = () => {
    const cleanOtp = otpCode.trim().replace(/\D/g, '').slice(0, 6);
    if (cleanOtp.length < 6) {
      onError(new Error('Enter the 6-digit OTP verification code sent to your phone.'));
      return;
    }
    void triggerVerification(cleanOtp);
  };

  // Listen for changes to the OTP input field and automatically trigger verifySmsCode as soon as all 6 digits are entered
  useEffect(() => {
    const digitsOnly = otpCode.replace(/\D/g, '').slice(0, 6);
    if (digitsOnly.length < 6) {
      lastAttemptedCodeRef.current = '';
      return;
    }
    if (digitsOnly.length === 6 && digitsOnly !== lastAttemptedCodeRef.current && !verifyingOtp && !sendingSms) {
      lastAttemptedCodeRef.current = digitsOnly;
      void triggerVerification(digitsOnly);
    }
  }, [otpCode, verifyingOtp, sendingSms]);

  return (
    <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
          <Smartphone className="w-4 h-4 text-amber-400 shrink-0" />
          <span>SMS Verification</span>
        </div>
        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300">
          Firebase Phone Auth
        </span>
      </div>

      <GlobalPhoneField
        selectedCountry={selectedCountry}
        rawPhoneInput={rawPhoneInput}
        onSelectCountry={onSelectCountry}
        onChangePhoneInput={onChangePhoneInput}
        onSendCode={handleSendSmsClick}
        sending={sendingSms}
        cooldownSec={effectiveCooldown}
        disabled={verifyingOtp}
        sendLabel="Send SMS Code"
      />

      {effectiveCooldown > 0 && (
        <div className="flex items-center gap-1.5 text-[11px] text-amber-400 font-mono">
          <Clock className="w-3.5 h-3.5 shrink-0 animate-pulse text-amber-400" />
          <span>Resend SMS code locked for {effectiveCooldown}s to manage costs &amp; prevent spam</span>
        </div>
      )}

      <p className="text-[11px] text-slate-400 leading-relaxed">
        Enter your mobile number (e.g.{' '}
        <span className="font-mono text-amber-300">+254142590695</span>) and tap{' '}
        <span className="text-slate-200 font-medium">Send SMS Code</span> to receive your
        verification code directly via Firebase invisible reCAPTCHA.
      </p>

      {sentToNumber && (
        <div className="p-2.5 rounded-lg bg-amber-950/35 border border-amber-500/40 text-xs text-amber-200 flex items-center gap-2">
          <Phone className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>Code dispatched to {sentToNumber}. Enter the 6-digit OTP below (auto-verifies on 6th digit).</span>
        </div>
      )}

      {verifiedPhoneBadge && (
        <div className="p-2.5 rounded-lg bg-emerald-950/40 border border-emerald-700/50 text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Verified Number Ready: {verifiedPhoneBadge}</span>
        </div>
      )}

      <div className="space-y-1.5 pt-1 border-t border-[#1A1F28]">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <label htmlFor="sms-otp-input">One-Time Verification Code (OTP)</label>
          {otpCode.length > 0 && (
            <span className="font-mono text-[11px] text-amber-300">
              {otpCode.length}/6 digits
            </span>
          )}
        </div>
        <div className="flex gap-2">
          <input
            id="sms-otp-input"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={otpCode}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
              setOtpCode(digits);
              if (digits.length === 6 && digits !== lastAttemptedCodeRef.current && !verifyingOtp && !sendingSms) {
                lastAttemptedCodeRef.current = digits;
                void triggerVerification(digits);
              }
            }}
            placeholder="6-digit OTP code"
            maxLength={6}
            disabled={verifyingOtp || sendingSms}
            className="flex-1 min-h-[42px] px-3 py-2 rounded-lg bg-[#13161B] border border-[#232833] text-sm text-slate-100 font-mono tracking-widest focus:outline-none focus:border-amber-500 disabled:opacity-50"
          />
          <button
            type="button"
            onClick={handleVerifyOtpClick}
            disabled={verifyingOtp || sendingSms || otpCode.trim().replace(/\D/g, '').length < 6}
            className="min-h-[42px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold whitespace-nowrap disabled:opacity-50 transition-colors flex items-center gap-1.5"
          >
            {verifyingOtp ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Verifying...</span>
              </>
            ) : (
              <span>Verify SMS</span>
            )}
          </button>
        </div>
        <p className="text-[10px] text-slate-500">
          Tip: Supports OS/browser autofill &amp; automatically submits upon entering all 6 digits.
        </p>
      </div>

      {/* Firebase Invisible reCAPTCHA container required by RecaptchaVerifier */}
      <div id="recaptcha-container" />
    </div>
  );
}

export function AuthModal({
  isOpen,
  onClose,
  user,
  passkeySession = null,
  onPasskeySessionChange,
  profile,
  privateInfo,
  onProfileSaved,
  onOpenTutorial,
}: AuthModalProps) {
  const [authTab, setAuthTab] = useState<AuthTab>('passkey');
  const [role, setRole] = useState<CreatorRole>(profile?.role || 'artist');
  const [displayName, setDisplayName] = useState(profile?.displayName || user?.displayName || '');
  const [buyMeSodaHandle, setBuyMeSodaHandle] = useState(profile?.buyMeSodaHandle || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatarUrl || user?.photoURL || '');
  const [coverTheme, setCoverTheme] = useState<ProfileCoverTheme>(profile?.coverTheme || 'amber');
  const [location, setLocation] = useState(profile?.location || '');
  const [website, setWebsite] = useState(profile?.website || '');
  const [genres, setGenres] = useState<string[]>(profile?.genres || []);
  const [customGenreInput, setCustomGenreInput] = useState('');
  const [instagramHandle, setInstagramHandle] = useState(
    profile?.instagramHandle || privateInfo?.instagramHandle || ''
  );
  const [tiktokHandle, setTiktokHandle] = useState(
    profile?.tiktokHandle || privateInfo?.tiktokHandle || ''
  );
  const [youtubeChannel, setYoutubeChannel] = useState(
    profile?.youtubeChannel || privateInfo?.youtubeChannel || ''
  );
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [capabilities, setCapabilities] = useState<VerificationCapabilities | null>(null);

  // Global Phone + Firebase SMS MFA state
  const [phoneCountry, setPhoneCountry] = useState<CountryDialCode>(() =>
    findCountryByDialCode(privateInfo?.phoneCountryCode || '+254')
  );
  const [rawPhoneInput, setRawPhoneInput] = useState('');
  const [phoneOtpCode, setPhoneOtpCode] = useState('');
  const [phoneChallenge, setPhoneChallenge] = useState<VerificationChallengeState | null>(null);
  const [phoneCooldown, setPhoneCooldown] = useState(0);
  const [pendingVerifiedPhone, setPendingVerifiedPhone] = useState<string | null>(null);
  const [enrollPhoneAsMfa, setEnrollPhoneAsMfa] = useState(false);

  // Firebase Sign-In Multi-Factor Challenge Resolver state
  const [mfaResolver, setMfaResolver] = useState<MultiFactorResolver | null>(null);
  const [mfaVerificationId, setMfaVerificationId] = useState<string | null>(null);
  const [mfaSignInCode, setMfaSignInCode] = useState('');

  // Email + Resend/SendGrid OTP + Password Strength + Passkey-First Recovery state
  const [emailMode, setEmailMode] = useState<'register' | 'signin'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetModeOpen, setResetModeOpen] = useState(false);
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [emailChallenge, setEmailChallenge] = useState<VerificationChallengeState | null>(null);
  const [emailCooldown, setEmailCooldown] = useState(0);
  const [emailCodeVerifiedFor, setEmailCodeVerifiedFor] = useState<string | null>(null);
  const [emailProofToken, setEmailProofToken] = useState<string | null>(null);

  // WebAuthn FIDO2 Passkey & Hardened Recovery state
  const [passkeysLoading, setPasskeysLoading] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [enrolledPasskeys, setEnrolledPasskeys] = useState<UserPasskeySummary[]>([]);
  const [, setPasskeyRpId] = useState('');
  const [newPasskeyLabel, setNewPasskeyLabel] = useState('My Device Passkey');
  const [passkeyIframeBlocked, setPasskeyIframeBlocked] = useState(false);
  const [passkeyLockoutSec, setPasskeyLockoutSec] = useState(0);
  const [recoveryStep, setRecoveryStep] = useState<'options' | 'otp_fallback' | 'passkey_verified' | 'sent'>('options');
  const [recoveryHasPasskey, setRecoveryHasPasskey] = useState(false);
  const [recoveryChallenge, setRecoveryChallenge] = useState<ServerWebAuthnGetOptions | null>(null);
  const [recoveryProofToken, setRecoveryProofToken] = useState<string | null>(null);
  const [recoveryPolicyNote, setRecoveryPolicyNote] = useState<string>(
    'Static security questions are permanently disabled to prevent guessing and social-engineering takeovers.'
  );
  const [recoveryChecking, setRecoveryChecking] = useState(false);

  // Adaptive Human Security Challenge & Google reCAPTCHA v3 state
  const [recaptchaStatus, setRecaptchaStatus] = useState<
    RecaptchaExecutionResult['status'] | 'loading'
  >('loading');
  const [humanChallenge, setHumanChallenge] = useState<HumanChallengePrompt | null>(null);
  const [humanChallengeAnswer, setHumanChallengeAnswer] = useState('');
  const [humanChallengeVerified, setHumanChallengeVerified] = useState(false);
  const [humanVerificationScore, setHumanVerificationScore] = useState<number | null>(null);
  const [isVerifyingHuman, setIsVerifyingHuman] = useState(false);
  const [botTrapWebsite, setBotTrapWebsite] = useState('');
  const [showDomainTools, setShowDomainTools] = useState(false);
  const [showRedirectFallback, setShowRedirectFallback] = useState(false);

  const recaptchaContainerRef = useRef<HTMLDivElement | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [copiedHost, setCopiedHost] = useState(false);
  const [copiedPublicLink, setCopiedPublicLink] = useState(false);
  const [copiedChallenge, setCopiedChallenge] = useState<string | null>(null);

  const currentStudioOrigin = getStudioOrigin();
  const currentStudioHost = getStudioHostname();
  const webAuthnReady = isWebAuthnSupported();
  const standalonePasskeyUrl = getShareableAppUrl() || currentStudioOrigin;
  const activeSignedInAccount = Boolean(user || passkeySession);

  const cleanupRecaptcha = () => {
    clearPhoneRecaptcha();
    if (recaptchaContainerRef.current) {
      recaptchaContainerRef.current.innerHTML = '';
    }
  };

  const handleTriggerVerifyHuman = async (actionName = 'verify_if_human') => {
    setIsVerifyingHuman(true);
    setErrorMsg(null);
    try {
      const res = await verifyRecaptchaAction(actionName);
      setRecaptchaStatus(res.status);
      if (typeof res.score === 'number') {
        setHumanVerificationScore(res.score);
      }
      if (res.status === 'verified' || res.serverVerified) {
        setHumanChallengeVerified(true);
        setHumanChallenge(null);
        setStatusMsg(
          typeof res.score === 'number'
            ? `Google reCAPTCHA v3 verified: Human session confirmed (Score: ${res.score}). Bots blocked.`
            : 'Google reCAPTCHA v3 verified: Human session confirmed. Bots blocked.'
        );
      } else {
        setHumanChallenge(createInteractiveSecurityChallenge());
        setHumanChallengeAnswer('');
      }
    } catch {
      setHumanChallenge(createInteractiveSecurityChallenge());
      setHumanChallengeAnswer('');
    } finally {
      setIsVerifyingHuman(false);
    }
  };

  useEffect(() => {
    if (!isOpen) {
      clearPhoneRecaptcha();
      return;
    }
    fetchVerificationCapabilities().then(setCapabilities);
    setRecaptchaStatus('loading');
    preloadRecaptchaScript().then(() => {
      verifyRecaptchaAction('auth_modal_open')
        .then((res) => {
          setRecaptchaStatus(res.status);
          if (typeof res.score === 'number') {
            setHumanVerificationScore(res.score);
          }
          if (res.status === 'verified' || res.serverVerified) {
            setHumanChallengeVerified(true);
          }
        })
        .catch(() => setRecaptchaStatus('shield_active'));
    });
  }, [isOpen]);

  useEffect(() => {
    clearPhoneRecaptcha();
  }, [authTab, activeSignedInAccount]);

  useEffect(() => {
    return () => {
      clearPhoneRecaptcha();
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    if (profile) {
      setRole(profile.role);
      setDisplayName(profile.displayName || user?.displayName || '');
      setBuyMeSodaHandle(profile.buyMeSodaHandle || '');
      setBio(profile.bio || '');
      setAvatarUrl(profile.avatarUrl || user?.photoURL || '');
      setCoverTheme(profile.coverTheme || 'amber');
      setLocation(profile.location || '');
      setWebsite(profile.website || '');
      setGenres(Array.isArray(profile.genres) ? profile.genres : []);
      setInstagramHandle(profile.instagramHandle || privateInfo?.instagramHandle || '');
      setTiktokHandle(profile.tiktokHandle || privateInfo?.tiktokHandle || '');
      setYoutubeChannel(profile.youtubeChannel || privateInfo?.youtubeChannel || '');
    } else if (!user) {
      try {
        const draftRaw = localStorage.getItem(PENDING_PROFILE_STORAGE_KEY);
        if (draftRaw) {
          const draft = JSON.parse(draftRaw) as Partial<CreatorProfile>;
          if (draft.role) setRole(draft.role);
          if (draft.displayName) setDisplayName(draft.displayName);
          if (draft.buyMeSodaHandle) setBuyMeSodaHandle(draft.buyMeSodaHandle);
          if (draft.bio) setBio(draft.bio);
          if (draft.avatarUrl) setAvatarUrl(draft.avatarUrl);
          if (draft.coverTheme) setCoverTheme(draft.coverTheme);
          if (draft.location) setLocation(draft.location);
          if (draft.website) setWebsite(draft.website);
          if (Array.isArray(draft.genres)) setGenres(draft.genres);
          if (draft.instagramHandle) setInstagramHandle(draft.instagramHandle);
          if (draft.tiktokHandle) setTiktokHandle(draft.tiktokHandle);
          if (draft.youtubeChannel) setYoutubeChannel(draft.youtubeChannel);
        }
      } catch {
        // ignore storage errors
      }
    } else if (user?.displayName) {
      setDisplayName(user.displayName);
      if (user.photoURL && !avatarUrl) setAvatarUrl(user.photoURL);
    }

    if (privateInfo) {
      if (!profile?.instagramHandle && privateInfo.instagramHandle) {
        setInstagramHandle(privateInfo.instagramHandle);
      }
      if (!profile?.tiktokHandle && privateInfo.tiktokHandle) {
        setTiktokHandle(privateInfo.tiktokHandle);
      }
      if (!profile?.youtubeChannel && privateInfo.youtubeChannel) {
        setYoutubeChannel(privateInfo.youtubeChannel);
      }
    }

    const storedPhone = user?.phoneNumber || privateInfo?.phone || '';
    if (storedPhone) {
      const parsed = normalizeGlobalPhone(
        storedPhone,
        findCountryByDialCode(privateInfo?.phoneCountryCode || '+254')
      );
      setPhoneCountry(parsed.country);
      setRawPhoneInput(parsed.nationalNumber);
    }

    const storedEmail = user?.email || privateInfo?.email || '';
    if (storedEmail && !email) {
      setEmail(storedEmail);
    }
  }, [isOpen, profile, privateInfo, user]);

  // Persist pending social profile draft locally when not yet signed in
  useEffect(() => {
    if (!isOpen || user) return;
    try {
      localStorage.setItem(
        PENDING_PROFILE_STORAGE_KEY,
        JSON.stringify({
          role,
          displayName,
          buyMeSodaHandle,
          bio,
          avatarUrl,
          coverTheme,
          location,
          website,
          genres,
          instagramHandle,
          tiktokHandle,
          youtubeChannel,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [
    isOpen,
    user,
    role,
    displayName,
    buyMeSodaHandle,
    bio,
    avatarUrl,
    coverTheme,
    location,
    website,
    genres,
    instagramHandle,
    tiktokHandle,
    youtubeChannel,
  ]);

  useEffect(() => {
    if (phoneCooldown <= 0) return;
    const t = window.setInterval(() => {
      setPhoneCooldown((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [phoneCooldown]);

  useEffect(() => {
    if (emailCooldown <= 0) return;
    const t = window.setInterval(() => {
      setEmailCooldown((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [emailCooldown]);

  useEffect(() => {
    if (passkeyLockoutSec <= 0) return;
    const t = window.setInterval(() => {
      setPasskeyLockoutSec((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [passkeyLockoutSec]);

  const loadUserPasskeyStatus = async (sessionOverride?: PasskeySessionInfo | null) => {
    setPasskeysLoading(true);
    try {
      const headers: Record<string, string> = {};
      const activeSession = sessionOverride !== undefined ? sessionOverride : passkeySession;
      if (activeSession?.token) {
        headers['X-Passkey-Session'] = activeSession.token;
      }
      const res = await safeApiFetch<{
        ok?: boolean;
        authenticated?: boolean;
        rpId?: string;
        passkeys?: UserPasskeySummary[];
        passkeySession?: { uid: string } | null;
      }>('/api/auth/passkey/status', { headers });

      if (res.ok && res.data) {
        if (res.data.rpId) setPasskeyRpId(res.data.rpId);
        if (Array.isArray(res.data.passkeys)) {
          setEnrolledPasskeys(res.data.passkeys);
        }
        if (activeSession && !res.data.passkeySession) {
          onPasskeySessionChange?.(null);
        }
      }
    } finally {
      setPasskeysLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    void loadUserPasskeyStatus();
    if (!user?.uid) return;
    try {
      const unsub = subscribeUserPasskeys(user.uid, (items) => {
        setEnrolledPasskeys((prev) => (items.length > 0 || prev.length === 0 ? items : prev));
      });
      return () => unsub();
    } catch {
      return undefined;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, user?.uid, passkeySession?.uid]);

  if (!isOpen) return null;

  const enrolledMfaFactors = getEnrolledMfaFactors(user);
  const parsedPhone = normalizeGlobalPhone(rawPhoneInput, phoneCountry);
  const activeEmailTarget = (user?.email || email).trim().toLowerCase();
  const isEmailVerified = Boolean(
    user?.emailVerified ||
      privateInfo?.emailVerified ||
      (activeEmailTarget && emailCodeVerifiedFor === activeEmailTarget)
  );
  const isPhoneVerified = Boolean(
    user?.phoneNumber ||
      privateInfo?.phoneVerified ||
      (parsedPhone.isValid && pendingVerifiedPhone === parsedPhone.e164)
  );
  const verifiedPhoneDisplay =
    user?.phoneNumber || (privateInfo?.phoneVerified ? privateInfo.phone : pendingVerifiedPhone);

  const passwordStrength = evaluatePasswordStrength(password);

  const formatAuthError = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err);

    // Unwrap JSON-serialized Firestore diagnostic error so users never see raw JSON dumps
    if (raw.startsWith('{') && raw.includes('"operationType"')) {
      try {
        const parsed = JSON.parse(raw) as { error?: string; operationType?: string };
        const inner = parsed.error || '';
        if (inner.toLowerCase().includes('permission')) {
          return 'Account authenticated, but cloud profile sync needs permission refresh. Your profile was saved locally.';
        }
        return inner || 'Cloud profile sync encountered a temporary connection issue.';
      } catch {
        // continue
      }
    }

    if (raw.includes('auth/email-already-in-use')) {
      return 'An account with this email already exists. Switch to Sign In or use Forgot Password.';
    }
    if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password')) {
      return 'Email or password is incorrect. Double-check your credentials or reset your password.';
    }
    if (raw.includes('auth/user-not-found')) {
      return 'No studio account exists for that email yet. Switch to Create Account to register.';
    }
    if (raw.includes('auth/weak-password')) {
      return 'Password is too weak. Use at least 6 characters with letters and numbers.';
    }
    if (raw.includes('auth/invalid-email')) {
      return 'Please enter a valid email address (e.g. artist@studio.com).';
    }
    if (raw.includes('auth/missing-password')) {
      return 'Please enter your password before submitting.';
    }
    if (raw.includes('auth/too-many-requests')) {
      return 'Too many attempts from this device. Wait a short moment or complete the Human Security Check below.';
    }
    if (raw.includes('auth/network-request-failed')) {
      return 'Network connection interrupted. Check your internet connection and retry.';
    }
    if (raw.includes('auth/account-exists-with-different-credential')) {
      return 'This email is already linked with another sign-in method (such as Google or Email/Password). Sign in with that method first.';
    }
    if (raw.includes('auth/operation-not-allowed')) {
      return 'Phone or provider sign-in is not enabled yet in Firebase Console (Authentication > Sign-in method).';
    }
    if (raw.includes('auth/billing-not-enabled')) {
      return 'Live SMS sending requires Firebase Blaze billing enabled on this project in Firebase Console.';
    }
    if (raw.includes('auth/captcha-check-failed') || raw.includes('auth/missing-client-identifier')) {
      return `reCAPTCHA check failed for "${currentStudioHost}". Ensure "${currentStudioHost}" is listed in Firebase Console > Authentication > Settings > Authorized domains.`;
    }
    if (raw.includes('auth/quota-exceeded')) {
      return 'Firebase Phone SMS quota reached temporarily. Retry shortly or check SMS quota in Firebase Console.';
    }
    if (raw.includes('auth/credential-already-in-use')) {
      return 'This phone number is already linked to another account. Sign out and sign in with Phone SMS directly.';
    }
    if (raw.includes('auth/requires-recent-login')) {
      return 'Please sign in again before linking or changing your phone number.';
    }
    if (raw.includes('auth/unauthorized-domain')) {
      return `Domain "${currentStudioHost}" is not yet listed in Firebase Authorized Domains. Add "${currentStudioHost}" in Firebase Console > Authentication > Settings > Authorized domains to enable live SMS & OAuth.`;
    }
    if (raw.includes('auth/popup-closed-by-user') || raw.includes('auth/cancelled-popup-request')) {
      setShowRedirectFallback(true);
      return 'Sign-in popup was closed before completing. You can retry or use Redirect Sign-In below.';
    }
    if (raw.includes('auth/popup-blocked')) {
      setShowRedirectFallback(true);
      return 'Sign-in popup was blocked by your browser. Tap "Use Redirect Sign-In" below to sign in without popups.';
    }
    if (
      raw.includes('auth/operation-not-supported-in-this-environment') ||
      raw.includes('auth/web-storage-unsupported') ||
      raw.includes('auth/internal-error')
    ) {
      setShowRedirectFallback(true);
      return 'This browser restricts popup cookies/storage for Google Sign-In. Tap "Use Redirect Sign-In" below or sign in with Email & Password (works with zero third-party cookies).';
    }
    if (raw.includes('auth/invalid-phone-number')) {
      return 'Please enter a valid international phone number including country code (e.g. +254142590695).';
    }
    if (raw.includes('auth/invalid-verification-code')) {
      return 'The 6-digit verification code did not match. Double-check the code or request a new one.';
    }
    if (raw.includes('auth/code-expired')) {
      return 'That verification code has expired. Tap Send SMS Code to receive a fresh code.';
    }
    if (raw.includes('auth/unverified-email')) {
      return 'Verify your email address first before enrolling SMS Multi-Factor Authentication.';
    }
    return raw;
  };

  const buildSocialProfileData = (fallbackName: string) => ({
    displayName: displayName.trim() || fallbackName || 'Studio Creator',
    role,
    buyMeSodaHandle,
    bio,
    avatarUrl,
    coverTheme,
    location,
    website,
    genres,
    instagramHandle,
    tiktokHandle,
    youtubeChannel,
  });

  /**
   * Syncs creator profile + private metadata to Firestore without crashing Auth sign-up/sign-in
   * if Firestore is offline or temporarily unavailable.
   */
  const syncProfileSafely = async (
    uid: string,
    profileData: {
      displayName: string;
      role: CreatorRole;
      buyMeSodaHandle?: string;
      bio?: string;
      avatarUrl?: string;
      coverTheme?: ProfileCoverTheme;
      location?: string;
      website?: string;
      genres?: string[];
      instagramHandle?: string;
      tiktokHandle?: string;
      youtubeChannel?: string;
    },
    privateData?: Partial<Omit<CreatorPrivateInfo, 'uid'>>
  ): Promise<boolean> => {
    try {
      await upsertCreatorProfile(uid, profileData);
      const mergedPrivate: Partial<Omit<CreatorPrivateInfo, 'uid'>> = {
        ...(privateData || {}),
        ...(profileData.instagramHandle !== undefined
          ? { instagramHandle: profileData.instagramHandle }
          : {}),
        ...(profileData.tiktokHandle !== undefined ? { tiktokHandle: profileData.tiktokHandle } : {}),
        ...(profileData.youtubeChannel !== undefined
          ? { youtubeChannel: profileData.youtubeChannel }
          : {}),
      };
      if (Object.keys(mergedPrivate).length > 0) {
        await upsertPrivateInfo(uid, mergedPrivate);
      }
      try {
        localStorage.removeItem(PENDING_PROFILE_STORAGE_KEY);
      } catch {
        // ignore
      }
      return true;
    } catch (syncErr) {
      console.warn('Profile cloud sync deferred to local backup:', syncErr);
      return false;
    }
  };

  const handleMfaRequiredError = async (err: unknown): Promise<boolean> => {
    const resolver = extractMultiFactorResolver(err);
    if (!resolver) return false;
    setMfaResolver(resolver);
    setMfaSignInCode('');
    try {
      const verId = await dispatchMfaSignInSms({
        resolver,
        hintIndex: 0,
        recaptchaContainerId: 'recaptcha-container',
        cleanupRecaptcha,
      });
      setMfaVerificationId(verId);
      setStatusMsg(
        '2FA SMS verification code sent to your enrolled phone. Enter the 6-digit code to finish signing in.'
      );
    } catch (smsErr) {
      setErrorMsg(formatAuthError(smsErr));
    }
    return true;
  };

  const handleCompleteMfaSignIn = async () => {
    if (!mfaResolver || !mfaVerificationId || mfaSignInCode.trim().length < 6) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const sec = await verifyRecaptchaAction('mfa_verify_sms');
      setRecaptchaStatus(sec.status);
      const signedInUser = await verifyMfaSignInSms({
        resolver: mfaResolver,
        verificationId: mfaVerificationId,
        smsCode: mfaSignInCode.trim(),
      });
      await syncProfileSafely(
        signedInUser.uid,
        buildSocialProfileData(signedInUser.displayName || 'Studio Creator'),
        {
          email: signedInUser.email || '',
          emailVerified: Boolean(signedInUser.emailVerified),
          mfaEnrolled: true,
        }
      );
      setMfaResolver(null);
      setMfaVerificationId(null);
      setMfaSignInCode('');
      void recordUserAuthEvent(signedInUser, {
        forceIncrement: true,
        eventKind: 'login',
        role,
        displayName: displayName.trim() || signedInUser.displayName || undefined,
      });
      onProfileSaved();
      setStatusMsg('Multi-factor verification succeeded and you are signed in.');
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setNoticeMsg(null);
    try {
      const sec = await verifyRecaptchaAction('google_signin');
      setRecaptchaStatus(sec.status);
      const signedInUser = await signInWithGooglePopup();
      const nameToUse = displayName.trim() || signedInUser.displayName || 'Studio Creator';
      const synced = await syncProfileSafely(
        signedInUser.uid,
        buildSocialProfileData(nameToUse),
        {
          email: signedInUser.email || '',
          emailVerified: Boolean(signedInUser.emailVerified),
          mfaEnrolled: getEnrolledMfaFactors(signedInUser).length > 0,
          ...(pendingVerifiedPhone
            ? {
                phone: pendingVerifiedPhone,
                phoneCountryCode: phoneCountry.dialCode,
                phoneVerified: true,
              }
            : {}),
        }
      );
      void recordUserAuthEvent(signedInUser, {
        forceIncrement: true,
        eventKind: 'login',
        role,
        displayName: nameToUse,
      });
      onProfileSaved();
      setStatusMsg(
        synced
          ? 'Signed in with Google and studio profile synced.'
          : 'Signed in with Google! Profile saved locally (cloud sync will retry automatically).'
      );
    } catch (err) {
      if (!(await handleMfaRequiredError(err))) {
        setErrorMsg(formatAuthError(err));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleRedirect = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const sec = await verifyRecaptchaAction('google_redirect_signin');
      setRecaptchaStatus(sec.status);
      await signInWithGoogleRedirectFallback();
    } catch (err) {
      setErrorMsg(formatAuthError(err));
      setLoading(false);
    }
  };

  const handleSendPhoneCode = async (useMfaEnroll = false) => {
    if (!parsedPhone.isValid) {
      setErrorMsg(parsedPhone.error || 'Enter a valid global phone number (e.g. +254142590695).');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setNoticeMsg(null);
    setPhoneChallenge(null);
    setEnrollPhoneAsMfa(useMfaEnroll);

    const purpose: VerificationPurpose = useMfaEnroll
      ? 'mfa_stepup'
      : user
      ? 'profile_verify'
      : 'registration';

    try {
      if (user && useMfaEnroll) {
        cleanupRecaptcha();
        const verifier = setupRecaptcha('recaptcha-container');
        const mfaVerificationId = await startPhoneMfaEnrollment(user, parsedPhone.e164, verifier);
        setPhoneChallenge({
          mode: 'firebase',
          target: parsedPhone.e164,
          purpose: 'mfa_stepup',
          mfaVerificationId,
        });
        setPhoneCooldown(60);
        setStatusMsg(
          `Firebase 2FA SMS verification code sent to ${parsedPhone.e164} (${phoneCountry.name}). Enter the 6-digit code below.`
        );
        return;
      }

      if (user) {
        cleanupRecaptcha();
        const verifier = setupRecaptcha('recaptcha-container');
        const confirmation = await linkPhoneToCurrentUser(user, parsedPhone.e164, verifier);
        setPhoneChallenge({
          mode: 'firebase',
          target: parsedPhone.e164,
          purpose,
          firebaseConfirmation: confirmation,
        });
        setPhoneCooldown(60);
        setStatusMsg(
          `SMS verification code sent to ${parsedPhone.e164} (${phoneCountry.name})! Enter the 6-digit code sent to your phone below.`
        );
        return;
      }

      const confirmation = await sendSmsCode(parsedPhone.e164);
      setPhoneChallenge({
        mode: 'firebase',
        target: parsedPhone.e164,
        purpose: 'registration',
        firebaseConfirmation: confirmation,
      });
      setPhoneCooldown(60);
      setStatusMsg(
        `SMS Verification Code Sent to ${parsedPhone.e164} (${phoneCountry.name})! Check your phone SMS inbox and enter the 6-digit code below.`
      );
    } catch (err) {
      cleanupRecaptcha();
      setErrorMsg(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyPhoneCode = async () => {
    const cleanCode = phoneOtpCode.trim().replace(/\s+/g, '');
    if (!phoneChallenge || !cleanCode) {
      setErrorMsg('Send and enter the 6-digit phone verification code first.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setNoticeMsg(null);

    try {
      if (user && phoneChallenge.mode === 'firebase' && phoneChallenge.mfaVerificationId) {
        await completePhoneMfaEnrollment({
          user,
          verificationId: phoneChallenge.mfaVerificationId,
          smsCode: cleanCode,
          label: `${phoneCountry.name} (${phoneChallenge.target})`,
        });
        await syncProfileSafely(
          user.uid,
          buildSocialProfileData(user.displayName || 'Studio Creator'),
          {
            phone: phoneChallenge.target,
            phoneCountryCode: phoneCountry.dialCode,
            phoneVerified: true,
            mfaEnrolled: true,
          }
        );
        setPendingVerifiedPhone(phoneChallenge.target);
        setPhoneChallenge(null);
        setPhoneOtpCode('');
        setEnrollPhoneAsMfa(false);
        onProfileSaved();
        setStatusMsg(`2FA SMS enrolled and ${phoneChallenge.target} verified via Firebase Auth!`);
        return;
      }

      if (phoneChallenge.mode === 'firebase') {
        const verifiedUser = !user
          ? await verifySmsCode(cleanCode)
          : (await phoneChallenge.firebaseConfirmation!.confirm(cleanCode)).user;
        const verifiedNumber = verifiedUser.phoneNumber || phoneChallenge.target;
        const nameToUse = displayName.trim() || verifiedUser.displayName || 'Phone Creator';
        await syncProfileSafely(
          verifiedUser.uid,
          buildSocialProfileData(nameToUse),
          {
            phone: verifiedNumber,
            phoneCountryCode: phoneCountry.dialCode,
            phoneVerified: true,
            mfaEnrolled: getEnrolledMfaFactors(verifiedUser).length > 0,
          }
        );
        setPendingVerifiedPhone(verifiedNumber);
        setPhoneChallenge(null);
        setPhoneOtpCode('');
        void recordUserAuthEvent(verifiedUser, {
          forceIncrement: true,
          eventKind: 'login',
          role,
          displayName: nameToUse,
        });
        onProfileSaved();
        setStatusMsg(`Phone ${verifiedNumber} verified and signed in via Firebase Auth SMS!`);
        return;
      }

      const verified = await verifyServerOtpCode({
        channel: 'phone',
        target: phoneChallenge.target,
        code: cleanCode,
        purpose: phoneChallenge.purpose,
        challengeId: phoneChallenge.challengeId,
      });

      setPendingVerifiedPhone(verified.target);
      setPhoneChallenge(null);
      setPhoneOtpCode('');

      if (user) {
        await syncProfileSafely(
          user.uid,
          buildSocialProfileData(user.displayName || 'Studio Creator'),
          {
            phone: verified.target,
            phoneCountryCode: phoneCountry.dialCode,
            phoneVerified: true,
          }
        );
        onProfileSaved();
        setStatusMsg(`Global phone number ${verified.target} verified and saved to your studio profile.`);
      } else {
        setStatusMsg(
          `Phone number ${verified.target} verified! Finish sign-in with Email or Google to bind this number to your studio account.`
        );
      }
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleUnenrollMfaFactor = async (factorUid: string) => {
    if (!user) return;
    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await removePhoneMfaFactor(user, factorUid);
      const remaining = getEnrolledMfaFactors(user);
      await syncProfileSafely(
        user.uid,
        buildSocialProfileData(user.displayName || 'Studio Creator'),
        {
          mfaEnrolled: remaining.length > 0,
        }
      );
      onProfileSaved();
      setStatusMsg('Removed 2FA phone factor from your account.');
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSendEmailCode = async () => {
    const targetEmail = (user?.email || email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(targetEmail)) {
      setErrorMsg('Please enter a valid email address first.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setNoticeMsg(null);

    const purpose: VerificationPurpose = user
      ? 'profile_verify'
      : emailMode === 'signin'
      ? 'signin'
      : 'registration';

    try {
      const result = await dispatchEmailVerificationCode({
        email: targetEmail,
        purpose,
        user,
      });
      setEmailChallenge(result.challenge);
      setEmailCooldown(25);
      setStatusMsg(result.statusMessage);
      if (result.challenge.gatewayWarning) {
        setNoticeMsg(result.challenge.gatewayWarning);
      }
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmailCode = async () => {
    const cleanCode = emailOtpCode.trim().replace(/\s+/g, '');
    if (!emailChallenge || !cleanCode) {
      setErrorMsg('Send and enter the 6-digit email verification code first.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const verified = await verifyServerOtpCode({
        channel: 'email',
        target: emailChallenge.target,
        code: cleanCode,
        purpose: emailChallenge.purpose,
        challengeId: emailChallenge.challengeId,
      });

      setEmailCodeVerifiedFor(verified.target);
      setEmailProofToken(verified.proofToken);
      setEmailChallenge(null);
      setEmailOtpCode('');

      if (user) {
        await syncProfileSafely(
          user.uid,
          buildSocialProfileData(user.displayName || 'Studio Creator'),
          {
            email: user.email || verified.target,
            emailVerified: true,
          }
        );
        onProfileSaved();
        setStatusMsg(`Email ${verified.target} verified via cryptographic 6-digit code!`);
      } else {
        setStatusMsg(
          `Email ${verified.target} verified! Enter your password below to complete ${
            emailMode === 'register' ? 'registration' : 'sign-in'
          }.`
        );
      }
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleRefreshFirebaseEmailStatus = async () => {
    if (!user) return;
    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const refreshed = await reloadCurrentUser(user);
      if (refreshed.emailVerified) {
        await syncProfileSafely(
          refreshed.uid,
          buildSocialProfileData(refreshed.displayName || 'Studio Creator'),
          {
            email: refreshed.email || '',
            emailVerified: true,
          }
        );
        onProfileSaved();
        setStatusMsg('Firebase confirmed your email verification link!');
      } else {
        setStatusMsg(
          'Firebase link confirmation still pending. You can verify immediately using a 6-digit email code above.'
        );
      }
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleEnrollUserPasskey = async () => {
    if (!webAuthnReady) {
      setErrorMsg('This browser does not support WebAuthn Passkeys. Try Chrome, Edge, Safari, or Firefox.');
      return;
    }
    const cleanEmail = (user?.email || passkeySession?.email || email).trim().toLowerCase();
    const verifiedProof = cleanEmail && emailCodeVerifiedFor === cleanEmail ? emailProofToken : null;
    if (!user && !passkeySession && !verifiedProof) {
      setErrorMsg('Verify your email with a 6-digit code (or sign in first) before enrolling a new Passkey.');
      return;
    }

    setPasskeyBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setNoticeMsg(null);
    setPasskeyIframeBlocked(false);

    try {
      await verifyRecaptchaAction('passkey_enroll');
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (passkeySession?.token) {
        headers['X-Passkey-Session'] = passkeySession.token;
      }

      const optRes = await safeApiFetch<ServerWebAuthnCreateOptions & { error?: string }>(
        '/api/auth/passkey/register/options',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            email: cleanEmail || undefined,
            emailProofToken: verifiedProof || undefined,
            displayName: displayName.trim() || user?.displayName || undefined,
            role,
          }),
        }
      );

      if (!optRes.ok || !optRes.data?.challenge) {
        throw new Error(optRes.error || 'Could not start Passkey enrollment.');
      }

      const labelToUse =
        newPasskeyLabel.trim() ||
        (cleanEmail ? `Passkey (${cleanEmail})` : 'Studio Device Passkey');
      const registrationPayload = await executeWebAuthnRegistration(optRes.data, labelToUse);

      const verifyRes = await safeApiFetch<{
        ok?: boolean;
        credentialId?: string;
        label?: string;
        passkeySessionToken?: string;
        session?: Omit<PasskeySessionInfo, 'token'>;
        error?: string;
      }>('/api/auth/passkey/register/verify', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...registrationPayload,
          email: cleanEmail || undefined,
          emailProofToken: verifiedProof || undefined,
          displayName: displayName.trim() || user?.displayName || undefined,
          role,
        }),
      });

      if (!verifyRes.ok || !verifyRes.data?.ok || !verifyRes.data.passkeySessionToken || !verifyRes.data.session) {
        throw new Error(verifyRes.error || 'Passkey enrollment verification failed.');
      }

      const nextSession: PasskeySessionInfo = {
        ...verifyRes.data.session,
        token: verifyRes.data.passkeySessionToken,
      };
      onPasskeySessionChange?.(nextSession);
      setStatusMsg(
        `Passkey "${verifyRes.data.label || labelToUse}" registered and bound to ${nextSession.email}! Passwordless sign-in is now enabled.`
      );
      await loadUserPasskeyStatus(nextSession);
    } catch (err) {
      if (isWebAuthnIframeBlockedError(err)) {
        setPasskeyIframeBlocked(true);
        setErrorMsg(
          'Your browser blocked WebAuthn Passkeys inside the embedded preview frame. Use "Open Studio in Full Tab for Passkey" below.'
        );
      } else {
        setErrorMsg(formatAuthError(err));
      }
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handlePasskeyPasswordlessSignIn = async () => {
    if (!webAuthnReady) {
      setErrorMsg('This browser does not support WebAuthn Passkeys.');
      return;
    }
    if (passkeyLockoutSec > 0) {
      setErrorMsg(`Security cooldown active. Wait ${passkeyLockoutSec}s before trying again.`);
      return;
    }

    setPasskeyBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setNoticeMsg(null);
    setPasskeyIframeBlocked(false);

    const hintEmail = email.trim().toLowerCase();

    try {
      await verifyRecaptchaAction('passkey_signin');
      const optRes = await safeApiFetch<
        ServerWebAuthnGetOptions & {
          locked?: boolean;
          retryAfterSec?: number;
          error?: string;
        }
      >('/api/auth/passkey/login/options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: hintEmail || undefined,
          purpose: 'login',
        }),
      });

      if (!optRes.ok || !optRes.data?.challenge) {
        if (optRes.data?.locked && optRes.data.retryAfterSec) {
          setPasskeyLockoutSec(optRes.data.retryAfterSec);
        }
        throw new Error(optRes.error || 'Could not start Passwordless Passkey login.');
      }

      const assertionPayload = await executeWebAuthnAssertion(optRes.data);
      const verifyRes = await safeApiFetch<{
        ok?: boolean;
        passkeySessionToken?: string;
        session?: Omit<PasskeySessionInfo, 'token'>;
        locked?: boolean;
        retryAfterSec?: number;
        error?: string;
      }>('/api/auth/passkey/login/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...assertionPayload,
          email: hintEmail || undefined,
          purpose: 'login',
        }),
      });

      if (!verifyRes.ok || !verifyRes.data?.ok || !verifyRes.data.passkeySessionToken || !verifyRes.data.session) {
        if (verifyRes.data?.locked && verifyRes.data.retryAfterSec) {
          setPasskeyLockoutSec(verifyRes.data.retryAfterSec);
        }
        throw new Error(verifyRes.error || 'Passkey verification did not succeed.');
      }

      const nextSession: PasskeySessionInfo = {
        ...verifyRes.data.session,
        token: verifyRes.data.passkeySessionToken,
      };
      onPasskeySessionChange?.(nextSession);
      setEmail(nextSession.email);
      setStatusMsg(
        `Signed in passwordlessly with Passkey "${nextSession.label}" as ${nextSession.email}!`
      );
      await loadUserPasskeyStatus(nextSession);
    } catch (err) {
      if (isWebAuthnIframeBlockedError(err)) {
        setPasskeyIframeBlocked(true);
        setErrorMsg(
          'Your browser blocked WebAuthn Passkeys inside the embedded preview frame. Click "Open Studio in Full Tab for Passkey" below.'
        );
      } else {
        setErrorMsg(formatAuthError(err));
      }
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleRevokeUserPasskey = async (credentialId: string) => {
    setPasskeyBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (passkeySession?.token) {
        headers['X-Passkey-Session'] = passkeySession.token;
      }
      const res = await safeApiFetch<{ ok?: boolean; error?: string }>('/api/auth/passkey/revoke', {
        method: 'POST',
        headers,
        body: JSON.stringify({ credentialId }),
      });
      if (!res.ok || !res.data?.ok) {
        throw new Error(res.error || 'Could not remove Passkey.');
      }
      if (passkeySession?.credentialId === credentialId) {
        onPasskeySessionChange?.(null);
      }
      setStatusMsg('Passkey credential revoked and removed from your account.');
      await loadUserPasskeyStatus();
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleInspectRecoveryOptions = async (emailOverride?: string) => {
    const cleanEmail = (emailOverride ?? email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setErrorMsg('Enter your registered email address first to start Passkey-prioritized recovery.');
      return;
    }

    setRecoveryChecking(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await verifyRecaptchaAction('recovery_options');
      const res = await safeApiFetch<{
        ok?: boolean;
        hasEnrolledPasskey?: boolean;
        securityQuestionPolicy?: string;
        passkeyChallenge?: ServerWebAuthnGetOptions;
        locked?: boolean;
        retryAfterSec?: number;
        error?: string;
      }>('/api/auth/recovery/options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });

      if (!res.ok || !res.data?.ok) {
        if (res.data?.locked && res.data.retryAfterSec) {
          setPasskeyLockoutSec(res.data.retryAfterSec);
        }
        throw new Error(res.error || 'Unable to inspect account recovery options.');
      }

      setRecoveryHasPasskey(Boolean(res.data.hasEnrolledPasskey));
      setRecoveryChallenge(res.data.passkeyChallenge || null);
      if (res.data.securityQuestionPolicy) {
        setRecoveryPolicyNote(res.data.securityQuestionPolicy);
      }
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setRecoveryChecking(false);
    }
  };

  const handleOpenForgotPassword = () => {
    setResetModeOpen(true);
    setRecoveryStep('options');
    setRecoveryProofToken(null);
    setErrorMsg(null);
    setStatusMsg(null);
    const cleanEmail = email.trim().toLowerCase();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      void handleInspectRecoveryOptions(cleanEmail);
    }
  };

  const handleRecoveryVerifyPasskey = async () => {
    if (!webAuthnReady) {
      setErrorMsg('This browser does not support WebAuthn Passkeys. Use Priority 2 Email OTP recovery below.');
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    setPasskeyBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setPasskeyIframeBlocked(false);

    try {
      let opts = recoveryChallenge;
      if (!opts) {
        const optRes = await safeApiFetch<ServerWebAuthnGetOptions & { error?: string }>(
          '/api/auth/passkey/login/options',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: cleanEmail || undefined,
              purpose: 'recovery',
            }),
          }
        );
        if (!optRes.ok || !optRes.data?.challenge) {
          throw new Error(optRes.error || 'Unable to start Passkey recovery challenge.');
        }
        opts = optRes.data;
      }

      const assertionPayload = await executeWebAuthnAssertion(opts);
      const verifyRes = await safeApiFetch<{
        ok?: boolean;
        recoveryProofToken?: string;
        passkeySessionToken?: string;
        session?: Omit<PasskeySessionInfo, 'token'>;
        locked?: boolean;
        retryAfterSec?: number;
        error?: string;
      }>('/api/auth/passkey/login/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...assertionPayload,
          email: cleanEmail || undefined,
          purpose: 'recovery',
        }),
      });

      if (!verifyRes.ok || !verifyRes.data?.ok || !verifyRes.data.recoveryProofToken || !verifyRes.data.passkeySessionToken || !verifyRes.data.session) {
        if (verifyRes.data?.locked && verifyRes.data.retryAfterSec) {
          setPasskeyLockoutSec(verifyRes.data.retryAfterSec);
        }
        throw new Error(verifyRes.error || 'Passkey verification failed.');
      }

      const nextSession: PasskeySessionInfo = {
        ...verifyRes.data.session,
        token: verifyRes.data.passkeySessionToken,
      };
      onPasskeySessionChange?.(nextSession);
      setEmail(nextSession.email);
      setRecoveryProofToken(verifyRes.data.recoveryProofToken);
      setRecoveryChallenge(null);
      setRecoveryStep('passkey_verified');
      setStatusMsg(
        `Passkey verified for ${nextSession.email}! Passwordless session is active — you can enter Studio immediately or dispatch a Firebase password reset link.`
      );
    } catch (err) {
      if (isWebAuthnIframeBlockedError(err)) {
        setPasskeyIframeBlocked(true);
        setErrorMsg(
          'Your browser blocked WebAuthn Passkeys inside the embedded preview frame. Open the full tab or use Priority 2 Email OTP recovery.'
        );
      } else {
        setErrorMsg(formatAuthError(err));
      }
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleSendPasswordReset = async (viaMethod: 'passkey' | 'otp') => {
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setErrorMsg('Enter your registered email address first.');
      return;
    }
    if (viaMethod === 'passkey' && !recoveryProofToken) {
      setErrorMsg('Complete Passkey verification first.');
      return;
    }
    if (viaMethod === 'otp' && (emailCodeVerifiedFor !== cleanEmail || !emailProofToken)) {
      setErrorMsg('Verify your 6-digit Email OTP code before dispatching the password reset link.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await verifyRecaptchaAction('password_reset');
      const authzRes = await safeApiFetch<{ ok?: boolean; authorized?: boolean; error?: string }>(
        '/api/auth/recovery/authorize-reset',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: cleanEmail,
            ...(viaMethod === 'passkey'
              ? { recoveryProofToken }
              : { emailProofToken }),
          }),
        }
      );

      if (!authzRes.ok || !authzRes.data?.authorized) {
        throw new Error(authzRes.error || 'Recovery authorization check did not pass.');
      }

      await sendPasswordReset(cleanEmail);
      setRecoveryProofToken(null);
      setRecoveryStep('sent');
      setStatusMsg(
        `Authorized via ${
          viaMethod === 'passkey' ? 'WebAuthn Passkey' : '6-digit Email OTP'
        }! Password reset link sent to ${cleanEmail}.`
      );
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setNoticeMsg(null);

    const cleanEmail = email.trim().toLowerCase();
    if (botTrapWebsite.trim().length > 0) {
      setErrorMsg('Anti-bot security layer blocked automated submission.');
      setHumanChallenge(createInteractiveSecurityChallenge());
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }
    if (emailMode === 'register' && password !== confirmPassword) {
      setErrorMsg('Passwords do not match. Re-enter the same password in Confirm Password.');
      return;
    }

    if (!humanChallengeVerified && recaptchaStatus !== 'verified') {
      try {
        const verifyRes = await verifyRecaptchaAction(
          emailMode === 'register' ? 'email_register_verify_human' : 'email_signin_verify_human'
        );
        setRecaptchaStatus(verifyRes.status);
        if (typeof verifyRes.score === 'number') {
          setHumanVerificationScore(verifyRes.score);
        }
        if (verifyRes.status === 'verified' || verifyRes.serverVerified) {
          setHumanChallengeVerified(true);
        } else {
          setHumanChallenge(createInteractiveSecurityChallenge());
          setErrorMsg('Please complete the "Verify if human" check below to confirm your session.');
          return;
        }
      } catch {
        setHumanChallenge(createInteractiveSecurityChallenge());
        setErrorMsg('Please complete the "Verify if human" check below to confirm your session.');
        return;
      }
    }

    setLoading(true);
    const alreadyCodeVerified = Boolean(emailCodeVerifiedFor === cleanEmail && emailProofToken);

    try {
      const sec = await verifyRecaptchaAction(
        emailMode === 'register' ? 'email_register' : 'email_signin'
      );
      setRecaptchaStatus(sec.status);

      if (emailMode === 'register') {
        const nameToUse = displayName.trim() || cleanEmail.split('@')[0] || 'Studio Creator';
        const newUser = await registerWithEmail(cleanEmail, password, nameToUse);
        const synced = await syncProfileSafely(
          newUser.uid,
          buildSocialProfileData(nameToUse),
          {
            email: newUser.email || cleanEmail,
            emailVerified: Boolean(newUser.emailVerified || alreadyCodeVerified),
            ...(pendingVerifiedPhone
              ? {
                  phone: pendingVerifiedPhone,
                  phoneCountryCode: phoneCountry.dialCode,
                  phoneVerified: true,
                }
              : {}),
          }
        );
        void recordUserAuthEvent(newUser, {
          forceIncrement: true,
          eventKind: 'signup',
          role,
          displayName: nameToUse,
        });
        onProfileSaved();
        setPassword('');
        setConfirmPassword('');
        setStatusMsg(
          alreadyCodeVerified
            ? `Account created & email ${cleanEmail} verified! Studio profile synced.`
            : synced
            ? `Account created for ${newUser.email}! Firebase verification link sent.`
            : `Account created for ${newUser.email} and saved locally.`
        );
      } else {
        const existingUser = await loginWithEmail(cleanEmail, password);
        const synced = await syncProfileSafely(
          existingUser.uid,
          buildSocialProfileData(existingUser.displayName || 'Studio Creator'),
          {
            email: existingUser.email || cleanEmail,
            emailVerified: Boolean(existingUser.emailVerified || alreadyCodeVerified),
            mfaEnrolled: getEnrolledMfaFactors(existingUser).length > 0,
            ...(pendingVerifiedPhone
              ? {
                  phone: pendingVerifiedPhone,
                  phoneCountryCode: phoneCountry.dialCode,
                  phoneVerified: true,
                }
              : {}),
          }
        );
        void recordUserAuthEvent(existingUser, {
          forceIncrement: true,
          eventKind: 'login',
          role,
          displayName: displayName.trim() || existingUser.displayName || undefined,
        });
        onProfileSaved();
        setPassword('');
        setStatusMsg(
          synced
            ? 'Signed in and studio profile synced.'
            : 'Signed in! Studio profile synced locally.'
        );
      }
    } catch (err) {
      if (!(await handleMfaRequiredError(err))) {
        setErrorMsg(formatAuthError(err));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleAvatarFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please select an image file (PNG, JPG, WebP) for your profile picture.');
      return;
    }
    setUploadingAvatar(true);
    setErrorMsg(null);
    try {
      const compressed = await compressAvatarFile(file);
      setAvatarUrl(compressed);
      setStatusMsg(
        user
          ? 'Profile picture ready! Click "Save Social Profile" to publish it.'
          : 'Profile picture added to your profile card! It will sync automatically when you sign in or register.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleToggleGenre = (tag: string) => {
    setGenres((prev) => {
      if (prev.includes(tag)) {
        return prev.filter((item) => item !== tag);
      }
      if (prev.length >= 8) {
        setNoticeMsg('You can select up to 8 genre & style tags.');
        return prev;
      }
      return [...prev, tag];
    });
  };

  const handleAddCustomGenre = () => {
    const clean = customGenreInput.trim().slice(0, 32);
    if (!clean) return;
    if (genres.some((g) => g.toLowerCase() === clean.toLowerCase())) {
      setCustomGenreInput('');
      return;
    }
    if (genres.length >= 8) {
      setNoticeMsg('You can select up to 8 genre & style tags.');
      return;
    }
    setGenres((prev) => [...prev, clean]);
    setCustomGenreInput('');
  };

  const handleSaveSideProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setNoticeMsg(null);
    if (!user) {
      try {
        localStorage.setItem(
          PENDING_PROFILE_STORAGE_KEY,
          JSON.stringify(buildSocialProfileData(displayName || 'Studio Creator'))
        );
        setStatusMsg(
          'Social profile draft saved! Complete Create Account or Sign In on the left to publish it to your studio account.'
        );
      } catch {
        setErrorMsg('Could not save profile draft locally.');
      }
      return;
    }
    setLoading(true);
    try {
      const synced = await syncProfileSafely(
        user.uid,
        buildSocialProfileData(user.displayName || 'Studio Creator')
      );
      onProfileSaved();
      setStatusMsg(
        synced
          ? 'Social creator profile & media links published!'
          : 'Social creator profile saved locally (cloud sync pending).'
      );
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    setLoading(true);
    try {
      if (passkeySession?.token) {
        await safeApiFetch('/api/auth/passkey/logout', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Passkey-Session': passkeySession.token,
          },
          body: JSON.stringify({}),
        });
        onPasskeySessionChange?.(null);
      }
      if (user) {
        await logoutUser();
      }
      setStatusMsg(null);
      setNoticeMsg(null);
      setPhoneChallenge(null);
      setEmailChallenge(null);
      setMfaResolver(null);
      setMfaVerificationId(null);
      onClose();
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyHumanChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!humanChallenge) return;
    if (humanChallengeAnswer.trim() !== humanChallenge.expectedAnswer) {
      setErrorMsg('Incorrect security check sum. Try again.');
      return;
    }
    await generateAdaptiveShieldProof('interactive_human_check', 'challenge');
    setHumanChallengeVerified(true);
    setHumanVerificationScore(1.0);
    setHumanChallenge(null);
    setHumanChallengeAnswer('');
    setRecaptchaStatus('verified');
    setErrorMsg(null);
    setStatusMsg('Human verification confirmed: Platform bot security guard active.');
  };

  const handleExportStudioBackup = () => {
    const payload = {
      app: 'SoundDeck Studio',
      exportedAt: new Date().toISOString(),
      origin: currentStudioOrigin,
      creatorProfile: {
        uid: user?.uid || 'local',
        ...buildSocialProfileData(user?.displayName || 'Studio Creator'),
      },
      preferences: (() => {
        try {
          return {
            deviceOverride: localStorage.getItem('sounddeck_device_override'),
            developerUnlocked: localStorage.getItem('sounddeck_dev_mode_unlocked'),
          };
        } catch {
          return { deviceOverride: null, developerUnlocked: null };
        }
      })(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sounddeck-profile-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setStatusMsg('Exported portable Studio Profile backup (.json).');
  };

  const handleImportStudioBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as {
        creatorProfile?: Partial<CreatorProfile>;
      };
      if (parsed.creatorProfile) {
        const cp = parsed.creatorProfile;
        if (cp.displayName) setDisplayName(cp.displayName);
        if (cp.role) setRole(cp.role);
        if (typeof cp.buyMeSodaHandle === 'string') setBuyMeSodaHandle(cp.buyMeSodaHandle);
        if (typeof cp.bio === 'string') setBio(cp.bio);
        if (typeof cp.avatarUrl === 'string') setAvatarUrl(cp.avatarUrl);
        if (cp.coverTheme && COVER_THEMES[cp.coverTheme]) setCoverTheme(cp.coverTheme);
        if (typeof cp.location === 'string') setLocation(cp.location);
        if (typeof cp.website === 'string') setWebsite(cp.website);
        if (Array.isArray(cp.genres)) setGenres(cp.genres.slice(0, 8));
        if (typeof cp.instagramHandle === 'string') setInstagramHandle(cp.instagramHandle);
        if (typeof cp.tiktokHandle === 'string') setTiktokHandle(cp.tiktokHandle);
        if (typeof cp.youtubeChannel === 'string') setYoutubeChannel(cp.youtubeChannel);
        setStatusMsg('Restored Social Profile fields from backup. Click Save Social Profile to sync.');
      }
    } catch {
      setErrorMsg('Invalid Studio backup file. Select a .json file exported from SoundDeck Studio.');
    }
  };

  const renderChallengeBanner = (
    challenge: VerificationChallengeState | null,
    channelLabel: 'Phone' | 'Email'
  ) => {
    if (!challenge || challenge.mode !== 'studio_challenge' || !challenge.challengeCode) {
      return null;
    }
    const isPhone = channelLabel === 'Phone';
    return (
      <div className="p-3 rounded-lg bg-amber-950/35 border border-amber-500/40 text-xs space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-amber-300 flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5" />
            <span>{channelLabel} Verification Code Challenge</span>
          </span>
          <span className="font-mono text-[11px] text-amber-200/80">Expires in 10m</span>
        </div>
        <div className="flex items-center justify-between gap-3 bg-[#0B0D10] border border-[#232833] rounded-md px-3 py-2">
          <div>
            <div className="text-[11px] text-slate-400">Single-use code for {challenge.target}</div>
            <div className="text-base font-mono font-bold tracking-[0.25em] text-amber-300">
              {challenge.challengeCode}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              void copyTextSafely(challenge.challengeCode!);
              if (isPhone) {
                setPhoneOtpCode(challenge.challengeCode!);
              } else {
                setEmailOtpCode(challenge.challengeCode!);
              }
              setCopiedChallenge(challenge.challengeCode!);
              setTimeout(() => setCopiedChallenge(null), 1800);
            }}
            className="px-2.5 py-1.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-[11px] font-medium flex items-center gap-1 transition-colors shrink-0"
          >
            {copiedChallenge === challenge.challengeCode ? (
              <Check className="w-3 h-3 text-emerald-300" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
            <span>{copiedChallenge === challenge.challengeCode ? 'Filled' : 'Use Code'}</span>
          </button>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          {challenge.isLocalStaticChallenge
            ? 'Running in portable static mode: 6-digit verification is validated locally via Web Crypto.'
            : isPhone
            ? 'For live GSM carrier SMS, enable Phone Auth in Firebase Console (or configure TWILIO_* in Secrets).'
            : 'For live inbox OTP delivery, configure RESEND_API_KEY or SENDGRID_API_KEY in server Secrets.'}
        </p>
      </div>
    );
  };

  const activeEmailProviderBadge = capabilities?.staticHostingMode
    ? 'Portable Static + Firebase'
    : capabilities?.liveEmailProviders.resend
    ? 'Resend Live + Firebase'
    : capabilities?.liveEmailProviders.sendgrid
    ? 'SendGrid Live + Firebase'
    : 'Firebase Auth + Studio OTP';

  const shieldBadgeLabel =
    recaptchaStatus === 'verified'
      ? 'Google reCAPTCHA v3 Active'
      : humanChallengeVerified
      ? 'Human Shield Verified'
      : recaptchaStatus === 'loading'
      ? 'Checking Shield...'
      : 'Adaptive Shield Active';

  const activeCoverTheme = COVER_THEMES[coverTheme] || COVER_THEMES.amber;
  const previewName = displayName.trim() || user?.displayName || 'Studio Creator';
  const previewInitials = previewName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'SD';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Studio Account Registration and Social Profile"
    >
      <div className="w-full max-w-5xl rounded-xl bg-[#13161B] border border-[#232833] shadow-2xl overflow-hidden max-h-[94vh] flex flex-col">
        <div className="flex items-center justify-between px-5 sm:px-6 py-3.5 border-b border-[#232833] gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <MonthlyBrandIcon size="sm" interactive={false} />
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-semibold text-slate-100 leading-tight truncate">
                {user ? 'Creator Account & Social Profile Studio' : 'Register / Sign In & Social Profile'}
              </h2>
              <div className="text-[11px] font-mono text-slate-400 truncate">
                {activeEmailProviderBadge} · E.164 Global SMS · Live Social Profile
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenTutorial && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenTutorial();
                }}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-amber-500/40 text-amber-300 text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Compass className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">App Tutorial</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-w-[40px] min-h-[40px] p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#1B2028] flex items-center justify-center transition-colors"
              aria-label="Close modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-red-950/50 border border-red-800/60 text-xs text-red-200 leading-relaxed space-y-2">
              <p>{errorMsg}</p>
              {(errorMsg.includes('Authorized domains') || errorMsg.includes('Firebase Console')) && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      void copyTextSafely(currentStudioHost);
                      setCopiedHost(true);
                      setTimeout(() => setCopiedHost(false), 2000);
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-red-900/60 hover:bg-red-800/70 text-red-100 font-mono text-[11px] transition-colors"
                  >
                    {copiedHost ? (
                      <Check className="w-3 h-3 text-emerald-300" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedHost ? 'Copied Domain' : `Copy: ${currentStudioHost}`}</span>
                  </button>
                  <a
                    href={
                      errorMsg.includes('Authorized domains')
                        ? `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`
                        : `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-medium text-[11px] transition-colors"
                  >
                    <span>
                      {errorMsg.includes('Authorized domains')
                        ? 'Open Authorized Domains'
                        : 'Open Firebase Auth Providers'}
                    </span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>
          )}

          {noticeMsg && (
            <div className="p-3 rounded-lg bg-amber-950/40 border border-amber-700/50 text-xs text-amber-200 leading-relaxed flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{noticeMsg}</span>
            </div>
          )}

          {statusMsg && (
            <div className="p-3 rounded-lg bg-emerald-950/50 border border-emerald-800/60 text-xs text-emerald-200 leading-relaxed">
              {statusMsg}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* LEFT COLUMN: Registration / Sign-In / MFA / Security Shield */}
            <div className="lg:col-span-6 space-y-4">
              {/* Active Multi-Factor Sign-In Challenge Screen */}
              {mfaResolver && !user && (
                <div className="p-4 rounded-xl bg-[#0B0D10] border border-amber-500/50 space-y-3">
                  <div className="flex items-center gap-2 text-amber-300 text-sm font-semibold">
                    <Lock className="w-4 h-4" />
                    <span>Multi-Factor 2FA SMS Check Required</span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Enter the 6-digit SMS verification code sent to{' '}
                    <span className="font-mono text-slate-200">
                      {(mfaResolver.hints[0] as { phoneNumber?: string })?.phoneNumber || 'your enrolled phone'}
                    </span>
                    .
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={mfaSignInCode}
                      onChange={(e) => setMfaSignInCode(e.target.value)}
                      placeholder="6-digit 2FA SMS code"
                      maxLength={6}
                      className="flex-1 min-h-[42px] px-3 py-2 rounded-lg bg-[#13161B] border border-[#232833] text-sm text-slate-100 font-mono tracking-widest focus:outline-none focus:border-amber-500"
                    />
                    <button
                      type="button"
                      onClick={handleCompleteMfaSignIn}
                      disabled={loading || mfaSignInCode.trim().length < 6}
                      className="min-h-[42px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                    >
                      Verify 2FA
                    </button>
                  </div>
                </div>
              )}

              {activeSignedInAccount ? (
                <div className="space-y-4">
                  {/* Signed-in Session Actions */}
                  <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833] flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-200 truncate flex items-center gap-1.5">
                        {passkeySession && !user && (
                          <Fingerprint className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        )}
                        <span className="truncate">
                          Signed in as {user?.email || user?.phoneNumber || passkeySession?.email || previewName}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 truncate">
                        {user
                          ? `UID: ${user.uid.slice(0, 12)}...`
                          : `Passwordless Passkey Session · ${passkeySession?.label}`}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleGoogleSignIn}
                        disabled={loading}
                        className="min-h-[38px] py-1.5 px-3 rounded-lg bg-[#161A22] hover:bg-[#1E2430] text-amber-300 text-xs font-semibold border border-[#2A313E] transition-colors whitespace-nowrap disabled:opacity-50"
                      >
                        {user ? 'Switch Google' : 'Link Google Cloud'}
                      </button>
                      <button
                        type="button"
                        onClick={handleSignOut}
                        disabled={loading}
                        className="min-h-[38px] py-1.5 px-3 rounded-lg bg-[#1B2028] hover:bg-[#252B36] text-slate-200 text-xs font-medium border border-[#2A313E] transition-colors whitespace-nowrap"
                      >
                        Sign Out
                      </button>
                    </div>
                  </div>

                  {/* WebAuthn Passkeys Manager Card (for Passwordless Login & Prioritized Recovery) */}
                  <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-emerald-500/35 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                        <Fingerprint className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>WebAuthn Passkeys (Passwordless Login &amp; Recovery)</span>
                      </div>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-700/60 text-emerald-300">
                        {passkeysLoading ? 'Syncing...' : `${enrolledPasskeys.length} Enrolled`}
                      </span>
                    </div>

                    {passkeyIframeBlocked && (
                      <div className="p-2.5 rounded-lg bg-[#13161B] border border-amber-500/40 text-xs text-slate-300 space-y-2">
                        <p>
                          Embedded preview frames can restrict device biometric Passkeys. Open Studio directly in a full browser tab:
                        </p>
                        <a
                          href={standalonePasskeyUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open Studio in Full Tab for Passkey</span>
                        </a>
                      </div>
                    )}

                    {enrolledPasskeys.length > 0 && (
                      <div className="space-y-1.5">
                        {enrolledPasskeys.map((pk) => (
                          <div
                            key={pk.credentialId}
                            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#13161B] border border-[#232833] text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-100 truncate">{pk.label}</div>
                              <div className="text-[10px] font-mono text-slate-400">
                                {pk.deviceType === 'multiDevice' ? 'Synced Passkey' : 'Device Bound'} · Added{' '}
                                {new Date(pk.createdAtMs).toLocaleDateString()}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRevokeUserPasskey(pk.credentialId)}
                              disabled={passkeyBusy}
                              className="p-1.5 rounded text-slate-400 hover:text-red-400 transition-colors shrink-0"
                              aria-label="Revoke passkey"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={newPasskeyLabel}
                        onChange={(e) => setNewPasskeyLabel(e.target.value)}
                        maxLength={64}
                        placeholder="Passkey label (e.g. Pixel / MacBook Touch ID)"
                        className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={handleEnrollUserPasskey}
                        disabled={passkeyBusy || !webAuthnReady}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                      >
                        <Fingerprint className="w-3.5 h-3.5" />
                        <span>{passkeyBusy ? 'Waiting...' : 'Enroll Passkey'}</span>
                      </button>
                    </div>
                  </div>

                  {user && (
                    <>
                      {/* Universal Multi-Factor Verification Center */}
                      <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Universal MFA &amp; Verification Center
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                        <span
                          className={`px-2 py-0.5 rounded border ${
                            isEmailVerified
                              ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300'
                              : 'bg-amber-950/40 border-amber-700/50 text-amber-300'
                          }`}
                        >
                          Email: {isEmailVerified ? 'Verified' : 'Pending'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded border ${
                            isPhoneVerified
                              ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300'
                              : 'bg-slate-900 border-slate-700 text-slate-400'
                          }`}
                        >
                          Phone: {isPhoneVerified ? 'Verified' : 'Unverified'}
                        </span>
                        {(enrolledMfaFactors.length > 0 || privateInfo?.mfaEnrolled) && (
                          <span className="px-2 py-0.5 rounded border bg-emerald-950/60 border-emerald-700/60 text-emerald-300">
                            2FA: Active
                          </span>
                        )}
                      </div>
                    </div>

                {/* Email OTP Verification Card */}
                <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-slate-200 min-w-0">
                      <Mail className="w-4 h-4 text-amber-400 shrink-0" />
                      <span className="truncate font-mono">
                        {user.email || privateInfo?.email || email || 'No email attached'}
                      </span>
                    </div>
                    {isEmailVerified ? (
                      <span className="text-[11px] font-semibold text-emerald-400 flex items-center gap-1 shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Verified</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleSendEmailCode}
                        disabled={loading || emailCooldown > 0}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                      >
                        {emailCooldown > 0 ? `Resend (${emailCooldown}s)` : 'Send Email Code'}
                      </button>
                    )}
                  </div>

                  {!user.email && (
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Enter email to verify (e.g. artist@studio.com)"
                      className="w-full px-3 py-2 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                  )}

                  {renderChallengeBanner(emailChallenge, 'Email')}

                  {emailChallenge && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={emailOtpCode}
                        onChange={(e) => setEmailOtpCode(e.target.value)}
                        placeholder="Enter 6-digit email code"
                        maxLength={6}
                        className="flex-1 px-3 py-2 rounded-lg bg-[#13161B] border border-[#232833] text-sm text-slate-100 font-mono tracking-widest focus:outline-none focus:border-amber-500"
                      />
                      <button
                        type="button"
                        onClick={handleVerifyEmailCode}
                        disabled={loading || emailOtpCode.trim().length < 6}
                        className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                      >
                        Verify Email
                      </button>
                    </div>
                  )}

                  {!isEmailVerified && user.email && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-400">
                      <span>Verify via 6-digit code ({activeEmailProviderBadge})</span>
                      <button
                        type="button"
                        onClick={handleRefreshFirebaseEmailStatus}
                        disabled={loading}
                        className="inline-flex items-center gap-1 text-amber-400 hover:text-amber-300"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Check Link Status</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Global Phone Verification & 2FA MFA Enrollment Card */}
                <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-slate-200">
                      <UserCheck className="w-4 h-4 text-amber-400" />
                      <span>
                        {verifiedPhoneDisplay
                          ? `Verified Phone: ${verifiedPhoneDisplay}`
                          : 'Global Phone SMS & 2FA Protection'}
                      </span>
                    </div>
                    {isPhoneVerified && (
                      <span className="text-[11px] font-semibold text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Verified</span>
                      </span>
                    )}
                  </div>

                  <GlobalPhoneField
                    selectedCountry={phoneCountry}
                    rawPhoneInput={rawPhoneInput}
                    onSelectCountry={setPhoneCountry}
                    onChangePhoneInput={setRawPhoneInput}
                    onSendCode={() => handleSendPhoneCode(false)}
                    sending={loading}
                    cooldownSec={phoneCooldown}
                    sendLabel={isPhoneVerified ? 'Verify New Number' : 'Send SMS Code'}
                  />

                  {user.emailVerified && (
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#1A1F28]">
                      <span className="text-[11px] text-slate-400 flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-amber-400" />
                        <span>Add as Firebase 2FA SMS second factor</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSendPhoneCode(true)}
                        disabled={loading || phoneCooldown > 0 || !parsedPhone.isValid}
                        className="px-2.5 py-1 rounded bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-[11px] font-medium text-amber-300 whitespace-nowrap disabled:opacity-50"
                      >
                        {enrollPhoneAsMfa && loading ? 'Enrolling...' : 'Enroll 2FA SMS'}
                      </button>
                    </div>
                  )}

                  {enrolledMfaFactors.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="text-[11px] text-slate-400 font-medium">
                        Enrolled 2FA SMS Factors
                      </div>
                      {enrolledMfaFactors.map((factor) => (
                        <div
                          key={factor.uid}
                          className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#13161B] border border-[#232833] text-xs"
                        >
                          <span className="font-mono text-emerald-300">
                            {factor.displayName || 'Mobile 2FA'}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleUnenrollMfaFactor(factor.uid)}
                            disabled={loading}
                            className="text-slate-400 hover:text-red-400 p-1"
                            aria-label="Remove 2FA factor"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {renderChallengeBanner(phoneChallenge, 'Phone')}

                  {phoneChallenge && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={phoneOtpCode}
                        onChange={(e) => setPhoneOtpCode(e.target.value)}
                        placeholder="6-digit SMS verification code"
                        maxLength={6}
                        className="flex-1 px-3 py-2 rounded-lg bg-[#13161B] border border-[#232833] text-sm text-slate-100 font-mono tracking-widest focus:outline-none focus:border-amber-500"
                      />
                      <button
                        type="button"
                        onClick={handleVerifyPhoneCode}
                        disabled={loading || phoneOtpCode.trim().length < 6}
                        className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                      >
                        {enrollPhoneAsMfa ? 'Complete 2FA' : 'Verify Phone'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
                    </>
                  )}
            </div>
          ) : (
            <div className="space-y-4 pt-2 border-t border-[#232833]">
              {/* Primary Action Switcher: Create Account vs Sign In */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0B0D10] border border-[#232833]">
                <button
                  type="button"
                  onClick={() => {
                    setEmailMode('register');
                    setResetModeOpen(false);
                    setErrorMsg(null);
                  }}
                  className={`min-h-[40px] py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    emailMode === 'register'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Create Account</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEmailMode('signin');
                    setErrorMsg(null);
                  }}
                  className={`min-h-[40px] py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    emailMode === 'signin'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Sign In</span>
                </button>
              </div>

              {/* Provider Selector */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-lg bg-[#0B0D10] border border-[#232833]">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('passkey');
                    setResetModeOpen(false);
                    setErrorMsg(null);
                  }}
                  className={`min-h-[38px] py-2 px-2 rounded-md text-xs font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                    authTab === 'passkey'
                      ? 'bg-[#1B2028] text-emerald-400'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Fingerprint className="w-3.5 h-3.5" />
                  <span>Passkey</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('email');
                    setErrorMsg(null);
                  }}
                  className={`min-h-[38px] py-2 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    authTab === 'email'
                      ? 'bg-[#1B2028] text-amber-400'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Email
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('google');
                    setResetModeOpen(false);
                    setErrorMsg(null);
                  }}
                  className={`min-h-[38px] py-2 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    authTab === 'google'
                      ? 'bg-[#1B2028] text-amber-400'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Google
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('phone');
                    setResetModeOpen(false);
                    setErrorMsg(null);
                  }}
                  className={`min-h-[38px] py-2 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    authTab === 'phone'
                      ? 'bg-[#1B2028] text-amber-400'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Phone SMS
                </button>
              </div>

              {authTab === 'passkey' && (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-emerald-500/35 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                        <Fingerprint className="w-4 h-4 text-emerald-400" />
                        <span>
                          {emailMode === 'register'
                            ? 'Passwordless Passkey Account Setup'
                            : 'Passwordless WebAuthn Passkey Sign-In'}
                        </span>
                      </span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-700/50 text-emerald-300">
                        FIDO2
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      {emailMode === 'register'
                        ? 'Verify your email once below, then bind a hardware/biometric Passkey (Touch ID, Face ID, Windows Hello, or Google Password Manager). No password required.'
                        : 'Sign in using your device biometrics, security key, or Google Password Manager — zero passwords transmitted or stored.'}
                    </p>
                  </div>

                  {passkeyLockoutSec > 0 && (
                    <div className="p-3 rounded-lg bg-amber-950/40 border border-amber-700/60 text-xs text-amber-200 flex items-center justify-between">
                      <span>Security cooldown active due to failed Passkey checks.</span>
                      <span className="font-mono font-bold text-amber-400">{passkeyLockoutSec}s</span>
                    </div>
                  )}

                  {passkeyIframeBlocked && (
                    <div className="p-3 rounded-lg bg-[#0B0D10] border border-amber-500/40 text-xs text-slate-300 space-y-2">
                      <p>
                        Embedded preview iframes restrict <code className="text-amber-300 font-mono">navigator.credentials</code>. Open the full standalone tab for Passkey prompts:
                      </p>
                      <a
                        href={standalonePasskeyUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open Studio in Full Tab for Passkey</span>
                      </a>
                    </div>
                  )}

                  <div className="space-y-2">
                    <label className="block text-xs text-slate-400">
                      {emailMode === 'register'
                        ? 'Studio Email Address (Required for Passkey Binding)'
                        : 'Studio Email (Optional — leave blank for Discoverable Passkey)'}
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="email"
                        autoComplete="username webauthn"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="artist@studio.com"
                        className="flex-1 min-w-0 min-h-[42px] px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                      />
                      {emailMode === 'register' && (
                        <button
                          type="button"
                          onClick={handleSendEmailCode}
                          disabled={loading || emailCooldown > 0 || !email.includes('@')}
                          className="min-h-[42px] px-3.5 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-amber-300 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                        >
                          {emailCooldown > 0 ? `Resend (${emailCooldown}s)` : 'Verify Email'}
                        </button>
                      )}
                    </div>

                    {emailCodeVerifiedFor && emailCodeVerifiedFor === email.trim().toLowerCase() && (
                      <div className="text-[11px] text-emerald-400 flex items-center gap-1 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Email verified ({emailCodeVerifiedFor}) — ready to enroll Passkey</span>
                      </div>
                    )}
                  </div>

                  {emailMode === 'register' && renderChallengeBanner(emailChallenge, 'Email')}

                  {emailMode === 'register' && emailChallenge && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={emailOtpCode}
                        onChange={(e) => setEmailOtpCode(e.target.value)}
                        placeholder="6-digit email verification code"
                        maxLength={6}
                        className="flex-1 min-h-[42px] px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-sm text-slate-100 font-mono tracking-widest focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={handleVerifyEmailCode}
                        disabled={loading || emailOtpCode.trim().length < 6}
                        className="min-h-[42px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                      >
                        Verify Code
                      </button>
                    </div>
                  )}

                  {emailMode === 'register' ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={newPasskeyLabel}
                        onChange={(e) => setNewPasskeyLabel(e.target.value)}
                        maxLength={64}
                        placeholder="Passkey device label (e.g. MacBook Touch ID)"
                        className="w-full min-h-[40px] px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={handleEnrollUserPasskey}
                        disabled={
                          passkeyBusy ||
                          !webAuthnReady ||
                          !emailProofToken ||
                          emailCodeVerifiedFor !== email.trim().toLowerCase()
                        }
                        className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                      >
                        <Fingerprint className="w-4 h-4" />
                        <span>
                          {passkeyBusy ? 'Waiting for Biometric Prompt...' : 'Create Account with Passkey'}
                        </span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handlePasskeyPasswordlessSignIn}
                      disabled={passkeyBusy || passkeyLockoutSec > 0 || !webAuthnReady}
                      className="w-full min-h-[46px] py-2.5 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                    >
                      <Fingerprint className="w-4 h-4" />
                      <span>
                        {passkeyBusy ? 'Verifying Passkey...' : 'Sign In with Passkey (Passwordless)'}
                      </span>
                    </button>
                  )}

                  {!webAuthnReady && (
                    <p className="text-[11px] text-amber-400">
                      WebAuthn is unavailable in this browser context. Use Email, Google, or Phone SMS tabs.
                    </p>
                  )}
                </div>
              )}

              {authTab === 'email' && (
                <form onSubmit={handleEmailAuth} className="space-y-3">
                  {/* Hidden anti-bot honeypot field */}
                  <div className="sr-only" aria-hidden="true">
                    <label htmlFor="sounddeck_company_website">Website</label>
                    <input
                      id="sounddeck_company_website"
                      name="website"
                      type="text"
                      tabIndex={-1}
                      autoComplete="off"
                      value={botTrapWebsite}
                      onChange={(e) => setBotTrapWebsite(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="block text-xs text-slate-400">Studio Email Address</label>
                    <div className="flex gap-2">
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="artist@studio.com"
                        className="flex-1 min-w-0 min-h-[42px] px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                      />
                      <button
                        type="button"
                        onClick={handleSendEmailCode}
                        disabled={loading || emailCooldown > 0 || !email.includes('@')}
                        title="Optional instant 6-digit email verification check"
                        className="min-h-[42px] px-3.5 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-amber-300 text-xs font-semibold whitespace-nowrap disabled:opacity-50 transition-colors"
                      >
                        {emailCooldown > 0 ? `Resend (${emailCooldown}s)` : 'Verify Email'}
                      </button>
                    </div>

                    {emailCodeVerifiedFor && emailCodeVerifiedFor === email.trim().toLowerCase() && (
                      <div className="text-[11px] text-emerald-400 flex items-center gap-1 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Verified via cryptographic 6-digit code ({emailCodeVerifiedFor})</span>
                      </div>
                    )}
                  </div>

                  {renderChallengeBanner(emailChallenge, 'Email')}

                  {emailChallenge && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={emailOtpCode}
                        onChange={(e) => setEmailOtpCode(e.target.value)}
                        placeholder="6-digit email verification code"
                        maxLength={6}
                        className="flex-1 min-h-[42px] px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-sm text-slate-100 font-mono tracking-widest focus:outline-none focus:border-amber-500"
                      />
                      <button
                        type="button"
                        onClick={handleVerifyEmailCode}
                        disabled={loading || emailOtpCode.trim().length < 6}
                        className="min-h-[42px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                      >
                        Verify Code
                      </button>
                    </div>
                  )}

                  {!resetModeOpen && (
                    <>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-xs text-slate-400">Password</label>
                          {emailMode === 'signin' && (
                            <button
                              type="button"
                              onClick={handleOpenForgotPassword}
                              className="text-[11px] text-amber-400 hover:underline font-medium"
                            >
                              Forgot password? (Passkey Recovery)
                            </button>
                          )}
                        </div>
                        <div className="relative">
                          <input
                            type={showPassword ? 'text' : 'password'}
                            required
                            minLength={6}
                            autoComplete={
                              emailMode === 'register' ? 'new-password' : 'current-password'
                            }
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Password (6+ characters)"
                            className="w-full min-h-[42px] pl-3 pr-10 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((s) => !s)}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200"
                          >
                            {showPassword ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>

                        {emailMode === 'register' && (
                          <div className="space-y-1 pt-0.5">
                            <div className="grid grid-cols-4 gap-1">
                              {[1, 2, 3, 4].map((lvl) => (
                                <div
                                  key={lvl}
                                  className={`h-1 rounded-full transition-colors ${
                                    passwordStrength.score >= lvl
                                      ? passwordStrength.barColor
                                      : 'bg-[#232833]'
                                  }`}
                                />
                              ))}
                            </div>
                            <div className={`text-[11px] ${passwordStrength.textColor}`}>
                              {passwordStrength.label}
                            </div>
                          </div>
                        )}
                      </div>

                      {emailMode === 'register' && (
                        <div className="space-y-1">
                          <label className="text-xs text-slate-400">Confirm Password</label>
                          <input
                            type={showPassword ? 'text' : 'password'}
                            required
                            minLength={6}
                            autoComplete="new-password"
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="Re-enter password"
                            className={`w-full min-h-[42px] px-3 py-2 rounded-lg bg-[#0B0D10] border text-sm text-slate-100 focus:outline-none ${
                              confirmPassword && confirmPassword !== password
                                ? 'border-red-500'
                                : 'border-[#232833] focus:border-amber-500'
                            }`}
                          />
                          {confirmPassword && confirmPassword !== password && (
                            <div className="text-[11px] text-red-400">Passwords do not match</div>
                          )}
                        </div>
                      )}

                      {/* Google reCAPTCHA v3 'verify-if-human' security layer */}
                      <div className="p-3 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <ShieldCheck
                              className={`w-4 h-4 shrink-0 ${
                                humanChallengeVerified || recaptchaStatus === 'verified'
                                  ? 'text-emerald-400'
                                  : 'text-amber-400'
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                                <span>Security Layer: Verify if human</span>
                                {(humanChallengeVerified || recaptchaStatus === 'verified') && (
                                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-950/60 border border-emerald-700/60 text-emerald-300">
                                    Verified
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-400 truncate">
                                {humanChallengeVerified || recaptchaStatus === 'verified'
                                  ? `reCAPTCHA v3 & bot shield active${
                                      humanVerificationScore
                                        ? ` (Score: ${humanVerificationScore})`
                                        : ''
                                    }`
                                  : 'Mitigates bot interactions and automated threats'}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              handleTriggerVerifyHuman(
                                emailMode === 'register'
                                  ? 'signup_verify_human'
                                  : 'login_verify_human'
                              )
                            }
                            disabled={isVerifyingHuman}
                            className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                              humanChallengeVerified || recaptchaStatus === 'verified'
                                ? 'bg-emerald-950/40 hover:bg-emerald-950/60 border border-emerald-700/60 text-emerald-300'
                                : 'bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-300 shadow-sm'
                            }`}
                            title="Verify if human to stop malicious bots and improve platform security"
                          >
                            {isVerifyingHuman ? (
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            ) : humanChallengeVerified || recaptchaStatus === 'verified' ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <ShieldCheck className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {isVerifyingHuman
                                ? 'Verifying...'
                                : humanChallengeVerified || recaptchaStatus === 'verified'
                                ? 'Verified Human'
                                : 'Verify if human'}
                            </span>
                          </button>
                        </div>

                        {humanChallenge && (
                          <div className="pt-2 border-t border-[#1F2530] flex flex-col sm:flex-row sm:items-center gap-2">
                            <div className="flex-1 text-xs">
                              <span className="font-semibold text-amber-300">
                                {humanChallenge.question}
                              </span>
                              <span className="text-[10px] text-slate-400 block">
                                {humanChallenge.hint}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                inputMode="numeric"
                                value={humanChallengeAnswer}
                                onChange={(e) => setHumanChallengeAnswer(e.target.value)}
                                placeholder="Answer"
                                className="w-20 px-2.5 py-1.5 rounded bg-[#13161B] border border-[#232833] text-xs font-mono text-slate-100 focus:outline-none focus:border-amber-500"
                              />
                              <button
                                type="button"
                                onClick={handleVerifyHumanChallenge}
                                className="px-3 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold"
                              >
                                Confirm
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      <button
                        type="submit"
                        disabled={
                          loading ||
                          (emailMode === 'register' &&
                            Boolean(confirmPassword) &&
                            confirmPassword !== password)
                        }
                        className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                      >
                        <Mail className="w-4 h-4" />
                        <span>
                          {loading
                            ? 'Processing...'
                            : emailMode === 'register'
                            ? 'Create Studio Account'
                            : 'Sign In with Email'}
                        </span>
                      </button>
                    </>
                  )}

                  {resetModeOpen && (
                    <div className="p-4 rounded-xl bg-[#0B0D10] border border-emerald-500/45 space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-emerald-400" />
                          <span>Hardened Account Recovery · Passkey Priority</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleInspectRecoveryOptions()}
                          disabled={recoveryChecking || !email.includes('@')}
                          className="text-[11px] font-medium text-amber-300 hover:underline disabled:opacity-50"
                        >
                          {recoveryChecking ? 'Checking...' : 'Check Enrolled Passkeys'}
                        </button>
                      </div>

                      {recoveryStep === 'passkey_verified' ? (
                        <div className="p-3 rounded-lg bg-emerald-950/40 border border-emerald-700/60 space-y-2.5">
                          <div className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Passkey Verified — Account Unlocked</span>
                          </div>
                          <p className="text-[11px] text-slate-300 leading-relaxed">
                            Your cryptographic Passkey proved ownership of{' '}
                            <span className="font-mono text-slate-100">{email}</span>. You are already signed in passwordlessly, or you can dispatch an authorized password reset email below.
                          </p>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => handleSendPasswordReset('passkey')}
                              disabled={loading}
                              className="min-h-[38px] px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold disabled:opacity-50"
                            >
                              {loading ? 'Sending...' : 'Send Password Reset Email'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setResetModeOpen(false)}
                              className="min-h-[38px] px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold"
                            >
                              Continue Passwordless
                            </button>
                          </div>
                        </div>
                      ) : recoveryStep === 'sent' ? (
                        <div className="p-3 rounded-lg bg-emerald-950/40 border border-emerald-700/60 space-y-2">
                          <div className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Authorized Password Reset Dispatched</span>
                          </div>
                          <p className="text-[11px] text-slate-300">
                            Check your inbox for <span className="font-mono text-slate-100">{email}</span> to set a new password, or enroll a Passkey afterward so you never need a password again.
                          </p>
                          <button
                            type="button"
                            onClick={() => setResetModeOpen(false)}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#1B2028] text-slate-200 text-xs border border-[#2A313E]"
                          >
                            Back to Sign In
                          </button>
                        </div>
                      ) : (
                        <>
                          {/* Priority 1: Passkey Verification (Recommended) */}
                          <div className="p-3 rounded-lg bg-[#13161B] border border-emerald-500/40 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                                <Fingerprint className="w-4 h-4 text-emerald-400" />
                                <span>Priority 1: Verify with WebAuthn Passkey</span>
                              </span>
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                                {recoveryHasPasskey ? 'Passkey Detected' : 'Recommended'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400 leading-relaxed">
                              Instant phishing-resistant recovery via Face ID, Touch ID, Windows Hello, or your hardware key — bypasses email delays completely.
                            </p>

                            {passkeyIframeBlocked && (
                              <a
                                href={standalonePasskeyUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>Open Full Tab for Passkey Recovery</span>
                              </a>
                            )}

                            <button
                              type="button"
                              onClick={handleRecoveryVerifyPasskey}
                              disabled={passkeyBusy || passkeyLockoutSec > 0 || !webAuthnReady}
                              className="w-full min-h-[40px] px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                            >
                              <Fingerprint className="w-4 h-4" />
                              <span>
                                {passkeyBusy
                                  ? 'Verifying Passkey...'
                                  : 'Verify with Passkey & Recover Account'}
                              </span>
                            </button>
                          </div>

                          {/* Priority 2: Cryptographic Email OTP Fallback */}
                          <div className="p-3 rounded-lg bg-[#13161B] border border-[#232833] space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                                <Mail className="w-3.5 h-3.5" />
                                <span>Priority 2: Cryptographic Email OTP Reset</span>
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setRecoveryStep((s) => (s === 'otp_fallback' ? 'options' : 'otp_fallback'))
                                }
                                className="text-[11px] text-slate-300 hover:text-amber-300 font-medium"
                              >
                                {recoveryStep === 'otp_fallback' ? 'Hide' : 'No Passkey Available?'}
                              </button>
                            </div>
                            {recoveryStep === 'otp_fallback' && (
                              <div className="space-y-2 pt-1">
                                <p className="text-[11px] text-slate-400">
                                  Click <strong className="text-slate-200">Verify Email</strong> above to confirm your 6-digit single-use code for{' '}
                                  <span className="font-mono text-slate-200">{email || 'your email'}</span>, then dispatch your reset link:
                                </p>
                                <button
                                  type="button"
                                  onClick={() => handleSendPasswordReset('otp')}
                                  disabled={
                                    loading ||
                                    !emailProofToken ||
                                    emailCodeVerifiedFor !== email.trim().toLowerCase()
                                  }
                                  className="w-full min-h-[38px] px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold disabled:opacity-50"
                                >
                                  {loading
                                    ? 'Authorizing...'
                                    : emailProofToken && emailCodeVerifiedFor === email.trim().toLowerCase()
                                    ? 'Send Authorized Password Reset Link'
                                    : 'Complete 6-Digit Email Code First'}
                                </button>
                              </div>
                            )}
                          </div>

                          {/* Explicit Policy Notice: Weak Security Questions Disabled */}
                          <div className="p-2.5 rounded-lg bg-[#0E1117] border border-[#232833] text-[11px] text-slate-400 flex items-start gap-2">
                            <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                            <span>{recoveryPolicyNote}</span>
                          </div>

                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => setResetModeOpen(false)}
                              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#1B2028] text-slate-300 text-xs border border-[#2A313E]"
                            >
                              Back to Password Sign-In
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </form>
              )}

              {authTab === 'google' && (
                <div className="space-y-3">
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Instant verified creator registration via Google OAuth with automatic Firebase MFA
                    support and redirect fallback for mobile apps or popup-blocked browsers.
                  </p>
                  <div className="p-3 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-300 space-y-1.5">
                    <div className="font-semibold text-amber-300 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-amber-400" />
                      <span>SoundDeck Studio Google Authentication Note</span>
                    </div>
                    <p className="text-slate-300 leading-relaxed">
                      Google&apos;s sign-in popup displays our secure Firebase project domain (<code className="text-amber-200 font-mono">project-fe5f5ef1-17fa-427c-99d.firebaseapp.com</code>) as the OAuth handler. Once completed, you are instantly signed into <strong>SoundDeck Studio</strong> with your creator profile.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={loading}
                    className="w-full min-h-[44px] py-3 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>
                      {loading
                        ? 'Connecting Google...'
                        : emailMode === 'register'
                        ? 'Register with Google'
                        : 'Sign In with Google'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleGoogleRedirect}
                    disabled={loading}
                    className={`w-full min-h-[40px] py-2 px-3 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border text-xs font-medium transition-colors disabled:opacity-50 ${
                      showRedirectFallback
                        ? 'border-amber-500/60 text-amber-300'
                        : 'border-[#232833] text-slate-300'
                    }`}
                  >
                    Use Redirect Sign-In (Recommended if popup is blocked)
                  </button>
                </div>
              )}

              {authTab === 'phone' && (
                <SmsVerification
                  selectedCountry={phoneCountry}
                  rawPhoneInput={rawPhoneInput}
                  onSelectCountry={setPhoneCountry}
                  onChangePhoneInput={setRawPhoneInput}
                  cooldownSec={phoneCooldown}
                  onStartCooldown={setPhoneCooldown}
                  verifiedPhoneBadge={pendingVerifiedPhone}
                  onClearMessages={() => {
                    setErrorMsg(null);
                    setStatusMsg(null);
                    setNoticeMsg(null);
                  }}
                  onStatus={(msg) => setStatusMsg(msg)}
                  onError={(err) => setErrorMsg(formatAuthError(err))}
                  onVerifiedUser={async (verifiedUser, verifiedNumber) => {
                    const nameToUse = displayName.trim() || verifiedUser.displayName || 'Phone Creator';
                    await syncProfileSafely(
                      verifiedUser.uid,
                      buildSocialProfileData(nameToUse),
                      {
                        phone: verifiedNumber,
                        phoneCountryCode: phoneCountry.dialCode,
                        phoneVerified: true,
                        mfaEnrolled: getEnrolledMfaFactors(verifiedUser).length > 0,
                      }
                    );
                    setPendingVerifiedPhone(verifiedNumber);
                    void recordUserAuthEvent(verifiedUser, {
                      forceIncrement: true,
                      eventKind: 'login',
                      role,
                      displayName: nameToUse,
                    });
                    onProfileSaved();
                    setStatusMsg(`Phone ${verifiedNumber} verified and signed in via Firebase Auth SMS!`);
                  }}
                />
              )}
            </div>
          )}

          {/* Adaptive reCAPTCHA v3 + Human Security Shield & Dynamic Studio Deployment Bar */}
          <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 text-slate-300">
                <ShieldCheck
                  className={`w-4 h-4 ${
                    recaptchaStatus === 'verified' || humanChallengeVerified
                      ? 'text-emerald-400'
                      : 'text-amber-400'
                  }`}
                />
                <span>
                  reCAPTCHA v3 &amp; Bot Guard:{' '}
                  <strong className="font-mono text-slate-100">{getMaskedRecaptchaSiteKey()}</strong>
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded font-mono border ${
                    recaptchaStatus === 'verified' || humanChallengeVerified
                      ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300'
                      : 'bg-amber-950/40 border-amber-700/50 text-amber-300'
                  }`}
                >
                  {shieldBadgeLabel}
                </span>
                <button
                  type="button"
                  onClick={() => handleTriggerVerifyHuman('verify_if_human')}
                  disabled={isVerifyingHuman}
                  className={`px-2.5 py-1 rounded-lg border font-semibold transition-colors flex items-center gap-1 ${
                    humanChallengeVerified || recaptchaStatus === 'verified'
                      ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-300'
                      : 'bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300'
                  }`}
                  title="Verify if human to stop malicious bots and ensure security"
                >
                  {isVerifyingHuman ? (
                    <RefreshCw className="w-3 h-3 animate-spin" />
                  ) : humanChallengeVerified || recaptchaStatus === 'verified' ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <ShieldCheck className="w-3 h-3" />
                  )}
                  <span>
                    {isVerifyingHuman
                      ? 'Verifying...'
                      : humanChallengeVerified || recaptchaStatus === 'verified'
                      ? 'Verified Human'
                      : 'Verify if human'}
                  </span>
                </button>
              </div>
            </div>

            {humanChallenge && (
              <form
                onSubmit={handleVerifyHumanChallenge}
                className="p-2.5 rounded-lg bg-[#13161B] border border-amber-500/40 flex flex-col sm:flex-row sm:items-center gap-2"
              >
                <div className="flex-1 text-xs">
                  <div className="font-semibold text-amber-300">{humanChallenge.question}</div>
                  <div className="text-[11px] text-slate-400">{humanChallenge.hint}</div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={humanChallengeAnswer}
                    onChange={(e) => setHumanChallengeAnswer(e.target.value)}
                    placeholder="Answer"
                    className="w-20 px-2.5 py-1.5 rounded bg-[#0B0D10] border border-[#232833] text-xs font-mono text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold"
                  >
                    Verify
                  </button>
                </div>
              </form>
            )}

            <div className="pt-2 border-t border-[#1D222B] space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-400 flex items-center gap-1.5 truncate">
                  <Globe2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="truncate font-mono">{currentStudioOrigin || currentStudioHost}</span>
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      void copyTextSafely(currentStudioOrigin || currentStudioHost);
                      setCopiedPublicLink(true);
                      setTimeout(() => setCopiedPublicLink(false), 2000);
                    }}
                    className="text-amber-300 hover:underline inline-flex items-center gap-1"
                  >
                    {copiedPublicLink ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span className="text-emerald-300">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy URL</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDomainTools((v) => !v)}
                    className="text-slate-400 hover:text-slate-200"
                  >
                    {showDomainTools ? 'Hide Setup' : 'Domain Setup'}
                  </button>
                </div>
              </div>

              {showDomainTools && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-1">
                  <span>Add "{currentStudioHost}" to Firebase &amp; reCAPTCHA Admin if needed:</span>
                  <div className="flex items-center gap-3">
                    <a
                      href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-amber-400 hover:underline inline-flex items-center gap-1"
                    >
                      <span>Firebase Domains</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href="https://www.google.com/recaptcha/admin"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-amber-400 hover:underline inline-flex items-center gap-1"
                    >
                      <span>reCAPTCHA Admin</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>

              {/* Persistent Invisible reCAPTCHA anchor when SmsVerification tab is not mounted */}
              {(activeSignedInAccount || authTab !== 'phone') && (
                <div id="recaptcha-container" ref={recaptchaContainerRef} />
              )}
            </div>

            {/* RIGHT COLUMN: Social Profile Studio (Live Card + Editor beside Registration/Sign-In) */}
            <div className="lg:col-span-6 space-y-4 lg:border-l lg:border-[#232833] lg:pl-5">
              {/* Live Social Media Profile Preview Card */}
              <div className="rounded-xl bg-[#0B0D10] border border-[#232833] overflow-hidden shadow-lg">
                <div
                  className={`relative h-24 bg-gradient-to-r ${activeCoverTheme.gradient} border-b border-[#232833] p-3 flex items-start justify-between`}
                >
                  <span className="px-2 py-0.5 rounded bg-black/45 border border-white/10 text-[10px] font-mono uppercase tracking-wider text-amber-200 flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-amber-400" />
                    <span>Live Social Card</span>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-black/45 border border-white/10 text-[10px] font-mono text-slate-200">
                    {activeCoverTheme.label}
                  </span>
                </div>

                <div className="px-4 pb-4">
                  <div className="-mt-10 flex items-end justify-between gap-3">
                    <div className="relative shrink-0">
                      {avatarUrl ? (
                        <img
                          src={avatarUrl}
                          alt={previewName}
                          className="w-20 h-20 rounded-full object-cover border-4 border-[#0B0D10] bg-[#13161B] shadow-lg"
                        />
                      ) : (
                        <div className="w-20 h-20 rounded-full border-4 border-[#0B0D10] bg-gradient-to-br from-amber-500/30 to-purple-600/30 flex items-center justify-center font-display text-lg font-bold text-amber-200 shadow-lg">
                          {previewInitials}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => avatarFileInputRef.current?.click()}
                        disabled={uploadingAvatar}
                        title="Upload profile picture"
                        aria-label="Upload profile picture"
                        className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 border-2 border-[#0B0D10] flex items-center justify-center shadow transition-colors"
                      >
                        <Camera className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-2 justify-end">
                      <span className="px-2.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-[11px] font-semibold uppercase tracking-wide text-amber-300">
                        {role === 'dj' ? 'Pro DJ' : role}
                      </span>
                      {buyMeSodaHandle.trim() && (
                        <span className="px-2 py-0.5 rounded bg-[#13161B] border border-[#232833] text-[11px] font-mono text-slate-300">
                          @{buyMeSodaHandle.trim().replace(/^@/, '')}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-2.5 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <h3 className="font-display text-base font-bold text-slate-100 truncate">
                        {previewName}
                      </h3>
                      {location.trim() && (
                        <span className="text-[11px] text-slate-400 flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-amber-400 shrink-0" />
                          <span>{location.trim()}</span>
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-300 leading-relaxed">
                      {bio.trim() ||
                        'Add a creator bio, genres, location, and links below so fans and collaborators can discover your sound.'}
                    </p>

                    {genres.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {genres.map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-0.5 rounded bg-[#161A22] border border-[#232833] text-[10px] font-mono text-amber-200 flex items-center gap-1"
                          >
                            <Music2 className="w-2.5 h-2.5 text-amber-400" />
                            <span>{tag}</span>
                          </span>
                        ))}
                      </div>
                    )}

                    {(website.trim() ||
                      instagramHandle.trim() ||
                      tiktokHandle.trim() ||
                      youtubeChannel.trim()) && (
                      <div className="flex flex-wrap items-center gap-2 pt-1.5 text-[11px] font-mono text-slate-400">
                        {website.trim() && (
                          <span className="inline-flex items-center gap-1 text-sky-300 truncate max-w-[200px]">
                            <Link2 className="w-3 h-3 shrink-0" />
                            <span className="truncate">{website.trim()}</span>
                          </span>
                        )}
                        {instagramHandle.trim() && (
                          <span className="px-1.5 py-0.5 rounded bg-[#13161B] border border-[#232833] text-pink-300">
                            IG @{instagramHandle.trim().replace(/^@/, '')}
                          </span>
                        )}
                        {tiktokHandle.trim() && (
                          <span className="px-1.5 py-0.5 rounded bg-[#13161B] border border-[#232833] text-cyan-300">
                            TT @{tiktokHandle.trim().replace(/^@/, '')}
                          </span>
                        )}
                        {youtubeChannel.trim() && (
                          <span className="px-1.5 py-0.5 rounded bg-[#13161B] border border-[#232833] text-rose-300">
                            YT {youtubeChannel.trim()}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Social Profile Editor Form */}
              <form onSubmit={handleSaveSideProfile} className="space-y-3.5">
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-slate-400">
                    Primary Studio Role
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'artist', label: 'Artist' },
                        { id: 'creator', label: 'Creator' },
                        { id: 'dj', label: 'Pro DJ' },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setRole(item.id)}
                        className={`min-h-[38px] py-1.5 px-2.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                          role === item.id
                            ? 'bg-amber-500/15 border-amber-500 text-amber-300'
                            : 'bg-[#0B0D10] border-[#232833] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Stage / Creator Name</label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g. DJ Kairo"
                      maxLength={80}
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">BuymeSoda Handle</label>
                    <input
                      type="text"
                      value={buyMeSodaHandle}
                      onChange={(e) => setBuyMeSodaHandle(e.target.value)}
                      placeholder="e.g. djkairo"
                      maxLength={80}
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                {/* Profile Picture Upload + URL + Cover Theme */}
                <div className="p-3 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-amber-400" />
                      <span>Profile Picture &amp; Cover Banner</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => avatarFileInputRef.current?.click()}
                        disabled={uploadingAvatar}
                        className="px-2.5 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-[11px] font-semibold flex items-center gap-1 transition-colors"
                      >
                        <Camera className="w-3 h-3" />
                        <span>{uploadingAvatar ? 'Processing...' : 'Upload Photo'}</span>
                      </button>
                      {avatarUrl && (
                        <button
                          type="button"
                          onClick={() => setAvatarUrl('')}
                          className="px-2 py-1 rounded bg-[#1B2028] hover:bg-red-950/50 border border-[#2A313E] text-[11px] text-slate-300 hover:text-red-300 transition-colors"
                        >
                          Remove
                        </button>
                      )}
                      <input
                        ref={avatarFileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleAvatarFileSelect}
                        className="hidden"
                      />
                    </div>
                  </div>

                  <input
                    type="url"
                    value={avatarUrl.startsWith('data:') ? '' : avatarUrl}
                    onChange={(e) => setAvatarUrl(e.target.value)}
                    placeholder={
                      avatarUrl.startsWith('data:')
                        ? 'Uploaded photo stored (paste URL here to replace)'
                        : 'Or paste profile image URL (https://...)'
                    }
                    className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-400">Banner Theme</span>
                    <div className="flex items-center gap-2">
                      {(Object.keys(COVER_THEMES) as ProfileCoverTheme[]).map((key) => {
                        const theme = COVER_THEMES[key];
                        const active = coverTheme === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setCoverTheme(key)}
                            title={theme.label}
                            aria-label={`Select ${theme.label} cover theme`}
                            className={`w-6 h-6 rounded-full ${theme.swatch} transition-transform ${
                              active ? `ring-2 ring-offset-2 ring-offset-[#0B0D10] ${theme.ring} scale-110` : 'opacity-70 hover:opacity-100'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Bio */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs text-slate-400">Creator Bio</label>
                    <span className="text-[10px] font-mono text-slate-500">{bio.length}/300</span>
                  </div>
                  <textarea
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    rows={2}
                    maxLength={300}
                    placeholder="Afrobeats producer, DJ, and short-form music creator..."
                    className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>

                {/* Location & Website */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Location / City</label>
                    <input
                      type="text"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      placeholder="e.g. Nairobi, Kenya"
                      maxLength={80}
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Website / Linktree</label>
                    <input
                      type="text"
                      value={website}
                      onChange={(e) => setWebsite(e.target.value)}
                      placeholder="https://linktr.ee/yourname"
                      maxLength={200}
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                {/* Music Genres / Vibes */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs text-slate-400">Sounds &amp; Genres (up to 8)</label>
                    <span className="text-[10px] font-mono text-slate-500">{genres.length}/8</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {SUGGESTED_GENRES.map((tag) => {
                      const active = genres.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => handleToggleGenre(tag)}
                          className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors ${
                            active
                              ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                              : 'bg-[#0B0D10] border-[#232833] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {active ? `✓ ${tag}` : `+ ${tag}`}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={customGenreInput}
                      onChange={(e) => setCustomGenreInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomGenre();
                        }
                      }}
                      placeholder="Add custom genre tag (e.g. Synthwave)"
                      maxLength={32}
                      className="flex-1 min-h-[36px] px-2.5 py-1 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomGenre}
                      className="px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs text-amber-300 font-medium whitespace-nowrap"
                    >
                      Add Tag
                    </button>
                  </div>
                </div>

                {/* Social Media Handles */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Instagram</label>
                    <input
                      type="text"
                      value={instagramHandle}
                      onChange={(e) => setInstagramHandle(e.target.value)}
                      placeholder="@artist"
                      maxLength={80}
                      className="w-full min-h-[36px] px-2.5 py-1 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">TikTok</label>
                    <input
                      type="text"
                      value={tiktokHandle}
                      onChange={(e) => setTiktokHandle(e.target.value)}
                      placeholder="@artist"
                      maxLength={80}
                      className="w-full min-h-[36px] px-2.5 py-1 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">YouTube</label>
                    <input
                      type="text"
                      value={youtubeChannel}
                      onChange={(e) => setYoutubeChannel(e.target.value)}
                      placeholder="Channel name"
                      maxLength={120}
                      className="w-full min-h-[36px] px-2.5 py-1 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[42px] py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition-colors disabled:opacity-50"
                >
                  {loading
                    ? 'Saving...'
                    : user
                    ? 'Save Social Profile'
                    : 'Save Profile Draft (Syncs on Sign-In)'}
                </button>
              </form>

              {/* Portable Profile Backup & Restore */}
              <div className="p-3 rounded-xl bg-[#0B0D10] border border-[#232833] flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs">
                  <div className="font-semibold text-slate-200">Portable Profile Backup</div>
                  <div className="text-[11px] text-slate-400">
                    Export or restore your social studio profile (.json)
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportStudioBackup}
                    className="px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs text-amber-300 font-medium flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => backupFileInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs text-slate-200 font-medium flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Restore</span>
                  </button>
                  <input
                    ref={backupFileInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleImportStudioBackup}
                    className="hidden"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
