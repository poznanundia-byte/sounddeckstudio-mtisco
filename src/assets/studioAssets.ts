import studioHeroBackdrop from './images/studio_hero_backdrop_1794573516682.jpg';
import creatorCoverAfro from './images/creator_cover_afro_1794573516132.jpg';
import creatorCoverSynth from './images/creator_cover_synth_1794573516734.jpg';
import creatorCoverClub from './images/creator_cover_club_1794573519429.jpg';
import djDeckVinyl from './images/dj_deck_vinyl_1794573516670.jpg';
import socialLivestream from './images/social_livestream_session_1796031168838.jpg';
import socialVerticalReel from './images/social_vertical_reel_1796031168954.jpg';
import socialInspirationBoard from './images/social_inspiration_board_1796031166973.jpg';

export const STUDIO_IMAGES = {
  heroBackdrop: studioHeroBackdrop,
  coverAfro: creatorCoverAfro,
  coverSynth: creatorCoverSynth,
  coverClub: creatorCoverClub,
  djDeckVinyl,
  socialLivestream,
  socialVerticalReel,
  socialInspirationBoard,
} as const;

/**
 * Resolves a file inside /public (e.g. "app-logo.png", "pwa-192x192.png", "worklets/studio-gate-worklet.js")
 * against Vite's configured BASE_URL so assets work identically on root domains and GitHub Pages subpaths.
 */
export function resolvePublicAsset(relativePath: string): string {
  const cleanPath = relativePath.replace(/^\/+/, '');
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
  if (!base || base === '.') {
    return `./${cleanPath}`;
  }
  return `${base}/${cleanPath}`;
}

export function getStudioOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return '';
}

export function getStudioHostname(): string {
  if (typeof window !== 'undefined' && window.location?.hostname) {
    return window.location.hostname;
  }
  return 'localhost';
}

const PUBLIC_URL_STORAGE_KEY = 'sounddeck_public_app_url';

export function isAiStudioDevHost(hostname?: string): boolean {
  const host = (hostname ?? getStudioHostname()).trim().toLowerCase();
  return /^ais-dev-/i.test(host);
}

export function isAiStudioProxyHost(hostname?: string): boolean {
  const host = (hostname ?? getStudioHostname()).trim().toLowerCase();
  return /^ais-(dev|pre)-/i.test(host);
}

/**
 * Rewrites private AI Studio developer sandbox hosts (`ais-dev-...`) to the
 * shared preview host (`ais-pre-...`) so shared links do not fail with
 * "Check the URL and try again" for other Google accounts.
 */
export function toSharedAiStudioUrl(rawUrl: string): string {
  if (!rawUrl) return rawUrl;
  try {
    const parsed = new URL(rawUrl, typeof window !== 'undefined' ? window.location.href : 'https://localhost/');
    if (/^ais-dev-/i.test(parsed.hostname)) {
      parsed.hostname = parsed.hostname.replace(/^ais-dev-/i, 'ais-pre-');
    }
    return parsed.toString();
  } catch {
    return rawUrl.replace(/^(https?:\/\/)ais-dev-/i, '$1ais-pre-');
  }
}

export function getConfiguredPublicAppUrl(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = (window.localStorage.getItem(PUBLIC_URL_STORAGE_KEY) || '').trim();
      if (saved && /^https?:\/\//i.test(saved) && !/^https?:\/\/ais-dev-/i.test(saved)) {
        return saved;
      }
    }
  } catch {
    // Ignore storage errors in restricted browsers
  }
  const envPublic = (import.meta.env.VITE_PUBLIC_APP_URL || '').trim();
  if (envPublic && /^https?:\/\//i.test(envPublic) && !/^https?:\/\/ais-dev-/i.test(envPublic)) {
    return envPublic;
  }
  return '';
}

export function normalizePublicAppUrlInput(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  const withScheme =
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
  return toSharedAiStudioUrl(withScheme);
}

