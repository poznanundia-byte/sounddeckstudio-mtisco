import { getBotProtectionHeaders } from './recaptchaSecurity';

export interface SocialVideoChapter {
  timeSec: number;
  label: string;
}

export type SocialVideoCategory =
  | 'Music & Beats'
  | 'Youth Talent'
  | 'Tutorials'
  | 'Vlogs'
  | 'Podcasts'
  | 'Gaming'
  | 'Documentaries';

export const SOCIAL_VIDEO_CATEGORIES: SocialVideoCategory[] = [
  'Music & Beats',
  'Youth Talent',
  'Tutorials',
  'Vlogs',
  'Podcasts',
  'Gaming',
  'Documentaries',
];

export interface YouthChallengePrompt {
  tag: string;
  title: string;
  prompt: string;
  recommendedFormat: 'reel' | 'video' | 'post';
}

export const YOUTH_GLOBAL_CHALLENGES: YouthChallengePrompt[] = [
  {
    tag: 'YouthVoices2026',
    title: 'Global Youth Story',
    prompt: 'What is something building in your city, campus, or studio that the whole world needs to see?',
    recommendedFormat: 'video',
  },
  {
    tag: '60SecTalent',
    title: '60-Sec Talent Showcase',
    prompt: 'Drop 60 seconds of raw singing, freestyle, coding, dance, beat-making, comedy, or visual art.',
    recommendedFormat: 'reel',
  },
  {
    tag: 'BuildInPublic',
    title: 'Creator Build Diary',
    prompt: 'Share a full walkthrough, mini-documentary, or screen + facecam breakdown of your latest project.',
    recommendedFormat: 'video',
  },
  {
    tag: 'GlobalBeats',
    title: 'World Beat Cypher',
    prompt: 'Flip a rhythm or vocal hook from your region — open for anyone globally to Duet or Remix!',
    recommendedFormat: 'reel',
  },
  {
    tag: 'CampusCreators',
    title: 'Student & Self-Taught Spotlight',
    prompt: 'Teach one practical skill you mastered from your bedroom, dorm, or community center.',
    recommendedFormat: 'video',
  },
];

export interface SocialVideoMetadata {
  kind: 'short' | 'long' | 'duet';
  category?: SocialVideoCategory | string;
  durationSec?: number;
  chapters?: SocialVideoChapter[];
  embedProvider?: 'youtube' | 'vimeo' | 'direct';
  embedUrl?: string;
  duetOfPostId?: string;
  duetOfAuthorName?: string;
  duetOfTitle?: string;
  duetOfMediaUrl?: string;
  duetOfMediaType?: 'video' | 'image' | 'audio';
  challengeTag?: string;
}

export function parseVideoMeta(json?: string): SocialVideoMetadata | null {
  if (!json || typeof json !== 'string') return null;
  try {
    const parsed = JSON.parse(json) as Partial<SocialVideoMetadata>;
    if (!parsed || typeof parsed !== 'object') return null;
    const chapters = Array.isArray(parsed.chapters)
      ? parsed.chapters
          .filter(
            (c): c is SocialVideoChapter =>
              Boolean(c) &&
              typeof c.timeSec === 'number' &&
              Number.isFinite(c.timeSec) &&
              typeof c.label === 'string' &&
              c.label.trim().length > 0
          )
          .map((c) => ({
            timeSec: Math.max(0, Math.round(c.timeSec)),
            label: c.label.trim().slice(0, 64),
          }))
          .sort((a, b) => a.timeSec - b.timeSec)
          .slice(0, 24)
      : undefined;

    return {
      kind: parsed.kind === 'long' || parsed.kind === 'duet' ? parsed.kind : 'short',
      category: typeof parsed.category === 'string' ? parsed.category.slice(0, 40) : undefined,
      durationSec:
        typeof parsed.durationSec === 'number' && Number.isFinite(parsed.durationSec)
          ? Math.max(0, Math.round(parsed.durationSec))
          : undefined,
      chapters,
      embedProvider:
        parsed.embedProvider === 'youtube' ||
        parsed.embedProvider === 'vimeo' ||
        parsed.embedProvider === 'direct'
          ? parsed.embedProvider
          : undefined,
      embedUrl: typeof parsed.embedUrl === 'string' ? parsed.embedUrl.slice(0, 320) : undefined,
      duetOfPostId: typeof parsed.duetOfPostId === 'string' ? parsed.duetOfPostId.slice(0, 128) : undefined,
      duetOfAuthorName:
        typeof parsed.duetOfAuthorName === 'string' ? parsed.duetOfAuthorName.slice(0, 80) : undefined,
      duetOfTitle: typeof parsed.duetOfTitle === 'string' ? parsed.duetOfTitle.slice(0, 120) : undefined,
      duetOfMediaUrl:
        typeof parsed.duetOfMediaUrl === 'string' ? parsed.duetOfMediaUrl.slice(0, 500) : undefined,
      duetOfMediaType:
        parsed.duetOfMediaType === 'video' ||
        parsed.duetOfMediaType === 'image' ||
        parsed.duetOfMediaType === 'audio'
          ? parsed.duetOfMediaType
          : undefined,
      challengeTag: typeof parsed.challengeTag === 'string' ? parsed.challengeTag.slice(0, 40) : undefined,
    };
  } catch {
    return null;
  }
}

