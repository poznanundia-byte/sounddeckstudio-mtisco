import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Heart,
  MessageCircle,
  Repeat2,
  Bookmark,
  Share2,
  Play,
  Pause,
  Trash2,
  CupSoda,
  UserPlus,
  UserCheck,
  Mail,
  CheckCircle2,
  Radio,
  Send,
  CornerDownRight,
  Pin,
  Scissors,
  Columns,
  Eye,
  Clock,
  PlaySquare,
  Zap,
} from 'lucide-react';
import type { SavedMusicProject } from '../../firebase';
import {
  subscribeSoundDeckPostComments,
  addSoundDeckPostComment,
  toggleSoundDeckCommentBestAnswer,
  deleteSoundDeckPostComment,
  voteSoundDeckPoll,
  type SoundDeckSocialPost,
  type SoundDeckSocialComment,
} from '../../services/sounddeckSocial';
import {
  parseVideoMeta,
  formatDurationClock,
  formatViewCount,
} from '../../services/videoStudio';
import { getAudioContext, getStudioMasterNode, renderGrooveBuffer } from '../../audio/studioAudio';
import { SoundDeckCollaborativePlaylist } from './SoundDeckCollaborativePlaylist';
import {
  FORMAT_LABELS,
  SEED_POST_COMMENTS,
  formatRelativeTime,
} from './SoundDeckSocialTypes';
import { QUICK_REACTION_EMOJIS, SoundDeckEmojiPicker } from './SoundDeckEmojiPicker';
import {
  CAPCUT_FILTER_CSS,
  computeProGradeFilterCss,
  type CapCutEditMetadata,
} from './SoundDeckCapCutEditorModal';

interface SoundDeckFeedCardProps {
  post: SoundDeckSocialPost;
  currentUserId?: string;
  currentUserName?: string;
  currentUserAvatar?: string;
  isLiked: boolean;
  isReposted: boolean;
  isBookmarked: boolean;
  isFollowingAuthor: boolean;
  highlighted?: boolean;
  onToggleLike: (post: SoundDeckSocialPost) => void;
  onToggleRepost: (post: SoundDeckSocialPost) => void;
  onToggleEmojiReaction?: (post: SoundDeckSocialPost, emoji: string) => void;
  onOpenShare: (post: SoundDeckSocialPost) => void;
  onToggleBookmark: (postId: string) => void;
  onToggleFollow: (targetId: string, targetName: string) => void;
  onMessageAuthor?: (targetId: string, targetName: string) => void;
  onDeletePost?: (postId: string) => void;
  onSupportCreator?: (recipientName: string) => void;
  onSelectHashtag?: (tag: string) => void;
  onRequireAuth: () => void;
  compactPin?: boolean;
  projects?: SavedMusicProject[];
  onTogglePin?: (postId: string, nextPinned: boolean) => void;
  onOpenCinema?: (post: SoundDeckSocialPost) => void;
  onOpenDuet?: (post: SoundDeckSocialPost) => void;
  onRecordView?: (post: SoundDeckSocialPost) => void;
  onCommentAdded?: (post: SoundDeckSocialPost, commentText: string) => void;
  onBoostCreator?: (post: SoundDeckSocialPost) => void;
}

