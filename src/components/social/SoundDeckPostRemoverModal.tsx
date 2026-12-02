import { useMemo, useState } from 'react';
import {
  Trash2,
  X,
  CheckSquare,
  Square,
  Search,
  Filter,
  AlertTriangle,
  PlaySquare,
  Film,
  Image as ImageIcon,
  MessageSquare,
  RefreshCw,
  EyeOff,
  Radio,
  ListMusic,
  CheckCircle2,
} from 'lucide-react';
import type { SoundDeckSocialPost } from '../../services/sounddeckSocial';
import {
  bulkDeleteSoundDeckPosts,
  deleteSoundDeckPost,
  saveLocalRemovedPostIds,
} from '../../services/sounddeckSocial';

interface SoundDeckPostRemoverModalProps {
  isOpen: boolean;
  onClose: () => void;
  posts: SoundDeckSocialPost[];
  currentUserId?: string;
  onPostsRemoved: (removedIds: string[]) => void;
  onRestoreAllHidden?: () => void;
  hasHiddenPosts?: boolean;
}

type FilterCategory = 'all' | 'reels_videos' | 'photos_pins' | 'threads_text' | 'my_posts' | 'seed_demo';

export function SoundDeckPostRemoverModal({
  isOpen,
  onClose,
  posts,
  currentUserId,
  onPostsRemoved,
  onRestoreAllHidden,
  hasHiddenPosts = false,
}: SoundDeckPostRemoverModalProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [filterCat, setFilterCat] = useState<FilterCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteProgress, setDeleteProgress] = useState<{ count: number; total: number } | null>(null);
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [singleTargetId, setSingleTargetId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Filter posts based on search & category
  const filteredPosts = useMemo(() => {
    return posts.filter((p) => {
      // Category match
      if (filterCat === 'reels_videos') {
        const isVideo =
          p.postFormat === 'reel' ||
          p.postFormat === 'video' ||
          p.postFormat === 'livestream' ||
          p.mediaType === 'video';
        if (!isVideo) return false;
      } else if (filterCat === 'photos_pins') {
        const isPhoto =
          p.postFormat === 'photo' ||
          p.postFormat === 'pin' ||
          (p.mediaType === 'image' && p.postFormat !== 'livestream');
        if (!isPhoto) return false;
      } else if (filterCat === 'threads_text') {
        const isText =
          p.postFormat === 'thread' ||
          p.postFormat === 'news' ||
          p.postFormat === 'discussion' ||
          p.postFormat === 'question' ||
          p.postFormat === 'blog';
        if (!isText) return false;
      } else if (filterCat === 'my_posts') {
        if (!currentUserId || p.authorId !== currentUserId) return false;
      } else if (filterCat === 'seed_demo') {
        if (!p.id.startsWith('seed_')) return false;
      }

      // Search match
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const inTitle = p.title?.toLowerCase().includes(q) ?? false;
        const inBody = p.body.toLowerCase().includes(q);
        const inAuthor = p.authorName.toLowerCase().includes(q) || p.authorHandle.toLowerCase().includes(q);
        const inTags = p.hashtags?.some((t) => t.toLowerCase().includes(q)) ?? false;
        if (!inTitle && !inBody && !inAuthor && !inTags) return false;
      }

      return true;
    });
  }, [posts, filterCat, searchQuery, currentUserId]);

  if (!isOpen) return null;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedIds(new Set(filteredPosts.map((p) => p.id)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  // Perform single delete
  const handleSingleDelete = async (id: string) => {
    setIsDeleting(true);
    setStatusMessage('Removing item...');
    try {
      saveLocalRemovedPostIds([id]);
      if (!id.startsWith('seed_')) {
        try {
          await deleteSoundDeckPost(id);
        } catch (e) {
          console.warn('Could not delete post document, hidden locally:', e);
        }
      }
      onPostsRemoved([id]);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setStatusMessage('Post removed successfully.');
      setTimeout(() => setStatusMessage(null), 2500);
    } finally {
      setIsDeleting(false);
      setSingleTargetId(null);
    }
  };

  // Perform bulk delete
  const handleBulkDelete = async () => {
    const idsToDelete = Array.from(selectedIds);
    if (idsToDelete.length === 0) return;

    setIsDeleting(true);
    setShowConfirmDialog(false);
    setDeleteProgress({ count: 0, total: idsToDelete.length });

    try {
      const res = await bulkDeleteSoundDeckPosts(idsToDelete, (count, total) => {
        setDeleteProgress({ count, total });
      });

      onPostsRemoved(idsToDelete);
      setSelectedIds(new Set());
      setStatusMessage(`Successfully removed ${idsToDelete.length} item(s).`);
      setTimeout(() => setStatusMessage(null), 3000);
    } catch (err) {
      console.error('Failed bulk delete:', err);
      setStatusMessage('Failed to delete some items. Please try again.');
    } finally {
      setIsDeleting(false);
      setDeleteProgress(null);
    }
  };

  const countReels = posts.filter(
    (p) => p.postFormat === 'reel' || p.postFormat === 'video' || p.mediaType === 'video'
  ).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="remover-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-md"
    >
      <div className="relative w-full max-w-4xl max-h-[92vh] flex flex-col bg-[#0f1217] border border-[#232833] rounded-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-[#232833] bg-[#141820]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400">
              <Trash2 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 id="remover-modal-title" className="text-lg font-bold text-white tracking-wide">
                  Post & Reel Remover
                </h2>
                <span className="text-xs px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30">
                  Manager
                </span>
              </div>
              <p className="text-xs text-neutral-400 mt-0.5">
                Bulk remove unwanted posts, short reels, and demo content from feeds and profile
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 text-neutral-400 hover:text-white rounded-lg hover:bg-[#232833] transition-colors"
            aria-label="Close remover modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Quick Stats Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 px-4 py-3 bg-[#11141a] border-b border-[#1f242e] text-xs">
          <div className="flex items-center gap-2 text-neutral-300">
            <span className="text-neutral-500">Total in Feed:</span>
            <span className="font-semibold text-white">{posts.length}</span>
          </div>
          <div className="flex items-center gap-2 text-neutral-300">
            <Film className="w-3.5 h-3.5 text-amber-400" />
            <span className="text-neutral-500">Reels & Videos:</span>
            <span className="font-semibold text-amber-300">{countReels}</span>
          </div>
          <div className="flex items-center gap-2 text-neutral-300">
            <CheckSquare className="w-3.5 h-3.5 text-rose-400" />
            <span className="text-neutral-500">Selected:</span>
            <span className="font-semibold text-rose-300">{selectedIds.size}</span>
          </div>
          <div className="flex items-center gap-2 text-neutral-300 justify-end">
            {hasHiddenPosts && onRestoreAllHidden && (
              <button
                onClick={onRestoreAllHidden}
                className="flex items-center gap-1 text-[11px] text-cyan-400 hover:text-cyan-300 hover:underline"
              >
                <RefreshCw className="w-3 h-3" />
                Restore Unhidden
              </button>
            )}
          </div>
        </div>

        {/* Controls: Search & Category Filter */}
        <div className="p-4 space-y-3 border-b border-[#1f242e] bg-[#13161c]">
          <div className="flex flex-col sm:flex-row gap-2.5">
            {/* Search */}
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by title, caption, handle, or #hashtag..."
                className="w-full pl-9 pr-3 py-2 bg-[#0b0d10] border border-[#232833] rounded-lg text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-rose-500/50"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Quick Multi-select Actions */}
            <div className="flex items-center gap-2">
              <button
                onClick={selectAllFiltered}
                disabled={filteredPosts.length === 0}
                className="px-3 py-2 text-xs font-medium rounded-lg border border-[#2a303d] bg-[#1a1f29] text-neutral-300 hover:text-white hover:bg-[#232833] disabled:opacity-40 transition-colors flex items-center gap-1.5"
              >
                <CheckSquare className="w-3.5 h-3.5 text-neutral-400" />
                Select All ({filteredPosts.length})
              </button>
              {selectedIds.size > 0 && (
                <button
                  onClick={clearSelection}
                  className="px-3 py-2 text-xs font-medium rounded-lg border border-[#2a303d] bg-[#1a1f29] text-neutral-400 hover:text-white hover:bg-[#232833] transition-colors"
                >
                  Clear ({selectedIds.size})
                </button>
              )}
            </div>
          </div>

          {/* Category Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
            <span className="text-neutral-500 text-[11px] font-medium mr-1 flex items-center gap-1">
              <Filter className="w-3 h-3" /> Filter:
            </span>
            <button
              onClick={() => setFilterCat('all')}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                filterCat === 'all'
                  ? 'bg-rose-500 text-white font-medium shadow-sm'
                  : 'bg-[#1a1f29] text-neutral-400 hover:text-white border border-[#232833]'
              }`}
            >
              All Content ({posts.length})
            </button>
            <button
              onClick={() => setFilterCat('reels_videos')}
              className={`px-2.5 py-1 rounded-md transition-colors flex items-center gap-1 ${
                filterCat === 'reels_videos'
                  ? 'bg-amber-500 text-white font-medium shadow-sm'
                  : 'bg-[#1a1f29] text-neutral-400 hover:text-white border border-[#232833]'
              }`}
            >
              <Film className="w-3 h-3" />
              Videos & Reels
            </button>
            <button
              onClick={() => setFilterCat('photos_pins')}
              className={`px-2.5 py-1 rounded-md transition-colors flex items-center gap-1 ${
                filterCat === 'photos_pins'
                  ? 'bg-emerald-500 text-white font-medium shadow-sm'
                  : 'bg-[#1a1f29] text-neutral-400 hover:text-white border border-[#232833]'
              }`}
            >
              <ImageIcon className="w-3 h-3" />
              Photos & Pins
            </button>
            <button
              onClick={() => setFilterCat('threads_text')}
              className={`px-2.5 py-1 rounded-md transition-colors flex items-center gap-1 ${
                filterCat === 'threads_text'
                  ? 'bg-sky-500 text-white font-medium shadow-sm'
                  : 'bg-[#1a1f29] text-neutral-400 hover:text-white border border-[#232833]'
              }`}
            >
              <MessageSquare className="w-3 h-3" />
              Threads & Posts
            </button>
            {currentUserId && (
              <button
                onClick={() => setFilterCat('my_posts')}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  filterCat === 'my_posts'
                    ? 'bg-purple-500 text-white font-medium shadow-sm'
                    : 'bg-[#1a1f29] text-neutral-400 hover:text-white border border-[#232833]'
                }`}
              >
                My Created Posts
              </button>
            )}
            <button
              onClick={() => setFilterCat('seed_demo')}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                filterCat === 'seed_demo'
                  ? 'bg-neutral-600 text-white font-medium shadow-sm'
                  : 'bg-[#1a1f29] text-neutral-400 hover:text-white border border-[#232833]'
              }`}
            >
              Demo / Seed
            </button>
          </div>
        </div>

        {/* Status Alert */}
        {statusMessage && (
          <div className="mx-4 mt-3 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {/* Posts List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 divide-y divide-[#1c212b]">
          {filteredPosts.length === 0 ? (
            <div className="py-16 text-center text-neutral-500">
              <EyeOff className="w-10 h-10 mx-auto mb-2 opacity-40" />
              <p className="text-sm font-medium text-neutral-400">No posts or reels match your criteria</p>
              <p className="text-xs text-neutral-500 mt-1">Try switching filters or clearing the search query</p>
            </div>
          ) : (
            filteredPosts.map((post) => {
              const isSelected = selectedIds.has(post.id);
              const isReel = post.postFormat === 'reel' || post.postFormat === 'video' || post.mediaType === 'video';
              const isSeed = post.id.startsWith('seed_');
              const isOwn = currentUserId && post.authorId === currentUserId;

              return (
                <div
                  key={post.id}
                  className={`pt-2.5 first:pt-0 flex items-start gap-3 p-3 rounded-lg border transition-colors ${
                    isSelected
                      ? 'bg-rose-500/5 border-rose-500/30'
                      : 'bg-[#11141b] border-[#1d222c] hover:border-[#2b3240]'
                  }`}
                >
                  {/* Checkbox */}
                  <button
                    onClick={() => toggleSelect(post.id)}
                    className="mt-1 text-neutral-400 hover:text-white focus:outline-none"
                    aria-label={isSelected ? 'Deselect post' : 'Select post for removal'}
                  >
                    {isSelected ? (
                      <CheckSquare className="w-5 h-5 text-rose-500" />
                    ) : (
                      <Square className="w-5 h-5 text-neutral-600 hover:text-neutral-400" />
                    )}
                  </button>

                  {/* Thumbnail / Format Icon */}
                  <div className="w-12 h-12 rounded bg-[#181d26] border border-[#242a36] shrink-0 overflow-hidden flex items-center justify-center relative">
                    {post.mediaPosterUrl || (post.mediaType === 'image' && post.mediaUrl) ? (
                      <img
                        src={post.mediaPosterUrl || post.mediaUrl}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    ) : isReel ? (
                      <Film className="w-5 h-5 text-amber-400" />
                    ) : post.postFormat === 'playlist' ? (
                      <ListMusic className="w-5 h-5 text-emerald-400" />
                    ) : post.postFormat === 'livestream' ? (
                      <Radio className="w-5 h-5 text-rose-400" />
                    ) : (
                      <MessageSquare className="w-5 h-5 text-neutral-400" />
                    )}
                  </div>

                  {/* Body & Metadata */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="text-xs font-semibold text-white truncate max-w-[140px]">
                        {post.authorName}
                      </span>
                      <span className="text-[11px] text-neutral-500">{post.authorHandle}</span>
                      {isSeed && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-neutral-800 text-neutral-400 border border-neutral-700">
                          Demo
                        </span>
                      )}
                      {isOwn && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30 font-medium">
                          You
                        </span>
                      )}
                      <span className="text-[10px] uppercase font-semibold px-1.5 py-0.2 rounded bg-[#1f2530] text-neutral-300">
                        {post.postFormat}
                      </span>
                    </div>

                    {post.title && (
                      <p className="text-xs font-medium text-neutral-200 line-clamp-1 mb-0.5">
                        {post.title}
                      </p>
                    )}
                    <p className="text-xs text-neutral-400 line-clamp-2">{post.body}</p>

                    {post.hashtags && post.hashtags.length > 0 && (
                      <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                        {post.hashtags.map((tag) => (
                          <span key={tag} className="text-[10px] text-rose-400/80">
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Individual Delete Button */}
                  <div className="shrink-0 flex items-center">
                    <button
                      onClick={() => setSingleTargetId(post.id)}
                      disabled={isDeleting}
                      className="p-2 rounded-lg text-neutral-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                      title="Quick Delete this item"
                      aria-label="Delete this post"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Toolbar */}
        <div className="p-4 border-t border-[#232833] bg-[#141820] flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-xs text-neutral-400 flex items-center gap-2">
            <span>
              {selectedIds.size > 0 ? (
                <strong className="text-rose-400 font-semibold">{selectedIds.size} item(s) selected</strong>
              ) : (
                'Select items above to delete in bulk'
              )}
            </span>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              onClick={onClose}
              disabled={isDeleting}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-[#2a303d] bg-[#1a1f29] text-neutral-300 hover:text-white transition-colors"
            >
              Cancel
            </button>

            <button
              onClick={() => setShowConfirmDialog(true)}
              disabled={selectedIds.size === 0 || isDeleting}
              className="px-4 py-2 min-h-[38px] text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-40 disabled:hover:bg-rose-600 transition-colors flex items-center gap-1.5 shadow-lg shadow-rose-950/40"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Selected ({selectedIds.size})
            </button>
          </div>
        </div>

        {/* Confirmation Modal for Bulk Delete */}
        {showConfirmDialog && (
          <div className="absolute inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-[#141820] border border-rose-500/40 rounded-xl max-w-md w-full p-5 space-y-4 shadow-2xl">
              <div className="flex items-center gap-3 text-rose-400">
                <AlertTriangle className="w-6 h-6 shrink-0" />
                <h3 className="text-base font-bold text-white">Permanently Remove Items?</h3>
              </div>

              <p className="text-xs text-neutral-300 leading-relaxed">
                You are about to delete <strong className="text-rose-400">{selectedIds.size} post(s)/reel(s)</strong>.
                Posts created by you will be permanently removed from Firestore. Demo and community content will be
                permanently dismissed from your feeds.
              </p>

              {deleteProgress && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-neutral-400">
                    <span>Deleting...</span>
                    <span>
                      {deleteProgress.count} of {deleteProgress.total}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-neutral-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-rose-500 transition-all duration-150"
                      style={{
                        width: `${Math.round((deleteProgress.count / (deleteProgress.total || 1)) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  onClick={() => setShowConfirmDialog(false)}
                  disabled={isDeleting}
                  className="px-3.5 py-1.5 text-xs rounded-lg border border-[#2a303d] text-neutral-300 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  onClick={handleBulkDelete}
                  disabled={isDeleting}
                  className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-500 text-white flex items-center gap-1.5"
                >
                  {isDeleting ? 'Deleting...' : 'Confirm & Delete'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Single Item Delete Confirm */}
        {singleTargetId && (
          <div className="absolute inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-[#141820] border border-rose-500/40 rounded-xl max-w-sm w-full p-4 space-y-3 shadow-2xl">
              <div className="flex items-center gap-2.5 text-rose-400">
                <Trash2 className="w-5 h-5 shrink-0" />
                <h3 className="text-sm font-bold text-white">Remove this Post / Reel?</h3>
              </div>
              <p className="text-xs text-neutral-300">
                Are you sure you want to remove this item? It will be deleted and will no longer show in the feed or
                reels theater.
              </p>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  onClick={() => setSingleTargetId(null)}
                  disabled={isDeleting}
                  className="px-3 py-1.5 text-xs rounded-lg border border-[#2a303d] text-neutral-300 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  onClick={() => handleSingleDelete(singleTargetId)}
                  disabled={isDeleting}
                  className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-500 text-white"
                >
                  {isDeleting ? 'Removing...' : 'Delete'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
