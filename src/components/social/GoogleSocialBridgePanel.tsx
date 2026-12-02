import { useState } from 'react';
import {
  Share2,
  Sparkles,
  CheckCircle2,
  Smartphone,
  Globe,
  Volume2,
  ArrowDownUp,
  Info,
  Zap,
  ExternalLink,
  Copy,
  Check,
  Loader2,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  type CreatorPrivateInfo,
  type CreatorProfile,
  type SaveSocialAppLinkInput,
  type SocialAppLinkRecord,
  type SocialAppPlatform,
  type SocialSyncConfig,
} from '../../firebase';
import {
  getAudioContext,
  renderGrooveBuffer,
  audioBufferToWavBlob,
  triggerBlobDownload,
  type GlobalGrooveStyle,
} from '../../audio/studioAudio';
import { copyTextSafely } from '../../assets/studioAssets';
import {
  resolveSocialLinkTargets,
  type DispatchPostPayload,
} from '../../utils/socialDispatch';
import { recordSocialPlatformClick } from '../../utils/socialMetricsStore';

export interface IncomingSharePayload {
  title?: string;
  text?: string;
  url?: string;
  trackTitle?: string;
  sourceLabel?: string;
}

interface GoogleSocialBridgePanelProps {
  user: User | null;
  profile?: CreatorProfile | null;
  privateInfo: CreatorPrivateInfo | null;
  socialSyncConfig: SocialSyncConfig;
  socialAppLinks: SocialAppLinkRecord[];
  activePost: DispatchPostPayload;
  audioStyle: GlobalGrooveStyle;
  incomingSharePayload?: IncomingSharePayload | null;
  onDismissIncomingShare?: () => void;
  onOpenAuth: () => void;
  onSyncWithGoogle: (
    nextConfig: SocialSyncConfig,
    nextHandles: {
      instagramHandle: string;
      tiktokHandle: string;
      facebookPage: string;
      whatsappNumber: string;
      youtubeChannel: string;
    },
    missingLinks: SaveSocialAppLinkInput[]
  ) => Promise<void>;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
  onJumpToWebhookRelay: () => void;
}

interface QuickMetaTarget {
  platform: SocialAppPlatform;
  name: string;
  tag: string;
  accent: string;
  defaultLabel: string;
}

const META_AND_SOCIAL_TARGETS: QuickMetaTarget[] = [
  {
    platform: 'instagram',
    name: 'Instagram',
    tag: 'Meta · Reels / Story',
    accent: 'border-pink-500/40 text-pink-300 bg-pink-500/10',
    defaultLabel: 'Instagram Studio',
  },
  {
    platform: 'whatsapp',
    name: 'WhatsApp',
    tag: 'Meta · Chat / Status',
    accent: 'border-emerald-500/40 text-emerald-300 bg-emerald-500/10',
    defaultLabel: 'WhatsApp Broadcast',
  },
  {
    platform: 'facebook',
    name: 'Facebook',
    tag: 'Meta · Feed / Page',
    accent: 'border-blue-500/40 text-blue-300 bg-blue-500/10',
    defaultLabel: 'Facebook Page',
  },
  {
    platform: 'threads',
    name: 'Threads',
    tag: 'Meta · Text Drop',
    accent: 'border-slate-400/40 text-slate-200 bg-slate-500/10',
    defaultLabel: 'Threads Profile',
  },
  {
    platform: 'tiktok',
    name: 'TikTok',
    tag: 'Short Video',
    accent: 'border-cyan-500/40 text-cyan-300 bg-cyan-500/10',
    defaultLabel: 'TikTok Creator',
  },
  {
    platform: 'youtube',
    name: 'YouTube',
    tag: 'Google · Shorts / Studio',
    accent: 'border-red-500/40 text-red-300 bg-red-500/10',
    defaultLabel: 'YouTube Channel',
  },
];