export function savePublicAppUrlWithValidation(url: string): {
  ok: boolean;
  savedUrl: string;
  error?: string;
} {
  const trimmed = url.trim();
  if (!trimmed) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(PUBLIC_URL_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
    return { ok: true, savedUrl: '' };
  }

  const normalized = normalizePublicAppUrlInput(trimmed);
  try {
    const parsed = new URL(normalized);
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname.includes('.')) {
      const clean = parsed.toString();
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(PUBLIC_URL_STORAGE_KEY, clean);
      }
      return { ok: true, savedUrl: clean };
    }
  } catch {
    // Fall through to error return
  }

  return {
    ok: false,
    savedUrl: getConfiguredPublicAppUrl(),
    error: 'Enter a valid public URL such as https://your-app.web.app',
  };
}

export function setConfiguredPublicAppUrl(url: string): string {
  return savePublicAppUrlWithValidation(url).savedUrl;
}

export function buildStudioActionUrl(
  baseUrl: string,
  params: Record<string, string> = {}
): string {
  const fallbackOrigin = getStudioOrigin() || 'https://localhost/';
  const raw = (baseUrl || '').trim() || fallbackOrigin;
  try {
    const parsed = new URL(raw, fallbackOrigin);
    parsed.hash = '';
    Object.entries(params).forEach(([key, value]) => {
      if (value) {
        parsed.searchParams.set(key, value);
      }
    });
    return parsed.toString();
  } catch {
    const cleanBase = raw.split('#')[0];
    const query = new URLSearchParams(params).toString();
    if (!query) return cleanBase;
    return `${cleanBase}${cleanBase.includes('?') ? '&' : '?'}${query}`;
  }
}

export async function probePublicUrlReachable(
  targetUrl: string,
  timeoutMs = 2800
): Promise<boolean> {
  if (typeof window === 'undefined' || !targetUrl) return false;
  let parsedTarget: URL;
  try {
    parsedTarget = new URL(targetUrl, window.location.href);
  } catch {
    return false;
  }

  if (parsedTarget.origin === window.location.origin) {
    return true;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const versionEndpoint = `${parsedTarget.origin}/api/app/version`;
    const response = await fetch(versionEndpoint, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) return false;
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return false;
    const data = (await response.json()) as { bootId?: string; buildId?: string } | null;
    return Boolean(data && (data.bootId || data.buildId));
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

export function getStudioAppBaseUrl(): string {
  const origin = getStudioOrigin();
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
  if (!origin) return base || '/';
  if (!base || base === '.') return `${origin}/`;
  return `${origin}${base}/`;
}

export const CANONICAL_SHARED_APP_URL =
  'https://ais-pre-dqeil73zmlyqb6ao3bclrh-586655090019.europe-west2.run.app/';

export function getShareableAppUrl(): string {
  const configured = getConfiguredPublicAppUrl();
  if (configured) {
    return configured;
  }
  const hostname = getStudioHostname().toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0'
  ) {
    return CANONICAL_SHARED_APP_URL;
  }
  const baseUrl = getStudioAppBaseUrl();
  if (typeof window === 'undefined') return toSharedAiStudioUrl(baseUrl);
  try {
    const parsed = new URL(baseUrl, window.location.href);
    parsed.search = '';
    parsed.hash = '';
    return toSharedAiStudioUrl(parsed.toString());
  } catch {
    return toSharedAiStudioUrl(baseUrl);
  }
}

export function getHostingModeInfo(): {
  isAiStudioDev: boolean;
  isAiStudioProxy: boolean;
  hasStandaloneOverride: boolean;
  currentOrigin: string;
  shareableUrl: string;
} {
  const hostname = getStudioHostname();
  const configured = getConfiguredPublicAppUrl();
  return {
    isAiStudioDev: isAiStudioDevHost(hostname),
    isAiStudioProxy: isAiStudioProxyHost(hostname),
    hasStandaloneOverride: Boolean(configured),
    currentOrigin: getStudioOrigin(),
    shareableUrl: getShareableAppUrl(),
  };
}

export async function copyTextSafely(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand below (handles Firefox strict, Opera Mini, and non-secure local previews)
  }
  try {
    if (typeof document === 'undefined') return false;
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return Boolean(copied);
  } catch {
    return false;
  }
}

