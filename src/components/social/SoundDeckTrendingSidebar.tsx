import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Flame,
  Hash,
  MessageSquare,
  Music2,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { SoundDeckSocialMessage, SoundDeckSocialPost } from '../../services/sounddeckSocial';
import type { LiveRoomSummary } from '../../hooks/useWebRtcLiveStream';

export interface AiTrendingTopicItem {
  topic: string;
  hashtag: string;
  category: string;
  momentum: string;
  reason: string;
  mentionsCount: number;
}

export interface AiTrendingGenreItem {
  genre: string;
  momentum: string;
  bpmRange: string;
}

export interface AiDiscussionHighlightItem {
  title: string;
  summary: string;
  channelHint: string;
}

export interface AiSocialTrendingReport {
  snapshotSummary: string;
  trendingTopics: AiTrendingTopicItem[];
  trendingGenres: AiTrendingGenreItem[];
  discussionHighlights: AiDiscussionHighlightItem[];
  modelUsed?: string;
  analyzedAtMs?: number;
}

interface SoundDeckTrendingSidebarProps {
  posts: SoundDeckSocialPost[];
  chatMessages: SoundDeckSocialMessage[];
  liveRooms: LiveRoomSummary[];
  selectedHashtag: string | null;
  localTrendingTags: [string, number][];
  onSelectHashtag: (tag: string | null) => void;
  onOpenChatRoom?: (roomId: string) => void;
}

function getMomentumClass(momentum: string): string {
  const norm = momentum.trim().toLowerCase();
  if (norm === 'surging' || norm === 'hot') return 'text-amber-400';
  if (norm === 'rising') return 'text-emerald-400';
  return 'text-slate-400';
}