export function serializeVideoMeta(meta: SocialVideoMetadata): string {
  const clean: SocialVideoMetadata = {
    kind: meta.kind,
    ...(meta.category ? { category: meta.category.slice(0, 40) } : {}),
    ...(typeof meta.durationSec === 'number' && Number.isFinite(meta.durationSec)
      ? { durationSec: Math.max(0, Math.round(meta.durationSec)) }
      : {}),
    ...(Array.isArray(meta.chapters) && meta.chapters.length > 0
      ? {
          chapters: meta.chapters
            .filter((c) => c.label.trim().length > 0)
            .map((c) => ({
              timeSec: Math.max(0, Math.round(c.timeSec)),
              label: c.label.trim().slice(0, 64),
            }))
            .sort((a, b) => a.timeSec - b.timeSec)
            .slice(0, 20),
        }
      : {}),
    ...(meta.embedProvider ? { embedProvider: meta.embedProvider } : {}),
    ...(meta.embedUrl ? { embedUrl: meta.embedUrl.slice(0, 320) } : {}),
    ...(meta.duetOfPostId ? { duetOfPostId: meta.duetOfPostId.slice(0, 128) } : {}),
    ...(meta.duetOfAuthorName ? { duetOfAuthorName: meta.duetOfAuthorName.slice(0, 80) } : {}),
    ...(meta.duetOfTitle ? { duetOfTitle: meta.duetOfTitle.slice(0, 120) } : {}),
    ...(meta.duetOfMediaUrl && !meta.duetOfMediaUrl.startsWith('data:')
      ? { duetOfMediaUrl: meta.duetOfMediaUrl.slice(0, 500) }
      : {}),
    ...(meta.duetOfMediaType ? { duetOfMediaType: meta.duetOfMediaType } : {}),
    ...(meta.challengeTag ? { challengeTag: meta.challengeTag.slice(0, 40) } : {}),
  };
  return JSON.stringify(clean).slice(0, 3900);
}

