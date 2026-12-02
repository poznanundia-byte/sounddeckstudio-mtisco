import { initializeApp } from 'firebase/app';
import {
  initializeAppCheck,
  ReCaptchaV3Provider,
  type AppCheck,
} from 'firebase/app-check';
import {
  getAuth,
  GoogleAuthProvider,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  linkWithPhoneNumber,
  multiFactor,
  getMultiFactorResolver,
  PhoneAuthProvider,
  PhoneMultiFactorGenerator,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  reload,
  signOut,
  updateProfile,
  setPersistence,
  browserLocalPersistence,
  type ConfirmationResult,
  type MultiFactorError,
  type MultiFactorResolver,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  memoryLocalCache,
  doc,
  getDoc,
  getDocs,
  getDocFromServer,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  collection,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { getStorage, ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
function createResilientFirestore() {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          experimentalForceLongPolling: true,
          localCache: memoryLocalCache(),
        },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      return getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
}
export const db = createResilientFirestore();
export const auth = getAuth(app);
export const storage = getStorage(app);

export const RECAPTCHA_SITE_KEY = (
  import.meta.env.VITE_RECAPTCHA_SITE_KEY ||
  firebaseConfig.recaptchaSiteKey ||
  '6Lek_SUuAAAAAGVy7-8WIz_NrXlSKjEQ--te9Vmx'
).trim();

let appCheckInstance: AppCheck | null = null;

export function initFirebaseAppCheck(): AppCheck | null {
  if (appCheckInstance || typeof window === 'undefined' || !RECAPTCHA_SITE_KEY) {
    return appCheckInstance;
  }
  const appCheckEnabled =
    import.meta.env.VITE_ENABLE_FIREBASE_APP_CHECK === 'true' ||
    Boolean(firebaseConfig.recaptchaSiteKey);
  if (!appCheckEnabled) {
    return null;
  }
  try {
    appCheckInstance = initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(RECAPTCHA_SITE_KEY),
      isTokenAutoRefreshEnabled: true,
    });
    return appCheckInstance;
  } catch {
    return null;
  }
}

initFirebaseAppCheck();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch {
    // Silently handled: Firestore operates in resilient offline-first mode
  }
}
testConnection();

export type CreatorRole = 'artist' | 'creator' | 'dj';

export type ProfileCoverTheme = 'amber' | 'violet' | 'emerald' | 'crimson' | 'midnight';

export interface CreatorProfile {
  uid: string;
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
  spotifyHandle?: string;
}

export interface CreatorPrivateInfo {
  uid: string;
  email?: string;
  phone?: string;
  phoneCountryCode?: string;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  mfaEnrolled?: boolean;
  instagramHandle?: string;
  facebookPage?: string;
  tiktokHandle?: string;
  whatsappNumber?: string;
  youtubeChannel?: string;
  spotifyHandle?: string;
}

export interface SavedMusicProject {
  id: string;
  ownerId: string;
  title: string;
  category?: 'beat' | 'recording' | 'song';
  genre: string;
  bpm: number;
  musicalKey?: string;
  timeSignature?: string;
  lyrics?: string;
  alignmentNotes?: string;
  kitName?: string;
  studioStateJson?: string;
  updatedAtMs?: number;
}

export interface SavedSocialCampaign {
  id: string;
  ownerId: string;
  platform: 'instagram' | 'facebook' | 'tiktok' | 'whatsapp' | 'youtube';
  headline: string;
  caption: string;
  trackTitle?: string;
}

export interface SodaSupportRecord {
  id: string;
  supporterId: string;
  supporterName: string;
  recipientHandle: string;
  recipientRole: 'artist' | 'creator' | 'dj' | 'owner';
  sodaCount: number;
  amountUsd: number;
  message?: string;
}

export interface PadSampleAssignment {
  id: string;
  ownerId: string;
  padId: string;
  sampleName: string;
  sourceType: 'catalog' | 'custom_audio';
  sourceTrackId: string;
  grooveStyle: import('./audio/studioAudio').GlobalGrooveStyle;
  bpm: number;
  sliceStartSec: number;
  sliceDurationSec: number;
  audioBase64?: string;
}

// Auth helpers
export async function signInWithGooglePopup(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  provider.setCustomParameters({
    prompt: 'select_account',
  });
  const res = await signInWithPopup(auth, provider);
  return res.user;
}

export async function signInWithGoogleRedirectFallback(): Promise<void> {
  try {
    sessionStorage.setItem('sounddeck_oauth_pending', 'true');
    localStorage.setItem('sounddeck_oauth_pending', 'true');
    localStorage.setItem('sounddeck_oauth_timestamp', String(Date.now()));
    const url = new URL(window.location.href);
    url.searchParams.set('oauth_redirect', '1');
    window.history.replaceState({}, '', url.toString());
  } catch {
    // ignore storage errors
  }
  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  provider.setCustomParameters({
    prompt: 'select_account',
  });
  await setPersistence(auth, browserLocalPersistence).catch(() => {});
  await signInWithRedirect(auth, provider);
}

export async function resolveGoogleRedirectSignIn(): Promise<User | null> {
  try {
    const res = await getRedirectResult(auth);
    if (res?.user) {
      try {
        sessionStorage.removeItem('sounddeck_oauth_pending');
        localStorage.removeItem('sounddeck_oauth_pending');
        localStorage.removeItem('sounddeck_oauth_timestamp');
        const url = new URL(window.location.href);
        url.searchParams.delete('oauth_redirect');
        window.history.replaceState({}, '', url.toString());
      } catch {}
      return res.user;
    }

    const isPending =
      sessionStorage.getItem('sounddeck_oauth_pending') === 'true' ||
      localStorage.getItem('sounddeck_oauth_pending') === 'true' ||
      window.location.search.includes('oauth_redirect=1');

    if (isPending) {
      // Check timestamp to avoid stale pending states (> 10 minutes)
      const tsStr = localStorage.getItem('sounddeck_oauth_timestamp');
      const ts = tsStr ? Number(tsStr) : 0;
      const isStale = ts && Date.now() - ts > 10 * 60 * 1000;

      if (isStale) {
        try {
          sessionStorage.removeItem('sounddeck_oauth_pending');
          localStorage.removeItem('sounddeck_oauth_pending');
          localStorage.removeItem('sounddeck_oauth_timestamp');
          const url = new URL(window.location.href);
          url.searchParams.delete('oauth_redirect');
          window.history.replaceState({}, '', url.toString());
        } catch {}
        return null;
      }

      const curUser = auth.currentUser;
      if (curUser) {
        try {
          sessionStorage.removeItem('sounddeck_oauth_pending');
          localStorage.removeItem('sounddeck_oauth_pending');
          localStorage.removeItem('sounddeck_oauth_timestamp');
          const url = new URL(window.location.href);
          url.searchParams.delete('oauth_redirect');
          window.history.replaceState({}, '', url.toString());
        } catch {}
        try {
          await curUser.getIdToken(true);
        } catch {}
        return curUser;
      }

      // Fallback logic: attempt silent re-authentication / token refresh if initial redirect session is not found
      if (typeof (auth as unknown as { authStateReady?: () => Promise<void> }).authStateReady === 'function') {
        await (auth as unknown as { authStateReady: () => Promise<void> }).authStateReady();
        const readyUser = auth.currentUser;
        if (readyUser) {
          try {
            sessionStorage.removeItem('sounddeck_oauth_pending');
            localStorage.removeItem('sounddeck_oauth_pending');
            localStorage.removeItem('sounddeck_oauth_timestamp');
            const url = new URL(window.location.href);
            url.searchParams.delete('oauth_redirect');
            window.history.replaceState({}, '', url.toString());
          } catch {}
          try {
            await readyUser.getIdToken(true);
          } catch {}
          return readyUser;
        }
      }

      // Additional delay check for mobile browsers where redirect result or user state is async
      await new Promise((resolve) => window.setTimeout(resolve, 800));
      const delayedUser = auth.currentUser;
      if (delayedUser) {
        try {
          sessionStorage.removeItem('sounddeck_oauth_pending');
          localStorage.removeItem('sounddeck_oauth_pending');
          localStorage.removeItem('sounddeck_oauth_timestamp');
          const url = new URL(window.location.href);
          url.searchParams.delete('oauth_redirect');
          window.history.replaceState({}, '', url.toString());
        } catch {}
        try {
          await delayedUser.getIdToken(true);
        } catch {}
        return delayedUser;
      }
    }

    return null;
  } catch {
    return null;
  }
}

export async function registerWithEmail(
  email: string,
  password: string,
  displayName: string
): Promise<User> {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  if (displayName.trim()) {
    try {
      await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 80) });
    } catch {
      // Non-fatal
    }
  }
  try {
    await sendEmailVerification(cred.user);
  } catch {
    // Non-fatal: allow user to proceed even if verification email rate-limits
  }
  return cred.user;
}

export async function loginWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email, password);
  return cred.user;
}

export async function sendPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim().toLowerCase());
}

declare global {
  interface Window {
    recaptchaVerifier?: RecaptchaVerifier;
    confirmationResult?: ConfirmationResult;
  }
}

let activePhoneRecaptchaVerifier: RecaptchaVerifier | null = null;

export function clearPhoneRecaptcha(): void {
  const existing =
    activePhoneRecaptchaVerifier || (typeof window !== 'undefined' ? window.recaptchaVerifier : null);
  if (existing) {
    try {
      existing.clear();
    } catch {
      // ignore stale verifier clear error
    }
  }
  activePhoneRecaptchaVerifier = null;
  if (typeof window !== 'undefined') {
    window.recaptchaVerifier = undefined;
  }
  if (typeof document !== 'undefined') {
    const container = document.getElementById('recaptcha-container');
    if (container) container.innerHTML = '';
  }
}

export function setupRecaptcha(containerId = 'recaptcha-container'): RecaptchaVerifier {
  if (typeof window === 'undefined') {
    throw new Error('Firebase reCAPTCHA requires a browser environment.');
  }
  const containerEl = typeof document !== 'undefined' ? document.getElementById(containerId) : null;
  if (window.recaptchaVerifier && containerEl && containerEl.childElementCount === 0) {
    clearPhoneRecaptcha();
  }
  if (!window.recaptchaVerifier) {
    const verifier = new RecaptchaVerifier(auth, containerId, {
      size: 'invisible',
    });
    window.recaptchaVerifier = verifier;
    activePhoneRecaptchaVerifier = verifier;
  }
  return window.recaptchaVerifier;
}

export function createPhoneRecaptcha(containerId = 'recaptcha-container'): RecaptchaVerifier {
  clearPhoneRecaptcha();
  const host = document.getElementById(containerId);
  let targetIdOrElement: string | HTMLElement = containerId;
  if (host) {
    host.innerHTML = '';
    const slot = document.createElement('div');
    slot.id = `${containerId}_slot_${Date.now()}`;
    host.appendChild(slot);
    targetIdOrElement = slot;
  }
  const verifier = new RecaptchaVerifier(auth, targetIdOrElement, { size: 'invisible' });
  window.recaptchaVerifier = verifier;
  activePhoneRecaptchaVerifier = verifier;
  return verifier;
}

