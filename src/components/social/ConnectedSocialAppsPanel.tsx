import { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Link2,
  Plus,
  Trash2,
  ExternalLink,
  Smartphone,
  Globe,
  Webhook,
  Copy,
  Check,
  Send,
  ChevronDown,
  ChevronUp,
  Power,
  X,
  CheckCircle2,
  AlertCircle,
  Sparkles,
} from 'lucide-react';
import {
  type SaveSocialAppLinkInput,
  type SocialAppFormPreference,
  type SocialAppLinkRecord,
  type SocialAppPlatform,
} from '../../firebase';
import { copyTextSafely } from '../../assets/studioAssets';
import {
  SOCIAL_APP_CATALOG,
  buildFormattedPostText,
  getSocialPlatformMeta,
  resolveSocialLinkTargets,
  type DispatchPostPayload,
} from '../../utils/socialDispatch';
import { recordSocialPlatformClick } from '../../utils/socialMetricsStore';

export interface WebhookDispatchStatus {
  ok: boolean;
  status?: number;
  message: string;
}

interface ConnectedSocialAppsPanelProps {
  user: User | null;
  links: SocialAppLinkRecord[];
  activePost: DispatchPostPayload;
  lastDispatchedPost: DispatchPostPayload | null;
  webhookResults: Record<string, WebhookDispatchStatus>;
  dispatchingWebhooks: boolean;
  legacyHandles?: {
    instagramHandle?: string;
    whatsappNumber?: string;
    tiktokHandle?: string;
    facebookPage?: string;
    youtubeChannel?: string;
  };
  onAddLink: (input: SaveSocialAppLinkInput) => Promise<void>;
  onUpdateLink: (linkId: string, patch: Partial<SaveSocialAppLinkInput>) => Promise<void>;
  onDeleteLink: (linkId: string) => Promise<void>;
  onImportLegacyHandles?: () => Promise<void>;
  onDispatchNow: () => Promise<void>;
  onDismissDeliveryTray: () => void;
  onNotify: (msg: string) => void;
}

const QUICK_PLATFORMS: SocialAppPlatform[] = [
  'instagram',
  'whatsapp',
  'x',
  'youtube',
  'tiktok',
  'snapchat',
  'facebook',
  'threads',
  'telegram',
  'discord',
  'linkedin',
  'reddit',
  'soundcloud',
  'pinterest',
  'custom',
];

