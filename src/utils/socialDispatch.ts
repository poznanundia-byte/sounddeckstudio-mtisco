import type { SocialAppFormPreference, SocialAppLinkRecord, SocialAppPlatform } from '../firebase';

export interface SocialPlatformMeta {
  id: SocialAppPlatform;
  name: string;
  shortTag: string;
  accentClass: string;
  badgeClass: string;
  placeholderHandle: string;
  defaultAppScheme: string;
  defaultWebUrl: string;
  supportsDirectTextPrefill: boolean;
  deliveryNote: string;
}

export const SOCIAL_APP_CATALOG: SocialPlatformMeta[] = [
  {
    id: 'instagram',
    name: 'Instagram',
    shortTag: 'IG',
    accentClass: 'text-pink-300 border-pink-500/40',
    badgeClass: 'bg-pink-500/15 text-pink-300 border-pink-500/30',
    placeholderHandle: '@your.ig.handle or https://instagram.com/yourhandle',
    defaultAppScheme: 'instagram://camera',
    defaultWebUrl: 'https://www.instagram.com/',
    supportsDirectTextPrefill: false,
    deliveryNote: 'Auto-copies formatted caption & link so you can paste straight into IG Story / Reel.',
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    shortTag: 'WA',
    accentClass: 'text-emerald-300 border-emerald-500/40',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    placeholderHandle: '+15550109988 or https://chat.whatsapp.com/...',
    defaultAppScheme: 'whatsapp://send?text={text}',
    defaultWebUrl: 'https://wa.me/?text={text}',
    supportsDirectTextPrefill: true,
    deliveryNote: 'Pre-fills full SoundDeck drop message in WhatsApp Desktop/Mobile App & Web.',
  },
  {
    id: 'x',
    name: 'X (Twitter)',
    shortTag: 'X',
    accentClass: 'text-sky-300 border-sky-500/40',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    placeholderHandle: '@yourxhandle or https://x.com/yourhandle',
    defaultAppScheme: 'twitter://post?message={text}',
    defaultWebUrl: 'https://twitter.com/intent/tweet?text={shortText}&url={url}&hashtags=SoundDeckStudio,NewMusic',
    supportsDirectTextPrefill: true,
    deliveryNote: 'Opens X App / Web composer pre-loaded with your headline, track & SoundDeck link.',
  },
  {
    id: 'youtube',
    name: 'YouTube',
    shortTag: 'YT',
    accentClass: 'text-red-300 border-red-500/40',
    badgeClass: 'bg-red-500/15 text-red-300 border-red-500/30',
    placeholderHandle: 'https://youtube.com/@yourchannel',
    defaultAppScheme: 'youtube://upload',
    defaultWebUrl: 'https://studio.youtube.com/',
    supportsDirectTextPrefill: false,
    deliveryNote: 'Launches YouTube App or YouTube Studio Web with title & description copied to clipboard.',
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    shortTag: 'TT',
    accentClass: 'text-cyan-300 border-cyan-500/40',
    badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
    placeholderHandle: '@your.tiktok or https://tiktok.com/@yourhandle',
    defaultAppScheme: 'tiktok://',
    defaultWebUrl: 'https://www.tiktok.com/upload',
    supportsDirectTextPrefill: false,
    deliveryNote: 'Opens TikTok App or TikTok Web Uploader with hook caption & tags copied to clipboard.',
  },
  {
    id: 'snapchat',
    name: 'Snapchat',
    shortTag: 'SC',
    accentClass: 'text-yellow-300 border-yellow-500/40',
    badgeClass: 'bg-yellow-500/15 text-yellow-300 border-yellow-500/30',
    placeholderHandle: 'snapchat.com/add/yourhandle or username',
    defaultAppScheme: 'snapchat://',
    defaultWebUrl: 'https://web.snapchat.com/',
    supportsDirectTextPrefill: false,
    deliveryNote: 'Opens Snapchat Mobile App or Snapchat Web with your SoundDeck link & caption copied.',
  },
  {
    id: 'facebook',
    name: 'Facebook',
    shortTag: 'FB',
    accentClass: 'text-blue-300 border-blue-500/40',
    badgeClass: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
    placeholderHandle: 'https://facebook.com/yourpage',
    defaultAppScheme: 'fb://',
    defaultWebUrl: 'https://www.facebook.com/sharer/sharer.php?u={url}&quote={text}',
    supportsDirectTextPrefill: true,
    deliveryNote: 'Pre-fills Facebook Web Sharer with your SoundDeck link & quote.',
  },
  {
    id: 'threads',
    name: 'Threads',
    shortTag: 'TH',
    accentClass: 'text-slate-200 border-slate-400/40',
    badgeClass: 'bg-slate-500/15 text-slate-200 border-slate-400/30',
    placeholderHandle: '@yourthreads or https://threads.net/@yourhandle',
    defaultAppScheme: 'barcelona://',
    defaultWebUrl: 'https://www.threads.net/intent/post?text={text}',
    supportsDirectTextPrefill: true,
    deliveryNote: 'Pre-fills Threads Web composer directly with your SoundDeck post.',
  },
  {
    id: 'telegram',
    name: 'Telegram',
    shortTag: 'TG',
    accentClass: 'text-sky-300 border-sky-400/40',
    badgeClass: 'bg-sky-400/15 text-sky-300 border-sky-400/30',
    placeholderHandle: '@yourchannel or https://t.me/yourchannel',
    defaultAppScheme: 'tg://msg_url?url={url}&text={shortText}',
    defaultWebUrl: 'https://t.me/share/url?url={url}&text={shortText}',
    supportsDirectTextPrefill: true,
    deliveryNote: 'Pre-fills Telegram App & Web channel/chat drop directly.',
  },
  {
    id: 'linkedin',
    name: 'LinkedIn',
    shortTag: 'IN',
    accentClass: 'text-blue-300 border-blue-400/40',
    badgeClass: 'bg-blue-400/15 text-blue-300 border-blue-400/30',
    placeholderHandle: 'https://linkedin.com/in/yourprofile',
    defaultAppScheme: 'linkedin://',
    defaultWebUrl: 'https://www.linkedin.com/sharing/share-offsite/?url={url}',
    supportsDirectTextPrefill: true,
    deliveryNote: 'Opens LinkedIn share composer with your SoundDeck release URL.',
  },
  {
    id: 'reddit',
    name: 'Reddit',
    shortTag: 'RD',
    accentClass: 'text-orange-300 border-orange-500/40',
    badgeClass: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
    placeholderHandle: 'r/WeAreTheMusicMakers or u/yourname',
    defaultAppScheme: 'reddit://',
    defaultWebUrl: 'https://www.reddit.com/submit?url={url}&title={title}',
    supportsDirectTextPrefill: true,
    deliveryNote: 'Pre-fills Reddit post title & SoundDeck link in your subreddit or profile.',
  },
  {
    id: 'discord',
    name: 'Discord',
    shortTag: 'DC',
    accentClass: 'text-indigo-300 border-indigo-500/40',
    badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
    placeholderHandle: 'discord.gg/yourserver or Discord Channel Webhook',
    defaultAppScheme: 'discord://',
    defaultWebUrl: 'https://discord.com/channels/@me',
    supportsDirectTextPrefill: false,
    deliveryNote: 'Supports automatic real-time push when a Discord Webhook URL is attached.',
  },
  {
    id: 'soundcloud',
    name: 'SoundCloud',
    shortTag: 'SC',
    accentClass: 'text-amber-300 border-amber-500/40',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    placeholderHandle: 'https://soundcloud.com/yourartist',
    defaultAppScheme: 'soundcloud://',
    defaultWebUrl: 'https://soundcloud.com/upload',
    supportsDirectTextPrefill: false,
    deliveryNote: 'Opens SoundCloud App or Uploader Web with track metadata copied.',
  },
  {
    id: 'spotify',
    name: 'Spotify',
    shortTag: 'SP',
    accentClass: 'text-green-300 border-green-500/40',
    badgeClass: 'bg-green-500/15 text-green-300 border-green-500/30',
    placeholderHandle: 'https://open.spotify.com/artist/... or Spotify username',
    defaultAppScheme: 'spotify://',
    defaultWebUrl: 'https://open.spotify.com/',
    supportsDirectTextPrefill: false,
    deliveryNote: 'Links your Spotify artist/user profile and syncs top tracks & recently played metadata.',
  },
  {
    id: 'pinterest',
    name: 'Pinterest',
    shortTag: 'PN',
    accentClass: 'text-rose-300 border-rose-500/40',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    placeholderHandle: 'https://pinterest.com/yourhandle',
    defaultAppScheme: 'pinterest://',
    defaultWebUrl: 'https://pinterest.com/pin/create/button/?url={url}&description={shortText}',
    supportsDirectTextPrefill: true,
    deliveryNote: 'Opens Pinterest Pin composer pre-filled with description & SoundDeck link.',
  },
  {
    id: 'custom',
    name: 'Other / Custom App',
    shortTag: 'APP',
    accentClass: 'text-violet-300 border-violet-500/40',
    badgeClass: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    placeholderHandle: 'https://myapp.com/@handle or myapp://compose?text={text}',
    defaultAppScheme: '',
    defaultWebUrl: '',
    supportsDirectTextPrefill: true,
    deliveryNote: 'Connect any external social app, community, automation webhook, or custom URL.',
  },
];