export async function sendSmsCode(phoneNumber: string): Promise<ConfirmationResult> {
  try {
    setupRecaptcha('recaptcha-container');
    const appVerifier = window.recaptchaVerifier!;
    const confirmationResult = await signInWithPhoneNumber(auth, phoneNumber, appVerifier);
    window.confirmationResult = confirmationResult;
    return confirmationResult;
  } catch (error) {
    clearPhoneRecaptcha();
    throw error;
  }
}

export async function verifySmsCode(otpCode: string): Promise<User> {
  if (!window.confirmationResult) {
    throw new Error('No active SMS verification session found. Tap Send SMS Code first.');
  }
  const result = await window.confirmationResult.confirm(otpCode);
  return result.user;
}

export async function startPhoneSignIn(
  phoneNumber: string,
  verifier: RecaptchaVerifier
): Promise<ConfirmationResult> {
  const confirmationResult = await signInWithPhoneNumber(auth, phoneNumber, verifier);
  if (typeof window !== 'undefined') {
    window.confirmationResult = confirmationResult;
  }
  return confirmationResult;
}

export async function linkPhoneToCurrentUser(
  user: User,
  phoneNumber: string,
  verifier: RecaptchaVerifier
): Promise<ConfirmationResult> {
  const confirmationResult = await linkWithPhoneNumber(user, phoneNumber, verifier);
  if (typeof window !== 'undefined') {
    window.confirmationResult = confirmationResult;
  }
  return confirmationResult;
}

