import { useState } from 'react';
import {
  X,
  Copy,
  Check,
  Repeat2,
  Send,
  Hash,
  UserCheck,
  Share2,
  ExternalLink,
} from 'lucide-react';
import type { SoundDeckSocialPost } from '../../services/sounddeckSocial';
import { copyTextSafely, getShareableAppUrl } from '../../assets/studioAssets';
import { COMMUNITY_CHAT_ROOMS } from './SoundDeckSocialTypes';

export interface SharePersonTarget {
  uid: string;
  displayName: string;
  handle: string;
  avatarUrl?: string;
}

interface SoundDeckShareModalProps {
  post: SoundDeckSocialPost;
  currentUserId?: string;
  people: SharePersonTarget[];
  onClose: () => void;
  onShareToFeed: (post: SoundDeckSocialPost, quoteNote: string) => Promise<void>;
  onShareToChatTarget: (
    post: SoundDeckSocialPost,
    target:
      | { kind: 'channel'; roomId: string; roomName: string }
      | { kind: 'dm'; uid: string; name: string },
    note: string
  ) => Promise<void>;
  onRecordShareLink: (post: SoundDeckSocialPost) => Promise<void>;
  onRequireAuth: () => void;
}

export function SoundDeckShareModal({
  post,
  currentUserId,
  people,
  onClose,
  onShareToFeed,
  onShareToChatTarget,
  onRecordShareLink,
  onRequireAuth,
}: SoundDeckShareModalProps) {
  const [quoteNote, setQuoteNote] = useState('');
  const [targetMode, setTargetMode] = useState<'dm' | 'channel'>('dm');
  const [copiedLink, setCopiedLink] = useState(false);
  const [sharingFeed, setSharingFeed] = useState(false);
  const [feedSharedDone, setFeedSharedDone] = useState(false);
  const [sendingTargetId, setSendingTargetId] = useState<string | null>(null);
  const [sentTargets, setSentTargets] = useState<Record<string, boolean>>({});
  const [errorText, setErrorText] = useState('');

  const shareUrl = `${getShareableAppUrl()}?tab=social&post=${encodeURIComponent(post.id)}`;
  const shareSummary = `${post.authorName} on SoundDeck Social: ${
    post.title || post.body.slice(0, 100)
  }`;
  const fullShareText = `${shareSummary}\n${shareUrl}`;

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(fullShareText)}`;
  const xIntentHref = `https://twitter.com/intent/tweet?text=${encodeURIComponent(
    shareSummary
  )}&url=${encodeURIComponent(shareUrl)}`;

  const handleCopyLink = async () => {
    const ok = await copyTextSafely(shareUrl);
    if (ok) {
      setCopiedLink(true);
      await onRecordShareLink(post);
      window.setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      await handleCopyLink();
      return;
    }
    try {
      await navigator.share({
        title: post.title || `Post by ${post.authorName}`,
        text: shareSummary,
        url: shareUrl,
      });
      await onRecordShareLink(post);
    } catch {
      // User cancelled native share sheet
    }
  };

  const handleFeedQuoteShare = async () => {
    if (!currentUserId) {
      onRequireAuth();
      return;
    }
    setErrorText('');
    setSharingFeed(true);
    try {
      await onShareToFeed(post, quoteNote.trim());
      setFeedSharedDone(true);
      window.setTimeout(() => {
        onClose();
      }, 900);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Could not share post to feed.');
    } finally {
      setSharingFeed(false);
    }
  };

  const handleSendToTarget = async (
    targetId: string,
    target:
      | { kind: 'channel'; roomId: string; roomName: string }
      | { kind: 'dm'; uid: string; name: string }
  ) => {
    if (!currentUserId) {
      onRequireAuth();
      return;
    }
    setErrorText('');
    setSendingTargetId(targetId);
    try {
      await onShareToChatTarget(post, target, quoteNote.trim());
      setSentTargets((prev) => ({ ...prev, [targetId]: true }));
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Could not send post to chat.');
    } finally {
      setSendingTargetId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Share post"
    >
      <div className="w-full max-w-lg rounded-xl bg-[#13161B] border border-[#232833] overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#232833] flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-100">Share Post</h3>
            <p className="text-xs text-slate-400">
              Repost to feed, send to creators, or copy direct link
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#1B2028]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Post Preview Snippet */}
          <div className="rounded-lg bg-[#0B0D10] border border-[#232833] p-3.5 space-y-1">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span className="font-semibold text-slate-200">{post.authorName}</span>
              <span aria-hidden="true">·</span>
              <span>{post.authorHandle}</span>
            </div>
            {post.title && (
              <div className="text-xs font-semibold text-slate-100 line-clamp-1">{post.title}</div>
            )}
            <p className="text-xs text-slate-300 line-clamp-2 leading-relaxed">{post.body}</p>
          </div>

          {/* Optional Note + Repost to Feed */}
          <div className="space-y-2.5">
            <label htmlFor="share-quote-note" className="block text-xs font-medium text-slate-300">
              Add a note or reaction (optional)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="share-quote-note"
                type="text"
                value={quoteNote}
                onChange={(e) => setQuoteNote(e.target.value)}
                maxLength={240}
                placeholder="Say something about this post..."
                className="flex-1 px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60"
              />
              <button
                type="button"
                disabled={sharingFeed || feedSharedDone}
                onClick={handleFeedQuoteShare}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                {feedSharedDone ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Shared to Feed</span>
                  </>
                ) : (
                  <>
                    <Repeat2 className="w-3.5 h-3.5" />
                    <span>{sharingFeed ? 'Sharing...' : 'Share to Feed'}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Send Directly to Creators or Community Rooms */}
          <div className="space-y-2.5 pt-2 border-t border-[#232833]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300">Send inside SoundDeck</span>
              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0D10] border border-[#232833]">
                <button
                  type="button"
                  onClick={() => setTargetMode('dm')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    targetMode === 'dm'
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  Direct Chat
                </button>
                <button
                  type="button"
                  onClick={() => setTargetMode('channel')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    targetMode === 'channel'
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  Rooms
                </button>
              </div>
            </div>

            <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
              {targetMode === 'dm' ? (
                people.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3 text-center">
                    No creators available to message yet.
                  </p>
                ) : (
                  people.map((person) => {
                    const targetKey = `dm_${person.uid}`;
                    const sent = Boolean(sentTargets[targetKey]);
                    const busy = sendingTargetId === targetKey;
                    return (
                      <div
                        key={person.uid}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833]"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-7 h-7 rounded-full bg-[#13161B] border border-[#2C3342] overflow-hidden flex items-center justify-center text-xs font-semibold text-amber-300 shrink-0">
                            {person.avatarUrl ? (
                              <img
                                src={person.avatarUrl}
                                alt={person.displayName}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              person.displayName.slice(0, 1).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-100 truncate">
                              {person.displayName}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {person.handle}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={busy || sent}
                          onClick={() =>
                            void handleSendToTarget(targetKey, {
                              kind: 'dm',
                              uid: person.uid,
                              name: person.displayName,
                            })
                          }
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                            sent
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                              : 'bg-[#1B2028] hover:bg-amber-500 hover:text-slate-950 text-slate-200 border border-[#2C3342]'
                          }`}
                        >
                          {sent ? (
                            <>
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>Sent</span>
                            </>
                          ) : (
                            <>
                              <Send className="w-3 h-3" />
                              <span>{busy ? 'Sending...' : 'Send'}</span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })
                )
              ) : (
                COMMUNITY_CHAT_ROOMS.map((room) => {
                  const targetKey = `room_${room.id}`;
                  const sent = Boolean(sentTargets[targetKey]);
                  const busy = sendingTargetId === targetKey;
                  return (
                    <div
                      key={room.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Hash className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-100 truncate">
                            {room.name}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">{room.topic}</div>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={busy || sent}
                        onClick={() =>
                          void handleSendToTarget(targetKey, {
                            kind: 'channel',
                            roomId: room.id,
                            roomName: room.name,
                          })
                        }
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                          sent
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                            : 'bg-[#1B2028] hover:bg-amber-500 hover:text-slate-950 text-slate-200 border border-[#2C3342]'
                        }`}
                      >
                        {sent ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Shared</span>
                          </>
                        ) : (
                          <>
                            <Send className="w-3 h-3" />
                            <span>{busy ? 'Sending...' : 'Send'}</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {errorText && <p className="text-xs text-rose-400">{errorText}</p>}

          {/* Copy Link & External Share Bar */}
          <div className="pt-3 border-t border-[#232833] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleCopyLink}
                className="px-3 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">Link Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-amber-400" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>

              {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="px-3 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5 text-amber-400" />
                  <span>Device Share</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void onRecordShareLink(post)}
                className="px-3 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-300 flex items-center gap-1 whitespace-nowrap"
              >
                <span>WhatsApp</span>
                <ExternalLink className="w-3 h-3 text-slate-400" />
              </a>
              <a
                href={xIntentHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void onRecordShareLink(post)}
                className="px-3 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-300 flex items-center gap-1 whitespace-nowrap"
              >
                <span>X</span>
                <ExternalLink className="w-3 h-3 text-slate-400" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