export function getSocialPlatformMeta(platform: SocialAppPlatform): SocialPlatformMeta {
  return SOCIAL_APP_CATALOG.find((item) => item.id === platform) || SOCIAL_APP_CATALOG[SOCIAL_APP_CATALOG.length - 1];
}

export interface DispatchPostPayload {
  id?: string;
  headline: string;
  caption: string;
  trackTitle: string;
  bpm: number;
  shareUrl: string;
  authorName?: string;
}

export interface ResolvedSocialTargets {
  appLaunchUrl: string | null;
  webLaunchUrl: string | null;
  androidIntentUrl: string | null;
  formattedText: string;
  shortText: string;
  showAppButton: boolean;
  showWebButton: boolean;
  meta: SocialPlatformMeta;
}

export const ANDROID_PACKAGE_IDS: Partial<Record<SocialAppPlatform, string>> = {
  instagram: 'com.instagram.android',
  whatsapp: 'com.whatsapp',
  facebook: 'com.facebook.katana',
  threads: 'com.instagram.barcelona',
  tiktok: 'com.zhiliaoapp.musically',
  youtube: 'com.google.android.youtube',
  x: 'com.twitter.android',
  snapchat: 'com.snapchat.android',
  telegram: 'org.telegram.messenger',
  discord: 'com.discord',
  reddit: 'com.reddit.frontpage',
  linkedin: 'com.linkedin.android',
  soundcloud: 'com.soundcloud.android',
  spotify: 'com.spotify.music',
  pinterest: 'com.pinterest',
};

