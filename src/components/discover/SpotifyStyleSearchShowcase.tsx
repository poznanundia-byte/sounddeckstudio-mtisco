import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Disc3,
  Download,
  Loader2,
  Music2,
  Play,
  Pause,
  Radio,
  Sparkles,
  UserCheck,
  X,
  Calendar,
  ListMusic,
  Scissors,
} from 'lucide-react';
import {
  type DiscoverAlbumItem,
  type DiscoverArtistItem,
  type DiscoverNewReleaseItem,
  type GlobalSearchTrack,
} from '../../types/discoverPlayer';
import { safeApiFetch } from '../../services/apiClient';
import { type DiscoverSearchCategory, SearchCategoryFilter } from './SearchCategoryFilter';

interface SpotifyStyleSearchShowcaseProps {
  query: string;
  loading: boolean;
  tracks: GlobalSearchTrack[];
  albums: DiscoverAlbumItem[];
  newReleases: DiscoverNewReleaseItem[];
  artists: DiscoverArtistItem[];
  activeCategory?: DiscoverSearchCategory;
  onCategoryChange?: (category: DiscoverSearchCategory) => void;
  activePlayingTrackId?: string | null;
  isPlaying?: boolean;
  exportingId?: string | null;
  onPlayTrack: (
    track: GlobalSearchTrack,
    mode: 'preview' | 'full',
    queueContext?: { queue: GlobalSearchTrack[]; queueIndex: number; queueLabel?: string }
  ) => void;
  onDownloadTrack: (track: GlobalSearchTrack) => void;
  onOpenMp3JuiceModal: (track: GlobalSearchTrack) => void;
  onLoadSampleToPad?: (track: GlobalSearchTrack) => void;
  onSearchArtist: (artistName: string) => void;
}

interface InspectedCollection {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  releaseLabel: string;
  kindLabel: string;
  deezerAlbumId?: string;
  itunesCollectionId?: number;
}

function formatDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '--:--';
  const total = Math.round(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatFans(num?: number): string {
  if (!num || num <= 0) return '';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M followers`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K followers`;
  return `${num} followers`;
}

export function SpotifyStyleSearchShowcase({
  query,
  loading,
  tracks,
  albums,
  newReleases,
  artists,
  activeCategory,
  onCategoryChange,
  activePlayingTrackId,
  isPlaying = false,
  exportingId,
  onPlayTrack,
  onDownloadTrack,
  onOpenMp3JuiceModal,
  onLoadSampleToPad,
  onSearchArtist,
}: SpotifyStyleSearchShowcaseProps) {
  const [internalTab, setInternalTab] = useState<DiscoverSearchCategory>('all');
  const activeTab = activeCategory ?? internalTab;
  const setActiveTab = (next: DiscoverSearchCategory) => {
    setInternalTab(next);
    onCategoryChange?.(next);
  };
  const [collapsed, setCollapsed] = useState(false);
  const [trackSortMode, setTrackSortMode] = useState<'relevance' | 'newest'>('relevance');
  const [inspectedCollection, setInspectedCollection] = useState<InspectedCollection | null>(null);
  const [collectionTracks, setCollectionTracks] = useState<GlobalSearchTrack[]>([]);
  const [loadingCollection, setLoadingCollection] = useState(false);

  const sortedTracksByNewest = useMemo(() => {
    return [...tracks].sort((a, b) => {
      const msA = a.releaseDate ? Date.parse(a.releaseDate) || 0 : 0;
      const msB = b.releaseDate ? Date.parse(b.releaseDate) || 0 : 0;
      if (msB !== msA) return msB - msA;
      return b.score - a.score;
    });
  }, [tracks]);

  // Auto-expand if parent search bar changes active filter category
  useEffect(() => {
    if (activeCategory !== undefined) {
      setCollapsed(false);
    }
  }, [activeCategory]);

  // Close album tracklist inspector whenever a new search query runs
  useEffect(() => {
    setInspectedCollection(null);
    setCollectionTracks([]);
  }, [query]);

  const topArtist = useMemo(() => {
    if (artists.length === 0) return null;
    const qLower = query.trim().toLowerCase();
    const exactOrClose = artists.find(
      (a) =>
        a.name.toLowerCase() === qLower ||
        qLower.includes(a.name.toLowerCase()) ||
        a.name.toLowerCase().includes(qLower)
    );
    return exactOrClose || artists[0];
  }, [artists, query]);

  const topTrack = tracks[0] || null;

  const hasAnyContent =
    loading || tracks.length > 0 || albums.length > 0 || newReleases.length > 0 || artists.length > 0;

  if (!query.trim() || !hasAnyContent) {
    return null;
  }

  const handleOpenCollection = async (collection: InspectedCollection) => {
    if (inspectedCollection?.id === collection.id) {
      setInspectedCollection(null);
      setCollectionTracks([]);
      return;
    }

    setInspectedCollection(collection);
    setLoadingCollection(true);
    setCollectionTracks([]);

    try {
      const params = new URLSearchParams();
      if (collection.deezerAlbumId) params.set('deezerAlbumId', collection.deezerAlbumId);
      if (collection.itunesCollectionId) {
        params.set('itunesCollectionId', String(collection.itunesCollectionId));
      }
      params.set('artist', collection.artist);
      params.set('album', collection.title);

      const res = await safeApiFetch<{ tracks?: GlobalSearchTrack[] }>(
        `/api/discover/album-tracks?${params.toString()}`
      );

      if (res.ok && res.data?.tracks && res.data.tracks.length > 0) {
        setCollectionTracks(res.data.tracks);
        return;
      }

      // Client-side static fallback using iTunes lookup API if collection ID exists
      if (collection.itunesCollectionId) {
        const itRes = await fetch(
          `https://itunes.apple.com/lookup?id=${encodeURIComponent(
            String(collection.itunesCollectionId)
          )}&entity=song`
        );
        if (itRes.ok) {
          const itJson = (await itRes.json()) as {
            results?: Array<{
              wrapperType?: string;
              trackId?: number;
              collectionId?: number;
              trackName?: string;
              artistName?: string;
              collectionName?: string;
              primaryGenreName?: string;
              releaseDate?: string;
              trackTimeMillis?: number;
              artworkUrl100?: string;
              previewUrl?: string;
            }>;
          };
          const parsed: GlobalSearchTrack[] = (itJson.results || [])
            .filter((r) => r.wrapperType === 'track' && r.trackName)
            .map((item, idx) => ({
              id: `it_col_${item.trackId || idx}`,
              title: item.trackName || 'Untitled',
              artist: item.artistName || collection.artist,
              album: item.collectionName || collection.title,
              genre: item.primaryGenreName || 'Music',
              durationSec: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 30,
              coverUrl: (item.artworkUrl100 || collection.coverUrl || '').replace(
                '100x100bb',
                '600x600bb'
              ),
              previewUrl: item.previewUrl || '',
              itunesCollectionId: item.collectionId,
              releaseDate: item.releaseDate,
              source: 'itunes',
              score: 100 - idx,
            }));
          if (parsed.length > 0) {
            setCollectionTracks(parsed);
            return;
          }
        }
      }

      // Fallback: match already-loaded tracks belonging to this artist/album
      const normalizedAlbum = collection.title.toLowerCase();
      const matchingLoaded = tracks.filter(
        (t) =>
          t.album.toLowerCase().includes(normalizedAlbum) ||
          normalizedAlbum.includes(t.album.toLowerCase()) ||
          t.artist.toLowerCase().includes(collection.artist.toLowerCase())
      );
      setCollectionTracks(matchingLoaded.slice(0, 10));
    } catch {
      const normalizedAlbum = collection.title.toLowerCase();
      const matchingLoaded = tracks.filter(
        (t) =>
          t.album.toLowerCase().includes(normalizedAlbum) ||
          t.artist.toLowerCase().includes(collection.artist.toLowerCase())
      );
      setCollectionTracks(matchingLoaded.slice(0, 10));
    } finally {
      setLoadingCollection(false);
    }
  };

  const handleReleaseAction = (rel: DiscoverNewReleaseItem) => {
    if (rel.trackRef && !rel.albumRef) {
      onPlayTrack(rel.trackRef, rel.trackRef.fullAudioUrl || rel.trackRef.youtubeVideoId ? 'full' : 'preview', {
        queue: tracks,
        queueIndex: Math.max(
          0,
          tracks.findIndex((t) => t.id === rel.trackRef?.id)
        ),
        queueLabel: `New Releases · ${query}`,
      });
      return;
    }

    void handleOpenCollection({
      id: rel.id,
      title: rel.title,
      artist: rel.artist,
      coverUrl: rel.coverUrl,
      releaseLabel: rel.releaseLabel,
      kindLabel: rel.kind.toUpperCase(),
      deezerAlbumId: rel.deezerAlbumId || rel.albumRef?.deezerAlbumId,
      itunesCollectionId: rel.itunesCollectionId || rel.albumRef?.itunesCollectionId,
    });
  };

  const renderTrackRow = (track: GlobalSearchTrack, idx: number, list: GlobalSearchTrack[], label: string) => {
    const isCurrent = activePlayingTrackId === track.id;
    const preferFull = Boolean(track.fullAudioUrl || track.mdundoTrackId || track.youtubeVideoId || track.soundcloudPermalink);

    return (
      <div
        key={`${track.id}_${idx}`}
        className={`group flex items-center gap-3 px-2.5 py-2 rounded-lg transition-colors ${
          isCurrent
            ? 'bg-emerald-500/15 border border-emerald-500/35'
            : 'hover:bg-[#181C24] border border-transparent'
        }`}
      >
        <button
          type="button"
          onClick={() =>
            onPlayTrack(track, track.previewUrl && !preferFull ? 'preview' : 'full', {
              queue: list,
              queueIndex: idx,
              queueLabel: label,
            })
          }
          className="relative w-10 h-10 rounded-md overflow-hidden bg-[#1B2028] shrink-0 flex items-center justify-center border border-[#2A313E]"
          title={`Play ${track.title}`}
        >
          {track.coverUrl ? (
            <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
          ) : (
            <Music2 className="w-4 h-4 text-slate-500" />
          )}
          <span
            className={`absolute inset-0 bg-black/55 flex items-center justify-center transition-opacity ${
              isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            {isCurrent && isPlaying ? (
              <Pause className="w-4 h-4 text-emerald-400 fill-current" />
            ) : (
              <Play className="w-4 h-4 text-emerald-400 fill-current ml-0.5" />
            )}
          </span>
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`text-xs font-semibold truncate ${
                isCurrent ? 'text-emerald-300' : 'text-slate-100'
              }`}
            >
              {track.title}
            </span>
            {(() => {
              const ms = track.releaseDate ? Date.parse(track.releaseDate) : NaN;
              const ageDays = Number.isFinite(ms) ? (Date.now() - ms) / 86400000 : 9999;
              const isRecent = ageDays <= 45 || Boolean(track.publishedLabel && /hour|min|day|week|just now/i.test(track.publishedLabel));
              if (!isRecent) return null;
              return (
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-[9px] font-mono font-bold uppercase text-emerald-300 shrink-0">
                  {track.publishedLabel ? `NEW · ${track.publishedLabel}` : 'NEW'}
                </span>
              );
            })()}
          </div>
          <div className="text-[11px] text-slate-400 truncate flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSearchArtist(track.artist)}
              className="hover:text-emerald-300 hover:underline truncate text-left"
              title={`Search artist: ${track.artist}`}
            >
              {track.artist}
            </button>
            {track.album && track.album !== 'Single' && (
              <>
                <span className="text-slate-600">·</span>
                <span className="truncate text-slate-500">{track.album}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="hidden sm:inline-block text-[11px] font-mono text-slate-500 tabular-nums mr-1">
            {formatDuration(track.durationSec)}
          </span>
          {track.previewUrl && (
            <button
              type="button"
              onClick={() =>
                onPlayTrack(track, 'preview', {
                  queue: list,
                  queueIndex: idx,
                  queueLabel: label,
                })
              }
              className="px-2 py-1 rounded-md bg-[#1B2028] hover:bg-emerald-500 hover:text-slate-950 text-[10px] font-semibold text-slate-200 border border-[#2A313E] transition-colors"
              title="Play 30s Preview"
            >
              Play
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              onPlayTrack(track, 'full', {
                queue: list,
                queueIndex: idx,
                queueLabel: label,
              })
            }
            className="px-2 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500 hover:text-slate-950 text-emerald-300 border border-emerald-500/35 text-[10px] font-semibold flex items-center gap-1 transition-colors"
            title="Stream Full Song"
          >
            <Radio className="w-3 h-3" />
            <span className="hidden sm:inline">Full</span>
          </button>
          <button
            type="button"
            onClick={() => onDownloadTrack(track)}
            disabled={exportingId === track.id}
            className="p-1.5 rounded-md bg-[#1B2028] hover:bg-amber-500 hover:text-slate-950 text-amber-300 border border-[#2A313E] transition-colors disabled:opacity-40"
            title="Download to Offline Library & Device"
          >
            {exportingId === track.id ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
          </button>
          {onLoadSampleToPad && (track.previewUrl || track.fullAudioUrl || track.mdundoTrackId) && (
            <button
              type="button"
              onClick={() => onLoadSampleToPad(track)}
              className="hidden md:inline-flex p-1.5 rounded-md bg-[#1B2028] hover:bg-slate-700 text-slate-300 border border-[#2A313E] transition-colors"
              title="Chop sample into Beat Pads"
            >
              <Scissors className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="rounded-xl bg-[#0B0D10] border border-[#232833] overflow-hidden shadow-inner">
      {/* Embedded Header Bar + Spotify Category Pills */}
      <div className="px-4 py-3 bg-[#101318] border-b border-[#232833] flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0 shadow-[0_0_8px_rgba(52,211,153,0.7)]" />
            <span className="text-xs font-display font-semibold text-slate-100 truncate">
              Instant Search Explorer — &ldquo;{query}&rdquo;
            </span>
            <span className="hidden sm:inline-block px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-300">
              Tracks · Albums · New Releases
            </span>
          </div>

          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            className="lg:hidden px-2 py-1 rounded bg-[#1B2028] border border-[#2A313E] text-[11px] text-slate-300 flex items-center gap-1"
          >
            {collapsed ? (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Expand</span>
              </>
            ) : (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Minimize</span>
              </>
            )}
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <SearchCategoryFilter
            compact
            value={activeTab}
            loading={loading}
            counts={{
              tracks: tracks.length,
              albums: albums.length,
              newReleases: newReleases.length,
              artists: artists.length,
            }}
            onChange={(next) => {
              setActiveTab(next);
              if (collapsed) setCollapsed(false);
            }}
          />

          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            className="hidden lg:inline-flex px-2.5 py-1 rounded-lg bg-[#181C24] hover:bg-[#222834] border border-[#252B36] text-[11px] text-slate-300 items-center gap-1 transition-colors"
          >
            {collapsed ? (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Show</span>
              </>
            ) : (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Hide</span>
              </>
            )}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="p-4 space-y-5">
          {loading ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 animate-pulse">
              <div className="lg:col-span-4 rounded-xl bg-[#13161B] border border-[#232833] p-4 space-y-3">
                <div className="w-20 h-20 rounded-full bg-[#1E232D]" />
                <div className="h-5 w-2/3 rounded bg-[#1E232D]" />
                <div className="h-3 w-1/2 rounded bg-[#1E232D]" />
              </div>
              <div className="lg:col-span-8 rounded-xl bg-[#13161B] border border-[#232833] p-4 space-y-2.5">
                {[0, 1, 2, 3].map((row) => (
                  <div key={row} className="h-11 rounded-lg bg-[#1A1F28]" />
                ))}
              </div>
            </div>
          ) : (
            <>
              {/* ALL TAB: Top Result + Tracks (Spotify 2-Column Hero) */}
              {activeTab === 'all' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  {/* Top Result Card */}
                  <div className="lg:col-span-4 flex flex-col">
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-xs font-display font-bold uppercase tracking-wider text-slate-400">
                        Top Result
                      </h4>
                    </div>
                    <div className="flex-1 rounded-xl bg-gradient-to-br from-[#171B22] to-[#111419] hover:from-[#1B2029] hover:to-[#141820] border border-[#252B36] p-4 flex flex-col justify-between gap-4 transition-colors">
                      {topArtist ? (
                        <>
                          <div className="space-y-3">
                            <div className="flex items-center justify-between gap-3">
                              {topArtist.pictureUrl ? (
                                <img
                                  src={topArtist.pictureUrl}
                                  alt={topArtist.name}
                                  className="w-20 h-20 rounded-full object-cover border-2 border-emerald-500/40 shadow-lg"
                                />
                              ) : (
                                <div className="w-20 h-20 rounded-full bg-[#1F2530] border border-[#2C3442] flex items-center justify-center">
                                  <UserCheck className="w-8 h-8 text-emerald-400" />
                                </div>
                              )}
                              <span className="px-2.5 py-0.5 rounded-full bg-[#0B0D10] border border-[#2A313E] text-[10px] font-mono uppercase text-emerald-300">
                                Artist
                              </span>
                            </div>
                            <div>
                              <button
                                type="button"
                                onClick={() => onSearchArtist(topArtist.name)}
                                className="text-lg font-display font-bold text-white hover:text-emerald-300 transition-colors text-left line-clamp-1"
                              >
                                {topArtist.name}
                              </button>
                              <p className="text-xs text-slate-400 mt-0.5">
                                {formatFans(topArtist.fans) || 'Featured Global Artist'}
                                {topArtist.albumCount ? ` · ${topArtist.albumCount} releases` : ''}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {topTrack && (
                              <button
                                type="button"
                                onClick={() =>
                                  onPlayTrack(
                                    topTrack,
                                    topTrack.fullAudioUrl || topTrack.youtubeVideoId || topTrack.mdundoTrackId
                                      ? 'full'
                                      : 'preview',
                                    { queue: tracks, queueIndex: 0, queueLabel: `Top Tracks · ${query}` }
                                  )
                                }
                                className="px-4 py-2 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow transition-transform active:scale-95"
                              >
                                <Play className="w-3.5 h-3.5 fill-current" />
                                <span>Play Top Track</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onSearchArtist(topArtist.name)}
                              className="px-3 py-2 rounded-full bg-[#1B2028] hover:bg-[#252B36] border border-[#2C3442] text-xs font-semibold text-slate-200 transition-colors"
                            >
                              Focus Artist
                            </button>
                          </div>
                        </>
                      ) : topTrack ? (
                        <>
                          <div className="space-y-3">
                            <div className="flex items-center justify-between gap-3">
                              {topTrack.coverUrl ? (
                                <img
                                  src={topTrack.coverUrl}
                                  alt={topTrack.title}
                                  className="w-20 h-20 rounded-lg object-cover border border-[#2A313E] shadow-lg"
                                />
                              ) : (
                                <div className="w-20 h-20 rounded-lg bg-[#1F2530] flex items-center justify-center">
                                  <Music2 className="w-8 h-8 text-emerald-400" />
                                </div>
                              )}
                              <span className="px-2.5 py-0.5 rounded-full bg-[#0B0D10] border border-[#2A313E] text-[10px] font-mono uppercase text-amber-300">
                                Song
                              </span>
                            </div>
                            <div>
                              <div className="text-lg font-display font-bold text-white line-clamp-1">
                                {topTrack.title}
                              </div>
                              <p className="text-xs text-slate-400 mt-0.5 truncate">
                                {topTrack.artist} · {topTrack.album}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                onPlayTrack(topTrack, 'full', {
                                  queue: tracks,
                                  queueIndex: 0,
                                  queueLabel: `Top Result · ${query}`,
                                })
                              }
                              className="px-4 py-2 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              <span>Play Now</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenMp3JuiceModal(topTrack)}
                              className="px-3 py-2 rounded-full bg-[#1B2028] hover:bg-[#252B36] border border-[#2C3442] text-xs font-semibold text-amber-300"
                            >
                              Download
                            </button>
                          </div>
                        </>
                      ) : null}
                    </div>
                  </div>

                  {/* Tracks List (Top 5) */}
                  <div className="lg:col-span-8 flex flex-col">
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-xs font-display font-bold uppercase tracking-wider text-slate-400">
                        Tracks
                      </h4>
                      {tracks.length > 5 && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('tracks')}
                          className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300"
                        >
                          See all {tracks.length} tracks
                        </button>
                      )}
                    </div>
                    <div className="flex-1 rounded-xl bg-[#13161B] border border-[#232833] p-2 space-y-1">
                      {tracks.length === 0 ? (
                        <div className="p-6 text-center text-xs text-slate-500">
                          No track matches yet for &ldquo;{query}&rdquo;.
                        </div>
                      ) : (
                        tracks
                          .slice(0, 5)
                          .map((trk, idx) =>
                            renderTrackRow(trk, idx, tracks, `Tracks · ${query}`)
                          )
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* EXPANDED TRACKS TAB */}
              {activeTab === 'tracks' && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-display font-bold uppercase tracking-wider text-slate-300">
                      All Tracks for &ldquo;{query}&rdquo; ({tracks.length})
                    </h4>
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-[#13161B] border border-[#232833] text-[11px]">
                      <button
                        type="button"
                        onClick={() => setTrackSortMode('relevance')}
                        className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                          trackSortMode === 'relevance'
                            ? 'bg-emerald-500 text-slate-950'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Top Match
                      </button>
                      <button
                        type="button"
                        onClick={() => setTrackSortMode('newest')}
                        className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                          trackSortMode === 'newest'
                            ? 'bg-emerald-500 text-slate-950'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Newest Uploaded
                      </button>
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#13161B] border border-[#232833] p-2 space-y-1 max-h-[380px] overflow-y-auto">
                    {tracks.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-400">
                        No individual track matches found for &ldquo;{query}&rdquo;.
                      </div>
                    ) : (
                      (trackSortMode === 'newest' ? sortedTracksByNewest : tracks).map((trk, idx, arr) =>
                        renderTrackRow(trk, idx, arr, `All Tracks · ${query}`)
                      )
                    )}
                  </div>
                </div>
              )}

              {/* ALBUMS SECTION (shown in All & Albums tabs) */}
              {(activeTab === 'albums' || (activeTab === 'all' && albums.length > 0)) && (
                <div className="space-y-2.5">
                  {activeTab === 'albums' && albums.length === 0 ? (
                    <div className="rounded-xl bg-[#13161B] border border-[#232833] p-6 text-center text-xs text-slate-400">
                      No albums or EPs matched &ldquo;{query}&rdquo;. Try searching an artist name or click &ldquo;All&rdquo;.
                    </div>
                  ) : (
                    <>
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-display font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                      <Disc3 className="w-3.5 h-3.5 text-amber-400" />
                      <span>Albums &amp; EPs</span>
                    </h4>
                    {activeTab === 'all' && albums.length > 5 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('albums')}
                        className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300"
                      >
                        Show all {albums.length}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                    {(activeTab === 'all' ? albums.slice(0, 6) : albums).map((alb, idx) => {
                      const isInspected = inspectedCollection?.id === alb.id;
                      return (
                        <button
                          key={`${alb.id}_${idx}`}
                          type="button"
                          onClick={() =>
                            void handleOpenCollection({
                              id: alb.id,
                              title: alb.title,
                              artist: alb.artist,
                              coverUrl: alb.coverUrl,
                              releaseLabel: alb.releaseDate || alb.releaseYear,
                              kindLabel: alb.recordType.toUpperCase(),
                              deezerAlbumId: alb.deezerAlbumId,
                              itunesCollectionId: alb.itunesCollectionId,
                            })
                          }
                          className={`group text-left rounded-xl p-2.5 border transition-all flex flex-col gap-2 ${
                            isInspected
                              ? 'bg-[#1A2220] border-emerald-500/60 ring-1 ring-emerald-500/30'
                              : 'bg-[#13161B] hover:bg-[#191E26] border-[#232833]'
                          }`}
                        >
                          <div className="relative aspect-square w-full rounded-lg overflow-hidden bg-[#1B2028] border border-[#2A313E]">
                            {alb.coverUrl ? (
                              <img
                                src={alb.coverUrl}
                                alt={alb.title}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <Disc3 className="w-8 h-8 text-slate-600" />
                              </div>
                            )}
                            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 backdrop-blur-sm text-[9px] font-mono uppercase text-slate-200 border border-white/10">
                              {alb.recordType}
                            </span>
                            <span className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0 transition-all">
                              <ListMusic className="w-4 h-4" />
                            </span>
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-100 truncate">
                              {alb.title}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate mt-0.5">
                              {alb.releaseYear} · {alb.artist}
                            </div>
                            <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                              {alb.trackCount} {alb.trackCount === 1 ? 'track' : 'tracks'}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                    </>
                  )}
                </div>
              )}

              {/* NEW RELEASES SECTION (shown in All & New Releases tabs) */}
              {(activeTab === 'new_releases' || (activeTab === 'all' && newReleases.length > 0)) && (
                <div className="space-y-2.5">
                  {activeTab === 'new_releases' && newReleases.length === 0 ? (
                    <div className="rounded-xl bg-[#13161B] border border-[#232833] p-6 text-center text-xs text-slate-400">
                      No recent releases returned for &ldquo;{query}&rdquo;. Try another artist or switch to &ldquo;Tracks&rdquo;.
                    </div>
                  ) : (
                    <>
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-display font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                      <span>New Releases &amp; Latest Drops</span>
                    </h4>
                    {activeTab === 'all' && newReleases.length > 6 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('new_releases')}
                        className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300"
                      >
                        Show all {newReleases.length}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {(activeTab === 'all' ? newReleases.slice(0, 6) : newReleases).map((rel, idx) => {
                      const isInspected = inspectedCollection?.id === rel.id;
                      return (
                        <div
                          key={`${rel.id}_${idx}`}
                          className={`rounded-xl p-2.5 border flex items-center gap-3 transition-colors ${
                            isInspected
                              ? 'bg-[#1A2220] border-emerald-500/60'
                              : 'bg-[#13161B] hover:bg-[#191E26] border-[#232833]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleReleaseAction(rel)}
                            className="relative w-14 h-14 rounded-lg overflow-hidden bg-[#1B2028] shrink-0 border border-[#2A313E] group"
                            title={rel.trackRef ? `Play ${rel.title}` : `Open release ${rel.title}`}
                          >
                            {rel.coverUrl ? (
                              <img
                                src={rel.coverUrl}
                                alt={rel.title}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <Disc3 className="w-5 h-5 text-slate-500" />
                              </div>
                            )}
                            <span className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                              <Play className="w-4 h-4 text-emerald-400 fill-current" />
                            </span>
                          </button>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/35 text-[9px] font-mono uppercase text-emerald-300 shrink-0">
                                {rel.kind}
                              </span>
                              <span className="text-[10px] font-mono text-slate-400 flex items-center gap-1 truncate">
                                <Calendar className="w-2.5 h-2.5 text-slate-500 shrink-0" />
                                {rel.releaseLabel}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleReleaseAction(rel)}
                              className="text-xs font-semibold text-slate-100 hover:text-emerald-300 truncate block w-full text-left mt-1"
                            >
                              {rel.title}
                            </button>
                            <div className="text-[11px] text-slate-400 truncate">
                              {rel.artist}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleReleaseAction(rel)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#1B2028] hover:bg-emerald-500 hover:text-slate-950 border border-[#2A313E] text-[10px] font-semibold text-slate-200 shrink-0 transition-colors"
                          >
                            {rel.trackRef && !rel.albumRef ? 'Play' : 'Tracks'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                    </>
                  )}
                </div>
              )}

              {/* ARTISTS SECTION (shown in Artists tab, or if Albums/Tracks empty) */}
              {(activeTab === 'artists' || (activeTab === 'all' && artists.length > 1)) && (
                <div className="space-y-2.5">
                  {activeTab === 'artists' && artists.length === 0 ? (
                    <div className="rounded-xl bg-[#13161B] border border-[#232833] p-6 text-center text-xs text-slate-400">
                      No matching artist profiles found for &ldquo;{query}&rdquo;.
                    </div>
                  ) : (
                    <>
                  <h4 className="text-xs font-display font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Artists</span>
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                    {(activeTab === 'all' ? artists.slice(0, 6) : artists).map((art, idx) => (
                      <button
                        key={`${art.id}_${idx}`}
                        type="button"
                        onClick={() => onSearchArtist(art.name)}
                        className="rounded-xl bg-[#13161B] hover:bg-[#191E26] border border-[#232833] p-3 flex flex-col items-center text-center gap-2 transition-colors group"
                      >
                        {art.pictureUrl ? (
                          <img
                            src={art.pictureUrl}
                            alt={art.name}
                            className="w-16 h-16 rounded-full object-cover border border-[#2C3442] group-hover:border-emerald-400 transition-colors shadow"
                          />
                        ) : (
                          <div className="w-16 h-16 rounded-full bg-[#1B2028] border border-[#2C3442] flex items-center justify-center">
                            <UserCheck className="w-6 h-6 text-slate-500" />
                          </div>
                        )}
                        <div className="min-w-0 w-full">
                          <div className="text-xs font-semibold text-slate-100 truncate group-hover:text-emerald-300">
                            {art.name}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate mt-0.5">
                            {formatFans(art.fans) || art.source.toUpperCase()}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                    </>
                  )}
                </div>
              )}

              {/* INLINE ALBUM / NEW RELEASE TRACKLIST DRAWER */}
              {inspectedCollection && (
                <div className="rounded-xl bg-[#12171D] border border-emerald-500/40 p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#232833] pb-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {inspectedCollection.coverUrl ? (
                        <img
                          src={inspectedCollection.coverUrl}
                          alt={inspectedCollection.title}
                          className="w-14 h-14 rounded-lg object-cover border border-[#2A313E] shrink-0"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-lg bg-[#1B2028] flex items-center justify-center shrink-0">
                          <Disc3 className="w-6 h-6 text-emerald-400" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-mono uppercase">
                            {inspectedCollection.kindLabel}
                          </span>
                          <span className="text-[11px] text-slate-400 font-mono">
                            {inspectedCollection.releaseLabel}
                          </span>
                        </div>
                        <h5 className="text-sm font-display font-bold text-white truncate mt-1">
                          {inspectedCollection.title}
                        </h5>
                        <p className="text-xs text-slate-400 truncate">
                          {inspectedCollection.artist}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {collectionTracks.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            onPlayTrack(
                              collectionTracks[0],
                              collectionTracks[0].previewUrl ? 'preview' : 'full',
                              {
                                queue: collectionTracks,
                                queueIndex: 0,
                                queueLabel: `${inspectedCollection.title} · ${inspectedCollection.artist}`,
                              }
                            )
                          }
                          className="px-3.5 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>Play Release</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setInspectedCollection(null);
                          setCollectionTracks([]);
                        }}
                        className="p-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] text-slate-300 border border-[#2A313E]"
                        title="Close tracklist"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {loadingCollection ? (
                    <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
                      <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                      <span>Loading tracks from &ldquo;{inspectedCollection.title}&rdquo;...</span>
                    </div>
                  ) : collectionTracks.length === 0 ? (
                    <div className="py-4 text-center text-xs text-slate-400 space-y-2">
                      <p>
                        No individual track previews returned for &ldquo;{inspectedCollection.title}&rdquo;.
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          onSearchArtist(`${inspectedCollection.title} ${inspectedCollection.artist}`)
                        }
                        className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-xs font-semibold border border-emerald-500/35"
                      >
                        Search &ldquo;{inspectedCollection.title}&rdquo; Directly
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1 max-h-[280px] overflow-y-auto">
                      {collectionTracks.map((trk, idx) =>
                        renderTrackRow(
                          trk,
                          idx,
                          collectionTracks,
                          `${inspectedCollection.title} · ${inspectedCollection.artist}`
                        )
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