export function SoundDeckTrendingSidebar({
  posts,
  chatMessages,
  liveRooms,
  selectedHashtag,
  localTrendingTags,
  onSelectHashtag,
  onOpenChatRoom,
}: SoundDeckTrendingSidebarProps) {
  const [report, setReport] = useState<AiSocialTrendingReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [freeKeyUrl, setFreeKeyUrl] = useState<string | null>(null);

  const lastFingerprintRef = useRef<string>('');
  const abortRef = useRef<AbortController | null>(null);

  const contextFingerprint = useMemo(() => {
    const postKey = posts
      .slice(0, 12)
      .map((p) => `${p.id}:${p.likesCount}:${p.commentsCount}:${p.repostsCount}`)
      .join('|');
    const chatKey = chatMessages
      .slice(-6)
      .map((m) => m.id)
      .join('|');
    const liveKey = liveRooms.map((r) => `${r.roomId}:${r.viewerCount}`).join('|');
    return `${posts.length}__${postKey}__${chatKey}__${liveKey}`;
  }, [posts, chatMessages, liveRooms]);

  const runAiAnalysis = useCallback(
    async (force = false) => {
      if (!force && lastFingerprintRef.current === contextFingerprint && report) {
        return;
      }
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setErrorMsg(null);
      setFreeKeyUrl(null);

      try {
        const res = await fetch('/api/ai/social-trending', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            posts: posts.slice(0, 25).map((p) => ({
              title: p.title,
              body: p.body,
              postFormat: p.postFormat,
              spaceChannel: p.spaceChannel,
              hashtags: p.hashtags,
              trackTitle: p.trackTitle,
              bpm: p.bpm,
              likesCount: p.likesCount,
              commentsCount: p.commentsCount,
              repostsCount: p.repostsCount,
            })),
            chatMessages: chatMessages.slice(-20).map((m) => ({
              roomId: m.roomId,
              text: m.text,
            })),
            liveRooms: liveRooms.slice(0, 8).map((r) => ({
              title: r.title,
              category: r.category,
              viewerCount: r.viewerCount,
            })),
          }),
        });

        const payload = (await res.json()) as Partial<AiSocialTrendingReport> & {
          error?: string;
          freeKeyGuideUrl?: string;
        };

        if (!res.ok) {
          if (payload.freeKeyGuideUrl) {
            setFreeKeyUrl(payload.freeKeyGuideUrl);
          }
          throw new Error(payload.error || 'Could not analyze trending topics right now.');
        }

        setReport({
          snapshotSummary: payload.snapshotSummary || 'Active discussions across SoundDeck Studio.',
          trendingTopics: Array.isArray(payload.trendingTopics) ? payload.trendingTopics : [],
          trendingGenres: Array.isArray(payload.trendingGenres) ? payload.trendingGenres : [],
          discussionHighlights: Array.isArray(payload.discussionHighlights)
            ? payload.discussionHighlights
            : [],
          modelUsed: payload.modelUsed,
          analyzedAtMs: payload.analyzedAtMs || Date.now(),
        });
        lastFingerprintRef.current = contextFingerprint;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setErrorMsg(err instanceof Error ? err.message : 'AI trend analysis unavailable.');
      } finally {
        setLoading(false);
      }
    },
    [chatMessages, contextFingerprint, liveRooms, posts, report]
  );

  // Initial & debounced refresh when community snapshot shifts
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void runAiAnalysis(false);
    }, 450);
    return () => {
      window.clearTimeout(timer);
    };
  }, [contextFingerprint, runAiAnalysis]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  return (
    <div className="rounded-xl border border-[#232833] bg-[#13161B] p-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>AI Trending Pulse</span>
          </h3>
          <p className="text-[11px] text-slate-400">
            Real-time community &amp; genre snapshot
          </p>
        </div>
        <button
          type="button"
          onClick={() => void runAiAnalysis(true)}
          disabled={loading}
          aria-label="Refresh AI trending topics"
          className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] disabled:opacity-50 border border-[#232833] text-[11px] font-medium text-slate-200 flex items-center gap-1.5 shrink-0 transition-colors"
        >
          <RefreshCw className={`w-3 h-3 text-amber-400 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'Analyzing' : 'Refresh'}</span>
        </button>
      </div>

      {/* Loading Skeleton (shown before first report completes) */}
      {loading && !report && !errorMsg && (
        <div className="space-y-3" aria-label="Analyzing community trends">
          <div className="h-10 rounded-lg bg-[#0B0D10] border border-[#232833] animate-pulse" />
          <div className="space-y-2">
            <div className="h-12 rounded-lg bg-[#0B0D10] border border-[#232833] animate-pulse" />
            <div className="h-12 rounded-lg bg-[#0B0D10] border border-[#232833] animate-pulse" />
            <div className="h-12 rounded-lg bg-[#0B0D10] border border-[#232833] animate-pulse" />
          </div>
        </div>
      )}

      {/* Honest AI Error State (no fabricated fallback output) */}
      {errorMsg && (
        <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 space-y-2 text-xs">
          <div className="flex items-start gap-2 text-rose-200">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <div className="font-semibold">AI trend analyzer unavailable</div>
              <p className="text-[11px] text-rose-200/85 leading-relaxed break-words">
                {errorMsg}
              </p>
              {freeKeyUrl && (
                <a
                  href={freeKeyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block text-[11px] font-medium text-amber-300 hover:text-amber-200 underline"
                >
                  Get a free Gemini API key
                </a>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void runAiAnalysis(true)}
            className="w-full min-h-[36px] px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-[11px] font-medium text-slate-200"
          >
            Retry AI Analysis
          </button>
        </div>
      )}

      {/* AI Populated Snapshot */}
      {report && (
        <div className="space-y-4">
          {/* Community Summary */}
          <div className="rounded-lg bg-[#0B0D10] border border-[#232833] p-3 space-y-1.5">
            <p className="text-xs text-slate-200 leading-relaxed">{report.snapshotSummary}</p>
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 tabular-nums">
              <span>{report.modelUsed || 'gemini-4-hydrogen'}</span>
              {report.analyzedAtMs && (
                <span>
                  Updated {new Date(report.analyzedAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </div>
          </div>

          {/* Trending Topics */}
          {report.trendingTopics.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                <span className="flex items-center gap-1">
                  <TrendingUp className="w-3 h-3 text-amber-400" />
                  <span>Trending Topics</span>
                </span>
                {selectedHashtag && (
                  <button
                    type="button"
                    onClick={() => onSelectHashtag(null)}
                    className="text-amber-400 hover:text-amber-300"
                  >
                    Clear #{selectedHashtag}
                  </button>
                )}
              </div>

              <div className="space-y-1.5">
                {report.trendingTopics.map((item, idx) => {
                  const cleanTag = item.hashtag.replace(/^#+/, '').toLowerCase();
                  const isActive = selectedHashtag === cleanTag;
                  return (
                    <button
                      key={`${cleanTag}_${idx}`}
                      type="button"
                      onClick={() => onSelectHashtag(isActive ? null : cleanTag)}
                      className={`w-full px-3 py-2.5 rounded-lg text-left transition-colors border space-y-1 ${
                        isActive
                          ? 'bg-amber-500/15 border-amber-500/45'
                          : 'bg-[#0B0D10] hover:bg-[#1B2028] border-[#232833]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-100 truncate">
                          <span className="font-mono text-slate-500 mr-1.5 tabular-nums">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          {item.topic}
                        </span>
                        <span
                          className={`text-[11px] font-medium shrink-0 flex items-center gap-1 ${getMomentumClass(
                            item.momentum
                          )}`}
                        >
                          {item.momentum.toLowerCase() === 'surging' && (
                            <Flame className="w-3 h-3 shrink-0" />
                          )}
                          <span>{item.momentum}</span>
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 line-clamp-2 leading-snug">
                        {item.reason}
                      </p>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums pt-0.5">
                        <span className="text-amber-400/90 font-medium">#{cleanTag}</span>
                        <span>
                          {item.category} · {item.mentionsCount} signals
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Trending Music Genres & BPMs */}
          {report.trendingGenres.length > 0 && (
            <div className="space-y-2 pt-1 border-t border-[#232833]">
              <div className="text-[11px] font-medium text-slate-400 flex items-center gap-1">
                <Music2 className="w-3 h-3 text-emerald-400" />
                <span>Buzzing Genres &amp; Tempos</span>
              </div>
              <div className="divide-y divide-[#232833] rounded-lg border border-[#232833] bg-[#0B0D10]">
                {report.trendingGenres.map((g, idx) => (
                  <div
                    key={`${g.genre}_${idx}`}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-100 truncate">{g.genre}</div>
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                        {g.bpmRange}
                      </div>
                    </div>
                    <span className={`text-[11px] font-medium shrink-0 ${getMomentumClass(g.momentum)}`}>
                      {g.momentum}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Active Community Discussions */}
          {report.discussionHighlights.length > 0 && (
            <div className="space-y-2 pt-1 border-t border-[#232833]">
              <div className="text-[11px] font-medium text-slate-400 flex items-center gap-1">
                <MessageSquare className="w-3 h-3 text-amber-400" />
                <span>Community Discussions</span>
              </div>
              <div className="space-y-1.5">
                {report.discussionHighlights.map((disc, idx) => (
                  <button
                    key={`${disc.title}_${idx}`}
                    type="button"
                    onClick={() => {
                      if (disc.channelHint && onOpenChatRoom) {
                        onOpenChatRoom(disc.channelHint);
                      }
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] space-y-0.5 transition-colors"
                  >
                    <div className="text-xs font-semibold text-slate-100 truncate">
                      {disc.title}
                    </div>
                    <p className="text-[11px] text-slate-400 line-clamp-2 leading-snug">
                      {disc.summary}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Local Feed Hashtag Index (shown cleanly when AI failed OR as quick extra tags) */}
      {localTrendingTags.length > 0 && errorMsg && (
        <div className="space-y-2 pt-2 border-t border-[#232833]">
          <div className="text-[11px] font-medium text-slate-400 flex items-center gap-1">
            <Hash className="w-3 h-3 text-slate-400" />
            <span>Feed Hashtags (Local Index)</span>
          </div>
          <div className="space-y-1.5">
            {localTrendingTags.slice(0, 6).map(([tag, count]) => (
              <button
                key={tag}
                type="button"
                onClick={() => onSelectHashtag(selectedHashtag === tag ? null : tag)}
                className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between text-xs transition-colors ${
                  selectedHashtag === tag
                    ? 'bg-amber-500/15 text-amber-300 font-semibold border border-amber-500/40'
                    : 'bg-[#0B0D10] hover:bg-[#1B2028] text-slate-300 border border-[#232833]'
                }`}
              >
                <span>#{tag}</span>
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {count} {count === 1 ? 'post' : 'posts'}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