export function formatDurationClock(totalSec?: number): string {
  if (typeof totalSec !== 'number' || !Number.isFinite(totalSec) || totalSec <= 0) {
    return '0:00';
  }
  const sec = Math.floor(totalSec);
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function parseClockToSeconds(raw: string): number | null {
  const clean = raw.trim();
  if (!clean) return null;
  if (/^\d+$/.test(clean)) return Math.max(0, Number(clean));
  const parts = clean.split(':').map((p) => Number(p.trim()));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return null;
}

export function formatViewCount(views = 0): string {
  if (views >= 1_000_000) return `${(views / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (views >= 1_000) return `${(views / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.max(0, Math.round(views)));
}

export interface ParsedExternalVideo {
  provider: 'youtube' | 'vimeo' | 'direct';
  embedUrl: string;
  watchUrl: string;
  posterUrl?: string;
  isShortHint?: boolean;
}

export function parseExternalVideoEmbed(rawInput: string): ParsedExternalVideo | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = parsedUrl.hostname.toLowerCase();

  // YouTube
  if (host.includes('youtube.com') || host.includes('youtu.be') || host.includes('youtube-nocookie.com')) {
    let videoId = '';
    let isShortHint = false;
    if (host.includes('youtu.be')) {
      videoId = parsedUrl.pathname.replace(/^\/+/, '').split('/')[0] || '';
    } else if (parsedUrl.pathname.startsWith('/shorts/')) {
      videoId = parsedUrl.pathname.replace('/shorts/', '').split('/')[0] || '';
      isShortHint = true;
    } else if (parsedUrl.pathname.startsWith('/embed/')) {
      videoId = parsedUrl.pathname.replace('/embed/', '').split('/')[0] || '';
    } else if (parsedUrl.pathname.startsWith('/live/')) {
      videoId = parsedUrl.pathname.replace('/live/', '').split('/')[0] || '';
    } else {
      videoId = parsedUrl.searchParams.get('v') || '';
    }
    const safeId = videoId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
    if (!safeId) return null;
    return {
      provider: 'youtube',
      embedUrl: `https://www.youtube.com/embed/${safeId}?rel=0&modestbranding=1`,
      watchUrl: `https://www.youtube.com/watch?v=${safeId}`,
      posterUrl: `https://i.ytimg.com/vi/${safeId}/hqdefault.jpg`,
      isShortHint,
    };
  }

  // Vimeo
  if (host.includes('vimeo.com')) {
    const segs = parsedUrl.pathname.split('/').filter(Boolean);
    const id = segs.reverse().find((s) => /^\d+$/.test(s));
    if (!id) return null;
    return {
      provider: 'vimeo',
      embedUrl: `https://player.vimeo.com/video/${id}`,
      watchUrl: `https://vimeo.com/${id}`,
    };
  }

  // Direct mp4/webm/m4v/mov URL
  if (/^https?:\/\//i.test(parsedUrl.toString())) {
    return {
      provider: 'direct',
      embedUrl: parsedUrl.toString(),
      watchUrl: parsedUrl.toString(),
    };
  }

  return null;
}

export async function extractVideoDurationAndPoster(
  source: File | Blob | string
): Promise<{ durationSec?: number; width?: number; height?: number; posterDataUrl?: string }> {
  if (typeof document === 'undefined') return {};
  const isBlob = typeof source !== 'string';
  const objectUrl = isBlob ? URL.createObjectURL(source) : source;

  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    if (!isBlob && !source.startsWith('/')) {
      video.crossOrigin = 'anonymous';
    }

    let settled = false;
    const finish = (res: { durationSec?: number; width?: number; height?: number; posterDataUrl?: string }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (isBlob) {
        URL.revokeObjectURL(objectUrl);
      }
      video.removeAttribute('src');
      video.load();
      resolve(res);
    };

    const timer = window.setTimeout(() => {
      finish({});
    }, 6500);

    video.onloadedmetadata = () => {
      const durationSec =
        Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : undefined;
      const width = video.videoWidth || undefined;
      const height = video.videoHeight || undefined;

      try {
        const targetSeek = durationSec ? Math.min(1.5, Math.max(0.1, durationSec * 0.12)) : 0.2;
        video.currentTime = targetSeek;
      } catch {
        finish({ durationSec, width, height });
      }
    };

    video.onseeked = () => {
      const durationSec =
        Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : undefined;
      const width = video.videoWidth || 640;
      const height = video.videoHeight || 360;
      let posterDataUrl: string | undefined;
      try {
        const maxDim = 480;
        const scale = Math.min(1, maxDim / Math.max(width, height));
        const cw = Math.max(1, Math.round(width * scale));
        const ch = Math.max(1, Math.round(height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, cw, ch);
          const candidate = canvas.toDataURL('image/jpeg', 0.7);
          if (candidate.length <= 42000) {
            posterDataUrl = candidate;
          } else {
            const smaller = canvas.toDataURL('image/jpeg', 0.48);
            if (smaller.length <= 42000) posterDataUrl = smaller;
          }
        }
      } catch {
        posterDataUrl = undefined;
      }
      finish({ durationSec, width, height, posterDataUrl });
    };

    video.onerror = () => finish({});
    video.src = objectUrl;
  });
}