export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent || '');
}

export function buildAndroidIntentUrl(
  platform: SocialAppPlatform,
  fallbackWebUrl: string | null,
  rawSchemeUrl?: string | null
): string | null {
  const pkg = ANDROID_PACKAGE_IDS[platform];
  if (!pkg) return null;

  const schemeSource = (rawSchemeUrl || '').trim();
  let scheme = platform === 'x' ? 'twitter' : platform === 'facebook' ? 'fb' : platform === 'threads' ? 'barcelona' : platform === 'telegram' ? 'tg' : String(platform);
  let authorityAndPath = 'share';

  if (schemeSource && !/^https?:/i.test(schemeSource) && /^[a-z][a-z0-9+.-]*:\/\//i.test(schemeSource)) {
    const colonIdx = schemeSource.indexOf('://');
    scheme = schemeSource.slice(0, colonIdx).toLowerCase();
    authorityAndPath = schemeSource.slice(colonIdx + 3) || 'open';
  } else if (fallbackWebUrl && /^https?:/i.test(fallbackWebUrl)) {
    const cleaned = fallbackWebUrl.replace(/^https?:\/\//i, '');
    scheme = 'https';
    authorityAndPath = cleaned;
  }

  const safeFallback =
    fallbackWebUrl && /^https?:/i.test(fallbackWebUrl)
      ? `;S.browser_fallback_url=${encodeURIComponent(fallbackWebUrl)}`
      : '';

  return `intent://${authorityAndPath}#Intent;scheme=${scheme};package=${pkg}${safeFallback};end`;
}

const UNSAFE_SCHEME_RE = /^\s*(javascript|data|vbscript|file):/i;
const VALID_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

export function sanitizeSocialLaunchUrl(rawUrl?: string | null): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || UNSAFE_SCHEME_RE.test(trimmed)) {
    return null;
  }
  if (VALID_SCHEME_RE.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.includes('.') && !trimmed.includes(' ') && !trimmed.startsWith('@')) {
    return `https://${trimmed}`;
  }
  return null;
}

function interpolateTemplate(
  template: string,
  tokens: { text: string; shortText: string; url: string; title: string }
): string {
  return template
    .replace(/\{text\}/g, encodeURIComponent(tokens.text))
    .replace(/\{shortText\}/g, encodeURIComponent(tokens.shortText))
    .replace(/\{url\}/g, encodeURIComponent(tokens.url))
    .replace(/\{title\}/g, encodeURIComponent(tokens.title));
}

function extractCleanHandle(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      const segs = u.pathname.split('/').filter(Boolean);
      return (segs[segs.length - 1] || '').replace(/^@/, '');
    } catch {
      return trimmed;
    }
  }
  return trimmed.replace(/^@/, '');
}

function extractWhatsAppDigits(raw: string): string {
  const trimmed = raw.trim();
  if (/wa\.me\/(\d+)/i.test(trimmed)) {
    const match = trimmed.match(/wa\.me\/(\d+)/i);
    return match?.[1] || '';
  }
  if (/^\+?[\d\s\-().]{7,20}$/.test(trimmed)) {
    return trimmed.replace(/[^\d]/g, '');
  }
  return '';
}

