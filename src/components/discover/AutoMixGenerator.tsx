import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Disc3,
  ListMusic,
  Loader2,
  Music2,
  Play,
  Radio,
  RefreshCw,
  Shuffle,
  Sliders,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  DISCOVER_CATALOG_TRACKS,
  type DiscoverCatalogTrack,
} from '../../audio/discoverCatalog';
import { safeApiFetch } from '../../services/apiClient';
import {
  type GlobalSearchTrack,
  type OfflineLibraryTrack,
} from '../../types/discoverPlayer';

export type AutoMixCurveMode = 'bpm_lock' | 'ramp_up' | 'cool_down' | 'shuffle_blend';

export interface AutoMixGenreOption {
  id: string;
  label: string;
  keywords: string[];
  typicalBpm: number;
  searchTerm: string;
}

export const AUTO_MIX_GENRE_OPTIONS: AutoMixGenreOption[] = [
  {
    id: 'all',
    label: 'All Genres (BPM Match)',
    keywords: [],
    typicalBpm: 112,
    searchTerm: 'afrobeats amapiano mix',
  },
  {
    id: 'afrobeats',
    label: 'Afrobeats / Afro Pop',
    keywords: ['afrobeat', 'afro pop', 'afro-pop', 'afropop', 'afro', 'highlife'],
    typicalBpm: 112,
    searchTerm: 'afrobeats hits',
  },
  {
    id: 'gengetone',
    label: 'Gengetone / Arbantone',
    keywords: ['genge', 'gengetone', 'arbantone', 'urbantone', 'kapuka', 'kenya'],
    typicalBpm: 104,
    searchTerm: 'gengetone kenya',
  },
  {
    id: 'amapiano',
    label: 'Amapiano / Log Drum',
    keywords: ['amapiano', 'piano', 'gqom', 'kwaito', 'log drum'],
    typicalBpm: 113,
    searchTerm: 'amapiano mix',
  },
  {
    id: 'bongo',
    label: 'Bongo Flava / Pwani',
    keywords: ['bongo', 'pwani', 'swahili', 'tanzania', 'tarab'],
    typicalBpm: 98,
    searchTerm: 'bongo flava',
  },
  {
    id: 'hiphop_drill',
    label: 'Hip-Hop / Drill / Trap',
    keywords: ['hip-hop', 'hip hop', 'rap', 'drill', 'trap', 'boom bap', 'boombap'],
    typicalBpm: 138,
    searchTerm: 'hip hop trap drill',
  },
  {
    id: 'dancehall_reggae',
    label: 'Dancehall / Reggae / Dembow',
    keywords: ['dancehall', 'reggae', 'reggaeton', 'dembow', 'cumbia'],
    typicalBpm: 95,
    searchTerm: 'dancehall reggae',
  },
  {
    id: 'house_electronic',
    label: 'House / Electronic / UKG',
    keywords: ['house', 'electronic', 'afro-tech', 'garage', 'synth', 'k-pop', 'baile'],
    typicalBpm: 124,
    searchTerm: 'afro house electronic',
  },
  {
    id: 'benga_heritage',
    label: 'Benga / Ohangla / Soukous',
    keywords: ['benga', 'ohangla', 'isukuti', 'mugithi', 'soukous', 'rhumba', 'chakacha'],
    typicalBpm: 128,
    searchTerm: 'kenyan benga soukous',
  },
  {
    id: 'gospel',
    label: 'Gospel & Worship',
    keywords: ['gospel', 'praise', 'worship'],
    typicalBpm: 114,
    searchTerm: 'kenyan gospel',
  },
  {
    id: 'lofi_chill',
    label: 'Lo-Fi / Chill',
    keywords: ['lo-fi', 'lofi', 'chill', 'acoustic'],
    typicalBpm: 86,
    searchTerm: 'lofi chill beats',
  },
];

export interface AutoMixQueueEntry {
  track: GlobalSearchTrack;
  bpm: number;
  bpmEstimated: boolean;
  bpmDelta: number;
  genreLabel: string;
  musicalKey?: string;
  matchReason: string;
}