export async function resendFirebaseEmailVerification(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function reloadCurrentUser(user: User): Promise<User> {
  await reload(user);
  return auth.currentUser || user;
}

export async function startPhoneMfaEnrollment(
  user: User,
  phoneNumber: string,
  verifier: RecaptchaVerifier
): Promise<string> {
  const session = await multiFactor(user).getSession();
  const phoneAuthProvider = new PhoneAuthProvider(auth);
  return phoneAuthProvider.verifyPhoneNumber({ phoneNumber, session }, verifier);
}

export async function finishPhoneMfaEnrollment(
  user: User,
  verificationId: string,
  smsCode: string,
  displayName = 'Mobile 2FA'
): Promise<void> {
  const cred = PhoneAuthProvider.credential(verificationId, smsCode);
  const assertion = PhoneMultiFactorGenerator.assertion(cred);
  await multiFactor(user).enroll(assertion, displayName);
}

export async function unenrollPhoneMfaFactor(user: User, factorUid: string): Promise<void> {
  await multiFactor(user).unenroll(factorUid);
}

export function getEnrolledMfaFactors(user: User | null) {
  if (!user) return [];
  try {
    return multiFactor(user).enrolledFactors || [];
  } catch {
    return [];
  }
}

export function extractMultiFactorResolver(error: unknown): MultiFactorResolver | null {
  try {
    const code = (error as { code?: string })?.code;
    if (code === 'auth/multi-factor-auth-required') {
      return getMultiFactorResolver(auth, error as MultiFactorError);
    }
  } catch {
    // ignore
  }
  return null;
}

export async function startMfaChallengeSms(
  resolver: MultiFactorResolver,
  hintIndex: number,
  verifier: RecaptchaVerifier
): Promise<string> {
  const hint = resolver.hints[hintIndex] || resolver.hints[0];
  if (!hint) {
    throw new Error('No enrolled MFA phone factor available.');
  }
  const phoneAuthProvider = new PhoneAuthProvider(auth);
  return phoneAuthProvider.verifyPhoneNumber(
    { multiFactorHint: hint, session: resolver.session },
    verifier
  );
}

export async function confirmMfaChallengeSms(
  resolver: MultiFactorResolver,
  verificationId: string,
  smsCode: string
): Promise<User> {
  const cred = PhoneAuthProvider.credential(verificationId, smsCode);
  const assertion = PhoneMultiFactorGenerator.assertion(cred);
  const res = await resolver.resolveSignIn(assertion);
  return res.user;
}

export async function logoutUser(): Promise<void> {
  await signOut(auth);
}

// Firestore profile & private info (with local backup resilience for offline / static deploys)
export function saveLocalProfileBackup(uid: string, profile: CreatorProfile): void {
  try {
    localStorage.setItem(`sounddeck_profile_${uid}`, JSON.stringify(profile));
  } catch {
    // Ignore quota errors
  }
}

export function getLocalProfileBackup(uid: string): CreatorProfile | null {
  try {
    const raw = localStorage.getItem(`sounddeck_profile_${uid}`);
    if (!raw) return null;
    return JSON.parse(raw) as CreatorProfile;
  } catch {
    return null;
  }
}

export async function upsertCreatorProfile(
  uid: string,
  data: {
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
    spotifyHandle?: string;
  }
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const safeName = data.displayName.trim().slice(0, 80) || 'Creator';
  const safeSoda = (data.buyMeSodaHandle || '').trim().slice(0, 80);
  const safeBio = (data.bio || '').trim().slice(0, 300);
  const safeAvatar = (data.avatarUrl || '').trim().slice(0, 45000);
  const safeCoverTheme: ProfileCoverTheme =
    data.coverTheme && ['amber', 'violet', 'emerald', 'crimson', 'midnight'].includes(data.coverTheme)
      ? data.coverTheme
      : 'amber';
  const safeLocation = (data.location || '').trim().slice(0, 80);
  const safeWebsite = (data.website || '').trim().slice(0, 200);
  const safeGenres = Array.isArray(data.genres)
    ? Array.from(new Set(data.genres.map((g) => String(g).trim().slice(0, 32)).filter(Boolean))).slice(0, 8)
    : [];
  const safeIg = (data.instagramHandle || '').trim().slice(0, 80);
  const safeTt = (data.tiktokHandle || '').trim().slice(0, 80);
  const safeYt = (data.youtubeChannel || '').trim().slice(0, 120);
  const safeSp = (data.spotifyHandle || '').trim().slice(0, 120);

  saveLocalProfileBackup(uid, {
    uid,
    displayName: safeName,
    role: data.role,
    buyMeSodaHandle: safeSoda,
    bio: safeBio,
    avatarUrl: safeAvatar,
    coverTheme: safeCoverTheme,
    location: safeLocation,
    website: safeWebsite,
    genres: safeGenres,
    instagramHandle: safeIg,
    tiktokHandle: safeTt,
    youtubeChannel: safeYt,
    spotifyHandle: safeSp,
  });

  try {
    const snap = await getDoc(ref);
    const payload = {
      displayName: safeName,
      role: data.role,
      buyMeSodaHandle: safeSoda,
      bio: safeBio,
      avatarUrl: safeAvatar,
      coverTheme: safeCoverTheme,
      location: safeLocation,
      website: safeWebsite,
      genres: safeGenres,
      instagramHandle: safeIg,
      tiktokHandle: safeTt,
      youtubeChannel: safeYt,
      spotifyHandle: safeSp,
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        uid,
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getCreatorProfile(uid: string): Promise<CreatorProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      uid: d.uid,
      displayName: d.displayName,
      role: d.role,
      buyMeSodaHandle: d.buyMeSodaHandle,
      bio: d.bio,
      avatarUrl: d.avatarUrl,
      coverTheme: d.coverTheme,
      location: d.location,
      website: d.website,
      genres: Array.isArray(d.genres) ? d.genres : undefined,
      instagramHandle: d.instagramHandle,
      tiktokHandle: d.tiktokHandle,
      youtubeChannel: d.youtubeChannel,
      spotifyHandle: d.spotifyHandle,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function upsertPrivateInfo(
  uid: string,
  info: Partial<Omit<CreatorPrivateInfo, 'uid'>>
): Promise<void> {
  const path = `users/${uid}/private/info`;
  const ref = doc(db, 'users', uid, 'private', 'info');
  try {
    const snap = await getDoc(ref);
    const prev = snap.exists() ? snap.data() : {};
    await setDoc(ref, {
      uid,
      email: (info.email ?? prev.email ?? '').slice(0, 160),
      phone: (info.phone ?? prev.phone ?? '').slice(0, 40),
      phoneCountryCode: (info.phoneCountryCode ?? prev.phoneCountryCode ?? '').slice(0, 10),
      emailVerified: Boolean(info.emailVerified ?? prev.emailVerified ?? false),
      phoneVerified: Boolean(info.phoneVerified ?? prev.phoneVerified ?? false),
      mfaEnrolled: Boolean(info.mfaEnrolled ?? prev.mfaEnrolled ?? false),
      instagramHandle: (info.instagramHandle ?? prev.instagramHandle ?? '').slice(0, 80),
      facebookPage: (info.facebookPage ?? prev.facebookPage ?? '').slice(0, 120),
      tiktokHandle: (info.tiktokHandle ?? prev.tiktokHandle ?? '').slice(0, 80),
      whatsappNumber: (info.whatsappNumber ?? prev.whatsappNumber ?? '').slice(0, 40),
      youtubeChannel: (info.youtubeChannel ?? prev.youtubeChannel ?? '').slice(0, 120),
      spotifyHandle: (info.spotifyHandle ?? prev.spotifyHandle ?? '').slice(0, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getPrivateInfo(uid: string): Promise<CreatorPrivateInfo | null> {
  const path = `users/${uid}/private/info`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      uid: d.uid,
      email: d.email,
      phone: d.phone,
      phoneCountryCode: d.phoneCountryCode,
      emailVerified: Boolean(d.emailVerified),
      phoneVerified: Boolean(d.phoneVerified),
      mfaEnrolled: Boolean(d.mfaEnrolled),
      instagramHandle: d.instagramHandle,
      facebookPage: d.facebookPage,
      tiktokHandle: d.tiktokHandle,
      whatsappNumber: d.whatsappNumber,
      youtubeChannel: d.youtubeChannel,
      spotifyHandle: d.spotifyHandle,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export type AutoPostProvider = 'zapier' | 'ifttt' | 'make' | 'n8n' | 'custom';

export type AutoPostScheduleMode = 'immediate' | 'scheduled';

export interface SocialSyncConfig {
  autoPublishTracks: boolean;
  autoPublishReels: boolean;
  includeSodaCard: boolean;
  instagramEnabled: boolean;
  tiktokEnabled: boolean;
  soundcloudEnabled: boolean;
  facebookEnabled: boolean;
  whatsappEnabled: boolean;
  youtubeEnabled: boolean;
  spotifyEnabled?: boolean;
  syncMetaPublicActivity?: boolean;
  syncSpotifyMetadata?: boolean;
  soundcloudHandle: string;
  youtubeChannel: string;
  spotifyHandle?: string;
  autoPostEnabled: boolean;
  autoPostProvider: AutoPostProvider;
  autoPostWebhookUrl: string;
  autoPostSyndicateTargets: string[];
  autoPostScheduleMode?: AutoPostScheduleMode;
  autoPostScheduledForMs?: number;
}

export const DEFAULT_SOCIAL_SYNC_CONFIG: SocialSyncConfig = {
  autoPublishTracks: true,
  autoPublishReels: true,
  includeSodaCard: true,
  instagramEnabled: true,
  tiktokEnabled: true,
  soundcloudEnabled: true,
  facebookEnabled: true,
  whatsappEnabled: true,
  youtubeEnabled: true,
  spotifyEnabled: true,
  syncMetaPublicActivity: true,
  syncSpotifyMetadata: true,
  soundcloudHandle: '',
  youtubeChannel: '',
  spotifyHandle: '',
  autoPostEnabled: false,
  autoPostProvider: 'zapier',
  autoPostWebhookUrl: '',
  autoPostSyndicateTargets: ['instagram', 'x', 'whatsapp', 'youtube', 'tiktok', 'snapchat'],
  autoPostScheduleMode: 'immediate',
  autoPostScheduledForMs: 0,
};

const VALID_AUTOPOST_PROVIDERS: readonly AutoPostProvider[] = ['zapier', 'ifttt', 'make', 'n8n', 'custom'];

function normalizeAutoPostProvider(val: unknown): AutoPostProvider {
  return typeof val === 'string' && (VALID_AUTOPOST_PROVIDERS as readonly string[]).includes(val)
    ? (val as AutoPostProvider)
    : 'zapier';
}

function normalizeAutoPostScheduleMode(val: unknown): AutoPostScheduleMode {
  return val === 'scheduled' ? 'scheduled' : 'immediate';
}

function normalizeAutoPostScheduledForMs(val: unknown): number {
  const num = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(num) && num >= 0 ? Math.round(num) : 0;
}

function normalizeSyndicateTargets(val: unknown): string[] {
  if (!Array.isArray(val)) {
    return [...DEFAULT_SOCIAL_SYNC_CONFIG.autoPostSyndicateTargets];
  }
  return val
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim().slice(0, 32))
    .slice(0, 15);
}

export async function upsertSocialSyncConfig(
  uid: string,
  config: SocialSyncConfig
): Promise<void> {
  const path = `users/${uid}/private/social_sync`;
  const ref = doc(db, 'users', uid, 'private', 'social_sync');
  try {
    await setDoc(ref, {
      uid,
      autoPublishTracks: Boolean(config.autoPublishTracks),
      autoPublishReels: Boolean(config.autoPublishReels),
      includeSodaCard: Boolean(config.includeSodaCard),
      instagramEnabled: Boolean(config.instagramEnabled),
      tiktokEnabled: Boolean(config.tiktokEnabled),
      soundcloudEnabled: Boolean(config.soundcloudEnabled),
      facebookEnabled: Boolean(config.facebookEnabled),
      whatsappEnabled: Boolean(config.whatsappEnabled),
      youtubeEnabled: Boolean(config.youtubeEnabled),
      spotifyEnabled: config.spotifyEnabled === undefined ? true : Boolean(config.spotifyEnabled),
      syncMetaPublicActivity:
        config.syncMetaPublicActivity === undefined ? true : Boolean(config.syncMetaPublicActivity),
      syncSpotifyMetadata:
        config.syncSpotifyMetadata === undefined ? true : Boolean(config.syncSpotifyMetadata),
      soundcloudHandle: (config.soundcloudHandle || '').trim().slice(0, 80),
      youtubeChannel: (config.youtubeChannel || '').trim().slice(0, 120),
      spotifyHandle: (config.spotifyHandle || '').trim().slice(0, 120),
      autoPostEnabled: Boolean(config.autoPostEnabled),
      autoPostProvider: normalizeAutoPostProvider(config.autoPostProvider),
      autoPostWebhookUrl: (config.autoPostWebhookUrl || '').trim().slice(0, 400),
      autoPostSyndicateTargets: normalizeSyndicateTargets(config.autoPostSyndicateTargets),
      autoPostScheduleMode: normalizeAutoPostScheduleMode(config.autoPostScheduleMode),
      autoPostScheduledForMs: normalizeAutoPostScheduledForMs(config.autoPostScheduledForMs),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeSocialSyncConfig(
  uid: string,
  onData: (config: SocialSyncConfig | null) => void
): Unsubscribe {
  const path = `users/${uid}/private/social_sync`;
  const ref = doc(db, 'users', uid, 'private', 'social_sync');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data();
      onData({
        autoPublishTracks: Boolean(d.autoPublishTracks),
        autoPublishReels: Boolean(d.autoPublishReels),
        includeSodaCard: Boolean(d.includeSodaCard),
        instagramEnabled: Boolean(d.instagramEnabled),
        tiktokEnabled: Boolean(d.tiktokEnabled),
        soundcloudEnabled: Boolean(d.soundcloudEnabled),
        facebookEnabled: Boolean(d.facebookEnabled),
        whatsappEnabled: Boolean(d.whatsappEnabled),
        youtubeEnabled: d.youtubeEnabled === undefined ? true : Boolean(d.youtubeEnabled),
        spotifyEnabled: d.spotifyEnabled === undefined ? true : Boolean(d.spotifyEnabled),
        syncMetaPublicActivity:
          d.syncMetaPublicActivity === undefined ? true : Boolean(d.syncMetaPublicActivity),
        syncSpotifyMetadata:
          d.syncSpotifyMetadata === undefined ? true : Boolean(d.syncSpotifyMetadata),
        soundcloudHandle: typeof d.soundcloudHandle === 'string' ? d.soundcloudHandle : '',
        youtubeChannel: typeof d.youtubeChannel === 'string' ? d.youtubeChannel : '',
        spotifyHandle: typeof d.spotifyHandle === 'string' ? d.spotifyHandle : '',
        autoPostEnabled: Boolean(d.autoPostEnabled),
        autoPostProvider: normalizeAutoPostProvider(d.autoPostProvider),
        autoPostWebhookUrl: typeof d.autoPostWebhookUrl === 'string' ? d.autoPostWebhookUrl : '',
        autoPostSyndicateTargets: normalizeSyndicateTargets(d.autoPostSyndicateTargets),
        autoPostScheduleMode: normalizeAutoPostScheduleMode(d.autoPostScheduleMode),
        autoPostScheduledForMs: normalizeAutoPostScheduledForMs(d.autoPostScheduledForMs),
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function getSocialSyncConfigOnce(uid: string): Promise<SocialSyncConfig | null> {
  const path = `users/${uid}/private/social_sync`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'social_sync'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      autoPublishTracks: Boolean(d.autoPublishTracks),
      autoPublishReels: Boolean(d.autoPublishReels),
      includeSodaCard: Boolean(d.includeSodaCard),
      instagramEnabled: Boolean(d.instagramEnabled),
      tiktokEnabled: Boolean(d.tiktokEnabled),
      soundcloudEnabled: Boolean(d.soundcloudEnabled),
      facebookEnabled: Boolean(d.facebookEnabled),
      whatsappEnabled: Boolean(d.whatsappEnabled),
      youtubeEnabled: d.youtubeEnabled === undefined ? true : Boolean(d.youtubeEnabled),
      spotifyEnabled: d.spotifyEnabled === undefined ? true : Boolean(d.spotifyEnabled),
      syncMetaPublicActivity:
        d.syncMetaPublicActivity === undefined ? true : Boolean(d.syncMetaPublicActivity),
      syncSpotifyMetadata:
        d.syncSpotifyMetadata === undefined ? true : Boolean(d.syncSpotifyMetadata),
      soundcloudHandle: typeof d.soundcloudHandle === 'string' ? d.soundcloudHandle : '',
      youtubeChannel: typeof d.youtubeChannel === 'string' ? d.youtubeChannel : '',
      spotifyHandle: typeof d.spotifyHandle === 'string' ? d.spotifyHandle : '',
      autoPostEnabled: Boolean(d.autoPostEnabled),
      autoPostProvider: normalizeAutoPostProvider(d.autoPostProvider),
      autoPostWebhookUrl: typeof d.autoPostWebhookUrl === 'string' ? d.autoPostWebhookUrl : '',
      autoPostSyndicateTargets: normalizeSyndicateTargets(d.autoPostSyndicateTargets),
      autoPostScheduleMode: normalizeAutoPostScheduleMode(d.autoPostScheduleMode),
      autoPostScheduledForMs: normalizeAutoPostScheduledForMs(d.autoPostScheduledForMs),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveMusicProject(
  ownerId: string,
  payload: {
    title: string;
    category?: 'beat' | 'recording' | 'song';
    genre: string;
    bpm: number;
    musicalKey?: string;
    timeSignature?: string;
    lyrics?: string;
    alignmentNotes?: string;
    kitName?: string;
    studioStateJson?: string;
  }
): Promise<string> {
  const path = 'projects';
  try {
    const docData: Record<string, unknown> = {
      ownerId,
      title: payload.title.trim().slice(0, 120) || 'Untitled Studio Session',
      category: payload.category || 'song',
      genre: payload.genre.trim().slice(0, 60) || 'Afrobeat',
      bpm: Math.min(240, Math.max(40, Number(payload.bpm) || 112)),
      musicalKey: (payload.musicalKey || 'A minor').slice(0, 32),
      timeSignature: (payload.timeSignature || '4/4').slice(0, 16),
      lyrics: (payload.lyrics || '').slice(0, 8000),
      alignmentNotes: (payload.alignmentNotes || '').slice(0, 4000),
      kitName: (payload.kitName || '').slice(0, 60),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (payload.studioStateJson) {
      docData.studioStateJson = payload.studioStateJson.slice(0, 120000);
    }
    const docRef = await addDoc(collection(db, 'projects'), docData);
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMusicProject(
  projectId: string,
  payload: Partial<{
    title: string;
    category: 'beat' | 'recording' | 'song';
    genre: string;
    bpm: number;
    musicalKey: string;
    timeSignature: string;
    lyrics: string;
    alignmentNotes: string;
    kitName: string;
    studioStateJson: string;
  }>
): Promise<void> {
  const path = `projects/${projectId}`;
  try {
    const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (payload.title !== undefined) patch.title = payload.title.trim().slice(0, 120) || 'Untitled Project';
    if (payload.category !== undefined) patch.category = payload.category;
    if (payload.genre !== undefined) patch.genre = payload.genre.trim().slice(0, 60) || 'Afrobeat';
    if (payload.bpm !== undefined) patch.bpm = Math.min(240, Math.max(40, Number(payload.bpm) || 112));
    if (payload.musicalKey !== undefined) patch.musicalKey = payload.musicalKey.slice(0, 32);
    if (payload.timeSignature !== undefined) patch.timeSignature = payload.timeSignature.slice(0, 16);
    if (payload.lyrics !== undefined) patch.lyrics = payload.lyrics.slice(0, 8000);
    if (payload.alignmentNotes !== undefined) patch.alignmentNotes = payload.alignmentNotes.slice(0, 4000);
    if (payload.kitName !== undefined) patch.kitName = payload.kitName.slice(0, 60);
    if (payload.studioStateJson !== undefined) patch.studioStateJson = payload.studioStateJson.slice(0, 120000);
    await updateDoc(doc(db, 'projects', projectId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function duplicateMusicProject(
  ownerId: string,
  source: SavedMusicProject
): Promise<string> {
  return saveMusicProject(ownerId, {
    title: `${source.title} (Copy)`.slice(0, 120),
    category: source.category || 'song',
    genre: source.genre,
    bpm: source.bpm,
    musicalKey: source.musicalKey || 'A minor',
    timeSignature: source.timeSignature || '4/4',
    lyrics: source.lyrics || '',
    alignmentNotes: source.alignmentNotes || '',
    kitName: source.kitName || '',
    studioStateJson: source.studioStateJson,
  });
}

export async function removeMusicProject(projectId: string): Promise<void> {
  const path = `projects/${projectId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeUserProjects(
  ownerId: string,
  onData: (items: SavedMusicProject[]) => void
): Unsubscribe {
  const path = 'projects';
  const q = query(
    collection(db, 'projects'),
    where('ownerId', '==', ownerId)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: d.id,
            ...(raw as Omit<SavedMusicProject, 'id' | 'updatedAtMs'>),
            updatedAtMs: raw.updatedAt?.toMillis?.() ?? Date.now(),
          };
        })
        .sort((a, b) => (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0));
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function saveSocialCampaign(
  ownerId: string,
  payload: {
    platform: 'instagram' | 'facebook' | 'tiktok' | 'whatsapp' | 'youtube';
    headline: string;
    caption: string;
    trackTitle?: string;
  }
): Promise<void> {
  const path = 'social_campaigns';
  try {
    await addDoc(collection(db, 'social_campaigns'), {
      ownerId,
      platform: payload.platform,
      headline: payload.headline.trim().slice(0, 140) || 'Studio Release',
      caption: payload.caption.trim().slice(0, 2200) || 'New drop out now.',
      trackTitle: (payload.trackTitle || '').trim().slice(0, 120),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeUserCampaigns(
  ownerId: string,
  onData: (items: SavedSocialCampaign[]) => void
): Unsubscribe {
  const path = 'social_campaigns';
  const q = query(
    collection(db, 'social_campaigns'),
    where('ownerId', '==', ownerId)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: d.id,
            ...(raw as Omit<SavedSocialCampaign, 'id'>),
            _createdMs: raw.createdAt?.toMillis?.() ?? 0,
          };
        })
        .sort((a, b) => b._createdMs - a._createdMs)
        .map(({ _createdMs: _ignored, ...campaign }) => campaign);
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export interface CampaignCommentRecord {
  id: string;
  campaignId: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAtMs: number;
}

export async function addCampaignComment(
  campaignId: string,
  payload: {
    authorId: string;
    authorName: string;
    text: string;
  }
): Promise<void> {
  const path = `social_campaigns/${campaignId}/comments`;
  try {
    await addDoc(collection(db, 'social_campaigns', campaignId, 'comments'), {
      campaignId,
      authorId: payload.authorId,
      authorName: payload.authorName.trim().slice(0, 80) || 'Studio Member',
      text: payload.text.trim().slice(0, 400),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeCampaignComments(
  campaignId: string,
  onData: (items: CampaignCommentRecord[]) => void
): Unsubscribe {
  const path = `social_campaigns/${campaignId}/comments`;
  const q = query(
    collection(db, 'social_campaigns', campaignId, 'comments'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: CampaignCommentRecord[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            campaignId: String(data.campaignId || campaignId),
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || 'Member'),
            text: String(data.text || ''),
            createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
          };
        })
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}


export async function createSodaSupportPledge(payload: {
  supporterId: string;
  supporterName: string;
  recipientHandle: string;
  recipientRole: 'artist' | 'creator' | 'dj' | 'owner';
  sodaCount: number;
  amountUsd: number;
  message?: string;
}): Promise<void> {
  const path = 'soda_supports';
  try {
    await addDoc(collection(db, 'soda_supports'), {
      supporterId: payload.supporterId,
      supporterName: payload.supporterName.trim().slice(0, 80) || 'Supporter',
      recipientHandle: payload.recipientHandle.trim().slice(0, 80),
      recipientRole: payload.recipientRole,
      sodaCount: Math.max(1, Math.min(100, Math.round(payload.sodaCount))),
      amountUsd: Math.max(1, Math.min(1000, Number(payload.amountUsd))),
      message: (payload.message || '').trim().slice(0, 280),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeMySodaSupports(
  supporterId: string,
  onData: (items: SodaSupportRecord[]) => void
): Unsubscribe {
  const path = 'soda_supports';
  const q = query(
    collection(db, 'soda_supports'),
    where('supporterId', '==', supporterId)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: d.id,
            ...(raw as Omit<SodaSupportRecord, 'id'>),
            _createdMs: raw.createdAt?.toMillis?.() ?? 0,
          };
        })
        .sort((a, b) => b._createdMs - a._createdMs)
        .map(({ _createdMs: _ignored, ...support }) => support);
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeAdminSodaSupports(
  onData: (items: SodaSupportRecord[]) => void
): Unsubscribe {
  const path = 'soda_supports';
  const q = query(collection(db, 'soda_supports'), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: d.id,
            ...(raw as Omit<SodaSupportRecord, 'id'>),
            _createdMs: raw.createdAt?.toMillis?.() ?? 0,
          };
        })
        .sort((a, b) => b._createdMs - a._createdMs)
        .map(({ _createdMs: _ignored, ...support }) => support);
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribePublicCreators(onData: (items: CreatorProfile[]) => void): Unsubscribe {
  const path = 'users';
  const q = query(
    collection(db, 'users'),
    where('role', 'in', ['artist', 'creator', 'dj']),
    limit(50)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            uid: d.id,
            displayName: data.displayName,
            role: data.role,
            buyMeSodaHandle: data.buyMeSodaHandle,
            bio: data.bio,
            avatarUrl: data.avatarUrl,
            coverTheme: data.coverTheme,
            location: data.location,
            website: data.website,
            genres: Array.isArray(data.genres) ? data.genres : undefined,
            instagramHandle: data.instagramHandle,
            tiktokHandle: data.tiktokHandle,
            youtubeChannel: data.youtubeChannel,
            spotifyHandle: data.spotifyHandle,
            _updatedMs: data.updatedAt?.toMillis?.() ?? 0,
          };
        })
        .sort((a, b) => b._updatedMs - a._updatedMs)
        .map(({ _updatedMs: _ignored, ...profile }) => profile);
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function savePadSampleAssignment(
  ownerId: string,
  payload: Omit<PadSampleAssignment, 'id' | 'ownerId'>
): Promise<void> {
  const safeOwner = ownerId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safePad = payload.padId.replace(/[^a-zA-Z0-9_-]/g, '');
  const docId = `${safeOwner}_${safePad}`.slice(0, 128);
  const path = `pad_assignments/${docId}`;
  const ref = doc(db, 'pad_assignments', docId);

  try {
    const snap = await getDoc(ref);
    const data: Record<string, unknown> = {
      ownerId,
      padId: payload.padId,
      sampleName: payload.sampleName.trim().slice(0, 120) || 'Discover Sample',
      sourceType: payload.sourceType,
      sourceTrackId: payload.sourceTrackId.trim().slice(0, 80) || 'custom',
      grooveStyle: payload.grooveStyle,
      bpm: Math.min(240, Math.max(40, Number(payload.bpm) || 112)),
      sliceStartSec: Math.max(0, Math.min(600, Number(payload.sliceStartSec) || 0)),
      sliceDurationSec: Math.max(0.1, Math.min(8, Number(payload.sliceDurationSec) || 1.5)),
      createdAt: snap.exists() ? snap.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (payload.audioBase64 && payload.audioBase64.length <= 300000) {
      data.audioBase64 = payload.audioBase64;
    }
    await setDoc(ref, data);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removePadSampleAssignment(ownerId: string, padId: string): Promise<void> {
  const safeOwner = ownerId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safePad = padId.replace(/[^a-zA-Z0-9_-]/g, '');
  const docId = `${safeOwner}_${safePad}`.slice(0, 128);
  const path = `pad_assignments/${docId}`;
  try {
    await deleteDoc(doc(db, 'pad_assignments', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface EngagementEventPayload {
  id?: string;
  userId?: string;
  eventType: 'click' | 'track_play' | 'feature_usage';
  targetName: string;
  durationSec?: number;
  metadata?: Record<string, unknown>;
  timestamp: number;
}

const ANALYTICS_OFFLINE_QUEUE_KEY = 'sounddeck_offline_analytics_queue';

export function queueEngagementEventOffline(payload: Omit<EngagementEventPayload, 'timestamp'>): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const raw = window.localStorage.getItem(ANALYTICS_OFFLINE_QUEUE_KEY);
    const list: EngagementEventPayload[] = raw ? JSON.parse(raw) : [];
    const event: EngagementEventPayload = {
      ...payload,
      id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
    };
    list.push(event);
    // keep up to 300 recent events offline
    if (list.length > 300) {
      list.splice(0, list.length - 300);
    }
    window.localStorage.setItem(ANALYTICS_OFFLINE_QUEUE_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export async function flushOfflineAnalyticsQueue(userId: string): Promise<number> {
  if (typeof window === 'undefined' || !window.localStorage || !navigator.onLine) {
    return 0;
  }
  try {
    const raw = window.localStorage.getItem(ANALYTICS_OFFLINE_QUEUE_KEY);
    if (!raw) return 0;
    const list: EngagementEventPayload[] = JSON.parse(raw);
    if (!Array.isArray(list) || list.length === 0) return 0;

    const batch = writeBatch(db);
    const eventsRef = collection(db, 'engagement_analytics');
    let flushedCount = 0;

    for (const evt of list) {
      const docRef = doc(eventsRef);
      batch.set(docRef, {
        userId: userId || evt.userId || 'anonymous',
        eventType: evt.eventType,
        targetName: evt.targetName,
        durationSec: evt.durationSec || 0,
        metadata: evt.metadata || {},
        clientTimestamp: serverTimestamp(),
        recordedAtMs: evt.timestamp || Date.now(),
      });
      flushedCount++;
      if (flushedCount >= 400) break; // Firestore batch limit
    }

    await batch.commit();
    window.localStorage.removeItem(ANALYTICS_OFFLINE_QUEUE_KEY);
    return flushedCount;
  } catch {
    return 0;
  }
}

export function subscribeUserPadAssignments(
  ownerId: string,
  onData: (items: PadSampleAssignment[]) => void
): Unsubscribe {
  const path = 'pad_assignments';
  const q = query(
    collection(db, 'pad_assignments'),
    where('ownerId', '==', ownerId)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: d.id,
            ...(raw as Omit<PadSampleAssignment, 'id'>),
            _updatedMs: raw.updatedAt?.toMillis?.() ?? 0,
          };
        })
        .sort((a, b) => b._updatedMs - a._updatedMs)
        .map(({ _updatedMs: _ignored, ...assignment }) => assignment);
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export type CommunityActivityType = 'interaction' | 'shared_track' | 'milestone';

export interface CommunityActivityRecord {
  id: string;
  authorId: string;
  authorName: string;
  authorRole: 'artist' | 'creator' | 'dj' | 'listener';
  activityType: CommunityActivityType;
  title: string;
  detail: string;
  trackTitle?: string;
  bpm?: number;
  grooveStyle?: 'afro' | 'house' | 'trap';
  milestoneTag?: string;
  platform?: string;
  likesCount: number;
  commentsCount: number;
  isPublic: boolean;
  createdAtMs: number;
}

export interface CommunityActivityCommentRecord {
  id: string;
  activityId: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAtMs: number;
}

export async function publishCommunityActivity(
  authorId: string,
  payload: {
    authorName: string;
    authorRole?: 'artist' | 'creator' | 'dj' | 'listener';
    activityType: CommunityActivityType;
    title: string;
    detail: string;
    trackTitle?: string;
    bpm?: number;
    grooveStyle?: 'afro' | 'house' | 'trap';
    milestoneTag?: string;
    platform?: string;
  }
): Promise<string> {
  const path = 'community_activities';
  try {
    const docData: Record<string, unknown> = {
      authorId,
      authorName: payload.authorName.trim().slice(0, 80) || 'Studio Creator',
      authorRole: payload.authorRole || 'creator',
      activityType: payload.activityType,
      title: payload.title.trim().slice(0, 140) || 'Studio Update',
      detail: payload.detail.trim().slice(0, 600) || 'Shared in SoundDeck Studio.',
      likesCount: 0,
      commentsCount: 0,
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (payload.trackTitle && payload.trackTitle.trim()) {
      docData.trackTitle = payload.trackTitle.trim().slice(0, 120);
    }
    if (typeof payload.bpm === 'number' && Number.isFinite(payload.bpm)) {
      docData.bpm = Math.min(240, Math.max(40, Math.round(payload.bpm)));
    }
    if (payload.grooveStyle) {
      docData.grooveStyle = payload.grooveStyle;
    }
    if (payload.milestoneTag && payload.milestoneTag.trim()) {
      docData.milestoneTag = payload.milestoneTag.trim().slice(0, 60);
    }
    if (payload.platform && payload.platform.trim()) {
      docData.platform = payload.platform.trim().slice(0, 30);
    }

    const ref = await addDoc(collection(db, 'community_activities'), docData);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeCommunityActivities(
  onData: (items: CommunityActivityRecord[]) => void
): Unsubscribe {
  const path = 'community_activities';
  const q = query(
    collection(db, 'community_activities'),
    where('isPublic', '==', true),
    limit(40)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: CommunityActivityRecord[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || 'Creator'),
            authorRole: (data.authorRole as CommunityActivityRecord['authorRole']) || 'creator',
            activityType: (data.activityType as CommunityActivityType) || 'interaction',
            title: String(data.title || ''),
            detail: String(data.detail || ''),
            trackTitle: typeof data.trackTitle === 'string' ? data.trackTitle : undefined,
            bpm: typeof data.bpm === 'number' ? data.bpm : undefined,
            grooveStyle:
              data.grooveStyle === 'afro' || data.grooveStyle === 'house' || data.grooveStyle === 'trap'
                ? data.grooveStyle
                : undefined,
            milestoneTag: typeof data.milestoneTag === 'string' ? data.milestoneTag : undefined,
            platform: typeof data.platform === 'string' ? data.platform : undefined,
            likesCount: typeof data.likesCount === 'number' ? data.likesCount : 0,
            commentsCount: typeof data.commentsCount === 'number' ? data.commentsCount : 0,
            isPublic: Boolean(data.isPublic),
            createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function updateCommunityActivityLikes(
  activityId: string,
  nextLikesCount: number
): Promise<void> {
  const path = `community_activities/${activityId}`;
  try {
    await updateDoc(doc(db, 'community_activities', activityId), {
      likesCount: Math.max(0, Math.min(1000000, Math.round(nextLikesCount))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addCommunityActivityComment(
  activityId: string,
  payload: {
    authorId: string;
    authorName: string;
    text: string;
    currentCommentsCount: number;
  }
): Promise<void> {
  const path = `community_activities/${activityId}/comments`;
  try {
    const batch = writeBatch(db);
    const commentRef = doc(collection(db, 'community_activities', activityId, 'comments'));
    const activityRef = doc(db, 'community_activities', activityId);

    batch.set(commentRef, {
      activityId,
      authorId: payload.authorId,
      authorName: payload.authorName.trim().slice(0, 80) || 'Community Member',
      text: payload.text.trim().slice(0, 400),
      isPublic: true,
      createdAt: serverTimestamp(),
    });

    batch.update(activityRef, {
      commentsCount: Math.max(0, Math.min(100000, payload.currentCommentsCount + 1)),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeCommunityActivityComments(
  activityId: string,
  onData: (items: CommunityActivityCommentRecord[]) => void
): Unsubscribe {
  const path = `community_activities/${activityId}/comments`;
  const q = query(
    collection(db, 'community_activities', activityId, 'comments'),
    where('isPublic', '==', true),
    limit(30)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: CommunityActivityCommentRecord[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            activityId: String(data.activityId || activityId),
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || 'Member'),
            text: String(data.text || ''),
            createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
          };
        })
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

// =========================================================================
// Firebase Storage Audio Upload + Pro Vocal Presets, Collaborations & Export Logs
// =========================================================================

export async function uploadStudioAudioBlob(
  ownerId: string,
  fileName: string,
  blob: Blob
): Promise<{ downloadUrl: string; storagePath: string } | null> {
  try {
    const cleanName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
    const path = `studio_audio/${ownerId}/${Date.now()}_${cleanName}`;
    const fileRef = storageRef(storage, path);
    await uploadBytes(fileRef, blob, { contentType: blob.type || 'audio/wav' });
    const downloadUrl = await getDownloadURL(fileRef);
    return { downloadUrl, storagePath: path };
  } catch (err) {
    console.warn('Cloud Storage upload skipped/unavailable:', err);
    return null;
  }
}

export interface SavedVocalPresetRecord {
  id: string;
  ownerId: string;
  name: string;
  description?: string;
  presetJson: string;
}

export async function saveVocalPreset(
  ownerId: string,
  payload: { name: string; description?: string; presetJson: string }
): Promise<string> {
  const path = 'vocal_presets';
  try {
    const docRef = await addDoc(collection(db, 'vocal_presets'), {
      ownerId,
      name: payload.name.trim().slice(0, 80) || 'Custom Vocal Chain',
      description: (payload.description || '').trim().slice(0, 240),
      presetJson: payload.presetJson.slice(0, 8000),
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeVocalPreset(presetId: string): Promise<void> {
  const path = `vocal_presets/${presetId}`;
  try {
    await deleteDoc(doc(db, 'vocal_presets', presetId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeUserVocalPresets(
  ownerId: string,
  onData: (items: SavedVocalPresetRecord[]) => void
): Unsubscribe {
  const path = 'vocal_presets';
  const q = query(
    collection(db, 'vocal_presets'),
    where('ownerId', '==', ownerId),
    limit(30)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SavedVocalPresetRecord, 'id'>),
        }))
      );
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export interface StudioCollaborationRecord {
  id: string;
  ownerId: string;
  projectTitle: string;
  bpm: number;
  musicalKey?: string;
  collaboratorEmails: string[];
  stateJson: string;
  updatedAtMs: number;
}

export async function saveOrUpdateCollaborationRoom(
  ownerId: string,
  payload: {
    collabId?: string;
    projectTitle: string;
    bpm: number;
    musicalKey?: string;
    collaboratorEmails: string[];
    stateJson: string;
  }
): Promise<string> {
  const cleanEmails = Array.from(
    new Set(payload.collaboratorEmails.map((e) => e.trim().toLowerCase()).filter(Boolean))
  ).slice(0, 12);

  if (payload.collabId) {
    const path = `studio_collaborations/${payload.collabId}`;
    try {
      await updateDoc(doc(db, 'studio_collaborations', payload.collabId), {
        projectTitle: payload.projectTitle.trim().slice(0, 120) || 'Shared Studio Room',
        bpm: Math.min(240, Math.max(40, Number(payload.bpm) || 112)),
        musicalKey: (payload.musicalKey || 'A minor').slice(0, 32),
        collaboratorEmails: cleanEmails,
        stateJson: payload.stateJson.slice(0, 60000),
        updatedAt: serverTimestamp(),
      });
      return payload.collabId;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  } else {
    const path = 'studio_collaborations';
    try {
      const ref = await addDoc(collection(db, 'studio_collaborations'), {
        ownerId,
        projectTitle: payload.projectTitle.trim().slice(0, 120) || 'Shared Studio Room',
        bpm: Math.min(240, Math.max(40, Number(payload.bpm) || 112)),
        musicalKey: (payload.musicalKey || 'A minor').slice(0, 32),
        collaboratorEmails: cleanEmails,
        stateJson: payload.stateJson.slice(0, 60000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return ref.id;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }
}

export function subscribeOwnedCollaborations(
  ownerId: string,
  onData: (items: StudioCollaborationRecord[]) => void
): Unsubscribe {
  const path = 'studio_collaborations';
  const q = query(
    collection(db, 'studio_collaborations'),
    where('ownerId', '==', ownerId),
    limit(20)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId || ''),
            projectTitle: String(data.projectTitle || ''),
            bpm: Number(data.bpm || 112),
            musicalKey: typeof data.musicalKey === 'string' ? data.musicalKey : 'A minor',
            collaboratorEmails: Array.isArray(data.collaboratorEmails) ? data.collaboratorEmails : [],
            stateJson: String(data.stateJson || '{}'),
            updatedAtMs: data.updatedAt?.toMillis?.() ?? Date.now(),
          };
        })
      );
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeInvitedCollaborations(
  email: string,
  onData: (items: StudioCollaborationRecord[]) => void
): Unsubscribe {
  const path = 'studio_collaborations';
  const cleanEmail = email.trim().toLowerCase();
  const q = query(
    collection(db, 'studio_collaborations'),
    where('collaboratorEmails', 'array-contains', cleanEmail),
    limit(20)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId || ''),
            projectTitle: String(data.projectTitle || ''),
            bpm: Number(data.bpm || 112),
            musicalKey: typeof data.musicalKey === 'string' ? data.musicalKey : 'A minor',
            collaboratorEmails: Array.isArray(data.collaboratorEmails) ? data.collaboratorEmails : [],
            stateJson: String(data.stateJson || '{}'),
            updatedAtMs: data.updatedAt?.toMillis?.() ?? Date.now(),
          };
        })
      );
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export interface StudioExportLogRecord {
  id: string;
  ownerId: string;
  projectTitle: string;
  fileName: string;
  format: 'wav' | 'mp3' | 'stems' | 'backup_json';
  sampleRate: number;
  bitDepth?: number;
  sizeBytes: number;
  createdAtMs: number;
}

export async function logStudioExport(
  ownerId: string,
  payload: {
    projectTitle: string;
    fileName: string;
    format: 'wav' | 'mp3' | 'stems' | 'backup_json';
    sampleRate: number;
    bitDepth?: number;
    sizeBytes: number;
  }
): Promise<void> {
  const path = 'export_logs';
  try {
    const docData: Record<string, unknown> = {
      ownerId,
      projectTitle: payload.projectTitle.trim().slice(0, 120) || 'Studio Project',
      fileName: payload.fileName.trim().slice(0, 160) || 'export',
      format: payload.format,
      sampleRate: Math.round(payload.sampleRate),
      sizeBytes: Math.max(0, Math.round(payload.sizeBytes)),
      createdAt: serverTimestamp(),
    };
    if (payload.bitDepth) {
      docData.bitDepth = Math.round(payload.bitDepth);
    }
    await addDoc(collection(db, 'export_logs'), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeUserExportLogs(
  ownerId: string,
  onData: (items: StudioExportLogRecord[]) => void
): Unsubscribe {
  const path = 'export_logs';
  const q = query(
    collection(db, 'export_logs'),
    where('ownerId', '==', ownerId),
    limit(25)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              ownerId: String(data.ownerId || ''),
              projectTitle: String(data.projectTitle || ''),
              fileName: String(data.fileName || ''),
              format: (data.format as StudioExportLogRecord['format']) || 'wav',
              sampleRate: Number(data.sampleRate || 44100),
              bitDepth: typeof data.bitDepth === 'number' ? data.bitDepth : undefined,
              sizeBytes: Number(data.sizeBytes || 0),
              createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs)
      );
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

// =========================================================================
// Omnichannel Social Hub Collaboration (IG, TikTok, WhatsApp, FB, YouTube) & Admin Monitor
// =========================================================================

export const STUDIO_ADMIN_EMAILS = ['poznanundia@gmail.com', 'nickmundia17@gmail.com'] as const;

export function isStudioAdminUser(user: User | null | undefined): boolean {
  if (!user?.email) return false;
  return (STUDIO_ADMIN_EMAILS as readonly string[]).includes(user.email.trim().toLowerCase());
}

export type OmnichannelPlatform = 'instagram' | 'tiktok' | 'whatsapp' | 'facebook' | 'youtube';
export type OmnichannelEventType = 'post' | 'reel' | 'message' | 'call' | 'comment';
export type OmnichannelEventStatus = 'synced' | 'pending' | 'flagged' | 'resolved';
export type OmnichannelCallState = 'ringing' | 'active' | 'ended' | 'missed';

export interface SocialOmnichannelEventRecord {
  id: string;
  ownerId: string;
  platform: OmnichannelPlatform;
  eventType: OmnichannelEventType;
  direction: 'outbound' | 'inbound';
  authorName: string;
  authorHandle?: string;
  title: string;
  body: string;
  mediaUrl?: string;
  status: OmnichannelEventStatus;
  callState?: OmnichannelCallState;
  replyText?: string;
  isPublic: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export async function createSocialOmnichannelEvent(
  ownerId: string,
  payload: {
    platform: OmnichannelPlatform;
    eventType: OmnichannelEventType;
    direction: 'outbound' | 'inbound';
    authorName: string;
    authorHandle?: string;
    title: string;
    body: string;
    mediaUrl?: string;
    status?: OmnichannelEventStatus;
    callState?: OmnichannelCallState;
    isPublic?: boolean;
  }
): Promise<string> {
  const path = 'social_events';
  try {
    const docData: Record<string, unknown> = {
      ownerId,
      platform: payload.platform,
      eventType: payload.eventType,
      direction: payload.direction,
      authorName: payload.authorName.trim().slice(0, 80) || 'Creator',
      title: payload.title.trim().slice(0, 140) || 'Social Sync Event',
      body: payload.body.trim().slice(0, 2200) || 'Synced via SoundDeck Studio',
      status: payload.status || 'synced',
      isPublic: payload.isPublic ?? false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (payload.authorHandle?.trim()) {
      docData.authorHandle = payload.authorHandle.trim().slice(0, 120);
    }
    if (payload.mediaUrl?.trim()) {
      docData.mediaUrl = payload.mediaUrl.trim().slice(0, 500);
    }
    if (payload.callState) {
      docData.callState = payload.callState;
    }
    const ref = await addDoc(collection(db, 'social_events'), docData);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSocialOmnichannelEvent(
  eventId: string,
  patch: Partial<{
    status: OmnichannelEventStatus;
    callState: OmnichannelCallState;
    replyText: string;
    body: string;
    isPublic: boolean;
  }>
): Promise<void> {
  const path = `social_events/${eventId}`;
  try {
    const data: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.status !== undefined) data.status = patch.status;
    if (patch.callState !== undefined) data.callState = patch.callState;
    if (patch.replyText !== undefined) data.replyText = patch.replyText.trim().slice(0, 1000);
    if (patch.body !== undefined) data.body = patch.body.trim().slice(0, 2200);
    if (patch.isPublic !== undefined) data.isPublic = Boolean(patch.isPublic);
    await updateDoc(doc(db, 'social_events', eventId), data);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSocialOmnichannelEvent(eventId: string): Promise<void> {
  const path = `social_events/${eventId}`;
  try {
    await deleteDoc(doc(db, 'social_events', eventId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function mapSocialEventDoc(d: { id: string; data: () => Record<string, unknown> }): SocialOmnichannelEventRecord {
  const data = d.data();
  const rawCreated = data.createdAt as { toMillis?: () => number } | undefined;
  const rawUpdated = data.updatedAt as { toMillis?: () => number } | undefined;
  return {
    id: d.id,
    ownerId: String(data.ownerId || ''),
    platform: (data.platform as OmnichannelPlatform) || 'instagram',
    eventType: (data.eventType as OmnichannelEventType) || 'post',
    direction: data.direction === 'inbound' ? 'inbound' : 'outbound',
    authorName: String(data.authorName || 'Creator'),
    authorHandle: typeof data.authorHandle === 'string' ? data.authorHandle : undefined,
    title: String(data.title || 'Social Event'),
    body: String(data.body || ''),
    mediaUrl: typeof data.mediaUrl === 'string' ? data.mediaUrl : undefined,
    status: (data.status as OmnichannelEventStatus) || 'synced',
    callState: typeof data.callState === 'string' ? (data.callState as OmnichannelCallState) : undefined,
    replyText: typeof data.replyText === 'string' ? data.replyText : undefined,
    isPublic: Boolean(data.isPublic),
    createdAtMs: rawCreated?.toMillis?.() ?? Date.now(),
    updatedAtMs: rawUpdated?.toMillis?.() ?? Date.now(),
  };
}

export function subscribeUserSocialEvents(
  ownerId: string,
  onData: (items: SocialOmnichannelEventRecord[]) => void
): Unsubscribe {
  const path = 'social_events';
  const q = query(
    collection(db, 'social_events'),
    where('ownerId', '==', ownerId),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map(mapSocialEventDoc).sort((a, b) => b.updatedAtMs - a.updatedAtMs));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeAdminSocialEvents(
  onData: (items: SocialOmnichannelEventRecord[]) => void
): Unsubscribe {
  const path = 'social_events';
  const q = query(
    collection(db, 'social_events'),
    orderBy('updatedAt', 'desc'),
    limit(80)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map(mapSocialEventDoc));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

// =========================================================================
// Admin User Account & Login Telemetry (Restricted to Verified Admin Only)
// =========================================================================

export function isVerifiedStudioAdminUser(user: User | null | undefined): boolean {
  return isStudioAdminUser(user) && Boolean(user?.emailVerified);
}

export interface UserAccountMetricRecord {
  uid: string;
  displayName: string;
  email?: string;
  phone?: string;
  role: 'artist' | 'creator' | 'dj' | 'listener';
  authProvider: 'google' | 'password' | 'phone' | 'unknown';
  emailVerified: boolean;
  loginCount: number;
  signupCounted: boolean;
  browserName?: string;
  deviceCategory?: string;
  accountCreatedAtMs: number;
  lastLoginAtMs: number;
  updatedAtMs: number;
}

export interface AuditLogRecord {
  id: string;
  uid: string;
  email?: string;
  success: boolean;
  action: string;
  ipAddress?: string;
  userAgent?: string;
  createdAtMs: number;
}

export interface AdminPasskeySummary {
  credentialId: string;
  label: string;
  deviceType: 'singleDevice' | 'multiDevice';
  backedUp: boolean;
  createdAtMs: number;
  lastUsedAtMs: number;
}

export async function recordAuditLog(payload: {
  uid?: string;
  email?: string;
  success: boolean;
  action: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser?.uid) {
    return;
  }
  try {
    await addDoc(collection(db, 'audit_logs'), {
      uid: currentUser.uid,
      email: (currentUser.email || payload.email || '').trim().slice(0, 160),
      success: Boolean(payload.success),
      action: (payload.action || 'login').trim().slice(0, 60),
      ipAddress: (payload.ipAddress || 'client-browser').trim().slice(0, 45),
      userAgent: (payload.userAgent || (typeof navigator !== 'undefined' ? navigator.userAgent : '')).trim().slice(0, 200),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Audit log write deferred:', err);
  }
}

export function subscribeAuditLogs(
  onData: (items: AuditLogRecord[]) => void
): Unsubscribe {
  const path = 'audit_logs';
  const q = query(
    collection(db, 'audit_logs'),
    orderBy('createdAt', 'desc'),
    limit(150)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: AuditLogRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          uid: String(data.uid || 'unknown'),
          email: typeof data.email === 'string' ? data.email : undefined,
          success: Boolean(data.success),
          action: String(data.action || 'login'),
          ipAddress: typeof data.ipAddress === 'string' ? data.ipAddress : 'client-browser',
          userAgent: typeof data.userAgent === 'string' ? data.userAgent : undefined,
          createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
        };
      });
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

const recordedSessionAuthKeys = new Set<string>();

function resolveAuthProviderTag(user: User): 'google' | 'password' | 'phone' | 'unknown' {
  const providerId = user.providerData?.[0]?.providerId || '';
  if (providerId.includes('google')) return 'google';
  if (providerId.includes('phone')) return 'phone';
  if (providerId.includes('password')) return 'password';
  return user.email ? 'password' : user.phoneNumber ? 'phone' : 'unknown';
}

export async function recordUserAuthEvent(
  user: User,
  options?: {
    forceIncrement?: boolean;
    eventKind?: 'signup' | 'login';
    role?: CreatorRole | 'listener';
    displayName?: string;
    browserName?: string;
    deviceCategory?: string;
  }
): Promise<void> {
  if (!user?.uid) return;
  const sessionKey = `sounddeck_auth_metric_${user.uid}`;
  if (!options?.forceIncrement) {
    if (recordedSessionAuthKeys.has(sessionKey)) return;
    try {
      if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(sessionKey) === '1') {
        recordedSessionAuthKeys.add(sessionKey);
        return;
      }
    } catch {
      // ignore storage access issues
    }
  }

  recordedSessionAuthKeys.add(sessionKey);
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(sessionKey, '1');
    }
  } catch {
    // ignore storage access issues
  }

  void recordAuditLog({
    uid: user.uid,
    email: user.email || undefined,
    success: true,
    action: options?.eventKind === 'signup' ? 'account_signup' : 'login_success',
    userAgent: options?.browserName ? `${options.browserName} (${options.deviceCategory || 'desktop'})` : undefined,
  });

  const ref = doc(db, 'user_account_metrics', user.uid);
  const safeName =
    (options?.displayName || user.displayName || user.email?.split('@')[0] || 'Studio User')
      .trim()
      .slice(0, 80) || 'Studio User';
  const safeRole = options?.role || 'listener';
  const provider = resolveAuthProviderTag(user);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName: safeName,
        ...(user.email ? { email: user.email.trim().slice(0, 160) } : {}),
        ...(user.phoneNumber ? { phone: user.phoneNumber.trim().slice(0, 40) } : {}),
        role: safeRole,
        authProvider: provider,
        emailVerified: Boolean(user.emailVerified),
        loginCount: 1,
        signupCounted: true,
        ...(options?.browserName ? { browserName: options.browserName.slice(0, 40) } : {}),
        ...(options?.deviceCategory ? { deviceCategory: options.deviceCategory.slice(0, 24) } : {}),
        accountCreatedAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const prev = snap.data();
      const prevLogins = typeof prev.loginCount === 'number' && prev.loginCount >= 1 ? prev.loginCount : 1;
      const shouldBump = options?.forceIncrement || options?.eventKind === 'login';
      const nextLogins = shouldBump ? Math.min(1000000, prevLogins + 1) : prevLogins;
      await updateDoc(ref, {
        displayName: safeName,
        ...(user.email ? { email: user.email.trim().slice(0, 160) } : {}),
        ...(user.phoneNumber ? { phone: user.phoneNumber.trim().slice(0, 40) } : {}),
        role: options?.role || (typeof prev.role === 'string' ? prev.role : 'listener'),
        authProvider: provider,
        emailVerified: Boolean(user.emailVerified),
        loginCount: nextLogins,
        signupCounted: Boolean(prev.signupCounted ?? true),
        ...(options?.browserName ? { browserName: options.browserName.slice(0, 40) } : {}),
        ...(options?.deviceCategory ? { deviceCategory: options.deviceCategory.slice(0, 24) } : {}),
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    // Non-blocking telemetry: log safely without breaking login/signup flow
    console.warn('User auth telemetry sync deferred:', err);
  }
}

export function subscribeAdminUserMetrics(
  onData: (items: UserAccountMetricRecord[]) => void
): Unsubscribe {
  const path = 'user_account_metrics';
  const q = query(
    collection(db, 'user_account_metrics'),
    orderBy('lastLoginAt', 'desc'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: UserAccountMetricRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          uid: String(data.uid || d.id),
          displayName: String(data.displayName || 'Studio User'),
          email: typeof data.email === 'string' ? data.email : undefined,
          phone: typeof data.phone === 'string' ? data.phone : undefined,
          role: (data.role as UserAccountMetricRecord['role']) || 'listener',
          authProvider: (data.authProvider as UserAccountMetricRecord['authProvider']) || 'unknown',
          emailVerified: Boolean(data.emailVerified),
          loginCount: typeof data.loginCount === 'number' ? data.loginCount : 1,
          signupCounted: Boolean(data.signupCounted ?? true),
          browserName: typeof data.browserName === 'string' ? data.browserName : undefined,
          deviceCategory: typeof data.deviceCategory === 'string' ? data.deviceCategory : undefined,
          accountCreatedAtMs: data.accountCreatedAt?.toMillis?.() ?? Date.now(),
          lastLoginAtMs: data.lastLoginAt?.toMillis?.() ?? Date.now(),
          updatedAtMs: data.updatedAt?.toMillis?.() ?? Date.now(),
        };
      });
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeAdminAllUserProfiles(
  onData: (items: CreatorProfile[]) => void
): Unsubscribe {
  const path = 'users';
  const q = query(collection(db, 'users'), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(
        snapshot.docs.map((d) => {
          const data = d.data();
          return {
            uid: String(data.uid || d.id),
            displayName: String(data.displayName || 'Studio User'),
            role: (data.role as CreatorRole) || 'creator',
            buyMeSodaHandle: typeof data.buyMeSodaHandle === 'string' ? data.buyMeSodaHandle : undefined,
            bio: typeof data.bio === 'string' ? data.bio : undefined,
            avatarUrl: typeof data.avatarUrl === 'string' ? data.avatarUrl : undefined,
            location: typeof data.location === 'string' ? data.location : undefined,
            spotifyHandle: typeof data.spotifyHandle === 'string' ? data.spotifyHandle : undefined,
          };
        })
      );
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export interface IpBlocklistRecord {
  id: string;
  ipAddress: string;
  reason?: string;
  blockedBy: string;
  createdAtMs: number;
}

export async function addIpToBlocklist(
  ipAddress: string,
  reason = '',
  blockedBy = 'Admin'
): Promise<string> {
  const cleanIp = ipAddress.trim().slice(0, 45);
  if (!cleanIp) throw new Error('IP address cannot be empty.');
  const path = 'ip_blocklist';
  try {
    const docRef = await addDoc(collection(db, 'ip_blocklist'), {
      ipAddress: cleanIp,
      reason: reason.trim().slice(0, 200),
      blockedBy: blockedBy.trim().slice(0, 80),
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeIpFromBlocklist(id: string): Promise<void> {
  const path = `ip_blocklist/${id}`;
  try {
    await deleteDoc(doc(db, 'ip_blocklist', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeIpBlocklist(
  onData: (items: IpBlocklistRecord[]) => void
): Unsubscribe {
  const path = 'ip_blocklist';
  const q = query(
    collection(db, 'ip_blocklist'),
    orderBy('createdAt', 'desc'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: IpBlocklistRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ipAddress: String(data.ipAddress || ''),
          reason: typeof data.reason === 'string' ? data.reason : undefined,
          blockedBy: String(data.blockedBy || 'Admin'),
          createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
        };
      });
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export type SocialAppPlatform =
  | 'instagram'
  | 'whatsapp'
  | 'x'
  | 'youtube'
  | 'tiktok'
  | 'snapchat'
  | 'facebook'
  | 'threads'
  | 'telegram'
  | 'linkedin'
  | 'reddit'
  | 'soundcloud'
  | 'spotify'
  | 'discord'
  | 'pinterest'
  | 'custom';

export type SocialAppFormPreference = 'both' | 'app' | 'webapp';

export interface SocialAppLinkRecord {
  id: string;
  ownerId: string;
  platform: SocialAppPlatform;
  label: string;
  handleOrUrl: string;
  appDeepLink?: string;
  webAppUrl?: string;
  webhookUrl?: string;
  preferredForm: SocialAppFormPreference;
  autoReceiveOnPost: boolean;
  enabled: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SaveSocialAppLinkInput {
  platform: SocialAppPlatform;
  label: string;
  handleOrUrl: string;
  appDeepLink?: string;
  webAppUrl?: string;
  webhookUrl?: string;
  preferredForm: SocialAppFormPreference;
  autoReceiveOnPost: boolean;
  enabled?: boolean;
}

export async function saveSocialAppLink(
  uid: string,
  payload: SaveSocialAppLinkInput
): Promise<string> {
  const path = `users/${uid}/social_links`;
  try {
    const docData: Record<string, unknown> = {
      ownerId: uid,
      platform: payload.platform,
      label: payload.label.trim().slice(0, 80) || payload.platform.toUpperCase(),
      handleOrUrl: payload.handleOrUrl.trim().slice(0, 300) || '@sounddeck.studio',
      preferredForm: payload.preferredForm || 'both',
      autoReceiveOnPost: Boolean(payload.autoReceiveOnPost),
      enabled: payload.enabled === undefined ? true : Boolean(payload.enabled),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (payload.appDeepLink !== undefined && payload.appDeepLink.trim()) {
      docData.appDeepLink = payload.appDeepLink.trim().slice(0, 400);
    }
    if (payload.webAppUrl !== undefined && payload.webAppUrl.trim()) {
      docData.webAppUrl = payload.webAppUrl.trim().slice(0, 400);
    }
    if (payload.webhookUrl !== undefined && payload.webhookUrl.trim()) {
      docData.webhookUrl = payload.webhookUrl.trim().slice(0, 400);
    }
    const ref = await addDoc(collection(db, 'users', uid, 'social_links'), docData);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSocialAppLink(
  uid: string,
  linkId: string,
  patch: Partial<SaveSocialAppLinkInput>
): Promise<void> {
  const path = `users/${uid}/social_links/${linkId}`;
  try {
    const nextPatch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (patch.platform !== undefined) nextPatch.platform = patch.platform;
    if (patch.label !== undefined) {
      nextPatch.label = patch.label.trim().slice(0, 80) || 'Social Link';
    }
    if (patch.handleOrUrl !== undefined) {
      nextPatch.handleOrUrl = patch.handleOrUrl.trim().slice(0, 300) || '@sounddeck.studio';
    }
    if (patch.appDeepLink !== undefined) {
      nextPatch.appDeepLink = patch.appDeepLink.trim().slice(0, 400);
    }
    if (patch.webAppUrl !== undefined) {
      nextPatch.webAppUrl = patch.webAppUrl.trim().slice(0, 400);
    }
    if (patch.webhookUrl !== undefined) {
      nextPatch.webhookUrl = patch.webhookUrl.trim().slice(0, 400);
    }
    if (patch.preferredForm !== undefined) nextPatch.preferredForm = patch.preferredForm;
    if (patch.autoReceiveOnPost !== undefined) {
      nextPatch.autoReceiveOnPost = Boolean(patch.autoReceiveOnPost);
    }
    if (patch.enabled !== undefined) nextPatch.enabled = Boolean(patch.enabled);

    await updateDoc(doc(db, 'users', uid, 'social_links', linkId), nextPatch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSocialAppLink(uid: string, linkId: string): Promise<void> {
  const path = `users/${uid}/social_links/${linkId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'social_links', linkId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeUserSocialAppLinks(
  uid: string,
  onData: (items: SocialAppLinkRecord[]) => void
): Unsubscribe {
  const path = `users/${uid}/social_links`;
  const q = query(
    collection(db, 'users', uid, 'social_links'),
    orderBy('updatedAt', 'desc'),
    limit(60)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: SocialAppLinkRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId || uid),
          platform: (data.platform as SocialAppPlatform) || 'custom',
          label: String(data.label || 'Social App'),
          handleOrUrl: String(data.handleOrUrl || ''),
          appDeepLink: typeof data.appDeepLink === 'string' && data.appDeepLink ? data.appDeepLink : undefined,
          webAppUrl: typeof data.webAppUrl === 'string' && data.webAppUrl ? data.webAppUrl : undefined,
          webhookUrl: typeof data.webhookUrl === 'string' && data.webhookUrl ? data.webhookUrl : undefined,
          preferredForm: (data.preferredForm as SocialAppFormPreference) || 'both',
          autoReceiveOnPost: data.autoReceiveOnPost === undefined ? true : Boolean(data.autoReceiveOnPost),
          enabled: data.enabled === undefined ? true : Boolean(data.enabled),
          createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
          updatedAtMs: data.updatedAt?.toMillis?.() ?? Date.now(),
        };
      });
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function getUserSocialAppLinksOnce(
  uid: string
): Promise<SocialAppLinkRecord[]> {
  const path = `users/${uid}/social_links`;
  try {
    const q = query(
      collection(db, 'users', uid, 'social_links'),
      orderBy('updatedAt', 'desc'),
      limit(60)
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        platform: (data.platform as SocialAppPlatform) || 'custom',
        label: String(data.label || 'Social App'),
        handleOrUrl: String(data.handleOrUrl || ''),
        appDeepLink: typeof data.appDeepLink === 'string' && data.appDeepLink ? data.appDeepLink : undefined,
        webAppUrl: typeof data.webAppUrl === 'string' && data.webAppUrl ? data.webAppUrl : undefined,
        webhookUrl: typeof data.webhookUrl === 'string' && data.webhookUrl ? data.webhookUrl : undefined,
        preferredForm: (data.preferredForm as SocialAppFormPreference) || 'both',
        autoReceiveOnPost: data.autoReceiveOnPost === undefined ? true : Boolean(data.autoReceiveOnPost),
        enabled: data.enabled === undefined ? true : Boolean(data.enabled),
        createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
        updatedAtMs: data.updatedAt?.toMillis?.() ?? Date.now(),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}export type ScheduledSocialPostStatus = 'pending' | 'sent' | 'failed' | 'cancelled';

export interface ScheduledSocialPostRecord {
  id: string;
  ownerId: string;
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

export async function createScheduledSocialPost(
  uid: string,
  scheduleId: string,
  payload: {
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
  }
): Promise<string> {
  const safeId = scheduleId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || `sched_${Date.now()}`;
  const path = `users/${uid}/scheduled_posts/${safeId}`;
  try {
    const docData: Record<string, unknown> = {
      ownerId: uid,
      projectId: (payload.projectId || 'studio_live').trim().slice(0, 128) || 'studio_live',
      projectTitle: (payload.projectTitle || 'Untitled SoundDeck Project').trim().slice(0, 140) || 'Untitled SoundDeck Project',
      action: payload.action || 'updated',
      bpm: Math.min(240, Math.max(40, Math.round(Number(payload.bpm) || 112))),
      provider: normalizeAutoPostProvider(payload.provider),
      webhookUrl: (payload.webhookUrl || '').trim().slice(0, 400),
      targets: normalizeSyndicateTargets(payload.targets),
      scheduledForMs: Math.max(0, Math.round(Number(payload.scheduledForMs) || Date.now())),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (payload.category?.trim()) docData.category = payload.category.trim().slice(0, 32);
    if (payload.genre?.trim()) docData.genre = payload.genre.trim().slice(0, 60);
    if (payload.musicalKey?.trim()) docData.musicalKey = payload.musicalKey.trim().slice(0, 32);
    if (payload.summary?.trim()) docData.summary = payload.summary.trim().slice(0, 1200);
    if (payload.authorName?.trim()) docData.authorName = payload.authorName.trim().slice(0, 80);

    await setDoc(doc(db, 'users', uid, 'scheduled_posts', safeId), docData);
    return safeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateScheduledSocialPost(
  uid: string,
  scheduleId: string,
  patch: Partial<{
    projectTitle: string;
    summary: string;
    provider: AutoPostProvider;
    webhookUrl: string;
    targets: string[];
    scheduledForMs: number;
    status: ScheduledSocialPostStatus;
    resultMessage: string;
    dispatchedAtMs: number;
  }>
): Promise<void> {
  const safeId = scheduleId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!safeId) return;
  const path = `users/${uid}/scheduled_posts/${safeId}`;
  try {
    const nextPatch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (patch.projectTitle !== undefined) {
      nextPatch.projectTitle = patch.projectTitle.trim().slice(0, 140) || 'Untitled SoundDeck Project';
    }
    if (patch.summary !== undefined) nextPatch.summary = patch.summary.trim().slice(0, 1200);
    if (patch.provider !== undefined) nextPatch.provider = normalizeAutoPostProvider(patch.provider);
    if (patch.webhookUrl !== undefined) nextPatch.webhookUrl = patch.webhookUrl.trim().slice(0, 400);
    if (patch.targets !== undefined) nextPatch.targets = normalizeSyndicateTargets(patch.targets);
    if (patch.scheduledForMs !== undefined) {
      nextPatch.scheduledForMs = Math.max(0, Math.round(Number(patch.scheduledForMs) || 0));
    }
    if (patch.status !== undefined) nextPatch.status = patch.status;
    if (patch.resultMessage !== undefined) nextPatch.resultMessage = patch.resultMessage.trim().slice(0, 300);
    if (patch.dispatchedAtMs !== undefined) {
      nextPatch.dispatchedAtMs = Math.max(0, Math.round(Number(patch.dispatchedAtMs) || Date.now()));
    }
    await updateDoc(doc(db, 'users', uid, 'scheduled_posts', safeId), nextPatch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteScheduledSocialPost(uid: string, scheduleId: string): Promise<void> {
  const safeId = scheduleId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!safeId) return;
  const path = `users/${uid}/scheduled_posts/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'scheduled_posts', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeUserScheduledSocialPosts(
  uid: string,
  onData: (items: ScheduledSocialPostRecord[]) => void
): Unsubscribe {
  const path = `users/${uid}/scheduled_posts`;
  const q = query(
    collection(db, 'users', uid, 'scheduled_posts'),
    orderBy('scheduledForMs', 'asc'),
    limit(60)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: ScheduledSocialPostRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId || uid),
          projectId: String(data.projectId || 'studio_live'),
          projectTitle: String(data.projectTitle || 'Untitled Project'),
          action: (data.action as ScheduledSocialPostRecord['action']) || 'updated',
          category: typeof data.category === 'string' ? data.category : undefined,
          genre: typeof data.genre === 'string' ? data.genre : undefined,
          bpm: typeof data.bpm === 'number' ? data.bpm : 112,
          musicalKey: typeof data.musicalKey === 'string' ? data.musicalKey : undefined,
          summary: typeof data.summary === 'string' ? data.summary : undefined,
          provider: normalizeAutoPostProvider(data.provider),
          webhookUrl: typeof data.webhookUrl === 'string' ? data.webhookUrl : '',
          targets: normalizeSyndicateTargets(data.targets),
          authorName: typeof data.authorName === 'string' ? data.authorName : undefined,
          scheduledForMs: typeof data.scheduledForMs === 'number' ? data.scheduledForMs : Date.now(),
          status: (data.status as ScheduledSocialPostStatus) || 'pending',
          resultMessage: typeof data.resultMessage === 'string' ? data.resultMessage : undefined,
          dispatchedAtMs: typeof data.dispatchedAtMs === 'number' ? data.dispatchedAtMs : undefined,
          createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
          updatedAtMs: data.updatedAt?.toMillis?.() ?? Date.now(),
        };
      });
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export type OAuthVaultSuite = 'spotify' | 'meta' | 'youtube' | 'x' | 'tiktok';
export type OAuthVaultOrchestrationStatus = 'connected' | 'expired' | 'error' | 'configured';

export interface OAuthVaultCredentialRecord {
  uid: string;
  providerSuite: OAuthVaultSuite;
  encryptedPayload: string;
  iv: string;
  authTag: string;
  keyVersion: string;
  clientIdHint: string;
  hasClientSecret: boolean;
  hasApiKey?: boolean;
  orchestrationStatus: OAuthVaultOrchestrationStatus;
  lastError?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export async function saveOAuthVaultCredential(
  uid: string,
  providerSuite: OAuthVaultSuite,
  payload: {
    encryptedPayload: string;
    iv: string;
    authTag: string;
    keyVersion: string;
    clientIdHint: string;
    hasClientSecret: boolean;
    hasApiKey?: boolean;
    orchestrationStatus: OAuthVaultOrchestrationStatus;
    lastError?: string;
  }
): Promise<void> {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const path = `users/${safeUid}/oauth_vault/${providerSuite}`;
  const ref = doc(db, 'users', safeUid, 'oauth_vault', providerSuite);
  try {
    const cleanEncrypted = payload.encryptedPayload.trim().slice(0, 4096);
    const cleanIv = payload.iv.trim().slice(0, 128);
    const cleanAuthTag = payload.authTag.trim().slice(0, 128);
    const cleanKeyVersion = (payload.keyVersion || 'aes-256-gcm-v1').trim().slice(0, 32);
    const cleanHint = (payload.clientIdHint || '••••').trim().slice(0, 32);
    const cleanError = (payload.lastError || '').trim().slice(0, 300);

    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        encryptedPayload: cleanEncrypted,
        iv: cleanIv,
        authTag: cleanAuthTag,
        keyVersion: cleanKeyVersion,
        clientIdHint: cleanHint,
        hasClientSecret: Boolean(payload.hasClientSecret),
        hasApiKey: Boolean(payload.hasApiKey),
        orchestrationStatus: payload.orchestrationStatus,
        lastError: cleanError,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid: safeUid,
        providerSuite,
        encryptedPayload: cleanEncrypted,
        iv: cleanIv,
        authTag: cleanAuthTag,
        keyVersion: cleanKeyVersion,
        clientIdHint: cleanHint,
        hasClientSecret: Boolean(payload.hasClientSecret),
        hasApiKey: Boolean(payload.hasApiKey),
        orchestrationStatus: payload.orchestrationStatus,
        lastError: cleanError,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateOAuthVaultOrchestrationStatus(
  uid: string,
  providerSuite: OAuthVaultSuite,
  orchestrationStatus: OAuthVaultOrchestrationStatus,
  lastError = ''
): Promise<void> {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const path = `users/${safeUid}/oauth_vault/${providerSuite}`;
  const ref = doc(db, 'users', safeUid, 'oauth_vault', providerSuite);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await updateDoc(ref, {
      orchestrationStatus,
      lastError: lastError.trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOAuthVaultCredential(
  uid: string,
  providerSuite: OAuthVaultSuite
): Promise<void> {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const path = `users/${safeUid}/oauth_vault/${providerSuite}`;
  try {
    await deleteDoc(doc(db, 'users', safeUid, 'oauth_vault', providerSuite));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeOAuthVaultCredentials(
  uid: string,
  onData: (records: Partial<Record<OAuthVaultSuite, OAuthVaultCredentialRecord>>) => void
): Unsubscribe {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const state: Partial<Record<OAuthVaultSuite, OAuthVaultCredentialRecord>> = {};
  const suites: OAuthVaultSuite[] = ['spotify', 'meta', 'youtube', 'x', 'tiktok'];

  const unsubscribers = suites.map((suite) => {
    const path = `users/${safeUid}/oauth_vault/${suite}`;
    const ref = doc(db, 'users', safeUid, 'oauth_vault', suite);
    return onSnapshot(
      ref,
      (snap) => {
        if (!snap.exists()) {
          delete state[suite];
        } else {
          const d = snap.data();
          state[suite] = {
            uid: String(d.uid || safeUid),
            providerSuite: suite,
            encryptedPayload: String(d.encryptedPayload || ''),
            iv: String(d.iv || ''),
            authTag: String(d.authTag || ''),
            keyVersion: String(d.keyVersion || 'aes-256-gcm-v1'),
            clientIdHint: String(d.clientIdHint || '••••'),
            hasClientSecret: Boolean(d.hasClientSecret),
            hasApiKey: Boolean(d.hasApiKey),
            orchestrationStatus:
              d.orchestrationStatus === 'connected' ||
              d.orchestrationStatus === 'expired' ||
              d.orchestrationStatus === 'error'
                ? d.orchestrationStatus
                : 'configured',
            lastError: typeof d.lastError === 'string' && d.lastError ? d.lastError : undefined,
            createdAtMs: d.createdAt?.toMillis?.() ?? Date.now(),
            updatedAtMs: d.updatedAt?.toMillis?.() ?? Date.now(),
          };
        }
        onData({ ...state });
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, path);
      }
    );
  });

  return () => {
    for (const unsub of unsubscribers) unsub();
  };
}

export interface UserPasskeySummary {
  credentialId: string;
  label: string;
  deviceType: 'singleDevice' | 'multiDevice';
  backedUp: boolean;
  createdAtMs: number;
  lastUsedAtMs: number;
}

export interface PasskeySessionInfo {
  token: string;
  uid: string;
  email: string;
  displayName: string;
  role: string;
  credentialId: string;
  label: string;
  expiresAtMs: number;
}

export function subscribeUserPasskeys(
  uid: string,
  onData: (passkeys: UserPasskeySummary[]) => void
): Unsubscribe {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const path = 'user_passkeys';
  const q = query(
    collection(db, path),
    where('ownerUid', '==', safeUid),
    limit(20)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: UserPasskeySummary[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            credentialId: String(data.credentialId || d.id),
            label: String(data.label || 'Studio Passkey'),
            deviceType: (data.deviceType === 'multiDevice' ? 'multiDevice' : 'singleDevice') as 'singleDevice' | 'multiDevice',
            backedUp: Boolean(data.backedUp),
            createdAtMs: Number(data.createdAtMs || Date.now()),
            lastUsedAtMs: Number(data.lastUsedAtMs || Date.now()),
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

// Native SoundDeck Social operations now live in ./services/sounddeckSocial.ts