export async function uploadSocialMediaFile(
  fileOrBlob: File | Blob,
  idToken: string,
  onProgress?: (pct: number) => void
): Promise<{ url: string; mediaId: string; sizeBytes: number; mimeType: string }> {
  const mimeType = fileOrBlob.type || 'video/mp4';
  const fileName = fileOrBlob instanceof File ? fileOrBlob.name : 'recording.webm';
  const extFromName = fileName.includes('.') ? fileName.split('.').pop()?.toLowerCase() : '';
  const extFromMime = mimeType.includes('webm')
    ? 'webm'
    : mimeType.includes('quicktime')
    ? 'mov'
    : mimeType.includes('mpeg')
    ? 'mp3'
    : mimeType.includes('wav')
    ? 'wav'
    : 'mp4';
  const ext = extFromName || extFromMime;

  const shieldHeaders = await getBotProtectionHeaders('social_media_upload').catch(() => ({}));

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/social/media/upload', true);
    xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-Media-Mime', mimeType);
    xhr.setRequestHeader('X-Media-Ext', ext);
    for (const [k, v] of Object.entries(shieldHeaders)) {
      if (v) xhr.setRequestHeader(k, v);
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress?.(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText) as {
            ok?: boolean;
            url?: string;
            mediaId?: string;
            sizeBytes?: number;
            mimeType?: string;
            error?: string;
          };
          if (parsed.ok && parsed.url) {
            onProgress?.(100);
            resolve({
              url: parsed.url,
              mediaId: parsed.mediaId || '',
              sizeBytes: parsed.sizeBytes || fileOrBlob.size,
              mimeType: parsed.mimeType || mimeType,
            });
            return;
          }
          reject(new Error(parsed.error || 'Upload returned an unexpected response.'));
        } catch {
          reject(new Error('Could not parse media upload response.'));
        }
      } else {
        try {
          const errJson = JSON.parse(xhr.responseText) as { error?: string };
          reject(new Error(errJson.error || `Upload failed with status ${xhr.status}.`));
        } catch {
          reject(new Error(`Upload failed with status ${xhr.status}.`));
        }
      }
    };

    xhr.onerror = () => reject(new Error('Network error during media upload.'));
    xhr.onabort = () => reject(new Error('Media upload was cancelled.'));
    xhr.send(fileOrBlob);
  });
}

export interface SocialComposerDraft {
  postFormat: string;
  postTitle: string;
  postBody: string;
  postTagsInput: string;
  videoCategory: string;
  chaptersText: string;
  challengeTag?: string;
  savedAtMs: number;
}

const COMPOSER_DRAFT_KEY_PREFIX = 'sounddeck_social_composer_draft_';

export function saveSocialComposerDraft(uid: string | undefined, draft: SocialComposerDraft): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${COMPOSER_DRAFT_KEY_PREFIX}${uid || 'guest'}`, JSON.stringify(draft));
  } catch {
    // ignore storage quota errors
  }
}

export function loadSocialComposerDraft(uid: string | undefined): SocialComposerDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${COMPOSER_DRAFT_KEY_PREFIX}${uid || 'guest'}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SocialComposerDraft>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!parsed.postTitle && !parsed.postBody && !parsed.postTagsInput) return null;
    return {
      postFormat: String(parsed.postFormat || 'post'),
      postTitle: String(parsed.postTitle || ''),
      postBody: String(parsed.postBody || ''),
      postTagsInput: String(parsed.postTagsInput || ''),
      videoCategory: String(parsed.videoCategory || 'Music & Beats'),
      chaptersText: String(parsed.chaptersText || ''),
      challengeTag: typeof parsed.challengeTag === 'string' ? parsed.challengeTag : undefined,
      savedAtMs: typeof parsed.savedAtMs === 'number' ? parsed.savedAtMs : Date.now(),
    };
  } catch {
    return null;
  }
}

export function clearSocialComposerDraft(uid: string | undefined): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${COMPOSER_DRAFT_KEY_PREFIX}${uid || 'guest'}`);
  } catch {
    // ignore
  }
}
