import { useEffect, useState, useRef, useMemo, type ChangeEvent } from 'react';
import { type User } from 'firebase/auth';
import {
  PlaySquare,
  Heart,
  Share2,
  Video,
  X,
  Upload,
  Camera,
  Radio,
  MessageCircle,
  Send,
  Scissors,
  Trash2,
  Maximize2,
  Minimize2,
  PictureInPicture2,
  Columns,
  Clock,
  Eye,
  ChevronUp,
  ChevronDown,
  Bookmark,
  Play,
  Pause,
  Monitor,
  ListVideo,
  Sparkles,
  Zap,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  addSoundDeckPostComment,
  deleteSoundDeckPostComment,
  subscribeSoundDeckPostComments,
  type SoundDeckSocialComment,
  type SoundDeckSocialPost,
} from '../../services/sounddeckSocial';
import {
  SOCIAL_VIDEO_CATEGORIES,
  parseVideoMeta,
  formatDurationClock,
  formatViewCount,
  parseClockToSeconds,
  extractVideoDurationAndPoster,
  uploadSocialMediaFile,
  parseExternalVideoEmbed,
  serializeVideoMeta,
} from '../../services/videoStudio';
import { QUICK_REACTION_EMOJIS, SoundDeckEmojiPicker } from './SoundDeckEmojiPicker';
import { CAPCUT_FILTER_CSS, type CapCutEditMetadata } from './SoundDeckCapCutEditorModal';
import {
  loadUserInteractionProfile,
  sortPostsForYou,
  recordPostInteraction,
  type UserInteractionProfile,
} from '../../services/sounddeckForYouEngine';
import { SEED_POST_COMMENTS, formatRelativeTime } from './SoundDeckSocialTypes';
import type { RecorderMode } from './SoundDeckVideoRecorderModal';

interface SoundDeckLiveReelsTheaterProps {
  user: User | null;
  currentUserName: string;
  currentUserAvatar?: string;
  posts: SoundDeckSocialPost[];
  activeTrackTitle: string;
  studioBpm: number;
  likedIds: Record<string, boolean>;
  bookmarkedIds: Record<string, boolean>;
  onToggleLike: (post: SoundDeckSocialPost) => void;
  onToggleRepost: (post: SoundDeckSocialPost) => void;
  onToggleEmojiReaction?: (post: SoundDeckSocialPost, emoji: string) => void;
  onOpenCapCutEditor?: () => void;
  onOpenShare: (post: SoundDeckSocialPost) => void;
  onToggleBookmark: (postId: string) => void;
  onSupportCreator?: (recipientName: string) => void;
  onPublishPost: (payload: {
    title?: string;
    body: string;
    postFormat: 'reel' | 'livestream' | 'video';
    spaceChannel: string;
    mediaType: 'video' | 'image' | 'audio';
    mediaUrl?: string;
    mediaPosterUrl?: string;
    videoMetaJson?: string;
    trackTitle?: string;
    bpm?: number;
    hashtags: string[];
  }) => Promise<void>;
  onOpenAuth: () => void;
  onOpenLiveSection?: () => void;
  liveCount?: number;
  initialWatchPostId?: string | null;
  onClearInitialWatchPost?: () => void;
  onOpenRecorder?: (mode: RecorderMode) => void;
  onOpenDuet?: (post: SoundDeckSocialPost) => void;
  onMinimizeToMiniPlayer?: (post: SoundDeckSocialPost) => void;
  onRecordView?: (post: SoundDeckSocialPost) => void;
  onBoostCreator?: (post: SoundDeckSocialPost) => void;
  onCommentAdded?: (post: SoundDeckSocialPost, commentText: string) => void;
  initialViewMode?: WatchViewMode;
}

export type WatchViewMode = 'foryou' | 'cinema' | 'reels' | 'grid';

