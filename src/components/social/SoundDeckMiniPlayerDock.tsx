import { Maximize2, X, PlaySquare } from 'lucide-react';
import type { SoundDeckSocialPost } from '../../services/sounddeckSocial';
import { formatDurationClock, parseVideoMeta } from '../../services/videoStudio';

interface SoundDeckMiniPlayerDockProps {
  post: SoundDeckSocialPost | null;
  onExpandToCinema: (post: SoundDeckSocialPost) => void;
  onClose: () => void;
}

export function SoundDeckMiniPlayerDock({
  post,
  onExpandToCinema,
  onClose,
}: SoundDeckMiniPlayerDockProps) {
  if (!post) return null;
  const videoMeta = parseVideoMeta(post.videoMetaJson);

  return (
    <div className="fixed bottom-4 right-4 z-40 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-amber-500/45 bg-[#13161B] shadow-2xl overflow-hidden">
      <div className="relative aspect-video bg-black">
        {videoMeta?.embedUrl && videoMeta.embedProvider !== 'direct' ? (
          <iframe
            src={videoMeta.embedUrl}
            title={post.title || post.authorName}
            allow="autoplay; encrypted-media"
            className="w-full h-full border-0"
          />
        ) : post.mediaType === 'video' && post.mediaUrl ? (
          <video
            src={post.mediaUrl}
            poster={post.mediaPosterUrl}
            controls
            autoPlay
            playsInline
            className="w-full h-full object-cover"
          />
        ) : post.mediaUrl || post.mediaPosterUrl ? (
          <img
            src={post.mediaUrl || post.mediaPosterUrl}
            alt={post.title || post.authorName}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <PlaySquare className="w-8 h-8 text-amber-400" />
          </div>
        )}

        <div className="absolute top-2 right-2 flex items-center gap-1">
          <button
            type="button"
            onClick={() => onExpandToCinema(post)}
            title="Expand to Cinema Watch"
            aria-label="Expand to Cinema Watch"
            className="p-1.5 rounded-lg bg-black/80 hover:bg-amber-500 text-white hover:text-slate-950 transition-colors"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close mini-player"
            aria-label="Close mini-player"
            className="p-1.5 rounded-lg bg-black/80 hover:bg-rose-500 text-white transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {videoMeta?.durationSec && (
          <div className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-mono text-slate-100 tabular-nums">
            {formatDurationClock(videoMeta.durationSec)}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => onExpandToCinema(post)}
        className="w-full text-left px-3 py-2.5 bg-[#0B0D10] hover:bg-[#181C24] transition-colors flex items-center justify-between gap-2"
      >
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-100 truncate">
            {post.title || post.body.slice(0, 60)}
          </div>
          <div className="text-[11px] text-slate-400 truncate">
            {post.authorName} · Tap to expand Cinema
          </div>
        </div>
      </button>
    </div>
  );
}
