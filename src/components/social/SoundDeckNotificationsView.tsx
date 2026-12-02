import { useMemo, useState } from 'react';
import {
  Bell,
  CheckCheck,
  Columns,
  Heart,
  MessageCircle,
  Sparkles,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import type { SoundDeckSocialNotification } from '../../services/sounddeckSocial';
import { formatRelativeTime } from './SoundDeckSocialTypes';

type NotificationCategoryFilter = 'all' | 'follows' | 'comments' | 'mentions' | 'likes';
type NotificationTimeWindow = 'all' | 'today' | 'week' | 'month';

interface SoundDeckNotificationsViewProps {
  currentUserId?: string;
  notifications: SoundDeckSocialNotification[];
  myFollowingSet: Set<string>;
  onMarkRead: (notificationId: string) => void;
  onMarkAllRead: () => void;
  onToggleFollow: (targetId: string, targetName: string) => void;
  onOpenPost?: (postId: string) => void;
  onMessageActor?: (actorId: string, actorName: string) => void;
  onRequireAuth: () => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function getTimeBucket(createdAtMs: number, nowMs: number): 'Today' | 'This Week' | 'This Month' | 'Earlier' {
  const ageMs = Math.max(0, nowMs - createdAtMs);
  if (ageMs < DAY_MS) return 'Today';
  if (ageMs < 7 * DAY_MS) return 'This Week';
  if (ageMs < 30 * DAY_MS) return 'This Month';
  return 'Earlier';
}

function getActionDescription(item: SoundDeckSocialNotification): string {
  switch (item.notifType) {
    case 'follow':
      return 'started following you.';
    case 'comment':
      return item.previewText
        ? `commented: "${item.previewText}"`
        : 'commented on your post.';
    case 'reaction':
      return `reacted ${item.emoji || '🔥'} to your ${item.postTitle ? `"${item.postTitle}"` : 'post'}.`;
    case 'duet':
      return `recorded a Split-Screen Duet Remix with your reel${item.postTitle ? ` "${item.postTitle}"` : ''}.`;
    case 'mention':
      return item.previewText
        ? `mentioned you: "${item.previewText}"`
        : 'mentioned you in a thread.';
    case 'like':
    default:
      return item.postTitle
        ? `liked your post "${item.postTitle}".`
        : 'liked your post.';
  }
}

export function SoundDeckNotificationsView({
  currentUserId,
  notifications,
  myFollowingSet,
  onMarkRead,
  onMarkAllRead,
  onToggleFollow,
  onOpenPost,
  onMessageActor,
  onRequireAuth,
}: SoundDeckNotificationsViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<NotificationCategoryFilter>('all');
  const [timeWindow, setTimeWindow] = useState<NotificationTimeWindow>('all');
  const [referenceNow] = useState(() => Date.now());

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const followCount = useMemo(
    () => notifications.filter((n) => n.notifType === 'follow').length,
    [notifications]
  );

  const commentCount = useMemo(
    () => notifications.filter((n) => n.notifType === 'comment').length,
    [notifications]
  );

  const mentionCount = useMemo(
    () => notifications.filter((n) => n.notifType === 'mention').length,
    [notifications]
  );

  const likeReactionCount = useMemo(
    () =>
      notifications.filter(
        (n) => n.notifType === 'like' || n.notifType === 'reaction' || n.notifType === 'duet'
      ).length,
    [notifications]
  );

  const filtered = useMemo(() => {
    return notifications.filter((n) => {
      if (categoryFilter === 'follows' && n.notifType !== 'follow') return false;
      if (categoryFilter === 'comments' && n.notifType !== 'comment') return false;
      if (categoryFilter === 'mentions' && n.notifType !== 'mention') return false;
      if (
        categoryFilter === 'likes' &&
        n.notifType !== 'like' &&
        n.notifType !== 'reaction' &&
        n.notifType !== 'duet'
      ) {
        return false;
      }

      const ageMs = Math.max(0, referenceNow - n.createdAtMs);
      if (timeWindow === 'today' && ageMs >= DAY_MS) return false;
      if (timeWindow === 'week' && ageMs >= 7 * DAY_MS) return false;
      if (timeWindow === 'month' && ageMs >= 30 * DAY_MS) return false;
      return true;
    });
  }, [notifications, categoryFilter, timeWindow, referenceNow]);

  const groupedBuckets = useMemo(() => {
    const order: ('Today' | 'This Week' | 'This Month' | 'Earlier')[] = [
      'Today',
      'This Week',
      'This Month',
      'Earlier',
    ];
    const buckets: Record<'Today' | 'This Week' | 'This Month' | 'Earlier', SoundDeckSocialNotification[]> = {
      Today: [],
      'This Week': [],
      'This Month': [],
      Earlier: [],
    };
    filtered.forEach((item) => {
      buckets[getTimeBucket(item.createdAtMs, referenceNow)].push(item);
    });
    return order
      .map((label) => ({ label, items: buckets[label] }))
      .filter((group) => group.items.length > 0);
  }, [filtered, referenceNow]);

  const renderBadgeIcon = (item: SoundDeckSocialNotification) => {
    switch (item.notifType) {
      case 'follow':
        return (
          <span className="w-5 h-5 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center border border-[#13161B]">
            <UserPlus className="w-3 h-3" />
          </span>
        );
      case 'comment':
        return (
          <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center border border-[#13161B]">
            <MessageCircle className="w-3 h-3" />
          </span>
        );
      case 'mention':
        return (
          <span className="w-5 h-5 rounded-full bg-cyan-400 text-slate-950 text-[10px] font-bold flex items-center justify-center border border-[#13161B]">
            @
          </span>
        );
      case 'duet':
        return (
          <span className="w-5 h-5 rounded-full bg-sky-500 text-slate-950 flex items-center justify-center border border-[#13161B]">
            <Columns className="w-3 h-3" />
          </span>
        );
      case 'reaction':
        return (
          <span className="emoji-native w-5 h-5 rounded-full bg-[#1B2028] text-xs flex items-center justify-center border border-amber-500/50">
            {item.emoji || '🔥'}
          </span>
        );
      case 'like':
      default:
        return (
          <span className="w-5 h-5 rounded-full bg-rose-500 text-white flex items-center justify-center border border-[#13161B]">
            <Heart className="w-3 h-3 fill-current" />
          </span>
        );
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Card */}
      <div className="rounded-xl border border-[#232833] bg-[#13161B] p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-400" />
              <h3 className="text-base font-bold text-slate-100">
                Notifications &amp; Activity
              </h3>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[11px] font-bold tabular-nums">
                  {unreadCount} new
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              {currentUserId
                ? 'Synced in real time with Firebase across follows, comments, likes, reactions & duets.'
                : 'Sign in with Google to receive live cross-device Firebase activity notifications.'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {!currentUserId && (
              <button
                type="button"
                onClick={onRequireAuth}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
              >
                Sign In to Sync
              </button>
            )}
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-emerald-300 flex items-center gap-1.5 transition-colors"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Mark all read</span>
              </button>
            )}
          </div>
        </div>

        {/* Category Filter Tabs (All, Follows, Comments, Likes & Tags) */}
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#0B0D10] border border-[#232833] overflow-x-auto">
          {(
            [
              { id: 'all', label: `All (${notifications.length})` },
              { id: 'follows', label: `Follows (${followCount})` },
              { id: 'comments', label: `Comments (${commentCount})` },
              { id: 'mentions', label: `Mentions (${mentionCount})` },
              { id: 'likes', label: `Likes & Reactions (${likeReactionCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors tabular-nums ${
                categoryFilter === tab.id
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Instagram-Style Time Window Selector (All, Today, This Week, This Month) */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-mono text-slate-400 mr-1">Timeframe:</span>
            {(
              [
                { id: 'all', label: 'All Activity' },
                { id: 'today', label: 'Today' },
                { id: 'week', label: 'This Week' },
                { id: 'month', label: 'This Month' },
              ] as const
            ).map((win) => (
              <button
                key={win.id}
                type="button"
                onClick={() => setTimeWindow(win.id)}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                  timeWindow === win.id
                    ? 'bg-amber-500/15 border-amber-500/60 text-amber-300'
                    : 'bg-[#0B0D10] border-[#232833] text-slate-400 hover:text-slate-200'
                }`}
              >
                {win.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-slate-500 flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-amber-400" />
            <span>Firebase Realtime Sync</span>
          </span>
        </div>
      </div>

      {/* Grouped Notification List */}
      {groupedBuckets.length === 0 ? (
        <div className="rounded-xl border border-[#232833] bg-[#13161B] p-8 text-center space-y-2">
          <Bell className="w-7 h-7 text-slate-600 mx-auto" />
          <p className="text-sm font-medium text-slate-200">No activity matching this filter</p>
          <p className="text-xs text-slate-400">
            New follows, comments, likes, emoji reactions, and duets will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {groupedBuckets.map((bucket) => (
            <section
              key={bucket.label}
              className="rounded-xl border border-[#232833] bg-[#13161B] overflow-hidden"
            >
              <div className="px-4 py-2.5 bg-[#0F1216] border-b border-[#232833] flex items-center justify-between">
                <h4 className="text-xs font-semibold text-slate-200">{bucket.label}</h4>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {bucket.items.length} {bucket.items.length === 1 ? 'update' : 'updates'}
                </span>
              </div>

              <div className="divide-y divide-[#232833]">
                {bucket.items.map((item) => {
                  const isFollowingBack = myFollowingSet.has(item.actorId);
                  return (
                    <div
                      key={item.id}
                      onClick={() => {
                        if (!item.isRead) onMarkRead(item.id);
                        if (item.postId && onOpenPost) {
                          onOpenPost(item.postId);
                        }
                      }}
                      className={`px-4 py-3 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                        item.isRead
                          ? 'hover:bg-[#181C23]'
                          : 'bg-amber-500/[0.06] hover:bg-amber-500/[0.11]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="relative shrink-0">
                          <div className="w-10 h-10 rounded-full bg-[#0B0D10] border border-[#2C3342] overflow-hidden flex items-center justify-center text-sm font-semibold text-amber-300">
                            {item.actorAvatar ? (
                              <img
                                src={item.actorAvatar}
                                alt={item.actorName}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              item.actorName.slice(0, 1).toUpperCase()
                            )}
                          </div>
                          <div className="absolute -bottom-1 -right-1">
                            {renderBadgeIcon(item)}
                          </div>
                        </div>

                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="emoji-native text-xs text-slate-200 leading-snug">
                            <span className="font-semibold text-slate-100">
                              {item.actorName}
                            </span>{' '}
                            <span className="text-slate-400">{item.actorHandle}</span>{' '}
                            <span>{getActionDescription(item)}</span>
                          </p>
                          <div className="flex items-center gap-2 text-[11px] text-slate-400">
                            <span>{formatRelativeTime(item.createdAtMs)}</span>
                            {!item.isRead && (
                              <span className="inline-flex items-center gap-1 text-amber-400 font-semibold">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                                Unread
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-2 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {item.notifType === 'follow' && !item.actorId.startsWith('seed_') && (
                          <button
                            type="button"
                            onClick={() => onToggleFollow(item.actorId, item.actorName)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                              isFollowingBack
                                ? 'bg-[#1B2028] text-slate-200 border border-[#2C3342]'
                                : 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold'
                            }`}
                          >
                            {isFollowingBack ? (
                              <>
                                <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                                <span>Following</span>
                              </>
                            ) : (
                              <>
                                <UserPlus className="w-3.5 h-3.5" />
                                <span>Follow Back</span>
                              </>
                            )}
                          </button>
                        )}
                        {item.postId && onOpenPost && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!item.isRead) onMarkRead(item.id);
                              onOpenPost(item.postId!);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-amber-300 whitespace-nowrap"
                          >
                            View Post
                          </button>
                        )}
                        {onMessageActor && item.notifType === 'follow' && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!item.isRead) onMarkRead(item.id);
                              onMessageActor(item.actorId, item.actorName);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-300 whitespace-nowrap"
                          >
                            Message
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