function highlightTimestampText(
  text: string,
  onSeekSeconds: (sec: number) => void
): Array<string | { key: string; label: string; sec: number }> {
  const regex = /\b(\d{1,2}:\d{2}(?::\d{2})?)\b/g;
  const parts: Array<string | { key: string; label: string; sec: number }> = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const sec = parseClockToSeconds(match[1]);
    if (sec !== null) {
      parts.push({ key: `ts_${idx++}_${match.index}`, label: match[1], sec });
    } else {
      parts.push(match[1]);
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export function SoundDeckLiveReelsTheater({
  user,
  currentUserName,
  currentUserAvatar,
  posts,
  likedIds,
  bookmarkedIds,
  onToggleLike,
  onToggleEmojiReaction,
  onOpenCapCutEditor,
  onOpenShare,
  onToggleBookmark,
  onPublishPost,
  onOpenAuth,
  onOpenLiveSection,
  liveCount = 0,
  initialWatchPostId,
  onClearInitialWatchPost,
  onOpenRecorder,
  onOpenDuet,
  onMinimizeToMiniPlayer,
  onRecordView,
  onBoostCreator,
  onCommentAdded,
  initialViewMode,
}: SoundDeckLiveReelsTheaterProps) {
  const [viewMode, setViewMode] = useState<WatchViewMode>(initialViewMode || 'foryou');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [theaterWide, setTheaterWide] = useState(false);
  const [interactionProfile, setInteractionProfile] = useState<UserInteractionProfile>(() => loadUserInteractionProfile());

  // Selected Cinema video ID
  const [selectedWatchId, setSelectedWatchId] = useState<string | null>(initialWatchPostId || null);
  const [cinemaTimeSec, setCinemaTimeSec] = useState(0);
  const [simPlaying, setSimPlaying] = useState(false);
  const cinemaVideoRef = useRef<HTMLVideoElement | null>(null);
  const recordedViewsRef = useRef<Set<string>>(new Set());

  // Reels Flow vertical snap-scroll state
  const [activeReelIndex, setActiveReelIndex] = useState(0);
  const [reelsMuted, setReelsMuted] = useState(false);
  const [pausedReelIds, setPausedReelIds] = useState<Record<string, boolean>>({});
  const [doubleTapHeartId, setDoubleTapHeartId] = useState<string | null>(null);
  const reelsContainerRef = useRef<HTMLDivElement | null>(null);
  const reelSlideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const reelVideoRefs = useRef<Record<string, HTMLVideoElement | null>>({});

  // Quick Upload Video Modal (supports long videos + YouTube link + persistent upload)
  const [uploadVideoModalOpen, setUploadVideoModalOpen] = useState(false);
  const [videoTitleInput, setVideoTitleInput] = useState('');
  const [videoCaptionInput, setVideoCaptionInput] = useState('');
  const [videoCategoryInput, setVideoCategoryInput] = useState<string>('Music & Beats');
  const [videoKindInput, setVideoKindInput] = useState<'long' | 'short'>('long');
  const [chaptersRawInput, setChaptersRawInput] = useState('00:00 Intro\n01:30 Main Showcase');
  const [externalVideoLink, setExternalVideoLink] = useState('');
  const [selectedVideoFile, setSelectedVideoFile] = useState<File | null>(null);
  const [selectedVideoPreviewUrl, setSelectedVideoPreviewUrl] = useState<string>('');
  const [detectedDurationSec, setDetectedDurationSec] = useState<number | undefined>(undefined);
  const [detectedPosterUrl, setDetectedPosterUrl] = useState<string | undefined>(undefined);
  const [uploadProgressPct, setUploadProgressPct] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState('');
  const videoFileInputRef = useRef<HTMLInputElement | null>(null);

  // Comments Drawer / Section State
  const [activeCommentPost, setActiveCommentPost] = useState<SoundDeckSocialPost | null>(null);
  const [liveComments, setLiveComments] = useState<SoundDeckSocialComment[]>([]);
  const [seedComments, setSeedComments] = useState<Record<string, SoundDeckSocialComment[]>>({});
  const [commentDraft, setCommentDraft] = useState('');
  const [postingComment, setPostingComment] = useState(false);

  const allWatchPosts = useMemo(() => {
    return posts.filter(
      (p) =>
        ['reel', 'video', 'livestream'].includes(p.postFormat) ||
        p.mediaType === 'video' ||
        p.mediaType === 'audio'
    );
  }, [posts]);

  const filteredWatchPosts = useMemo(() => {
    if (selectedCategory === 'All') return allWatchPosts;
    return allWatchPosts.filter((p) => {
      const meta = parseVideoMeta(p.videoMetaJson);
      if (meta?.category && meta.category === selectedCategory) return true;
      return p.hashtags.some((t) => t.toLowerCase().includes(selectedCategory.toLowerCase().split(' ')[0]));
    });
  }, [allWatchPosts, selectedCategory]);

  const personalizedWatchPosts = useMemo(() => {
    if (viewMode === 'foryou') {
      return sortPostsForYou(filteredWatchPosts, interactionProfile);
    }
    return filteredWatchPosts;
  }, [filteredWatchPosts, viewMode, interactionProfile]);

  const longVideosList = useMemo(() => {
    return personalizedWatchPosts.filter((p) => {
      const meta = parseVideoMeta(p.videoMetaJson);
      return (
        meta?.kind === 'long' ||
        meta?.kind === 'duet' ||
        p.postFormat === 'video' ||
        p.postFormat === 'livestream'
      );
    });
  }, [personalizedWatchPosts]);

  const shortReelsList = useMemo(() => {
    const strict = personalizedWatchPosts.filter((p) => {
      const meta = parseVideoMeta(p.videoMetaJson);
      return p.postFormat === 'reel' || meta?.kind === 'short';
    });
    return strict.length > 0 ? strict : personalizedWatchPosts;
  }, [personalizedWatchPosts]);

  const currentCinemaPost = useMemo(() => {
    if (selectedWatchId) {
      const found = allWatchPosts.find((p) => p.id === selectedWatchId);
      if (found) return found;
    }
    return longVideosList[0] || allWatchPosts[0] || null;
  }, [selectedWatchId, allWatchPosts, longVideosList]);

  const currentCinemaMeta = useMemo(
    () => parseVideoMeta(currentCinemaPost?.videoMetaJson),
    [currentCinemaPost?.videoMetaJson]
  );

  const currentCinemaEditMeta = useMemo<CapCutEditMetadata | null>(() => {
    if (!currentCinemaPost?.editMetaJson) return null;
    try {
      return JSON.parse(currentCinemaPost.editMetaJson) as CapCutEditMetadata;
    } catch {
      return null;
    }
  }, [currentCinemaPost?.editMetaJson]);

  // Sync external initialViewMode jump (e.g. clicking Reels in Instagram nav rail)
  useEffect(() => {
    if (initialViewMode) {
      setViewMode(initialViewMode);
    }
  }, [initialViewMode]);

  // Honor external Watch-in-Cinema jump from Home Feed
  useEffect(() => {
    if (!initialWatchPostId) return;
    const target = allWatchPosts.find((p) => p.id === initialWatchPostId);
    if (target) {
      const meta = parseVideoMeta(target.videoMetaJson);
      setSelectedWatchId(target.id);
      if (target.postFormat === 'reel' && meta?.kind !== 'long') {
        const idx = shortReelsList.findIndex((r) => r.id === target.id);
        if (idx >= 0) setActiveReelIndex(idx);
        setViewMode('reels');
      } else {
        setViewMode('cinema');
      }
      setCinemaTimeSec(0);
    }
    onClearInitialWatchPost?.();
  }, [initialWatchPostId, allWatchPosts, shortReelsList, onClearInitialWatchPost]);

  // Sync live comments for active cinema video OR active reel drawer
  const commentTargetPost = viewMode === 'cinema' ? currentCinemaPost : activeCommentPost;
  useEffect(() => {
    if (!commentTargetPost || commentTargetPost.id.startsWith('seed_') || !user?.uid) {
      setLiveComments([]);
      return;
    }
    const unsub = subscribeSoundDeckPostComments(commentTargetPost.id, setLiveComments);
    return () => unsub();
  }, [commentTargetPost?.id, user?.uid]);

  // Simulated clock timer for non-MP4 showcase long videos when user presses Play
  useEffect(() => {
    if (!simPlaying || !currentCinemaPost || currentCinemaPost.mediaType === 'video') return;
    const maxSec = currentCinemaMeta?.durationSec || 600;
    const timer = window.setInterval(() => {
      setCinemaTimeSec((prev) => (prev + 1 >= maxSec ? 0 : prev + 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [simPlaying, currentCinemaPost?.id, currentCinemaPost?.mediaType, currentCinemaMeta?.durationSec]);

  useEffect(() => {
    setSimPlaying(false);
    setCinemaTimeSec(0);
  }, [currentCinemaPost?.id]);

  const seekCinemaTo = (seconds: number) => {
    const safeSec = Math.max(0, Math.floor(seconds));
    setCinemaTimeSec(safeSec);
    if (cinemaVideoRef.current) {
      cinemaVideoRef.current.currentTime = safeSec;
      void cinemaVideoRef.current.play().catch(() => {});
    }
  };

  const triggerRecordView = (post: SoundDeckSocialPost) => {
    if (recordedViewsRef.current.has(post.id)) return;
    recordedViewsRef.current.add(post.id);
    setInteractionProfile(recordPostInteraction(post.id, post.authorHandle, post.hashtags, 'view', 3));
    onRecordView?.(post);
  };

  const scrollToReelIndex = (index: number) => {
    const clamped = Math.max(0, Math.min(shortReelsList.length - 1, index));
    setActiveReelIndex(clamped);
    const slideEl = reelSlideRefs.current[clamped];
    if (slideEl) {
      slideEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Track active reel on vertical scroll via IntersectionObserver & auto-play when 50%+ visible
  useEffect(() => {
    if (viewMode !== 'reels') return;
    const container = reelsContainerRef.current;
    if (!container) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx = -1;
        let bestRatio = 0;
        entries.forEach((entry) => {
          if (
            entry.isIntersecting &&
            entry.intersectionRatio >= 0.5 &&
            entry.intersectionRatio >= bestRatio
          ) {
            const idxAttr = entry.target.getAttribute('data-reel-index');
            const idx = idxAttr ? Number(idxAttr) : -1;
            if (idx >= 0 && idx < shortReelsList.length) {
              bestIdx = idx;
              bestRatio = entry.intersectionRatio;
            }
          }
        });
        if (bestIdx !== -1) {
          setActiveReelIndex(bestIdx);
        }
      },
      { root: container, threshold: [0.5, 0.75, 0.9] }
    );

    reelSlideRefs.current = reelSlideRefs.current.slice(0, shortReelsList.length);
    reelSlideRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [viewMode, shortReelsList.length]);

  useEffect(() => {
    if (viewMode !== 'reels') {
      Object.values(reelVideoRefs.current).forEach((vid) => {
        try {
          vid?.pause();
        } catch {
          // ignore pause errors
        }
      });
      return;
    }

    const active = shortReelsList[activeReelIndex];
    Object.entries(reelVideoRefs.current).forEach(([postId, vid]) => {
      if (!vid) return;
      if (active && postId === active.id && !pausedReelIds[postId]) {
        vid.muted = reelsMuted;
        void vid.play().catch(() => {
          // Fallback to muted playback if browser blocks unmuted autoplay on scroll
          vid.muted = true;
          setReelsMuted(true);
          void vid.play().catch(() => {});
        });
      } else {
        try {
          vid.pause();
        } catch {
          // ignore pause errors
        }
      }
    });
    if (active) {
      triggerRecordView(active);
    }
  }, [viewMode, activeReelIndex, shortReelsList, reelsMuted, pausedReelIds]);

  // ArrowUp / ArrowDown keyboard support when inside Reels scroll
  useEffect(() => {
    if (viewMode !== 'reels' || activeCommentPost || uploadVideoModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        scrollToReelIndex(activeReelIndex + 1);
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        scrollToReelIndex(activeReelIndex - 1);
      } else if (e.key === 'm') {
        setReelsMuted((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewMode, activeReelIndex, shortReelsList.length, activeCommentPost, uploadVideoModalOpen]);

  const handlePickGeneralVideo = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    setExternalVideoLink('');
    setSelectedVideoFile(file);
    const objectUrl = URL.createObjectURL(file);
    setSelectedVideoPreviewUrl(objectUrl);
    setUploadVideoModalOpen(true);
    e.target.value = '';

    const probe = await extractVideoDurationAndPoster(file);
    if (probe.durationSec) {
      setDetectedDurationSec(probe.durationSec);
      setVideoKindInput(probe.durationSec >= 90 ? 'long' : 'short');
    }
    if (probe.posterDataUrl) {
      setDetectedPosterUrl(probe.posterDataUrl);
    }
  };

  const parsedModalChapters = useMemo(() => {
    return chaptersRawInput
      .split('\n')
      .map((line) => {
        const trimmed = line.trim();
        if (!trimmed) return null;
        const m = trimmed.match(/^(\d{1,2}:\d{2}(?::\d{2})?)\s+(.+)$/);
        if (!m) return null;
        const sec = parseClockToSeconds(m[1]);
        if (sec === null) return null;
        return { timeSec: sec, label: m[2].trim().slice(0, 64) };
      })
      .filter((c): c is { timeSec: number; label: string } => Boolean(c));
  }, [chaptersRawInput]);

  const handlePublishVideoPost = async () => {
    if (!user) {
      onOpenAuth();
      return;
    }
    const cleanBody = videoCaptionInput.trim();
    if (!cleanBody) {
      setUploadError('Please enter a description or caption for your video.');
      return;
    }
    setUploadError('');
    setUploadProgressPct(1);

    try {
      let finalMediaUrl: string | undefined;
      let embedMeta: { provider: 'youtube' | 'vimeo' | 'direct'; embedUrl: string; posterUrl?: string } | null = null;

      if (externalVideoLink.trim()) {
        const parsed = parseExternalVideoEmbed(externalVideoLink);
        if (!parsed) {
          setUploadError('Please enter a valid YouTube, Vimeo, or direct MP4/WebM link.');
          setUploadProgressPct(null);
          return;
        }
        embedMeta = parsed;
        finalMediaUrl = parsed.watchUrl;
        setUploadProgressPct(100);
      } else if (selectedVideoFile) {
        const idToken = await user.getIdToken();
        const uploaded = await uploadSocialMediaFile(selectedVideoFile, idToken, (pct) => {
          setUploadProgressPct(pct);
        });
        finalMediaUrl = uploaded.url;
      }

      const videoMetaJson = serializeVideoMeta({
        kind: videoKindInput,
        category: videoCategoryInput,
        durationSec: detectedDurationSec,
        chapters: parsedModalChapters,
        embedProvider: embedMeta?.provider,
        embedUrl: embedMeta?.embedUrl,
      });

      await onPublishPost({
        title: videoTitleInput.trim() || undefined,
        body: cleanBody,
        postFormat: videoKindInput === 'short' ? 'reel' : 'video',
        spaceChannel: 'videos',
        mediaType: 'video',
        mediaUrl: finalMediaUrl,
        mediaPosterUrl: detectedPosterUrl || embedMeta?.posterUrl,
        videoMetaJson,
        hashtags: [
          videoKindInput === 'short' ? 'reels' : 'longvideo',
          videoCategoryInput.toLowerCase().replace(/[^a-z0-9]/g, ''),
          'sounddeckwatch',
        ],
      });

      if (selectedVideoPreviewUrl) {
        URL.revokeObjectURL(selectedVideoPreviewUrl);
      }
      setUploadVideoModalOpen(false);
      setVideoTitleInput('');
      setVideoCaptionInput('');
      setExternalVideoLink('');
      setSelectedVideoFile(null);
      setSelectedVideoPreviewUrl('');
      setDetectedDurationSec(undefined);
      setDetectedPosterUrl(undefined);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to publish video.');
    } finally {
      setUploadProgressPct(null);
    }
  };

  const handlePostComment = async (target: SoundDeckSocialPost) => {
    if (!user?.uid) {
      onOpenAuth();
      return;
    }
    const clean = commentDraft.trim();
    if (!clean) return;

    if (target.id.startsWith('seed_')) {
      setSeedComments((prev) => ({
        ...prev,
        [target.id]: [
          ...(prev[target.id] || []),
          {
            id: `local_vcomment_${Date.now()}`,
            postId: target.id,
            authorId: user.uid,
            authorName: currentUserName,
            authorAvatar: currentUserAvatar,
            text: clean,
            isBestAnswer: false,
            createdAtMs: Date.now(),
          },
        ],
      }));
      setCommentDraft('');
      return;
    }

    setPostingComment(true);
    try {
      await addSoundDeckPostComment(target.id, {
        authorId: user.uid,
        authorName: currentUserName,
        authorAvatar: currentUserAvatar,
        text: clean,
        currentCommentsCount: target.commentsCount,
      });
      onCommentAdded?.(target, clean);
      setCommentDraft('');
    } finally {
      setPostingComment(false);
    }
  };

  const displayedTargetComments = commentTargetPost
    ? commentTargetPost.id.startsWith('seed_')
      ? [
          ...(SEED_POST_COMMENTS[commentTargetPost.id] || []),
          ...(seedComments[commentTargetPost.id] || []),
        ]
      : liveComments
    : [];

  return (
    <div className="space-y-4">
      {/* Watch Cinema & Reels Studio Header */}
      <div className="rounded-xl border border-[#232833] bg-[#13161B] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-amber-400 flex items-center gap-1.5">
              <PlaySquare className="w-4 h-4" />
              <span>SoundDeck Watch · Long Videos, Chapters, Duets &amp; Reels</span>
            </div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-slate-100">
              Global Creator Cinema &amp; Vertical Reels
            </h2>
            <p className="text-xs text-slate-400">
              Watch full YouTube-style episodes with chapters &amp; timestamped comments, swipe 9:16 reels, record Screen + Facecam, or Duet any creator.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <input
              ref={videoFileInputRef}
              type="file"
              accept="video/*"
              onChange={handlePickGeneralVideo}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => {
                if (!user) {
                  onOpenAuth();
                  return;
                }
                setUploadVideoModalOpen(true);
              }}
              className="min-h-[42px] px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Long / Short Video</span>
            </button>

            {onOpenRecorder && (
              <button
                type="button"
                onClick={() => onOpenRecorder('long_16_9')}
                className="min-h-[42px] px-3.5 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-semibold text-slate-200 flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Monitor className="w-3.5 h-3.5 text-emerald-400" />
                <span>Record Camera / Screen</span>
              </button>
            )}

            {onOpenCapCutEditor && (
              <button
                type="button"
                onClick={onOpenCapCutEditor}
                className="min-h-[42px] px-3 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-amber-500/40 text-xs font-semibold text-amber-300 flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>CapCut Studio</span>
              </button>
            )}

            {onOpenLiveSection && (
              <button
                type="button"
                onClick={onOpenLiveSection}
                className="min-h-[42px] px-3.5 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                {liveCount > 0 ? <Radio className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                <span>{liveCount > 0 ? `Live (${liveCount})` : 'Go Live'}</span>
              </button>
            )}
          </div>
        </div>

        {/* View Mode Switcher + Category Filter Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#232833]">
          <div className="flex items-center gap-1.5 bg-[#0B0D10] p-1 rounded-xl border border-[#232833] self-start">
            {(
              [
                { id: 'foryou', label: '✨ For You (ML Feed)', icon: Sparkles },
                { id: 'cinema', label: 'Cinema (Long Videos)', icon: PlaySquare },
                { id: 'reels', label: 'Reels Flow (9:16)', icon: Video },
                { id: 'grid', label: 'Browse All', icon: ListVideo },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = viewMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setViewMode(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {['All', ...SOCIAL_VIDEO_CATEGORIES].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 border transition-colors ${
                  selectedCategory === cat
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-300 font-semibold'
                    : 'bg-[#0B0D10] border-[#232833] text-slate-400 hover:text-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* MODE 1: CINEMA TUBE (YouTube-style Long Video Theater + Chapters + Timestamp Comments + Up Next) */}
      {viewMode === 'cinema' && currentCinemaPost && (
        <div className={`grid grid-cols-1 gap-4 ${theaterWide ? '' : 'xl:grid-cols-12'}`}>
          {/* Primary Cinema Player Column */}
          <div className={theaterWide ? 'space-y-4' : 'xl:col-span-8 space-y-4'}>
            <div className="rounded-xl border border-[#232833] bg-[#13161B] overflow-hidden">
              {/* 16:9 Stage */}
              <div className="relative aspect-video bg-black overflow-hidden">
                {currentCinemaMeta?.embedUrl && currentCinemaMeta.embedProvider !== 'direct' ? (
                  <iframe
                    src={currentCinemaMeta.embedUrl}
                    title={currentCinemaPost.title || currentCinemaPost.authorName}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    onLoad={() => triggerRecordView(currentCinemaPost)}
                    className="w-full h-full border-0"
                  />
                ) : currentCinemaPost.mediaType === 'video' && currentCinemaPost.mediaUrl ? (
                  <video
                    ref={cinemaVideoRef}
                    src={currentCinemaPost.mediaUrl}
                    poster={currentCinemaPost.mediaPosterUrl}
                    controls
                    playsInline
                    onPlay={() => triggerRecordView(currentCinemaPost)}
                    onTimeUpdate={(e) => setCinemaTimeSec(Math.floor(e.currentTarget.currentTime))}
                    style={
                      currentCinemaEditMeta?.filterId
                        ? { filter: CAPCUT_FILTER_CSS[currentCinemaEditMeta.filterId]?.css }
                        : undefined
                    }
                    className="w-full h-full object-contain bg-black"
                  />
                ) : (
                  <div className="relative w-full h-full">
                    {currentCinemaPost.mediaUrl || currentCinemaPost.mediaPosterUrl ? (
                      <img
                        src={currentCinemaPost.mediaUrl || currentCinemaPost.mediaPosterUrl}
                        alt={currentCinemaPost.title || currentCinemaPost.authorName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover opacity-85"
                      />
                    ) : (
                      <div className="w-full h-full bg-[#0B0D10] flex items-center justify-center">
                        <PlaySquare className="w-12 h-12 text-amber-400/60" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-black/20 flex flex-col justify-between p-4">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="px-2.5 py-1 rounded bg-black/75 border border-amber-500/40 font-mono text-amber-300">
                          {currentCinemaMeta?.category || 'Long Episode'} ·{' '}
                          {formatDurationClock(currentCinemaMeta?.durationSec || 900)}
                        </span>
                        <span className="px-2.5 py-1 rounded bg-black/75 text-slate-200 font-mono tabular-nums">
                          {formatViewCount(currentCinemaPost.viewsCount || 0)} views
                        </span>
                      </div>

                      <div className="flex items-center justify-center my-auto">
                        <button
                          type="button"
                          onClick={() => {
                            triggerRecordView(currentCinemaPost);
                            setSimPlaying((p) => !p);
                          }}
                          className="px-5 py-3 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-2 shadow-xl transition-transform active:scale-95"
                        >
                          {simPlaying ? (
                            <Pause className="w-4 h-4 fill-current" />
                          ) : (
                            <Play className="w-4 h-4 fill-current" />
                          )}
                          <span>
                            {simPlaying ? 'Pause Showcase Timeline' : 'Play Showcase Timeline'}
                          </span>
                        </button>
                      </div>

                      {/* Scrubbing Timeline for Long-Form Chapters Showcase */}
                      <div className="space-y-1.5">
                        <input
                          type="range"
                          min={0}
                          max={currentCinemaMeta?.durationSec || 600}
                          value={cinemaTimeSec}
                          onChange={(e) => seekCinemaTo(Number(e.target.value))}
                          aria-label="Scrub video timeline"
                          className="w-full accent-amber-500 cursor-pointer"
                        />
                        <div className="flex items-center justify-between text-[11px] font-mono text-slate-300 tabular-nums">
                          <span>{formatDurationClock(cinemaTimeSec)}</span>
                          <span>{formatDurationClock(currentCinemaMeta?.durationSec || 600)}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Player Top Overlay Controls (Theater Wide + Mini-Player) */}
                <div className="absolute top-3 right-3 flex items-center gap-1.5">
                  {onMinimizeToMiniPlayer && (
                    <button
                      type="button"
                      onClick={() => onMinimizeToMiniPlayer(currentCinemaPost)}
                      title="Minimize to corner Mini-Player while browsing"
                      className="px-2.5 py-1.5 rounded-lg bg-black/75 hover:bg-black border border-white/15 text-[11px] font-medium text-slate-200 flex items-center gap-1"
                    >
                      <PictureInPicture2 className="w-3.5 h-3.5 text-amber-400" />
                      <span className="hidden sm:inline">Mini-Player</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setTheaterWide((prev) => !prev)}
                    title={theaterWide ? 'Default Cinema Layout' : 'Expand Theater Width'}
                    className="p-1.5 rounded-lg bg-black/75 hover:bg-black border border-white/15 text-slate-200"
                  >
                    {theaterWide ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {/* Video Metadata, Creator Bar & Actions */}
              <div className="p-4 sm:p-5 space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-xs text-amber-400 font-medium flex-wrap">
                    <span>{currentCinemaMeta?.category || 'Creator Showcase'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-400 flex items-center gap-1 tabular-nums">
                      <Eye className="w-3.5 h-3.5" />
                      {formatViewCount(currentCinemaPost.viewsCount || 0)} views
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-400">{formatRelativeTime(currentCinemaPost.createdAtMs)}</span>
                    {currentCinemaMeta?.durationSec && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-400 font-mono tabular-nums">
                          {formatDurationClock(currentCinemaMeta.durationSec)}
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-100 leading-snug">
                    {currentCinemaPost.title || currentCinemaPost.body.slice(0, 100)}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {currentCinemaPost.body}
                  </p>
                </div>

                {/* Clickable Chapters Timeline Strip */}
                {currentCinemaMeta?.chapters && currentCinemaMeta.chapters.length > 0 && (
                  <div className="rounded-xl bg-[#0B0D10] border border-[#232833] p-3 space-y-2">
                    <div className="text-[11px] font-semibold text-amber-300 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Video Chapters ({currentCinemaMeta.chapters.length}) — Tap to jump</span>
                    </div>
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {currentCinemaMeta.chapters.map((ch, idx) => {
                        const nextChapter = currentCinemaMeta.chapters?.[idx + 1];
                        const isActiveChapter =
                          cinemaTimeSec >= ch.timeSec &&
                          (!nextChapter || cinemaTimeSec < nextChapter.timeSec);
                        return (
                          <button
                            key={`${ch.timeSec}_${ch.label}`}
                            type="button"
                            onClick={() => seekCinemaTo(ch.timeSec)}
                            className={`px-3 py-1.5 rounded-lg border text-xs flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
                              isActiveChapter
                                ? 'bg-amber-500/20 border-amber-500/60 text-amber-200 font-semibold'
                                : 'bg-[#13161B] border-[#232833] text-slate-300 hover:border-amber-500/40'
                            }`}
                          >
                            <span className="font-mono text-amber-400 tabular-nums">
                              {formatDurationClock(ch.timeSec)}
                            </span>
                            <span>{ch.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Action Row: Like, Duet / Remix, Share, Bookmark + Quick Reactions */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#232833]">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => onToggleLike(currentCinemaPost)}
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 tabular-nums ${
                        likedIds[currentCinemaPost.id]
                          ? 'bg-rose-500/15 border-rose-500/45 text-rose-300'
                          : 'bg-[#0B0D10] border-[#232833] text-slate-300 hover:text-white'
                      }`}
                    >
                      <Heart
                        className={`w-3.5 h-3.5 ${likedIds[currentCinemaPost.id] ? 'fill-current' : ''}`}
                      />
                      <span>
                        {currentCinemaPost.likesCount +
                          (currentCinemaPost.id.startsWith('seed_') && likedIds[currentCinemaPost.id]
                            ? 1
                            : 0)}
                      </span>
                    </button>

                    {onOpenDuet && (
                      <button
                        type="button"
                        onClick={() => onOpenDuet(currentCinemaPost)}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-semibold flex items-center gap-1.5 shadow-sm"
                      >
                        <Columns className="w-3.5 h-3.5" />
                        <span>Duet / Remix</span>
                      </button>
                    )}

                    {onBoostCreator && (
                      <button
                        type="button"
                        onClick={() => onBoostCreator(currentCinemaPost)}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-300 text-xs font-semibold flex items-center gap-1.5 shadow-md"
                        title="Send M-Pesa Creator Boost Tip"
                      >
                        <Zap className="w-3.5 h-3.5 fill-current text-amber-400 animate-pulse" />
                        <span>⚡ Boost Creator</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenShare(currentCinemaPost)}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-300 flex items-center gap-1.5"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Share</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleBookmark(currentCinemaPost.id)}
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 ${
                        bookmarkedIds[currentCinemaPost.id]
                          ? 'bg-amber-500/15 border-amber-500/45 text-amber-300'
                          : 'bg-[#0B0D10] border-[#232833] text-slate-300 hover:text-white'
                      }`}
                    >
                      <Bookmark
                        className={`w-3.5 h-3.5 ${bookmarkedIds[currentCinemaPost.id] ? 'fill-current' : ''}`}
                      />
                      <span>{bookmarkedIds[currentCinemaPost.id] ? 'Saved' : 'Save'}</span>
                    </button>
                  </div>

                  {onToggleEmojiReaction && (
                    <div className="flex items-center gap-1 flex-wrap">
                      {QUICK_REACTION_EMOJIS.slice(0, 5).map((em) => {
                        const list = currentCinemaPost.emojiReactions?.[em] || [];
                        const reacted = Boolean(user?.uid && list.includes(user.uid));
                        return (
                          <button
                            key={em}
                            type="button"
                            onClick={() => onToggleEmojiReaction(currentCinemaPost, em)}
                            className={`px-2 py-1 rounded-lg border text-xs flex items-center gap-1 ${
                              reacted
                                ? 'bg-amber-500/20 border-amber-400 text-amber-200 font-semibold'
                                : 'bg-[#0B0D10] border-[#232833] text-slate-300 hover:bg-[#1B2028]'
                            }`}
                          >
                            <span>{em}</span>
                            {list.length > 0 && <span className="font-mono text-[10px]">{list.length}</span>}
                          </button>
                        );
                      })}
                      <SoundDeckEmojiPicker
                        compact
                        align="right"
                        direction="up"
                        onSelectEmoji={(em) => onToggleEmojiReaction(currentCinemaPost, em)}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Interactive Timestamped Discussion Section */}
            <div className="rounded-xl border border-[#232833] bg-[#13161B] p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                  <MessageCircle className="w-4 h-4 text-amber-400" />
                  <span>Timestamped Comments ({displayedTargetComments.length})</span>
                </h4>
                <button
                  type="button"
                  onClick={() =>
                    setCommentDraft((prev) =>
                      prev
                        ? `${formatDurationClock(cinemaTimeSec)} ${prev}`
                        : `${formatDurationClock(cinemaTimeSec)} `
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-amber-500/35 text-[11px] font-mono text-amber-300"
                >
                  + Insert {formatDurationClock(cinemaTimeSec)}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <SoundDeckEmojiPicker
                  compact
                  align="left"
                  direction="up"
                  buttonLabel="Insert emoji in comment"
                  onSelectEmoji={(em) => setCommentDraft((prev) => `${prev}${em}`)}
                />
                <input
                  type="text"
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handlePostComment(currentCinemaPost);
                  }}
                  maxLength={600}
                  placeholder={`Comment at ${formatDurationClock(cinemaTimeSec)} or share feedback...`}
                  className="flex-1 px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  disabled={postingComment || !commentDraft.trim()}
                  onClick={() => void handlePostComment(currentCinemaPost)}
                  className="min-h-[36px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 text-xs font-bold flex items-center gap-1"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Post</span>
                </button>
              </div>

              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {displayedTargetComments.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    No comments yet — tap "+ Insert {formatDurationClock(cinemaTimeSec)}" to drop a timestamped note!
                  </p>
                ) : (
                  displayedTargetComments.map((c) => {
                    const isMine = Boolean(user?.uid && c.authorId === user.uid);
                    const tokens = highlightTimestampText(c.text, seekCinemaTo);
                    return (
                      <div
                        key={c.id}
                        className="rounded-lg bg-[#0B0D10] border border-[#232833] px-3 py-2 space-y-1"
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-slate-200">{c.authorName}</span>
                          <div className="flex items-center gap-2 text-slate-500">
                            <span>{formatRelativeTime(c.createdAtMs)}</span>
                            {isMine && !currentCinemaPost.id.startsWith('seed_') && (
                              <button
                                type="button"
                                onClick={() =>
                                  void deleteSoundDeckPostComment(
                                    currentCinemaPost.id,
                                    c.id,
                                    currentCinemaPost.commentsCount
                                  )
                                }
                                className="hover:text-rose-400"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="text-xs text-slate-300 leading-relaxed">
                          {tokens.map((tok, i) =>
                            typeof tok === 'string' ? (
                              <span key={i}>{tok}</span>
                            ) : (
                              <button
                                key={tok.key}
                                type="button"
                                onClick={() => seekCinemaTo(tok.sec)}
                                className="px-1.5 py-0.5 mx-0.5 rounded bg-amber-500/15 text-amber-300 hover:bg-amber-500/30 font-mono text-[11px]"
                              >
                                {tok.label}
                              </button>
                            )
                          )}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Up Next Sidebar */}
          <div className={theaterWide ? 'space-y-3' : 'xl:col-span-4 space-y-3'}>
            <div className="rounded-xl border border-[#232833] bg-[#13161B] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Up Next ({filteredWatchPosts.length})
                </h4>
                <button
                  type="button"
                  onClick={() => setViewMode('reels')}
                  className="text-xs text-amber-400 hover:text-amber-300 font-medium"
                >
                  Switch to Reels →
                </button>
              </div>
              <div className={theaterWide ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3' : 'space-y-2.5'}>
                {filteredWatchPosts.map((item) => {
                  const meta = parseVideoMeta(item.videoMetaJson);
                  const isCurrent = item.id === currentCinemaPost.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSelectedWatchId(item.id);
                        setCinemaTimeSec(0);
                      }}
                      className={`w-full text-left rounded-xl border p-2 flex gap-3 transition-colors ${
                        isCurrent
                          ? 'bg-amber-500/15 border-amber-500/50'
                          : 'bg-[#0B0D10] border-[#232833] hover:border-slate-600'
                      }`}
                    >
                      <div className="relative w-28 aspect-video rounded-lg overflow-hidden bg-black shrink-0">
                        {item.mediaPosterUrl || (item.mediaType === 'image' && item.mediaUrl) ? (
                          <img
                            src={item.mediaPosterUrl || item.mediaUrl}
                            alt={item.title || item.authorName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Video className="w-5 h-5 text-amber-400/60" />
                          </div>
                        )}
                        {meta?.durationSec && (
                          <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/80 text-[10px] font-mono text-white tabular-nums">
                            {formatDurationClock(meta.durationSec)}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-xs font-semibold text-slate-100 line-clamp-2 leading-snug">
                          {item.title || item.body}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {item.authorName}
                        </div>
                        <div className="text-[10px] text-slate-500 tabular-nums">
                          {meta?.kind === 'long' ? 'Long Video' : meta?.kind === 'duet' ? 'Duet' : 'Reel'} ·{' '}
                          {formatViewCount(item.viewsCount || 0)} views
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODE 2: INSTAGRAM / FACEBOOK CONTINUOUS VERTICAL SNAP-SCROLLING REELS FLOW */}
      {viewMode === 'reels' && (
        <div className="rounded-xl border border-[#232833] bg-[#0B0D10] p-3 sm:p-5 flex flex-col items-center gap-3">
          {shortReelsList.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Video className="w-10 h-10 text-slate-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-200">No short reels in this category yet</p>
              {onOpenRecorder && (
                <button
                  type="button"
                  onClick={() => onOpenRecorder('short_9_16')}
                  className="px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold"
                >
                  Record First 9:16 Reel
                </button>
              )}
            </div>
          ) : (
            <div className="w-full max-w-[540px] flex items-center justify-center gap-3 sm:gap-4">
              {/* Vertical Scrollable Snap Viewport (Mouse wheel, touch swipe, or arrow controls) */}
              <div
                ref={reelsContainerRef}
                className="flex-1 max-w-[430px] h-[75vh] min-h-[520px] max-h-[820px] overflow-y-scroll snap-y snap-mandatory scroll-smooth no-scrollbar rounded-2xl border border-[#232833] bg-black shadow-2xl"
              >
                {shortReelsList.map((reel, idx) => {
                  let reelEditMeta: CapCutEditMetadata | null = null;
                  if (reel.editMetaJson) {
                    try {
                      reelEditMeta = JSON.parse(reel.editMetaJson) as CapCutEditMetadata;
                    } catch {
                      reelEditMeta = null;
                    }
                  }
                  const isPaused = Boolean(pausedReelIds[reel.id]);
                  const showHeartBurst = doubleTapHeartId === reel.id;
                  const proFilterParts: string[] = [];
                  if (reelEditMeta?.filterId && CAPCUT_FILTER_CSS[reelEditMeta.filterId]?.css !== 'none') {
                    proFilterParts.push(CAPCUT_FILTER_CSS[reelEditMeta.filterId].css);
                  }
                  if (typeof reelEditMeta?.brightness === 'number' && reelEditMeta.brightness !== 100) {
                    proFilterParts.push(`brightness(${reelEditMeta.brightness}%)`);
                  }
                  if (typeof reelEditMeta?.contrast === 'number' && reelEditMeta.contrast !== 100) {
                    proFilterParts.push(`contrast(${reelEditMeta.contrast}%)`);
                  }
                  if (typeof reelEditMeta?.saturation === 'number' && reelEditMeta.saturation !== 100) {
                    proFilterParts.push(`saturate(${reelEditMeta.saturation}%)`);
                  }
                  if (typeof reelEditMeta?.hueRotate === 'number' && reelEditMeta.hueRotate !== 0) {
                    proFilterParts.push(`hue-rotate(${reelEditMeta.hueRotate}deg)`);
                  }
                  if (typeof reelEditMeta?.grayscale === 'number' && reelEditMeta.grayscale > 0) {
                    proFilterParts.push(`grayscale(${reelEditMeta.grayscale}%)`);
                  }
                  if (typeof reelEditMeta?.sepia === 'number' && reelEditMeta.sepia > 0) {
                    proFilterParts.push(`sepia(${reelEditMeta.sepia}%)`);
                  }
                  const computedFilter = proFilterParts.length > 0 ? proFilterParts.join(' ') : undefined;

                  return (
                    <div
                      key={reel.id}
                      ref={(el) => {
                        reelSlideRefs.current[idx] = el;
                      }}
                      data-reel-index={idx}
                      onDoubleClick={() => {
                        if (!likedIds[reel.id]) {
                          onToggleLike(reel);
                        }
                        setDoubleTapHeartId(reel.id);
                        window.setTimeout(() => {
                          setDoubleTapHeartId((curr) => (curr === reel.id ? null : curr));
                        }, 650);
                      }}
                      onClick={() => {
                        if (reel.mediaType !== 'video' || !reel.mediaUrl) return;
                        const vid = reelVideoRefs.current[reel.id];
                        if (!vid) return;
                        if (vid.paused) {
                          setPausedReelIds((p) => ({ ...p, [reel.id]: false }));
                          void vid.play().catch(() => {});
                        } else {
                          setPausedReelIds((p) => ({ ...p, [reel.id]: true }));
                          vid.pause();
                        }
                      }}
                      className="relative w-full h-full snap-start snap-always bg-black overflow-hidden select-none cursor-pointer"
                    >
                      {reel.mediaType === 'video' && reel.mediaUrl ? (
                        <video
                          ref={(el) => {
                            reelVideoRefs.current[reel.id] = el;
                            if (el && reelEditMeta?.playbackSpeed) {
                              el.playbackRate = reelEditMeta.playbackSpeed;
                            }
                          }}
                          src={reel.mediaUrl}
                          poster={reel.mediaPosterUrl}
                          loop
                          muted={reelsMuted}
                          playsInline
                          preload="auto"
                          onPlay={() => triggerRecordView(reel)}
                          style={computedFilter ? { filter: computedFilter } : undefined}
                          className="w-full h-full object-cover"
                        />
                      ) : reel.mediaPosterUrl || reel.mediaUrl ? (
                        <img
                          src={reel.mediaPosterUrl || reel.mediaUrl}
                          alt={reel.title || reel.authorName}
                          referrerPolicy="no-referrer"
                          style={computedFilter ? { filter: computedFilter } : undefined}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-[#13161B] via-[#1B2028] to-[#0B0D10] flex flex-col items-center justify-center p-6 text-center gap-3">
                          <Video className="w-12 h-12 text-amber-400/70" />
                          <p className="text-sm font-semibold text-slate-100">
                            {reel.title || 'SoundDeck Reel'}
                          </p>
                          <p className="text-xs text-slate-400 line-clamp-3">{reel.body}</p>
                        </div>
                      )}

                      {/* Film Grain Overlay if edited with CapCut Pro Grade */}
                      {(reelEditMeta?.filmGrain || 0) > 0 && (
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 pointer-events-none mix-blend-overlay"
                          style={{
                            opacity: Math.min(0.6, ((reelEditMeta?.filmGrain || 0) / 100) * 0.65),
                            backgroundImage:
                              'radial-gradient(rgba(255,255,255,0.35) 1px, transparent 0), radial-gradient(rgba(0,0,0,0.4) 1px, transparent 0)',
                            backgroundSize: '3px 3px, 4px 4px',
                            backgroundPosition: '0 0, 1.5px 1.5px',
                          }}
                        />
                      )}

                      {/* Vignette & Legibility Scrim */}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-black/45 pointer-events-none" />

                      {/* CapCut Overlay Text if attached */}
                      {reelEditMeta?.overlayText && (
                        <div
                          className={`absolute inset-x-6 pointer-events-none flex justify-center z-10 ${
                            reelEditMeta.textPosition === 'top'
                              ? 'top-16'
                              : reelEditMeta.textPosition === 'center'
                              ? 'top-1/2 -translate-y-1/2'
                              : 'bottom-28'
                          }`}
                        >
                          <span
                            style={{ color: reelEditMeta.textColor || '#FFFFFF' }}
                            className={`px-3 py-1 rounded-lg text-sm font-bold text-center ${
                              reelEditMeta.textBackdrop ? 'bg-black/75 backdrop-blur-sm' : ''
                            }`}
                          >
                            {reelEditMeta.overlayText}
                          </span>
                        </div>
                      )}

                      {/* Double-Tap Heart Burst / Pause Center Indicator */}
                      {showHeartBurst && (
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
                          <div className="p-5 rounded-full bg-black/50 backdrop-blur-sm animate-bounce">
                            <Heart className="w-14 h-14 text-rose-500 fill-rose-500" />
                          </div>
                        </div>
                      )}
                      {isPaused && reel.mediaType === 'video' && !showHeartBurst && (
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
                          <div className="w-14 h-14 rounded-full bg-black/60 backdrop-blur-sm flex items-center justify-center text-white">
                            <Play className="w-6 h-6 fill-current ml-0.5" />
                          </div>
                        </div>
                      )}

                      {/* Top Reels Header Controls */}
                      <div
                        className="absolute inset-x-0 top-0 z-10 p-3.5 flex items-center justify-between gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center gap-2">
                          <span className="px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-sm text-[11px] font-mono text-amber-300 border border-amber-500/35 tabular-nums">
                            Reel {idx + 1} / {shortReelsList.length}
                          </span>
                          <button
                            type="button"
                            onClick={() => setReelsMuted((m) => !m)}
                            aria-label={reelsMuted ? 'Unmute reels audio' : 'Mute reels audio'}
                            className="w-8 h-8 rounded-full bg-black/65 backdrop-blur-sm text-white hover:bg-black/85 flex items-center justify-center"
                          >
                            {reelsMuted ? (
                              <VolumeX className="w-4 h-4 text-rose-300" />
                            ) : (
                              <Volume2 className="w-4 h-4 text-amber-300" />
                            )}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedWatchId(reel.id);
                            setViewMode('cinema');
                          }}
                          className="px-2.5 py-1 rounded-full bg-black/70 backdrop-blur-sm text-[11px] font-semibold text-white hover:bg-amber-500 hover:text-slate-950 transition-colors"
                        >
                          Open in Cinema
                        </button>
                      </div>

                      {/* Right Vertical Action Rail (Instagram/Facebook Reels Style) */}
                      <div
                        className="absolute right-3 bottom-20 z-10 flex flex-col items-center gap-3.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onToggleLike(reel);
                            setInteractionProfile(
                              recordPostInteraction(reel.id, reel.authorHandle, reel.hashtags, 'like')
                            );
                          }}
                          className={`flex flex-col items-center gap-0.5 text-[11px] font-semibold drop-shadow ${
                            likedIds[reel.id] ? 'text-rose-400' : 'text-white'
                          }`}
                        >
                          <div className="w-11 h-11 rounded-full bg-black/60 backdrop-blur-sm border border-white/15 flex items-center justify-center hover:scale-105 transition-transform">
                            <Heart className={`w-5 h-5 ${likedIds[reel.id] ? 'fill-current' : ''}`} />
                          </div>
                          <span className="tabular-nums">{reel.likesCount}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setActiveCommentPost(reel)}
                          className="flex flex-col items-center gap-0.5 text-[11px] font-semibold text-white drop-shadow"
                        >
                          <div className="w-11 h-11 rounded-full bg-black/60 backdrop-blur-sm border border-white/15 flex items-center justify-center hover:scale-105 transition-transform">
                            <MessageCircle className="w-5 h-5" />
                          </div>
                          <span className="tabular-nums">{reel.commentsCount}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onToggleBookmark(reel.id)}
                          className={`flex flex-col items-center gap-0.5 text-[11px] font-semibold drop-shadow ${
                            bookmarkedIds[reel.id] ? 'text-amber-400' : 'text-white'
                          }`}
                        >
                          <div className="w-11 h-11 rounded-full bg-black/60 backdrop-blur-sm border border-white/15 flex items-center justify-center hover:scale-105 transition-transform">
                            <Bookmark className={`w-5 h-5 ${bookmarkedIds[reel.id] ? 'fill-current' : ''}`} />
                          </div>
                          <span>Save</span>
                        </button>

                        {onOpenDuet && (
                          <button
                            type="button"
                            onClick={() => onOpenDuet(reel)}
                            title="Duet / Remix"
                            className="flex flex-col items-center gap-0.5 text-[11px] font-bold text-amber-300 drop-shadow"
                          >
                            <div className="w-11 h-11 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center hover:bg-amber-400 transition-colors">
                              <Columns className="w-5 h-5" />
                            </div>
                            <span>Duet</span>
                          </button>
                        )}

                        {onBoostCreator && (
                          <button
                            type="button"
                            onClick={() => onBoostCreator(reel)}
                            title="Send M-Pesa Creator Boost Tip"
                            className="flex flex-col items-center gap-0.5 text-[11px] font-bold text-amber-300 drop-shadow"
                          >
                            <div className="w-11 h-11 rounded-full bg-amber-500/25 border border-amber-500/60 flex items-center justify-center hover:bg-amber-500/40 transition-colors">
                              <Zap className="w-5 h-5 fill-current text-amber-400" />
                            </div>
                            <span>Boost</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => onOpenShare(reel)}
                          aria-label="Share reel"
                          className="w-11 h-11 rounded-full bg-black/60 backdrop-blur-sm border border-white/15 flex items-center justify-center text-white hover:scale-105 transition-transform"
                        >
                          <Share2 className="w-5 h-5" />
                        </button>
                      </div>

                      {/* Bottom Creator & Caption Overlay */}
                      <div
                        className="absolute inset-x-0 bottom-0 p-4 pr-16 z-10 space-y-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-full border border-white/40 bg-[#13161B] overflow-hidden flex items-center justify-center text-xs font-bold text-amber-300 shrink-0">
                            {reel.authorAvatar ? (
                              <img
                                src={reel.authorAvatar}
                                alt={reel.authorName}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              reel.authorName.slice(0, 1).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              {reel.authorName}{' '}
                              <span className="text-slate-300 font-normal">{reel.authorHandle}</span>
                            </div>
                          </div>
                        </div>
                        {reel.title && (
                          <div className="text-xs font-semibold text-amber-300 line-clamp-1">
                            {reel.title}
                          </div>
                        )}
                        <p className="emoji-native text-xs text-slate-100 line-clamp-2 leading-relaxed">
                          {reel.body}
                        </p>
                        {reel.trackTitle && (
                          <div className="text-[11px] font-mono text-emerald-300 truncate">
                            ♪ {reel.trackTitle} {reel.bpm ? `· ${reel.bpm} BPM` : ''}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Up / Down Quick Jump Controls + Progress Dots */}
              <div className="hidden sm:flex flex-col items-center gap-3 shrink-0">
                <button
                  type="button"
                  disabled={activeReelIndex === 0}
                  onClick={() => scrollToReelIndex(activeReelIndex - 1)}
                  aria-label="Previous reel"
                  className="w-10 h-10 rounded-full bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] disabled:opacity-35 flex items-center justify-center text-slate-200 transition-colors"
                >
                  <ChevronUp className="w-5 h-5" />
                </button>

                <div className="flex flex-col items-center gap-1.5 max-h-48 overflow-y-auto py-1">
                  {shortReelsList.slice(0, 14).map((r, i) => (
                    <button
                      key={`dot_${r.id}`}
                      type="button"
                      onClick={() => scrollToReelIndex(i)}
                      aria-label={`Jump to reel ${i + 1}`}
                      className={`w-2 rounded-full transition-all ${
                        i === activeReelIndex
                          ? 'h-5 bg-amber-400'
                          : 'h-2 bg-[#2C3342] hover:bg-slate-500'
                      }`}
                    />
                  ))}
                </div>

                <button
                  type="button"
                  disabled={activeReelIndex >= shortReelsList.length - 1}
                  onClick={() => scrollToReelIndex(activeReelIndex + 1)}
                  aria-label="Next reel"
                  className="w-10 h-10 rounded-full bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] disabled:opacity-35 flex items-center justify-center text-slate-200 transition-colors"
                >
                  <ChevronDown className="w-5 h-5" />
                </button>
                <span className="text-[10px] text-slate-500 text-center leading-tight">
                  Scroll / Swipe
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODE 3: BROWSE ALL VIDEOS & REELS GRID */}
      {viewMode === 'grid' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredWatchPosts.map((post) => {
            const meta = parseVideoMeta(post.videoMetaJson);
            return (
              <div
                key={post.id}
                className="rounded-xl border border-[#232833] bg-[#13161B] overflow-hidden flex flex-col justify-between group hover:border-amber-500/50 transition-all"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedWatchId(post.id);
                    setViewMode(post.postFormat === 'reel' && meta?.kind !== 'long' ? 'reels' : 'cinema');
                  }}
                  className="relative aspect-video bg-black overflow-hidden text-left w-full"
                >
                  {post.mediaPosterUrl || post.mediaUrl ? (
                    <img
                      src={post.mediaPosterUrl || post.mediaUrl}
                      alt={post.title || post.authorName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Video className="w-10 h-10 text-amber-400/50" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/25" />
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 text-[10px] font-mono text-amber-300 border border-amber-500/35">
                    {meta?.kind === 'long'
                      ? 'LONG VIDEO'
                      : meta?.kind === 'duet'
                      ? 'DUET REMIX'
                      : post.postFormat.toUpperCase()}
                  </span>
                  {meta?.durationSec && (
                    <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-[11px] font-mono text-white tabular-nums">
                      {formatDurationClock(meta.durationSec)}
                    </span>
                  )}
                </button>

                <div className="p-3.5 space-y-2 flex-1 flex flex-col justify-between">
                  <div className="space-y-1">
                    <h4 className="text-xs font-bold text-slate-100 line-clamp-2 leading-snug">
                      {post.title || post.body}
                    </h4>
                    <div className="text-[11px] text-slate-400">
                      {post.authorName} · {formatViewCount(post.viewsCount || 0)} views ·{' '}
                      {formatRelativeTime(post.createdAtMs)}
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#232833] text-xs">
                    <button
                      type="button"
                      onClick={() => onToggleLike(post)}
                      className={`flex items-center gap-1 ${
                        likedIds[post.id] ? 'text-rose-400 font-semibold' : 'text-slate-300'
                      }`}
                    >
                      <Heart className={`w-3.5 h-3.5 ${likedIds[post.id] ? 'fill-current' : ''}`} />
                      <span>{post.likesCount}</span>
                    </button>
                    {onOpenDuet && (
                      <button
                        type="button"
                        onClick={() => onOpenDuet(post)}
                        className="text-amber-300 hover:text-amber-200 flex items-center gap-1 font-medium"
                      >
                        <Columns className="w-3.5 h-3.5" />
                        <span>Duet</span>
                      </button>
                    )}
                    {onBoostCreator && (
                      <button
                        type="button"
                        onClick={() => onBoostCreator(post)}
                        title="Send M-Pesa Creator Boost Tip"
                        className="text-amber-400 hover:text-amber-300 flex items-center gap-1 font-semibold"
                      >
                        <Zap className="w-3.5 h-3.5 fill-current animate-pulse" />
                        <span>Boost</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveCommentPost(post)}
                      className="text-slate-300 hover:text-white flex items-center gap-1"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>{post.commentsCount}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* REEL / VIDEO COMMENTS MODAL */}
      {activeCommentPost && viewMode !== 'cinema' && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#13161B] border border-[#232833] p-5 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-[#232833] pb-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-100 truncate">
                  Comments · {activeCommentPost.authorName}
                </h3>
                <p className="text-[11px] text-slate-400 truncate">{activeCommentPost.body}</p>
              </div>
              <button
                type="button"
                onClick={() => setActiveCommentPost(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#1B2028]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {displayedTargetComments.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  No comments yet — drop the first reaction or comment!
                </p>
              ) : (
                displayedTargetComments.map((c) => {
                  const isMine = Boolean(user?.uid && c.authorId === user.uid);
                  return (
                    <div
                      key={c.id}
                      className="rounded-lg bg-[#0B0D10] border border-[#232833] px-3 py-2 space-y-1"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-slate-200">{c.authorName}</span>
                        <div className="flex items-center gap-2 text-slate-500">
                          <span>{formatRelativeTime(c.createdAtMs)}</span>
                          {isMine && !activeCommentPost.id.startsWith('seed_') && (
                            <button
                              type="button"
                              onClick={() =>
                                void deleteSoundDeckPostComment(
                                  activeCommentPost.id,
                                  c.id,
                                  activeCommentPost.commentsCount
                                )
                              }
                              className="hover:text-rose-400"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-slate-300">{c.text}</p>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-[#232833]">
              <SoundDeckEmojiPicker
                compact
                align="left"
                direction="up"
                buttonLabel="Insert emoji in comment"
                onSelectEmoji={(em) => setCommentDraft((prev) => `${prev}${em}`)}
              />
              <input
                type="text"
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handlePostComment(activeCommentPost);
                }}
                maxLength={600}
                placeholder="Comment on this video..."
                className="flex-1 px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              />
              <button
                type="button"
                disabled={postingComment || !commentDraft.trim()}
                onClick={() => void handlePostComment(activeCommentPost)}
                className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 text-xs font-semibold flex items-center gap-1"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LONG VIDEO / REEL / YOUTUBE UPLOAD MODAL */}
      {uploadVideoModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Publish Long Video or Short Reel"
        >
          <div className="w-full max-w-xl rounded-2xl bg-[#13161B] border border-[#232833] p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-100">
                Publish Long Video or Short Reel
              </h3>
              <button
                type="button"
                onClick={() => setUploadVideoModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#1B2028]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {uploadError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {uploadError}
              </div>
            )}

            <div className="space-y-3">
              {/* Upload File or Paste YouTube/Video URL */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => videoFileInputRef.current?.click()}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-semibold text-amber-300 flex items-center justify-center gap-2"
                >
                  <Upload className="w-4 h-4" />
                  <span>
                    {selectedVideoFile
                      ? `${selectedVideoFile.name.slice(0, 20)}...`
                      : 'Choose Video File (up to 250 MB)'}
                  </span>
                </button>
                <input
                  type="url"
                  value={externalVideoLink}
                  onChange={(e) => {
                    setExternalVideoLink(e.target.value);
                    if (e.target.value.trim()) setSelectedVideoFile(null);
                  }}
                  placeholder="Or paste YouTube / Vimeo link..."
                  className="px-3 py-2 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>

              {selectedVideoPreviewUrl && !externalVideoLink && (
                <div className="relative aspect-video rounded-xl overflow-hidden bg-black border border-[#232833]">
                  <video src={selectedVideoPreviewUrl} controls className="w-full h-full object-contain" />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 bg-[#0B0D10] p-1 rounded-lg border border-[#232833]">
                  <button
                    type="button"
                    onClick={() => setVideoKindInput('long')}
                    className={`px-3 py-1 rounded text-xs font-semibold ${
                      videoKindInput === 'long' ? 'bg-amber-500 text-slate-950' : 'text-slate-300'
                    }`}
                  >
                    Long Video (16:9)
                  </button>
                  <button
                    type="button"
                    onClick={() => setVideoKindInput('short')}
                    className={`px-3 py-1 rounded text-xs font-semibold ${
                      videoKindInput === 'short' ? 'bg-amber-500 text-slate-950' : 'text-slate-300'
                    }`}
                  >
                    Short Reel (9:16)
                  </button>
                </div>

                <select
                  value={videoCategoryInput}
                  onChange={(e) => setVideoCategoryInput(e.target.value)}
                  className="px-3 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                >
                  {SOCIAL_VIDEO_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

                {detectedDurationSec && (
                  <span className="text-[11px] font-mono text-emerald-400">
                    Duration: {formatDurationClock(detectedDurationSec)}
                  </span>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Video Title
                </label>
                <input
                  type="text"
                  value={videoTitleInput}
                  onChange={(e) => setVideoTitleInput(e.target.value)}
                  maxLength={140}
                  placeholder="e.g. Full Documentary: How Youth Creators Produce From Home"
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-300">
                    Description / Story *
                  </label>
                  <SoundDeckEmojiPicker
                    compact
                    align="right"
                    direction="down"
                    onSelectEmoji={(em) => setVideoCaptionInput((prev) => `${prev}${em}`)}
                  />
                </div>
                <textarea
                  value={videoCaptionInput}
                  onChange={(e) => setVideoCaptionInput(e.target.value)}
                  rows={3}
                  placeholder="Tell viewers globally what they will watch or learn..."
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500 resize-none"
                />
              </div>

              {videoKindInput === 'long' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Chapters (one per line: MM:SS Title)
                  </label>
                  <textarea
                    value={chaptersRawInput}
                    onChange={(e) => setChaptersRawInput(e.target.value)}
                    rows={3}
                    placeholder={'00:00 Intro\n03:45 Behind the Scenes\n12:10 Q&A'}
                    className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] font-mono text-[11px] text-slate-100 focus:outline-none focus:border-amber-500 resize-none"
                  />
                </div>
              )}

              {uploadProgressPct !== null && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-amber-300 font-mono">
                    <span>Uploading video stream...</span>
                    <span>{uploadProgressPct}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#0B0D10] overflow-hidden">
                    <div
                      className="h-full bg-amber-500 transition-all"
                      style={{ width: `${uploadProgressPct}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#232833]">
              <button
                type="button"
                onClick={() => setUploadVideoModalOpen(false)}
                className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-[#1B2028]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={uploadProgressPct !== null || !videoCaptionInput.trim()}
                onClick={() => void handlePublishVideoPost()}
                className="min-h-[40px] px-5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-bold"
              >
                {uploadProgressPct !== null ? 'Uploading...' : 'Publish to Global Watch'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
