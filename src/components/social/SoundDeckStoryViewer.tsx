import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Plus,
  X,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Video,
  Type,
  Trash2,
  Send,
  Volume2,
  Music2,
  Play,
  Pause,
  Clock3,
} from 'lucide-react';
import type { SoundDeckSocialStory, SoundDeckStoryBgTheme } from '../../services/sounddeckSocial';
import { getAudioContext, getStudioMasterNode, renderGrooveBuffer } from '../../audio/studioAudio';
import { formatRelativeTime, formatStoryTimeRemaining } from './SoundDeckSocialTypes';

const STORY_BG_CLASSES: Record<SoundDeckStoryBgTheme, string> = {
  obsidian: 'bg-gradient-to-br from-[#141821] via-[#0B0D10] to-[#1D2330]',
  amber: 'bg-gradient-to-br from-amber-700/80 via-[#1B150C] to-[#0B0D10]',
  emerald: 'bg-gradient-to-br from-emerald-800/75 via-[#0E1E19] to-[#0B0D10]',
  rose: 'bg-gradient-to-br from-rose-800/75 via-[#211017] to-[#0B0D10]',
  cobalt: 'bg-gradient-to-br from-sky-800/75 via-[#0F1B2E] to-[#0B0D10]',
};

const QUICK_STATUS_PROMPTS = [
  'In the studio cooking a new beat — stems open for collabs.',
  'Testing a fresh bassline & vocal chain right now.',
  'Live session check-in — drop a track you want reviewed!',
];

const STORY_DURATION_MS = 6500;

interface SoundDeckStoryBarProps {
  stories: SoundDeckSocialStory[];
  currentUserId?: string;
  currentUserName?: string;
  currentUserAvatar?: string;
  canWrite: boolean;
  seenStoryIds?: Record<string, boolean>;
  activeTrackTitle?: string;
  studioBpm?: number;
  storyOpenRequest?: { mode: 'unseen' | 'composer'; nonce: number } | null;
  onMarkStorySeen?: (storyId: string) => void;
  onRequireAuth: () => void;
  onPublishStory: (payload: {
    caption: string;
    mediaType: 'text' | 'image' | 'video' | 'audio';
    mediaUrl?: string;
    bgTheme: SoundDeckStoryBgTheme;
  }) => Promise<void>;
  onDeleteStory?: (storyId: string) => Promise<void>;
  onReplyToAuthor?: (authorId: string, authorName: string, replyText: string) => Promise<void>;
}