export function ConnectedSocialAppsPanel({
  user,
  links,
  activePost,
  lastDispatchedPost,
  webhookResults,
  dispatchingWebhooks,
  legacyHandles,
  onAddLink,
  onUpdateLink,
  onDeleteLink,
  onImportLegacyHandles,
  onDispatchNow,
  onDismissDeliveryTray,
  onNotify,
}: ConnectedSocialAppsPanelProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [platform, setPlatform] = useState<SocialAppPlatform>('instagram');
  const [label, setLabel] = useState('');
  const [handleOrUrl, setHandleOrUrl] = useState('');
  const [preferredForm, setPreferredForm] = useState<SocialAppFormPreference>('both');
  const [autoReceiveOnPost, setAutoReceiveOnPost] = useState(true);
  const [appDeepLink, setAppDeepLink] = useState('');
  const [webAppUrl, setWebAppUrl] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');

  const selectedMeta = getSocialPlatformMeta(platform);
  const activeAutoLinks = links.filter((l) => l.enabled && l.autoReceiveOnPost);

  const hasImportableHandles = Boolean(
    legacyHandles &&
      ((legacyHandles.instagramHandle?.trim() &&
        !links.some((l) => l.platform === 'instagram')) ||
        (legacyHandles.whatsappNumber?.trim() &&
          !links.some((l) => l.platform === 'whatsapp')) ||
        (legacyHandles.tiktokHandle?.trim() &&
          !links.some((l) => l.platform === 'tiktok')) ||
        (legacyHandles.facebookPage?.trim() &&
          !links.some((l) => l.platform === 'facebook')) ||
        (legacyHandles.youtubeChannel?.trim() &&
          !links.some((l) => l.platform === 'youtube')))
  );

  const handleSelectPlatform = (nextPlatform: SocialAppPlatform) => {
    setPlatform(nextPlatform);
    const meta = getSocialPlatformMeta(nextPlatform);
    if (!label.trim() || SOCIAL_APP_CATALOG.some((c) => c.name === label.trim())) {
      setLabel(meta.name);
    }
  };

  const handleSubmitNewLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handleOrUrl.trim() && !webAppUrl.trim() && !appDeepLink.trim() && !webhookUrl.trim()) {
      onNotify('Enter your social app link, @handle, phone number, or webhook URL.');
      return;
    }
    setSaving(true);
    try {
      await onAddLink({
        platform,
        label: label.trim() || selectedMeta.name,
        handleOrUrl:
          handleOrUrl.trim() ||
          webAppUrl.trim() ||
          appDeepLink.trim() ||
          webhookUrl.trim(),
        appDeepLink: appDeepLink.trim() || undefined,
        webAppUrl: webAppUrl.trim() || undefined,
        webhookUrl: webhookUrl.trim() || undefined,
        preferredForm,
        autoReceiveOnPost,
        enabled: true,
      });
      setLabel('');
      setHandleOrUrl('');
      setAppDeepLink('');
      setWebAppUrl('');
      setWebhookUrl('');
      setAdvancedOpen(false);
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleCopyPostForTarget = async (key: string, text: string, appName: string) => {
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedId(key);
      onNotify(`Copied formatted SoundDeck post for ${appName}.`);
      window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
    }
  };

  const cyclePreferredForm = async (link: SocialAppLinkRecord) => {
    const next: SocialAppFormPreference =
      link.preferredForm === 'both'
        ? 'app'
        : link.preferredForm === 'app'
        ? 'webapp'
        : 'both';
    await onUpdateLink(link.id, { preferredForm: next });
  };

  const deliveryPost = lastDispatchedPost || activePost;

  return (
    <div className="rounded-xl bg-[#13161B] border border-[#232833] p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
              <Link2 className="w-4 h-4 text-amber-400" />
              <span>Connected Social Media Apps &amp; Direct Links</span>
            </h3>
            <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-mono text-amber-300">
              {links.length} Connected · {activeAutoLinks.length} Auto-Receive
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Beyond Linktree — connect any direct links to Instagram, WhatsApp, X, YouTube, TikTok, Snapchat &amp; more.
            When you post in SoundDeck, every enabled app receives it in <span className="text-slate-200 font-medium">App Form</span>, <span className="text-slate-200 font-medium">WebApp Form</span>, or <span className="text-slate-200 font-medium">Webhook</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasImportableHandles && onImportLegacyHandles && (
            <button
              type="button"
              onClick={() => void onImportLegacyHandles()}
              className="px-3 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-emerald-300 flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Import Studio Handles</span>
            </button>
          )}

          {activeAutoLinks.length > 0 && (
            <button
              type="button"
              onClick={() => void onDispatchNow()}
              disabled={dispatchingWebhooks}
              className="px-3.5 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-amber-500/40 text-xs font-semibold text-amber-300 flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{dispatchingWebhooks ? 'Sending...' : 'Receive Current Post'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setFormOpen((v) => !v)}
            className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {formOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{formOpen ? 'Close Form' : 'Connect App Link'}</span>
          </button>
        </div>
      </div>

      {/* Add New Social App Link Form */}
      {formOpen && (
        <form
          onSubmit={handleSubmitNewLink}
          className="p-4 rounded-xl bg-[#0B0D10] border border-amber-500/40 space-y-4"
        >
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-300">
              1. Pick Any Social Media App
            </label>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PLATFORMS.map((pid) => {
                const meta = getSocialPlatformMeta(pid);
                const active = platform === pid;
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => handleSelectPlatform(pid)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      active
                        ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                        : 'bg-[#13161B] text-slate-300 border-[#232833] hover:border-[#3A4354]'
                    }`}
                  >
                    {meta.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Connection Name</label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={`My ${selectedMeta.name}`}
                maxLength={80}
                className="w-full px-3 py-2 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                App Link, @Handle, or Phone
              </label>
              <input
                type="text"
                value={handleOrUrl}
                onChange={(e) => setHandleOrUrl(e.target.value)}
                placeholder={selectedMeta.placeholderHandle}
                maxLength={300}
                className="w-full px-3 py-2 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Receive Mode (App Form vs WebApp Form)
              </label>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#13161B] border border-[#232833]">
                {(
                  [
                    { id: 'both', label: 'Both' },
                    { id: 'app', label: 'App Form' },
                    { id: 'webapp', label: 'WebApp' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setPreferredForm(mode.id)}
                    className={`py-1.5 rounded text-[11px] font-medium transition-colors ${
                      preferredForm === mode.id
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoReceiveOnPost}
                onChange={(e) => setAutoReceiveOnPost(e.target.checked)}
                className="accent-amber-500"
              />
              <span>Automatically prepare &amp; receive whenever I post from SoundDeck</span>
            </label>

            <button
              type="button"
              onClick={() => setAdvancedOpen((v) => !v)}
              className="text-xs text-amber-400 hover:text-amber-300 flex items-center gap-1"
            >
              <span>Custom App URI / WebApp URL / Webhook</span>
              {advancedOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {advancedOpen && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-[#1E232D]">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Custom App Form Deep Link (Optional)
                </label>
                <input
                  type="text"
                  value={appDeepLink}
                  onChange={(e) => setAppDeepLink(e.target.value)}
                  placeholder={selectedMeta.defaultAppScheme || 'myapp://post?text={text}'}
                  maxLength={400}
                  className="w-full px-2.5 py-1.5 rounded bg-[#13161B] border border-[#232833] text-xs font-mono text-slate-200 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Custom WebApp Form URL (Optional)
                </label>
                <input
                  type="text"
                  value={webAppUrl}
                  onChange={(e) => setWebAppUrl(e.target.value)}
                  placeholder={selectedMeta.defaultWebUrl || 'https://app.example.com/share?url={url}'}
                  maxLength={400}
                  className="w-full px-2.5 py-1.5 rounded bg-[#13161B] border border-[#232833] text-xs font-mono text-slate-200 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Automation Webhook URL (Optional HTTPS)
                </label>
                <input
                  type="url"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://discord.com/api/webhooks/... or Zapier/Make"
                  maxLength={400}
                  className="w-full px-2.5 py-1.5 rounded bg-[#13161B] border border-[#232833] text-xs font-mono text-slate-200 focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-slate-400">{selectedMeta.deliveryNote}</span>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{saving ? 'Connecting...' : user ? 'Save App Connection' : 'Save on This Device'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Live Cross-Post Delivery Tray (when user posts in SoundDeck or triggers Receive Current Post) */}
      {lastDispatchedPost && (
        <div className="p-4 rounded-xl bg-gradient-to-br from-[#0B0D10] via-[#10141B] to-[#17130B] border border-amber-500/50 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  SoundDeck Post Ready Across {activeAutoLinks.length} Connected Social{' '}
                  {activeAutoLinks.length === 1 ? 'App' : 'Apps'}
                </span>
              </div>
              <p className="text-xs text-slate-300">
                <span className="font-semibold text-slate-100">{deliveryPost.headline}</span>
                {deliveryPost.trackTitle ? ` · ♫ ${deliveryPost.trackTitle} (${deliveryPost.bpm} BPM)` : ''}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void handleCopyPostForTarget(
                    'tray_all',
                    buildFormattedPostText(deliveryPost),
                    'all connected apps'
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-slate-200 flex items-center gap-1.5"
              >
                {copiedId === 'tray_all' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-amber-400" />
                )}
                <span>{copiedId === 'tray_all' ? 'Copied All Text' : 'Copy Post Text'}</span>
              </button>
              <button
                type="button"
                onClick={onDismissDeliveryTray}
                aria-label="Close delivery tray"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#1B2028]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {activeAutoLinks.length === 0 ? (
            <p className="text-xs text-slate-400">
              No social app links are currently enabled for auto-receive. Click &ldquo;Connect App Link&rdquo; above to add Instagram, WhatsApp, X, YouTube, TikTok, Snapchat, or any other app.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {activeAutoLinks.map((link) => {
                const resolved = resolveSocialLinkTargets(link, deliveryPost);
                const webhookState = webhookResults[link.id];
                return (
                  <div
                    key={`tray_${link.id}`}
                    className="p-3 rounded-lg bg-[#0B0D10] border border-[#232833] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${resolved.meta.badgeClass}`}
                          >
                            {resolved.meta.shortTag}
                          </span>
                          <span className="text-xs font-semibold text-slate-100 truncate">
                            {link.label}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 truncate mt-0.5">
                          {link.handleOrUrl}
                        </div>
                      </div>
                    </div>

                    {webhookState && (
                      <div
                        className={`px-2 py-1 rounded text-[11px] flex items-center gap-1.5 ${
                          webhookState.ok
                            ? 'bg-emerald-950/60 border border-emerald-700/50 text-emerald-300'
                            : 'bg-amber-950/50 border border-amber-700/50 text-amber-300'
                        }`}
                      >
                        {webhookState.ok ? (
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                        ) : (
                          <AlertCircle className="w-3 h-3 shrink-0" />
                        )}
                        <span className="truncate">{webhookState.message}</span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {resolved.showAppButton && resolved.appLaunchUrl && (
                        <a
                          href={resolved.appLaunchUrl}
                          onClick={() => {
                            recordSocialPlatformClick(link.platform);
                            void copyTextSafely(resolved.formattedText).then((ok) => {
                              if (ok) {
                                onNotify(
                                  `Launching ${link.label} App Form (post copied to clipboard if needed).`
                                );
                              }
                            });
                          }}
                          className="px-2.5 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-semibold flex items-center gap-1 transition-colors"
                        >
                          <Smartphone className="w-3 h-3" />
                          <span>App Form</span>
                        </a>
                      )}

                      {resolved.showWebButton && resolved.webLaunchUrl && (
                        <a
                          href={resolved.webLaunchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => {
                            recordSocialPlatformClick(link.platform);
                            void copyTextSafely(resolved.formattedText).then((ok) => {
                              if (ok) {
                                onNotify(
                                  `Opened ${link.label} WebApp Form${
                                    resolved.meta.supportsDirectTextPrefill
                                      ? ' with post pre-filled!'
                                      : ' — caption copied, ready to paste!'
                                  }`
                                );
                              }
                            });
                          }}
                          className="px-2.5 py-1.5 rounded bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-slate-100 text-[11px] font-medium flex items-center gap-1 transition-colors"
                        >
                          <Globe className="w-3 h-3 text-amber-400" />
                          <span>WebApp Form</span>
                          <ExternalLink className="w-2.5 h-2.5 text-slate-400" />
                        </a>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyPostForTarget(
                            `tray_${link.id}`,
                            resolved.formattedText,
                            link.label
                          )
                        }
                        className="px-2 py-1.5 rounded bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-[11px] text-slate-300 flex items-center gap-1"
                      >
                        {copiedId === `tray_${link.id}` ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedId === `tray_${link.id}` ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Connected Apps List */}
      {links.length === 0 ? (
        <div className="p-4 rounded-xl bg-[#0B0D10] border border-dashed border-[#2A313E] flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-200">
              No custom social media app links connected yet.
            </p>
            <p className="text-[11px] text-slate-400">
              Add your Instagram, WhatsApp, X, YouTube, TikTok, Snapchat, Telegram, Threads, Discord, or any other app link so SoundDeck posts route there automatically.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['instagram', 'whatsapp', 'x', 'youtube', 'tiktok', 'snapchat'] as SocialAppPlatform[]).map(
              (pid) => {
                const meta = getSocialPlatformMeta(pid);
                return (
                  <button
                    key={`quick_${pid}`}
                    type="button"
                    onClick={() => {
                      handleSelectPlatform(pid);
                      setFormOpen(true);
                    }}
                    className={`px-2.5 py-1 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border text-[11px] font-medium transition-colors ${meta.accentClass}`}
                  >
                    + {meta.name}
                  </button>
                );
              }
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {links.map((link) => {
            const resolved = resolveSocialLinkTargets(link, activePost);
            return (
              <div
                key={link.id}
                className={`p-3.5 rounded-xl bg-[#0B0D10] border space-y-2.5 transition-colors ${
                  link.enabled && link.autoReceiveOnPost
                    ? 'border-[#2A313E]'
                    : 'border-[#1C2029] opacity-70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${resolved.meta.badgeClass}`}
                      >
                        {resolved.meta.shortTag}
                      </span>
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {link.label}
                      </span>
                      {link.webhookUrl && (
                        <span
                          title="Webhook connected for automatic HTTP delivery"
                          className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-300 flex items-center gap-0.5"
                        >
                          <Webhook className="w-2.5 h-2.5" />
                          <span>Hook</span>
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate mt-1">
                      {link.handleOrUrl}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateLink(link.id, {
                          enabled: !link.enabled,
                          autoReceiveOnPost: !link.enabled ? true : link.autoReceiveOnPost,
                        })
                      }
                      title={link.enabled ? 'Pause auto-receive' : 'Enable auto-receive'}
                      aria-label={link.enabled ? 'Pause auto-receive' : 'Enable auto-receive'}
                      className={`p-1.5 rounded-lg border text-xs transition-colors ${
                        link.enabled && link.autoReceiveOnPost
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-[#13161B] border-[#232833] text-slate-500'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteLink(link.id)}
                      title="Remove app link"
                      aria-label={`Remove ${link.label}`}
                      className="p-1.5 rounded-lg bg-[#13161B] hover:bg-red-950/60 border border-[#232833] hover:border-red-700/60 text-slate-400 hover:text-red-300 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => void cyclePreferredForm(link)}
                    className="px-2 py-0.5 rounded bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-slate-300 font-mono"
                    title="Click to switch between App + WebApp, App Form only, or WebApp Form only"
                  >
                    Mode:{' '}
                    <span className="text-amber-300">
                      {link.preferredForm === 'both'
                        ? 'App + WebApp'
                        : link.preferredForm === 'app'
                        ? 'App Form'
                        : 'WebApp Form'}
                    </span>
                  </button>

                  <label className="inline-flex items-center gap-1.5 text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={link.autoReceiveOnPost}
                      onChange={(e) =>
                        void onUpdateLink(link.id, { autoReceiveOnPost: e.target.checked })
                      }
                      className="accent-amber-500"
                    />
                    <span>Auto-Receive</span>
                  </label>
                </div>

                {/* Direct Launchers for Current SoundDeck Post */}
                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#1A1F28]">
                  {resolved.showAppButton && resolved.appLaunchUrl && (
                    <a
                      href={resolved.appLaunchUrl}
                      onClick={() => {
                        recordSocialPlatformClick(link.platform);
                        void copyTextSafely(resolved.formattedText).then((ok) => {
                          if (ok) {
                            onNotify(`Opening ${link.label} App Form (post copied to clipboard).`);
                          }
                        });
                      }}
                      className="px-2.5 py-1 rounded bg-[#13161B] hover:bg-[#1B2028] border border-[#2A313E] hover:border-amber-500/50 text-[11px] font-medium text-amber-300 flex items-center gap-1 transition-colors"
                    >
                      <Smartphone className="w-3 h-3" />
                      <span>App Form</span>
                    </a>
                  )}

                  {resolved.showWebButton && resolved.webLaunchUrl && (
                    <a
                      href={resolved.webLaunchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        recordSocialPlatformClick(link.platform);
                        void copyTextSafely(resolved.formattedText).then((ok) => {
                          if (ok) {
                            onNotify(`Opened ${link.label} WebApp Form (post copied to clipboard).`);
                          }
                        });
                      }}
                      className="px-2.5 py-1 rounded bg-[#13161B] hover:bg-[#1B2028] border border-[#2A313E] hover:border-sky-500/50 text-[11px] font-medium text-sky-300 flex items-center gap-1 transition-colors"
                    >
                      <Globe className="w-3 h-3" />
                      <span>WebApp</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyPostForTarget(
                        `card_${link.id}`,
                        resolved.formattedText,
                        link.label
                      )
                    }
                    className="px-2 py-1 rounded bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-[11px] text-slate-300 flex items-center gap-1 transition-colors"
                  >
                    {copiedId === `card_${link.id}` ? (
                      <Check className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedId === `card_${link.id}` ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
