import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowBigUp,
  Disc3,
  ListMusic,
  Pause,
  Play,
  Plus,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { SavedMusicProject } from '../../firebase';
import {
  getAudioContext,
  getStudioMasterNode,
  renderGrooveBuffer,
  type GlobalGrooveStyle,
} from '../../audio/studioAudio';
import {
  addTrackToSocialPlaylist,
  controlSocialPlaylistPlayback,
  removeTrackFromSocialPlaylist,
  sortCollaborativePlaylistTracks,
  subscribeSocialPlaylist,
  subscribeSocialPlaylistTracks,
  toggleUpvoteSocialPlaylistTrack,
  type SoundDeckPlaylist,
  type SoundDeckPlaylistTrack,
} from '../../services/sounddeckSocial';
import type { LivePlaylistTrack } from '../../hooks/useWebRtcLiveStream';

export const PLAYLIST_GENRE_STYLES: {
  style: GlobalGrooveStyle;
  genre: string;
  defaultBpm: number;
}[] = [
  { style: 'afro', genre: 'Afrobeats', defaultBpm: 112 },
  { style: 'amapiano', genre: 'Amapiano', defaultBpm: 114 },
  { style: 'house', genre: 'Deep House', defaultBpm: 124 },
  { style: 'trap', genre: 'Trap / 808', defaultBpm: 140 },
  { style: 'drill', genre: 'UK Drill', defaultBpm: 142 },
  { style: 'gengetone', genre: 'Gengetone', defaultBpm: 106 },
  { style: 'lofi', genre: 'Lo-Fi Chill', defaultBpm: 84 },
  { style: 'boombap', genre: 'Boom Bap', defaultBpm: 92 },
  { style: 'dancehall', genre: 'Dancehall', defaultBpm: 104 },
  { style: 'reggae', genre: 'Reggae Dub', defaultBpm: 78 },
  { style: 'gospel', genre: 'Gospel Keys', defaultBpm: 96 },
  { style: 'garage', genre: 'UK Garage', defaultBpm: 132 },
];

export function matchGenreToStyle(genreName?: string): GlobalGrooveStyle {
  const clean = (genreName || '').toLowerCase();
  const found = PLAYLIST_GENRE_STYLES.find(
    (item) =>
      clean.includes(item.style) ||
      clean.includes(item.genre.toLowerCase().split(' ')[0])
  );
  return found ? found.style : 'afro';
}

interface NormalizedTrack {
  id: string;
  title: string;
  artistName: string;
  genre: string;
  style: GlobalGrooveStyle;
  bpm: number;
  addedById: string;
  addedByName: string;
  upvoterIds: string[];
  upvotesCount: number;
  status: 'queued' | 'playing' | 'played';
  createdAtMs: number;
}

interface SoundDeckCollaborativePlaylistProps {
  mode: 'live' | 'firestore';
  title?: string;
  currentUserId?: string;
  currentUserName: string;
  voterIdentityKey: string;
  isHost?: boolean;
  projects?: SavedMusicProject[];
  compact?: boolean;
  onRequireAuth: () => void;

  // Live WebSocket stream props (mode === 'live')
  liveQueue?: LivePlaylistTrack[];
  liveCurrentTrackId?: string | null;
  liveIsPlaying?: boolean;
  onLiveAddTrack?: (payload: {
    title: string;
    artistName: string;
    genre: string;
    style: string;
    bpm: number;
  }) => boolean;
  onLiveToggleUpvote?: (trackId: string) => boolean;
  onLiveControl?: (
    action: 'play' | 'pause' | 'next' | 'select' | 'remove' | 'rename',
    opts?: { trackId?: string; playlistTitle?: string }
  ) => boolean;

  // Persistent Firestore playlist props (mode === 'firestore')
  playlistId?: string;
}

