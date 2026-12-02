import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Webhook,
  Zap,
  Send,
  Save,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Trash2,
  Code2,
  CalendarClock,
  Clock,
  X,
  Play,
  Copy,
  Check,
  Radio,
  Rss,
} from 'lucide-react';
import {
  subscribeUserScheduledSocialPosts,
  type AutoPostProvider,
  type AutoPostScheduleMode,
  type CreatorPrivateInfo,
  type SavedMusicProject,
  type SocialAppLinkRecord,
  type SocialSyncConfig,
} from '../../firebase';
import { copyTextSafely } from '../../assets/studioAssets';
import {
  cancelScheduledProjectPost,
  clearAutoPostLogs,
  clearCompletedScheduledPosts,
  dispatchScheduledPostNow,
  getSchedulerOwnerKey,
  scheduleProjectWebhookPost,
  subscribeAutoPostLogs,
  subscribeLocalScheduledPosts,
  syncScheduledPostsWithServer,
  triggerAutoPostProjectSyndication,
  type AutoPostDeliveryEntry,
  type ScheduledPostItem,
} from '../../utils/autoPostSyndicator';
import { SOCIAL_APP_CATALOG } from '../../utils/socialDispatch';

interface AutoPostWebhookPanelProps {
  user: User | null;
  config: SocialSyncConfig;
  projects: SavedMusicProject[];
  privateInfo: CreatorPrivateInfo | null;
  socialAppLinks: SocialAppLinkRecord[];
  activeTrackTitle: string;
  studioBpm: number;
  authorName: string;
  onUpdateConfig: (nextConfig: SocialSyncConfig) => Promise<void>;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

const PROVIDERS: Array<{
  id: AutoPostProvider;
  name: string;
  placeholder: string;
  helper: string;
}> = [
  {
    id: 'zapier',
    name: 'Zapier',
    placeholder: 'https://hooks.zapier.com/hooks/catch/123456/abcdef/',
    helper:
      'Use a Zapier "Webhooks by Zapier -> Catch Hook" trigger, then route to Instagram, X, WhatsApp, or Buffer.',
  },
  {
    id: 'ifttt',
    name: 'IFTTT',
    placeholder: 'https://maker.ifttt.com/trigger/sounddeck_project/with/key/YOUR_KEY',
    helper:
      'Sends IFTTT standard value1 (headline), value2 (genre/BPM/platforms), and value3 (SoundDeck URL) plus full JSON.',
  },
  {
    id: 'make',
    name: 'Make',
    placeholder: 'https://hook.us1.make.com/xxxxxxxxxxxxxxxxxxxx',
    helper:
      'Connect a Make "Custom Webhook" module to syndicate SoundDeck project updates across multiple social routers.',
  },
  {
    id: 'n8n',
    name: 'n8n',
    placeholder: 'https://your-n8n-instance.com/webhook/sounddeck-autopost',
    helper: 'Connect an n8n Webhook node (POST JSON) to automate multi-platform publishing.',
  },
  {
    id: 'custom',
    name: 'Custom HTTPS',
    placeholder: 'https://api.yourdomain.com/webhooks/sounddeck',
    helper:
      'Receives structured JSON with project metadata, post_text, target platforms, scheduledFor, and connected handles.',
  },
];

const SYNDICATE_PLATFORMS = SOCIAL_APP_CATALOG.filter((p) => p.id !== 'custom').map((p) => ({
  id: p.id,
  name: p.name,
  shortTag: p.shortTag,
}));

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function msToDateInput(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function msToTimeInput(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function combineDateTimeInputsToMs(dateStr: string, timeStr: string): number {
  if (!dateStr || !timeStr) return 0;
  const parsed = new Date(`${dateStr}T${timeStr}`);
  const ms = parsed.getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function formatCountdown(targetMs: number, nowMs: number): string {
  const diffSec = Math.round((targetMs - nowMs) / 1000);
  if (diffSec <= 0) return 'Due now';
  if (diffSec < 60) return `in ${diffSec}s`;
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  if (mins < 60) return `in ${mins}m ${secs}s`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) return `in ${hours}h ${remMins}m`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return `in ${days}d ${remHours}h`;
}

function getDefaultScheduleTimestamp(): number {
  const d = new Date(Date.now() + 15 * 60 * 1000);
  d.setSeconds(0, 0);
  return d.getTime();
}

export function AutoPostWebhookPanel({
  user,
  config,
  projects,
  privateInfo,
  socialAppLinks,
  activeTrackTitle,
  studioBpm,
  authorName,
  onUpdateConfig,
  onNotify,
  onError,
}: AutoPostWebhookPanelProps) {
  const [provider, setProvider] = useState<AutoPostProvider>(config.autoPostProvider || 'zapier');
  const [webhookUrl, setWebhookUrl] = useState(config.autoPostWebhookUrl || '');
  const [targets, setTargets] = useState<string[]>(
    config.autoPostSyndicateTargets?.length
      ? config.autoPostSyndicateTargets
      : ['instagram', 'x', 'whatsapp', 'youtube', 'tiktok', 'snapchat']
  );
  const [scheduleMode, setScheduleMode] = useState<AutoPostScheduleMode>(
    config.autoPostScheduleMode || 'immediate'
  );

  const initialScheduleMs =
    config.autoPostScheduledForMs && config.autoPostScheduledForMs > Date.now()
      ? config.autoPostScheduledForMs
      : getDefaultScheduleTimestamp();

  const [scheduleDate, setScheduleDate] = useState<string>(() => msToDateInput(initialScheduleMs));
  const [scheduleTime, setScheduleTime] = useState<string>(() => msToTimeInput(initialScheduleMs));
  const [customSummary, setCustomSummary] = useState<string>('');
  const [selectedProjectId, setSelectedProjectId] = useState<string>(projects[0]?.id || 'active');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [busyScheduleId, setBusyScheduleId] = useState<string | null>(null);
  const [showPayloadPreview, setShowPayloadPreview] = useState(false);
  const [logs, setLogs] = useState<AutoPostDeliveryEntry[]>([]);
  const [localScheduled, setLocalScheduled] = useState<ScheduledPostItem[]>([]);
  const [remoteScheduled, setRemoteScheduled] = useState<ScheduledPostItem[]>([]);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [copiedRss, setCopiedRss] = useState(false);

  const ownerKey = getSchedulerOwnerKey(user);

  useEffect(() => {
    setProvider(config.autoPostProvider || 'zapier');
    setWebhookUrl(config.autoPostWebhookUrl || '');
    setScheduleMode(config.autoPostScheduleMode || 'immediate');
    if (config.autoPostSyndicateTargets?.length) {
      setTargets(config.autoPostSyndicateTargets);
    }
    if (config.autoPostScheduledForMs && config.autoPostScheduledForMs > Date.now()) {
      setScheduleDate(msToDateInput(config.autoPostScheduledForMs));
      setScheduleTime(msToTimeInput(config.autoPostScheduledForMs));
    }
  }, [config]);

  useEffect(() => {
    if (projects.length > 0 && selectedProjectId === 'active') {
      setSelectedProjectId(projects[0].id);
    }
  }, [projects, selectedProjectId]);

  useEffect(() => {
    return subscribeAutoPostLogs(setLogs);
  }, []);

  useEffect(() => {
    return subscribeLocalScheduledPosts(setLocalScheduled, ownerKey);
  }, [ownerKey]);

  useEffect(() => {
    if (!user) {
      setRemoteScheduled([]);
      return;
    }
    try {
      return subscribeUserScheduledSocialPosts(user.uid, (rows) => {
        setRemoteScheduled(
          rows.map((r) => ({
            ...r,
            ownerKey: r.ownerId,
          }))
        );
      });
    } catch {
      return undefined;
    }
  }, [user]);

  // Poll server scheduler every 15s to sync auto-dispatched results & run overdue fallbacks
  useEffect(() => {
    void syncScheduledPostsWithServer(user, socialAppLinks);
    const timer = window.setInterval(() => {
      void syncScheduledPostsWithServer(user, socialAppLinks);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [user, socialAppLinks]);

  const scheduledPosts = useMemo(() => {
    const merged = new Map<string, ScheduledPostItem>();
    for (const item of remoteScheduled) {
      merged.set(item.id, item);
    }
    for (const item of localScheduled) {
      if (item.ownerKey !== ownerKey) continue;
      const existing = merged.get(item.id);
      if (!existing || item.updatedAtMs >= existing.updatedAtMs) {
        merged.set(item.id, item);
      }
    }
    return Array.from(merged.values()).sort((a, b) => {
      if (a.status === 'pending' && b.status !== 'pending') return -1;
      if (a.status !== 'pending' && b.status === 'pending') return 1;
      return a.scheduledForMs - b.scheduledForMs;
    });
  }, [remoteScheduled, localScheduled, ownerKey]);

  const hasPendingSchedules = scheduledPosts.some((item) => item.status === 'pending');

  // Lightweight 1-second UI countdown tick only while pending schedules or scheduled mode are active
  useEffect(() => {
    if (!hasPendingSchedules && scheduleMode !== 'scheduled') return;
    const id = window.setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [hasPendingSchedules, scheduleMode]);

  const selectedScheduledMs = combineDateTimeInputsToMs(scheduleDate, scheduleTime);

  const selectedProviderMeta =
    PROVIDERS.find((p) => p.id === provider) || PROVIDERS[0];

  const isTargetConnected = (pid: string): boolean => {
    if (socialAppLinks.some((l) => l.enabled && l.platform === pid)) return true;
    if (pid === 'instagram' && Boolean(privateInfo?.instagramHandle?.trim())) return true;
    if (pid === 'whatsapp' && Boolean(privateInfo?.whatsappNumber?.trim())) return true;
    if (pid === 'tiktok' && Boolean(privateInfo?.tiktokHandle?.trim())) return true;
    if (pid === 'facebook' && Boolean(privateInfo?.facebookPage?.trim())) return true;
    if (pid === 'youtube' && Boolean(privateInfo?.youtubeChannel?.trim())) return true;
    return false;
  };

  const buildPlatformHandles = (): Record<string, string> => {
    const handles: Record<string, string> = {};
    if (privateInfo?.instagramHandle) handles.instagram = privateInfo.instagramHandle;
    if (privateInfo?.whatsappNumber) handles.whatsapp = privateInfo.whatsappNumber;
    if (privateInfo?.tiktokHandle) handles.tiktok = privateInfo.tiktokHandle;
    if (privateInfo?.facebookPage) handles.facebook = privateInfo.facebookPage;
    if (privateInfo?.youtubeChannel) handles.youtube = privateInfo.youtubeChannel;
    return handles;
  };

  const buildNextConfig = (overrides?: Partial<SocialSyncConfig>): SocialSyncConfig => ({
    ...config,
    autoPostProvider: provider,
    autoPostWebhookUrl: webhookUrl.trim(),
    autoPostSyndicateTargets: targets,
    autoPostScheduleMode: scheduleMode,
    autoPostScheduledForMs: selectedScheduledMs || config.autoPostScheduledForMs || 0,
    ...overrides,
  });

  const handleToggleAutoPost = async () => {
    const nextEnabled = !config.autoPostEnabled;
    if (
      nextEnabled &&
      !webhookUrl.trim() &&
      !socialAppLinks.some((l) => l.enabled && l.webhookUrl)
    ) {
      onNotify(
        'Auto-Post toggled ON — paste your Zapier, IFTTT, Make, or n8n webhook URL below and save.'
      );
    } else if (nextEnabled && scheduleMode === 'scheduled') {
      onNotify(
        'Auto-Post Scheduler enabled! Project saves will queue for your chosen scheduled date & time.'
      );
    } else {
      onNotify(
        nextEnabled
          ? 'Auto-Post enabled! New SoundDeck project updates will automatically syndicate via webhook.'
          : 'Auto-Post paused.'
      );
    }
    setSaving(true);
    try {
      await onUpdateConfig(buildNextConfig({ autoPostEnabled: nextEnabled }));
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update Auto-Post toggle.');
    } finally {
      setSaving(false);
    }
  };

  const handleChangeScheduleMode = async (nextMode: AutoPostScheduleMode) => {
    setScheduleMode(nextMode);
    if (nextMode === 'scheduled' && selectedScheduledMs <= Date.now()) {
      const futureMs = getDefaultScheduleTimestamp();
      setScheduleDate(msToDateInput(futureMs));
      setScheduleTime(msToTimeInput(futureMs));
    }
    setSaving(true);
    try {
      await onUpdateConfig(
        buildNextConfig({
          autoPostScheduleMode: nextMode,
          autoPostScheduledForMs:
            nextMode === 'scheduled'
              ? Math.max(selectedScheduledMs, getDefaultScheduleTimestamp())
              : 0,
        })
      );
      onNotify(
        nextMode === 'scheduled'
          ? 'Switched to Post Scheduler mode — pick a date & time to auto-push updates.'
          : 'Switched to Immediate Auto-Post mode.'
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update schedule mode.');
    } finally {
      setSaving(false);
    }
  };

  const applyQuickPreset = (preset: '15m' | '1h' | '3h' | 'tomorrow9' | 'fri18') => {
    const d = new Date();
    if (preset === '15m') {
      d.setMinutes(d.getMinutes() + 15);
    } else if (preset === '1h') {
      d.setHours(d.getHours() + 1);
    } else if (preset === '3h') {
      d.setHours(d.getHours() + 3);
    } else if (preset === 'tomorrow9') {
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
    } else if (preset === 'fri18') {
      const day = d.getDay();
      const delta = (5 - day + 7) % 7 || 7;
      d.setDate(d.getDate() + delta);
      d.setHours(18, 0, 0, 0);
    }
    d.setSeconds(0, 0);
    setScheduleDate(msToDateInput(d.getTime()));
    setScheduleTime(msToTimeInput(d.getTime()));
  };

  const handleSaveWebhookSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = webhookUrl.trim();
    if (cleanUrl && !/^https:\/\//i.test(cleanUrl)) {
      onError('External webhook URL must start with https://');
      return;
    }
    setSaving(true);
    try {
      await onUpdateConfig(
        buildNextConfig({
          autoPostWebhookUrl: cleanUrl,
          autoPostProvider: provider,
          autoPostSyndicateTargets: targets,
          autoPostScheduleMode: scheduleMode,
          autoPostScheduledForMs:
            scheduleMode === 'scheduled' ? selectedScheduledMs : 0,
        })
      );
      onNotify(`Saved ${selectedProviderMeta.name} Post Scheduler & webhook settings.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save webhook scheduler settings.');
    } finally {
      setSaving(false);
    }
  };

  const toggleTargetPlatform = (pid: string) => {
    setTargets((prev) =>
      prev.includes(pid) ? prev.filter((item) => item !== pid) : [...prev, pid].slice(0, 15)
    );
  };

  const hasConfiguredWebhook =
    Boolean(webhookUrl.trim()) ||
    socialAppLinks.some((l) => l.enabled && l.autoReceiveOnPost && l.webhookUrl);

  const handleSchedulePost = async () => {
    const cleanUrl = webhookUrl.trim();
    if (!hasConfiguredWebhook) {
      onError('Enter an HTTPS webhook URL from Zapier, IFTTT, Make, or n8n first.');
      return;
    }
    if (cleanUrl && !/^https:\/\//i.test(cleanUrl)) {
      onError('External webhook URL must start with https://');
      return;
    }
    if (!selectedScheduledMs || selectedScheduledMs <= Date.now() - 30_000) {
      onError('Choose an upcoming date and time in the future to schedule this post.');
      return;
    }

    const chosenProj = projects.find((p) => p.id === selectedProjectId);
    setScheduling(true);
    try {
      const nextConfig = buildNextConfig({
        autoPostWebhookUrl: cleanUrl,
        autoPostProvider: provider,
        autoPostSyndicateTargets: targets,
        autoPostScheduleMode: 'scheduled',
        autoPostScheduledForMs: selectedScheduledMs,
      });

      const res = await scheduleProjectWebhookPost({
        user,
        projectId: chosenProj?.id || 'studio_live',
        title: chosenProj?.title || activeTrackTitle || 'Midnight Studio Loop',
        action: chosenProj ? 'updated' : 'published',
        category: chosenProj?.category || 'song',
        genre: chosenProj?.genre || 'Afrobeat',
        bpm: chosenProj?.bpm || studioBpm,
        musicalKey: chosenProj?.musicalKey || 'A minor',
        summary:
          customSummary.trim() ||
          (chosenProj?.lyrics
            ? chosenProj.lyrics.slice(0, 180)
            : 'Scheduled SoundDeck project update ready for syndication.'),
        authorName,
        overrideConfig: nextConfig,
        overrideAppLinks: socialAppLinks,
        overrideHandles: buildPlatformHandles(),
        scheduledForMs: selectedScheduledMs,
      });

      if (res.ok) {
        setScheduleMode('scheduled');
        await onUpdateConfig(nextConfig);
        setCustomSummary('');
        onNotify(res.message);
      } else {
        onError(res.message);
      }
    } finally {
      setScheduling(false);
    }
  };

  const handleSyndicateNow = async () => {
    const chosenProj = projects.find((p) => p.id === selectedProjectId);
    const cleanUrl = webhookUrl.trim();
    if (!hasConfiguredWebhook) {
      onError('Enter an HTTPS webhook URL from Zapier, IFTTT, Make, or n8n first.');
      return;
    }
    if (cleanUrl && !/^https:\/\//i.test(cleanUrl)) {
      onError('External webhook URL must start with https://');
      return;
    }

    setTesting(true);
    try {
      const result = await triggerAutoPostProjectSyndication({
        user,
        projectId: chosenProj?.id || 'studio_live',
        title: chosenProj?.title || activeTrackTitle || 'Midnight Studio Loop',
        action: chosenProj ? 'updated' : 'test',
        category: chosenProj?.category || 'song',
        genre: chosenProj?.genre || 'Afrobeat',
        bpm: chosenProj?.bpm || studioBpm,
        musicalKey: chosenProj?.musicalKey || 'A minor',
        summary:
          customSummary.trim() ||
          (chosenProj?.lyrics
            ? chosenProj.lyrics.slice(0, 180)
            : 'New SoundDeck project update ready for syndication.'),
        authorName,
        overrideConfig: buildNextConfig({ autoPostEnabled: true }),
        overrideAppLinks: socialAppLinks,
        overrideHandles: buildPlatformHandles(),
        forceManual: true,
      });

      if (result.ok) {
        onNotify(result.message);
      } else {
        onError(result.message);
      }
    } finally {
      setTesting(false);
    }
  };

  const handlePushScheduledItemNow = async (item: ScheduledPostItem) => {
    setBusyScheduleId(item.id);
    try {
      const res = await dispatchScheduledPostNow(user, item, socialAppLinks);
      if (res.ok) {
        onNotify(res.message);
      } else {
        onError(res.message);
      }
    } finally {
      setBusyScheduleId(null);
    }
  };

  const handleCancelScheduledItem = async (item: ScheduledPostItem) => {
    setBusyScheduleId(item.id);
    try {
      await cancelScheduledProjectPost(user, item.id);
      onNotify(`Cancelled scheduled post for "${item.projectTitle}".`);
    } finally {
      setBusyScheduleId(null);
    }
  };

  const previewProj = projects.find((p) => p.id === selectedProjectId);
  const previewTitle = previewProj?.title || activeTrackTitle || 'Midnight Studio Loop';
  const previewGenre = previewProj?.genre || 'Afrobeat';
  const previewBpm = previewProj?.bpm || studioBpm;
  const pendingCount = scheduledPosts.filter((p) => p.status === 'pending').length;

  return (
    <div className="rounded-xl bg-[#13161B] border border-[#232833] p-5 space-y-4">
      {/* Header + Master Auto-Post Toggle & Mode */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
              <CalendarClock
                className={`w-4 h-4 ${config.autoPostEnabled ? 'text-amber-400' : 'text-slate-400'}`}
              />
              <span>Post Scheduler & Auto-Post Webhook</span>
            </h3>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                config.autoPostEnabled
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-[#1B2028] border-[#2A313E] text-slate-400'
              }`}
            >
              {config.autoPostEnabled
                ? scheduleMode === 'scheduled'
                  ? 'AUTO-POST · SCHEDULED'
                  : 'AUTO-POST · IMMEDIATE'
                : 'AUTO-POST OFF'}
            </span>
            {pendingCount > 0 && (
              <span className="px-2 py-0.5 rounded text-[10px] font-mono border bg-amber-500/15 border-amber-500/40 text-amber-300">
                {pendingCount} QUEUED
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400">
            Automatically push SoundDeck project updates to Zapier, IFTTT, Make, or n8n right when you save — or schedule posts for an exact date and time to syndicate across Instagram, X, WhatsApp, YouTube, TikTok, and Snapchat.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Immediate vs Scheduled Mode Switch */}
          <div className="flex items-center bg-[#0B0D10] border border-[#232833] p-1 rounded-xl">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleChangeScheduleMode('immediate')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1 transition-colors ${
                scheduleMode === 'immediate'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Zap className="w-3 h-3" />
              <span>Immediate</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleChangeScheduleMode('scheduled')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1 transition-colors ${
                scheduleMode === 'scheduled'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <CalendarClock className="w-3 h-3" />
              <span>Schedule</span>
            </button>
          </div>

          <div className="flex items-center gap-3 bg-[#0B0D10] border border-[#232833] px-3.5 py-2 rounded-xl">
            <span className="text-xs font-semibold text-slate-200">Auto-Post</span>
            <button
              type="button"
              role="switch"
              aria-checked={config.autoPostEnabled}
              aria-label="Toggle Auto-Post project syndication webhook"
              disabled={saving}
              onClick={() => void handleToggleAutoPost()}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-amber-500/50 disabled:opacity-60 ${
                config.autoPostEnabled ? 'bg-amber-500' : 'bg-[#232833]'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-[#0B0D10] shadow-md transition duration-200 ${
                  config.autoPostEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Webhook & Scheduler Form */}
      <form onSubmit={handleSaveWebhookSettings} className="p-4 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <span className="block text-xs font-medium text-slate-300">
              Automation Service
            </span>
            <div className="flex flex-wrap gap-1.5">
              {PROVIDERS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setProvider(p.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    provider === p.id
                      ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                      : 'bg-[#13161B] text-slate-300 border-[#232833] hover:border-[#3A4354]'
                  }`}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>

          <div className="min-w-[230px]">
            <label className="block text-[11px] text-slate-400 mb-1">
              Project to Schedule / Syndicate
            </label>
            <select
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
            >
              {projects.map((proj) => (
                <option key={proj.id} value={proj.id}>
                  {proj.title} ({proj.bpm} BPM)
                </option>
              ))}
              {projects.length === 0 && (
                <option value="active">
                  {activeTrackTitle || 'Midnight Studio Loop'} ({studioBpm} BPM)
                </option>
              )}
            </select>
          </div>
        </div>

        {/* Webhook URL Input */}
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-300">
            {selectedProviderMeta.name} Webhook URL (HTTPS)
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Webhook className="w-3.5 h-3.5 text-amber-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder={selectedProviderMeta.placeholder}
                maxLength={400}
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#13161B] border border-[#232833] text-xs font-mono text-slate-100 focus:outline-none focus:border-amber-500"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="px-3.5 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-semibold text-slate-100 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5 text-amber-400" />
              <span>{saving ? 'Saving...' : 'Save Settings'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleSyndicateNow()}
              disabled={testing}
              className="px-3.5 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-amber-500/40 text-amber-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{testing ? 'Pushing...' : 'Push Now'}</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-400">{selectedProviderMeta.helper}</p>
        </div>

        {/* Dynamic RSS / Podcast Feed Syndication Card */}
        <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <Rss className="w-4 h-4 text-amber-400" />
              <span>Dynamic RSS / Podcast Feed Syndication</span>
            </span>
            <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-[10px] font-mono text-amber-300">
              Spotify &amp; Apple Ready
            </span>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            SoundDeck automatically generates a dynamic XML RSS feed of all your published tracks, beats, and creator drops. Paste this link into Spotify for Podcasters, Apple Podcasts, or any RSS syndicator.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              readOnly
              value={typeof window !== 'undefined' ? `${window.location.origin}/api/social/rss-feed` : 'https://sounddeck-studio.aistudio.google.com/api/social/rss-feed'}
              className="flex-1 px-3 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] text-xs font-mono text-amber-200 select-all"
            />
            <button
              type="button"
              onClick={async () => {
                const url = `${window.location.origin}/api/social/rss-feed`;
                const ok = await copyTextSafely(url);
                if (ok) {
                  setCopiedRss(true);
                  onNotify('Copied dynamic RSS feed URL to clipboard!');
                  setTimeout(() => setCopiedRss(false), 2000);
                }
              }}
              className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shadow-sm"
            >
              {copiedRss ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedRss ? 'Copied' : 'Copy RSS Link'}</span>
            </button>
          </div>
        </div>

        {/* Post Scheduler Date & Time Section */}
        <div
          className={`p-3.5 rounded-xl border transition-colors space-y-3 ${
            scheduleMode === 'scheduled'
              ? 'bg-[#13161B] border-amber-500/50'
              : 'bg-[#13161B]/60 border-[#232833]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-400" />
              <span className="text-xs font-semibold text-slate-100">
                Schedule Push Date & Time
              </span>
              {selectedScheduledMs > 0 && (
                <span className="text-[11px] font-mono text-amber-300">
                  ·{' '}
                  {new Date(selectedScheduledMs).toLocaleString([], {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}{' '}
                  ({formatCountdown(selectedScheduledMs, nowTick)})
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: '15m', label: '+15m' },
                  { id: '1h', label: '+1h' },
                  { id: '3h', label: '+3h' },
                  { id: 'tomorrow9', label: 'Tomorrow 9 AM' },
                  { id: 'fri18', label: 'Fri 6 PM' },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyQuickPreset(preset.id)}
                  className="px-2 py-1 rounded-md bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-[10px] font-mono text-slate-300 transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
            <div className="md:col-span-3">
              <label className="block text-[11px] text-slate-400 mb-1">
                Publish Date
              </label>
              <input
                type="date"
                value={scheduleDate}
                min={msToDateInput(Date.now())}
                onChange={(e) => setScheduleDate(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs font-mono text-slate-100 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">
                Publish Time
              </label>
              <input
                type="time"
                value={scheduleTime}
                onChange={(e) => setScheduleTime(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs font-mono text-slate-100 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="md:col-span-5">
              <label className="block text-[11px] text-slate-400 mb-1">
                Update Note / Caption (Optional)
              </label>
              <input
                type="text"
                value={customSummary}
                onChange={(e) => setCustomSummary(e.target.value)}
                maxLength={280}
                placeholder="e.g. Mastered final drop — live across all channels!"
                className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="md:col-span-2">
              <button
                type="button"
                disabled={scheduling}
                onClick={() => void handleSchedulePost()}
                className="w-full px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <CalendarClock className="w-3.5 h-3.5" />
                <span>{scheduling ? 'Queuing...' : 'Schedule Post'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Target Social Platforms Included in Webhook Payload */}
        <div className="space-y-2 pt-2 border-t border-[#1C212B]">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">
              Syndicate To Platforms ({targets.length} selected)
            </span>
            <button
              type="button"
              onClick={() => setShowPayloadPreview((v) => !v)}
              className="text-[11px] text-amber-400 hover:text-amber-300 flex items-center gap-1"
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>Webhook JSON Payload</span>
              {showPayloadPreview ? (
                <ChevronUp className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SYNDICATE_PLATFORMS.map((plat) => {
              const selected = targets.includes(plat.id);
              const connected = isTargetConnected(plat.id);
              return (
                <button
                  key={`syn_${plat.id}`}
                  type="button"
                  onClick={() => toggleTargetPlatform(plat.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border flex items-center gap-1.5 transition-colors ${
                    selected
                      ? 'bg-amber-500/15 border-amber-500/60 text-amber-200'
                      : 'bg-[#13161B] border-[#232833] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>{plat.name}</span>
                  {connected && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-emerald-400"
                      title="Connected in Social Hub"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {showPayloadPreview && (
            <pre className="mt-2 p-3 rounded-lg bg-[#13161B] border border-[#232833] text-[11px] font-mono text-slate-300 overflow-x-auto leading-relaxed">
              {JSON.stringify(
                {
                  event: 'sounddeck.project.updated',
                  provider,
                  scheduledFor:
                    selectedScheduledMs > 0
                      ? new Date(selectedScheduledMs).toISOString()
                      : undefined,
                  project_title: previewTitle,
                  genre: previewGenre,
                  bpm: previewBpm,
                  platforms: targets,
                  value1: `Project updated: "${previewTitle}" (${previewGenre} · ${previewBpm} BPM)`,
                  value2: customSummary.trim() || `Platforms: ${targets.join(', ')}`,
                  value3:
                    typeof window !== 'undefined'
                      ? window.location.origin
                      : 'https://sounddeck.studio',
                },
                null,
                2
              )}
            </pre>
          )}
        </div>
      </form>

      {/* Scheduled Posts Queue */}
      {scheduledPosts.length > 0 && (
        <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-3.5 h-3.5 text-amber-400" />
              <span className="text-xs font-semibold text-slate-200">
                Scheduled Posts Queue ({scheduledPosts.length})
              </span>
            </div>
            {scheduledPosts.some((p) => p.status !== 'pending') && (
              <button
                type="button"
                onClick={() => clearCompletedScheduledPosts(ownerKey)}
                className="text-[11px] text-slate-400 hover:text-slate-200 flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear Done</span>
              </button>
            )}
          </div>

          <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
            {scheduledPosts.map((item) => {
              const isPending = item.status === 'pending';
              const isSent = item.status === 'sent';
              const isBusy = busyScheduleId === item.id;
              return (
                <div
                  key={item.id}
                  className="p-2.5 rounded-lg bg-[#13161B] border border-[#232833] flex flex-wrap items-center justify-between gap-2.5 text-xs"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {isPending ? (
                        <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      ) : isSent ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      )}
                      <span className="font-semibold text-slate-100 truncate">
                        {item.projectTitle}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-[#0B0D10] border border-[#232833] text-[10px] font-mono uppercase text-slate-300">
                        {item.provider}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase border ${
                          isPending
                            ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                            : isSent
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                            : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                      <span className="font-mono text-slate-300">
                        {new Date(item.scheduledForMs).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                        {isPending ? ` (${formatCountdown(item.scheduledForMs, nowTick)})` : ''}
                      </span>
                      {item.targets.length > 0 && (
                        <span className="truncate">
                          → {item.targets.slice(0, 6).join(', ')}
                          {item.targets.length > 6 ? ` +${item.targets.length - 6}` : ''}
                        </span>
                      )}
                      {item.resultMessage && (
                        <span className={isSent ? 'text-emerald-300' : 'text-amber-300'}>
                          {item.resultMessage}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isPending && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handlePushScheduledItemNow(item)}
                        className="px-2.5 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-semibold flex items-center gap-1 transition-colors disabled:opacity-50"
                      >
                        <Play className="w-3 h-3" />
                        <span>Push Now</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleCancelScheduledItem(item)}
                      title={isPending ? 'Cancel scheduled post' : 'Remove entry'}
                      className="px-2 py-1 rounded-md bg-[#0B0D10] hover:bg-rose-500/15 border border-[#232833] hover:border-rose-500/40 text-slate-400 hover:text-rose-300 text-[11px] flex items-center gap-1 transition-colors disabled:opacity-50"
                    >
                      <X className="w-3 h-3" />
                      <span>{isPending ? 'Cancel' : 'Remove'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Recent Auto-Post Webhook Deliveries */}
      {logs.length > 0 && (
        <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-300">
              Recent Webhook Syndications ({logs.length})
            </span>
            <button
              type="button"
              onClick={clearAutoPostLogs}
              className="text-[11px] text-slate-400 hover:text-slate-200 flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear</span>
            </button>
          </div>

          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
            {logs.slice(0, 6).map((item) => (
              <div
                key={item.id}
                className="px-2.5 py-2 rounded-lg bg-[#13161B] border border-[#232833] flex flex-wrap items-center justify-between gap-2 text-[11px]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {item.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  )}
                  <span className="font-semibold text-slate-100 truncate">{item.projectTitle}</span>
                  <span className="text-slate-400 font-mono uppercase">{item.provider}</span>
                  <span className="text-slate-400 truncate hidden sm:inline">→ {item.webhookHost}</span>
                </div>
                <div className="flex items-center gap-2 font-mono">
                  <span className={item.ok ? 'text-emerald-300' : 'text-amber-300'}>
                    {item.message}
                  </span>
                  <span className="text-slate-500">
                    {new Date(item.timestampMs).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