export function SoundDeckFeedCard({
  post,
  currentUserId,
  currentUserName,
  currentUserAvatar,
  isLiked,
  isReposted,
  isBookmarked,
  isFollowingAuthor,
  highlighted = false,
  onToggleLike,
  onToggleRepost,
  onToggleEmojiReaction,
  onOpenShare,
  onToggleBookmark,
  onToggleFollow,
  onMessageAuthor,
  onDeletePost,
  onSupportCreator,
  onSelectHashtag,
  onRequireAuth,
  compactPin = false,
  projects = [],
  onTogglePin,
  onOpenCinema,
  onOpenDuet,
  onRecordView,
  onCommentAdded,
  onBoostCreator,
}: SoundDeckFeedCardProps) {
  const isSeed = post.id.startsWith('seed_');
  const isOwner = Boolean(currentUserId && post.authorId === currentUserId);

  const editMeta = useMemo<CapCutEditMetadata | null>(() => {
    if (!post.editMetaJson) return null;
    try {
      return JSON.parse(post.editMetaJson) as CapCutEditMetadata;
    } catch {
      return null;
    }
  }, [post.editMetaJson]);

  const videoMeta = useMemo(() => parseVideoMeta(post.videoMetaJson), [post.videoMetaJson]);
  const videoElementRef = useRef<HTMLVideoElement | null>(null);
  const viewRecordedRef = useRef(false);

  const [commentsOpen, setCommentsOpen] = useState(highlighted);
  const [liveComments, setLiveComments] = useState<SoundDeckSocialComment[]>([]);
  const [seedUserComments, setSeedUserComments] = useState<SoundDeckSocialComment[]>([]);
  const [commentInput, setCommentInput] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [commentError, setCommentError] = useState('');
  const [heartBurst, setHeartBurst] = useState(false);
  const [playingAudio, setPlayingAudio] = useState(false);

  const audioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const commentInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!commentsOpen || isSeed || !currentUserId) return;
    const unsub = subscribeSoundDeckPostComments(post.id, setLiveComments);
    return () => unsub();
  }, [commentsOpen, isSeed, post.id, currentUserId]);

  useEffect(() => {
    return () => {
      try {
        audioSourceRef.current?.stop();
      } catch {
        // ignore cleanup stop errors
      }
    };
  }, []);

  const seedBaselineComments = isSeed ? SEED_POST_COMMENTS[post.id] || [] : [];
  const displayedComments = isSeed
    ? [...seedBaselineComments, ...seedUserComments]
    : liveComments;
  const displayCommentsCount = isSeed
    ? seedBaselineComments.length + seedUserComments.length
    : post.commentsCount;
  const displaySharesCount = post.sharesCount || 0;

  const handleToggleAudioPreview = async () => {
    if (playingAudio) {
      try {
        audioSourceRef.current?.stop();
      } catch {
        // ignore stop errors
      }
      audioSourceRef.current = null;
      setPlayingAudio(false);
      return;
    }

    try {
      const ctx = getAudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const style =
        post.bpm && post.bpm >= 128
          ? 'trap'
          : post.bpm && post.bpm >= 120
          ? 'house'
          : 'afro';
      const buffer = await renderGrooveBuffer(style, post.bpm || 112, 8);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(getStudioMasterNode(ctx));
      src.onended = () => {
        setPlayingAudio(false);
        audioSourceRef.current = null;
      };
      audioSourceRef.current = src;
      src.start();
      setPlayingAudio(true);
    } catch {
      setPlayingAudio(false);
    }
  };

  const handleMediaDoubleTapLike = () => {
    if (!isLiked) {
      onToggleLike(post);
    }
    setHeartBurst(true);
    window.setTimeout(() => setHeartBurst(false), 550);
  };

  const handleReplyToComment = (authorName: string) => {
    if (!currentUserId) {
      onRequireAuth();
      return;
    }
    const mention = `@${authorName.replace(/\s+/g, '')} `;
    setCommentsOpen(true);
    setCommentInput((prev) => (prev.startsWith(mention) ? prev : `${mention}${prev}`));
    window.setTimeout(() => commentInputRef.current?.focus(), 20);
  };

  const handleSubmitComment = async () => {
    if (!currentUserId) {
      onRequireAuth();
      return;
    }
    const clean = commentInput.trim();
    if (!clean) return;
    setCommentError('');

    if (isSeed) {
      setSeedUserComments((prev) => [
        ...prev,
        {
          id: `local_${Date.now()}`,
          postId: post.id,
          authorId: currentUserId,
          authorName: currentUserName || 'You',
          authorAvatar: currentUserAvatar,
          text: clean,
          isBestAnswer: false,
          createdAtMs: Date.now(),
        },
      ]);
      setCommentInput('');
      return;
    }

    setPostingComment(true);
    try {
      await addSoundDeckPostComment(post.id, {
        authorId: currentUserId,
        authorName: currentUserName || 'SoundDeck Member',
        authorAvatar: currentUserAvatar,
        text: clean,
        currentCommentsCount: post.commentsCount,
      });
      onCommentAdded?.(post, clean);
      setCommentInput('');
    } catch (err) {
      setCommentError(err instanceof Error ? err.message : 'Could not post comment.');
    } finally {
      setPostingComment(false);
    }
  };

  const handleDeleteComment = async (comment: SoundDeckSocialComment) => {
    if (!currentUserId || comment.authorId !== currentUserId) return;
    if (isSeed) {
      setSeedUserComments((prev) => prev.filter((c) => c.id !== comment.id));
      return;
    }
    try {
      await deleteSoundDeckPostComment(post.id, comment.id, post.commentsCount);
    } catch (err) {
      setCommentError(err instanceof Error ? err.message : 'Could not delete comment.');
    }
  };

  return (
    <article
      className={`rounded-xl border bg-[#13161B] p-4 sm:p-5 space-y-3.5 transition-colors ${
        highlighted
          ? 'border-amber-500/70'
          : post.isPinned
          ? 'border-amber-500/40 bg-[#14171E]'
          : 'border-[#232833] hover:border-[#2F3646]'
      }`}
    >
      {/* Pinned to Profile Badge */}
      {post.isPinned && (
        <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-400">
          <Pin className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
          <span>Pinned to Profile</span>
        </div>
      )}

      {/* Author & Metadata Header (Zero-Pill Discipline) */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-full bg-[#0B0D10] border border-[#2C3342] overflow-hidden flex items-center justify-center text-sm font-semibold text-amber-300 shrink-0">
            {post.authorAvatar ? (
              <img
                src={post.authorAvatar}
                alt={post.authorName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              post.authorName.slice(0, 1).toUpperCase()
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-sm font-semibold text-slate-100 truncate">
                {post.authorName}
              </span>
              <span className="text-xs text-slate-400 truncate">{post.authorHandle}</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-400 flex-wrap">
              <span className="text-amber-400 font-medium">
                {videoMeta?.kind === 'long'
                  ? 'Long Video'
                  : videoMeta?.kind === 'duet'
                  ? 'Duet Remix'
                  : FORMAT_LABELS[post.postFormat]}
              </span>
              {videoMeta?.category && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{videoMeta.category}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{formatRelativeTime(post.createdAtMs)}</span>
              {videoMeta?.durationSec && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-300">
                    {formatDurationClock(videoMeta.durationSec)}
                  </span>
                </>
              )}
              {(post.viewsCount || 0) > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums flex items-center gap-1">
                    <Eye className="w-3 h-3" />
                    {formatViewCount(post.viewsCount)}
                  </span>
                </>
              )}
              {post.bpm && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{post.bpm} BPM</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isOwner && (
            <button
              type="button"
              onClick={() => {
                if (!currentUserId) {
                  onRequireAuth();
                  return;
                }
                onToggleFollow(post.authorId, post.authorName);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                isFollowingAuthor
                  ? 'bg-[#1B2028] text-slate-200 border border-[#2C3342]'
                  : 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold'
              }`}
            >
              {isFollowingAuthor ? (
                <>
                  <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Connected</span>
                </>
              ) : (
                <>
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Connect</span>
                </>
              )}
            </button>
          )}
          {!isOwner && onMessageAuthor && (
            <button
              type="button"
              onClick={() => {
                if (!currentUserId) {
                  onRequireAuth();
                  return;
                }
                onMessageAuthor(post.authorId, post.authorName);
              }}
              title={`Message ${post.authorName}`}
              aria-label={`Message ${post.authorName}`}
              className="p-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-slate-300 transition-colors"
            >
              <Mail className="w-3.5 h-3.5" />
            </button>
          )}
          {isOwner && onTogglePin && (
            <button
              type="button"
              onClick={() => onTogglePin(post.id, !post.isPinned)}
              title={post.isPinned ? 'Unpin post from profile' : 'Pin post to top of profile'}
              aria-label={post.isPinned ? 'Unpin post from profile' : 'Pin post to top of profile'}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap ${
                post.isPinned
                  ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                  : 'bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-slate-300'
              }`}
            >
              <Pin className={`w-3.5 h-3.5 ${post.isPinned ? 'fill-current text-amber-400' : 'text-slate-400'}`} />
              <span className="hidden sm:inline">{post.isPinned ? 'Pinned' : 'Pin'}</span>
            </button>
          )}
          {isOwner && onDeletePost && !isSeed && (
            <button
              type="button"
              onClick={() => onDeletePost(post.id)}
              title="Delete post"
              aria-label="Delete post"
              className="p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-[#1B2028] transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Title & Body */}
      <div className="space-y-2">
        {post.title && (
          <h3
            className={`font-semibold text-slate-100 leading-snug ${
              compactPin ? 'text-sm' : 'text-base sm:text-lg'
            }`}
          >
            {post.title}
          </h3>
        )}
        <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">{post.body}</p>
      </div>

      {/* Interactive Poll Component (X & YouTube style) */}
      {post.postFormat === 'poll' && Array.isArray(post.pollOptions) && post.pollOptions.length > 0 && (
        <div className="space-y-2 pt-1">
          {post.pollOptions.map((optionText, idx) => {
            const isMyVote =
              currentUserId &&
              post.pollVotes &&
              Array.isArray(post.pollVotes[String(idx)]) &&
              post.pollVotes[String(idx)].includes(currentUserId);
            return (
              <button
                key={idx}
                type="button"
                onClick={async () => {
                  if (!currentUserId) {
                    onRequireAuth();
                    return;
                  }
                  await voteSoundDeckPoll(post.id, idx, currentUserId);
                }}
                className={`w-full text-left px-4 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 transition-colors ${
                  isMyVote
                    ? 'bg-amber-500/20 border-amber-500/60 text-amber-300 font-semibold'
                    : 'bg-[#0B0D10] hover:bg-[#1B2028] border-[#232833] text-slate-200'
                }`}
              >
                <span className="truncate">{optionText}</span>
                {isMyVote && (
                  <span className="text-[10px] font-mono text-amber-400 shrink-0">Your vote</span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Media Stage (supports double-tap to Like + CapCut Filters/Overlays) */}
      {videoMeta?.kind === 'long' && post.mediaType === 'image' && (post.mediaUrl || post.mediaPosterUrl) ? (
        <div className="rounded-xl overflow-hidden border border-[#232833] bg-[#0B0D10]">
          <button
            type="button"
            onClick={() => onOpenCinema?.(post)}
            className="relative w-full aspect-video bg-black overflow-hidden group text-left block"
          >
            <img
              src={post.mediaUrl || post.mediaPosterUrl}
              alt={post.title || post.authorName}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-black/20 flex flex-col justify-between p-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="px-2.5 py-1 rounded bg-black/75 border border-amber-500/40 font-mono text-amber-300">
                  {videoMeta.category || 'Cinema Episode'}
                </span>
                {videoMeta.durationSec && (
                  <span className="px-2 py-0.5 rounded bg-black/80 font-mono text-white tabular-nums">
                    {formatDurationClock(videoMeta.durationSec)}
                  </span>
                )}
              </div>
              <div className="flex items-center justify-center my-auto">
                <span className="px-4 py-2 rounded-full bg-amber-500 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-lg group-hover:bg-amber-400 transition-colors">
                  <PlaySquare className="w-4 h-4" />
                  <span>Watch Full Episode in Cinema</span>
                </span>
              </div>
              {videoMeta.chapters && videoMeta.chapters.length > 0 && (
                <div className="text-[11px] text-slate-300 font-mono">
                  {videoMeta.chapters.length} clickable chapters inside Cinema
                </div>
              )}
            </div>
          </button>
        </div>
      ) : (
        post.mediaType === 'image' &&
        post.mediaUrl && (
          <div
            onDoubleClick={handleMediaDoubleTapLike}
            className="relative rounded-xl overflow-hidden border border-[#232833] bg-[#0B0D10] select-none cursor-pointer"
          >
            <img
              src={post.mediaUrl}
              alt={post.title || `${post.authorName} post media`}
              referrerPolicy="no-referrer"
              style={
                editMeta && !post.mediaUrl.startsWith('data:image/')
                  ? {
                      filter: computeProGradeFilterCss({
                        filterId: editMeta.filterId,
                        colorBrightness: editMeta.colorBrightness ?? 100,
                        colorContrast: editMeta.colorContrast ?? 100,
                        colorSaturation: editMeta.colorSaturation ?? 100,
                        hueRotate: editMeta.hueRotate,
                        vibrance: editMeta.vibrance,
                        warmth: editMeta.warmth,
                        grayscale: editMeta.grayscale,
                        sepia: editMeta.sepia,
                      }),
                    }
                  : undefined
              }
              className={`w-full object-cover ${
                post.postFormat === 'reel'
                  ? 'max-h-[420px]'
                  : compactPin
                  ? 'max-h-60'
                  : 'max-h-[360px]'
              }`}
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
            {(editMeta?.filmGrain || 0) > 0 && !post.mediaUrl.startsWith('data:image/') && (
              <div
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none mix-blend-overlay"
                style={{
                  opacity: Math.min(0.6, ((editMeta?.filmGrain || 0) / 100) * 0.65),
                  backgroundImage:
                    'radial-gradient(rgba(255,255,255,0.35) 1px, transparent 0), radial-gradient(rgba(0,0,0,0.4) 1px, transparent 0)',
                  backgroundSize: '3px 3px, 4px 4px',
                  backgroundPosition: '0 0, 1.5px 1.5px',
                }}
              />
            )}
            {editMeta?.stickers?.map((stk) => (
              <span
                key={stk.id}
                style={{ left: `${stk.xPct}%`, top: `${stk.yPct}%` }}
                className="emoji-native absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none px-2 py-0.5 rounded bg-black/70 border border-white/20 text-xs font-bold text-white"
              >
                {stk.content}
              </span>
            ))}
            {editMeta?.overlayText && !post.mediaUrl.startsWith('data:image/') && (
              <div
                className={`absolute inset-x-4 pointer-events-none flex justify-center ${
                  editMeta.textPosition === 'top'
                    ? 'top-3'
                    : editMeta.textPosition === 'center'
                    ? 'top-1/2 -translate-y-1/2'
                    : 'bottom-4'
                }`}
              >
                <span
                  style={{ color: editMeta.textColor || '#FFFFFF' }}
                  className={`emoji-native px-3 py-1 rounded-lg text-sm font-bold ${
                    editMeta.textBackdrop ? 'bg-black/70 backdrop-blur-sm' : ''
                  }`}
                >
                  {editMeta.overlayText}
                </span>
              </div>
            )}
            {editMeta && (
              <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-black/70 border border-amber-500/35 text-[10px] font-mono text-amber-300 flex items-center gap-1">
                <Scissors className="w-2.5 h-2.5" />
                <span>
                  {editMeta.aspectRatio} · {CAPCUT_FILTER_CSS[editMeta.filterId]?.label || 'Pro Grade'}
                </span>
              </div>
            )}
            {heartBurst && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="p-4 rounded-full bg-black/60 backdrop-blur-sm">
                  <Heart className="w-10 h-10 text-rose-400 fill-rose-400" />
                </div>
              </div>
            )}
            {post.postFormat === 'livestream' && (
              <div className="flex items-center justify-between px-3.5 py-2.5 bg-[#0B0D10]/90 border-t border-[#232833]">
                <div className="flex items-center gap-2 text-xs text-slate-200">
                  <Radio className="w-4 h-4 text-rose-400" />
                  <span className="font-medium">Live Studio Stage</span>
                  {post.trackTitle && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-400 truncate">{post.trackTitle}</span>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleToggleAudioPreview();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
                >
                  {playingAudio ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{playingAudio ? 'Pause Stream' : 'Listen Live'}</span>
                </button>
              </div>
            )}
          </div>
        )
      )}

      {post.mediaType === 'video' && (post.mediaUrl || videoMeta?.embedUrl) && (
        <div className="rounded-xl overflow-hidden border border-[#232833] bg-black space-y-0">
          {videoMeta?.kind === 'duet' && videoMeta.duetOfAuthorName ? (
            <div className="grid grid-cols-2 gap-0.5 bg-[#232833]">
              <div className="relative aspect-[4/5] sm:aspect-video bg-black overflow-hidden flex items-center justify-center">
                {videoMeta.duetOfMediaUrl && videoMeta.duetOfMediaType === 'video' ? (
                  <video
                    src={videoMeta.duetOfMediaUrl}
                    controls
                    playsInline
                    className="w-full h-full object-cover"
                  />
                ) : videoMeta.duetOfMediaUrl ? (
                  <img
                    src={videoMeta.duetOfMediaUrl}
                    alt={videoMeta.duetOfTitle || videoMeta.duetOfAuthorName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="p-3 text-center text-xs text-slate-300">
                    {videoMeta.duetOfTitle || 'Original Clip'}
                  </div>
                )}
                <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 text-[10px] text-slate-200">
                  @{videoMeta.duetOfAuthorName}
                </span>
              </div>
              <div className="relative aspect-[4/5] sm:aspect-video bg-black overflow-hidden">
                <video
                  ref={videoElementRef}
                  src={post.mediaUrl}
                  poster={post.mediaPosterUrl}
                  controls
                  playsInline
                  onPlay={() => {
                    if (!viewRecordedRef.current) {
                      viewRecordedRef.current = true;
                      onRecordView?.(post);
                    }
                  }}
                  className="w-full h-full object-cover"
                />
                <span className="absolute top-2 right-2 px-2 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-bold">
                  Duet
                </span>
              </div>
            </div>
          ) : videoMeta?.embedUrl && videoMeta.embedProvider !== 'direct' ? (
            <div className="aspect-video w-full bg-black">
              <iframe
                src={videoMeta.embedUrl}
                title={post.title || post.authorName}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                onLoad={() => {
                  if (!viewRecordedRef.current) {
                    viewRecordedRef.current = true;
                    onRecordView?.(post);
                  }
                }}
                className="w-full h-full border-0"
              />
            </div>
          ) : (
            <div className="relative">
              <video
                ref={(el) => {
                  videoElementRef.current = el;
                  if (el && editMeta?.playbackSpeed) {
                    el.playbackRate = editMeta.playbackSpeed;
                  }
                }}
                src={post.mediaUrl}
                poster={post.mediaPosterUrl}
                controls
                muted={Boolean(editMeta?.muted)}
                playsInline
                onPlay={() => {
                  if (!viewRecordedRef.current) {
                    viewRecordedRef.current = true;
                    onRecordView?.(post);
                  }
                }}
                style={
                  editMeta
                    ? {
                        filter: computeProGradeFilterCss({
                          filterId: editMeta.filterId,
                          colorBrightness: editMeta.colorBrightness ?? 100,
                          colorContrast: editMeta.colorContrast ?? 100,
                          colorSaturation: editMeta.colorSaturation ?? 100,
                          hueRotate: editMeta.hueRotate,
                          vibrance: editMeta.vibrance,
                          warmth: editMeta.warmth,
                          grayscale: editMeta.grayscale,
                          sepia: editMeta.sepia,
                        }),
                      }
                    : undefined
                }
                className={`w-full ${post.postFormat === 'reel' ? 'max-h-[440px]' : 'max-h-[380px]'}`}
              />
              {(editMeta?.filmGrain || 0) > 0 && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 pointer-events-none mix-blend-overlay"
                  style={{
                    opacity: Math.min(0.6, ((editMeta?.filmGrain || 0) / 100) * 0.65),
                    backgroundImage:
                      'radial-gradient(rgba(255,255,255,0.35) 1px, transparent 0), radial-gradient(rgba(0,0,0,0.4) 1px, transparent 0)',
                    backgroundSize: '3px 3px, 4px 4px',
                    backgroundPosition: '0 0, 1.5px 1.5px',
                  }}
                />
              )}
              {editMeta?.stickers?.map((stk) => (
                <span
                  key={stk.id}
                  style={{ left: `${stk.xPct}%`, top: `${stk.yPct}%` }}
                  className="emoji-native absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none px-2 py-0.5 rounded bg-black/70 border border-white/20 text-xs font-bold text-white"
                >
                  {stk.content}
                </span>
              ))}
              {editMeta?.overlayText && (
                <div
                  className={`absolute inset-x-4 pointer-events-none flex justify-center ${
                    editMeta.textPosition === 'top'
                      ? 'top-3'
                      : editMeta.textPosition === 'center'
                      ? 'top-1/2 -translate-y-1/2'
                      : 'bottom-12'
                  }`}
                >
                  <span
                    style={{ color: editMeta.textColor || '#FFFFFF' }}
                    className={`emoji-native px-3 py-1 rounded-lg text-sm font-bold ${
                      editMeta.textBackdrop ? 'bg-black/75 backdrop-blur-sm' : ''
                    }`}
                  >
                    {editMeta.overlayText}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Clickable Chapters Strip inside Feed Video Card */}
          {videoMeta?.chapters && videoMeta.chapters.length > 0 && (
            <div className="bg-[#0B0D10] border-t border-[#232833] px-3 py-2 flex items-center gap-2 overflow-x-auto">
              <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              {videoMeta.chapters.map((ch) => (
                <button
                  key={`${ch.timeSec}_${ch.label}`}
                  type="button"
                  onClick={() => {
                    if (videoElementRef.current) {
                      videoElementRef.current.currentTime = ch.timeSec;
                      void videoElementRef.current.play().catch(() => {});
                    } else {
                      onOpenCinema?.(post);
                    }
                  }}
                  className="px-2 py-1 rounded bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-[11px] text-slate-200 whitespace-nowrap shrink-0 flex items-center gap-1.5"
                >
                  <span className="font-mono text-amber-400">{formatDurationClock(ch.timeSec)}</span>
                  <span>{ch.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {post.mediaType === 'audio' && (
        <div
          onDoubleClick={handleMediaDoubleTapLike}
          className="rounded-xl border border-[#232833] bg-[#0B0D10] overflow-hidden select-none"
        >
          {post.mediaPosterUrl && (
            <div className="relative cursor-pointer">
              <img
                src={post.mediaPosterUrl}
                alt={post.trackTitle || 'Studio reel cover'}
                referrerPolicy="no-referrer"
                className={`w-full object-cover ${post.postFormat === 'reel' ? 'max-h-80' : 'max-h-56'}`}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D10] via-black/25 to-transparent" />
              {heartBurst && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="p-4 rounded-full bg-black/60 backdrop-blur-sm">
                    <Heart className="w-10 h-10 text-rose-400 fill-rose-400" />
                  </div>
                </div>
              )}
            </div>
          )}
          <div className="p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-amber-400">
                {post.postFormat === 'reel' ? 'Short Audio Reel' : 'Studio Track Drop'}
              </div>
              <div className="text-sm font-semibold text-slate-100 truncate">
                {post.trackTitle || post.title || 'Studio Preview'}
              </div>
            </div>
            <button
              type="button"
              onClick={handleToggleAudioPreview}
              className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 shrink-0"
            >
              {playingAudio ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{playingAudio ? 'Stop' : 'Play'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Attached Collaborative Playlist Queue */}
      {post.playlistId && (
        <SoundDeckCollaborativePlaylist
          mode="firestore"
          compact
          title={post.playlistTitle || post.title || 'Collaborative Playlist'}
          playlistId={post.playlistId}
          currentUserId={currentUserId}
          currentUserName={currentUserName || 'SoundDeck Member'}
          voterIdentityKey={currentUserId || 'guest'}
          projects={projects}
          onRequireAuth={onRequireAuth}
        />
      )}

      {/* Hashtags as clean clickable typography */}
      {post.hashtags.length > 0 && (
        <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-xs text-slate-400">
          {post.hashtags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => onSelectHashtag?.(tag)}
              className="hover:text-amber-300 transition-colors"
            >
              #{tag}
            </button>
          ))}
        </div>
      )}

      {/* Interactive Quick Emoji Reactions Row */}
      {onToggleEmojiReaction && (
        <div className="flex items-center gap-1.5 flex-wrap pt-1">
          {Array.from(
            new Set([
              ...QUICK_REACTION_EMOJIS.slice(0, 6),
              ...Object.keys(post.emojiReactions || {}),
            ])
          ).map((emoji) => {
            const reactors = post.emojiReactions?.[emoji] || [];
            const active = Boolean(currentUserId && reactors.includes(currentUserId));
            return (
              <button
                key={emoji}
                type="button"
                onClick={() => onToggleEmojiReaction(post, emoji)}
                aria-pressed={active}
                title={`React with ${emoji}`}
                className={`emoji-native px-2 py-1 rounded-lg border text-xs flex items-center gap-1 transition-all active:scale-110 tabular-nums ${
                  active
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-200 font-semibold'
                    : 'bg-[#0B0D10] hover:bg-[#1B2028] border-[#232833] text-slate-300'
                }`}
              >
                <span className="emoji-native">{emoji}</span>
                {reactors.length > 0 && (
                  <span className="text-[11px] font-mono">{reactors.length}</span>
                )}
              </button>
            );
          })}
          <SoundDeckEmojiPicker
            compact
            align="left"
            direction="up"
            buttonLabel="Add reaction emoji"
            onSelectEmoji={(em) => onToggleEmojiReaction(post, em)}
          />
        </div>
      )}

      {/* Primary Social Interaction Bar: Like, Comment, Repost, Share, Bookmark */}
      <div className="pt-2 border-t border-[#232833] flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => onToggleLike(post)}
            aria-pressed={isLiked}
            aria-label={isLiked ? 'Unlike post' : 'Like post'}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors tabular-nums whitespace-nowrap ${
              isLiked
                ? 'text-rose-400 bg-rose-500/10'
                : 'text-slate-400 hover:text-slate-100 hover:bg-[#1B2028]'
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-rose-400' : ''}`} />
            <span>{isLiked ? 'Liked' : 'Like'}</span>
            <span className="text-slate-300/90">
              {post.likesCount + (isSeed && isLiked ? 1 : 0)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setCommentsOpen((prev) => !prev)}
            aria-expanded={commentsOpen}
            aria-label="Toggle comments"
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors tabular-nums whitespace-nowrap ${
              commentsOpen
                ? 'text-amber-300 bg-amber-500/10'
                : 'text-slate-400 hover:text-slate-100 hover:bg-[#1B2028]'
            }`}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>Comment</span>
            <span className="text-slate-300/90">{displayCommentsCount}</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleRepost(post)}
            aria-pressed={isReposted}
            aria-label={isReposted ? 'Undo repost' : 'Repost'}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors tabular-nums whitespace-nowrap ${
              isReposted
                ? 'text-emerald-400 bg-emerald-500/10'
                : 'text-slate-400 hover:text-slate-100 hover:bg-[#1B2028]'
            }`}
          >
            <Repeat2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isReposted ? 'Reposted' : 'Repost'}</span>
            <span className="text-slate-300/90">
              {post.repostsCount + (isSeed && isReposted ? 1 : 0)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onOpenShare(post)}
            aria-label="Share post"
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-100 hover:bg-[#1B2028] flex items-center gap-1.5 transition-colors tabular-nums whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Share</span>
            {displaySharesCount > 0 && (
              <span className="text-slate-300/90">{displaySharesCount}</span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-1">
          {onOpenDuet && (post.mediaType !== 'none' || post.postFormat === 'video' || post.postFormat === 'reel') && (
            <button
              type="button"
              onClick={() => onOpenDuet(post)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-amber-300 hover:bg-[#1B2028] flex items-center gap-1 transition-colors whitespace-nowrap"
              title="Record a Split-Screen Duet or Remix with this post"
            >
              <Columns className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Duet</span>
            </button>
          )}
          {onOpenCinema && (post.mediaType === 'video' || videoMeta?.kind === 'long' || post.postFormat === 'reel') && (
            <button
              type="button"
              onClick={() => onOpenCinema(post)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-amber-300 hover:bg-[#1B2028] flex items-center gap-1 transition-colors whitespace-nowrap"
              title="Open in Watch Cinema Theater"
            >
              <PlaySquare className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Cinema</span>
            </button>
          )}
          {onSupportCreator && (
            <button
              type="button"
              onClick={() => onSupportCreator(post.authorName)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-amber-300 hover:bg-[#1B2028] flex items-center gap-1 transition-colors whitespace-nowrap"
            >
              <CupSoda className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Support</span>
            </button>
          )}
          {onBoostCreator && (
            <button
              type="button"
              onClick={() => onBoostCreator(post)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 flex items-center gap-1 transition-colors whitespace-nowrap shadow-sm"
              title="Send M-Pesa Creator Boost Tip"
            >
              <Zap className="w-3.5 h-3.5 fill-current text-amber-400 animate-pulse" />
              <span className="hidden sm:inline">⚡ Boost</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onToggleBookmark(post.id)}
            aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark post'}
            className={`p-2 rounded-lg transition-colors ${
              isBookmarked
                ? 'text-amber-400 bg-amber-500/10'
                : 'text-slate-400 hover:text-slate-100 hover:bg-[#1B2028]'
            }`}
          >
            <Bookmark className={`w-3.5 h-3.5 ${isBookmarked ? 'fill-amber-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* Expandable Comments & Replies Thread */}
      {commentsOpen && (
        <div className="pt-3 border-t border-[#232833] space-y-3">
          {!currentUserId && !isSeed && (
            <div className="flex items-center justify-between gap-2 text-xs text-slate-400 bg-[#0B0D10] border border-[#232833] rounded-lg px-3 py-2">
              <span>Sign in with Google to view live replies and post a comment.</span>
              <button
                type="button"
                onClick={onRequireAuth}
                className="text-amber-400 hover:text-amber-300 font-medium whitespace-nowrap"
              >
                Sign In
              </button>
            </div>
          )}

          {displayedComments.length > 0 ? (
            <div className="space-y-2">
              {displayedComments.map((c) => {
                const isCommentOwner = Boolean(currentUserId && c.authorId === currentUserId);
                return (
                  <div
                    key={c.id}
                    className="rounded-lg bg-[#0B0D10] border border-[#232833] px-3 py-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-5 h-5 rounded-full bg-[#13161B] border border-[#2C3342] overflow-hidden flex items-center justify-center text-[10px] font-semibold text-amber-300 shrink-0">
                          {c.authorAvatar ? (
                            <img
                              src={c.authorAvatar}
                              alt={c.authorName}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            c.authorName.slice(0, 1).toUpperCase()
                          )}
                        </div>
                        <span className="font-semibold text-slate-200 truncate">{c.authorName}</span>
                        <span className="text-slate-500">·</span>
                        <span className="text-slate-400 shrink-0">
                          {formatRelativeTime(c.createdAtMs)}
                        </span>
                        {c.isBestAnswer && (
                          <>
                            <span className="text-slate-500">·</span>
                            <span className="text-emerald-400 font-medium flex items-center gap-1 shrink-0">
                              <CheckCircle2 className="w-3 h-3" />
                              Best Answer
                            </span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleReplyToComment(c.authorName)}
                          className="text-[11px] text-slate-400 hover:text-amber-300 flex items-center gap-1 whitespace-nowrap"
                        >
                          <CornerDownRight className="w-3 h-3" />
                          <span>Reply</span>
                        </button>

                        {post.postFormat === 'question' && isOwner && !isSeed && (
                          <button
                            type="button"
                            onClick={() =>
                              void toggleSoundDeckCommentBestAnswer(post.id, c.id, !c.isBestAnswer)
                            }
                            className="text-[11px] text-amber-400 hover:text-amber-300 whitespace-nowrap"
                          >
                            {c.isBestAnswer ? 'Unmark Answer' : 'Best Answer'}
                          </button>
                        )}

                        {isCommentOwner && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteComment(c)}
                            aria-label="Delete comment"
                            className="text-slate-500 hover:text-rose-400 transition-colors"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="emoji-native text-xs text-slate-300 leading-relaxed pl-7">{c.text}</p>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              {post.postFormat === 'question'
                ? 'No answers yet — share your studio insight.'
                : 'No comments yet — start the conversation.'}
            </p>
          )}

          {commentError && <p className="text-xs text-rose-400">{commentError}</p>}

          <div className="flex items-center gap-2">
            <SoundDeckEmojiPicker
              compact
              align="left"
              direction="up"
              buttonLabel="Insert emoji in comment"
              onSelectEmoji={(em) => setCommentInput((prev) => `${prev}${em}`)}
            />
            <input
              ref={commentInputRef}
              type="text"
              value={commentInput}
              onChange={(e) => setCommentInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSubmitComment();
              }}
              maxLength={600}
              placeholder={
                post.postFormat === 'question' ? 'Write an answer...' : 'Add a comment...'
              }
              className="emoji-native flex-1 px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60"
            />
            <button
              type="button"
              disabled={postingComment || !commentInput.trim()}
              onClick={handleSubmitComment}
              className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{postingComment ? 'Posting...' : 'Comment'}</span>
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