export function SoundDeckCollaborativePlaylist({
  mode,
  title,
  currentUserId,
  currentUserName,
  voterIdentityKey,
  isHost = false,
  projects = [],
  compact = false,
  onRequireAuth,
  liveQueue = [],
  liveCurrentTrackId = null,
  liveIsPlaying = false,
  onLiveAddTrack,
  onLiveToggleUpvote,
  onLiveControl,
  playlistId,
}: SoundDeckCollaborativePlaylistProps) {
  const [fsPlaylist, setFsPlaylist] = useState<SoundDeckPlaylist | null>(null);
  const [fsTracks, setFsTracks] = useState<SoundDeckPlaylistTrack[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [trackTitleInput, setTrackTitleInput] = useState('');
  const [artistInput, setArtistInput] = useState('');
  const [selectedStyleIdx, setSelectedStyleIdx] = useState(0);
  const [bpmInput, setBpmInput] = useState(112);
  const [submittingTrack, setSubmittingTrack] = useState(false);
  const [audioListenEnabled, setAudioListenEnabled] = useState(mode === 'firestore');
  const [audioPlaybackActive, setAudioPlaybackActive] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const audioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const audioLoopTokenRef = useRef(0);

  // Subscribe to Firestore collaborative playlist & tracks when mode === 'firestore'
  useEffect(() => {
    if (mode !== 'firestore' || !playlistId || !currentUserId) {
      setFsPlaylist(null);
      setFsTracks([]);
      return;
    }
    const unsubPlaylist = subscribeSocialPlaylist(playlistId, setFsPlaylist);
    const unsubTracks = subscribeSocialPlaylistTracks(playlistId, setFsTracks);
    return () => {
      unsubPlaylist();
      unsubTracks();
    };
  }, [mode, playlistId, currentUserId]);

  const effectivePlaylistTitle =
    title ||
    (mode === 'firestore' ? fsPlaylist?.title : undefined) ||
    'Collaborative Stream Queue';

  const effectiveCurrentTrackId =
    mode === 'live' ? liveCurrentTrackId : fsPlaylist?.currentTrackId || null;

  const effectiveIsPlaying =
    mode === 'live' ? liveIsPlaying : Boolean(fsPlaylist?.isPlaying);

  const effectiveIsCreator =
    mode === 'live'
      ? isHost
      : Boolean(currentUserId && fsPlaylist && fsPlaylist.creatorId === currentUserId);

  const orderedTracks: NormalizedTrack[] = useMemo(() => {
    const raw: NormalizedTrack[] =
      mode === 'live'
        ? liveQueue.map((t) => ({
            id: t.id,
            title: t.title,
            artistName: t.artistName,
            genre: t.genre,
            style: (t.style as GlobalGrooveStyle) || 'afro',
            bpm: t.bpm,
            addedById: t.addedByUid || t.addedByPeerId,
            addedByName: t.addedByName,
            upvoterIds: Array.isArray(t.upvoterIds) ? t.upvoterIds : [],
            upvotesCount: t.upvotesCount,
            status: t.status,
            createdAtMs: t.createdAtMs,
          }))
        : fsTracks.map((t) => ({
            id: t.id,
            title: t.title,
            artistName: t.artistName,
            genre: t.genre,
            style: t.style,
            bpm: t.bpm,
            addedById: t.addedById,
            addedByName: t.addedByName,
            upvoterIds: t.upvoterIds,
            upvotesCount: t.upvotesCount,
            status: t.status,
            createdAtMs: t.createdAtMs,
          }));
    return sortCollaborativePlaylistTracks(raw, effectiveCurrentTrackId);
  }, [effectiveCurrentTrackId, fsTracks, liveQueue, mode]);

  const currentTrack = useMemo(
    () => orderedTracks.find((t) => t.id === effectiveCurrentTrackId) || null,
    [orderedTracks, effectiveCurrentTrackId]
  );

  const stopSynthAudio = useCallback(() => {
    audioLoopTokenRef.current += 1;
    if (audioSourceRef.current) {
      try {
        audioSourceRef.current.onended = null;
        audioSourceRef.current.stop();
      } catch {
        // ignore stop error
      }
      audioSourceRef.current = null;
    }
    setAudioPlaybackActive(false);
  }, []);

  // Synchronized Web Audio playback for current track when user enabled listening
  useEffect(() => {
    if (!effectiveIsPlaying || !currentTrack || !audioListenEnabled) {
      stopSynthAudio();
      return;
    }

    const token = ++audioLoopTokenRef.current;
    let cancelled = false;

    const startPlayback = async () => {
      try {
        const ctx = getAudioContext();
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        const buffer = await renderGrooveBuffer(
          currentTrack.style || 'afro',
          currentTrack.bpm || 112,
          4
        );
        if (cancelled || audioLoopTokenRef.current !== token) return;

        if (audioSourceRef.current) {
          try {
            audioSourceRef.current.onended = null;
            audioSourceRef.current.stop();
          } catch {
            // ignore
          }
        }

        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = true;
        src.connect(getStudioMasterNode(ctx));
        audioSourceRef.current = src;
        src.start();
        setAudioPlaybackActive(true);
      } catch {
        setAudioPlaybackActive(false);
      }
    };

    void startPlayback();

    return () => {
      cancelled = true;
      stopSynthAudio();
    };
  }, [audioListenEnabled, currentTrack, effectiveIsPlaying, stopSynthAudio]);

  useEffect(() => {
    return () => stopSynthAudio();
  }, [stopSynthAudio]);

  const handleAddTrack = async (customPayload?: {
    title: string;
    artistName: string;
    genre: string;
    style: GlobalGrooveStyle;
    bpm: number;
    projectId?: string;
  }) => {
    if (mode === 'firestore' && !currentUserId) {
      onRequireAuth();
      return;
    }

    const genreInfo = PLAYLIST_GENRE_STYLES[selectedStyleIdx] || PLAYLIST_GENRE_STYLES[0];
    const finalTitle = (customPayload?.title ?? trackTitleInput).trim();
    if (!finalTitle) {
      setActionError('Enter a track title before adding to the queue.');
      return;
    }

    const finalArtist =
      (customPayload?.artistName ?? artistInput).trim() || currentUserName;
    const finalGenre = customPayload?.genre || genreInfo.genre;
    const finalStyle = customPayload?.style || genreInfo.style;
    const finalBpm = Math.max(
      40,
      Math.min(240, Math.round(customPayload?.bpm ?? bpmInput))
    );

    setActionError(null);

    if (mode === 'live') {
      onLiveAddTrack?.({
        title: finalTitle,
        artistName: finalArtist,
        genre: finalGenre,
        style: finalStyle,
        bpm: finalBpm,
      });
      setTrackTitleInput('');
      setArtistInput('');
      setAddOpen(false);
      return;
    }

    if (!playlistId || !currentUserId) return;
    setSubmittingTrack(true);
    try {
      await addTrackToSocialPlaylist(playlistId, {
        title: finalTitle,
        artistName: finalArtist,
        genre: finalGenre,
        style: finalStyle,
        bpm: finalBpm,
        projectId: customPayload?.projectId,
        addedById: currentUserId,
        addedByName: currentUserName,
        currentTracksCount: fsPlaylist?.tracksCount ?? fsTracks.length,
      });
      setTrackTitleInput('');
      setArtistInput('');
      setAddOpen(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not add track to playlist.');
    } finally {
      setSubmittingTrack(false);
    }
  };

  const handleToggleUpvote = async (trackId: string) => {
    if (mode === 'firestore') {
      if (!currentUserId || !playlistId) {
        onRequireAuth();
        return;
      }
      try {
        await toggleUpvoteSocialPlaylistTrack(playlistId, trackId, currentUserId);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Could not update vote.');
      }
      return;
    }
    onLiveToggleUpvote?.(trackId);
  };

  const handleHostControl = async (
    action: 'play' | 'pause' | 'next' | 'select' | 'remove',
    trackId?: string
  ) => {
    if (mode === 'live') {
      if (action === 'play' || action === 'select' || action === 'next') {
        setAudioListenEnabled(true);
      }
      onLiveControl?.(action, { trackId });
      return;
    }
    if (!fsPlaylist || !currentUserId) return;
    try {
      if (action === 'remove') {
        if (trackId) {
          await removeTrackFromSocialPlaylist(
            fsPlaylist.id,
            trackId,
            fsPlaylist.tracksCount || fsTracks.length
          );
        }
        return;
      }
      if (action === 'play' || action === 'select' || action === 'next') {
        setAudioListenEnabled(true);
      }
      await controlSocialPlaylistPlayback(fsPlaylist, fsTracks, action, trackId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Playlist playback action failed.');
    }
  };

  const queuedCount = orderedTracks.filter((t) => t.status === 'queued').length;

  return (
    <div
      className={`rounded-xl border border-[#232833] bg-[#0F1216] overflow-hidden flex flex-col ${
        compact ? '' : 'shadow-sm'
      }`}
    >
      {/* Playlist Header */}
      <div className="px-3.5 py-3 border-b border-[#232833] bg-[#13161B] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-100 flex items-center gap-1.5 truncate">
            <ListMusic className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate">{effectivePlaylistTitle}</span>
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums truncate">
            {orderedTracks.length} {orderedTracks.length === 1 ? 'track' : 'tracks'} · {queuedCount} up next · Upvotes set order
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setAudioListenEnabled((prev) => !prev)}
            title={audioListenEnabled ? 'Mute synchronized queue audio' : 'Listen to synchronized queue audio'}
            aria-label={audioListenEnabled ? 'Mute queue audio' : 'Listen to queue audio'}
            className={`min-h-[36px] min-w-[36px] px-2 rounded-lg border text-[11px] font-medium flex items-center gap-1 transition-colors ${
              audioListenEnabled && audioPlaybackActive
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-[#0B0D10] border-[#232833] text-slate-300 hover:bg-[#1B2028]'
            }`}
          >
            {audioListenEnabled ? (
              <Volume2 className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-slate-400" />
            )}
            <span className="hidden sm:inline">{audioListenEnabled ? 'Audio' : 'Muted'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (mode === 'firestore' && !currentUserId) {
                onRequireAuth();
                return;
              }
              setAddOpen((prev) => !prev);
            }}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Track</span>
          </button>
        </div>
      </div>

      {/* Add Track Drawer */}
      {addOpen && (
        <div className="p-3 border-b border-[#232833] bg-[#0B0D10] space-y-2.5">
          {projects.length > 0 && (
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-slate-400">
                Quick-queue from your Studio Projects
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {projects.slice(0, 5).map((proj) => (
                  <button
                    key={proj.id}
                    type="button"
                    disabled={submittingTrack}
                    onClick={() =>
                      void handleAddTrack({
                        title: proj.title,
                        artistName: currentUserName,
                        genre: proj.genre || 'Afrobeats',
                        style: matchGenreToStyle(proj.genre),
                        bpm: proj.bpm || 112,
                        projectId: proj.id,
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-[11px] text-amber-300 whitespace-nowrap shrink-0 tabular-nums"
                  >
                    + {proj.title} ({proj.bpm || 112} BPM)
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={trackTitleInput}
              onChange={(e) => setTrackTitleInput(e.target.value)}
              maxLength={120}
              placeholder="Track title (e.g. Lagos Midnight)"
              className="px-3 py-2 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
            <input
              type="text"
              value={artistInput}
              onChange={(e) => setArtistInput(e.target.value)}
              maxLength={80}
              placeholder={`Artist (default: ${currentUserName})`}
              className="px-3 py-2 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedStyleIdx}
              onChange={(e) => {
                const idx = Number(e.target.value);
                setSelectedStyleIdx(idx);
                const item = PLAYLIST_GENRE_STYLES[idx];
                if (item) setBpmInput(item.defaultBpm);
              }}
              aria-label="Track genre and synth groove"
              className="flex-1 min-w-[130px] px-3 py-2 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
            >
              {PLAYLIST_GENRE_STYLES.map((item, idx) => (
                <option key={item.style} value={idx}>
                  {item.genre}
                </option>
              ))}
            </select>

            <label className="flex items-center gap-1.5 text-[11px] text-slate-300 bg-[#13161B] border border-[#232833] rounded-lg px-2.5 py-1.5 tabular-nums">
              <span>BPM</span>
              <input
                type="number"
                min={60}
                max={200}
                value={bpmInput}
                onChange={(e) => setBpmInput(Number(e.target.value) || 112)}
                className="w-12 bg-transparent text-xs text-amber-300 font-mono focus:outline-none"
              />
            </label>

            <button
              type="button"
              disabled={submittingTrack || !trackTitleInput.trim()}
              onClick={() => void handleAddTrack()}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 text-xs font-bold whitespace-nowrap"
            >
              {submittingTrack ? 'Adding...' : 'Queue Track'}
            </button>
          </div>
        </div>
      )}

      {actionError && (
        <div className="px-3.5 py-2 bg-rose-500/10 border-b border-rose-500/30 text-[11px] text-rose-300">
          {actionError}
        </div>
      )}

      {/* Now Playing Deck */}
      {currentTrack && (
        <div className="px-3.5 py-2.5 border-b border-[#232833] bg-[#0B0D10] flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <Disc3
              className={`w-5 h-5 text-emerald-400 shrink-0 ${
                effectiveIsPlaying ? 'animate-spin' : ''
              }`}
              style={effectiveIsPlaying ? { animationDuration: '4s' } : undefined}
            />
            <div className="min-w-0">
              <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-400">
                {effectiveIsPlaying ? 'Now Playing · Synced' : 'Cued on Deck'}
              </div>
              <div className="text-xs font-semibold text-slate-100 truncate">
                {currentTrack.title}
              </div>
              <div className="text-[11px] text-slate-400 truncate tabular-nums">
                {currentTrack.artistName} · {currentTrack.genre} · {currentTrack.bpm} BPM
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {effectiveIsCreator ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    void handleHostControl(effectiveIsPlaying ? 'pause' : 'play')
                  }
                  aria-label={effectiveIsPlaying ? 'Pause playlist' : 'Play playlist'}
                  className="min-h-[38px] min-w-[38px] px-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1"
                >
                  {effectiveIsPlaying ? (
                    <Pause className="w-3.5 h-3.5" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleHostControl('next')}
                  aria-label="Play highest-upvoted next track"
                  title="Advance to top-upvoted track"
                  className="min-h-[38px] min-w-[38px] px-2.5 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-slate-200 text-xs flex items-center justify-center"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setAudioListenEnabled((prev) => !prev)}
                className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap ${
                  audioListenEnabled
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-[#13161B] border-[#232833] text-slate-300'
                }`}
              >
                {audioListenEnabled ? 'Listening Live' : 'Tap to Hear'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Ranked Track Queue */}
      <div className={`divide-y divide-[#232833] overflow-y-auto ${compact ? 'max-h-[260px]' : 'max-h-[360px]'}`}>
        {orderedTracks.length === 0 ? (
          <div className="p-6 text-center space-y-2">
            <p className="text-xs font-medium text-slate-200">
              Collaborative queue is empty
            </p>
            <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
              Add a track and vote with listeners—the highest-upvoted tracks rise to the top and play next in real time.
            </p>
          </div>
        ) : (
          orderedTracks.map((track, idx) => {
            const isNowPlaying = Boolean(effectiveCurrentTrackId && track.id === effectiveCurrentTrackId);
            const hasUpvoted = track.upvoterIds.includes(voterIdentityKey);
            const canRemove =
              effectiveIsCreator || (currentUserId && track.addedById === currentUserId);

            return (
              <div
                key={track.id}
                className={`px-3.5 py-2.5 flex items-center justify-between gap-2.5 transition-colors ${
                  isNowPlaying ? 'bg-emerald-500/5' : 'hover:bg-[#13161B]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-5 text-center text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                    {isNowPlaying ? '▶' : String(idx + 1).padStart(2, '0')}
                  </span>

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {track.title}
                      </span>
                      {track.status === 'played' && (
                        <span className="text-[10px] font-mono text-slate-500 shrink-0">
                          PLAYED
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate tabular-nums">
                      {track.artistName} · {track.genre} · {track.bpm} BPM · by {track.addedByName}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {effectiveIsCreator && !isNowPlaying && (
                    <button
                      type="button"
                      onClick={() => void handleHostControl('select', track.id)}
                      aria-label={`Play ${track.title} now`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-slate-300"
                    >
                      <Play className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleToggleUpvote(track.id)}
                    aria-pressed={hasUpvoted}
                    aria-label={hasUpvoted ? `Remove upvote for ${track.title}` : `Upvote ${track.title}`}
                    className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-xs font-mono font-semibold tabular-nums flex items-center gap-1 transition-colors ${
                      hasUpvoted
                        ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                        : 'bg-[#13161B] hover:bg-[#1B2028] border-[#232833] text-slate-300'
                    }`}
                  >
                    <ArrowBigUp className={`w-4 h-4 ${hasUpvoted ? 'fill-amber-300' : ''}`} />
                    <span>{track.upvotesCount}</span>
                  </button>

                  {canRemove && (
                    <button
                      type="button"
                      onClick={() => void handleHostControl('remove', track.id)}
                      aria-label={`Remove ${track.title}`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:text-rose-400 hover:bg-[#1B2028]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