function deriveCreatorSlug(user: User | null, profile?: CreatorProfile | null): string {
  const source =
    profile?.buyMeSodaHandle ||
    profile?.displayName ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    'sounddeck.artist';
  const cleaned = source
    .toLowerCase()
    .replace(/[^a-z0-9._]+/g, '')
    .replace(/^[._]+|[._]+$/g, '');
  return (cleaned || 'sounddeckartist').slice(0, 28);
}

export function GoogleSocialBridgePanel({
  user,
  profile,
  privateInfo,
  socialSyncConfig,
  socialAppLinks,
  activePost,
  audioStyle,
  incomingSharePayload,
  onDismissIncomingShare,
  onOpenAuth,
  onSyncWithGoogle,
  onNotify,
  onError,
  onJumpToWebhookRelay,
}: GoogleSocialBridgePanelProps) {
  const [syncingGoogle, setSyncingGoogle] = useState(false);
  const [sharingAudioClip, setSharingAudioClip] = useState(false);
  const [sharingPost, setSharingPost] = useState(false);
  const [copiedPayload, setCopiedPayload] = useState(false);

  const creatorSlug = deriveCreatorSlug(user, profile);
  const supportsWebShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleOneClickGoogleSync = async () => {
    if (!user) {
      onOpenAuth();
      onNotify('Sign in with Google first so SoundDeck can sync all social app links to your cloud profile.');
      return;
    }
    setSyncingGoogle(true);
    try {
      const nextHandles = {
        instagramHandle: privateInfo?.instagramHandle?.trim() || `@${creatorSlug}`,
        tiktokHandle: privateInfo?.tiktokHandle?.trim() || `@${creatorSlug}`,
        facebookPage: privateInfo?.facebookPage?.trim() || `https://facebook.com/${creatorSlug}`,
        whatsappNumber: privateInfo?.whatsappNumber?.trim() || '',
        youtubeChannel: privateInfo?.youtubeChannel?.trim() || `https://youtube.com/@${creatorSlug}`,
      };

      const nextConfig: SocialSyncConfig = {
        ...socialSyncConfig,
        instagramEnabled: true,
        tiktokEnabled: true,
        youtubeEnabled: true,
        facebookEnabled: true,
        whatsappEnabled: true,
        soundcloudEnabled: true,
        autoPublishTracks: true,
        autoPublishReels: true,
        youtubeChannel: nextHandles.youtubeChannel,
      };

      const existingPlatforms = new Set(socialAppLinks.map((l) => l.platform));
      const missingLinks: SaveSocialAppLinkInput[] = [];

      const seedMap: {
        platform: SocialAppPlatform;
        label: string;
        handleOrUrl: string;
      }[] = [
        { platform: 'instagram', label: 'Instagram Studio', handleOrUrl: nextHandles.instagramHandle },
        { platform: 'whatsapp', label: 'WhatsApp Broadcast', handleOrUrl: nextHandles.whatsappNumber || `@${creatorSlug}` },
        { platform: 'facebook', label: 'Facebook Page', handleOrUrl: nextHandles.facebookPage },
        { platform: 'threads', label: 'Threads Profile', handleOrUrl: `@${creatorSlug}` },
        { platform: 'tiktok', label: 'TikTok Creator', handleOrUrl: nextHandles.tiktokHandle },
        { platform: 'youtube', label: 'YouTube Channel', handleOrUrl: nextHandles.youtubeChannel },
        { platform: 'x', label: 'X (Twitter)', handleOrUrl: `@${creatorSlug}` },
      ];

      seedMap.forEach((item) => {
        if (!existingPlatforms.has(item.platform)) {
          missingLinks.push({
            platform: item.platform,
            label: item.label,
            handleOrUrl: item.handleOrUrl,
            preferredForm: 'both',
            autoReceiveOnPost: true,
            enabled: true,
          });
        }
      });

      await onSyncWithGoogle(nextConfig, nextHandles, missingLinks);
      onNotify(
        `Synced ${missingLinks.length > 0 ? `${missingLinks.length} social apps + ` : ''}handles to Google account (${user.email || creatorSlug}).`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to sync Google identity across social apps.');
    } finally {
      setSyncingGoogle(false);
    }
  };

  const handleNativeShareText = async () => {
    const shareText = `${activePost.headline}\n\n${activePost.caption}\n♫ ${activePost.trackTitle} (${activePost.bpm} BPM)`;
    await copyTextSafely(`${shareText}\n${activePost.shareUrl}`);

    if (!supportsWebShare) {
      onNotify('Copied formatted post & SoundDeck link — paste directly into Instagram, WhatsApp, or Facebook.');
      return;
    }
    setSharingPost(true);
    try {
      await navigator.share({
        title: `${activePost.trackTitle} — SoundDeck Studio`,
        text: shareText,
        url: activePost.shareUrl,
      });
      onNotify('Shared via your phone’s native app chooser!');
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        onNotify('Post copied to clipboard — ready to paste into any app.');
      }
    } finally {
      setSharingPost(false);
    }
  };

  const handleShareAudioClipToApps = async () => {
    setSharingAudioClip(true);
    try {
      const ctx = getAudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const buffer = await renderGrooveBuffer(audioStyle, Math.max(60, Math.min(180, activePost.bpm || 112)), 4);
      const wavBlob = audioBufferToWavBlob(buffer);
      const safeFileBase =
        (activePost.trackTitle || 'sounddeck-snippet')
          .toLowerCase()
          .replace(/[^a-z0-9-_]+/g, '-')
          .replace(/^-|-$/g, '') || 'sounddeck-snippet';
      const audioFile = new File([wavBlob], `${safeFileBase}.wav`, { type: 'audio/wav' });

      const shareText = `${activePost.headline} — ♫ ${activePost.trackTitle} (${activePost.bpm} BPM)\n${activePost.shareUrl}`;
      await copyTextSafely(shareText);

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [audioFile] })
      ) {
        await navigator.share({
          files: [audioFile],
          title: `${activePost.trackTitle} (Studio Bounce)`,
          text: shareText,
        });
        onNotify('Sent playable .WAV studio bounce directly into your phone share sheet!');
      } else {
        triggerBlobDownload(wavBlob, `${safeFileBase}.wav`);
        onNotify('Downloaded playable .WAV clip & copied caption — attach directly to WhatsApp, Instagram Reels, or Facebook!');
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        onError(err instanceof Error ? err.message : 'Unable to export audio clip for sharing.');
      }
    } finally {
      setSharingAudioClip(false);
    }
  };

  const handleCopyCaptionBundle = async () => {
    const bundle = `${activePost.headline}\n\n${activePost.caption}\n\n♫ ${activePost.trackTitle} (${activePost.bpm} BPM)\nListen & react: ${activePost.shareUrl}`;
    const ok = await copyTextSafely(bundle);
    if (ok) {
      setCopiedPayload(true);
      onNotify('Copied full Meta / Social post + SoundDeck link to clipboard.');
      window.setTimeout(() => setCopiedPayload(false), 1800);
    }
  };

  return (
    <div className="rounded-xl bg-[#13161B] border border-indigo-500/35 p-4 sm:p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[#232833] pb-3.5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
            <h3 className="font-display text-base font-bold text-slate-100">
              Google-Synced Cross-App &amp; Meta Bridge (Instagram, WhatsApp, Facebook)
            </h3>
          </div>
          <p className="text-xs text-slate-400 max-w-3xl">
            Sync your Google profile across every social channel and bypass Meta API locks using native OS App-to-App sharing, `.WAV` audio clip drops, Android Intent links, and two-way PWA Share Targets.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOneClickGoogleSync}
          disabled={syncingGoogle}
          className="min-h-[48px] px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-all shrink-0 disabled:opacity-60"
        >
          {syncingGoogle ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <CheckCircle2 className="w-4 h-4" />
          )}
          <span>
            {user
              ? syncingGoogle
                ? 'Syncing Channels...'
                : 'Sync All Apps with Google Profile'
              : 'Sign in with Google to Sync'}
          </span>
        </button>
      </div>

      {/* Incoming Share Payload Banner (when user shares FROM Instagram/WhatsApp/FB INTO SoundDeck) */}
      {incomingSharePayload && (incomingSharePayload.title || incomingSharePayload.text || incomingSharePayload.url) && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/40 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 text-xs">
            <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
              <ArrowDownUp className="w-3.5 h-3.5" />
              <span>
                {incomingSharePayload.sourceLabel === 'Discover Tab'
                  ? 'Loaded Track Metadata & Studio Link From Discover Tab'
                  : 'Received Incoming Share From External Social App'}
              </span>
            </div>
            <p className="text-slate-300">
              Pre-loaded into your Social Hub composer:
              {incomingSharePayload.title ? ` "${incomingSharePayload.title}"` : ''}
              {incomingSharePayload.url ? ` (${incomingSharePayload.url})` : ''}
            </p>
          </div>
          {onDismissIncomingShare && (
            <button
              type="button"
              onClick={onDismissIncomingShare}
              className="min-h-[36px] px-3 py-1 rounded-lg bg-[#0B0D10] border border-[#232833] text-[11px] text-slate-300 hover:text-white active:scale-95 transition-all shrink-0"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* Honest Technical Breakdown of Google OAuth vs Meta OAuth */}
      <div className="rounded-lg bg-[#0B0D10] border border-[#232833] p-3 flex items-start gap-2.5 text-xs text-slate-300">
        <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
        <div className="space-y-1 leading-relaxed">
          <span className="font-semibold text-slate-100">Why Google Sign-In alone cannot pull Meta OAuth permissions: </span>
          <span>
            Google OAuth tokens only unlock Google services (like Google Drive &amp; YouTube) — Meta isolates Instagram, WhatsApp, and Facebook behind separate security systems so no external Google app can silently read your Meta passwords or tokens.
          </span>
          <div className="text-amber-300/90 font-medium">
            SoundDeck’s outside-the-box solution: use your phone’s built-in authenticated Meta apps directly via OS Share Sheets, attach real `.WAV` studio clips, launch native Android `intent://` deep links, or bridge via Make/Zapier relays!
          </div>
        </div>
      </div>

      {/* Primary Action Strip: Native Share + Audio WAV Share + Copy + Relay */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <button
          type="button"
          onClick={handleNativeShareText}
          disabled={sharingPost}
          className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600/30 to-sky-600/20 hover:from-indigo-600/40 hover:to-sky-600/30 active:scale-95 border border-indigo-500/40 text-xs font-semibold text-slate-100 flex items-center justify-center gap-2 transition-all"
        >
          {sharingPost ? <Loader2 className="w-4 h-4 animate-spin text-sky-300" /> : <Share2 className="w-4 h-4 text-sky-300" />}
          <span>{supportsWebShare ? 'Share to Any Installed App' : 'Copy Post & Link'}</span>
        </button>

        <button
          type="button"
          onClick={handleShareAudioClipToApps}
          disabled={sharingAudioClip}
          className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600/25 to-teal-600/20 hover:from-emerald-600/35 hover:to-teal-600/30 active:scale-95 border border-emerald-500/40 text-xs font-semibold text-emerald-200 flex items-center justify-center gap-2 transition-all"
        >
          {sharingAudioClip ? <Loader2 className="w-4 h-4 animate-spin" /> : <Volume2 className="w-4 h-4 text-emerald-300" />}
          <span>{sharingAudioClip ? 'Rendering Audio...' : 'Share .WAV Clip to IG / WA'}</span>
        </button>

        <button
          type="button"
          onClick={handleCopyCaptionBundle}
          className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-[#0B0D10] hover:bg-[#1B2028] active:scale-95 border border-[#232833] text-xs font-medium text-slate-200 flex items-center justify-center gap-2 transition-all"
        >
          {copiedPayload ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4 text-amber-400" />}
          <span>{copiedPayload ? 'Copied Full Drop!' : 'Copy Meta Post Bundle'}</span>
        </button>

        <button
          type="button"
          onClick={onJumpToWebhookRelay}
          className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-[#0B0D10] hover:bg-[#1B2028] active:scale-95 border border-purple-500/35 text-xs font-medium text-purple-200 flex items-center justify-center gap-2 transition-all"
        >
          <Zap className="w-4 h-4 text-purple-300" />
          <span>Auto-Post Relay (Make / Zapier)</span>
        </button>
      </div>

      {/* Zero-Secret Meta & Social Quick-Launcher Cards */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Instant App &amp; Web Bridges (Auto-Copies Caption + Uses Android Intent Fallback)
          </span>
          <span className="text-[11px] font-mono text-slate-500">
            Handle ID: @{creatorSlug}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {META_AND_SOCIAL_TARGETS.map((target) => {
            const linked = socialAppLinks.find((l) => l.platform === target.platform);
            const fallbackHandle =
              target.platform === 'instagram'
                ? privateInfo?.instagramHandle || `@${creatorSlug}`
                : target.platform === 'whatsapp'
                ? privateInfo?.whatsappNumber || ''
                : target.platform === 'facebook'
                ? privateInfo?.facebookPage || `https://facebook.com/${creatorSlug}`
                : target.platform === 'tiktok'
                ? privateInfo?.tiktokHandle || `@${creatorSlug}`
                : target.platform === 'youtube'
                ? privateInfo?.youtubeChannel || `https://youtube.com/@${creatorSlug}`
                : `@${creatorSlug}`;

            const resolved = resolveSocialLinkTargets(
              linked || {
                platform: target.platform,
                handleOrUrl: fallbackHandle,
                preferredForm: 'both',
              },
              activePost
            );

            return (
              <div
                key={target.platform}
                className="rounded-xl bg-[#0B0D10] border border-[#232833] p-3 flex items-center justify-between gap-2.5"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${target.accent}`}>
                      {target.name}
                    </span>
                    {linked && (
                      <span className="text-[9px] font-mono text-emerald-400">SYNCED</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {linked?.handleOrUrl || fallbackHandle || target.tag}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {resolved.appLaunchUrl && (
                    <a
                      href={resolved.appLaunchUrl}
                      onClick={() => {
                        recordSocialPlatformClick(target.platform);
                        void copyTextSafely(resolved.formattedText).then((ok) => {
                          if (ok) {
                            onNotify(`Launching ${target.name} App with post copied to clipboard.`);
                          }
                        });
                      }}
                      className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 text-[11px] font-semibold flex items-center gap-1 transition-all"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>App</span>
                    </a>
                  )}
                  {resolved.webLaunchUrl && (
                    <a
                      href={resolved.webLaunchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        recordSocialPlatformClick(target.platform);
                        void copyTextSafely(resolved.formattedText).then((ok) => {
                          if (ok) {
                            onNotify(`Opened ${target.name} composer & copied your SoundDeck post.`);
                          }
                        });
                      }}
                      className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-[#181E28] hover:bg-[#232B39] active:scale-95 border border-[#2A313E] text-slate-200 text-[11px] font-medium flex items-center gap-1 transition-all"
                    >
                      <Globe className="w-3.5 h-3.5 text-sky-300" />
                      <span>Web</span>
                      <ExternalLink className="w-2.5 h-2.5 text-slate-400" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Two-way PWA Share Target Tip */}
      <div className="rounded-lg bg-[#0B0D10]/80 border border-[#1E2430] px-3 py-2 text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ArrowDownUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>
            <strong className="text-slate-200">Two-Way Phone Share Target:</strong> When installed on Android (Chrome → Install app), tap <em>Share</em> inside Instagram, WhatsApp, or YouTube and pick <strong className="text-amber-300">SoundDeck Studio</strong> to pull links straight back here!
          </span>
        </div>
      </div>
    </div>
  );
}