interface AutoMixGeneratorProps {
  studioBpm: number;
  onSyncStudioBpm?: (bpm: number) => void;
  selectedMdundoGenreId?: string;
  selectedMdundoGenreLabel?: string;
  globalTracks: GlobalSearchTrack[];
  mdundoTracks: GlobalSearchTrack[];
  soundcloudTracks: GlobalSearchTrack[];
  offlineTracks: OfflineLibraryTrack[];
  activePlayingTrackId?: string | null;
  activeQueueLabel?: string;
  isPlaying?: boolean;
  onPlayQueue: (
    queue: GlobalSearchTrack[],
    startIndex: number,
    queueLabel: string
  ) => void;
  onPlayCatalogTrack?: (
    track: DiscoverCatalogTrack,
    queueContext: { queue: GlobalSearchTrack[]; queueIndex: number; queueLabel: string }
  ) => void;
  onEnableContinuousLoop?: () => void;
}

function estimateTrackBpm(genreText: string, titleText: string, fallbackBpm: number): number {
  const hay = `${genreText} ${titleText}`.toLowerCase();
  const explicitBpm = hay.match(/\b(\d{2,3})\s*bpm\b/i);
  if (explicitBpm) {
    const n = Number(explicitBpm[1]);
    if (n >= 55 && n <= 200) return n;
  }
  if (hay.includes('drill')) return 142;
  if (hay.includes('trap')) return 140;
  if (hay.includes('ohangla') || hay.includes('isukuti')) return 134;
  if (hay.includes('garage') || hay.includes('benga')) return 130;
  if (hay.includes('soukous') || hay.includes('baile')) return 128;
  if (hay.includes('house') || hay.includes('electronic') || hay.includes('gqom')) return 124;
  if (hay.includes('mugithi')) return 122;
  if (hay.includes('gospel') || hay.includes('amapiano')) return 113;
  if (hay.includes('afrobeat') || hay.includes('afropop') || hay.includes('afro pop')) return 110;
  if (hay.includes('genge') || hay.includes('arbantone') || hay.includes('urbantone')) return 104;
  if (hay.includes('bongo') || hay.includes('pwani')) return 98;
  if (hay.includes('dancehall') || hay.includes('reggaeton') || hay.includes('hip')) return 95;
  if (hay.includes('boom bap') || hay.includes('boombap') || hay.includes('cumbia')) return 91;
  if (hay.includes('lofi') || hay.includes('lo-fi') || hay.includes('chill')) return 86;
  if (hay.includes('reggae')) return 78;
  return fallbackBpm;
}

function mapMdundoIdToAutoMixGenre(mdundoId?: string, mdundoLabel?: string): string | null {
  if (!mdundoId || mdundoId === 'all') return null;
  if (mdundoId === '155' || mdundoId === '5') return 'afrobeats';
  if (mdundoId === '7') return 'gengetone';
  if (mdundoId === '246') return 'bongo';
  if (mdundoId === '282') return 'amapiano';
  if (mdundoId === '1') return 'gospel';
  if (mdundoId === '143') return 'hiphop_drill';
  if (mdundoId === '11') return 'benga_heritage';
  if (mdundoId === '3') return 'dancehall_reggae';
  const lbl = (mdundoLabel || '').toLowerCase();
  const matched = AUTO_MIX_GENRE_OPTIONS.find((opt) =>
    opt.keywords.some((kw) => lbl.includes(kw))
  );
  return matched ? matched.id : null;
}

function formatDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '--:--';
  const whole = Math.round(sec);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export function AutoMixGenerator({
  studioBpm,
  onSyncStudioBpm,
  selectedMdundoGenreId,
  selectedMdundoGenreLabel,
  globalTracks,
  mdundoTracks,
  soundcloudTracks,
  offlineTracks,
  activePlayingTrackId,
  activeQueueLabel,
  isPlaying = false,
  onPlayQueue,
  onPlayCatalogTrack,
  onEnableContinuousLoop,
}: AutoMixGeneratorProps) {
  const [targetBpm, setTargetBpm] = useState<number>(studioBpm || 112);
  const [lockToStudioBpm, setLockToStudioBpm] = useState<boolean>(true);
  const [bpmTolerance, setBpmTolerance] = useState<number>(15);
  const [selectedGenreId, setSelectedGenreId] = useState<string>('all');
  const [curveMode, setCurveMode] = useState<AutoMixCurveMode>('bpm_lock');
  const [queueLength, setQueueLength] = useState<number>(10);
  const [shuffleSeed, setShuffleSeed] = useState<number>(1);
  const [remoteGenreTracks, setRemoteGenreTracks] = useState<GlobalSearchTrack[]>([]);
  const [fetchingRemote, setFetchingRemote] = useState<boolean>(false);
  const [customEntries, setCustomEntries] = useState<AutoMixQueueEntry[] | null>(null);
  const [mixFeedback, setMixFeedback] = useState<string | null>(null);

  // Sync Auto-Mix BPM with Studio BPM when locked
  useEffect(() => {
    if (lockToStudioBpm && Number.isFinite(studioBpm) && studioBpm >= 40) {
      setTargetBpm(studioBpm);
    }
  }, [studioBpm, lockToStudioBpm]);

  // Sync genre when user selects a Mdundo genre pill in Discover
  useEffect(() => {
    const mapped = mapMdundoIdToAutoMixGenre(selectedMdundoGenreId, selectedMdundoGenreLabel);
    if (mapped) {
      setSelectedGenreId(mapped);
      setCustomEntries(null);
    }
  }, [selectedMdundoGenreId, selectedMdundoGenreLabel]);

  const activeGenreOpt = useMemo(
    () =>
      AUTO_MIX_GENRE_OPTIONS.find((g) => g.id === selectedGenreId) ||
      AUTO_MIX_GENRE_OPTIONS[0],
    [selectedGenreId]
  );

  // Build unified candidate pool from Catalog Beats + Mdundo + Global Search + SoundCloud + Offline + Fetched Genre Pool
  const computedEntries = useMemo<AutoMixQueueEntry[]>(() => {
    const seen = new Set<string>();
    const candidates: Array<{
      track: GlobalSearchTrack;
      bpm: number;
      bpmEstimated: boolean;
      musicalKey?: string;
      score: number;
      genreMatch: boolean;
    }> = [];

    const scoreCandidate = (
      track: GlobalSearchTrack,
      trackBpm: number,
      bpmEstimated: boolean,
      musicalKey?: string
    ) => {
      const dedupKey = `${track.title.toLowerCase().replace(/[^a-z0-9]/g, '')}::${track.artist
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')}`;
      if (seen.has(dedupKey)) return;

      // Require playable stream/preview or synthetic catalog instrumental
      const hasAudio = Boolean(
        track.source === 'catalog' ||
          track.previewUrl ||
          track.fullAudioUrl ||
          track.mdundoTrackId ||
          track.youtubeVideoId ||
          track.soundcloudPermalink
      );
      if (!hasAudio) return;

      seen.add(dedupKey);

      const hay = `${track.genre} ${track.title} ${track.album}`.toLowerCase();
      const genreMatch =
        activeGenreOpt.id === 'all'
          ? true
          : activeGenreOpt.keywords.some((kw) => hay.includes(kw));

      const delta = Math.abs(trackBpm - targetBpm);
      const halfOrDoubleDelta = Math.min(
        delta,
        Math.abs(trackBpm * 2 - targetBpm),
        Math.abs(trackBpm / 2 - targetBpm)
      );
      const effectiveDelta = Math.min(delta, halfOrDoubleDelta + 4);

      if (effectiveDelta > bpmTolerance && !genreMatch && activeGenreOpt.id !== 'all') {
        return;
      }

      let score = 0;
      if (genreMatch) score += 120;
      if (effectiveDelta <= bpmTolerance) {
        score += Math.max(10, 90 - effectiveDelta * 3.5);
      } else {
        score += Math.max(0, 35 - effectiveDelta);
      }

      // Prefer full streams & exact-BPM catalog instrumentals slightly for reliable playback
      if (track.source === 'catalog') score += 18;
      if (track.fullAudioUrl || track.mdundoTrackId) score += 20;
      if (track.previewUrl) score += 8;

      if (curveMode === 'shuffle_blend') {
        const hash =
          ((track.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) +
            shuffleSeed * 37) %
            29) -
          14;
        score += hash;
      }

      candidates.push({
        track,
        bpm: trackBpm,
        bpmEstimated,
        musicalKey,
        score,
        genreMatch,
      });
    };

    // 1. Curated Studio Instrumentals (exact BPM & key!)
    for (const cat of DISCOVER_CATALOG_TRACKS) {
      const syntheticTrack: GlobalSearchTrack = {
        id: cat.id,
        title: cat.title,
        artist: cat.artist,
        album: `${cat.genre} · ${cat.bpm} BPM`,
        genre: cat.genre,
        durationSec: 16,
        coverUrl: cat.coverUrl,
        previewUrl: '',
        source: 'catalog',
        score: 100,
      };
      scoreCandidate(syntheticTrack, cat.bpm, false, cat.musicalKey);
    }

    // 2. Remote fetched genre tracks + Mdundo + Global Search + SoundCloud + Offline
    const externalPool: GlobalSearchTrack[] = [
      ...remoteGenreTracks,
      ...mdundoTracks,
      ...globalTracks,
      ...soundcloudTracks,
      ...offlineTracks.map((off) => ({
        id: off.id,
        title: off.title,
        artist: off.artist,
        album: off.album || 'Offline Library',
        genre: off.genre || 'Music',
        durationSec: off.durationSec || 180,
        coverUrl: off.coverUrl || '',
        previewUrl: off.previewUrl || '',
        fullAudioUrl: off.fullAudioUrl,
        youtubeVideoId: off.youtubeVideoId,
        soundcloudPermalink: off.soundcloudPermalink,
        soundcloudTrackId: off.soundcloudTrackId,
        mdundoTrackId: off.mdundoTrackId,
        mdundoSongPageUrl: off.mdundoSongPageUrl,
        source: (off.source as GlobalSearchTrack['source']) || 'catalog',
        score: 90,
      })),
    ];

    for (const trk of externalPool) {
      const estBpm = estimateTrackBpm(
        trk.genre || '',
        `${trk.title} ${trk.album}`,
        activeGenreOpt.id === 'all' ? targetBpm : activeGenreOpt.typicalBpm
      );
      scoreCandidate(trk, estBpm, true);
    }

    // Filter strictly when a specific genre has plenty of matches, otherwise fill with closest-BPM tracks
    const genreFiltered =
      activeGenreOpt.id === 'all'
        ? candidates
        : candidates.filter((c) => c.genreMatch);
    const chosenPool =
      genreFiltered.length >= Math.min(4, queueLength)
        ? [
            ...genreFiltered.sort((a, b) => b.score - a.score),
            ...candidates
              .filter((c) => !c.genreMatch && Math.abs(c.bpm - targetBpm) <= bpmTolerance)
              .sort((a, b) => b.score - a.score),
          ]
        : candidates.sort((a, b) => b.score - a.score);

    const picked = chosenPool.slice(0, queueLength);

    // Apply requested mix transition curve ordering
    if (curveMode === 'ramp_up') {
      picked.sort((a, b) => a.bpm - b.bpm);
    } else if (curveMode === 'cool_down') {
      picked.sort((a, b) => b.bpm - a.bpm);
    } else if (curveMode === 'bpm_lock') {
      picked.sort((a, b) => {
        const diffA = Math.abs(a.bpm - targetBpm);
        const diffB = Math.abs(b.bpm - targetBpm);
        if (diffA !== diffB) return diffA - diffB;
        return b.score - a.score;
      });
    }

    return picked.map((item) => {
      const delta = item.bpm - targetBpm;
      const reasonParts: string[] = [];
      if (item.genreMatch && activeGenreOpt.id !== 'all') {
        reasonParts.push(activeGenreOpt.label.split('/')[0].trim());
      }
      if (Math.abs(delta) <= 4) {
        reasonParts.push('Tight BPM Lock');
      } else if (Math.abs(delta) <= bpmTolerance) {
        reasonParts.push(`${delta > 0 ? '+' : ''}${delta} BPM`);
      } else {
        reasonParts.push('Cross-Tempo');
      }
      return {
        track: item.track,
        bpm: item.bpm,
        bpmEstimated: item.bpmEstimated,
        bpmDelta: delta,
        genreLabel: item.track.genre || 'Studio Mix',
        musicalKey: item.musicalKey,
        matchReason: reasonParts.join(' · '),
      };
    });
  }, [
    activeGenreOpt,
    bpmTolerance,
    curveMode,
    globalTracks,
    mdundoTracks,
    offlineTracks,
    queueLength,
    remoteGenreTracks,
    shuffleSeed,
    soundcloudTracks,
    targetBpm,
  ]);

  const activeEntries = customEntries ?? computedEntries;

  const fetchMoreTracksForGenreAndGenerate = useCallback(async () => {
    setFetchingRemote(true);
    setMixFeedback(null);
    setCustomEntries(null);
    setShuffleSeed((s) => s + 1);
    try {
      const term =
        activeGenreOpt.id === 'all'
          ? `${targetBpm} bpm music mix`
          : activeGenreOpt.searchTerm;
      const res = await safeApiFetch<{ tracks?: GlobalSearchTrack[] }>(
        `/api/discover/search?q=${encodeURIComponent(term)}`
      );
      if (res.ok && res.data?.tracks && res.data.tracks.length > 0) {
        setRemoteGenreTracks(res.data.tracks);
        setMixFeedback(
          `Built fresh ${activeGenreOpt.label} Auto-Mix around ${targetBpm} BPM.`
        );
        return;
      }

      if (res.isStaticFallback) {
        const itRes = await fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(
            term
          )}&media=music&entity=song&limit=12`
        );
        if (itRes.ok) {
          const itJson = (await itRes.json()) as {
            results?: Array<{
              trackId?: number;
              trackName?: string;
              artistName?: string;
              collectionName?: string;
              primaryGenreName?: string;
              trackTimeMillis?: number;
              artworkUrl100?: string;
              previewUrl?: string;
            }>;
          };
          const parsed: GlobalSearchTrack[] = (itJson.results || [])
            .filter((r) => r.trackName && r.artistName && r.previewUrl)
            .map((item, idx) => ({
              id: `automix_it_${item.trackId || idx}`,
              title: item.trackName || 'Untitled',
              artist: item.artistName || 'Artist',
              album: item.collectionName || 'Single',
              genre: item.primaryGenreName || activeGenreOpt.label,
              durationSec: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 30,
              coverUrl: (item.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
              previewUrl: item.previewUrl || '',
              source: 'itunes',
              score: 95 - idx,
            }));
          setRemoteGenreTracks(parsed);
          setMixFeedback(
            `Generated ${activeGenreOpt.label} Auto-Mix (${targetBpm} BPM).`
          );
          return;
        }
      }
      setMixFeedback(`Refreshed ${activeGenreOpt.label} Auto-Mix (${targetBpm} BPM).`);
    } catch {
      setMixFeedback(`Refreshed ${activeGenreOpt.label} Auto-Mix from local & studio tracks.`);
    } finally {
      setFetchingRemote(false);
    }
  }, [activeGenreOpt, targetBpm]);

  const queueLabel = `Auto-Mix · ${targetBpm} BPM · ${activeGenreOpt.label.split('(')[0].trim()}`;
  const isAutoMixPlaying = Boolean(
    activeQueueLabel?.startsWith('Auto-Mix') &&
      activeEntries.some((e) => e.track.id === activePlayingTrackId)
  );

  const handleLaunchQueueAt = (startIdx: number) => {
    if (activeEntries.length === 0) return;
    const queue = activeEntries.map((e) => e.track);
    const chosen = queue[startIdx] || queue[0];
    onEnableContinuousLoop?.();

    if (chosen.source === 'catalog' && onPlayCatalogTrack) {
      const cat = DISCOVER_CATALOG_TRACKS.find((c) => c.id === chosen.id);
      if (cat) {
        onPlayCatalogTrack(cat, {
          queue,
          queueIndex: startIdx,
          queueLabel,
        });
        return;
      }
    }
    onPlayQueue(queue, startIdx, queueLabel);
  };

  const handleMoveEntry = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= activeEntries.length) return;
    const copy = [...activeEntries];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    setCustomEntries(copy);
  };

  const handleRemoveEntry = (idx: number) => {
    const copy = activeEntries.filter((_, i) => i !== idx);
    setCustomEntries(copy);
  };

  return (
    <div className="rounded-xl bg-[#13161B] border border-[#232833] p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[#232833] pb-3.5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-400" />
            <h3 className="font-display text-base font-semibold text-slate-100">
              Auto-Mix Continuous Queue Generator
            </h3>
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-mono text-emerald-300 tabular-nums">
              {targetBpm} BPM · ±{bpmTolerance}
            </span>
            {isAutoMixPlaying && (
              <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-[10px] font-mono uppercase text-amber-300 flex items-center gap-1">
                <Disc3 className={`w-3 h-3 ${isPlaying ? 'animate-spin' : ''}`} />
                <span>Continuous Mix Live</span>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400">
            Builds a continuous, crossfade-ready play queue matched to your current Studio BPM and Genre selection.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchMoreTracksForGenreAndGenerate()}
            disabled={fetchingRemote}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-semibold text-slate-100 flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            {fetchingRemote ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 text-emerald-400" />
            )}
            <span>{fetchingRemote ? 'Building Mix...' : 'Generate Auto-Mix'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleLaunchQueueAt(0)}
            disabled={activeEntries.length === 0}
            className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-slate-950 text-xs font-bold flex items-center gap-1.5 transition-all disabled:opacity-40 shadow"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Play Continuous Mix ({activeEntries.length})</span>
          </button>
        </div>
      </div>

      {/* Controls Grid: BPM + Tolerance + Genre + Mix Curve */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        {/* Target BPM + Studio Sync */}
        <div className="rounded-xl bg-[#0B0D10] border border-[#232833] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="automix-bpm-slider"
              className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5"
            >
              <Sliders className="w-3.5 h-3.5 text-amber-400" />
              <span>Target BPM</span>
            </label>
            <button
              type="button"
              onClick={() => {
                const nextLock = !lockToStudioBpm;
                setLockToStudioBpm(nextLock);
                if (nextLock) setTargetBpm(studioBpm);
              }}
              className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                lockToStudioBpm
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-[#161A22] text-slate-400 border-[#262C38]'
              }`}
              title="Keep synced with top navbar Studio BPM"
            >
              {lockToStudioBpm ? `Studio Sync (${studioBpm})` : 'Custom BPM'}
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            <input
              id="automix-bpm-slider"
              type="range"
              min={70}
              max={160}
              step={1}
              value={targetBpm}
              onChange={(e) => {
                const v = Number(e.target.value);
                setLockToStudioBpm(false);
                setTargetBpm(v);
                setCustomEntries(null);
              }}
              className="flex-1 h-1.5 accent-emerald-400 cursor-pointer"
            />
            <span className="text-sm font-mono font-bold text-emerald-300 tabular-nums w-14 text-right">
              {targetBpm}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 text-[10px]">
            <div className="flex items-center gap-1">
              {[8, 15, 25].map((tol) => (
                <button
                  key={tol}
                  type="button"
                  onClick={() => {
                    setBpmTolerance(tol);
                    setCustomEntries(null);
                  }}
                  className={`px-2 py-0.5 rounded font-mono transition-colors ${
                    bpmTolerance === tol
                      ? 'bg-emerald-500 text-slate-950 font-bold'
                      : 'bg-[#161A22] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  ±{tol}
                </button>
              ))}
            </div>
            {!lockToStudioBpm && onSyncStudioBpm && targetBpm !== studioBpm && (
              <button
                type="button"
                onClick={() => {
                  onSyncStudioBpm(targetBpm);
                  setLockToStudioBpm(true);
                }}
                className="text-amber-300 hover:underline font-medium"
              >
                Apply to Studio
              </button>
            )}
          </div>
        </div>

        {/* Genre Selection */}
        <div className="rounded-xl bg-[#0B0D10] border border-[#232833] p-3 space-y-2">
          <label
            htmlFor="automix-genre-select"
            className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5"
          >
            <Music2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>Genre Selection</span>
          </label>
          <select
            id="automix-genre-select"
            value={selectedGenreId}
            onChange={(e) => {
              const nextId = e.target.value;
              setSelectedGenreId(nextId);
              setCustomEntries(null);
              const opt = AUTO_MIX_GENRE_OPTIONS.find((g) => g.id === nextId);
              if (opt && !lockToStudioBpm && opt.id !== 'all') {
                setTargetBpm(opt.typicalBpm);
              }
            }}
            className="w-full px-2.5 py-2 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
          >
            {AUTO_MIX_GENRE_OPTIONS.map((g) => (
              <option key={g.id} value={g.id} className="bg-[#13161B]">
                {g.label} {g.id !== 'all' ? `(~${g.typicalBpm} BPM)` : ''}
              </option>
            ))}
          </select>
          <div className="text-[10px] text-slate-500 truncate">
            Matches studio beats, Mdundo, global search &amp; offline library
          </div>
        </div>

        {/* Mix Progression Curve */}
        <div className="rounded-xl bg-[#0B0D10] border border-[#232833] p-3 space-y-2">
          <div className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Mix Transition Curve</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: 'bpm_lock', label: 'BPM Lock', icon: Activity },
                { id: 'ramp_up', label: 'Ramp Up', icon: TrendingUp },
                { id: 'cool_down', label: 'Cool Down', icon: TrendingDown },
                { id: 'shuffle_blend', label: 'DJ Shuffle', icon: Shuffle },
              ] as const
            ).map((mode) => {
              const Icon = mode.icon;
              const active = curveMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => {
                    setCurveMode(mode.id);
                    setCustomEntries(null);
                    if (mode.id === 'shuffle_blend') setShuffleSeed((s) => s + 1);
                  }}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
                    active
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-[#161A22] hover:bg-[#1E2430] text-slate-300 border border-[#262C38]'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{mode.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Queue Size */}
        <div className="rounded-xl bg-[#0B0D10] border border-[#232833] p-3 space-y-2">
          <div className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
            <ListMusic className="w-3.5 h-3.5 text-emerald-400" />
            <span>Continuous Queue Length</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {[6, 10, 16].map((len) => (
              <button
                key={len}
                type="button"
                onClick={() => {
                  setQueueLength(len);
                  setCustomEntries(null);
                }}
                className={`py-2 rounded-lg text-xs font-mono font-bold transition-colors ${
                  queueLength === len
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-[#161A22] hover:bg-[#1E2430] text-slate-300 border border-[#262C38]'
                }`}
              >
                {len} Tracks
              </button>
            ))}
          </div>
          <div className="text-[10px] text-slate-500">
            Auto-advances with crossfade &amp; continuous loop
          </div>
        </div>
      </div>

      {mixFeedback && (
        <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
          <span>{mixFeedback}</span>
          <button
            type="button"
            onClick={() => setMixFeedback(null)}
            className="text-emerald-200 hover:text-white"
            aria-label="Dismiss Auto-Mix notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Generated Play Queue List */}
      <div className="rounded-xl bg-[#0B0D10] border border-[#232833] overflow-hidden">
        <div className="px-3.5 py-2.5 bg-[#101318] border-b border-[#232833] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-200">
            <Radio className="w-3.5 h-3.5 text-emerald-400" />
            <span>Up-Next Auto-Mix Queue ({activeEntries.length} tracks)</span>
          </div>
          {customEntries && (
            <button
              type="button"
              onClick={() => setCustomEntries(null)}
              className="text-[11px] text-amber-300 hover:underline font-medium"
            >
              Reset Custom Order
            </button>
          )}
        </div>

        {activeEntries.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400 space-y-2">
            <p>
              No tracks matched {activeGenreOpt.label} within ±{bpmTolerance} BPM of {targetBpm} BPM.
            </p>
            <button
              type="button"
              onClick={() => {
                setBpmTolerance(25);
                void fetchMoreTracksForGenreAndGenerate();
              }}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold"
            >
              Widen Tolerance &amp; Fetch Tracks
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#1A1E26] max-h-[340px] overflow-y-auto">
            {activeEntries.map((entry, idx) => {
              const isCurrent = activePlayingTrackId === entry.track.id;
              return (
                <div
                  key={`${entry.track.id}_${idx}`}
                  className={`flex items-center gap-3 px-3.5 py-2.5 transition-colors ${
                    isCurrent ? 'bg-emerald-500/12' : 'hover:bg-[#141820]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleLaunchQueueAt(idx)}
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-mono shrink-0 transition-colors ${
                      isCurrent
                        ? 'bg-emerald-500 text-slate-950 font-bold'
                        : 'bg-[#181C24] hover:bg-emerald-500 hover:text-slate-950 text-slate-300 border border-[#262C38]'
                    }`}
                    title={`Play from track #${idx + 1}`}
                  >
                    {isCurrent ? <Play className="w-3.5 h-3.5 fill-current" /> : idx + 1}
                  </button>

                  <div className="w-10 h-10 rounded-md overflow-hidden bg-[#181C24] border border-[#262C38] shrink-0 flex items-center justify-center">
                    {entry.track.coverUrl ? (
                      <img
                        src={entry.track.coverUrl}
                        alt={entry.track.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Music2 className="w-4 h-4 text-slate-500" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => handleLaunchQueueAt(idx)}
                        className={`text-xs font-semibold truncate text-left hover:text-emerald-300 ${
                          isCurrent ? 'text-emerald-300' : 'text-slate-100'
                        }`}
                      >
                        {entry.track.title}
                      </button>
                      {isCurrent && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-mono uppercase shrink-0">
                          NOW MIXING
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>{entry.track.artist}</span>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-400">{entry.genreLabel}</span>
                      {entry.musicalKey && (
                        <>
                          <span className="text-slate-600">·</span>
                          <span className="font-mono text-amber-300/90">{entry.musicalKey}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="hidden sm:flex flex-col items-end shrink-0 text-right">
                    <span className="px-2 py-0.5 rounded bg-[#181C24] border border-[#262C38] text-[10px] font-mono text-emerald-300 tabular-nums">
                      {entry.bpmEstimated ? '~' : ''}
                      {entry.bpm} BPM
                    </span>
                    <span className="text-[10px] text-slate-500 mt-0.5">{entry.matchReason}</span>
                  </div>

                  <span className="hidden md:inline-block text-[11px] font-mono text-slate-500 tabular-nums shrink-0 w-10 text-right">
                    {formatDuration(entry.track.durationSec)}
                  </span>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleMoveEntry(idx, -1)}
                      disabled={idx === 0}
                      className="p-1 rounded bg-[#181C24] hover:bg-[#232936] text-slate-400 hover:text-slate-100 disabled:opacity-30"
                      title="Move up in mix"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveEntry(idx, 1)}
                      disabled={idx === activeEntries.length - 1}
                      className="p-1 rounded bg-[#181C24] hover:bg-[#232936] text-slate-400 hover:text-slate-100 disabled:opacity-30"
                      title="Move down in mix"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveEntry(idx)}
                      className="p-1 rounded bg-[#181C24] hover:bg-rose-950/60 text-slate-400 hover:text-rose-300"
                      title="Remove from queue"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