export function buildFormattedPostText(post: DispatchPostPayload): string {
  const parts = [
    post.headline.trim(),
    post.caption.trim(),
    `♫ ${post.trackTitle.trim() || 'Studio Release'} (${post.bpm} BPM)`,
    post.shareUrl ? `Listen / React on SoundDeck: ${post.shareUrl}` : '',
  ].filter(Boolean);
  return parts.join('\n\n');
}

export function resolveSocialLinkTargets(
  link: Pick<
    SocialAppLinkRecord,
    'platform' | 'handleOrUrl' | 'appDeepLink' | 'webAppUrl' | 'preferredForm'
  >,
  post: DispatchPostPayload
): ResolvedSocialTargets {
  const meta = getSocialPlatformMeta(link.platform);
  const formattedText = buildFormattedPostText(post);
  const rawShort = `${post.trackTitle ? `♫ ${post.trackTitle} — ` : ''}${post.headline}\n${post.caption}`.trim();
  const shortText = rawShort.length > 205 ? `${rawShort.slice(0, 202)}...` : rawShort;
  const tokens = {
    text: formattedText,
    shortText,
    url: post.shareUrl,
    title: post.headline.trim() || post.trackTitle.trim() || 'SoundDeck Release',
  };

  let appRaw = (link.appDeepLink || '').trim();
  let webRaw = (link.webAppUrl || '').trim();
  const handleOrUrl = (link.handleOrUrl || '').trim();

  if (!appRaw) {
    if (link.platform === 'whatsapp') {
      const digits = extractWhatsAppDigits(handleOrUrl);
      appRaw = digits
        ? `whatsapp://send?phone=${digits}&text=${encodeURIComponent(formattedText)}`
        : interpolateTemplate(meta.defaultAppScheme, tokens);
    } else if (link.platform === 'custom' && handleOrUrl && !/^https?:\/\//i.test(handleOrUrl) && VALID_SCHEME_RE.test(handleOrUrl)) {
      appRaw = handleOrUrl;
    } else if (meta.defaultAppScheme) {
      appRaw = interpolateTemplate(meta.defaultAppScheme, tokens);
    }
  } else {
    appRaw = interpolateTemplate(appRaw, tokens);
  }

  if (!webRaw) {
    if (link.platform === 'whatsapp') {
      const digits = extractWhatsAppDigits(handleOrUrl);
      if (/^https?:\/\/chat\.whatsapp\.com\//i.test(handleOrUrl)) {
        webRaw = handleOrUrl;
      } else {
        webRaw = digits
          ? `https://wa.me/${digits}?text=${encodeURIComponent(formattedText)}`
          : interpolateTemplate(meta.defaultWebUrl, tokens);
      }
    } else if (
      (link.platform === 'instagram' || link.platform === 'tiktok' || link.platform === 'youtube' || link.platform === 'snapchat' || link.platform === 'discord' || link.platform === 'soundcloud' || link.platform === 'custom') &&
      /^https?:\/\//i.test(handleOrUrl)
    ) {
      webRaw = handleOrUrl;
    } else if (link.platform === 'instagram' && handleOrUrl && !/^https?:\/\//i.test(handleOrUrl)) {
      const clean = extractCleanHandle(handleOrUrl);
      webRaw = clean ? `https://www.instagram.com/${encodeURIComponent(clean)}/` : meta.defaultWebUrl;
    } else if (link.platform === 'snapchat' && handleOrUrl && !/^https?:\/\//i.test(handleOrUrl)) {
      webRaw = 'https://web.snapchat.com/';
    } else if (meta.defaultWebUrl) {
      webRaw = interpolateTemplate(meta.defaultWebUrl, tokens);
    } else if (handleOrUrl) {
      webRaw = sanitizeSocialLaunchUrl(handleOrUrl) || '';
    }
  } else {
    webRaw = interpolateTemplate(webRaw, tokens);
  }

  const rawAppLaunchUrl = sanitizeSocialLaunchUrl(appRaw);
  const webLaunchUrl = sanitizeSocialLaunchUrl(webRaw);
  const androidIntentUrl = buildAndroidIntentUrl(link.platform, webLaunchUrl, rawAppLaunchUrl);
  const appLaunchUrl = isAndroidDevice() && androidIntentUrl ? androidIntentUrl : rawAppLaunchUrl;
  const pref: SocialAppFormPreference = link.preferredForm || 'both';

  return {
    appLaunchUrl,
    webLaunchUrl,
    androidIntentUrl,
    formattedText,
    shortText,
    showAppButton: Boolean(appLaunchUrl) && (pref === 'app' || pref === 'both'),
    showWebButton: Boolean(webLaunchUrl) && (pref === 'webapp' || pref === 'both'),
    meta,
  };
}