async function compressImageToDataUrl(file: File, maxDim = 960): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || '').slice(0, 440000));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('Could not decode image.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

export function SoundDeckStoryBar({
  stories,
  currentUserId,
  currentUserName,
  currentUserAvatar,
  canWrite,
  seenStoryIds = {},
  activeTrackTitle = 'Midnight Studio Loop',
  studioBpm = 112,
  storyOpenRequest,
  onMarkStorySeen,
  onRequireAuth,
  onPublishStory,
  onDeleteStory,
  onReplyToAuthor,
}: SoundDeckStoryBarProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [composerOpen, setComposerOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [replyFocused, setReplyFocused] = useState(false);
  const [progressPct, setProgressPct] = useState(0);

  const [caption, setCaption] = useState('');
  const [mediaType, setMediaType] = useState<'text' | 'image' | 'video' | 'audio'>('text');
  const [mediaUrl, setMediaUrl] = useState<string>('');
  const [bgTheme, setBgTheme] = useState<SoundDeckStoryBgTheme>('amber');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [replyText, setReplyText] = useState('');
  const [replySent, setReplySent] = useState(false);
  const [playingAudioStory, setPlayingAudioStory] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const lastHandledNonceRef = useRef<number>(0);

  // Auto-prune expired 24h statuses and keep countdown fresh every 30s
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  // Filter live non-expired stories and sort WhatsApp-style: My Status -> Unseen -> Viewed
  const orderedStories = useMemo(() => {
    const valid = stories.filter((s) => s.expiresAtMs > nowMs);
    return [...valid].sort((a, b) => {
      const aOwn = Boolean(currentUserId && a.authorId === currentUserId);
      const bOwn = Boolean(currentUserId && b.authorId === currentUserId);
      if (aOwn !== bOwn) return aOwn ? -1 : 1;

      const aUnseen = !aOwn && !seenStoryIds[a.id];
      const bUnseen = !bOwn && !seenStoryIds[b.id];
      if (aUnseen !== bUnseen) return aUnseen ? -1 : 1;

      return b.createdAtMs - a.createdAtMs;
    });
  }, [stories, nowMs, currentUserId, seenStoryIds]);

  const myActiveStories = useMemo(() => {
    if (!currentUserId) return [];
    return orderedStories.filter((s) => s.authorId === currentUserId);
  }, [orderedStories, currentUserId]);

  const unseenCreatorCount = useMemo(() => {
    return orderedStories.filter(
      (s) => (!currentUserId || s.authorId !== currentUserId) && !seenStoryIds[s.id]
    ).length;
  }, [orderedStories, currentUserId, seenStoryIds]);

  const activeStory = activeIndex !== null ? orderedStories[activeIndex] ?? null : null;

  // Respond to header trigger requests (open first unseen status or open composer)
  useEffect(() => {
    if (!storyOpenRequest || storyOpenRequest.nonce === lastHandledNonceRef.current) return;
    lastHandledNonceRef.current = storyOpenRequest.nonce;

    if (storyOpenRequest.mode === 'composer') {
      if (!canWrite) {
        onRequireAuth();
      } else {
        setErrorMsg('');
        setComposerOpen(true);
      }
      return;
    }

    if (orderedStories.length === 0) {
      if (!canWrite) {
        onRequireAuth();
      } else {
        setErrorMsg('');
        setComposerOpen(true);
      }
      return;
    }

    const firstUnseenIdx = orderedStories.findIndex(
      (s) => (!currentUserId || s.authorId !== currentUserId) && !seenStoryIds[s.id]
    );
    setActiveIndex(firstUnseenIdx >= 0 ? firstUnseenIdx : 0);
  }, [storyOpenRequest, orderedStories, currentUserId, seenStoryIds, canWrite, onRequireAuth]);

  const stopStoryAudio = () => {
    if (audioSourceRef.current) {
      try {
        audioSourceRef.current.stop();
      } catch {
        // ignore stop error
      }
      audioSourceRef.current = null;
    }
    setPlayingAudioStory(false);
  };

  // Mark active status as seen and reset audio/reply when changing story
  useEffect(() => {
    stopStoryAudio();
    if (!activeStory) return;
    setReplyText('');
    setReplySent(false);
    setProgressPct(0);
    setPaused(false);
    if (!seenStoryIds[activeStory.id]) {
      onMarkStorySeen?.(activeStory.id);
    }
  }, [activeStory?.id]);

  // Smooth auto-advance progress bar + Escape key close
  useEffect(() => {
    if (activeIndex === null) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveIndex(null);
      if (e.key === 'ArrowRight') {
        setActiveIndex((prev) =>
          prev !== null && prev + 1 < orderedStories.length ? prev + 1 : null
        );
      }
      if (e.key === 'ArrowLeft') {
        setActiveIndex((prev) => (prev && prev > 0 ? prev - 1 : 0));
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeIndex, orderedStories.length]);

  useEffect(() => {
    if (activeIndex === null || paused || replyFocused) return;
    const startPct = progressPct >= 100 ? 0 : progressPct;
    const remainingMs = Math.max(250, ((100 - startPct) / 100) * STORY_DURATION_MS);
    const startTime = performance.now();

    const intervalId = window.setInterval(() => {
      const elapsed = performance.now() - startTime;
      const next = Math.min(100, startPct + (elapsed / remainingMs) * (100 - startPct));
      setProgressPct(next);
      if (next >= 100) {
        window.clearInterval(intervalId);
        setActiveIndex((prev) => {
          if (prev === null) return null;
          return prev + 1 < orderedStories.length ? prev + 1 : null;
        });
      }
    }, 60);

    return () => window.clearInterval(intervalId);
  }, [activeIndex, paused, replyFocused, orderedStories.length]);

  useEffect(() => {
    return () => stopStoryAudio();
  }, []);

  const handleToggleAudioStoryPlay = async () => {
    if (!activeStory) return;
    if (playingAudioStory) {
      stopStoryAudio();
      return;
    }
    try {
      const ctx = getAudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const bpm = studioBpm || 112;
      const groove = await renderGrooveBuffer('afro', bpm, 2);
      const src = ctx.createBufferSource();
      src.buffer = groove;
      src.connect(getStudioMasterNode(ctx));
      src.onended = () => {
        if (audioSourceRef.current === src) {
          audioSourceRef.current = null;
          setPlayingAudioStory(false);
        }
      };
      audioSourceRef.current = src;
      src.start();
      setPlayingAudioStory(true);
    } catch {
      setPlayingAudioStory(false);
    }
  };

  const handleOpenComposer = () => {
    if (!canWrite) {
      onRequireAuth();
      return;
    }
    setErrorMsg('');
    setComposerOpen(true);
  };

  const handleSelectFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    if (file.type.startsWith('image/')) {
      try {
        const compressed = await compressImageToDataUrl(file);
        if (compressed.length > 440000) {
          setErrorMsg('Image is still too large after compression. Choose a smaller photo.');
          return;
        }
        setMediaType('image');
        setMediaUrl(compressed);
      } catch {
        setErrorMsg('Could not load selected image.');
      }
    } else if (file.type.startsWith('video/')) {
      const objectUrl = URL.createObjectURL(file);
      setMediaType('video');
      setMediaUrl(objectUrl);
    } else {
      setErrorMsg('Choose an image or video file for your status.');
    }
    e.target.value = '';
  };

  const handleAttachAudioTrack = () => {
    setMediaType('audio');
    setMediaUrl('');
    if (!caption.trim()) {
      setCaption(`Studio check-in: ${activeTrackTitle} (${studioBpm} BPM)`);
    }
  };

  const handleCreateStory = async () => {
    const cleanCaption = caption.trim();
    if (!cleanCaption) {
      setErrorMsg('Write a short status caption first.');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    try {
      await onPublishStory({
        caption: cleanCaption,
        mediaType,
        mediaUrl: mediaUrl || undefined,
        bgTheme,
      });
      setCaption('');
      setMediaType('text');
      setMediaUrl('');
      setComposerOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to publish status.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendReply = async () => {
    if (!activeStory || !replyText.trim() || !onReplyToAuthor) return;
    if (!canWrite) {
      onRequireAuth();
      return;
    }
    await onReplyToAuthor(activeStory.authorId, activeStory.authorName, replyText.trim());
    setReplyText('');
    setReplySent(true);
    window.setTimeout(() => setReplySent(false), 2000);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-xs font-semibold text-slate-200 truncate">
            Stories
          </h2>
          <span className="text-xs text-slate-400 tabular-nums whitespace-nowrap">
            · {orderedStories.length} active
            {unseenCreatorCount > 0 && (
              <span className="text-emerald-400 font-medium"> · {unseenCreatorCount} new</span>
            )}
          </span>
        </div>
        <button
          type="button"
          onClick={handleOpenComposer}
          className="text-xs font-medium text-amber-400 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0"
        >
          + Add to Story
        </button>
      </div>

      <div className="flex items-start gap-4 overflow-x-auto pb-1 no-scrollbar">
        {/* Instagram-Style "Your Story" Circular Ring */}
        <div className="w-[74px] shrink-0 flex flex-col items-center gap-1.5 relative">
          <button
            type="button"
            onClick={() => {
              if (myActiveStories.length > 0) {
                const idx = orderedStories.findIndex((s) => s.id === myActiveStories[0].id);
                setActiveIndex(idx >= 0 ? idx : 0);
              } else {
                handleOpenComposer();
              }
            }}
            className="relative group focus:outline-none"
            title={myActiveStories.length > 0 ? 'View your story' : 'Add a 24h story'}
          >
            <div
              className={`w-16 h-16 rounded-full p-[2.5px] transition-transform group-hover:scale-105 ${
                myActiveStories.length > 0
                  ? 'bg-gradient-to-tr from-amber-500 via-rose-500 to-amber-300'
                  : 'bg-[#2C3342]'
              }`}
            >
              <div className="w-full h-full rounded-full bg-[#0B0D10] p-[2px]">
                <div className="w-full h-full rounded-full overflow-hidden bg-[#13161B] flex items-center justify-center text-sm font-bold text-amber-300">
                  {currentUserAvatar ? (
                    <img
                      src={currentUserAvatar}
                      alt={currentUserName || 'Your Story'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span>{(currentUserName || 'Y').slice(0, 1).toUpperCase()}</span>
                  )}
                </div>
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={handleOpenComposer}
            aria-label="Add new 24h story"
            title="Add new 24h story"
            className="absolute top-11 right-0.5 w-5 h-5 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 border-2 border-[#13161B] flex items-center justify-center shadow transition-colors"
          >
            <Plus className="w-3 h-3 stroke-[3]" />
          </button>

          <span className="text-[11px] font-medium text-slate-200 truncate w-full text-center">
            {myActiveStories.length > 0 ? 'Your story' : 'Add story'}
          </span>
        </div>

        {/* Real Live Creator Stories (Instagram Gradient Ring for Unseen, Slate Ring for Viewed) */}
        {orderedStories.length === 0 ? (
          <button
            type="button"
            onClick={handleOpenComposer}
            className="flex-1 min-w-[220px] h-16 rounded-xl border border-dashed border-[#2C3342] hover:border-amber-500/50 bg-[#0B0D10]/70 px-4 flex items-center justify-between gap-3 text-left transition-colors"
          >
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-200 truncate">
                No live creator stories right now
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                Tap to share the first real 24h photo, clip, or studio drop.
              </div>
            </div>
            <span className="text-xs font-semibold text-amber-400 shrink-0">Share</span>
          </button>
        ) : (
          orderedStories.map((story, idx) => {
            const isOwn = Boolean(currentUserId && story.authorId === currentUserId);
            const isUnseen = !isOwn && !seenStoryIds[story.id];
            const remaining = formatStoryTimeRemaining(story.expiresAtMs, nowMs);

            return (
              <button
                key={story.id}
                type="button"
                onClick={() => setActiveIndex(idx)}
                className="w-[74px] shrink-0 flex flex-col items-center gap-1.5 group focus:outline-none"
                title={`${story.authorName} · ${remaining} left`}
              >
                <div
                  className={`w-16 h-16 rounded-full p-[2.5px] transition-transform group-hover:scale-105 ${
                    isUnseen
                      ? 'bg-gradient-to-tr from-amber-500 via-rose-500 to-fuchsia-500'
                      : isOwn
                      ? 'bg-gradient-to-tr from-amber-500/80 to-emerald-400/80'
                      : 'bg-[#2F3646]'
                  }`}
                >
                  <div className="w-full h-full rounded-full bg-[#0B0D10] p-[2px] relative">
                    <div
                      className={`w-full h-full rounded-full overflow-hidden flex items-center justify-center text-sm font-bold text-slate-100 ${
                        story.mediaType === 'image' && story.mediaUrl
                          ? 'bg-[#13161B]'
                          : STORY_BG_CLASSES[story.bgTheme]
                      }`}
                    >
                      {story.authorAvatar ? (
                        <img
                          src={story.authorAvatar}
                          alt={story.authorName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : story.mediaType === 'image' && story.mediaUrl ? (
                        <img
                          src={story.mediaUrl}
                          alt={story.authorName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span>{story.authorName.slice(0, 1).toUpperCase()}</span>
                      )}
                    </div>
                    {story.mediaType === 'video' && (
                      <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#13161B] border border-[#2C3342] flex items-center justify-center">
                        <Video className="w-2.5 h-2.5 text-amber-400" />
                      </span>
                    )}
                    {story.mediaType === 'audio' && (
                      <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#13161B] border border-[#2C3342] flex items-center justify-center">
                        <Volume2 className="w-2.5 h-2.5 text-emerald-400" />
                      </span>
                    )}
                  </div>
                </div>
                <span className="text-[11px] font-medium text-slate-200 truncate w-full text-center">
                  {isOwn ? 'You' : story.authorName}
                </span>
              </button>
            );
          })
        )}
      </div>

      {/* Status Composer Modal */}
      {composerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Create 24-hour status"
        >
          <div className="w-full max-w-md rounded-xl bg-[#13161B] border border-[#232833] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-100">Post 24h Status</h3>
                <p className="text-xs text-slate-400">
                  Disappears automatically after 24 hours · WhatsApp-style status ring
                </p>
              </div>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                aria-label="Close status composer"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#1B2028]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className={`rounded-xl border border-[#232833] min-h-[190px] p-4 flex flex-col justify-between relative overflow-hidden ${STORY_BG_CLASSES[bgTheme]}`}
            >
              {mediaType === 'image' && mediaUrl && (
                <>
                  <img
                    src={mediaUrl}
                    alt="Status preview"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-black/50" />
                </>
              )}
              {mediaType === 'video' && mediaUrl && (
                <video
                  src={mediaUrl}
                  controls
                  playsInline
                  className="relative z-10 w-full max-h-48 rounded-lg bg-black mb-2"
                />
              )}

              <div className="relative z-10 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-full bg-[#0B0D10] border border-[#2C3342] overflow-hidden flex items-center justify-center text-xs font-semibold text-amber-300 shrink-0">
                    {currentUserAvatar ? (
                      <img
                        src={currentUserAvatar}
                        alt={currentUserName || 'You'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      (currentUserName || 'Y').slice(0, 1).toUpperCase()
                    )}
                  </div>
                  <span className="text-xs font-medium text-slate-100 truncate">
                    {currentUserName || 'SoundDeck Creator'}
                  </span>
                </div>
                <span className="text-[11px] text-amber-300/90 flex items-center gap-1 shrink-0">
                  <Clock3 className="w-3 h-3" />
                  24h
                </span>
              </div>

              {mediaType === 'audio' && (
                <div className="relative z-10 mt-3 px-3 py-2 rounded-lg bg-black/45 border border-amber-500/35 flex items-center gap-2 text-xs text-amber-200">
                  <Music2 className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="truncate">
                    Audio Clip Attached · {activeTrackTitle} ({studioBpm} BPM)
                  </span>
                </div>
              )}

              <textarea
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                maxLength={280}
                rows={3}
                placeholder="Share a 24h status update, beat preview, or lyric mood..."
                className="relative z-10 w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-300/70 focus:outline-none resize-none mt-3"
              />
            </div>

            {/* 1-tap studio status prompts */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {QUICK_STATUS_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => setCaption(prompt)}
                  className="px-2.5 py-1 rounded-md bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-[11px] text-slate-300 whitespace-nowrap shrink-0"
                >
                  {prompt.slice(0, 28)}...
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {(['amber', 'obsidian', 'emerald', 'rose', 'cobalt'] as SoundDeckStoryBgTheme[]).map(
                  (theme) => (
                    <button
                      key={theme}
                      type="button"
                      onClick={() => setBgTheme(theme)}
                      aria-label={`Select ${theme} status backdrop`}
                      className={`w-6 h-6 rounded-full border transition-transform ${
                        STORY_BG_CLASSES[theme]
                      } ${
                        bgTheme === theme
                          ? 'border-amber-400 scale-110'
                          : 'border-[#2E3545] hover:scale-105'
                      }`}
                    />
                  )
                )}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,video/*"
                  onChange={handleSelectFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2.5 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#232934] border border-[#2C3342] text-xs text-slate-200 flex items-center gap-1.5"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-amber-400" />
                  <span>Photo / Video</span>
                </button>
                <button
                  type="button"
                  onClick={handleAttachAudioTrack}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs flex items-center gap-1.5 transition-colors ${
                    mediaType === 'audio'
                      ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                      : 'bg-[#1B2028] hover:bg-[#232934] border-[#2C3342] text-slate-200'
                  }`}
                >
                  <Music2 className="w-3.5 h-3.5 text-amber-400" />
                  <span>Track</span>
                </button>
                {mediaType !== 'text' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMediaType('text');
                      setMediaUrl('');
                    }}
                    className="px-2 py-1.5 rounded-lg bg-[#1B2028] text-xs text-slate-300 flex items-center gap-1"
                  >
                    <Type className="w-3.5 h-3.5" />
                    <span>Text</span>
                  </button>
                )}
              </div>
            </div>

            {errorMsg && <p className="text-xs text-rose-400">{errorMsg}</p>}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-[#1B2028]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleCreateStory}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-semibold"
              >
                {submitting ? 'Publishing...' : 'Publish 24h Status'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp-Style Story Viewer Modal */}
      {activeStory && activeIndex !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Viewing status from ${activeStory.authorName}`}
        >
          <div className="w-full max-w-md rounded-xl border border-[#232833] bg-[#0B0D10] overflow-hidden flex flex-col">
            {/* Segmented Progress Bars */}
            <div
              className="grid gap-1 p-3 bg-[#13161B]"
              style={{ gridTemplateColumns: `repeat(${orderedStories.length}, minmax(0, 1fr))` }}
            >
              {orderedStories.map((s, idx) => {
                const fillWidth =
                  idx < activeIndex ? '100%' : idx === activeIndex ? `${progressPct}%` : '0%';
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    aria-label={`View status ${idx + 1}`}
                    className="h-1 rounded-full overflow-hidden bg-[#232833]"
                  >
                    <div
                      className="h-full bg-emerald-400 transition-[width] duration-75"
                      style={{ width: fillWidth }}
                    />
                  </button>
                );
              })}
            </div>

            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#232833] bg-[#13161B]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-[#1B2028] ring-2 ring-emerald-400/70 overflow-hidden flex items-center justify-center text-xs font-semibold text-amber-300 shrink-0">
                  {activeStory.authorAvatar ? (
                    <img
                      src={activeStory.authorAvatar}
                      alt={activeStory.authorName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    activeStory.authorName.slice(0, 1).toUpperCase()
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-100 truncate">
                    {activeStory.authorName}
                  </div>
                  <div className="text-[11px] text-slate-400 tabular-nums">
                    {formatRelativeTime(activeStory.createdAtMs)} ·{' '}
                    <span className="text-emerald-400">
                      {formatStoryTimeRemaining(activeStory.expiresAtMs, nowMs)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPaused((prev) => !prev)}
                  aria-label={paused ? 'Resume status timer' : 'Pause status timer'}
                  className="p-2 rounded-lg text-slate-300 hover:text-slate-100 hover:bg-[#1B2028]"
                >
                  {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                </button>
                {currentUserId &&
                  activeStory.authorId === currentUserId &&
                  onDeleteStory &&
                  !activeStory.id.startsWith('seed_') && (
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeleteStory(activeStory.id);
                        setActiveIndex(null);
                      }}
                      aria-label="Delete status"
                      className="p-2 rounded-lg text-rose-400 hover:bg-[#1B2028]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => setActiveIndex(null)}
                  aria-label="Close status viewer"
                  className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#1B2028]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Media / Caption Stage */}
            <div
              className={`relative min-h-[340px] flex flex-col justify-between p-6 ${
                STORY_BG_CLASSES[activeStory.bgTheme]
              }`}
            >
              {activeStory.mediaType === 'image' && activeStory.mediaUrl && (
                <>
                  <img
                    src={activeStory.mediaUrl}
                    alt={activeStory.caption}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-black/25" />
                </>
              )}
              {activeStory.mediaType === 'video' && activeStory.mediaUrl && (
                <video
                  src={activeStory.mediaUrl}
                  controls
                  autoPlay
                  playsInline
                  className="relative z-10 w-full max-h-64 rounded-lg bg-black"
                />
              )}

              {activeStory.mediaType === 'audio' && (
                <div className="relative z-10 rounded-xl bg-black/55 border border-amber-500/40 p-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={handleToggleAudioStoryPlay}
                      aria-label={playingAudioStory ? 'Stop studio groove' : 'Play studio groove'}
                      className="w-9 h-9 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center justify-center shrink-0 transition-colors"
                    >
                      {playingAudioStory ? (
                        <Pause className="w-4 h-4" />
                      ) : (
                        <Play className="w-4 h-4 ml-0.5" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        Studio Audio Status
                      </div>
                      <div className="text-[11px] text-amber-300 tabular-nums">
                        {playingAudioStory ? 'Playing live studio loop' : 'Tap to preview groove'}
                      </div>
                    </div>
                  </div>
                  <Volume2 className="w-4 h-4 text-amber-400 shrink-0" />
                </div>
              )}

              <div className="relative z-10 flex items-center justify-between my-auto pointer-events-none">
                <button
                  type="button"
                  onClick={() => setActiveIndex((prev) => (prev && prev > 0 ? prev - 1 : 0))}
                  aria-label="Previous status"
                  className="pointer-events-auto p-2 rounded-full bg-black/50 hover:bg-black/75 text-white"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveIndex((prev) =>
                      prev !== null && prev + 1 < orderedStories.length ? prev + 1 : null
                    )
                  }
                  aria-label="Next status"
                  className="pointer-events-auto p-2 rounded-full bg-black/50 hover:bg-black/75 text-white"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <p className="relative z-10 text-base font-medium text-white leading-relaxed">
                {activeStory.caption}
              </p>
            </div>

            {/* Quick DM Reply */}
            {onReplyToAuthor && activeStory.authorId !== currentUserId && (
              <div className="p-3 border-t border-[#232833] bg-[#13161B] flex items-center gap-2">
                <input
                  type="text"
                  value={replyText}
                  onFocus={() => setReplyFocused(true)}
                  onBlur={() => setReplyFocused(false)}
                  onChange={(e) => setReplyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSendReply();
                  }}
                  placeholder={`Reply privately to ${activeStory.authorName}...`}
                  className="flex-1 px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60"
                />
                <button
                  type="button"
                  onClick={handleSendReply}
                  className="px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{replySent ? 'Sent' : 'Send'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
